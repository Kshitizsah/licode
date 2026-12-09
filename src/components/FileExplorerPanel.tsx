import React, { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  FileCode2,
  FilePlus2,
  Folder,
  FolderOpen,
  FolderPlus,
  Pencil,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { FileTreeNode } from '../types';

interface FileExplorerPanelProps {
  tree: FileTreeNode[];
  activeFilePath: string;
  dirtyPaths: Set<string>;
  onSelectFile: (filePath: string) => void;
  onCreateNode: (path: string, type: 'file' | 'folder') => Promise<void>;
  onRenameNode: (oldPath: string, newPath: string) => Promise<void>;
  onDeleteNode: (targetPath: string) => Promise<void>;
}

export function FileExplorerPanel({
  tree,
  activeFilePath,
  dirtyPaths,
  onSelectFile,
  onCreateNode,
  onRenameNode,
  onDeleteNode,
}: FileExplorerPanelProps) {
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(
    () => new Set(['src', 'tests', 'cmd'])
  );
  const [creatingMode, setCreatingMode] = useState<'file' | 'folder' | null>(null);
  const [newPathInput, setNewPathInput] = useState('');
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameInput, setRenameInput] = useState('');
  const [filterQuery, setFilterQuery] = useState('');
  const [busy, setBusy] = useState(false);

  const toggleFolder = (folderPath: string) => {
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(folderPath)) {
        next.delete(folderPath);
      } else {
        next.add(folderPath);
      }
      return next;
    });
  };

  const startCreate = (mode: 'file' | 'folder', prefix = '') => {
    setCreatingMode(mode);
    setNewPathInput(prefix);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!creatingMode || !newPathInput.trim()) return;
    setBusy(true);
    try {
      const cleaned = newPathInput.trim().replace(/^\/+|\/+$/g, '');
      await onCreateNode(cleaned, creatingMode);
      // Auto-expand parent folders of newly created path
      const parts = cleaned.split('/');
      setExpandedFolders((prev) => {
        const next = new Set(prev);
        for (let i = 1; i <= parts.length; i++) {
          next.add(parts.slice(0, i).join('/'));
        }
        return next;
      });
      setCreatingMode(null);
      setNewPathInput('');
    } finally {
      setBusy(false);
    }
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renamingPath || !renameInput.trim()) return;
    setBusy(true);
    try {
      await onRenameNode(renamingPath, renameInput.trim());
      setRenamingPath(null);
      setRenameInput('');
    } finally {
      setBusy(false);
    }
  };

  const filteredTree = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return tree;
    const filterNodes = (nodes: FileTreeNode[]): FileTreeNode[] => {
      const out: FileTreeNode[] = [];
      for (const node of nodes) {
        if (node.type === 'folder') {
          const children = filterNodes(node.children ?? []);
          if (node.name.toLowerCase().includes(q) || children.length > 0) {
            out.push({ ...node, children });
          }
        } else if (node.path.toLowerCase().includes(q)) {
          out.push(node);
        }
      }
      return out;
    };
    return filterNodes(tree);
  }, [tree, filterQuery]);

  const renderNodes = (nodes: FileTreeNode[], depth = 0): React.ReactNode => {
    return nodes.map((node) => {
      const isFolder = node.type === 'folder';
      const isExpanded = filterQuery.trim().length > 0 || expandedFolders.has(node.path);
      const isActive = !isFolder && node.path === activeFilePath;
      const isDirty = !isFolder && dirtyPaths.has(node.path);

      if (renamingPath === node.path) {
        return (
          <form
            key={node.id}
            onSubmit={handleRenameSubmit}
            style={{ paddingLeft: `${depth * 14 + 8}px` }}
            className="flex items-center gap-1 pr-2 py-1"
          >
            <input
              type="text"
              aria-label={`Rename ${node.path}`}
              autoFocus
              value={renameInput}
              onChange={(e) => setRenameInput(e.target.value)}
              className="h-7 flex-1 min-w-0 rounded border border-blue-500 bg-white dark:bg-[#0B1120] px-2 font-mono text-xs text-slate-900 dark:text-slate-100 focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy}
              aria-label="Confirm rename"
              className="p-1 text-emerald-600 dark:text-emerald-400 hover:bg-slate-200 dark:hover:bg-slate-800 rounded cursor-pointer"
            >
              <Check className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setRenamingPath(null)}
              aria-label="Cancel rename"
              className="p-1 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800 rounded cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </form>
        );
      }

      return (
        <div key={node.id}>
          <div
            style={{ paddingLeft: `${depth * 14 + 8}px` }}
            className={`group flex items-center justify-between pr-2 py-1 text-xs rounded-md transition-colors ${
              isActive
                ? 'bg-blue-600/15 text-blue-700 dark:text-blue-300 font-medium'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
            }`}
          >
            <button
              type="button"
              onClick={() => (isFolder ? toggleFolder(node.path) : onSelectFile(node.path))}
              className="flex flex-1 min-w-0 items-center gap-1.5 text-left py-0.5 cursor-pointer"
            >
              {isFolder ? (
                <>
                  {isExpanded ? (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  )}
                  {isExpanded ? (
                    <FolderOpen className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                  ) : (
                    <Folder className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                  )}
                </>
              ) : (
                <>
                  <span className="w-3.5 shrink-0" />
                  <FileCode2 className="h-3.5 w-3.5 shrink-0 text-blue-500 dark:text-blue-400" />
                </>
              )}
              <span className="truncate font-mono">{node.name}</span>
              {isDirty && (
                <span className="text-amber-500 font-bold ml-1" title="Unsaved changes">
                  *
                </span>
              )}
            </button>

            <div className="hidden group-hover:flex group-focus-within:flex items-center gap-0.5 shrink-0">
              {isFolder && (
                <button
                  type="button"
                  title={`New file in ${node.path}`}
                  aria-label={`New file in ${node.path}`}
                  onClick={() => startCreate('file', `${node.path}/`)}
                  className="p-1 rounded text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-slate-200/70 dark:hover:bg-slate-700 cursor-pointer"
                >
                  <FilePlus2 className="h-3 w-3" />
                </button>
              )}
              <button
                type="button"
                title={`Rename ${node.path}`}
                aria-label={`Rename ${node.path}`}
                onClick={() => {
                  setRenamingPath(node.path);
                  setRenameInput(node.path);
                }}
                className="p-1 rounded text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-700 cursor-pointer"
              >
                <Pencil className="h-3 w-3" />
              </button>
              <button
                type="button"
                title={`Delete ${node.path}`}
                aria-label={`Delete ${node.path}`}
                onClick={() => onDeleteNode(node.path)}
                className="p-1 rounded text-slate-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-100/70 dark:hover:bg-red-950/60 cursor-pointer"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          </div>

          {isFolder && isExpanded && node.children && node.children.length > 0 && (
            <div>{renderNodes(node.children, depth + 1)}</div>
          )}
        </div>
      );
    });
  };

  return (
    <aside
      aria-label="Workspace file explorer"
      className="flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden h-full"
    >
      {/* Explorer Header */}
      <div className="flex items-center justify-between gap-2 px-3 py-2.5 border-b border-slate-200 dark:border-slate-800">
        <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">Explorer</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            title="New File"
            aria-label="New File"
            onClick={() => startCreate('file', '')}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <FilePlus2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="New Folder"
            aria-label="New Folder"
            onClick={() => startCreate('folder', '')}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <FolderPlus className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Quick Filter */}
      <div className="px-2.5 py-2 border-b border-slate-200/70 dark:border-slate-800/70">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
          <input
            type="search"
            aria-label="Filter workspace files"
            value={filterQuery}
            onChange={(e) => setFilterQuery(e.target.value)}
            placeholder="Filter files..."
            className="h-8 w-full rounded-md border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-[#0B1120] pl-8 pr-2 text-xs text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
          />
        </div>
      </div>

      {/* Inline New File / Folder Input */}
      {creatingMode && (
        <form
          onSubmit={handleCreateSubmit}
          className="px-2.5 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0D1424] space-y-1.5"
        >
          <label htmlFor="new-node-path" className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
            {creatingMode === 'folder' ? 'New folder path' : 'New file path (e.g. src/app.py)'}
          </label>
          <div className="flex items-center gap-1">
            <input
              id="new-node-path"
              type="text"
              autoFocus
              required
              value={newPathInput}
              onChange={(e) => setNewPathInput(e.target.value)}
              placeholder={creatingMode === 'folder' ? 'scripts' : 'src/helper.py'}
              className="h-8 flex-1 min-w-0 rounded-md border border-blue-500 bg-white dark:bg-[#0B1120] px-2 font-mono text-xs text-slate-900 dark:text-slate-100 focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy}
              aria-label={`Create ${creatingMode}`}
              className="h-8 px-2.5 rounded-md bg-blue-600 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-60 cursor-pointer"
            >
              Add
            </button>
            <button
              type="button"
              onClick={() => {
                setCreatingMode(null);
                setNewPathInput('');
              }}
              aria-label="Cancel creation"
              className="h-8 px-1.5 rounded-md text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </form>
      )}

      {/* Tree Body */}
      <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5 min-h-[260px]">
        {filteredTree.length === 0 ? (
          <div className="px-3 py-8 text-center text-xs text-slate-500">
            No matching files. Click New File to add one.
          </div>
        ) : (
          renderNodes(filteredTree)
        )}
      </div>
    </aside>
  );
}
