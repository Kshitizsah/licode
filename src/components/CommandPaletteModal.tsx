import React, { useEffect, useMemo, useState } from 'react';
import { FileCode2, Play, Search, X } from 'lucide-react';
import type { WorkspaceFileRecord } from '../types';

export interface PaletteCommand {
  id: string;
  label: string;
  hint: string;
  run: () => void;
}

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
  commands: PaletteCommand[];
}

export function CommandPaletteModal({
  open,
  onClose,
  files,
  onSelectFile,
  commands,
}: CommandPaletteModalProps) {
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (open) setQuery('');
  }, [open]);

  const items = useMemo<CommandItem[]>(() => {
    const actions: CommandItem[] = commands.map((cmd) => ({
      id: `cmd:${cmd.id}`,
      label: cmd.label,
      subtitle: cmd.hint,
      kind: 'action',
      onRun: cmd.run,
    }));

    const fileItems: CommandItem[] = files
      .filter((f) => f.type === 'file')
      .map((f) => ({
        id: `file:${f.path}`,
        label: f.path.split('/').pop() || f.path,
        subtitle: f.path,
        kind: 'file',
        onRun: () => onSelectFile(f.path),
      }));

    const q = query.trim().toLowerCase();
    const merged = [...fileItems, ...actions];
    if (!q) return merged;
    return merged.filter(
      (item) =>
        item.label.toLowerCase().includes(q) || item.subtitle.toLowerCase().includes(q)
    );
  }, [files, query, onSelectFile, commands]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/60 backdrop-blur-xs pt-20 px-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 px-3.5 py-3 border-b border-slate-200 dark:border-slate-800">
          <Search className="h-4 w-4 text-slate-400 shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search files and IDE commands"
            placeholder="Jump to file or run a command..."
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              if (e.key === 'Enter' && items.length > 0) {
                items[0].onRun();
                onClose();
              }
            }}
            className="flex-1 bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto py-1.5">
          {items.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-slate-500">
              No matching files or commands.
            </div>
          ) : (
            items.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  item.onRun();
                  onClose();
                }}
                className="w-full flex items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-blue-50 dark:hover:bg-blue-500/15 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {item.kind === 'file' ? (
                    <FileCode2 className="h-4 w-4 text-blue-500 shrink-0" />
                  ) : (
                    <Play className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                  )}
                  <span className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                    {item.label}
                  </span>
                </div>
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[220px]">
                  {item.subtitle}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
