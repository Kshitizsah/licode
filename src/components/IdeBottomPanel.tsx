import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CornerDownLeft,
  FilePlus2,
  Globe,
  Info,
  Keyboard,
  Loader2,
  Play,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Terminal,
  Trash2,
  TrendingDown,
  TrendingUp,
  Wrench,
} from 'lucide-react';
import type {
  CodeIssue,
  CodexResult,
  ExecutionOutput,
  FixUntilGreenResult,
  TraceExecutionResult,
  WorkspaceFileRecord,
} from '../types';
import { isStdinEofError, type StdinDetectionResult } from '../utils/stdinDetector';
import { computeScorecardDiff, type RunMetricPoint } from '../utils/workspaceSearch';
import { LivePreviewPane } from './LivePreviewPane';

export type BottomPanelTab = 'output' | 'codex' | 'xray' | 'preview' | 'problems';

export interface LiveTerminalSegment {
  id: string;
  kind: 'stdout' | 'stderr' | 'stdin';
  text: string;
}

interface IdeBottomPanelProps {
  activeTab: BottomPanelTab;
  onTabChange: (tab: BottomPanelTab) => void;
  panelHeightPx: number;
  executionOutput: ExecutionOutput | null;
  previousRunMetric: RunMetricPoint | null;
  currentRunMetric: RunMetricPoint | null;
  running: boolean;
  stdinDetection: StdinDetectionResult;
  liveRunning: boolean;
  liveSegments: LiveTerminalSegment[];
  onSendLiveStdin: (line: string) => void;
  onSendLiveEof: () => void;
  onStopLiveRun: () => void;
  onRunWithInput: () => void;
  onForceLiveRun: () => void;
  manualInputOpen: boolean;
  onToggleManualInput: () => void;
  stdinValue: string;
  onStdinChange: (value: string) => void;
  onClearOutput: () => void;
  issues: CodeIssue[];
  codexResult: CodexResult | null;
  codexLoading: boolean;
  codexError: string | null;
  onRunCodex: (prompt: string) => Promise<void>;
  onApplyCodexCode: (codex: CodexResult) => Promise<void>;
  fixLoopLoading: boolean;
  fixLoopResult: FixUntilGreenResult | null;
  onRunFixUntilGreen: () => Promise<void>;
  traceLoading: boolean;
  traceResult: TraceExecutionResult | null;
  traceStepIdx: number;
  onTraceStepChange: (idx: number) => void;
  onRunTrace: () => Promise<void>;
  files: WorkspaceFileRecord[];
  activeFilePath: string;
  activeCode: string;
}

