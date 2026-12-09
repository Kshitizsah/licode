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
  onCursorLineChange?: (line: number) => void;
  issues: CodeIssue[];
  peers: CollaboratorPeer[];
  selfClientId?: string | null;
  readOnly?: boolean;
}

const LINE_HEIGHT_PX = 24; // Matches Tailwind leading-6 (1.5rem = 24px)
const EDITOR_PAD_PX = 16; // Matches Tailwind p-4 (1rem = 16px)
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
  issues,
  peers,
  selfClientId,
  readOnly = false,
}: SyntaxCodeEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const preRef = useRef<HTMLPreElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);

  // O(1) per-line syntax highlight memoization cache so unchanged lines are NEVER re-tokenized
  const lineTokenCacheRef = useRef<Map<string, React.ReactNode>>(new Map());

  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(440);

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
  // O(N) once per edit; unlocks O(log N) binary-search cursor lookups
  const lineOffsets = useMemo(() => buildLineOffsets(code), [code]);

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

  const remotePeersByLine = useMemo(() => {
    const map = new Map<number, CollaboratorPeer[]>();
    for (const peer of peers) {
      if (selfClientId && peer.clientId === selfClientId) continue;
      const list = map.get(peer.line) ?? [];
      list.push(peer);
      map.set(peer.line, list);
    }
    return map;
  }, [peers, selfClientId]);

  // O(1) virtualized visible window — renders only ~50 lines regardless of 500 or 50,000 total lines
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
      const lineText = lines[idx];
      if (!lineText) {
        rendered.push(
          <span key={idx} className="block h-6">
            {'\n'}
          </span>
        );
        continue;
      }

      // Skip heavy regex tokenization on pathological single-line minified blobs
      if (lineText.length > 1500) {
        rendered.push(
          <span key={idx} className="block h-6">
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
        <span key={idx} className="block h-6">
          {nodes}
        </span>
      );
    }
    return rendered;
  }, [lines, startIndex, endIndex, language]);

  const visibleGutterRows = useMemo(() => {
    const rows: React.ReactNode[] = [];
    for (let idx = startIndex; idx < endIndex; idx++) {
      const lineNum = idx + 1;
      const sev = issueByLine.get(lineNum);
      const linePeers = remotePeersByLine.get(lineNum);
      rows.push(
        <div
          key={lineNum}
          className={`relative px-3 h-6 flex items-center justify-end gap-1 ${
            sev === 'error'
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
  }, [startIndex, endIndex, issueByLine, remotePeersByLine]);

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

  // O(log N) binary search cursor line lookup (zero string allocations!)
  const updateCursorLine = (el: HTMLTextAreaElement) => {
    if (!onCursorLineChange) return;
    const pos = el.selectionStart ?? 0;
    onCursorLineChange(findLineAtOffset(lineOffsets, pos));
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Tab' && !readOnly) {
      e.preventDefault();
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
      className="relative flex h-[410px] xl:h-[430px] w-full overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A0F1C]"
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
          aria-label="Source code editor"
          data-testid="code-editor-textarea"
          value={code}
          readOnly={readOnly}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          onChange={(e) => onChange(e.target.value)}
          onScroll={handleScroll}
          onKeyDown={handleKeyDown}
          onKeyUp={(e) => updateCursorLine(e.currentTarget)}
          onClick={(e) => updateCursorLine(e.currentTarget)}
          className="code-input absolute inset-0 h-full w-full resize-none overflow-auto whitespace-pre bg-transparent p-4 font-mono text-[13px] leading-6 text-transparent caret-blue-600 dark:caret-blue-400 selection:bg-blue-500/25 focus:outline-none"
        />
      </div>
    </div>
  );
}
