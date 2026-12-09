import React, { useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  GitBranch,
  RefreshCw,
  Rocket,
  ScrollText,
  XCircle,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { toast } from 'sonner';
import type { DashboardPayload, LogEntry, RepositoryItem } from '../types';

interface DashboardViewProps {
  dashboard: DashboardPayload | null;
  repositories: RepositoryItem[];
  authToken: string | null;
  onRefresh: () => void;
}

export function DashboardView({
  dashboard,
  repositories,
  authToken,
  onRefresh,
}: DashboardViewProps) {
  const [selectedRepoId, setSelectedRepoId] = useState(repositories[0]?.id ?? '');
  const [environment, setEnvironment] = useState<'production' | 'staging' | 'preview'>('staging');
  const [branch, setBranch] = useState('main');
  const [deploying, setDeploying] = useState(false);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [logLevel, setLogLevel] = useState<'all' | 'info' | 'warn' | 'error'>('all');

  useEffect(() => {
    if (!selectedRepoId && repositories.length > 0) {
      setSelectedRepoId(repositories[0].id);
    }
  }, [repositories, selectedRepoId]);

  const fetchLogs = async (levelFilter = logLevel) => {
    try {
      const q = levelFilter === 'all' ? '' : `?level=${levelFilter}`;
      const res = await fetch(`/api/logs${q}`);
      if (res.ok) {
        const data = await res.json();
        setLogs(data.logs ?? []);
      }
    } catch {
      // Ignore transient log poll error
    }
  };

  useEffect(() => {
    fetchLogs(logLevel);
  }, [logLevel]);

  const handleTriggerDeploy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRepoId) {
      toast.error('Select a repository to deploy.');
      return;
    }
    setDeploying(true);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      const res = await fetch('/api/deployments', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          repoId: selectedRepoId,
          environment,
          branch: branch.trim() || 'main',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Deployment trigger failed.');
      }
      toast.success(`Deployed ${data.deployment.repo_name} to ${data.deployment.environment} (${data.deployment.commit_sha}).`);
      onRefresh();
      fetchLogs(logLevel);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to trigger deployment.');
    } finally {
      setDeploying(false);
    }
  };

  if (!dashboard) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="h-24 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] animate-pulse"
            />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-white">
            Project Health &amp; Deployment Telemetry
          </h1>
          <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
            Live SQLite metrics from AI code reviews, CI/CD pipelines, and structured server logs.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            onRefresh();
            fetchLogs(logLevel);
          }}
          className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] px-3.5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <RefreshCw className="h-4 w-4" />
          <span>Refresh Metrics</span>
        </button>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Average Repo Health</p>
          <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {dashboard.summary.avgHealthScore}%
          </p>
          <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-400">
            Across {repositories.length} active repositories
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total AI Analyses</p>
          <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {dashboard.summary.totalRuns}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {dashboard.summary.totalIssuesDetected} issues detected
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Clean / Fixed Rate</p>
          <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {dashboard.summary.resolutionRate}%
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Verified post-correction runs
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Deployment Success</p>
          <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {dashboard.summary.deploymentSuccessRate}%
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {dashboard.summary.totalDeployments} pipeline executions
          </p>
        </div>
      </div>

      {/* Charts + Trigger CI/CD Deploy Split */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <section className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Analyses &amp; Issues by Language
              </h2>
            </div>
            <span className="text-xs text-slate-500 dark:text-slate-400">Persisted SQLite counts</span>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dashboard.languageBreakdown} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.25} />
                <XAxis dataKey="language" tick={{ fontSize: 12, fill: '#94a3b8' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#94a3b8' }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderColor: '#1e293b',
                    borderRadius: 8,
                    color: '#f8fafc',
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="runs" name="Analyses" fill="#2563eb" radius={[4, 4, 0, 0]} />
                <Bar dataKey="issues" name="Issues Found" fill="#f59e0b" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Trigger Deployment Pipeline */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5">
          <div className="flex items-center gap-2 mb-4">
            <Rocket className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Trigger CI/CD Deployment
            </h2>
          </div>

          <form onSubmit={handleTriggerDeploy} className="space-y-3.5">
            <div>
              <label htmlFor="deploy-repo" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Repository
              </label>
              <select
                id="deploy-repo"
                value={selectedRepoId}
                onChange={(e) => setSelectedRepoId(e.target.value)}
                className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 text-sm text-slate-900 dark:text-slate-100"
              >
                {repositories.map((repo) => (
                  <option key={repo.id} value={repo.id}>
                    {repo.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="deploy-env" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Target Environment
              </label>
              <select
                id="deploy-env"
                value={environment}
                onChange={(e) => setEnvironment(e.target.value as 'production' | 'staging' | 'preview')}
                className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="staging">Staging</option>
                <option value="production">Production</option>
                <option value="preview">Preview</option>
              </select>
            </div>

            <div>
              <label htmlFor="deploy-branch" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Git Branch
              </label>
              <input
                id="deploy-branch"
                type="text"
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                placeholder="main"
                className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 text-sm font-mono text-slate-900 dark:text-slate-100"
              />
            </div>

            <button
              type="submit"
              disabled={deploying}
              className="flex w-full h-10 items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <Rocket className="h-4 w-4" />
              <span>{deploying ? 'Deploying...' : 'Run Pipeline Deploy'}</span>
            </button>
          </form>
        </section>
      </div>

      {/* Deployments & Analysis Runs Tables */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Recent CI/CD Deployments
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {dashboard.deployments.length} records
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0D1424] text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Repository</th>
                  <th className="px-4 py-2.5 font-medium">Env / Branch</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 font-medium text-right">Duration</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {dashboard.deployments.map((dep) => (
                  <tr key={dep.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">
                      <div>{dep.repo_name}</div>
                      <div className="font-mono text-[11px] text-slate-500">{dep.commit_sha} · {dep.triggered_by}</div>
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                      <div className="capitalize">{dep.environment}</div>
                      <div className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-500">
                        <GitBranch className="h-3 w-3" />
                        <span>{dep.branch}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1 font-medium capitalize ${
                          dep.status === 'succeeded'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {dep.status === 'succeeded' ? (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        ) : (
                          <XCircle className="h-3.5 w-3.5" />
                        )}
                        {dep.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {dep.duration_sec}s
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Recent AI Analysis History */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Recent Code Analysis Runs
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {dashboard.recentRuns.length} latest
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0D1424] text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Repository / Lang</th>
                  <th className="px-4 py-2.5 font-medium">Outcome</th>
                  <th className="px-4 py-2.5 font-medium text-right">Issues</th>
                  <th className="px-4 py-2.5 font-medium text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {dashboard.recentRuns.map((run) => (
                  <tr key={run.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {run.repo_name || 'Scratchpad'} · <span className="font-mono">{run.language}</span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[260px]">
                        {run.summary}
                      </p>
                    </td>
                    <td className="px-4 py-3 capitalize font-medium">
                      <span
                        className={
                          run.status === 'clean' || run.status === 'fixed'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }
                      >
                        {run.status.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-200">
                      {run.issues_count}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {run.duration_ms}ms
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Structured Server Log Stream */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <ScrollText className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Structured Application Logs
            </h2>
          </div>
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-[#0B1120] p-1">
            {(['all', 'info', 'warn', 'error'] as const).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => setLogLevel(lvl)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md capitalize transition-colors cursor-pointer ${
                  logLevel === lvl
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {lvl}
              </button>
            ))}
          </div>
        </div>
        <div className="max-h-64 overflow-y-auto bg-slate-50 dark:bg-[#0A0F1C] p-3 font-mono text-xs divide-y divide-slate-200/70 dark:divide-slate-800/70">
          {logs.length === 0 ? (
            <p className="py-6 text-center text-slate-500">No log entries matching filter.</p>
          ) : (
            logs.map((entry) => (
              <div key={entry.id} className="py-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="text-slate-400 tabular-nums shrink-0">
                  {new Date(entry.timestamp).toLocaleTimeString()}
                </span>
                <span
                  className={`font-semibold uppercase shrink-0 ${
                    entry.level === 'error'
                      ? 'text-red-600 dark:text-red-400'
                      : entry.level === 'warn'
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-blue-600 dark:text-blue-400'
                  }`}
                >
                  {entry.level}
                </span>
                <span className="text-slate-500 shrink-0">[{entry.scope}]</span>
                <span className="text-slate-800 dark:text-slate-200">{entry.message}</span>
                {entry.durationMs !== undefined && (
                  <span className="text-slate-400 tabular-nums ml-auto">{entry.durationMs}ms</span>
                )}
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
