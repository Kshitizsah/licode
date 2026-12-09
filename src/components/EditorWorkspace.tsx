import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  CheckCircle2,
  Code2,
  Columns2,
  Command,
  Copy,
  Download,
  FileCode2,
  GitCompare,
  History,
  Info,
  Loader2,
  PanelLeft,
  PanelRight,
  Play,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Users,
  Wand2,
  Wifi,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import type {
  AnalysisResponse,
  CheckpointItem,
  CodeIssue,
  CodexResult,
  CollaboratorPeer,
  ExecutionOutput,
  FileTreeNode,
  FixUntilGreenResult,
  PluginItem,
  ReplayFrame,
  RepositoryItem,
  SavedReplay,
  TraceExecutionResult,
  WorkspaceFileRecord,
} from '../types';
import {
  computeLineDiff,
  formatCodeSnippet,
  runInstantLocalDiagnostics,
  runPluginDiagnostics,
} from '../utils/codeDiagnostics';
import { detectLanguageFromFilename, getLanguageById, SUPPORTED_LANGUAGES } from '../utils/languages';
import { detectProgramNeedsInput } from '../utils/stdinDetector';
import { replaceInContent, type RunMetricPoint } from '../utils/workspaceSearch';
import { CommandPaletteModal } from './CommandPaletteModal';
import { FileExplorerPanel } from './FileExplorerPanel';
import { GlobalSearchModal } from './GlobalSearchModal';
import { HistoryReplayModal } from './HistoryReplayModal';
import { IdeBottomPanel, type BottomPanelTab, type LiveTerminalSegment } from './IdeBottomPanel';
import { SyntaxCodeEditor } from './SyntaxCodeEditor';

interface EditorWorkspaceProps {
  repositories: RepositoryItem[];
  activeRepoId: string;
  onSelectRepo: (repoId: string) => void;
  code: string;
  language: string;
  onCodeChange: (nextCode: string, filePath?: string) => void;
  onLanguageChange: (nextLanguage: string, filePath?: string) => void;
  onCursorLineChange: (line: number, selectionEndLine?: number) => void;
  onActiveFileChange: (filePath: string) => void;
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
  onActiveFileChange,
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

  // Draggable Resizable Pane Dimensions (zero-lag clamped state)
  const [explorerWidth, setExplorerWidth] = useState(215);
  const [inspectorWidth, setInspectorWidth] = useState(310);
  const [bottomHeight, setBottomHeight] = useState(245);

  // Split-Screen Secondary Editor State
  const [splitFilePath, setSplitFilePath] = useState<string | null>(null);
  const [splitCode, setSplitCode] = useState<string>('');
  const [splitLanguage, setSplitLanguage] = useState<string>('python');