export function IdeBottomPanel({
  activeTab,
  onTabChange,
  panelHeightPx,
  executionOutput,
  previousRunMetric,
  currentRunMetric,
  running,
  stdinDetection,
  liveRunning,
  liveSegments,
  onSendLiveStdin,
  onSendLiveEof,
  onStopLiveRun,
  onRunWithInput,
  onForceLiveRun,
  manualInputOpen,
  onToggleManualInput,
  stdinValue,
  onStdinChange,
  onClearOutput,
  issues,
  codexResult,
  codexLoading,
  codexError,
  onRunCodex,
  onApplyCodexCode,
  fixLoopLoading,
  fixLoopResult,
  onRunFixUntilGreen,
  traceLoading,
  traceResult,
  traceStepIdx,
  onTraceStepChange,
  onRunTrace,
  files,
  activeFilePath,
  activeCode,
}: IdeBottomPanelProps) {
  const [prompt, setPrompt] = useState('');
  const [liveInput, setLiveInput] = useState('');
  const [traceAutoPlaying, setTraceAutoPlaying] = useState(false);

  const liveInputRef = useRef<HTMLInputElement>(null);
  const outputEndRef = useRef<HTMLDivElement>(null);

  const traceSteps = traceResult?.steps ?? [];
  const currentStep = traceSteps[Math.min(traceStepIdx, Math.max(0, traceSteps.length - 1))];

  useEffect(() => {
    if (liveRunning && activeTab === 'output') {
      requestAnimationFrame(() => {
        liveInputRef.current?.focus();
        outputEndRef.current?.scrollIntoView({ block: 'nearest' });
      });
    }
  }, [liveRunning, liveSegments.length, activeTab]);

  useEffect(() => {
    if (!traceAutoPlaying || traceSteps.length <= 1) return;
    const timer = window.setInterval(() => {
      onTraceStepChange(traceStepIdx + 1 >= traceSteps.length ? 0 : traceStepIdx + 1);
    }, 650);
    return () => window.clearInterval(timer);
  }, [traceAutoPlaying, traceStepIdx, traceSteps.length, onTraceStepChange]);

  useEffect(() => {
    if (activeTab !== 'xray') setTraceAutoPlaying(false);
  }, [activeTab]);

  const handleCodexSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || codexLoading) return;
    const text = prompt.trim();
    setPrompt('');
    await onRunCodex(text);
  };

  const handleQuickPrompt = async (quick: string) => {
    if (codexLoading) return;
    onTabChange('codex');
    await onRunCodex(quick);
  };

  const handleLiveStdinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!liveRunning) return;
    const value = liveInput;
    setLiveInput('');
    onSendLiveStdin(value);
    requestAnimationFrame(() => liveInputRef.current?.focus());
  };

  const hasRuntimeError = Boolean(
    !liveRunning &&
      executionOutput &&
      (executionOutput.exitCode !== 0 || executionOutput.stderr.trim().length > 0)
  );
  const hitStdinEof = Boolean(
    hasRuntimeError && executionOutput && isStdinEofError(executionOutput.stderr)
  );

  const scorecard =
    previousRunMetric && currentRunMetric
      ? computeScorecardDiff(previousRunMetric, currentRunMetric)
      : null;

  return (
    <section
      aria-label="Integrated terminal and Codex console"
      className="flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden"
    >
      {/* Panel Header Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1525]">
        <div className="flex items-center gap-1 overflow-x-auto">
          <button
            type="button"
            onClick={() => onTabChange('output')}
            className={`inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'output'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <Terminal className="h-3.5 w-3.5" />
            <span>Output Terminal</span>
            {liveRunning ? (
              <span className="font-mono text-[11px] text-blue-500">· awaiting input</span>
            ) : (
              executionOutput && (
                <span
                  className={`font-mono text-[11px] tabular-nums ${
                    executionOutput.exitCode === 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  · exit {executionOutput.exitCode}
                </span>
              )
            )}
          </button>

          <button
            type="button"
            onClick={() => onTabChange('codex')}
            className={`inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'codex'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
            <span>Codex &amp; Auto-Fix</span>
          </button>

          <button
            type="button"
            onClick={() => onTabChange('xray')}
            className={`inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'xray'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <Activity className="h-3.5 w-3.5 text-amber-500" />
            <span>Algorithm X-Ray</span>
            {traceSteps.length > 0 && (
              <span className="font-mono text-[11px] text-amber-500 tabular-nums">
                ({traceSteps.length})
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => onTabChange('preview')}
            className={`inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'preview'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <Globe className="h-3.5 w-3.5 text-emerald-500" />
            <span>Live Preview</span>
          </button>

          <button
            type="button"
            onClick={() => onTabChange('problems')}
            className={`inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'problems'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <AlertCircle className="h-3.5 w-3.5" />
            <span className="tabular-nums">Problems ({issues.length})</span>
          </button>
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          {activeTab === 'output' && (
            <>
              {liveRunning ? (
                <button
                  type="button"
                  onClick={onStopLiveRun}
                  className="inline-flex h-7 items-center gap-1 rounded-md bg-red-600 px-2.5 text-xs font-semibold text-white hover:bg-red-500 cursor-pointer whitespace-nowrap"
                >
                  <Square className="h-3 w-3" />
                  <span>Stop</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onToggleManualInput}
                  aria-expanded={manualInputOpen}
                  title={
                    stdinValue.trim().length > 0
                      ? 'Preset manual input is set'
                      : stdinDetection.needsInput
                      ? `Program reads input (${stdinDetection.reasons.join(', ')})`
                      : 'Optional manual stdin input'
                  }
                  className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    manualInputOpen
                      ? 'border-blue-500 bg-blue-600/15 text-blue-600 dark:text-blue-400'
                      : stdinDetection.needsInput || stdinValue.trim().length > 0
                      ? 'border-blue-400/60 dark:border-blue-700 text-blue-700 dark:text-blue-300 hover:border-blue-500'
                      : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Keyboard className="h-3.5 w-3.5" />
                  <span>Manual Input</span>
                  {(stdinValue.trim().length > 0 || stdinDetection.needsInput) && (
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        stdinValue.trim().length > 0 ? 'bg-emerald-500' : 'bg-blue-500'
                      }`}
                    />
                  )}
                </button>
              )}

              {executionOutput && !liveRunning && (
                <>
                  <span className="hidden xl:inline font-mono text-[11px] tabular-nums whitespace-nowrap">
                    {executionOutput.runtimeLabel} · {executionOutput.durationMs}ms
                  </span>
                  <button
                    type="button"
                    onClick={onClearOutput}
                    aria-label="Clear terminal output"
                    className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>Clear</span>
                  </button>
                </>
              )}
            </>
          )}
          {activeTab === 'xray' && (
            <button
              type="button"
              onClick={onRunTrace}
              disabled={traceLoading}
              className="inline-flex h-7 items-center gap-1.5 rounded-md bg-amber-600 px-2.5 text-xs font-semibold text-white hover:bg-amber-500 disabled:opacity-60 cursor-pointer"
            >
              {traceLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Activity className="h-3 w-3" />}
              <span>{traceLoading ? 'Tracing...' : 'Trace & Visualize'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Resizable Tab Body */}
      <div
        style={{ height: panelHeightPx }}
        className="overflow-y-auto p-4 bg-white dark:bg-[#0A0F1C]"
      >
        {activeTab === 'output' && (
          <div className="space-y-3">
            {/* Collapsible Manual Input (stdin) Drawer — only shown when toggled open or required by non-live sandbox */}
            {manualInputOpen && !liveRunning && (
              <div
                aria-label="Manual program input panel"
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111827] p-3 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="runner-stdin"
                    className="text-xs font-medium text-slate-800 dark:text-slate-200"
                  >
                    Manual Input (stdin)
                    <span className="ml-2 font-normal text-[11px] text-slate-500 dark:text-slate-400">
                      {stdinDetection.needsInput
                        ? `Detected ${stdinDetection.reasons.join(', ')} — enter one value per line, or leave blank to type live.`
                        : 'Optional — only needed if your program reads standard input.'}
                    </span>
                  </label>
                  <div className="flex items-center gap-1.5">
                    {stdinValue.length > 0 && (
                      <button
                        type="button"
                        onClick={() => onStdinChange('')}
                        className="inline-flex h-7 items-center rounded-md px-2 text-[11px] text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        Clear Input
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onRunWithInput}
                      disabled={running}
                      className="inline-flex h-7 items-center gap-1 rounded-md bg-emerald-600 px-2.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60 cursor-pointer"
                    >
                      <Play className="h-3 w-3" />
                      <span>Run with Input</span>
                    </button>
                  </div>
                </div>
                <textarea
                  id="runner-stdin"
                  rows={3}
                  value={stdinValue}
                  onChange={(e) => onStdinChange(e.target.value)}
                  spellCheck={false}
                  placeholder={'Example (one value per line):\nAlex\n21'}
                  className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0A0F1C] px-2.5 py-2 font-mono text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none resize-y"
                />
              </div>
            )}

            {/* Runtime Error Action Bar (including 1-click Live Input fallback if EOFError occurs) */}
            {hasRuntimeError && (
              <div className="flex flex-wrap items-center gap-2">
                {hitStdinEof && stdinDetection.supportsLiveInteractive && (
                  <button
                    type="button"
                    onClick={onForceLiveRun}
                    className="inline-flex h-7 items-center gap-1.5 rounded-md bg-blue-600 px-2.5 text-xs font-semibold text-white hover:bg-blue-500 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Keyboard className="h-3.5 w-3.5" />
                    <span>Run with Live Input</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    handleQuickPrompt(
                      'Fix the runtime or syntax error shown in the terminal output and return clean runnable code.'
                    )
                  }
                  className="inline-flex h-7 items-center gap-1 rounded-md bg-blue-600 px-2.5 text-xs font-semibold text-white hover:bg-blue-500 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Wrench className="h-3 w-3" />
                  <span>Fix Error with Codex</span>
                </button>
                <button
                  type="button"
                  onClick={onRunFixUntilGreen}
                  disabled={fixLoopLoading}
                  className="inline-flex h-7 items-center gap-1 rounded-md bg-emerald-600 px-2.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60 transition-colors whitespace-nowrap cursor-pointer"
                >
                  {fixLoopLoading ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <ShieldCheck className="h-3 w-3" />
                  )}
                  <span>Fix-Until-Green</span>
                </button>
              </div>
            )}

            {/* Interactive Before-vs-After Performance & Quality Scorecard Diff */}
            {scorecard && previousRunMetric && currentRunMetric && !liveRunning && (
              <div
                aria-label="Before and after performance scorecard"
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111827] px-3 py-2 text-xs"
              >
                <div className="flex items-center gap-2 font-medium text-slate-800 dark:text-slate-200">
                  {scorecard.improved ? (
                    <TrendingDown className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <TrendingUp className="h-3.5 w-3.5 text-amber-500" />
                  )}
                  <span>Scorecard Diff</span>
                </div>
                <div className="flex flex-wrap items-center gap-4 font-mono text-[11px] tabular-nums">
                  <span className="text-slate-500 dark:text-slate-400">
                    Runtime: {previousRunMetric.durationMs}ms &rarr;{' '}
                    <strong className="text-slate-900 dark:text-slate-100">
                      {currentRunMetric.durationMs}ms
                    </strong>{' '}
                    ({scorecard.durationDeltaMs <= 0 ? '' : '+'}
                    {scorecard.durationDeltaMs}ms
                    {scorecard.speedupPct !== null && scorecard.speedupPct !== 0
                      ? `, ${scorecard.speedupPct > 0 ? `${scorecard.speedupPct}% faster` : `${Math.abs(scorecard.speedupPct)}% slower`}`
                      : ''}
                    )
                  </span>
                  <span className="text-slate-500 dark:text-slate-400">
                    Issues: {previousRunMetric.issueCount} &rarr;{' '}
                    <strong className="text-slate-900 dark:text-slate-100">
                      {currentRunMetric.issueCount}
                    </strong>
                  </span>
                  {currentRunMetric.complexity && (
                    <span className="text-blue-600 dark:text-blue-400">
                      {currentRunMetric.complexity}
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Main Output Console View */}
            {liveRunning || liveSegments.length > 0 ? (
              <div className="space-y-2.5 font-mono text-xs">
                <p className="text-[11px] text-slate-500">
                  $ run {executionOutput?.ranFile || activeFilePath || 'main'}
                  {liveRunning ? ' (interactive)' : ''}
                </p>

                <pre
                  aria-label="Live program output"
                  className="whitespace-pre-wrap break-words rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111827] p-3 leading-relaxed min-h-[56px]"
                >
                  {liveSegments.length === 0 && liveRunning ? (
                    <span className="text-slate-500">Starting interactive process...</span>
                  ) : (
                    liveSegments.map((seg) => (
                      <span
                        key={seg.id}
                        className={
                          seg.kind === 'stdin'
                            ? 'text-blue-600 dark:text-blue-400 font-semibold'
                            : seg.kind === 'stderr'
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-emerald-700 dark:text-emerald-300'
                        }
                      >
                        {seg.text}
                      </span>
                    ))
                  )}
                </pre>

                {/* Inline Live Input Bar — ONLY appears while the running program can accept manual stdin */}
                {liveRunning && (
                  <form
                    onSubmit={handleLiveStdinSubmit}
                    aria-label="Program standard input prompt"
                    className="flex items-center gap-2 rounded-lg border border-blue-400/70 dark:border-blue-600/70 bg-blue-50/40 dark:bg-[#0E1629] px-3 py-1.5"
                  >
                    <label
                      htmlFor="live-terminal-stdin"
                      className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400 shrink-0 select-none"
                    >
                      stdin &gt;
                    </label>
                    <input
                      ref={liveInputRef}
                      id="live-terminal-stdin"
                      type="text"
                      value={liveInput}
                      onChange={(e) => setLiveInput(e.target.value)}
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="Type input for the running program and press Enter..."
                      className="h-7 flex-1 min-w-0 bg-transparent font-mono text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="inline-flex h-7 items-center gap-1 rounded-md bg-blue-600 px-2.5 text-xs font-semibold text-white hover:bg-blue-500 cursor-pointer shrink-0"
                    >
                      <CornerDownLeft className="h-3 w-3" />
                      <span>Send</span>
                    </button>
                    <button
                      type="button"
                      onClick={onSendLiveEof}
                      title="Send End-of-File (Ctrl+D) to close stdin stream"
                      className="inline-flex h-7 items-center rounded-md border border-slate-300 dark:border-slate-700 px-2 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:border-slate-500 cursor-pointer shrink-0"
                    >
                      EOF
                    </button>
                  </form>
                )}

                <div ref={outputEndRef} />
              </div>
            ) : running ? (
              <div className="flex items-center gap-2 py-5 text-xs font-mono text-slate-600 dark:text-slate-300">
                <Loader2 className="h-4 w-4 animate-spin text-blue-500" />
                <span>Compiling and executing in isolated sandbox...</span>
              </div>
            ) : !executionOutput ? (
              <div className="py-5 text-xs font-mono text-slate-500 dark:text-slate-400 space-y-1.5">
                {stdinDetection.needsInput ? (
                  <>
                    <p className="text-slate-700 dark:text-slate-200">
                      This program reads input (<span className="text-blue-600 dark:text-blue-400">{stdinDetection.reasons.join(', ')}</span>).
                    </p>
                    <p>
                      Click <span className="text-emerald-600 dark:text-emerald-400 font-semibold">Run Code</span> to enter data live in this terminal, or click <span className="text-blue-600 dark:text-blue-400 font-semibold">Manual Input</span> above to pre-fill values before running.
                    </p>
                  </>
                ) : (
                  <p>
                    No manual input needed for this program. Click{' '}
                    <span className="text-emerald-600 dark:text-emerald-400 font-semibold">Run Code</span>{' '}
                    in the toolbar to execute and inspect the result.
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-2 font-mono text-xs">
                {executionOutput.ranFile && (
                  <p className="text-[11px] text-slate-500">
                    $ run {executionOutput.ranFile}
                  </p>
                )}
                {executionOutput.stdout && (
                  <pre className="whitespace-pre-wrap break-words rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111827] p-3 text-emerald-700 dark:text-emerald-300 leading-relaxed">
                    {executionOutput.stdout}
                  </pre>
                )}
                {executionOutput.stderr && (
                  <pre className="whitespace-pre-wrap break-words rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 p-3 text-red-700 dark:text-red-300 leading-relaxed">
                    {executionOutput.stderr}
                  </pre>
                )}
                {!executionOutput.stdout && !executionOutput.stderr && (
                  <p className="text-slate-500 dark:text-slate-400 py-2">
                    (Process exited with code {executionOutput.exitCode} and produced no output.)
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {activeTab === 'codex' && (
          <div className="space-y-3">
            <form onSubmit={handleCodexSubmit} className="flex flex-wrap items-center gap-2">
              <label htmlFor="codex-prompt" className="sr-only">
                Ask LiCode Codex
              </label>
              <input
                id="codex-prompt"
                type="text"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Ask Codex: e.g. 'Optimize to O(n) with a hash map' or 'Create a utils/stats.py helper'..."
                className="h-9 flex-1 min-w-[240px] rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#111827] px-3 text-xs text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={codexLoading || !prompt.trim()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-60 transition-colors cursor-pointer"
              >
                {codexLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                <span>Ask Codex</span>
              </button>
              <button
                type="button"
                onClick={onRunFixUntilGreen}
                disabled={fixLoopLoading}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
              >
                {fixLoopLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="h-3.5 w-3.5" />
                )}
                <span>{fixLoopLoading ? 'Auto-Fixing...' : 'Fix-Until-Green'}</span>
              </button>
            </form>

            {/* Quick Action Prompts */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => handleQuickPrompt('Refactor this file for optimal time complexity, edge-case safety, and type annotations.')}
                className="rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111827] px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:border-blue-500 cursor-pointer"
              >
                Optimize Complexity
              </button>
              <button
                type="button"
                onClick={() => handleQuickPrompt('Create a dedicated unit test file in tests/ covering edge cases for this code.')}
                className="rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111827] px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:border-blue-500 cursor-pointer"
              >
                Generate Test File
              </button>
              <button
                type="button"
                onClick={() => handleQuickPrompt('Explain how this module works step by step and identify any subtle edge cases.')}
                className="rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111827] px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:border-blue-500 cursor-pointer"
              >
                Explain Architecture
              </button>
            </div>

            {/* Autonomous Fix-Until-Green Loop Timeline */}
            {fixLoopResult && (
              <div
                aria-label="Fix-Until-Green results"
                className={`rounded-lg border p-3 space-y-2 ${
                  fixLoopResult.passed
                    ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/20'
                    : 'border-amber-200 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/20'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                  <span className={fixLoopResult.passed ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300'}>
                    {fixLoopResult.passed
                      ? `Fix-Until-Green Passed in ${fixLoopResult.iterations.length} iteration${fixLoopResult.iterations.length === 1 ? '' : 's'}`
                      : `Fix-Until-Green Stopped after ${fixLoopResult.iterations.length} iterations`}
                  </span>
                  <span className="font-mono text-[11px] text-slate-500">
                    {fixLoopResult.changed ? 'Auto-checkpoint saved & patch applied' : 'No edits needed'}
                  </span>
                </div>
                <div className="space-y-1.5">
                  {fixLoopResult.iterations.map((it) => (
                    <div
                      key={it.iteration}
                      className="flex items-start justify-between gap-2 rounded border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0A0F1C] px-2.5 py-1.5 text-[11px]"
                    >
                      <div className="min-w-0">
                        <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                          Step {it.iteration} · exit {it.exitCode}
                        </span>{' '}
                        <span className="text-slate-600 dark:text-slate-300">{it.patchSummary}</span>
                      </div>
                      <span className="font-mono text-slate-400 shrink-0 tabular-nums">{it.durationMs}ms</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {codexError && (
              <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-3 text-xs text-red-700 dark:text-red-300">
                {codexError}
              </div>
            )}

            {codexLoading && (
              <div className="flex items-center gap-2 py-3 text-xs text-slate-600 dark:text-slate-300">
                <Loader2 className="h-4 w-4 animate-spin text-blue-500" />
                <span>Codex is inspecting workspace files and generating code...</span>
              </div>
            )}

            {codexResult && !codexLoading && (
              <div className="rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50/50 dark:bg-blue-950/20 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {codexResult.action === 'create_file' ? (
                      <FilePlus2 className="h-4 w-4 text-emerald-500" />
                    ) : (
                      <Sparkles className="h-4 w-4 text-blue-500" />
                    )}
                    <span>
                      {codexResult.action === 'create_file'
                        ? `Proposed New File: ${codexResult.targetPath}`
                        : codexResult.action === 'edit_file'
                        ? `Proposed Edit: ${codexResult.targetPath}`
                        : 'Codex Explanation'}
                    </span>
                  </div>

                  {codexResult.updatedCode && codexResult.action !== 'explain' && (
                    <button
                      type="button"
                      onClick={() => onApplyCodexCode(codexResult)}
                      className="inline-flex h-7 items-center gap-1.5 rounded-md bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-500 transition-colors cursor-pointer"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>
                        {codexResult.action === 'create_file' ? 'Create & Open File' : 'Apply to File'}
                      </span>
                    </button>
                  )}
                </div>

                <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  {codexResult.summary}
                </p>

                {codexResult.updatedCode && codexResult.action !== 'explain' && (
                  <pre className="max-h-36 overflow-auto rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A0F1C] p-2.5 font-mono text-[11px] text-slate-800 dark:text-slate-200">
                    {codexResult.updatedCode}
                  </pre>
                )}
              </div>
            )}
          </div>
        )}

        {activeTab === 'xray' && (
          <div className="space-y-3">
            {traceLoading ? (
              <div className="flex items-center gap-2 py-6 text-xs font-mono text-slate-600 dark:text-slate-300">
                <Loader2 className="h-4 w-4 animate-spin text-amber-500" />
                <span>Capturing step-by-step execution frames and local variable states...</span>
              </div>
            ) : !traceResult || traceSteps.length === 0 ? (
              <div className="py-5 text-xs text-slate-500 dark:text-slate-400 space-y-2">
                <p>
                  <strong className="text-slate-800 dark:text-slate-200">Algorithm X-Ray</strong> steps through your program line by line, highlighting the active line in the editor while inspecting live variables and call stack frames.
                </p>
                <button
                  type="button"
                  onClick={onRunTrace}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md bg-amber-600 px-3 text-xs font-semibold text-white hover:bg-amber-500 cursor-pointer"
                >
                  <Activity className="h-3.5 w-3.5" />
                  <span>Trace Current File</span>
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {/* Step Controls */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setTraceAutoPlaying(false);
                        onTraceStepChange(Math.max(0, traceStepIdx - 1));
                      }}
                      disabled={traceStepIdx <= 0}
                      aria-label="Previous trace step"
                      className="inline-flex h-7 w-7 items-center justify-center rounded border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setTraceAutoPlaying((p) => !p)}
                      className="inline-flex h-7 items-center gap-1 rounded bg-amber-600 px-2.5 text-xs font-semibold text-white hover:bg-amber-500 cursor-pointer"
                    >
                      {traceAutoPlaying ? <Square className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                      <span>{traceAutoPlaying ? 'Pause' : 'Play'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setTraceAutoPlaying(false);
                        onTraceStepChange(Math.min(traceSteps.length - 1, traceStepIdx + 1));
                      }}
                      disabled={traceStepIdx >= traceSteps.length - 1}
                      aria-label="Next trace step"
                      className="inline-flex h-7 w-7 items-center justify-center rounded border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                    <span className="ml-1 font-mono text-xs text-slate-700 dark:text-slate-200 tabular-nums">
                      Step {traceStepIdx + 1} / {traceSteps.length} · Line {currentStep?.line} ({currentStep?.event} in {currentStep?.funcName})
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-500">
                    {traceResult.runtimeLabel} · {traceResult.durationMs}ms
                  </span>
                </div>

                <input
                  type="range"
                  min={0}
                  max={Math.max(0, traceSteps.length - 1)}
                  value={Math.min(traceStepIdx, Math.max(0, traceSteps.length - 1))}
                  onChange={(e) => {
                    setTraceAutoPlaying(false);
                    onTraceStepChange(Number(e.target.value));
                  }}
                  aria-label="Algorithm X-Ray step slider"
                  className="w-full accent-amber-500 cursor-pointer"
                />

                {currentStep && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs font-mono">
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111827] p-2.5">
                      <p className="text-[11px] font-sans font-semibold text-slate-500 uppercase tracking-wider mb-1.5">
                        Local Variables
                      </p>
                      {Object.keys(currentStep.locals).length === 0 ? (
                        <p className="text-slate-500 text-[11px]">(no local variables yet)</p>
                      ) : (
                        <div className="space-y-1">
                          {Object.entries(currentStep.locals).map(([k, v]) => (
                            <div key={k} className="flex items-start justify-between gap-2 text-[11px]">
                              <span className="text-blue-600 dark:text-blue-400 font-semibold">{k}</span>
                              <span className="text-slate-800 dark:text-slate-200 truncate">{v}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111827] p-2.5 space-y-2">
                      <div>
                        <p className="text-[11px] font-sans font-semibold text-slate-500 uppercase tracking-wider mb-1">
                          Call Stack
                        </p>
                        <p className="text-[11px] text-amber-600 dark:text-amber-400">
                          {currentStep.stack.join(' → ') || '<module>'}
                        </p>
                      </div>
                      {currentStep.stdout && (
                        <div>
                          <p className="text-[11px] font-sans font-semibold text-slate-500 uppercase tracking-wider mb-1">
                            Stdout So Far
                          </p>
                          <pre className="text-[11px] text-emerald-600 dark:text-emerald-300 whitespace-pre-wrap">
                            {currentStep.stdout}
                          </pre>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {activeTab === 'preview' && (
          <LivePreviewPane
            files={files}
            activeFilePath={activeFilePath}
            activeCode={activeCode}
          />
        )}

        {activeTab === 'problems' && (
          <div className="space-y-2">
            {issues.length === 0 ? (
              <div className="flex items-center gap-2 py-5 text-xs text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="h-4 w-4" />
                <span>No problems detected in the active file.</span>
              </div>
            ) : (
              issues.map((issue, idx) => (
                <div
                  key={`${issue.line}-${idx}`}
                  className="flex items-start gap-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111827] px-3 py-2 text-xs"
                >
                  {issue.severity === 'error' ? (
                    <AlertCircle className="h-4 w-4 text-red-500 shrink-0 mt-0.5" />
                  ) : issue.severity === 'warning' ? (
                    <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
                  ) : (
                    <Info className="h-4 w-4 text-blue-500 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] text-slate-500">Line {issue.line}</span>
                      <span className="font-semibold text-slate-900 dark:text-slate-100">{issue.message}</span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-400 mt-0.5">{issue.suggestion}</p>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </section>
  );
}
