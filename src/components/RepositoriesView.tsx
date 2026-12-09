import React, { useEffect, useState } from 'react';
import {
  Code2,
  FolderGit2,
  Lock,
  Plus,
  Shield,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import type { GlobalRole, RepoRole, RepositoryItem, UserProfile } from '../types';
import { SUPPORTED_LANGUAGES } from '../utils/languages';

interface RepositoriesViewProps {
  repositories: RepositoryItem[];
  currentUser: UserProfile | null;
  authToken: string | null;
  onOpenInEditor: (repoId: string) => void;
  onRefreshRepos: () => void;
  onRequireAuth: () => void;
}

export function RepositoriesView({
  repositories,
  currentUser,
  authToken,
  onOpenInEditor,
  onRefreshRepos,
  onRequireAuth,
}: RepositoriesViewProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [language, setLanguage] = useState('typescript');
  const [visibility, setVisibility] = useState<'public' | 'private'>('public');
  const [githubRepo, setGithubRepo] = useState('');
  const [jiraKey, setJiraKey] = useState('');
  const [creating, setCreating] = useState(false);

  const [memberInputs, setMemberInputs] = useState<Record<string, { email: string; role: RepoRole }>>({});
  const [workspaceUsers, setWorkspaceUsers] = useState<UserProfile[]>([]);

  const loadWorkspaceUsers = async () => {
    if (!authToken || currentUser?.role !== 'admin') {
      setWorkspaceUsers([]);
      return;
    }
    try {
      const res = await fetch('/api/users', {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        setWorkspaceUsers(data.users ?? []);
      }
    } catch {
      // Ignore
    }
  };

  useEffect(() => {
    loadWorkspaceUsers();
  }, [authToken, currentUser?.role]);

  const handleCreateRepo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authToken) {
      onRequireAuth();
      return;
    }
    setCreating(true);
    try {
      const res = await fetch('/api/repos', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          name,
          description,
          language,
          visibility,
          githubRepo: githubRepo.trim() || undefined,
          jiraProjectKey: jiraKey.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not create repository.');
      toast.success(`Repository "${data.repository.name}" created.`);
      setName('');
      setDescription('');
      setGithubRepo('');
      setJiraKey('');
      onRefreshRepos();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Repository creation failed.');
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteRepo = async (repo: RepositoryItem) => {
    if (!authToken) {
      onRequireAuth();
      return;
    }
    try {
      const res = await fetch(`/api/repos/${encodeURIComponent(repo.id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Delete failed.');
      toast.success(`Deleted repository "${repo.name}".`);
      onRefreshRepos();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to delete repository.');
    }
  };

  const handleAddMember = async (repoId: string) => {
    if (!authToken) {
      onRequireAuth();
      return;
    }
    const entry = memberInputs[repoId] ?? { email: '', role: 'developer' };
    if (!entry.email.trim()) {
      toast.error('Enter a registered user email.');
      return;
    }
    try {
      const res = await fetch(`/api/repos/${encodeURIComponent(repoId)}/members`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ email: entry.email.trim(), repoRole: entry.role }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update member role.');
      toast.success(`Assigned ${data.member.email} as ${data.member.repoRole}.`);
      setMemberInputs((prev) => ({ ...prev, [repoId]: { email: '', role: 'developer' } }));
      onRefreshRepos();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to assign repository member.');
    }
  };

  const handleRemoveMember = async (repoId: string, userId: string) => {
    if (!authToken) return;
    try {
      const res = await fetch(`/api/repos/${encodeURIComponent(repoId)}/members/${encodeURIComponent(userId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Could not remove member.');
      }
      toast.success('Repository member removed.');
      onRefreshRepos();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to remove member.');
    }
  };

  const handleGlobalRoleChange = async (userId: string, nextRole: GlobalRole) => {
    if (!authToken) return;
    try {
      const res = await fetch(`/api/users/${encodeURIComponent(userId)}/role`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ role: nextRole }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Role update failed.');
      }
      toast.success('Updated global user role.');
      loadWorkspaceUsers();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update role.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-white">
            Repositories &amp; Role-Based Access Control
          </h1>
          <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
            Manage collaborative workspaces, visibility policies, and granular Admin / Maintainer / Developer / Viewer permissions.
          </p>
        </div>
        {!currentUser && (
          <button
            type="button"
            onClick={onRequireAuth}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-500 transition-colors cursor-pointer"
          >
            <Shield className="h-4 w-4" />
            <span>Sign In to Manage Access</span>
          </button>
        )}
      </div>

      {/* Create Repository Form */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5">
        <div className="flex items-center gap-2 mb-4">
          <Plus className="h-4 w-4 text-blue-600 dark:text-blue-400" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Create Collaborative Repository
          </h2>
        </div>

        <form onSubmit={handleCreateRepo} className="grid grid-cols-1 md:grid-cols-6 gap-3">
          <div className="md:col-span-2">
            <label htmlFor="repo-name" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Repository Name
            </label>
            <input
              id="repo-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="billing-api-service"
              className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label htmlFor="repo-lang" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Primary Language
            </label>
            <select
              id="repo-lang"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 text-sm text-slate-900 dark:text-slate-100"
            >
              {SUPPORTED_LANGUAGES.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="repo-vis" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Visibility
            </label>
            <select
              id="repo-vis"
              value={visibility}
              onChange={(e) => setVisibility(e.target.value as 'public' | 'private')}
              className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 text-sm text-slate-900 dark:text-slate-100"
            >
              <option value="public">Public</option>
              <option value="private">Private</option>
            </select>
          </div>

          <div>
            <label htmlFor="repo-gh" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              GitHub Repo (optional)
            </label>
            <input
              id="repo-gh"
              type="text"
              value={githubRepo}
              onChange={(e) => setGithubRepo(e.target.value)}
              placeholder="org/repo"
              className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 text-sm font-mono text-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label htmlFor="repo-jira" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Jira Key (optional)
            </label>
            <input
              id="repo-jira"
              type="text"
              value={jiraKey}
              onChange={(e) => setJiraKey(e.target.value)}
              placeholder="CORE"
              className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 text-sm font-mono text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="md:col-span-4">
            <label htmlFor="repo-desc" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Description
            </label>
            <input
              id="repo-desc"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Microservice responsibilities and runtime notes"
              className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="md:col-span-2 flex items-end">
            <button
              type="submit"
              disabled={creating}
              className="w-full h-10 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {creating ? 'Creating...' : currentUser ? 'Create Repository' : 'Sign In to Create'}
            </button>
          </div>
        </form>
      </section>

      {/* Repository List & Per-Repo ACLs */}
      <div className="space-y-4">
        {repositories.map((repo) => {
          const memberDraft = memberInputs[repo.id] ?? { email: '', role: 'developer' as RepoRole };
          return (
            <article
              key={repo.id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <FolderGit2 className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                    <h3 className="text-base font-semibold text-slate-900 dark:text-white">{repo.name}</h3>
                    {repo.visibility === 'private' && (
                      <Lock className="h-3.5 w-3.5 text-amber-500" aria-label="Private repository" />
                    )}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-mono">{repo.language}</span>
                    <span aria-hidden="true">·</span>
                    <span className="capitalize">{repo.visibility}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">Health {repo.health_score}%</span>
                    {repo.github_repo && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">GitHub: {repo.github_repo}</span>
                      </>
                    )}
                    {repo.jira_project_key && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">Jira: {repo.jira_project_key}</span>
                      </>
                    )}
                  </div>
                  <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{repo.description}</p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenInEditor(repo.id)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white hover:bg-blue-500 transition-colors cursor-pointer"
                  >
                    <Code2 className="h-3.5 w-3.5" />
                    <span>Open in Editor</span>
                  </button>
                  {repo.permissions.canDeleteRepo && (
                    <button
                      type="button"
                      onClick={() => handleDeleteRepo(repo)}
                      aria-label={`Delete repository ${repo.name}`}
                      className="inline-flex h-9 items-center gap-1 rounded-lg border border-red-200 dark:border-red-900/60 px-3 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Delete</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Granular Permissions Section */}
              <div className="mt-4 border-t border-slate-200 dark:border-slate-800 pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">
                    Repository Permissions ({repo.members.length} explicit member{repo.members.length === 1 ? '' : 's'})
                  </span>
                  <span>
                    Your access: {[
                      repo.permissions.canView && 'Read',
                      repo.permissions.canEditCode && 'Edit',
                      repo.permissions.canDeploy && 'Deploy',
                      repo.permissions.canManageMembers && 'Manage ACL',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </div>

                {repo.members.length > 0 && (
                  <div className="mt-2.5 divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                    {repo.members.map((m) => (
                      <div key={m.user_id} className="py-2 flex items-center justify-between gap-3">
                        <div>
                          <span className="font-medium text-slate-800 dark:text-slate-200">{m.name}</span>
                          <span className="ml-2 text-slate-500">{m.email}</span>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="font-mono capitalize text-blue-700 dark:text-blue-400">{m.repo_role}</span>
                          {repo.permissions.canManageMembers && (
                            <button
                              type="button"
                              onClick={() => handleRemoveMember(repo.id, m.user_id)}
                              className="text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {repo.permissions.canManageMembers && (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <input
                      type="email"
                      aria-label={`Member email for ${repo.name}`}
                      value={memberDraft.email}
                      onChange={(e) =>
                        setMemberInputs((prev) => ({
                          ...prev,
                          [repo.id]: { ...memberDraft, email: e.target.value },
                        }))
                      }
                      placeholder="registered.user@company.com"
                      className="h-9 flex-1 min-w-[200px] rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 text-xs text-slate-900 dark:text-slate-100"
                    />
                    <select
                      aria-label={`Role for ${repo.name}`}
                      value={memberDraft.role}
                      onChange={(e) =>
                        setMemberInputs((prev) => ({
                          ...prev,
                          [repo.id]: { ...memberDraft, role: e.target.value as RepoRole },
                        }))
                      }
                      className="h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 text-xs text-slate-900 dark:text-slate-100"
                    >
                      <option value="viewer">Viewer</option>
                      <option value="developer">Developer</option>
                      <option value="maintainer">Maintainer</option>
                      <option value="admin">Repo Admin</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => handleAddMember(repo.id)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] px-3 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      <span>Assign Role</span>
                    </button>
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {/* Global Admin Directory */}
      {currentUser?.role === 'admin' && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Workspace User Directory (Admin Only)
              </h2>
            </div>
            <span className="text-xs text-slate-500 tabular-nums">{workspaceUsers.length} accounts</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0D1424] text-slate-500">
                <tr>
                  <th className="px-4 py-2.5 font-medium">User</th>
                  <th className="px-4 py-2.5 font-medium">Provider</th>
                  <th className="px-4 py-2.5 font-medium">Global Role</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {workspaceUsers.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900 dark:text-slate-100">{u.name}</div>
                      <div className="text-slate-500">{u.email}</div>
                    </td>
                    <td className="px-4 py-3 capitalize text-slate-600 dark:text-slate-300">{u.provider}</td>
                    <td className="px-4 py-3">
                      <select
                        aria-label={`Global role for ${u.email}`}
                        value={u.role}
                        disabled={u.id === currentUser.id}
                        onChange={(e) => handleGlobalRoleChange(u.id, e.target.value as GlobalRole)}
                        className="h-8 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-60"
                      >
                        <option value="admin">Admin</option>
                        <option value="developer">Developer</option>
                        <option value="viewer">Viewer</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
