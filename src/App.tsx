/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  BookOpen,
  Code2,
  FolderGit2,
  Home,
  LogIn,
  LogOut,
  Menu,
  Moon,
  Puzzle,
  Sun,
  X,
} from 'lucide-react';
import { Toaster, toast } from 'sonner';
import { ArchitectureDocsView } from './components/ArchitectureDocsView';
import { AuthModal } from './components/AuthModal';
import { DashboardView } from './components/DashboardView';
import { EditorWorkspace } from './components/EditorWorkspace';
import { IntegrationsPluginsView } from './components/IntegrationsPluginsView';
import { LandingPageView } from './components/LandingPageView';
import { RepositoriesView } from './components/RepositoriesView';
import type {
  AuthStatusResponse,
  CollaboratorPeer,
  DashboardPayload,
  IntegrationItem,
  PluginItem,
  RepositoryItem,
  UserProfile,
  WorkspaceView,
} from './types';
import { isAllowedOAuthOrigin, resolveWsUrl } from './utils/apiConfig';
import { getLanguageById } from './utils/languages';
import { safeParseJsonResponse } from './utils/safeJson';

const NAV_ITEMS: Array<{ id: WorkspaceView; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'landing', label: 'Overview & Guide', icon: Home },
  { id: 'editor', label: 'Code Editor', icon: Code2 },
  { id: 'dashboard', label: 'Health Dashboard', icon: Activity },
  { id: 'repositories', label: 'Repositories', icon: FolderGit2 },
  { id: 'integrations', label: 'Integrations & Plugins', icon: Puzzle },
  { id: 'docs', label: 'Architecture & Docs', icon: BookOpen },
];

