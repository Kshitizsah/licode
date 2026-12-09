import React, { useEffect, useMemo, useState } from 'react';
import { Globe, RefreshCw } from 'lucide-react';
import type { WorkspaceFileRecord } from '../types';
import { buildLivePreviewDocument } from '../utils/workspaceSearch';

interface LivePreviewPaneProps {
  files: WorkspaceFileRecord[];
  activeFilePath: string;
  activeCode: string;
}

export function LivePreviewPane({
  files,
  activeFilePath,
  activeCode,
}: LivePreviewPaneProps) {
  const [reloadNonce, setReloadNonce] = useState(0);
  const [debouncedCode, setDebouncedCode] = useState(activeCode);

  // Debounce iframe srcDoc rebuilds by 220ms so live HTML/CSS/JS typing stays 60fps
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedCode(activeCode), 220);
    return () => window.clearTimeout(timer);
  }, [activeCode]);

  const preview = useMemo(
    () => buildLivePreviewDocument(files, activeFilePath, debouncedCode),
    [files, activeFilePath, debouncedCode]
  );

  return (
    <div className="flex flex-col h-full min-h-[220px] rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden bg-white dark:bg-[#0A0F1C]">
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1525] text-xs">
        <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300 font-mono truncate">
          <Globe className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
          <span className="truncate">
            {preview.sourcePath ? `Live Preview · ${preview.sourcePath}` : 'Live Preview (Isolated Sandbox)'}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setReloadNonce((n) => n + 1)}
          aria-label="Reload live web preview"
          className="inline-flex h-6 items-center gap-1 rounded px-2 text-[11px] text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
        >
          <RefreshCw className="h-3 w-3" />
          <span>Reload</span>
        </button>
      </div>
      {/* Strictly sandboxed iframe: allow-scripts ONLY (never allow-same-origin) */}
      <iframe
        key={reloadNonce}
        title="LiCode Live Web Preview"
        sandbox="allow-scripts"
        srcDoc={preview.html}
        className="w-full flex-1 min-h-[190px] bg-white border-0"
      />
    </div>
  );
}
