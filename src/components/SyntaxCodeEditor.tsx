import React, { useEffect, useMemo, useRef, useState } from 'react';
import Prism from 'prismjs';
import 'prismjs/components/prism-python';
import 'prismjs/components/prism-typescript';
import 'prismjs/components/prism-javascript';
import 'prismjs/components/prism-go';
import 'prismjs/components/prism-java';
import 'prismjs/components/prism-c';
import 'prismjs/components/prism-cpp';
import 'prismjs/components/prism-rust';
import 'prismjs/components/prism-csharp';
import 'prismjs/components/prism-sql';
import 'prismjs/components/prism-php';
import 'prismjs/components/prism-ruby';
import 'prismjs/components/prism-bash';
import 'prismjs/components/prism-json';
import type { CodeIssue, CollaboratorPeer } from '../types';
import {
  buildLineOffsets,
  findLineAtOffset,
  getVisibleLineRange,
} from '../utils/codeDiagnostics';
import { getLanguageById } from '../utils/languages';

interface SyntaxCodeEditorProps {
  code: string;
  language: string;
  onChange: (nextCode: string) => void;
  onCursorLineChange?: (line: number, selectionEndLine?: number) => void;
  onCursorOffsetChange?: (offset: number) => void;
  issues: CodeIssue[];
  peers: CollaboratorPeer[];
  selfClientId?: string | null;
  activeFilePath?: string;
  activeTraceLine?: number | null;
  jumpToLine?: { line: number; seq: number } | null;
  ghostText?: string;
  onAcceptGhost?: () => void;
  onDismissGhost?: () => void;
  heightClassName?: string;
  readOnly?: boolean;
}

const LINE_HEIGHT_PX = 24;
const EDITOR_PAD_PX = 16;
const MAX_LINE_CACHE_ENTRIES = 2000;

function renderPrismTokens(
  tokens: Array<string | Prism.Token>,
  keyPrefix: string
): React.ReactNode {
  return tokens.map((token, idx) => {
    const key = `${keyPrefix}-${idx}`;
    if (typeof token === 'string') {
      return <React.Fragment key={key}>{token}</React.Fragment>;
    }
    const tokenClass = `token-${token.type}`;
    const content = Array.isArray(token.content)
      ? renderPrismTokens(token.content, key)
      : typeof token.content === 'string'
      ? token.content
      : renderPrismTokens([token.content], key);
    return (
      <span key={key} className={tokenClass}>
        {content}
      </span>
    );
  });
}

