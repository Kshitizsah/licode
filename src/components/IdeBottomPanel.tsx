import React, { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  FilePlus2,
  Info,
  Loader2,
  Send,
  Sparkles,
  Terminal,
  Trash2,
  Wrench,
} from 'lucide-react';
import type { CodeIssue, CodexResult, ExecutionOutput } from '../types';

export type BottomPanelTab = 'output' | 'codex' | 'problems';

interface IdeBottomPanelProps {
  activeTab: BottomPanelTab;
  onTabChange: (tab: BottomPanelTab) => void;
  executionOutput: ExecutionOutput | null;
  running: boolean;
  stdinValue: string;
  onStdinChange: (value: string) => void;
  onClearOutput: () => void;
  issues: CodeIssue[];
  codexResult: CodexResult | null;
  codexLoading: boolean;
  codexError: string | null;
  onRunCodex: (prompt: string) => Promise<void>;
  onApplyCodexCode: (codex: CodexResult) => Promise<void>;
}

export function IdeBottomPanel({
  activeTab,
  onTabChange,
  executionOutput,
  running,
  stdinValue,
  onStdinChange,
  onClearOutput,
  issues,
  codexResult,
  codexLoading,
  codexError,
  onRunCodex,
  onApplyCodexCode,
}: IdeBottomPanelProps) {
  const [prompt, setPrompt] = useState('');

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

  const hasRuntimeError = Boolean(
    executionOutput && (executionOutput.exitCode !== 0 || executionOutput.stderr.trim().length > 0)
  );

  return (
    <section
      aria-label="Integrated terminal and Codex console"
      className="flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden"
    >
      {/* Panel Header Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1525]">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onTabChange('output')}
            className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'output'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <Terminal className="h-3.5 w-3.5" />
            <span>Output Terminal</span>
            {executionOutput && (
              <span
                className={`font-mono text-[11px] tabular-nums ${
                  executionOutput.exitCode === 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                · exit {executionOutput.exitCode}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => onTabChange('codex')}
            className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'codex'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
            <span>Codex Agent</span>
          </button>

          <button
            type="button"
            onClick={() => onTabChange('problems')}
            className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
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
          {activeTab === 'output' && executionOutput && (
            <>
              <span className="font-mono text-[11px] tabular-nums">
                {executionOutput.runtimeLabel} · {executionOutput.durationMs}ms
              </span>
              <button
                type="button"
                onClick={onClearOutput}
                aria-label="Clear terminal output"
                className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Trash2 className="h-3 w-3" />
                <span>Clear</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Tab Body */}
      <div className="min-h-[210px] max-h-[300px] overflow-y-auto p-4 bg-white dark:bg-[#0A0F1C]">
        {activeTab === 'output' && (
          <div className="space-y-3">
            {/* Optional Stdin Input Row */}
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="runner-stdin" className="text-[11px] font-mono text-slate-500 shrink-0">
                stdin:
              </label>
              <input
                id="runner-stdin"
                type="text"
                value={stdinValue}
                onChange={(e) => onStdinChange(e.target.value)}
                placeholder="Optional program input passed on Run..."
                className="h-8 flex-1 min-w-[200px] rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111827] px-2.5 font-mono text-xs text-slate-800 dark:text-slate-200 focus:border-blue-500 focus:outline-none"
              />
              {hasRuntimeError && (
                <button
                  type="button"
                  onClick={() =>
                    handleQuickPrompt(
                      'Fix the runtime or syntax error shown in the terminal output and return clean runnable code.'
                    )
                  }
                  className="inline-flex h-8 items-center gap-1.5 rounded-md bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-500 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Wrench className="h-3.5 w-3.5" />
                  <span>Fix Error with Codex</span>
                </button>
              )}
            </div>

            {running ? (
              <div className="flex items-center gap-2.5 py-6 text-xs font-mono text-slate-600 dark:text-slate-300">
                <Loader2 className="h-4 w-4 animate-spin text-blue-500" />
                <span>Executing code in isolated workspace sandbox...</span>
              </div>
            ) : !executionOutput ? (
              <div className="py-6 text-xs font-mono text-slate-500 dark:text-slate-400">
                Click <span className="font-semibold text-slate-800 dark:text-slate-200">Run Code</span> in the toolbar to execute the active file (with sibling workspace imports) and inspect real stdout, stderr, and exit codes here.
              </div>
            ) : (
              <div className="space-y-2.5 font-mono text-xs">
                <div className="flex items-center gap-2 text-[11px] text-slate-500">
                  {executionOutput.exitCode === 0 ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <AlertCircle className="h-3.5 w-3.5 text-red-500" />
                  )}
                  <span>
                    $ run {executionOutput.ranFile || 'active file'} — exited with code{' '}
                    {executionOutput.exitCode} in {executionOutput.durationMs}ms ({executionOutput.runtimeLabel})
                  </span>
                </div>

                {executionOutput.stdout && (
                  <pre
                    data-testid="runner-stdout"
                    className="whitespace-pre-wrap rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111827] p-3 text-slate-900 dark:text-emerald-300 leading-relaxed"
                  >
                    {executionOutput.stdout}
                  </pre>
                )}

                {executionOutput.stderr && (
                  <pre
                    data-testid="runner-stderr"
                    className="whitespace-pre-wrap rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 p-3 text-red-800 dark:text-red-300 leading-relaxed"
                  >
                    {executionOutput.stderr}
                  </pre>
                )}

                {!executionOutput.stdout && !executionOutput.stderr && (
                  <p className="text-slate-500 italic">(Process finished with no output)</p>
                )}
              </div>
            )}
          </div>
        )}

        {activeTab === 'codex' && (
          <div className="space-y-3.5">
            <form onSubmit={handleCodexSubmit} className="flex flex-wrap items-center gap-2">
              <label htmlFor="codex-prompt" className="sr-only">
                Ask LiCode Codex
              </label>
              <input
                id="codex-prompt"
                type="text"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Ask Codex: e.g. 'Add input validation & unit tests' or 'Create a utils/stats.py helper'..."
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
            </form>

            {/* Quick Action Prompts */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => handleQuickPrompt('Refactor this file for cleaner structure, edge-case safety, and type annotations.')}
                className="rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111827] px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:border-blue-500 cursor-pointer"
              >
                Refactor &amp; Harden File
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

            {codexError && (
              <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-3 text-xs text-red-700 dark:text-red-300">
                {codexError}
              </div>
            )}

            {codexLoading && (
              <div className="flex items-center gap-2 py-4 text-xs text-slate-600 dark:text-slate-300">
                <Loader2 className="h-4 w-4 animate-spin text-blue-500" />
                <span>Codex is inspecting workspace files and generating code...</span>
              </div>
            )}

            {codexResult && !codexLoading && (
              <div className="rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50/50 dark:bg-blue-950/20 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">
                    {codexResult.action === 'create_file'
                      ? `Proposed New File: ${codexResult.targetPath}`
                      : codexResult.action === 'edit_file'
                      ? `Proposed Edit: ${codexResult.targetPath}`
                      : 'Codex Explanation'}
                  </div>
                  {codexResult.updatedCode && (
                    <button
                      type="button"
                      onClick={() => onApplyCodexCode(codexResult)}
                      className="inline-flex h-7 items-center gap-1.5 rounded-md bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-500 transition-colors cursor-pointer"
                    >
                      {codexResult.action === 'create_file' ? (
                        <FilePlus2 className="h-3.5 w-3.5" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {codexResult.action === 'create_file' ? 'Create & Open File' : 'Apply to File'}
                      </span>
                    </button>
                  )}
                </div>

                <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                  {codexResult.summary}
                </p>

                {codexResult.updatedCode && (
                  <pre className="max-h-36 overflow-auto rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A0F1C] p-2.5 font-mono text-[11px] text-slate-800 dark:text-slate-200">
                    {codexResult.updatedCode}
                  </pre>
                )}
              </div>
            )}
          </div>
        )}

        {activeTab === 'problems' && (
          <div className="space-y-2">
            {issues.length === 0 ? (
              <p className="py-6 text-xs text-slate-500">
                No active problems detected in the current file. Run Analyze &amp; Correct for deep AI verification.
              </p>
            ) : (
              issues.map((issue, i) => (
                <div
                  key={`prob-${i}`}
                  className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111827] px-3 py-2 text-xs"
                >
                  <div className="flex items-start gap-2 min-w-0">
                    {issue.severity === 'error' ? (
                      <AlertCircle className="h-3.5 w-3.5 text-red-500 mt-0.5 shrink-0" />
                    ) : issue.severity === 'warning' ? (
                      <AlertTriangle className="h-3.5 w-3.5 text-amber-500 mt-0.5 shrink-0" />
                    ) : (
                      <Info className="h-3.5 w-3.5 text-blue-500 mt-0.5 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900 dark:text-slate-100">{issue.message}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">{issue.suggestion}</p>
                    </div>
                  </div>
                  <span className="font-mono text-[11px] text-slate-500 shrink-0 tabular-nums">
                    Ln {issue.line}
                  </span>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </section>
  );
}
