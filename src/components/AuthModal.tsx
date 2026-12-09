import React, { useEffect, useState } from 'react';
import { Github, KeyRound, ShieldCheck, X } from 'lucide-react';
import { toast } from 'sonner';
import type { AuthStatusResponse, UserProfile } from '../types';
import { safeParseJsonResponse } from '../utils/safeJson';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  authStatus: AuthStatusResponse | null;
  onAuthenticated: (token: string, user: UserProfile, meta?: { claimedAdmin?: boolean }) => void;
}

type AuthTab = 'login' | 'register' | 'claim-admin';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function AuthModal({ open, onClose, authStatus, onAuthenticated }: AuthModalProps) {
  const [tab, setTab] = useState<AuthTab>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passcode, setPasscode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setError(null);
      if (authStatus && !authStatus.adminClaimed) {
        setTab('claim-admin');
      } else {
        setTab('login');
      }
    }
  }, [open, authStatus]);

  if (!open) return null;

  const validateForm = (): string | null => {
    const trimmedEmail = email.trim();
    if (tab === 'claim-admin' || tab === 'register') {
      const trimmedName = name.trim();
      if (trimmedName.length < 2) {
        return 'Full name must be at least 2 characters.';
      }
      if (trimmedName.length > 80) {
        return 'Full name must be 80 characters or fewer.';
      }
    }
    if (!EMAIL_PATTERN.test(trimmedEmail)) {
      return 'Please enter a valid work email address.';
    }
    if (tab === 'login') {
      if (!password) {
        return 'Password is required.';
      }
    } else {
      if (password.length < 8) {
        return 'Password must be at least 8 characters.';
      }
      if (password.length > 128) {
        return 'Password must be 128 characters or fewer.';
      }
    }
    if (tab === 'claim-admin' && authStatus?.adminPasscodeConfigured && !passcode.trim()) {
      return 'Admin setup passcode is required.';
    }
    return null;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const validationError = validateForm();
    if (validationError) {
      setError(validationError);
      return;
    }

    setSubmitting(true);

    const endpoint =
      tab === 'claim-admin'
        ? '/api/auth/claim-admin'
        : tab === 'register'
        ? '/api/auth/register'
        : '/api/auth/login';

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim().toLowerCase(),
          password,
          passcode: passcode.trim() || undefined,
        }),
      });

      const parsed = await safeParseJsonResponse<{
        token?: string;
        user?: UserProfile;
        error?: string;
      }>(res);

      if (!parsed.ok || !parsed.data) {
        throw new Error(parsed.error || 'Authentication failed.');
      }

      const { token, user } = parsed.data;
      if (!token || !user) {
        throw new Error('Server returned an incomplete authentication response.');
      }

      const claimedAdmin = tab === 'claim-admin';
      setName('');
      setEmail('');
      setPassword('');
      setPasscode('');
      onAuthenticated(token, user, { claimedAdmin });
      toast.success(
        claimedAdmin
          ? `Workspace Admin created for ${user.name}. Redirecting to Admin Dashboard.`
          : `Signed in as ${user.name} (${user.role}).`
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to authenticate.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGitHubOAuth = async () => {
    setError(null);
    try {
      const res = await fetch('/api/auth/oauth/github/url', {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      });
      const parsed = await safeParseJsonResponse<{ url?: string; error?: string }>(res);
      if (!parsed.ok || !parsed.data?.url) {
        setError(parsed.error || 'GitHub OAuth is not configured on this server.');
        return;
      }
      const popup = window.open(parsed.data.url, 'licode_github_oauth', 'width=600,height=700');
      if (!popup) {
        setError('Please allow popups for this site to sign in with GitHub.');
      }
    } catch {
      setError('Could not initiate GitHub OAuth flow.');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 shadow-2xl">
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-blue-600 dark:text-blue-400" />
            <h2 id="auth-modal-title" className="text-base font-semibold text-slate-900 dark:text-white">
              LiCode Account Access
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode selector */}
        <div className="mt-4 flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-[#0B1120] p-1">
          <button
            type="button"
            onClick={() => {
              setTab('login');
              setError(null);
            }}
            className={`flex-1 rounded-md py-1.5 text-xs font-medium transition-colors cursor-pointer ${
              tab === 'login'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('register');
              setError(null);
            }}
            className={`flex-1 rounded-md py-1.5 text-xs font-medium transition-colors cursor-pointer ${
              tab === 'register'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Sign Up
          </button>
          {!authStatus?.adminClaimed && (
            <button
              type="button"
              onClick={() => {
                setTab('claim-admin');
                setError(null);
              }}
              className={`flex-1 rounded-md py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                tab === 'claim-admin'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Claim Admin
            </button>
          )}
        </div>

        {/* GitHub OAuth Provider Button */}
        <div className="mt-4">
          <button
            type="button"
            onClick={handleGitHubOAuth}
            className="flex w-full h-10 items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] px-4 text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <Github className="h-4 w-4" />
            <span>Continue with GitHub OAuth</span>
          </button>
          {authStatus && !authStatus.oauth.github.configured && (
            <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              GitHub OAuth requires <code className="font-mono">GITHUB_CLIENT_ID</code> &amp;{' '}
              <code className="font-mono">GITHUB_CLIENT_SECRET</code>. Callback:{' '}
              <code className="font-mono break-all">{authStatus.oauth.github.callbackUrl}</code>
            </p>
          )}
        </div>

        <div className="my-4 flex items-center gap-3 text-xs text-slate-400">
          <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
          <span>or with email</span>
          <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-3">
          {tab === 'claim-admin' && (
            <div className="rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 p-3 text-xs text-blue-900 dark:text-blue-200">
              First-run setup: create the primary Workspace Admin account to manage repository RBAC and global user roles.
            </div>
          )}

          {(tab === 'register' || tab === 'claim-admin') && (
            <div>
              <label htmlFor="auth-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Full Name
              </label>
              <input
                id="auth-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Alex Rivera"
                className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-3 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Work Email
            </label>
            <input
              id="auth-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="developer@company.com"
              className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-3 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimum 8 characters"
              className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-3 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </div>

          {tab === 'claim-admin' && authStatus?.adminPasscodeConfigured && (
            <div>
              <label htmlFor="auth-passcode" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Admin Setup Passcode
              </label>
              <input
                id="auth-passcode"
                type="password"
                required
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-3 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
              />
            </div>
          )}

          {error && (
            <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full h-10 items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-60 transition-colors cursor-pointer"
          >
            <KeyRound className="h-4 w-4" />
            <span>
              {submitting
                ? 'Authenticating...'
                : tab === 'claim-admin'
                ? 'Create Admin Account'
                : tab === 'register'
                ? 'Create Developer Account'
                : 'Sign In'}
            </span>
          </button>
        </form>
      </div>
    </div>
  );
}