export function SyntaxCodeEditor({
  code,
  language,
  onChange,
  onCursorLineChange,
  onCursorOffsetChange,
  issues,
  peers,
  selfClientId,
  activeFilePath,
  activeTraceLine = null,
  jumpToLine = null,
  ghostText = '',
  onAcceptGhost,
  onDismissGhost,
  heightClassName = 'h-[410px] xl:h-[430px]',
  readOnly = false,
}: SyntaxCodeEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const preRef = useRef<HTMLPreElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);

  const lineTokenCacheRef = useRef<Map<string, React.ReactNode>>(new Map());

  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(430);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const h = entries[0]?.contentRect?.height;
      if (h && h > 0) setViewportHeight(h);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const lines = useMemo(() => code.split('\n'), [code]);
  const lineOffsets = useMemo(() => buildLineOffsets(code), [code]);

  // Smooth jump-to-line for Global Search & Algorithm X-Ray stepping
  useEffect(() => {
    if (!jumpToLine || !textareaRef.current) return;
    const targetIdx = Math.max(0, Math.min(lines.length - 1, jumpToLine.line - 1));
    const targetScroll = Math.max(0, targetIdx * LINE_HEIGHT_PX - viewportHeight / 3);
    textareaRef.current.scrollTop = targetScroll;
    if (preRef.current) preRef.current.scrollTop = targetScroll;
    if (gutterRef.current) gutterRef.current.scrollTop = targetScroll;
    setScrollTop(targetScroll);
  }, [jumpToLine, lines.length, viewportHeight]);

  // Auto-scroll gently when Algorithm X-Ray steps to a line outside the current viewport
  useEffect(() => {
    if (!activeTraceLine || !textareaRef.current) return;
    const targetTop = (activeTraceLine - 1) * LINE_HEIGHT_PX;
    const curTop = textareaRef.current.scrollTop;
    if (targetTop < curTop || targetTop > curTop + viewportHeight - 64) {
      const nextScroll = Math.max(0, targetTop - viewportHeight / 3);
      textareaRef.current.scrollTop = nextScroll;
      if (preRef.current) preRef.current.scrollTop = nextScroll;
      if (gutterRef.current) gutterRef.current.scrollTop = nextScroll;
      setScrollTop(nextScroll);
    }
  }, [activeTraceLine, viewportHeight]);

  const issueByLine = useMemo(() => {
    const map = new Map<number, CodeIssue['severity']>();
    for (const issue of issues) {
      const existing = map.get(issue.line);
      if (!existing || issue.severity === 'error') {
        map.set(issue.line, issue.severity);
      }
    }
    return map;
  }, [issues]);

  // Per-file collaborator cursors & selection ranges
  const remotePeersByLine = useMemo(() => {
    const map = new Map<number, CollaboratorPeer[]>();
    for (const peer of peers) {
      if (selfClientId && peer.clientId === selfClientId) continue;
      if (activeFilePath && peer.filePath && peer.filePath !== activeFilePath) continue;
      const startL = peer.line;
      const endL = peer.selectionEndLine ? Math.max(startL, peer.selectionEndLine) : startL;
      const cappedEnd = Math.min(endL, startL + 20);
      for (let ln = startL; ln <= cappedEnd; ln++) {
        const list = map.get(ln) ?? [];
        list.push(peer);
        map.set(ln, list);
      }
    }
    return map;
  }, [peers, selfClientId, activeFilePath]);

  const { startIndex, endIndex } = useMemo(
    () => getVisibleLineRange(scrollTop, viewportHeight, LINE_HEIGHT_PX, lines.length, 18),
    [scrollTop, viewportHeight, lines.length]
  );

  const topSpacerPx = startIndex * LINE_HEIGHT_PX;
  const bottomSpacerPx = Math.max(0, (lines.length - endIndex) * LINE_HEIGHT_PX);

  const visibleHighlightedLines = useMemo(() => {
    const langDef = getLanguageById(language);
    const prismKey = langDef.prismKey;
    const grammar = Prism.languages[prismKey] || Prism.languages.javascript;
    const cache = lineTokenCacheRef.current;

    if (cache.size > MAX_LINE_CACHE_ENTRIES) {
      cache.clear();
    }

    const rendered: React.ReactNode[] = [];
    for (let idx = startIndex; idx < endIndex; idx++) {
      const lineNum = idx + 1;
      const isTraceLine = activeTraceLine === lineNum;
      const lineText = lines[idx];
      const traceClass = isTraceLine ? 'bg-amber-500/20 -mx-4 px-4 rounded-xs' : '';

      if (!lineText) {
        rendered.push(
          <span key={idx} className={`block h-6 ${traceClass}`}>
            {'\n'}
          </span>
        );
        continue;
      }

      if (lineText.length > 1500) {
        rendered.push(
          <span key={idx} className={`block h-6 ${traceClass}`}>
            {lineText}
          </span>
        );
        continue;
      }

      const cacheKey = `${prismKey}:${lineText}`;
      let nodes = cache.get(cacheKey);
      if (nodes === undefined) {
        const tokens = Prism.tokenize(lineText, grammar);
        nodes = renderPrismTokens(tokens, `${prismKey}-l`);
        cache.set(cacheKey, nodes);
      }

      rendered.push(
        <span key={idx} className={`block h-6 ${traceClass}`}>
          {nodes}
        </span>
      );
    }
    return rendered;
  }, [lines, startIndex, endIndex, language, activeTraceLine]);

  const visibleGutterRows = useMemo(() => {
    const rows: React.ReactNode[] = [];
    for (let idx = startIndex; idx < endIndex; idx++) {
      const lineNum = idx + 1;
      const sev = issueByLine.get(lineNum);
      const linePeers = remotePeersByLine.get(lineNum);
      const isTraceLine = activeTraceLine === lineNum;
      rows.push(
        <div
          key={lineNum}
          className={`relative px-3 h-6 flex items-center justify-end gap-1 ${
            isTraceLine
              ? 'bg-amber-500/25 text-amber-500 font-bold'
              : sev === 'error'
              ? 'bg-red-500/15 text-red-600 dark:text-red-400 font-semibold'
              : sev === 'warning'
              ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 font-medium'
              : ''
          }`}
        >
          {linePeers && linePeers.length > 0 && (
            <span
              title={`Collaborator: ${linePeers.map((p) => p.name).join(', ')}`}
              className="inline-block w-1.5 h-3.5 rounded-xs shrink-0"
              style={{ backgroundColor: linePeers[0].color }}
            />
          )}
          <span>{lineNum}</span>
        </div>
      );
    }
    return rows;
  }, [startIndex, endIndex, issueByLine, remotePeersByLine, activeTraceLine]);

  const handleScroll = (e: React.UIEvent<HTMLTextAreaElement>) => {
    const target = e.currentTarget;
    if (preRef.current) {
      preRef.current.scrollTop = target.scrollTop;
      preRef.current.scrollLeft = target.scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = target.scrollTop;
    }
    setScrollTop(target.scrollTop);
  };

  const updateCursorLine = (el: HTMLTextAreaElement) => {
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? start;
    if (onCursorOffsetChange) {
      onCursorOffsetChange(start);
    }
    if (onCursorLineChange) {
      const startLine = findLineAtOffset(lineOffsets, start);
      const endLine = end > start ? findLineAtOffset(lineOffsets, end) : undefined;
      onCursorLineChange(startLine, endLine);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Escape' && ghostText && onDismissGhost) {
      e.preventDefault();
      onDismissGhost();
      return;
    }
    if (e.key === 'Tab' && !readOnly) {
      e.preventDefault();
      if (ghostText && onAcceptGhost) {
        onAcceptGhost();
        return;
      }
      const el = e.currentTarget;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const indent = language === 'go' ? '\t' : '  ';
      const next = `${code.slice(0, start)}${indent}${code.slice(end)}`;
      onChange(next);
      requestAnimationFrame(() => {
        el.selectionStart = el.selectionEnd = start + indent.length;
      });
    }
  };

  return (
    <div
      ref={containerRef}
      className={`relative flex ${heightClassName} w-full overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A0F1C]`}
    >
      {/* Virtualized O(1) Line Numbers Gutter */}
      <div
        ref={gutterRef}
        aria-hidden="true"
        className="select-none overflow-hidden border-r border-slate-200 dark:border-slate-800/80 bg-slate-50 dark:bg-[#0D1424] py-4 text-right font-mono text-xs leading-6 text-slate-400 dark:text-slate-500 shrink-0 w-14 tabular-nums"
      >
        <div style={{ height: topSpacerPx }} />
        {visibleGutterRows}
        <div style={{ height: bottomSpacerPx }} />
      </div>

      {/* Virtualized O(1) Highlighted Surface + Editable Textarea */}
      <div className="relative flex-1 min-w-0 overflow-hidden">
        <pre
          ref={preRef}
          aria-hidden="true"
          className="pointer-events-none m-0 h-full w-full overflow-hidden whitespace-pre p-4 font-mono text-[13px] leading-6 text-slate-800 dark:text-slate-100"
        >
          <div style={{ height: topSpacerPx }} />
          {visibleHighlightedLines}
          <div style={{ height: bottomSpacerPx + EDITOR_PAD_PX }} />
        </pre>

        <textarea
          ref={textareaRef}
          aria-label="Source code editor"
          data-testid="code-editor-textarea"
          value={code}
          readOnly={readOnly}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          onChange={(e) => {
            onChange(e.target.value);
            if (onCursorOffsetChange) onCursorOffsetChange(e.target.selectionStart ?? e.target.value.length);
          }}
          onScroll={handleScroll}
          onKeyDown={handleKeyDown}
          onKeyUp={(e) => updateCursorLine(e.currentTarget)}
          onClick={(e) => updateCursorLine(e.currentTarget)}
          className="code-input absolute inset-0 h-full w-full resize-none overflow-auto whitespace-pre bg-transparent p-4 font-mono text-[13px] leading-6 text-transparent caret-blue-600 dark:caret-blue-400 selection:bg-blue-500/25 focus:outline-none"
        />

        {/* Non-blocking Floating Ghost Autocomplete Bar (Tab to accept, Esc to dismiss) */}
        {ghostText && !readOnly && (
          <div
            role="status"
            aria-label="Inline ghost autocomplete suggestion"
            className="absolute bottom-2.5 right-3 z-20 flex items-center gap-2 max-w-[90%] rounded-lg border border-blue-500/40 bg-slate-900/95 px-2.5 py-1.5 text-xs text-slate-200 shadow-lg backdrop-blur-xs"
          >
            <span className="font-mono text-[11px] text-slate-400 truncate max-w-[320px]">
              {ghostText}
            </span>
            <button
              type="button"
              onClick={onAcceptGhost}
              className="rounded bg-blue-600 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white hover:bg-blue-500 cursor-pointer shrink-0"
            >
              Tab ↵
            </button>
            <button
              type="button"
              onClick={onDismissGhost}
              className="rounded px-1 py-0.5 font-mono text-[10px] text-slate-400 hover:text-white cursor-pointer shrink-0"
            >
              Esc
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
