import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FileCode2, Replace, Search, X } from 'lucide-react';
import type { WorkspaceFileRecord } from '../types';
import { searchWorkspaceFiles } from '../utils/workspaceSearch';

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
  files: WorkspaceFileRecord[];
  activeFilePath: string;
  activeCode: string;
  onJumpToMatch: (filePath: string, line: number) => void;
  onReplaceAll: (
    query: string,
    replacement: string,
    options: { caseSensitive: boolean; useRegex: boolean }
  ) => Promise<void>;
}

export function GlobalSearchModal({
  open,
  onClose,
  files,
  activeFilePath,
  activeCode,
  onJumpToMatch,
  onReplaceAll,
}: GlobalSearchModalProps) {
  const [query, setQuery] = useState('');
  const [replacement, setReplacement] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [useRegex, setUseRegex] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    requestAnimationFrame(() => inputRef.current?.focus());
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const effectiveFiles = useMemo(
    () =>
      files.map((f) =>
        f.path === activeFilePath ? { ...f, content: activeCode } : f
      ),
    [files, activeFilePath, activeCode]
  );

  const searchResult = useMemo(
    () => searchWorkspaceFiles(effectiveFiles, query, { caseSensitive, useRegex, maxResults: 150 }),
    [effectiveFiles, query, caseSensitive, useRegex]
  );

  if (!open) return null;

  const handleReplace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query || searchResult.matches.length === 0 || replacing) return;
    setReplacing(true);
    try {
      await onReplaceAll(query, replacement, { caseSensitive, useRegex });
    } finally {
      setReplacing(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Global workspace search and replace"
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/60 backdrop-blur-xs pt-14 px-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1525]">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            <Search className="h-4 w-4 text-blue-500" />
            <span>Search &amp; Replace Across Workspace</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close global search"
            className="rounded-md p-1 text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleReplace} className="p-4 space-y-2.5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search query across files"
              placeholder="Search text or regex across all workspace files..."
              className="h-9 flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0A0F1C] px-3 font-mono text-xs text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setCaseSensitive((v) => !v)}
              title="Match Case"
              className={`h-9 px-2.5 rounded-lg border text-xs font-mono font-semibold cursor-pointer ${
                caseSensitive
                  ? 'border-blue-500 bg-blue-500/15 text-blue-600 dark:text-blue-400'
                  : 'border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400'
              }`}
            >
              Aa
            </button>
            <button
              type="button"
              onClick={() => setUseRegex((v) => !v)}
              title="Use Regular Expression"
              className={`h-9 px-2.5 rounded-lg border text-xs font-mono font-semibold cursor-pointer ${
                useRegex
                  ? 'border-blue-500 bg-blue-500/15 text-blue-600 dark:text-blue-400'
                  : 'border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400'
              }`}
            >
              .*
            </button>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="text"
              value={replacement}
              onChange={(e) => setReplacement(e.target.value)}
              aria-label="Replacement text"
              placeholder="Replace with..."
              className="h-9 flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0A0F1C] px-3 font-mono text-xs text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!query || searchResult.matches.length === 0 || replacing}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Replace className="h-3.5 w-3.5" />
              <span>{replacing ? 'Replacing...' : 'Replace All'}</span>
            </button>
          </div>

          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <span>
              {searchResult.error ? (
                <span className="text-red-500">{searchResult.error}</span>
              ) : query ? (
                `${searchResult.matches.length} match${searchResult.matches.length === 1 ? '' : 'es'} across ${searchResult.totalFilesScanned} file${searchResult.totalFilesScanned === 1 ? '' : 's'}`
              ) : (
                'Tip: Press Ctrl/Cmd + Shift + F anytime to search across files.'
              )}
            </span>
          </div>
        </form>

        <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
          {query && !searchResult.error && searchResult.matches.length === 0 && (
            <div className="py-10 text-center text-xs text-slate-500">
              No matches found for &ldquo;{query}&rdquo;.
            </div>
          )}

          {searchResult.matches.map((m, idx) => (
            <button
              key={`${m.filePath}-${m.line}-${m.column}-${idx}`}
              type="button"
              onClick={() => {
                onJumpToMatch(m.filePath, m.line);
                onClose();
              }}
              className="w-full px-4 py-2.5 text-left hover:bg-blue-50 dark:hover:bg-blue-500/10 transition-colors cursor-pointer flex items-start justify-between gap-3"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-xs font-medium text-slate-800 dark:text-slate-200">
                  <FileCode2 className="h-3.5 w-3.5 text-blue-500 shrink-0" />
                  <span className="font-mono truncate">{m.filePath}</span>
                  <span className="font-mono text-[11px] text-slate-400">:{m.line}</span>
                </div>
                <p className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {m.preview}
                </p>
              </div>
              <span className="shrink-0 font-mono text-[11px] text-blue-600 dark:text-blue-400">
                Jump
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
