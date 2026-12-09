import React, { useEffect, useMemo, useState } from 'react';
import {
  FileCode2,
  Play,
  Search,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import type { WorkspaceFileRecord } from '../types';

interface CommandItem {
  id: string;
  label: string;
  subtitle: string;
  kind: 'file' | 'action';
  onRun: () => void;
}

interface CommandPaletteModalProps {
  open: boolean;
  onClose: () => void;
  files: WorkspaceFileRecord[];
  onSelectFile: (filePath: string) => void;
  onRunCode: () => void;
  onAnalyzeCode: () => void;
  onFormatCode: () => void;
  onFocusCodex: () => void;
}

export function CommandPaletteModal({
  open,
  onClose,
  files,
  onSelectFile,
  onRunCode,
  onAnalyzeCode,
  onFormatCode,
  onFocusCodex,
}: CommandPaletteModalProps) {
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (open) setQuery('');
  }, [open]);

  const items = useMemo<CommandItem[]>(() => {
    const actions: CommandItem[] = [
      {
        id: 'cmd-run',
        label: 'Run Active File',
        subtitle: 'Execute code and print real output in Terminal',
        kind: 'action',
        onRun: onRunCode,
      },
      {
        id: 'cmd-analyze',
        label: 'Analyze & Correct with AI',
        subtitle: 'Detect syntax/logic bugs and generate unified diff fix',
        kind: 'action',
        onRun: onAnalyzeCode,
      },
      {
        id: 'cmd-codex',
        label: 'Open Codex Agent',
        subtitle: 'Prompt AI to generate, refactor, or create workspace files',
        kind: 'action',
        onRun: onFocusCodex,
      },
      {
        id: 'cmd-format',
        label: 'Format Active File',
        subtitle: 'Normalize indentation and whitespace',
        kind: 'action',
        onRun: onFormatCode,
      },
    ];

    const fileCommands: CommandItem[] = files
      .filter((f) => f.type === 'file')
      .map((f) => ({
        id: `file-${f.id}`,
        label: f.path,
        subtitle: `Open file (${f.language || 'text'})`,
        kind: 'file',
        onRun: () => onSelectFile(f.path),
      }));

    const combined = [...fileCommands, ...actions];
    const q = query.trim().toLowerCase();
    if (!q) return combined;
    return combined.filter(
      (item) =>
        item.label.toLowerCase().includes(q) || item.subtitle.toLowerCase().includes(q)
    );
  }, [files, query, onSelectFile, onRunCode, onAnalyzeCode, onFormatCode, onFocusCodex]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/65 pt-20 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <Search className="h-4 w-4 text-slate-400 shrink-0" />
          <input
            type="text"
            autoFocus
            aria-label="Search files and IDE commands"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to file or run a command..."
            className="flex-1 bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-72 overflow-y-auto p-1.5">
          {items.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">No matching files or commands.</p>
          ) : (
            items.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  item.onRun();
                  onClose();
                }}
                className="w-full flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-left hover:bg-blue-600/10 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {item.kind === 'file' ? (
                    <FileCode2 className="h-4 w-4 text-blue-500 shrink-0" />
                  ) : item.id === 'cmd-run' ? (
                    <Play className="h-4 w-4 text-emerald-500 shrink-0" />
                  ) : item.id === 'cmd-format' ? (
                    <Wand2 className="h-4 w-4 text-amber-500 shrink-0" />
                  ) : (
                    <Sparkles className="h-4 w-4 text-blue-500 shrink-0" />
                  )}
                  <span className={`truncate text-xs font-medium text-slate-900 dark:text-slate-100 ${item.kind === 'file' ? 'font-mono' : ''}`}>
                    {item.label}
                  </span>
                </div>
                <span className="text-[11px] text-slate-500 truncate max-w-[200px]">{item.subtitle}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