  // Modals: Command Palette, Global Search, Checkpoints & Code Replay
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyInitialTab, setHistoryInitialTab] = useState<'checkpoints' | 'replay'>('checkpoints');
  const [jumpToLine, setJumpToLine] = useState<{ line: number; seq: number } | null>(null);

  // Inline Ghost Autocomplete (debounced, cancellable, zero typing lag)
  const [ghostEnabled, setGhostEnabled] = useState(true);
  const [ghostText, setGhostText] = useState('');
  const [cursorOffset, setCursorOffset] = useState(0);
  const ghostAbortRef = useRef<AbortController | null>(null);

  // Checkpoints & Code Replay Recording
  const [checkpoints, setCheckpoints] = useState<CheckpointItem[]>([]);
  const [recording, setRecording] = useState(false);
  const [recordedFrames, setRecordedFrames] = useState<ReplayFrame[]>([]);
  const [loadedReplay, setLoadedReplay] = useState<SavedReplay | null>(null);

  // AI Analysis & Diff state
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<AnalysisResponse | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [previousCode, setPreviousCode] = useState<string | null>(null);
  const [resultTab, setResultTab] = useState<ResultTab>('issues');
  const [appliedFix, setAppliedFix] = useState(false);

  // Runner, Adaptive Manual Input, Scorecard, Codex, Fix-Until-Green & Algorithm X-Ray state
  const [bottomTab, setBottomTab] = useState<BottomPanelTab>('output');
  const [running, setRunning] = useState(false);
  const [liveRunning, setLiveRunning] = useState(false);
  const [liveSegments, setLiveSegments] = useState<LiveTerminalSegment[]>([]);
  const [manualInputOpen, setManualInputOpen] = useState(false);
  const [executionOutput, setExecutionOutput] = useState<ExecutionOutput | null>(null);
  const [previousRunMetric, setPreviousRunMetric] = useState<RunMetricPoint | null>(null);
  const [currentRunMetric, setCurrentRunMetric] = useState<RunMetricPoint | null>(null);
  const [stdinValue, setStdinValue] = useState('');

  const [codexLoading, setCodexLoading] = useState(false);
  const [codexResult, setCodexResult] = useState<CodexResult | null>(null);
  const [codexError, setCodexError] = useState<string | null>(null);

  const [fixLoopLoading, setFixLoopLoading] = useState(false);
  const [fixLoopResult, setFixLoopResult] = useState<FixUntilGreenResult | null>(null);

  const [traceLoading, setTraceLoading] = useState(false);
  const [traceResult, setTraceResult] = useState<TraceExecutionResult | null>(null);
  const [traceStepIdx, setTraceStepIdx] = useState(0);

  const filesMapRef = useRef<Map<string, WorkspaceFileRecord>>(new Map());
  const execWsRef = useRef<WebSocket | null>(null);
  const liveAccumRef = useRef<{ stdout: string; stderr: string; ranFile: string }>({
    stdout: '',
    stderr: '',
    ranFile: '',
  });
  const codeRef = useRef(code);
  codeRef.current = code;

  const stdinDetection = useMemo(
    () => detectProgramNeedsInput(code, language),
    [code, language]
  );

  const appendLiveSegment = useCallback((kind: LiveTerminalSegment['kind'], text: string) => {
    if (!text) return;
    setLiveSegments((prev) => {
      const last = prev[prev.length - 1];
      if (last && last.kind === kind && kind !== 'stdin') {
        const next = [...prev];
        next[next.length - 1] = { ...last, text: `${last.text}${text}` };
        return next;
      }
      return [
        ...prev.slice(-200),
        { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, kind, text },
      ];
    });
  }, []);

  useEffect(() => {
    return () => {
      if (execWsRef.current) {
        try {
          if (execWsRef.current.readyState === WebSocket.OPEN) {
            execWsRef.current.send(JSON.stringify({ type: 'exec:kill' }));
          }
          execWsRef.current.close();
        } catch {
          // Ignore close errors
        }
        execWsRef.current = null;
      }
    };
  }, []);

  const syncFilesState = useCallback((records: WorkspaceFileRecord[], tree: FileTreeNode[]) => {
    setFiles(records);
    setFileTree(tree);
    const map = new Map<string, WorkspaceFileRecord>();
    for (const r of records) {
      map.set(r.path, r);
    }
    filesMapRef.current = map;
  }, []);

  const recordReplayFrame = useCallback(
    (label: string, snapshotCode: string) => {
      if (!recording) return;
      setRecordedFrames((prev) => {
        const last = prev[prev.length - 1];
        if (last && last.code === snapshotCode && last.label === label) return prev;
        return [...prev.slice(-79), { timestamp: Date.now(), label, code: snapshotCode }];
      });
    },
    [recording]
  );

  // Load shared ?replay=<id> from URL if present
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const replayId = params.get('replay');
    if (!replayId) return;
    fetch(`/api/replays/${encodeURIComponent(replayId)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && Array.isArray(data.frames)) {
          setLoadedReplay(data as SavedReplay);
          setHistoryInitialTab('replay');
          setHistoryOpen(true);
        }
      })
      .catch(() => {});
  }, []);

  const fetchCheckpoints = useCallback(async (repoId: string) => {
    try {
      const res = await fetch(`/api/repos/${encodeURIComponent(repoId)}/checkpoints`);
      if (res.ok) {
        const data = await res.json();
        setCheckpoints((data.checkpoints ?? []) as CheckpointItem[]);
      }
    } catch {
      // Non-blocking
    }
  }, []);

  const createCheckpoint = useCallback(
    async (label: string, summary?: string, silent = false) => {
      if (!activeRepoId) return;
      try {
        const res = await fetch(`/api/repos/${encodeURIComponent(activeRepoId)}/checkpoints`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ label, summary }),
        });
        if (res.ok) {
          const data = await res.json();
          setCheckpoints((data.checkpoints ?? []) as CheckpointItem[]);
          if (!silent) toast.success(`Saved checkpoint "${label}"`);
        }
      } catch {
        if (!silent) toast.error('Unable to save checkpoint.');
      }
    },
    [activeRepoId]
  );

  // Load workspace files & checkpoints whenever activeRepoId changes
  useEffect(() => {
    if (!activeRepoId) return;
    let cancelled = false;
    fetchCheckpoints(activeRepoId);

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
          onActiveFileChange(firstFile.path);
          setOpenTabs([firstFile.path]);
          setDirtyPaths(new Set());
          setSplitFilePath(null);
          onCodeChange(firstFile.content, firstFile.path);
          onLanguageChange(firstFile.language || detectLanguageFromFilename(firstFile.path), firstFile.path);
          setAnalysis(null);
          setExecutionOutput(null);
          setLiveSegments([]);
          setLiveRunning(false);
          setManualInputOpen(false);
          setTraceResult(null);
          setFixLoopResult(null);
          setPreviousRunMetric(null);
          setCurrentRunMetric(null);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeRepoId, syncFilesState, fetchCheckpoints, onActiveFileChange]);

  const handleSaveFile = useCallback(
    async (filePath: string, content: string, fileLang: string, silent = false) => {
      if (!activeRepoId || !filePath) return;
      try {
        const res = await fetch(`/api/repos/${encodeURIComponent(activeRepoId)}/files`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: filePath, content, language: fileLang }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Save failed.');
        syncFilesState(data.files ?? [], data.tree ?? []);
        setDirtyPaths((prev) => {
          const next = new Set(prev);
          next.delete(filePath);
          return next;
        });
        if (!silent) toast.success(`Saved ${filePath}`);
      } catch (err) {
        if (!silent) toast.error(err instanceof Error ? err.message : 'Unable to save file.');
      }
    },
    [activeRepoId, syncFilesState]
  );

  const handleSaveActiveFile = useCallback(
    async (silent = false) => {
      await handleSaveFile(activeFilePath, code, language, silent);
    },
    [handleSaveFile, activeFilePath, code, language]
  );

  // Global IDE Keyboard shortcuts (Ctrl/Cmd+K Palette, Ctrl/Cmd+Shift+F Search, Ctrl/Cmd+S Save)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      } else if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSaveActiveFile(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSaveActiveFile]);

  // Debounced Inline Ghost-Text Autocomplete (750ms idle pause, AbortController-safe)
  useEffect(() => {
    setGhostText('');
    if (!ghostEnabled || !code.trim() || cursorOffset < 8 || code.length > 40_000) return;

    const timer = window.setTimeout(async () => {
      ghostAbortRef.current?.abort();
      const controller = new AbortController();
      ghostAbortRef.current = controller;
      try {
        const res = await fetch('/api/complete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            prefix: code.slice(0, cursorOffset),
            suffix: code.slice(cursorOffset),
            language,
            filePath: activeFilePath,
          }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as { completion?: string };
        if (data.completion && data.completion.trim()) {
          setGhostText(data.completion);
        }
      } catch {
        // Silently ignore aborted requests
      }
    }, 800);

    return () => {
      window.clearTimeout(timer);
      ghostAbortRef.current?.abort();
    };
  }, [code, cursorOffset, language, activeFilePath, ghostEnabled]);

  const handleAcceptGhost = () => {
    if (!ghostText) return;
    const next = `${code.slice(0, cursorOffset)}${ghostText}${code.slice(cursorOffset)}`;
    const nextCursor = cursorOffset + ghostText.length;
    setGhostText('');
    handleEditorCodeChange(next);
    setCursorOffset(nextCursor);
  };

  // Smooth Draggable Split-Pane Resize Helpers (zero React thrash)
  const startColumnResize = (target: 'explorer' | 'inspector') => (e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const initial = target === 'explorer' ? explorerWidth : inspectorWidth;

    const onMove = (ev: PointerEvent) => {
      const delta = ev.clientX - startX;
      if (target === 'explorer') {
        setExplorerWidth(Math.max(170, Math.min(340, initial + delta)));
      } else {
        setInspectorWidth(Math.max(250, Math.min(480, initial - delta)));
      }
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startBottomResize = (e: React.PointerEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const initial = bottomHeight;
    const onMove = (ev: PointerEvent) => {
      const delta = startY - ev.clientY;
      setBottomHeight(Math.max(165, Math.min(440, initial + delta)));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleSelectFile = useCallback(
    async (filePath: string) => {
      if (filePath === activeFilePath) return;
      if (activeFilePath && dirtyPaths.has(activeFilePath)) {
        await handleSaveActiveFile(true);
      }
      const target = filesMapRef.current.get(filePath);
      if (!target || target.type !== 'file') return;

      setActiveFilePath(filePath);
      onActiveFileChange(filePath);
      setOpenTabs((prev) => (prev.includes(filePath) ? prev : [...prev, filePath]));
      onCodeChange(target.content, filePath);
      onLanguageChange(target.language || detectLanguageFromFilename(filePath), filePath);
      setAnalysis(null);
      setAnalysisError(null);
      setAppliedFix(false);
      setTraceResult(null);
      setGhostText('');
    },
    [activeFilePath, dirtyPaths, handleSaveActiveFile, onActiveFileChange, onCodeChange, onLanguageChange]
  );

  const handleToggleSplitEditor = () => {
    if (splitFilePath) {
      setSplitFilePath(null);
      return;
    }
    const candidate =
      files.find((f) => f.type === 'file' && f.path !== activeFilePath) ||
      files.find((f) => f.type === 'file');
    if (!candidate) {
      toast.info('Create a second file to use Split-Screen mode.');
      return;
    }
    setSplitFilePath(candidate.path);
    setSplitCode(candidate.content);
    setSplitLanguage(candidate.language || detectLanguageFromFilename(candidate.path));
  };

  const handleSelectSplitFile = (nextPath: string) => {
    const rec = filesMapRef.current.get(nextPath);
    if (!rec || rec.type !== 'file') return;
    setSplitFilePath(nextPath);
    setSplitCode(rec.content);
    setSplitLanguage(rec.language || detectLanguageFromFilename(nextPath));
  };

  const handleCloseTab = (tabPath: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const remaining = openTabs.filter((t) => t !== tabPath);
    setOpenTabs(remaining);
    if (tabPath === activeFilePath && remaining.length > 0) {
      handleSelectFile(remaining[remaining.length - 1]);
    }
  };

  const handleCreateNode = async (nodePath: string, type: 'file' | 'folder', initialContent = '') => {
    if (!activeRepoId) return;
    try {
      const detectedLang = type === 'file' ? detectLanguageFromFilename(nodePath) : null;
      const res = await fetch(`/api/repos/${encodeURIComponent(activeRepoId)}/files`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: nodePath, type, language: detectedLang, content: initialContent }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Unable to create ${type}.`);
      syncFilesState(data.files ?? [], data.tree ?? []);
      toast.success(`Created ${type} "${data.createdPath}"`);

      if (type === 'file' && data.createdPath) {
        const createdRec = (data.files as WorkspaceFileRecord[]).find((f) => f.path === data.createdPath);
        if (createdRec) {
          setActiveFilePath(createdRec.path);
          onActiveFileChange(createdRec.path);
          setOpenTabs((prev) => (prev.includes(createdRec.path) ? prev : [...prev, createdRec.path]));
          onCodeChange(createdRec.content, createdRec.path);
          onLanguageChange(createdRec.language || detectLanguageFromFilename(createdRec.path), createdRec.path);
        }
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `Unable to create ${type}.`);
    }
  };

  const handleRenameNode = async (oldPath: string, newPath: string) => {
    if (!activeRepoId) return;
    try {
      const res = await fetch(`/api/repos/${encodeURIComponent(activeRepoId)}/files`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: oldPath, newPath }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Rename failed.');
      syncFilesState(data.files ?? [], data.tree ?? []);
      setOpenTabs((prev) => prev.map((t) => (t === oldPath ? newPath : t)));
      if (activeFilePath === oldPath) {
        setActiveFilePath(newPath);
        onActiveFileChange(newPath);
        onLanguageChange(detectLanguageFromFilename(newPath), newPath);
      }
      toast.success(`Renamed to ${newPath}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to rename.');
    }
  };

  const handleDeleteNode = async (targetPath: string) => {
    if (!activeRepoId) return;
    try {
      const res = await fetch(
        `/api/repos/${encodeURIComponent(activeRepoId)}/files?path=${encodeURIComponent(targetPath)}`,
        { method: 'DELETE' }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Delete failed.');
      syncFilesState(data.files ?? [], data.tree ?? []);
      if (splitFilePath === targetPath) setSplitFilePath(null);
      setOpenTabs((prev) => {
        const next = prev.filter((t) => t !== targetPath && !t.startsWith(`${targetPath}/`));
        if (activeFilePath === targetPath || activeFilePath.startsWith(`${targetPath}/`)) {
          const fallback = (data.files as WorkspaceFileRecord[]).find((f) => f.type === 'file');
          if (fallback) {
            setActiveFilePath(fallback.path);
            onActiveFileChange(fallback.path);
            onCodeChange(fallback.content, fallback.path);
            onLanguageChange(fallback.language || detectLanguageFromFilename(fallback.path), fallback.path);
            return next.includes(fallback.path) ? next : [...next, fallback.path];
          }
        }
        return next;
      });
      toast.success(`Deleted ${targetPath}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to delete.');
    }
  };

  const handleEditorCodeChange = (nextCode: string) => {
    onCodeChange(nextCode, activeFilePath);
    if (activeFilePath) {
      const existing = filesMapRef.current.get(activeFilePath);
      if (existing) {
        filesMapRef.current.set(activeFilePath, { ...existing, content: nextCode });
      }
      setDirtyPaths((prev) => {
        const next = new Set(prev);
        next.add(activeFilePath);
        return next;
      });
    }
    recordReplayFrame(`Edited ${activeFilePath}`, nextCode);
  };

  // Global Replace Across All Workspace Files
  const handleGlobalReplaceAll = async (
    query: string,
    replacement: string,
    options: { caseSensitive: boolean; useRegex: boolean }
  ) => {
    let totalReplaced = 0;
    let touchedFiles = 0;
    for (const f of files) {
      if (f.type !== 'file') continue;
      const source = f.path === activeFilePath ? code : f.content;
      const res = replaceInContent(source, query, replacement, options);
      if (res.count > 0) {
        totalReplaced += res.count;
        touchedFiles += 1;
        await handleSaveFile(f.path, res.updated, f.language || detectLanguageFromFilename(f.path), true);
        if (f.path === activeFilePath) {
          onCodeChange(res.updated, activeFilePath);
        }
        if (f.path === splitFilePath) {
          setSplitCode(res.updated);
        }
      }
    }
    if (totalReplaced > 0) {
      toast.success(`Replaced ${totalReplaced} match${totalReplaced === 1 ? '' : 'es'} across ${touchedFiles} file${touchedFiles === 1 ? '' : 's'}.`);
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
    const aiLines = new Set(aiIssues.map((i) => i.line));
    const freshStatic = localStaticIssues.filter((i) => !aiLines.has(i.line));
    return [...aiIssues, ...freshStatic, ...pluginIssues].sort((a, b) => a.line - b.line);
  }, [analysis, localStaticIssues, pluginIssues]);

  const diffLines = useMemo(() => {
    if (!analysis) return [];
    const base = appliedFix && previousCode !== null ? previousCode : code;
    return computeLineDiff(base, analysis.correctedCode);
  }, [analysis, appliedFix, previousCode, code]);

  const startLiveInteractiveRun = async () => {
    if (activeFilePath && dirtyPaths.has(activeFilePath)) {
      await handleSaveActiveFile(true);
    }
    const ranFile = activeFilePath || `main.${getLanguageById(language).extension}`;
    setBottomTab('output');
    setManualInputOpen(false);
    setLiveSegments([]);
    setExecutionOutput(null);
    liveAccumRef.current = { stdout: '', stderr: '', ranFile };

    const ensureExecSocket = (): Promise<WebSocket> =>
      new Promise((resolve, reject) => {
        if (execWsRef.current && execWsRef.current.readyState === WebSocket.OPEN) {
          resolve(execWsRef.current);
          return;
        }
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
        execWsRef.current = ws;

        ws.addEventListener('open', () => resolve(ws), { once: true });
        ws.addEventListener('error', () => reject(new Error('Live terminal connection failed.')), {
          once: true,
        });
        ws.addEventListener('message', (event) => {
          try {
            const msg = JSON.parse(event.data);
            if (msg.type === 'exec:stdout' && typeof msg.data === 'string') {
              liveAccumRef.current.stdout += msg.data;
              appendLiveSegment('stdout', msg.data);
            } else if (msg.type === 'exec:stderr' && typeof msg.data === 'string') {
              liveAccumRef.current.stderr += msg.data;
              appendLiveSegment('stderr', msg.data);
            } else if (msg.type === 'exec:exit') {
              setLiveRunning(false);
              const exitCode = Number(msg.exitCode ?? 0);
              const durationMs = Number(msg.durationMs ?? 0);
              const runtimeLabel = String(msg.runtimeLabel || 'Live Interactive');
              const typed: ExecutionOutput = {
                stdout: liveAccumRef.current.stdout,
                stderr: liveAccumRef.current.stderr,
                exitCode,
                durationMs,
                runtime: 'native',
                runtimeLabel,
                ranFile: liveAccumRef.current.ranFile,
              };
              setExecutionOutput(typed);
              const nextMetric: RunMetricPoint = {
                durationMs,
                exitCode,
                issueCount: combinedIssues.length,
                complexity: analysis?.complexityScore,
                timestamp: Date.now(),
              };
              setCurrentRunMetric((prev) => {
                if (prev) setPreviousRunMetric(prev);
                return nextMetric;
              });
              recordReplayFrame(`Ran ${liveAccumRef.current.ranFile} (exit ${exitCode})`, codeRef.current);
              if (exitCode === 0) {
                toast.success(`Executed cleanly in ${durationMs}ms`);
              } else {
                toast.error(`Exited with code ${exitCode}`);
              }
            }
          } catch {
            // Ignore non-JSON frames
          }
        });
        ws.addEventListener('close', () => {
          setLiveRunning(false);
          if (execWsRef.current === ws) execWsRef.current = null;
        });
      });

    try {
      const ws = await ensureExecSocket();
      setLiveRunning(true);
      ws.send(
        JSON.stringify({
          type: 'exec:start',
          repoId: activeRepoId,
          code,
          language,
          entryPath: activeFilePath || undefined,
        })
      );
    } catch (err) {
      setLiveRunning(false);
      const message = err instanceof Error ? err.message : 'Unable to start live interactive run.';
      appendLiveSegment('stderr', `${message}\n`);
      toast.error(message);
    }
  };

  const handleSendLiveStdin = (line: string) => {
    if (!liveRunning) return;
    appendLiveSegment('stdin', `${line}\n`);
    if (execWsRef.current && execWsRef.current.readyState === WebSocket.OPEN) {
      execWsRef.current.send(JSON.stringify({ type: 'exec:stdin', data: line }));
    }
  };

  const handleSendLiveEof = () => {
    if (!liveRunning) return;
    if (execWsRef.current && execWsRef.current.readyState === WebSocket.OPEN) {
      execWsRef.current.send(JSON.stringify({ type: 'exec:eof' }));
    }
  };

  const handleStopLiveRun = () => {
    if (execWsRef.current && execWsRef.current.readyState === WebSocket.OPEN) {
      execWsRef.current.send(JSON.stringify({ type: 'exec:kill' }));
    }
    setLiveRunning(false);
    appendLiveSegment('stderr', '\n^C Stopped by user.\n');
  };

  // Execute Active File + Sibling Workspace Files (adapts automatically to whether program needs manual input!)
  const handleRunCode = async (options?: { forceBatch?: boolean; forceLive?: boolean }) => {
    if (!code.trim()) {
      toast.error('Write some code before running.');
      return;
    }

    // 1. Live interactive execution when forced OR when program reads stdin with no preset input
    const shouldRunLive =
      Boolean(options?.forceLive) ||
      (!options?.forceBatch &&
        stdinDetection.needsInput &&
        stdinValue.trim().length === 0 &&
        stdinDetection.supportsLiveInteractive);

    if (shouldRunLive) {
      await startLiveInteractiveRun();
      return;
    }

    // 2. Non-native cloud sandbox languages that require input: reveal Manual Input box cleanly
    if (
      !options?.forceBatch &&
      stdinDetection.needsInput &&
      stdinValue.trim().length === 0 &&
      !stdinDetection.supportsLiveInteractive
    ) {
      setBottomTab('output');
      setManualInputOpen(true);
      toast.info('This program reads input — enter values in Manual Input and click Run with Input.');
      return;
    }

    // 3. Fast instant batch execution (no manual input needed, or preset Manual Input supplied)
    if (activeFilePath && dirtyPaths.has(activeFilePath)) {
      await handleSaveActiveFile(true);
    }

    setBottomTab('output');
    setManualInputOpen(false);
    setLiveSegments([]);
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
      if (!res.ok) throw new Error(data.error || 'Execution failed.');

      const typed = {
        ...(data as ExecutionOutput),
        ranFile: activeFilePath || `main.${getLanguageById(language).extension}`,
      };
      setExecutionOutput(typed);

      const nextMetric: RunMetricPoint = {
        durationMs: typed.durationMs,
        exitCode: typed.exitCode,
        issueCount: combinedIssues.length,
        complexity: analysis?.complexityScore,
        timestamp: Date.now(),
      };
      setCurrentRunMetric((prev) => {
        if (prev) setPreviousRunMetric(prev);
        return nextMetric;
      });
      recordReplayFrame(`Ran ${activeFilePath} (exit ${typed.exitCode})`, code);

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

  // Run Algorithm X-Ray Live Execution Tracer
  const handleRunTrace = async () => {
    if (!code.trim()) {
      toast.error('Write code before tracing execution.');
      return;
    }
    if (activeFilePath && dirtyPaths.has(activeFilePath)) {
      await handleSaveActiveFile(true);
    }
    setBottomTab('xray');
    setTraceLoading(true);
    try {
      const res = await fetch('/api/trace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code,
          language,
          repoId: activeRepoId,
          entryPath: activeFilePath,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Execution trace failed.');
      const typed = data as TraceExecutionResult;
      setTraceResult(typed);
      setTraceStepIdx(0);
      toast.success(`Captured ${typed.steps.length} execution trace steps (${typed.durationMs}ms).`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to trace execution.');
    } finally {
      setTraceLoading(false);
    }
  };

  // Run Autonomous "Fix-Until-Green" Test/Repair Loop
  const handleRunFixUntilGreen = async () => {
    if (!code.trim()) {
      toast.error('Write code before running Fix-Until-Green.');
      return;
    }
    setBottomTab('codex');
    setFixLoopLoading(true);
    setFixLoopResult(null);

    try {
      // Auto-save safety checkpoint before autonomous edits
      await handleSaveActiveFile(true);
      await createCheckpoint(`Before Fix-Until-Green (${activeFilePath})`, 'Automatic safety checkpoint', true);

      const res = await fetch('/api/fix-until-green', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code,
          language,
          repoId: activeRepoId,
          entryPath: activeFilePath,
          stdin: stdinValue,
          maxIterations: 3,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Fix-Until-Green failed.');

      const typed = data as FixUntilGreenResult;
      setFixLoopResult(typed);
      if (typed.changed && typed.finalCode) {
        setPreviousCode(code);
        handleEditorCodeChange(typed.finalCode);
        await handleSaveFile(activeFilePath, typed.finalCode, language, true);
        recordReplayFrame('Fix-Until-Green patch applied', typed.finalCode);
      }
      if (typed.passed) {
        toast.success(`Fix-Until-Green passed in ${typed.iterations.length} step${typed.iterations.length === 1 ? '' : 's'}!`);
      } else {
        toast.info('Fix-Until-Green completed max iterations — inspect steps below.');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Fix-Until-Green unavailable.');
    } finally {
      setFixLoopLoading(false);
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
        body: JSON.stringify({ code, language, repoId: activeRepoId || undefined }),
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
        toast.success(`Found ${typed.issues.length} issue${typed.issues.length === 1 ? '' : 's'} (${speedNote}).`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to complete code analysis.';
      setAnalysisError(message);
      toast.error(message);
    } finally {
      setAnalyzing(false);
    }
  };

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
    await createCheckpoint(`Before Codex (${codex.targetPath})`, codex.summary.slice(0, 120), true);
    if (codex.action === 'create_file' && codex.targetPath && codex.targetPath !== activeFilePath) {
      await handleCreateNode(codex.targetPath, 'file', codex.updatedCode);
      return;
    }
    handleEditorCodeChange(codex.updatedCode);
    await handleSaveFile(activeFilePath, codex.updatedCode, language, true);
    toast.success(`Applied Codex update to ${activeFilePath || 'editor'}.`);
  };

  const handleApplyFix = async () => {
    if (!analysis) return;
    await createCheckpoint(`Before Auto-Fix (${activeFilePath})`, analysis.correctionsSummary.slice(0, 120), true);
    setPreviousCode(code);
    handleEditorCodeChange(analysis.correctedCode);
    await handleSaveFile(activeFilePath, analysis.correctedCode, language, true);
    setAppliedFix(true);
    toast.success('Applied corrected code (safety checkpoint saved).');

    if (analysis.runId) {
      fetch(`/api/analyze/${encodeURIComponent(analysis.runId)}/applied`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repoId: activeRepoId }),
      })
        .then(() => onAnalysisComplete())
        .catch(() => {});
    }
  };

  const handleRestoreCheckpoint = async (checkpointId: string) => {
    if (!activeRepoId) return;
    try {
      const res = await fetch(
        `/api/repos/${encodeURIComponent(activeRepoId)}/checkpoints/${encodeURIComponent(checkpointId)}/restore`,
        { method: 'POST' }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Restore failed.');
      syncFilesState(data.files ?? [], data.tree ?? []);
      const restoredActive =
        (data.files as WorkspaceFileRecord[]).find((f) => f.path === activeFilePath) ||
        (data.files as WorkspaceFileRecord[]).find((f) => f.type === 'file');
      if (restoredActive) {
        setActiveFilePath(restoredActive.path);
        onCodeChange(restoredActive.content, restoredActive.path);
        onLanguageChange(restoredActive.language || detectLanguageFromFilename(restoredActive.path), restoredActive.path);
      }
      setDirtyPaths(new Set());
      setHistoryOpen(false);
      toast.success(`Restored checkpoint "${data.restoredLabel}"`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to restore checkpoint.');
    }
  };

  const handleSaveAndShareReplay = async (title: string): Promise<string | null> => {
    const framesToSave =
      recordedFrames.length > 0
        ? recordedFrames
        : [{ timestamp: Date.now(), label: `Snapshot ${activeFilePath}`, code }];
    try {
      const res = await fetch('/api/replays', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          repoId: activeRepoId,
          title,
          filePath: activeFilePath,
          language,
          frames: framesToSave,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to save replay.');
      const url = `${window.location.origin}${data.sharePath}`;
      toast.success(`Code Replay saved (${data.frameCount} frames).`);
      return url;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save replay.');
      return null;
    }
  };

  const handleExportZip = () => {
    if (!activeRepoId) return;
    const link = document.createElement('a');
    link.href = `/api/repos/${encodeURIComponent(activeRepoId)}/export.zip`;
    link.download = `${activeRepoId}.zip`;
    link.click();
    toast.success('Downloading workspace ZIP archive...');
  };

  const handleUndoFix = () => {
    if (previousCode === null) return;
    handleEditorCodeChange(previousCode);
    setAppliedFix(false);
    toast.info('Reverted to original code.');
  };

  const handleFormat = () => {
    const formatted = formatCodeSnippet(code, language);
    handleEditorCodeChange(formatted);
    toast.success('Formatted code cleanly.');
  };

  const handleCopyCode = async () => {
    await navigator.clipboard.writeText(code);
    toast.success('Copied code to clipboard.');
  };

  const handleDownloadFile = () => {
    const langDef = getLanguageById(language);
    const filename = activeFilePath.split('/').pop() || `licode_solution.${langDef.extension}`;
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyRoomLink = async () => {
    const url = `${window.location.origin}/?room=${encodeURIComponent(activeRepoId)}`;
    await navigator.clipboard.writeText(url);
    toast.success('Copied live collaboration room link.');
  };

  const paletteCommands = useMemo(
    () => [
      { id: 'run', label: 'Run Active File in Sandbox', hint: 'Execute & view output', run: () => void handleRunCode() },
      { id: 'xray', label: 'Algorithm X-Ray: Trace & Visualize', hint: 'Step through variables', run: () => void handleRunTrace() },
      { id: 'fix-green', label: 'Fix-Until-Green Autonomous Loop', hint: 'Run -> Patch -> Pass', run: () => void handleRunFixUntilGreen() },
      { id: 'analyze', label: 'AI Analyze & Correct File', hint: 'Flash-Lite patch check', run: () => void handleAnalyze() },
      { id: 'search', label: 'Search & Replace Across Files', hint: 'Ctrl/Cmd + Shift + F', run: () => setSearchOpen(true) },
      { id: 'split', label: splitFilePath ? 'Close Split-Screen Editor' : 'Open Split-Screen Editor', hint: 'Side-by-side files', run: handleToggleSplitEditor },
      { id: 'preview', label: 'Open Live Web Preview Sandbox', hint: 'HTML / CSS / JS', run: () => setBottomTab('preview') },
      { id: 'checkpoints', label: 'Workspace Checkpoints & Code Replay', hint: 'Snapshots & share', run: () => { setLoadedReplay(null); setHistoryInitialTab('checkpoints'); setHistoryOpen(true); } },
      { id: 'zip', label: 'Export Entire Project as ZIP', hint: 'Download archive', run: handleExportZip },
      { id: 'ghost', label: ghostEnabled ? 'Disable Inline Ghost Autocomplete' : 'Enable Inline Ghost Autocomplete', hint: 'Tab-to-accept AI', run: () => setGhostEnabled((v) => !v) },
      { id: 'save', label: 'Save Active File', hint: 'Ctrl/Cmd + S', run: () => void handleSaveActiveFile(false) },
      { id: 'format', label: 'Format Active File', hint: 'Deterministic formatter', run: handleFormat },
    ],
    [splitFilePath, ghostEnabled, activeRepoId, activeFilePath, code, language]
  );

  const activeTraceLine =
    bottomTab === 'xray' && traceResult && traceResult.steps[traceStepIdx]
      ? traceResult.steps[traceStepIdx].line
      : null;

  return (
    <div className="flex flex-col gap-3">
      {/* Compact Single-Row IDE Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-3 py-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setShowExplorer((v) => !v)}
            aria-label={showExplorer ? 'Hide file explorer' : 'Show file explorer'}
            title="Toggle File Explorer"
            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
              showExplorer
                ? 'border-blue-500/40 bg-blue-500/10 text-blue-600 dark:text-blue-400'
                : 'border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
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
            className="h-8 max-w-[168px] rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 text-xs font-medium text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none cursor-pointer"
          >
            {repositories.map((repo) => (
              <option key={repo.id} value={repo.id}>
                {repo.name}
              </option>
            ))}
          </select>

          <label className="sr-only" htmlFor="lang-select">
            Programming language
          </label>
          <select
            id="lang-select"
            aria-label="Programming language"
            value={language}
            onChange={(e) => onLanguageChange(e.target.value, activeFilePath)}
            className="h-8 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 text-xs font-medium text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none cursor-pointer"
          >
            {SUPPORTED_LANGUAGES.map((lang) => (
              <option key={lang.id} value={lang.id}>
                {lang.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => void handleRunCode()}
            disabled={running || liveRunning}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
          >
            {running || liveRunning ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Play className="h-3.5 w-3.5 fill-current" />
            )}
            <span>{liveRunning ? 'Waiting for Input...' : running ? 'Running...' : 'Run Code'}</span>
          </button>

          <button
            type="button"
            onClick={handleAnalyze}
            disabled={analyzing}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
          >
            {analyzing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            <span>{analyzing ? 'Analyzing...' : 'Analyze & Correct'}</span>
          </button>

          <button
            type="button"
            onClick={() => handleSaveActiveFile(false)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Save className="h-3.5 w-3.5" />
            <span>Save</span>
            {dirtyPaths.has(activeFilePath) && <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />}
          </button>

          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            aria-label="Open command palette"
            title="Command Palette (Ctrl/Cmd + K)"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Command className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">Palette</span>
          </button>
        </div>

        {/* Right Utility Icons + Live Sync */}
        <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            aria-label="Search across workspace files"
            title="Search & Replace Across Files (Ctrl/Cmd + Shift + F)"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Search className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={handleToggleSplitEditor}
            aria-label={splitFilePath ? 'Close split editor' : 'Open split-screen editor'}
            title="Toggle Split-Screen Editor"
            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border cursor-pointer ${
              splitFilePath
                ? 'border-blue-500/50 bg-blue-500/15 text-blue-600 dark:text-blue-400'
                : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Columns2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              setLoadedReplay(null);
              setHistoryInitialTab('checkpoints');
              setHistoryOpen(true);
            }}
            aria-label="Checkpoints and code replay"
            title="Workspace Checkpoints & Shareable Code Replay"
            className={`relative inline-flex h-8 w-8 items-center justify-center rounded-lg border cursor-pointer ${
              recording
                ? 'border-red-500/60 bg-red-500/15 text-red-500'
                : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            {recording && <span className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-red-500 animate-pulse" />}
          </button>

          <button
            type="button"
            onClick={handleExportZip}
            aria-label="Export project as ZIP"
            title="Export Entire Project as ZIP"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Archive className="h-3.5 w-3.5" />
          </button>

          <span aria-hidden="true" className="text-slate-300 dark:text-slate-700 px-0.5">|</span>

          <span
            className={`inline-flex items-center gap-1 whitespace-nowrap font-medium ${
              wsConnected ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-500'
            }`}
          >
            {wsConnected ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
            <span className="hidden xl:inline">{wsConnected ? 'Live' : 'Sync...'}</span>
          </span>

          <button
            type="button"
            onClick={handleCopyRoomLink}
            title="Copy live collaboration room URL"
            className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer whitespace-nowrap"
          >
            <Users className="h-3.5 w-3.5" />
            <span className="tabular-nums">{Math.max(1, peers.length)}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowInspector((v) => !v)}
            aria-label={showInspector ? 'Hide analysis inspector' : 'Show analysis inspector'}
            title="Toggle AI Analysis Panel"
            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
              showInspector
                ? 'border-blue-500/40 bg-blue-500/10 text-blue-600 dark:text-blue-400'
                : 'border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <PanelRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Main Draggable Resizable Workbench Row: Explorer | Split-Capable Editor | AI Inspector */}
      <div className="flex flex-col lg:flex-row items-stretch gap-3 lg:gap-0 min-w-0">
        {showExplorer && (
          <>
            <div
              style={{ '--explorer-w': `${explorerWidth}px` } as React.CSSProperties}
              className="w-full lg:w-[var(--explorer-w)] lg:shrink-0 min-w-0"
            >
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

            {/* Draggable Resize Handle: Explorer <-> Editor */}
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize file explorer panel"
              onPointerDown={startColumnResize('explorer')}
              className="hidden lg:flex w-3 shrink-0 cursor-col-resize items-center justify-center group"
            >
              <div className="h-14 w-1 rounded-full bg-slate-200 dark:bg-slate-800 group-hover:bg-blue-500 transition-colors" />
            </div>
          </>
        )}

        {/* Center: Multi-Tab Code Editor (Single or Split-Screen) */}
        <section className="flex-1 flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden min-w-0">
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
                      onClick={() => handleSelectFile(tabPath)}
                      className={`group flex items-center gap-1.5 rounded-t-md px-3 py-1.5 text-xs font-mono cursor-pointer border-t border-x transition-colors shrink-0 ${
                        isActive
                          ? 'bg-white dark:bg-[#111827] border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 font-medium'
                          : 'bg-transparent border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      <FileCode2 className="h-3.5 w-3.5 text-blue-500 shrink-0" />
                      <span>{shortName}</span>
                      {isDirty && <span className="h-1.5 w-1.5 rounded-full bg-amber-500" title="Unsaved" />}
                      {openTabs.length > 1 && (
                        <button
                          type="button"
                          onClick={(e) => handleCloseTab(tabPath, e)}
                          aria-label={`Close tab ${shortName}`}
                          className="ml-0.5 rounded p-0.5 opacity-60 hover:opacity-100 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <div className="flex items-center gap-1 pb-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setGhostEnabled((v) => !v);
                  setGhostText('');
                }}
                aria-label={ghostEnabled ? 'Disable Ghost AI Autocomplete' : 'Enable Ghost AI Autocomplete'}
                title={ghostEnabled ? 'Ghost AI Autocomplete: ON (Tab to accept)' : 'Ghost AI Autocomplete: OFF'}
                className={`inline-flex h-7 items-center gap-1 rounded px-2 text-[11px] font-medium cursor-pointer ${
                  ghostEnabled
                    ? 'text-blue-600 dark:text-blue-400 bg-blue-500/10'
                    : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-200'
                }`}
              >
                <Zap className="h-3 w-3" />
                <span className="hidden sm:inline">Ghost</span>
              </button>
              <button
                type="button"
                onClick={handleFormat}
                aria-label="Format code"
                title="Format Code"
                className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
              >
                <Wand2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleCopyCode}
                aria-label="Copy Code"
                title="Copy Code"
                className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleDownloadFile}
                aria-label="Download file"
                title="Download File"
                className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Breadcrumb + Line Count */}
          <div className="flex items-center justify-between px-3 py-1.5 text-[11px] font-mono text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800/70">
            <span className="truncate">{activeFilePath || 'untitled'}</span>
            <span className="tabular-nums shrink-0">{code.split('\n').length} lines</span>
          </div>

          {/* Single OR Split-Screen Editor Body */}
          <div
            className={`flex-1 p-2.5 grid gap-2.5 min-w-0 ${
              splitFilePath ? 'grid-cols-1 xl:grid-cols-2' : 'grid-cols-1'
            }`}
          >
            <div className="min-w-0">
              <SyntaxCodeEditor
                code={code}
                language={language}
                onChange={handleEditorCodeChange}
                onCursorLineChange={onCursorLineChange}
                onCursorOffsetChange={setCursorOffset}
                issues={combinedIssues}
                peers={peers}
                selfClientId={selfClientId}
                activeFilePath={activeFilePath}
                activeTraceLine={activeTraceLine}
                jumpToLine={jumpToLine}
                ghostText={ghostText}
                onAcceptGhost={handleAcceptGhost}
                onDismissGhost={() => setGhostText('')}
              />
            </div>

            {splitFilePath && (
              <div className="flex flex-col min-w-0">
                <div className="flex items-center justify-between gap-2 mb-1.5 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1525] text-xs">
                  <select
                    aria-label="Split editor secondary file"
                    value={splitFilePath}
                    onChange={(e) => handleSelectSplitFile(e.target.value)}
                    className="bg-transparent font-mono text-[11px] text-slate-800 dark:text-slate-200 focus:outline-none cursor-pointer truncate max-w-[180px]"
                  >
                    {files
                      .filter((f) => f.type === 'file')
                      .map((f) => (
                        <option key={f.path} value={f.path} className="bg-slate-900 text-slate-100">
                          {f.path}
                        </option>
                      ))}
                  </select>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void handleSaveFile(splitFilePath, splitCode, splitLanguage, false)}
                      className="rounded px-1.5 py-0.5 text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-500/10 cursor-pointer"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setSplitFilePath(null)}
                      aria-label="Close split pane"
                      className="rounded p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <SyntaxCodeEditor
                  code={splitCode}
                  language={splitLanguage}
                  onChange={(nextVal) => {
                    setSplitCode(nextVal);
                    const existing = filesMapRef.current.get(splitFilePath);
                    if (existing) {
                      filesMapRef.current.set(splitFilePath, { ...existing, content: nextVal });
                    }
                  }}
                  issues={[]}
                  peers={peers}
                  selfClientId={selfClientId}
                  activeFilePath={splitFilePath}
                  heightClassName="h-[372px] xl:h-[392px]"
                />
              </div>
            )}
          </div>
        </section>

        {/* Right: Draggable AI Analysis & Diff Inspector */}
        {showInspector && (
          <>
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize analysis inspector panel"
              onPointerDown={startColumnResize('inspector')}
              className="hidden lg:flex w-3 shrink-0 cursor-col-resize items-center justify-center group"
            >
              <div className="h-14 w-1 rounded-full bg-slate-200 dark:bg-slate-800 group-hover:bg-blue-500 transition-colors" />
            </div>

            <section
              style={{ '--inspector-w': `${inspectorWidth}px` } as React.CSSProperties}
              className="w-full lg:w-[var(--inspector-w)] lg:shrink-0 flex flex-col gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 min-w-0"
            >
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
                        className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors cursor-pointer ${
                          resultTab === tabId
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        {tabId === 'insights' ? 'Tests' : tabId}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {analysisError && (
                <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-3.5 text-xs text-red-700 dark:text-red-300">
                  <p className="font-semibold mb-1">Analysis Error</p>
                  <p>{analysisError}</p>
                </div>
              )}

              {!analysis && !analyzing && !analysisError && (
                <div className="flex-1 flex flex-col items-center justify-center text-center px-5 py-10 rounded-lg border border-dashed border-slate-200 dark:border-slate-800">
                  <Code2 className="h-7 w-7 text-slate-400 dark:text-slate-500 mb-3" />
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-200 mb-1">
                    Run, Trace, or Analyze
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs leading-relaxed">
                    Drag pane borders to resize, open Split-Screen, run Algorithm X-Ray below, or click Analyze &amp; Correct for instant patch debugging.
                  </p>
                </div>
              )}

              {analyzing && (
                <div className="flex-1 flex flex-col items-center justify-center py-12 gap-3 text-slate-500 dark:text-slate-400">
                  <Loader2 className="h-7 w-7 animate-spin text-blue-600 dark:text-blue-400" />
                  <p className="text-xs font-medium">Running Flash-Lite line-patch analysis...</p>
                </div>
              )}

              {analysis && !analyzing && (
                <div className="flex-1 flex flex-col gap-3 min-h-0 overflow-y-auto max-h-[385px] pr-1">
                  {analysis.correctedCode !== code && !appliedFix && (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/25 px-3 py-2">
                      <span className="text-xs font-medium text-emerald-800 dark:text-emerald-300">
                        Auto-fix ready
                      </span>
                      <button
                        type="button"
                        onClick={handleApplyFix}
                        className="inline-flex h-7 items-center gap-1 rounded-md bg-emerald-600 px-2.5 text-xs font-semibold text-white hover:bg-emerald-500 transition-colors cursor-pointer"
                      >
                        <Sparkles className="h-3 w-3" />
                        <span>Apply Fix</span>
                      </button>
                    </div>
                  )}

                  {appliedFix && (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50 dark:bg-blue-950/25 px-3 py-2">
                      <span className="text-xs font-medium text-blue-800 dark:text-blue-300">
                        Corrected code applied
                      </span>
                      <button
                        type="button"
                        onClick={handleUndoFix}
                        className="inline-flex h-7 items-center gap-1 rounded-md border border-blue-300 dark:border-blue-800 px-2 text-xs font-medium text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/40 cursor-pointer"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>Undo</span>
                      </button>
                    </div>
                  )}

                  {resultTab === 'issues' && (
                    <div className="space-y-2.5">
                      {combinedIssues.length === 0 ? (
                        <div className="flex flex-col items-center justify-center py-8 text-center rounded-lg border border-slate-200 dark:border-slate-800">
                          <CheckCircle2 className="h-7 w-7 text-emerald-500 mb-2" />
                          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            No Errors Found!
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-xs">
                            Your code looks clean. Complexity: {analysis.complexityScore}
                          </p>
                        </div>
                      ) : (
                        combinedIssues.map((issue, idx) => (
                          <div
                            key={`${issue.line}-${idx}`}
                            onClick={() => setJumpToLine({ line: issue.line, seq: Date.now() })}
                            className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0D1424] p-3 space-y-1.5 hover:border-blue-500/50 cursor-pointer"
                          >
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                                {issue.severity === 'error' ? (
                                  <AlertCircle className="h-3.5 w-3.5 text-red-500 shrink-0" />
                                ) : issue.severity === 'warning' ? (
                                  <AlertTriangle className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                                ) : (
                                  <Info className="h-3.5 w-3.5 text-blue-500 shrink-0" />
                                )}
                                <span>Line {issue.line}</span>
                              </span>
                              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                {issue.category}
                              </span>
                            </div>
                            <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                              {issue.message}
                            </p>
                            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                              {issue.explanation}
                            </p>
                            <p className="text-xs text-blue-600 dark:text-blue-400 font-medium">
                              Fix: {issue.suggestion}
                            </p>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {resultTab === 'diff' && (
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden font-mono text-xs">
                      <div className="flex items-center gap-2 px-3 py-2 bg-slate-50 dark:bg-[#0D1424] border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                        <GitCompare className="h-3.5 w-3.5" />
                        <span>Original vs Corrected Diff</span>
                      </div>
                      <div className="max-h-[290px] overflow-auto bg-white dark:bg-[#0A0F1C]">
                        {diffLines.map((row, idx) => (
                          <div
                            key={idx}
                            className={`flex px-3 py-0.5 whitespace-pre ${
                              row.type === 'added'
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : row.type === 'removed'
                                ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                                : 'text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            <span className="w-5 shrink-0 select-none opacity-70">
                              {row.type === 'added' ? '+' : row.type === 'removed' ? '-' : ' '}
                            </span>
                            <span>{row.content}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {resultTab === 'insights' && (
                    <div className="space-y-3 text-xs">
                      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0D1424] p-3">
                        <p className="font-semibold text-slate-900 dark:text-slate-100 mb-1">
                          Complexity
                        </p>
                        <p className="font-mono text-blue-600 dark:text-blue-400">{analysis.complexityScore}</p>
                        <p className="text-slate-600 dark:text-slate-400 mt-1.5 leading-relaxed">
                          {analysis.correctionsSummary}
                        </p>
                      </div>

                      {analysis.optimizations.length > 0 && (
                        <div className="space-y-1.5">
                          <p className="font-semibold text-slate-900 dark:text-slate-100">Optimizations</p>
                          <ul className="space-y-1 text-slate-600 dark:text-slate-300 list-disc pl-4">
                            {analysis.optimizations.map((opt, idx) => (
                              <li key={idx}>{opt}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {analysis.testCases.length > 0 && (
                        <div className="space-y-1.5">
                          <p className="font-semibold text-slate-900 dark:text-slate-100">Suggested Tests</p>
                          {analysis.testCases.map((tc, idx) => (
                            <div
                              key={idx}
                              className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0D1424] p-2.5 space-y-1"
                            >
                              <p className="font-medium text-slate-900 dark:text-slate-100">{tc.name}</p>
                              <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                In: {tc.input} &rarr; Out: {tc.expectedOutput}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </section>
          </>
        )}
      </div>

      {/* Horizontal Drag Handle above Bottom Terminal Console */}
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize bottom console panel"
        onPointerDown={startBottomResize}
        className="hidden lg:flex h-2.5 -my-1.5 cursor-row-resize items-center justify-center group"
      >
        <div className="w-16 h-1 rounded-full bg-slate-200 dark:bg-slate-800 group-hover:bg-blue-500 transition-colors" />
      </div>

      {/* Bottom Panel: Output Terminal + Adaptive Manual Input + Scorecard + Codex/Fix-Until-Green + Algorithm X-Ray + Live Preview + Problems */}
      <IdeBottomPanel
        activeTab={bottomTab}
        onTabChange={setBottomTab}
        panelHeightPx={bottomHeight}
        executionOutput={executionOutput}
        previousRunMetric={previousRunMetric}
        currentRunMetric={currentRunMetric}
        running={running}
        stdinDetection={stdinDetection}
        liveRunning={liveRunning}
        liveSegments={liveSegments}
        onSendLiveStdin={handleSendLiveStdin}
        onSendLiveEof={handleSendLiveEof}
        onStopLiveRun={handleStopLiveRun}
        onRunWithInput={() => void handleRunCode({ forceBatch: true })}
        onForceLiveRun={() => void handleRunCode({ forceLive: true })}
        manualInputOpen={manualInputOpen}
        onToggleManualInput={() => setManualInputOpen((prev) => !prev)}
        stdinValue={stdinValue}
        onStdinChange={setStdinValue}
        onClearOutput={() => {
          setExecutionOutput(null);
          setLiveSegments([]);
        }}
        issues={combinedIssues}
        codexResult={codexResult}
        codexLoading={codexLoading}
        codexError={codexError}
        onRunCodex={handleRunCodex}
        onApplyCodexCode={handleApplyCodexCode}
        fixLoopLoading={fixLoopLoading}
        fixLoopResult={fixLoopResult}
        onRunFixUntilGreen={handleRunFixUntilGreen}
        traceLoading={traceLoading}
        traceResult={traceResult}
        traceStepIdx={traceStepIdx}
        onTraceStepChange={setTraceStepIdx}
        onRunTrace={handleRunTrace}
        files={files}
        activeFilePath={activeFilePath}
        activeCode={code}
      />

      {/* Modals: Command Palette, Global Search, Checkpoints & Shareable Code Replay */}
      <CommandPaletteModal
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        files={files}
        onSelectFile={handleSelectFile}
        commands={paletteCommands}
      />

      <GlobalSearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        files={files}
        activeFilePath={activeFilePath}
        activeCode={code}
        onJumpToMatch={(filePath, line) => {
          void handleSelectFile(filePath).then(() => {
            setJumpToLine({ line, seq: Date.now() });
          });
        }}
        onReplaceAll={handleGlobalReplaceAll}
      />

      <HistoryReplayModal
        open={historyOpen}
        initialTab={historyInitialTab}
        onClose={() => setHistoryOpen(false)}
        checkpoints={checkpoints}
        onCreateCheckpoint={(label) => createCheckpoint(label)}
        onRestoreCheckpoint={handleRestoreCheckpoint}
        recording={recording}
        recordedFrames={recordedFrames}
        onToggleRecording={() => {
          setRecording((prev) => {
            const next = !prev;
            if (next) {
              setRecordedFrames([{ timestamp: Date.now(), label: `Start (${activeFilePath})`, code: codeRef.current }]);
              toast.info('Recording Code Replay session...');
            } else {
              toast.success('Stopped Code Replay recording.');
            }
            return next;
          });
        }}
        onSaveAndShareReplay={handleSaveAndShareReplay}
        loadedReplay={loadedReplay}
        onApplyReplayFrame={(frameCode) => {
          handleEditorCodeChange(frameCode);
          toast.success('Loaded replay frame into editor.');
        }}
      />
    </div>
  );
}