export default function App() {
  const [activeView, setActiveView] = useState<WorkspaceView>(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('room') || params.get('replay')) {
      return 'editor';
    }
    return 'landing';
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');

  // Auth state kept strictly in React memory (Bearer token never persisted to localStorage)
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  // Domain state backed by SQLite API
  const [repositories, setRepositories] = useState<RepositoryItem[]>([]);
  const [activeRepoId, setActiveRepoId] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('room') || 'repo-py-core';
  });
  const [code, setCode] = useState<string>(getLanguageById('python').starterCode);
  const [language, setLanguage] = useState<string>('python');
  const [plugins, setPlugins] = useState<PluginItem[]>([]);
  const [integrations, setIntegrations] = useState<IntegrationItem[]>([]);
  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null);

  // Real-time WebSocket collaboration state
  const [wsConnected, setWsConnected] = useState(false);
  const [peers, setPeers] = useState<CollaboratorPeer[]>([]);
  const [selfClientId, setSelfClientId] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const activeRepoRef = useRef(activeRepoId);
  activeRepoRef.current = activeRepoId;
  const activeFileRef = useRef('src/main.py');
  const userRef = useRef(currentUser);
  userRef.current = currentUser;

  // Apply dual-theme class to <html> cleanly
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  const fetchAuthStatus = useCallback(async (tokenOverride?: string | null) => {
    const token = tokenOverride !== undefined ? tokenOverride : authToken;
    try {
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch('/api/auth/status', { credentials: 'same-origin', headers });
      const parsed = await safeParseJsonResponse<AuthStatusResponse>(res);
      if (parsed.ok && parsed.data) {
        setAuthStatus(parsed.data);
        if (parsed.data.user) setCurrentUser(parsed.data.user);
      }
    } catch {
      // Ignore transient boot error
    }
  }, [authToken]);

  const fetchRepos = useCallback(async (tokenOverride?: string | null) => {
    const token = tokenOverride !== undefined ? tokenOverride : authToken;
    try {
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch('/api/repos', { credentials: 'same-origin', headers });
      const parsed = await safeParseJsonResponse<{ repositories?: RepositoryItem[] }>(res);
      if (parsed.ok && parsed.data) {
        const list = parsed.data.repositories ?? [];
        setRepositories(list);
        const match = list.find((r) => r.id === activeRepoRef.current) || list[0];
        if (match && match.id !== activeRepoRef.current) {
          setActiveRepoId(match.id);
        }
      }
    } catch {
      // Ignore transient error
    }
  }, [authToken]);

  const fetchPlugins = useCallback(async () => {
    try {
      const res = await fetch('/api/plugins', {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      });
      const parsed = await safeParseJsonResponse<{ plugins?: PluginItem[] }>(res);
      if (parsed.ok && parsed.data) {
        setPlugins(parsed.data.plugins ?? []);
      }
    } catch {
      // Ignore
    }
  }, []);

  const fetchIntegrations = useCallback(async () => {
    try {
      const res = await fetch('/api/integrations', {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      });
      const parsed = await safeParseJsonResponse<{ integrations?: IntegrationItem[] }>(res);
      if (parsed.ok && parsed.data) {
        setIntegrations(parsed.data.integrations ?? []);
      }
    } catch {
      // Ignore
    }
  }, []);

  const fetchDashboard = useCallback(async () => {
    try {
      const res = await fetch('/api/dashboard', {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      });
      const parsed = await safeParseJsonResponse<DashboardPayload>(res);
      if (parsed.ok && parsed.data) {
        setDashboard(parsed.data);
      }
    } catch {
      // Ignore
    }
  }, []);

  useEffect(() => {
    fetchAuthStatus();
    fetchRepos();
    fetchPlugins();
    fetchIntegrations();
    fetchDashboard();
  }, [fetchAuthStatus, fetchRepos, fetchPlugins, fetchIntegrations, fetchDashboard]);

  // Listen for OAuth popup postMessage callbacks
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!isAllowedOAuthOrigin(event.origin, window.location.origin)) {
        return;
      }
      if (event.data?.type === 'OAUTH_AUTH_SUCCESS' && event.data.token && event.data.user) {
        setAuthToken(event.data.token);
        setCurrentUser(event.data.user);
        setAuthModalOpen(false);
        toast.success(`Signed in via GitHub as ${event.data.user.name}.`);
        fetchAuthStatus(event.data.token);
        fetchRepos(event.data.token);
        fetchIntegrations();
      } else if (event.data?.type === 'OAUTH_INTEGRATION_SUCCESS') {
        toast.success(`Connected ${event.data.provider} (${event.data.account}).`);
        fetchIntegrations();
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [fetchAuthStatus, fetchRepos, fetchIntegrations]);

  // Real-time WebSocket connection & auto-reconnect
  useEffect(() => {
    let closedByUnmount = false;
    let reconnectTimer: number | undefined;

    const connect = () => {
      const socket = new WebSocket(resolveWsUrl('/ws'));
      wsRef.current = socket;

      socket.addEventListener('open', () => {
        setWsConnected(true);
        socket.send(
          JSON.stringify({
            type: 'room:join',
            roomId: activeRepoRef.current,
            name: userRef.current?.name || 'Developer',
            role: userRef.current?.role || 'developer',
          })
        );
      });

      socket.addEventListener('message', (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'room:init') {
            setSelfClientId(msg.clientId);
            setPeers(msg.participants ?? []);
          } else if (msg.type === 'room:presence') {
            setPeers(msg.participants ?? []);
          } else if (
            msg.type === 'doc:update' &&
            typeof msg.code === 'string' &&
            (!msg.filePath || msg.filePath === activeFileRef.current)
          ) {
            setCode(msg.code);
          } else if (
            msg.type === 'lang:change' &&
            typeof msg.language === 'string' &&
            (!msg.filePath || msg.filePath === activeFileRef.current)
          ) {
            setLanguage(msg.language);
          }
        } catch {
          // Ignore malformed ws frames
        }
      });

      socket.addEventListener('close', () => {
        setWsConnected(false);
        if (!closedByUnmount) {
          reconnectTimer = window.setTimeout(connect, 2500);
        }
      });
    };

    connect();
    return () => {
      closedByUnmount = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, []);

  const joinRoom = useCallback((repoId: string) => {
    setActiveRepoId(repoId);
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'room:join',
          roomId: repoId,
          name: userRef.current?.name || 'Developer',
          role: userRef.current?.role || 'developer',
        })
      );
    }
  }, [repositories]);

  const handleCodeChange = (nextCode: string, filePath?: string) => {
    const targetFile = filePath || activeFileRef.current;
    setCode(nextCode);
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'doc:update',
          roomId: activeRepoId,
          filePath: targetFile,
          code: nextCode,
        })
      );
    }
  };

  const handleLanguageChange = (nextLang: string, filePath?: string) => {
    const targetFile = filePath || activeFileRef.current;
    setLanguage(nextLang);
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'lang:change',
          roomId: activeRepoId,
          filePath: targetFile,
          language: nextLang,
        })
      );
    }
  };

  const handleCursorLineChange = (line: number, selectionEndLine?: number) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'cursor:move',
          roomId: activeRepoId,
          filePath: activeFileRef.current,
          line,
          selectionEndLine,
        })
      );
    }
  };

  const handleActiveFileChange = useCallback((filePath: string) => {
    activeFileRef.current = filePath;
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'file:focus',
          roomId: activeRepoRef.current,
          filePath,
        })
      );
    }
  }, []);

  const handleSignOut = () => {
    setAuthToken(null);
    setCurrentUser(null);
    toast.info('Signed out of LiCode.');
    fetchAuthStatus(null);
    fetchRepos(null);
  };

  const handleImportCodeToEditor = (importedCode: string, detectedLang: string) => {
    setLanguage(detectedLang);
    handleCodeChange(importedCode);
    handleLanguageChange(detectedLang);
    setActiveView('editor');
  };

  const activeNavLabel = NAV_ITEMS.find((item) => item.id === activeView)?.label ?? 'Code Editor';
  const activeRepoName = repositories.find((r) => r.id === activeRepoId)?.name ?? 'workspace';

  const handleOpenDestination = useCallback(
    (target: Exclude<WorkspaceView, 'landing'> | 'auth') => {
      if (target === 'auth') {
        setAuthModalOpen(true);
        return;
      }
      setActiveView(target);
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    },
    []
  );

  const handleAuthenticated = useCallback(
    (token: string, user: UserProfile, meta?: { claimedAdmin?: boolean }) => {
      setAuthToken(token);
      setCurrentUser(user);
      fetchAuthStatus(token);
      fetchRepos(token);
      fetchDashboard();
      if (meta?.claimedAdmin || user.role === 'admin') {
        setActiveView('dashboard');
        window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      }
    },
    [fetchAuthStatus, fetchRepos, fetchDashboard]
  );

  if (activeView === 'landing') {
    return (
      <>
        <Toaster theme={theme} position="bottom-right" richColors />
        <LandingPageView
          theme={theme}
          onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
          currentUser={currentUser}
          onOpenDestination={handleOpenDestination}
        />
        <AuthModal
          open={authModalOpen}
          onClose={() => setAuthModalOpen(false)}
          authStatus={authStatus}
          onAuthenticated={handleAuthenticated}
        />
      </>
    );
  }

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900 dark:bg-[#0B1120] dark:text-slate-100">
      <Toaster theme={theme} position="top-right" richColors />

      {/* Desktop Sidebar Navigation (248px) */}
      <aside className="hidden lg:flex w-[248px] shrink-0 flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525]">
        <div className="h-16 flex items-center px-5 border-b border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setActiveView('landing')}
            className="flex items-center gap-2.5 text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap cursor-pointer"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-600 text-white">
              <Code2 className="h-4 w-4" />
            </span>
            <span>LiCode</span>
          </button>
        </div>

        <nav aria-label="Main workspace navigation" className="flex-1 p-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveView(item.id)}
                className={`w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-blue-600/10 text-blue-700 dark:bg-blue-600/20 dark:text-blue-400'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
          {currentUser ? (
            <div className="space-y-1">
              <p className="font-semibold text-slate-800 dark:text-slate-200 truncate">{currentUser.name}</p>
              <p className="truncate">{currentUser.email}</p>
              <p className="capitalize font-mono text-blue-600 dark:text-blue-400">{currentUser.role} role</p>
            </div>
          ) : (
            <p>Sign in to manage private repos &amp; RBAC roles.</p>
          )}
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-950/60" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative z-10 w-64 max-w-[80vw] flex flex-col bg-white dark:bg-[#0E1525] border-r border-slate-200 dark:border-slate-800">
            <div className="h-14 flex items-center justify-between px-4 border-b border-slate-200 dark:border-slate-800">
              <span className="text-base font-bold text-slate-900 dark:text-white">LiCode</span>
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav aria-label="Mobile workspace navigation" className="p-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveView(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 rounded-lg px-3 py-3 text-sm font-medium ${
                      active
                        ? 'bg-blue-600/15 text-blue-700 dark:text-blue-400'
                        : 'text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean Single-Row Top Header */}
        <header className="sticky top-0 z-30 h-14 lg:h-16 flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0E1525]/95 backdrop-blur-xs px-4 lg:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="flex items-center gap-2 text-sm truncate">
              <span className="font-semibold text-slate-900 dark:text-white lg:hidden">LiCode</span>
              <span className="text-slate-400 lg:hidden">/</span>
              <span className="text-slate-500 dark:text-slate-400 hidden sm:inline">Workspace</span>
              <span className="text-slate-400 hidden sm:inline">/</span>
              <span className="font-semibold text-slate-900 dark:text-white truncate">
                {activeView === 'editor' ? `${activeNavLabel} · ${activeRepoName}` : activeNavLabel}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            {currentUser ? (
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] px-3.5 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign Out</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>Sign In</span>
              </button>
            )}
          </div>
        </header>

        {/* Active View Viewport */}
        <main className="flex-1 p-4 lg:p-6 max-w-[1600px] w-full mx-auto">
          {activeView === 'editor' && (
            <EditorWorkspace
              repositories={repositories}
              activeRepoId={activeRepoId}
              onSelectRepo={joinRoom}
              code={code}
              language={language}
              onCodeChange={handleCodeChange}
              onLanguageChange={handleLanguageChange}
              onCursorLineChange={handleCursorLineChange}
              onActiveFileChange={handleActiveFileChange}
              plugins={plugins}
              peers={peers}
              wsConnected={wsConnected}
              selfClientId={selfClientId}
              authToken={authToken}
              onAnalysisComplete={fetchDashboard}
            />
          )}

          {activeView === 'dashboard' && (
            <DashboardView
              dashboard={dashboard}
              repositories={repositories}
              authToken={authToken}
              onRefresh={fetchDashboard}
            />
          )}

          {activeView === 'repositories' && (
            <RepositoriesView
              repositories={repositories}
              currentUser={currentUser}
              authToken={authToken}
              onOpenInEditor={(repoId) => {
                joinRoom(repoId);
                setActiveView('editor');
              }}
              onRefreshRepos={() => fetchRepos()}
              onRequireAuth={() => setAuthModalOpen(true)}
            />
          )}

          {activeView === 'integrations' && (
            <IntegrationsPluginsView
              integrations={integrations}
              plugins={plugins}
              authStatus={authStatus}
              onRefreshIntegrations={fetchIntegrations}
              onRefreshPlugins={fetchPlugins}
              onImportCodeToEditor={handleImportCodeToEditor}
            />
          )}

          {activeView === 'docs' && <ArchitectureDocsView />}
        </main>
      </div>

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        authStatus={authStatus}
        onAuthenticated={handleAuthenticated}
      />
    </div>
  );
}
