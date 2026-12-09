import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Code2,
  Command,
  Copy,
  Download,
  FileCode2,
  GitCompare,
  Info,
  Loader2,
  PanelLeft,
  PanelRight,
  Play,
  RotateCcw,
  Save,
  Sparkles,
  Users,
  Wand2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import type {
  AnalysisResponse,
  CodeIssue,
  CodexResult,
  CollaboratorPeer,
  ExecutionOutput,
  FileTreeNode,
  PluginItem,
  RepositoryItem,
  WorkspaceFileRecord,
} from '../types';
import {
  computeLineDiff,
  formatCodeSnippet,
  runInstantLocalDiagnostics,
  runPluginDiagnostics,
} from '../utils/codeDiagnostics';
import { detectLanguageFromFilename, getLanguageById, SUPPORTED_LANGUAGES } from '../utils/languages';
import { CommandPaletteModal } from './CommandPaletteModal';
import { FileExplorerPanel } from './FileExplorerPanel';
import { IdeBottomPanel, type BottomPanelTab } from './IdeBottomPanel';
import { SyntaxCodeEditor } from './SyntaxCodeEditor';

interface EditorWorkspaceProps {
  repositories: RepositoryItem[];
  activeRepoId: string;
  onSelectRepo: (repoId: string) => void;
  code: string;
  language: string;
  onCodeChange: (nextCode: string) => void;
  onLanguageChange: (nextLanguage: string) => void;
  onCursorLineChange: (line: number) => void;
  plugins: PluginItem[];
  peers: CollaboratorPeer[];
  wsConnected: boolean;
  selfClientId: string | null;
  authToken: string | null;
  onAnalysisComplete: () => void;
}

type ResultTab = 'issues' | 'diff' | 'insights';

