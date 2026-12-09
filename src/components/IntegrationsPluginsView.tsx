import React, { useState } from 'react';
import {
  DownloadCloud,
  Github,
  Link2,
  Plus,
  Puzzle,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import type { AuthStatusResponse, IntegrationItem, PluginItem } from '../types';
import { detectLanguageFromFilename } from '../utils/languages';

interface IntegrationsPluginsViewProps {
  integrations: IntegrationItem[];
  plugins: PluginItem[];
  authStatus: AuthStatusResponse | null;
  onRefreshIntegrations: () => void;
  onRefreshPlugins: () => void;
  onImportCodeToEditor: (code: string, language: string, fileName: string) => void;
}

export function IntegrationsPluginsView({
  integrations,
  plugins,
  authStatus,
  onRefreshIntegrations,
  onRefreshPlugins,
  onImportCodeToEditor,
}: IntegrationsPluginsViewProps) {
  // GitHub real public file importer
  const [ghOwner, setGhOwner] = useState('octocat');
  const [ghRepo, setGhRepo] = useState('Hello-World');
  const [ghFile, setGhFile] = useState('README');
  const [ghBranch, setGhBranch] = useState('master');
  const [importing, setImporting] = useState(false);

  // Jira workspace URL draft
  const jiraItem = integrations.find((i) => i.provider === 'jira');
  const githubItem = integrations.find((i) => i.provider === 'github');
  const [jiraUrl, setJiraUrl] = useState(jiraItem?.target_workspace ?? 'https://licode-team.atlassian.net');

  // Custom plugin rule creation
  const [ruleName, setRuleName] = useState('');
  const [ruleDesc, setRuleDesc] = useState('');
  const [ruleLangs, setRuleLangs] = useState('all');
  const [rulePattern, setRulePattern] = useState('');
  const [ruleHint, setRuleHint] = useState('');
  const [ruleSeverity, setRuleSeverity] = useState<'error' | 'warning' | 'info'>('warning');
  const [savingRule, setSavingRule] = useState(false);

  const handleOAuthConnect = async (provider: 'github' | 'jira') => {
    try {
      const res = await fetch(`/api/auth/oauth/${provider}/url`);
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || `${provider} OAuth credentials are not configured yet.`);
        return;
      }
      const popup = window.open(data.url, `licode_${provider}_oauth`, 'width=600,height=700');
      if (!popup) {
        toast.error('Please allow popups to complete OAuth connection.');
      }
    } catch {
      toast.error(`Unable to start ${provider} OAuth flow.`);
    }
  };

  const handleSaveIntegration = async (
    provider: 'github' | 'jira',
    updates: {
      enabled: boolean;
      targetWorkspace: string;
      autoSyncPrs: boolean;
      autoCreateTickets: boolean;
    }
  ) => {
    try {
      const res = await fetch(`/api/integrations/${provider}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save integration settings.');
      toast.success(`Saved ${provider === 'github' ? 'GitHub' : 'Jira'} workflow preferences.`);
      onRefreshIntegrations();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed.');
    }
  };

  const handleGitHubImport = async (e: React.FormEvent) => {
    e.preventDefault();
    setImporting(true);
    try {
      const res = await fetch('/api/integrations/github/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          owner: ghOwner.trim(),
          repo: ghRepo.trim(),
          filePath: ghFile.trim(),
          branch: ghBranch.trim() || 'main',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'GitHub import failed.');
      const detectedLang = detectLanguageFromFilename(data.fileName);
      onImportCodeToEditor(data.code, detectedLang, data.fileName);
      toast.success(`Imported ${data.fileName} from GitHub into the editor.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not fetch GitHub file.');
    } finally {
      setImporting(false);
    }
  };

  const handleTogglePlugin = async (plugin: PluginItem) => {
    try {
      const res = await fetch(`/api/plugins/${encodeURIComponent(plugin.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !plugin.enabled }),
      });
      if (!res.ok) throw new Error('Update failed.');
      toast.success(`${plugin.name} ${plugin.enabled ? 'disabled' : 'enabled'}.`);
      onRefreshPlugins();
    } catch {
      toast.error('Failed to update plugin state.');
    }
  };

  const handleCreatePlugin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingRule(true);
    try {
      const res = await fetch('/api/plugins', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: ruleName,
          category: 'custom-rule',
          description: ruleDesc,
          languages: ruleLangs,
          pattern: rulePattern,
          replacementHint: ruleHint,
          severity: ruleSeverity,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not create custom rule.');
      toast.success(`Custom rule "${data.plugin.name}" is now active in the editor.`);
      setRuleName('');
      setRuleDesc('');
      setRulePattern('');
      setRuleHint('');
      onRefreshPlugins();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Rule validation failed.');
    } finally {
      setSavingRule(false);
    }
  };

  const handleDeletePlugin = async (plugin: PluginItem) => {
    try {
      const res = await fetch(`/api/plugins/${encodeURIComponent(plugin.id)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Delete failed.');
      toast.success(`Removed custom rule "${plugin.name}".`);
      onRefreshPlugins();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete rule.');
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-xl font-semibold text-slate-900 dark:text-white">
          Integrations &amp; Custom Plugin Engine
        </h1>
        <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
          Connect GitHub repositories and Jira issue tracking via OAuth 2.0, and manage live static analysis plugins.
        </p>
      </div>

      {/* GitHub & Jira Integration Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* GitHub Integration */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Github className="h-5 w-5 text-slate-900 dark:text-white" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">GitHub Integration</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {githubItem?.connected_account
                    ? `Connected as @${githubItem.connected_account}`
                    : 'OAuth 2.0 PR checks & direct source file import'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleOAuthConnect('github')}
              className="h-9 rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white hover:bg-blue-500 transition-colors whitespace-nowrap cursor-pointer"
            >
              {githubItem?.connected_account ? 'Reconnect OAuth' : 'Connect GitHub'}
            </button>
          </div>

          {authStatus && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0D1424] p-3 text-xs">
              <p className="text-slate-500 dark:text-slate-400">OAuth Callback URL</p>
              <code className="mt-1 block font-mono text-[11px] text-slate-800 dark:text-slate-200 break-all">
                {authStatus.oauth.github.callbackUrl}
              </code>
            </div>
          )}

          {/* Direct Public GitHub File Import */}
          <form onSubmit={handleGitHubImport} className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-4">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
              <DownloadCloud className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
              <span>Import File Directly from Public GitHub Repo</span>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="text"
                aria-label="GitHub owner"
                value={ghOwner}
                onChange={(e) => setGhOwner(e.target.value)}
                placeholder="owner (e.g. facebook)"
                className="h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 text-xs font-mono text-slate-900 dark:text-slate-100"
              />
              <input
                type="text"
                aria-label="GitHub repository"
                value={ghRepo}
                onChange={(e) => setGhRepo(e.target.value)}
                placeholder="repo (e.g. react)"
                className="h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 text-xs font-mono text-slate-900 dark:text-slate-100"
              />
              <input
                type="text"
                aria-label="GitHub file path"
                value={ghFile}
                onChange={(e) => setGhFile(e.target.value)}
                placeholder="path/to/file.ts"
                className="h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 text-xs font-mono text-slate-900 dark:text-slate-100"
              />
              <input
                type="text"
                aria-label="GitHub branch"
                value={ghBranch}
                onChange={(e) => setGhBranch(e.target.value)}
                placeholder="main"
                className="h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 text-xs font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
            <button
              type="submit"
              disabled={importing}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] px-3.5 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <DownloadCloud className="h-3.5 w-3.5" />
              <span>{importing ? 'Fetching from GitHub...' : 'Import to Code Editor'}</span>
            </button>
          </form>
        </section>

        {/* Jira Integration */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Link2 className="h-5 w-5 text-blue-600 dark:text-blue-400" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Jira Cloud Integration</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {jiraItem?.connected_account
                    ? `Connected as ${jiraItem.connected_account}`
                    : 'Auto-link critical diagnostics & unresolved TODOs to Jira issues'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleOAuthConnect('jira')}
              className="h-9 rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white hover:bg-blue-500 transition-colors whitespace-nowrap cursor-pointer"
            >
              {jiraItem?.connected_account ? 'Reconnect OAuth' : 'Connect Jira'}
            </button>
          </div>

          {authStatus && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0D1424] p-3 text-xs">
              <p className="text-slate-500 dark:text-slate-400">Atlassian 3LO Callback URL</p>
              <code className="mt-1 block font-mono text-[11px] text-slate-800 dark:text-slate-200 break-all">
                {authStatus.oauth.jira.callbackUrl}
              </code>
            </div>
          )}

          <div className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-4">
            <div>
              <label htmlFor="jira-site" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Atlassian Workspace URL
              </label>
              <input
                id="jira-site"
                type="url"
                value={jiraUrl}
                onChange={(e) => setJiraUrl(e.target.value)}
                placeholder="https://your-team.atlassian.net"
                className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 text-xs font-mono text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Status: {jiraItem?.enabled ? 'Automation Enabled' : 'Configured (Manual)'}
              </span>
              <button
                type="button"
                onClick={() =>
                  handleSaveIntegration('jira', {
                    enabled: true,
                    targetWorkspace: jiraUrl,
                    autoSyncPrs: false,
                    autoCreateTickets: true,
                  })
                }
                className="h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] px-3.5 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                Save Jira Settings
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* Plugins & Custom Rule Scripts */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-5">
        <div className="flex items-center gap-2">
          <Puzzle className="h-4 w-4 text-blue-600 dark:text-blue-400" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Active Plugins &amp; Custom Lint Rules
          </h2>
        </div>

        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {plugins.map((plugin) => (
            <div key={plugin.id} className="py-3.5 flex flex-wrap items-center justify-between gap-4">
              <div className="max-w-2xl">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  <span>{plugin.name}</span>
                  <span className="text-xs font-normal text-slate-500">
                    · {plugin.category} · {plugin.languages} · {plugin.severity}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">{plugin.description}</p>
                {plugin.pattern && (
                  <p className="mt-1 font-mono text-[11px] text-slate-500">
                    Rule pattern: <code>/{plugin.pattern}/i</code>
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(plugin.enabled)}
                  aria-label={`Toggle ${plugin.name}`}
                  onClick={() => handleTogglePlugin(plugin)}
                  className={`h-8 rounded-lg px-3 text-xs font-medium transition-colors cursor-pointer ${
                    plugin.enabled
                      ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                      : 'border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {plugin.enabled ? 'Enabled' : 'Disabled'}
                </button>
                {!plugin.is_builtin && (
                  <button
                    type="button"
                    onClick={() => handleDeletePlugin(plugin)}
                    aria-label={`Delete custom plugin ${plugin.name}`}
                    className="p-2 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Add Custom Rule Plugin */}
        <form onSubmit={handleCreatePlugin} className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-3">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
            <Plus className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
            <span>Register Custom Declarative Rule Plugin</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              type="text"
              required
              aria-label="Custom rule name"
              value={ruleName}
              onChange={(e) => setRuleName(e.target.value)}
              placeholder="Rule name (e.g. Disallow var)"
              className="h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 text-xs text-slate-900 dark:text-slate-100"
            />
            <input
              type="text"
              required
              aria-label="Custom regex pattern"
              value={rulePattern}
              onChange={(e) => setRulePattern(e.target.value)}
              placeholder="Regex pattern (e.g. \\bvar\\s+)"
              className="h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 text-xs font-mono text-slate-900 dark:text-slate-100"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                aria-label="Target languages"
                value={ruleLangs}
                onChange={(e) => setRuleLangs(e.target.value)}
                placeholder="all or python,go"
                className="h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 text-xs font-mono text-slate-900 dark:text-slate-100"
              />
              <select
                aria-label="Rule severity"
                value={ruleSeverity}
                onChange={(e) => setRuleSeverity(e.target.value as 'error' | 'warning' | 'info')}
                className="h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="warning">Warning</option>
                <option value="error">Error</option>
                <option value="info">Info</option>
              </select>
            </div>
            <input
              type="text"
              aria-label="Rule description"
              value={ruleDesc}
              onChange={(e) => setRuleDesc(e.target.value)}
              placeholder="Why this rule matters"
              className="h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 text-xs text-slate-900 dark:text-slate-100"
            />
            <input
              type="text"
              aria-label="Replacement hint"
              value={ruleHint}
              onChange={(e) => setRuleHint(e.target.value)}
              placeholder="Recommended fix hint"
              className="h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 text-xs text-slate-900 dark:text-slate-100"
            />
            <button
              type="submit"
              disabled={savingRule}
              className="h-10 rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {savingRule ? 'Saving...' : 'Add Custom Plugin'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