export function EditorWorkspace({
  repositories,
  activeRepoId,
  onSelectRepo,
  code,
  language,
  onCodeChange,
  onLanguageChange,
  onCursorLineChange,
  plugins,
  peers,
  wsConnected,
  selfClientId,
  authToken,
  onAnalysisComplete,
}: EditorWorkspaceProps) {
  // VS Code File Explorer & Multi-Tab State
  const [files, setFiles] = useState<WorkspaceFileRecord[]>([]);
  const [fileTree, setFileTree] = useState<FileTreeNode[]>([]);
  const [activeFilePath, setActiveFilePath] = useState<string>('src/main.py');
  const [openTabs, setOpenTabs] = useState<string[]>([]);
  const [dirtyPaths, setDirtyPaths] = useState<Set<string>>(() => new Set());
  const [showExplorer, setShowExplorer] = useState(true);
  const [showInspector, setShowInspector] = useState(true);
  const [paletteOpen, setPaletteOpen] = useState(false);

  // AI Analysis & Diff state
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<AnalysisResponse | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [previousCode, setPreviousCode] = useState<string | null>(null);
  const [resultTab, setResultTab] = useState<ResultTab>('issues');
  const [appliedFix, setAppliedFix] = useState(false);

  // Code Runner & Integrated Bottom Terminal + Codex Agent state
  const [bottomTab, setBottomTab] = useState<BottomPanelTab>('output');
  const [running, setRunning] = useState(false);
  const [executionOutput, setExecutionOutput] = useState<ExecutionOutput | null>(null);
  const [stdinValue, setStdinValue] = useState('');
  const [codexLoading, setCodexLoading] = useState(false);
  const [codexResult, setCodexResult] = useState<CodexResult | null>(null);
  const [codexError, setCodexError] = useState<string | null>(null);

  const filesMapRef = useRef<Map<string, WorkspaceFileRecord>>(new Map());

  const syncFilesState = useCallback((records: WorkspaceFileRecord[], tree: FileTreeNode[]) => {
    setFiles(records);
    setFileTree(tree);
    const map = new Map<string, WorkspaceFileRecord>();
    for (const r of records) {
      map.set(r.path, r);
    }
    filesMapRef.current = map;
  }, []);

  // Load workspace files whenever activeRepoId changes
  useEffect(() => {
    if (!activeRepoId) return;
    let cancelled = false;
    fetch(`/api/repos/${encodeURIComponent(activeRepoId)}/files`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        const records = (data.files ?? []) as WorkspaceFileRecord[];
        const tree = (data.tree ?? []) as FileTreeNode[];
        syncFilesState(records, tree);

        const firstFile =
          records.find((r) => r.type === 'file' && r.path.includes('main')) ||
          records.find((r) => r.type === 'file' && r.path.includes('index')) ||
          records.find((r) => r.type === 'file');

        if (firstFile) {
          setActiveFilePath(firstFile.path);
          setOpenTabs([firstFile.path]);
          setDirtyPaths(new Set());
          onCodeChange(firstFile.content);
          onLanguageChange(firstFile.language || detectLanguageFromFilename(firstFile.path));
          setAnalysis(null);
          setExecutionOutput(null);
        }
      })
      .catch(() => {
        // Non-blocking fallback
      });
    return () => {
      cancelled = true;
    };
  }, [activeRepoId, syncFilesState]);

  const handleSaveActiveFile = useCallback(
    async (silent = false) => {
      if (!activeRepoId || !activeFilePath) return;
      try {
        const res = await fetch(`/api/repos/${encodeURIComponent(activeRepoId)}/files`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            path: activeFilePath,
            content: code,
            language,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Save failed.');
        syncFilesState(data.files ?? [], data.tree ?? []);
        setDirtyPaths((prev) => {
          const next = new Set(prev);
          next.delete(activeFilePath);
          return next;
        });
        if (!silent) {
          toast.success(`Saved ${activeFilePath}`);
        }
      } catch (err) {
        if (!silent) {
          toast.error(err instanceof Error ? err.message : 'Unable to save file.');
        }
      }
    },
    [activeRepoId, activeFilePath, code, language, syncFilesState]
  );

  // Global IDE Keyboard shortcuts (Ctrl/Cmd+K Command Palette, Ctrl/Cmd+S Save)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSaveActiveFile(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSaveActiveFile]);

  const handleSelectFile = (filePath: string) => {
    const target = filesMapRef.current.get(filePath);
    if (!target || target.type !== 'file') return;

    // Persist unsaved edits in memory map before switching tabs
    const currentRecord = filesMapRef.current.get(activeFilePath);
    if (currentRecord && currentRecord.content !== code) {
      currentRecord.content = code;
      handleSaveActiveFile(true);
    }

    setActiveFilePath(target.path);
    setOpenTabs((prev) => (prev.includes(target.path) ? prev : [...prev, target.path]));
    onCodeChange(target.content);
    onLanguageChange(target.language || detectLanguageFromFilename(target.path));
    setAnalysis(null);
    setAppliedFix(false);
  };

  const handleCloseTab = (tabPath: string) => {
    const nextTabs = openTabs.filter((t) => t !== tabPath);
    setOpenTabs(nextTabs);
    if (tabPath === activeFilePath && nextTabs.length > 0) {
      handleSelectFile(nextTabs[nextTabs.length - 1]);
    }
  };

  const handleCreateNode = async (nodePath: string, type: 'file' | 'folder', initialContent?: string) => {
    if (!activeRepoId) return;
    const detectedLang = type === 'file' ? detectLanguageFromFilename(nodePath) : null;
    const starterContent =
      initialContent !== undefined
        ? initialContent
        : type === 'file'
        ? detectedLang === 'python'
          ? `# ${nodePath}\nprint("Hello from ${nodePath}")\n`
          : detectedLang === 'typescript' || detectedLang === 'javascript'
          ? `// ${nodePath}\nconsole.log("Hello from ${nodePath}");\n`
          : ''
        : '';

    const res = await fetch(`/api/repos/${encodeURIComponent(activeRepoId)}/files`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        path: nodePath,
        type,
        language: detectedLang,
        content: starterContent,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error || `Could not create ${type}.`);
      return;
    }

    syncFilesState(data.files ?? [], data.tree ?? []);
    toast.success(`Created ${type} "${nodePath}"`);
    if (type === 'file' && data.node) {
      setActiveFilePath(data.node.path);
      setOpenTabs((prev) => (prev.includes(data.node.path) ? prev : [...prev, data.node.path]));
      onCodeChange(data.node.content ?? '');
      onLanguageChange(data.node.language || detectedLang || language);
    }
  };

  const handleRenameNode = async (oldPath: string, newPath: string) => {
    if (!activeRepoId || oldPath === newPath) return;
    const res = await fetch(`/api/repos/${encodeURIComponent(activeRepoId)}/files`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: oldPath, newPath }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error || 'Rename failed.');
      return;
    }
    syncFilesState(data.files ?? [], data.tree ?? []);
    if (activeFilePath === oldPath) {
      setActiveFilePath(newPath);
      onLanguageChange(detectLanguageFromFilename(newPath));
    }
    setOpenTabs((prev) => prev.map((t) => (t === oldPath ? newPath : t)));
    toast.success(`Renamed to "${newPath}"`);
  };

  const handleDeleteNode = async (targetPath: string) => {
    if (!activeRepoId) return;
    const res = await fetch(
      `/api/repos/${encodeURIComponent(activeRepoId)}/files?path=${encodeURIComponent(targetPath)}`,
      { method: 'DELETE' }
    );
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error || 'Delete failed.');
      return;
    }
    const nextRecords = (data.files ?? []) as WorkspaceFileRecord[];
    syncFilesState(nextRecords, data.tree ?? []);
    const remainingTabs = openTabs.filter((t) => t !== targetPath && !t.startsWith(`${targetPath}/`));
    setOpenTabs(remainingTabs);

    if (activeFilePath === targetPath || activeFilePath.startsWith(`${targetPath}/`)) {
      const fallback = nextRecords.find((r) => r.type === 'file');
      if (fallback) {
        setActiveFilePath(fallback.path);
        setOpenTabs((prev) => (prev.includes(fallback.path) ? prev : [...prev, fallback.path]));
        onCodeChange(fallback.content);
        onLanguageChange(fallback.language || detectLanguageFromFilename(fallback.path));
      } else {
        setActiveFilePath('');
        onCodeChange('');
      }
    }
    toast.success(`Deleted "${targetPath}"`);
  };

  const handleEditorCodeChange = (nextCode: string) => {
    onCodeChange(nextCode);
    if (activeFilePath) {
      const rec = filesMapRef.current.get(activeFilePath);
      if (rec) rec.content = nextCode;
      setDirtyPaths((prev) => {
        const next = new Set(prev);
        next.add(activeFilePath);
        return next;
      });
    }
  };

  const localStaticIssues = useMemo(
    () => runInstantLocalDiagnostics(code, language),
    [code, language]
  );

  const pluginIssues = useMemo(
    () => runPluginDiagnostics(code, language, plugins),
    [code, language, plugins]
  );

  const combinedIssues = useMemo<CodeIssue[]>(() => {
    const aiIssues = (analysis?.issues ?? []).map((issue) => ({ ...issue, source: 'ai' as const }));
    // Deduplicate local static diagnostics once AI diagnostics exist for the same line
    const aiLines = new Set(aiIssues.map((i) => i.line));
    const freshStatic = localStaticIssues.filter((i) => !aiLines.has(i.line));
    return [...aiIssues, ...freshStatic, ...pluginIssues].sort((a, b) => a.line - b.line);
  }, [analysis, localStaticIssues, pluginIssues]);

  const diffLines = useMemo(() => {
    if (!analysis) return [];
    const base = appliedFix && previousCode !== null ? previousCode : code;
    return computeLineDiff(base, analysis.correctedCode);
  }, [analysis, appliedFix, previousCode, code]);

  // Execute Active File + Sibling Workspace Files
  const handleRunCode = async () => {
    if (!code.trim()) {
      toast.error('Write some code before running.');
      return;
    }
    // Auto-save active file first so sibling imports see latest changes
    if (activeFilePath && dirtyPaths.has(activeFilePath)) {
      await handleSaveActiveFile(true);
    }

    setBottomTab('output');
    setRunning(true);
    try {
      const res = await fetch('/api/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code,
          language,
          repoId: activeRepoId,
          entryPath: activeFilePath || undefined,
          stdin: stdinValue,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Execution failed.');
      }
      setExecutionOutput({
        ...(data as ExecutionOutput),
        ranFile: activeFilePath || `main.${getLanguageById(language).extension}`,
      });
      if (data.exitCode === 0) {
        toast.success(`Executed cleanly in ${data.durationMs}ms`);
      } else {
        toast.error(`Exited with code ${data.exitCode}`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to execute code.';
      setExecutionOutput({
        stdout: '',
        stderr: message,
        exitCode: 1,
        durationMs: 0,
        runtime: 'native',
        runtimeLabel: 'Runner Error',
        ranFile: activeFilePath,
      });
      toast.error(message);
    } finally {
      setRunning(false);
    }
  };

  // Run AI Analyze & Correct
  const handleAnalyze = async () => {
    if (!code.trim()) {
      toast.error('Please enter or paste code before analyzing.');
      return;
    }

    setShowInspector(true);
    setAnalyzing(true);
    setAnalysisError(null);
    setAppliedFix(false);
    setPreviousCode(code);

    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      const res = await fetch('/api/analyze', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          code,
          language,
          repoId: activeRepoId || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Analysis failed.');
      const typed = data as AnalysisResponse;
      setAnalysis(typed);
      setResultTab('issues');
      onAnalysisComplete();

      const speedNote = typed.cacheHit ? `cached · ${typed.durationMs}ms` : `${typed.durationMs}ms`;
      if (!typed.hasErrors && typed.issues.length === 0) {
        toast.success(`No errors found (${speedNote}).`);
      } else {
        toast.success(
          `Found ${typed.issues.length} issue${typed.issues.length === 1 ? '' : 's'} (${speedNote}).`
        );
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to complete code analysis.';
      setAnalysisError(message);
      toast.error(message);
    } finally {
      setAnalyzing(false);
    }
  };

  // Run Codex AI Workspace Agent
  const handleRunCodex = async (prompt: string) => {
    setBottomTab('codex');
    setCodexLoading(true);
    setCodexError(null);
    try {
      const res = await fetch('/api/codex', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          activeFilePath: activeFilePath || `main.${getLanguageById(language).extension}`,
          language,
          code,
          repoId: activeRepoId,
          lastError: executionOutput?.stderr || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Codex request failed.');
      setCodexResult(data as CodexResult);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Codex unavailable.';
      setCodexError(msg);
      toast.error(msg);
    } finally {
      setCodexLoading(false);
    }
  };

  const handleApplyCodexCode = async (codex: CodexResult) => {
    if (!codex.updatedCode) return;
    if (codex.action === 'create_file' && codex.targetPath && codex.targetPath !== activeFilePath) {
      await handleCreateNode(codex.targetPath, 'file', codex.updatedCode);
      return;
    }
    handleEditorCodeChange(codex.updatedCode);
    await handleSaveActiveFile(true);
    toast.success(`Applied Codex update to ${activeFilePath || 'editor'}.`);
  };

  const handleApplyFix = async () => {
    if (!analysis) return;
    setPreviousCode(code);
    handleEditorCodeChange(analysis.correctedCode);
    setAppliedFix(true);
    toast.success('Corrected code applied to editor.');

    try {
      await fetch(`/api/analyze/${encodeURIComponent(analysis.runId)}/applied`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repoId: activeRepoId || undefined }),
      });
      onAnalysisComplete();
    } catch {
      // Non-blocking
    }
  };

  const handleRevertFix = () => {
    if (previousCode === null) return;
    handleEditorCodeChange(previousCode);
    setAppliedFix(false);
    toast.info('Reverted editor to previous version.');
  };

  const handleFormat = () => {
    const formatted = formatCodeSnippet(code, language);
    if (formatted !== code) {
      handleEditorCodeChange(formatted);
      toast.success('Code formatted.');
    } else {
      toast.info('Code formatting is already clean.');
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      toast.success('Code copied to clipboard.');
    } catch {
      toast.error('Clipboard access unavailable.');
    }
  };

  const handleDownload = () => {
    const langDef = getLanguageById(language);
    const fileName = activeFilePath ? activeFilePath.split('/').pop()! : `licode-snippet.${langDef.extension}`;
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
    URL.revokeObjectURL(url);
    toast.success(`Downloaded ${fileName}`);
  };

  const handleCopyRoomLink = async () => {
    const url = `${window.location.origin}/?room=${encodeURIComponent(activeRepoId)}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Live collaboration room link copied.');
    } catch {
      toast.info(`Room ID: ${activeRepoId}`);
    }
  };

  return (
    <div className="flex flex-col gap-4 h-full">
      {/* Unified IDE Command Toolbar */}
      <div className="flex flex-wrap xl:flex-nowrap items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-3 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowExplorer((v) => !v)}
            aria-label={showExplorer ? 'Hide file explorer' : 'Show file explorer'}
            title="Toggle File Explorer"
            className={`inline-flex h-9 w-9 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
              showExplorer
                ? 'border-blue-500/50 bg-blue-600/10 text-blue-600 dark:text-blue-400'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-600 dark:text-slate-300'
            }`}
          >
            <PanelLeft className="h-4 w-4" />
          </button>

          <label className="sr-only" htmlFor="repo-select">
            Active repository
          </label>
          <select
            id="repo-select"
            aria-label="Active repository"
            value={activeRepoId}
            onChange={(e) => onSelectRepo(e.target.value)}
            className="h-9 max-w-[168px] truncate rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 text-xs font-medium text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
          >
            {repositories.map((repo) => (
              <option key={repo.id} value={repo.id}>
                {repo.name}
              </option>
            ))}
          </select>

          <label className="sr-only" htmlFor="language-select">
            Programming language
          </label>
          <select
            id="language-select"
            aria-label="Programming language"
            value={language}
            onChange={(e) => onLanguageChange(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 text-xs font-medium text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
          >
            {SUPPORTED_LANGUAGES.map((lang) => (
              <option key={lang.id} value={lang.id}>
                {lang.label}
              </option>
            ))}
          </select>

          {/* Primary Run Code Button */}
          <button
            type="button"
            onClick={handleRunCode}
            disabled={running}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            <span>{running ? 'Running...' : 'Run Code'}</span>
          </button>

          {/* Primary AI Analyze & Correct */}
          <button
            type="button"
            onClick={handleAnalyze}
            disabled={analyzing}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {analyzing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            <span>{analyzing ? 'Analyzing...' : 'Analyze & Correct'}</span>
          </button>

          <button
            type="button"
            onClick={() => handleSaveActiveFile(false)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] px-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Save className="h-3.5 w-3.5" />
            <span>Save</span>
          </button>

          <button
            type="button"
            onClick={handleFormat}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] px-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Wand2 className="h-3.5 w-3.5" />
            <span>Format</span>
          </button>

          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            aria-label="Open command palette"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] px-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Command className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Palette</span>
          </button>
        </div>

        {/* Right Toolbar: Live WebSocket Presence & Inspector Toggle */}
        <div className="flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-400 shrink-0 whitespace-nowrap">
          <div className="flex items-center gap-1.5 font-medium">
            {wsConnected ? (
              <>
                <Wifi className="h-3.5 w-3.5 text-emerald-500" />
                <span className="text-emerald-700 dark:text-emerald-400">Live Sync</span>
              </>
            ) : (
              <>
                <WifiOff className="h-3.5 w-3.5 text-amber-500" />
                <span>Reconnecting</span>
              </>
            )}
          </div>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={handleCopyRoomLink}
            className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200 hover:text-blue-600 dark:hover:text-blue-400 transition-colors whitespace-nowrap cursor-pointer"
            title="Copy live collaboration room URL"
          >
            <Users className="h-3.5 w-3.5" />
            <span className="tabular-nums">
              {Math.max(1, peers.length)} {peers.length === 1 ? 'peer' : 'peers'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setShowInspector((v) => !v)}
            aria-label={showInspector ? 'Hide analysis inspector' : 'Show analysis inspector'}
            title="Toggle AI Analysis Panel"
            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
              showInspector
                ? 'border-blue-500/50 bg-blue-600/10 text-blue-600 dark:text-blue-400'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-600 dark:text-slate-300'
            }`}
          >
            <PanelRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Main VS Code Workbench Grid: File Explorer + Code Editor + AI Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch min-h-[385px]">
        {showExplorer && (
          <div className="lg:col-span-3 xl:col-span-2 min-w-0">
            <FileExplorerPanel
              tree={fileTree}
              activeFilePath={activeFilePath}
              dirtyPaths={dirtyPaths}
              onSelectFile={handleSelectFile}
              onCreateNode={(p, t) => handleCreateNode(p, t)}
              onRenameNode={handleRenameNode}
              onDeleteNode={handleDeleteNode}
            />
          </div>
        )}

        {/* Center: Multi-Tab Code Editor */}
        <section
          className={`flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden min-w-0 ${
            showExplorer && showInspector
              ? 'lg:col-span-5 xl:col-span-7'
              : showExplorer
              ? 'lg:col-span-9 xl:col-span-10'
              : showInspector
              ? 'lg:col-span-8 xl:col-span-9'
              : 'lg:col-span-12'
          }`}
        >
          {/* Open File Tabs Strip */}
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1525] px-2 pt-1.5">
            <div className="flex items-center gap-1 overflow-x-auto min-w-0">
              {openTabs.length === 0 ? (
                <div className="px-3 py-1.5 text-xs font-mono text-slate-500">scratchpad</div>
              ) : (
                openTabs.map((tabPath) => {
                  const isActive = tabPath === activeFilePath;
                  const isDirty = dirtyPaths.has(tabPath);
                  const shortName = tabPath.split('/').pop() || tabPath;
                  return (
                    <div
                      key={tabPath}
                      className={`inline-flex items-center gap-1.5 rounded-t-md border-x border-t px-2.5 py-1.5 text-xs font-mono shrink-0 ${
                        isActive
                          ? 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A0F1C] text-slate-900 dark:text-white font-medium'
                          : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleSelectFile(tabPath)}
                        className="inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <FileCode2 className="h-3.5 w-3.5 text-blue-500 shrink-0" />
                        <span>{shortName}</span>
                        {isDirty && <span className="text-amber-500 font-bold">*</span>}
                      </button>
                      {openTabs.length > 1 && (
                        <button
                          type="button"
                          aria-label={`Close tab ${shortName}`}
                          onClick={() => handleCloseTab(tabPath)}
                          className="ml-0.5 rounded p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <div className="flex items-center gap-1.5 pb-1.5 shrink-0">
              <button
                type="button"
                onClick={handleCopy}
                aria-label="Copy Code"
                title="Copy Code"
                className="p-1.5 rounded text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleDownload}
                aria-label="Download file"
                title="Download File"
                className="p-1.5 rounded text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Active File Breadcrumb */}
          <div className="flex items-center justify-between px-3.5 py-1.5 text-[11px] font-mono text-slate-500 dark:text-slate-400 border-b border-slate-200/70 dark:border-slate-800/70 bg-white dark:bg-[#0B1120]">
            <span className="truncate">{activeFilePath || 'scratchpad'}</span>
            <span className="tabular-nums shrink-0">{code.split('\n').length} lines</span>
          </div>

          <div className="flex-1 min-h-[360px] p-2">
            <SyntaxCodeEditor
              code={code}
              language={language}
              onChange={handleEditorCodeChange}
              onCursorLineChange={onCursorLineChange}
              issues={combinedIssues}
              peers={peers}
              selfClientId={selfClientId}
            />
          </div>
        </section>

        {/* Right: AI Analysis & Diff Inspector */}
        {showInspector && (
          <section className="lg:col-span-4 xl:col-span-3 flex flex-col gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Analysis Results
                  {analysis && (
                    <span className="ml-1.5 font-normal text-slate-500 dark:text-slate-400 tabular-nums">
                      ({combinedIssues.length})
                    </span>
                  )}
                </h2>
              </div>

              {analysis && (
                <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-[#0B1120] p-1">
                  {(['issues', 'diff', 'insights'] as const).map((tabId) => (
                    <button
                      key={tabId}
                      type="button"
                      onClick={() => setResultTab(tabId)}
                      className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        resultTab === tabId
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {tabId === 'issues' ? 'Issues' : tabId === 'diff' ? 'Diff' : 'Tests'}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0D1424] p-3.5 min-h-[350px] max-h-[430px]">
              {analyzing ? (
                <div className="flex h-full flex-col items-center justify-center gap-3 text-center py-12">
                  <Loader2 className="h-7 w-7 animate-spin text-blue-600 dark:text-blue-400" />
                  <p className="text-xs font-medium text-slate-900 dark:text-slate-100">
                    Analyzing {activeFilePath || getLanguageById(language).label}...
                  </p>
                </div>
              ) : analysisError ? (
                <div className="rounded-lg border border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-3.5 text-xs text-red-800 dark:text-red-200">
                  <p className="font-semibold mb-1">Analysis Request Failed</p>
                  <p>{analysisError}</p>
                </div>
              ) : !analysis ? (
                <div className="flex h-full flex-col items-center justify-center text-center py-10 px-3">
                  <Code2 className="h-9 w-9 text-slate-400 dark:text-slate-600 mb-3" />
                  <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                    Run Code or Analyze &amp; Correct
                  </p>
                  <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                    Execute multi-file projects natively below, ask Codex to generate files, or click Analyze &amp; Correct for line-by-line debugging.
                  </p>
                </div>
              ) : resultTab === 'issues' ? (
                <div className="space-y-3">
                  {combinedIssues.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-8 text-center">
                      <CheckCircle2 className="h-10 w-10 text-emerald-500 mb-2.5" />
                      <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                        No Errors Found!
                      </h3>
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                        Your code looks clean. Complexity: {analysis.complexityScore}
                      </p>
                    </div>
                  ) : (
                    <>
                      <div className="space-y-2">
                        {combinedIssues.map((issue, idx) => (
                          <div
                            key={`issue-${idx}`}
                            className={`rounded-lg border p-3 text-xs ${
                              issue.severity === 'error'
                                ? 'border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/25'
                                : issue.severity === 'warning'
                                ? 'border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/25'
                                : 'border-blue-200 dark:border-blue-900/60 bg-blue-50/60 dark:bg-blue-950/25'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 font-semibold">
                              <span className="inline-flex items-center gap-1 text-slate-900 dark:text-slate-100">
                                {issue.severity === 'error' ? (
                                  <AlertCircle className="h-3.5 w-3.5 text-red-500" />
                                ) : issue.severity === 'warning' ? (
                                  <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />
                                ) : (
                                  <Info className="h-3.5 w-3.5 text-blue-500" />
                                )}
                                {issue.category}
                              </span>
                              <span className="font-mono text-slate-500 tabular-nums">Ln {issue.line}</span>
                            </div>
                            <p className="mt-1 font-medium text-slate-900 dark:text-slate-100">{issue.message}</p>
                            <p className="mt-1 text-slate-600 dark:text-slate-300">{issue.explanation}</p>
                          </div>
                        ))}
                      </div>

                      <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/25 p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                            {appliedFix ? 'Corrections Applied' : 'Automated Correction Ready'}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {appliedFix && previousCode !== null ? (
                              <button
                                type="button"
                                onClick={handleRevertFix}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-medium cursor-pointer"
                              >
                                <RotateCcw className="h-3 w-3" />
                                <span>Revert</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={handleApplyFix}
                                className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500 cursor-pointer"
                              >
                                <Sparkles className="h-3 w-3" />
                                <span>Apply Fix</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setResultTab('diff')}
                              className="inline-flex items-center gap-1 rounded-md border border-emerald-300 dark:border-emerald-800 px-2 py-1 text-[11px] font-medium text-emerald-800 dark:text-emerald-300 cursor-pointer"
                            >
                              <GitCompare className="h-3 w-3" />
                              <span>Diff</span>
                            </button>
                          </div>
                        </div>
                        <p className="mt-1.5 text-[11px] text-emerald-900 dark:text-emerald-200/90">
                          {analysis.correctionsSummary}
                        </p>
                      </div>
                    </>
                  )}
                </div>
              ) : resultTab === 'diff' ? (
                <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A0F1C] font-mono text-[11px] leading-5">
                  {diffLines.map((line, i) => (
                    <div
                      key={`diff-${i}`}
                      className={`flex px-2.5 whitespace-pre ${
                        line.type === 'added'
                          ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300'
                          : line.type === 'removed'
                          ? 'bg-red-500/15 text-red-800 dark:text-red-300'
                          : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <span className="w-6 shrink-0 opacity-60 tabular-nums">{line.oldLine ?? ''}</span>
                      <span className="w-6 shrink-0 opacity-60 tabular-nums">{line.newLine ?? ''}</span>
                      <span className="w-3 shrink-0 font-bold">
                        {line.type === 'added' ? '+' : line.type === 'removed' ? '-' : ' '}
                      </span>
                      <span>{line.content}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="space-y-3 text-xs">
                  <div>
                    <p className="font-semibold text-slate-800 dark:text-slate-200">Complexity</p>
                    <p className="font-mono text-slate-600 dark:text-slate-300 mt-0.5">{analysis.complexityScore}</p>
                  </div>
                  <div className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-2.5">
                    <p className="font-semibold text-slate-800 dark:text-slate-200">Suggested Tests</p>
                    {analysis.testCases.map((tc, i) => (
                      <div key={`tc-${i}`} className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A0F1C] p-2.5">
                        <p className="font-medium text-slate-900 dark:text-slate-100">{tc.name}</p>
                        <p className="font-mono text-[11px] text-slate-500 mt-0.5">
                          In: {tc.input} → Out: {tc.expectedOutput}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>
        )}
      </div>

      {/* Integrated Bottom Terminal: Output / Codex AI Agent / Problems */}
      <IdeBottomPanel
        activeTab={bottomTab}
        onTabChange={setBottomTab}
        executionOutput={executionOutput}
        running={running}
        stdinValue={stdinValue}
        onStdinChange={setStdinValue}
        onClearOutput={() => setExecutionOutput(null)}
        issues={combinedIssues}
        codexResult={codexResult}
        codexLoading={codexLoading}
        codexError={codexError}
        onRunCodex={handleRunCodex}
        onApplyCodexCode={handleApplyCodexCode}
      />

      <CommandPaletteModal
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        files={files}
        onSelectFile={handleSelectFile}
        onRunCode={handleRunCode}
        onAnalyzeCode={handleAnalyze}
        onFormatCode={handleFormat}
        onFocusCodex={() => setBottomTab('codex')}
      />
    </div>
  );
}
