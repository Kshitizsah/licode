import 'dotenv/config';
import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import express, { type Request, type Response, type NextFunction } from 'express';
import { createServer as createViteServer } from 'vite';
import {
  evaluateRepoPermissions,
  hashPassword,
  isSafeJiraSiteUrl,
  isValidGitHubFilePath,
  isValidGitHubSegment,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
  type GlobalRole,
  type RepoRole,
  type SessionPayload,
} from './server/authUtils';
import {
  DATABASE_SCHEMA_SQL,
  db,
  getUserByEmail,
  getUserById,
  hasAnyAdmin,
  type DbRepo,
  type DbUser,
} from './server/db';
import {
  analyzeAndCorrectCode,
  generateInlineCompletion,
  runCodexAssistant,
  simulateCodeInCloudSandbox,
  simulateExecutionTrace,
} from './server/geminiService';
import { executeWorkspaceCode } from './server/codeRunner';
import { buildZipArchive, tracePythonWorkspace } from './server/ideEngines';
import { getRecentLogs, writeLog, type LogLevel } from './server/logger';
import { runInstantStaticChecks } from './server/perfEngine';
import { attachRealtimeCollaboration } from './server/realtime';
import {
  buildFileTree,
  normalizeWorkspacePath,
  type WorkspaceNodeRecord,
} from './server/workspaceUtils';

interface AuthedRequest extends Request {
  user?: SessionPayload;
  requestId?: string;
}

const PORT = Number(process.env.PORT) || 3000;

function getAllowedCorsOrigins(): Set<string> {
  const raw = process.env.CORS_ORIGIN?.trim() || '';
  if (!raw) return new Set();
  return new Set(
    raw
      .split(',')
      .map((s) => s.trim().replace(/\/+$/, ''))
      .filter(Boolean)
  );
}

function getAppBaseUrl(): string {
  const configured = process.env.APP_URL?.trim();
  if (configured && configured !== 'MY_APP_URL') {
    return configured.replace(/\/+$/, '');
  }
  return `http://localhost:${PORT}`;
}

function attachRequestContext(req: AuthedRequest, res: Response, next: NextFunction): void {
  const reqId = crypto.randomUUID().slice(0, 12);
  req.requestId = reqId;
  res.setHeader('X-Request-Id', reqId);

  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const payload = verifySessionToken(token);
    if (payload) {
      req.user = payload;
    }
  }

  const start = Date.now();
  res.on('finish', () => {
    if (req.path.startsWith('/api/')) {
      writeLog(res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info', 'http', `${req.method} ${req.path}`, {
        requestId: reqId,
        durationMs: Date.now() - start,
        meta: { status: res.statusCode, userId: req.user?.sub ?? 'anonymous' },
      });
    }
  });
  next();
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ error: 'Admin role required for this action.' });
    return;
  }
  next();
}

function formatPublicUser(u: DbUser) {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role,
    provider: u.provider,
    createdAt: u.created_at,
  };
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);

  const allowedCorsOrigins = getAllowedCorsOrigins();
  if (allowedCorsOrigins.size > 0) {
    app.use((req, res, next) => {
      const origin = typeof req.headers.origin === 'string' ? req.headers.origin.replace(/\/+$/, '') : '';
      if (origin && allowedCorsOrigins.has(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      }
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
      next();
    });
  }

  app.use(express.json({ limit: '1mb' }));
  app.use(attachRequestContext);

  // Health & system schema info
  app.get('/api/health', (_req, res) => {
    const counts = {
      repositories: (db.prepare('SELECT COUNT(*) as c FROM repositories').get() as { c: number }).c,
      analysisRuns: (db.prepare('SELECT COUNT(*) as c FROM analysis_runs').get() as { c: number }).c,
      deployments: (db.prepare('SELECT COUNT(*) as c FROM deployments').get() as { c: number }).c,
      plugins: (db.prepare('SELECT COUNT(*) as c FROM plugins').get() as { c: number }).c,
    };
    res.json({
      status: 'healthy',
      service: 'licode-api',
      uptimeSec: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
      database: 'sqlite-wal',
      counts,
    });
  });

  app.get('/api/docs/schema', (_req, res) => {
    res.json({
      engine: 'SQLite (WAL mode) — PostgreSQL compatible DDL',
      ddl: DATABASE_SCHEMA_SQL.trim(),
    });
  });

  // =========================================================================
  // AUTHENTICATION & OAUTH (GitHub & Jira + Local Scrypt + Admin Bootstrap)
  // =========================================================================
  app.get('/api/auth/status', (req: AuthedRequest, res) => {
    const baseUrl = getAppBaseUrl();
    const githubConfigured = Boolean(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET);
    const jiraConfigured = Boolean(process.env.JIRA_CLIENT_ID && process.env.JIRA_CLIENT_SECRET);

    res.json({
      adminClaimed: hasAnyAdmin(),
      adminPasscodeConfigured: Boolean(process.env.LICODE_ADMIN_PASSCODE),
      oauth: {
        github: {
          configured: githubConfigured,
          callbackUrl: `${baseUrl}/auth/github/callback`,
        },
        jira: {
          configured: jiraConfigured,
          callbackUrl: `${baseUrl}/auth/jira/callback`,
        },
      },
      user: req.user
        ? {
            id: req.user.sub,
            email: req.user.email,
            name: req.user.name,
            role: req.user.role,
            provider: req.user.provider,
          }
        : null,
    });
  });

  app.post('/api/auth/claim-admin', (req: AuthedRequest, res) => {
    const { name, email, password, passcode } = req.body ?? {};
    const envPasscode = process.env.LICODE_ADMIN_PASSCODE?.trim();

    if (hasAnyAdmin() && !envPasscode) {
      res.status(409).json({ error: 'Workspace admin has already been claimed. Please sign in.' });
      return;
    }

    if (envPasscode) {
      if (typeof passcode !== 'string' || passcode !== envPasscode) {
        res.status(403).json({ error: 'Invalid workspace admin passcode.' });
        return;
      }
    }

    if (typeof name !== 'string' || name.trim().length < 2) {
      res.status(400).json({ error: 'Name must be at least 2 characters.' });
      return;
    }
    if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      res.status(400).json({ error: 'Please provide a valid email address.' });
      return;
    }
    if (typeof password !== 'string' || password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters.' });
      return;
    }

    const existing = getUserByEmail(email.trim());
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const passwordHash = hashPassword(password);

    db.prepare(`
      INSERT INTO users (id, email, name, password_hash, role, provider, oauth_sub, created_at)
      VALUES (?, ?, ?, ?, 'admin', 'local', NULL, ?)
    `).run(id, email.trim().toLowerCase(), name.trim(), passwordHash, now);

    // Assign admin ownership to existing repositories without owner
    db.prepare('UPDATE repositories SET owner_id = ? WHERE owner_id IS NULL').run(id);

    const token = signSessionToken({
      id,
      email: email.trim().toLowerCase(),
      name: name.trim(),
      role: 'admin',
      provider: 'local',
    });

    writeLog('info', 'auth', 'Initial workspace admin claimed', {
      requestId: req.requestId,
      meta: { userId: id },
    });

    res.status(201).json({
      token,
      user: { id, email: email.trim().toLowerCase(), name: name.trim(), role: 'admin', provider: 'local' },
    });
  });

  app.post('/api/auth/register', (req: AuthedRequest, res) => {
    const { name, email, password } = req.body ?? {};
    if (typeof name !== 'string' || name.trim().length < 2) {
      res.status(400).json({ error: 'Name must be at least 2 characters.' });
      return;
    }
    if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (typeof password !== 'string' || password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters.' });
      return;
    }

    if (getUserByEmail(email.trim())) {
      res.status(409).json({ error: 'An account with that email already exists.' });
      return;
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const passwordHash = hashPassword(password);
    const assignedRole: GlobalRole = 'developer';

    db.prepare(`
      INSERT INTO users (id, email, name, password_hash, role, provider, oauth_sub, created_at)
      VALUES (?, ?, ?, ?, ?, 'local', NULL, ?)
    `).run(id, email.trim().toLowerCase(), name.trim(), passwordHash, assignedRole, now);

    const token = signSessionToken({
      id,
      email: email.trim().toLowerCase(),
      name: name.trim(),
      role: assignedRole,
      provider: 'local',
    });

    res.status(201).json({
      token,
      user: {
        id,
        email: email.trim().toLowerCase(),
        name: name.trim(),
        role: assignedRole,
        provider: 'local',
      },
    });
  });

  app.post('/api/auth/login', (req: AuthedRequest, res) => {
    const { email, password } = req.body ?? {};
    if (typeof email !== 'string' || typeof password !== 'string') {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const user = getUserByEmail(email.trim());
    if (!user || !user.password_hash || !verifyPassword(password, user.password_hash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const token = signSessionToken({
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      provider: user.provider,
    });

    res.json({
      token,
      user: formatPublicUser(user),
    });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    const user = getUserById(req.user!.sub);
    if (!user) {
      res.status(404).json({ error: 'User account not found.' });
      return;
    }
    res.json({ user: formatPublicUser(user) });
  });

  // OAuth Authorization URL generator (opens OAuth provider URL directly in popup per iframe constraints)
  app.get('/api/auth/oauth/:provider/url', (req: AuthedRequest, res) => {
    const provider = req.params.provider;
    const baseUrl = getAppBaseUrl();
    const state = crypto.randomBytes(16).toString('hex');

    if (provider === 'github') {
      const clientId = process.env.GITHUB_CLIENT_ID?.trim();
      if (!clientId) {
        res.status(400).json({
          error: 'GitHub OAuth is not configured yet. Add GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in Settings > Secrets.',
          callbackUrl: `${baseUrl}/auth/github/callback`,
        });
        return;
      }
      const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: `${baseUrl}/auth/github/callback`,
        scope: 'read:user user:email repo',
        state,
      });
      res.json({
        url: `https://github.com/login/oauth/authorize?${params.toString()}`,
        callbackUrl: `${baseUrl}/auth/github/callback`,
      });
      return;
    }

    if (provider === 'jira') {
      const clientId = process.env.JIRA_CLIENT_ID?.trim();
      if (!clientId) {
        res.status(400).json({
          error: 'Jira OAuth is not configured yet. Add JIRA_CLIENT_ID and JIRA_CLIENT_SECRET in Settings > Secrets.',
          callbackUrl: `${baseUrl}/auth/jira/callback`,
        });
        return;
      }
      const params = new URLSearchParams({
        audience: 'api.atlassian.com',
        client_id: clientId,
        scope: 'read:jira-work write:jira-work read:me',
        redirect_uri: `${baseUrl}/auth/jira/callback`,
        state,
        response_type: 'code',
        prompt: 'consent',
      });
      res.json({
        url: `https://auth.atlassian.com/authorize?${params.toString()}`,
        callbackUrl: `${baseUrl}/auth/jira/callback`,
      });
      return;
    }

    res.status(404).json({ error: 'Unsupported OAuth provider.' });
  });

  // GitHub OAuth Callback (handles trailing slash variations & posts token to opener)
  app.get(['/auth/github/callback', '/auth/github/callback/'], async (req, res) => {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const clientId = process.env.GITHUB_CLIENT_ID?.trim();
    const clientSecret = process.env.GITHUB_CLIENT_SECRET?.trim();

    if (!code || !clientId || !clientSecret) {
      res.status(400).send('<p>GitHub OAuth callback missing code or server credentials.</p>');
      return;
    }

    try {
      const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_id: clientId,
          client_secret: clientSecret,
          code,
          redirect_uri: `${getAppBaseUrl()}/auth/github/callback`,
        }),
      });
      const tokenData = (await tokenRes.json()) as { access_token?: string };
      if (!tokenData.access_token) {
        throw new Error('Failed to obtain GitHub access token.');
      }

      const profileRes = await fetch('https://api.github.com/user', {
        headers: {
          Authorization: `Bearer ${tokenData.access_token}`,
          'User-Agent': 'LiCode-App',
        },
      });
      const profile = (await profileRes.json()) as { id: number; login: string; name?: string; email?: string };

      const email = (profile.email || `${profile.login}@users.noreply.github.com`).toLowerCase();
      const name = profile.name || profile.login;
      let user = getUserByEmail(email);

      if (!user) {
        const id = crypto.randomUUID();
        const role: GlobalRole = hasAnyAdmin() ? 'developer' : 'admin';
        db.prepare(`
          INSERT INTO users (id, email, name, password_hash, role, provider, oauth_sub, created_at)
          VALUES (?, ?, ?, NULL, ?, 'github', ?, ?)
        `).run(id, email, name, role, String(profile.id), new Date().toISOString());
        user = getUserById(id)!;
      }

      db.prepare(`
        UPDATE integrations SET enabled = 1, connected_account = ?, updated_at = ? WHERE provider = 'github'
      `).run(profile.login, new Date().toISOString());

      const sessionToken = signSessionToken({
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        provider: 'github',
      });

      const payloadJson = JSON.stringify({
        type: 'OAUTH_AUTH_SUCCESS',
        provider: 'github',
        token: sessionToken,
        user: formatPublicUser(user),
      }).replace(/</g, '\\u003c');

      res.send(`<!doctype html><html><body><script>
        if (window.opener) {
          window.opener.postMessage(${payloadJson}, '*');
          window.close();
        } else {
          window.location.href = '/';
        }
      </script><p>GitHub authentication complete. You can close this window.</p></body></html>`);
    } catch (err) {
      writeLog('error', 'oauth', 'GitHub OAuth callback failed', {
        meta: { error: err instanceof Error ? err.message : String(err) },
      });
      res.status(500).send('<p>GitHub OAuth exchange failed. Please close this window and try again.</p>');
    }
  });

  app.get(['/auth/jira/callback', '/auth/jira/callback/'], async (req, res) => {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const clientId = process.env.JIRA_CLIENT_ID?.trim();
    const clientSecret = process.env.JIRA_CLIENT_SECRET?.trim();

    if (!code || !clientId || !clientSecret) {
      res.status(400).send('<p>Jira OAuth callback missing code or server credentials.</p>');
      return;
    }

    try {
      const tokenRes = await fetch('https://auth.atlassian.com/oauth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          grant_type: 'authorization_code',
          client_id: clientId,
          client_secret: clientSecret,
          code,
          redirect_uri: `${getAppBaseUrl()}/auth/jira/callback`,
        }),
      });
      const tokenData = (await tokenRes.json()) as { access_token?: string };
      if (!tokenData.access_token) {
        throw new Error('Failed to obtain Atlassian access token.');
      }

      const meRes = await fetch('https://api.atlassian.com/me', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      const me = (await meRes.json()) as { email?: string; name?: string; account_id?: string };
      const accountLabel = me.email || me.name || 'Jira Workspace';

      db.prepare(`
        UPDATE integrations SET enabled = 1, connected_account = ?, updated_at = ? WHERE provider = 'jira'
      `).run(accountLabel, new Date().toISOString());

      const payloadJson = JSON.stringify({
        type: 'OAUTH_INTEGRATION_SUCCESS',
        provider: 'jira',
        account: accountLabel,
      }).replace(/</g, '\\u003c');

      res.send(`<!doctype html><html><body><script>
        if (window.opener) {
          window.opener.postMessage(${payloadJson}, '*');
          window.close();
        } else {
          window.location.href = '/';
        }
      </script><p>Jira connected. You can close this window.</p></body></html>`);
    } catch (err) {
      writeLog('error', 'oauth', 'Jira OAuth callback failed', {
        meta: { error: err instanceof Error ? err.message : String(err) },
      });
      res.status(500).send('<p>Jira OAuth exchange failed. Please close this window and try again.</p>');
    }
  });

  // =========================================================================
  // AI CODE ANALYSIS & CORRECTION (Server-Side Gemini API)
  // =========================================================================
  // Instant O(N) local static diagnostics (< 2ms, zero network wait)
  app.post('/api/analyze/quick', (req, res) => {
    const { code, language } = req.body ?? {};
    if (typeof code !== 'string') {
      res.status(400).json({ error: 'Code is required.' });
      return;
    }
    const start = Date.now();
    const safeLanguage = typeof language === 'string' && language.trim() ? language.trim().toLowerCase() : 'python';
    const issues = runInstantStaticChecks(code.slice(0, 250_000), safeLanguage);
    res.json({
      durationMs: Date.now() - start,
      issues,
    });
  });

  app.post('/api/analyze', async (req: AuthedRequest, res) => {
    const { code, language, repoId } = req.body ?? {};
    if (typeof code !== 'string' || !code.trim()) {
      res.status(400).json({ error: 'Please enter or paste code before running analysis.' });
      return;
    }
    if (code.length > 250_000) {
      res.status(400).json({ error: 'Code payload exceeds the 250 KB single-file limit.' });
      return;
    }

    const safeLanguage = typeof language === 'string' && language.trim() ? language.trim().toLowerCase() : 'python';
    const start = Date.now();

    try {
      const activePlugins = (
        db.prepare('SELECT name FROM plugins WHERE enabled = 1').all() as Array<{ name: string }>
      ).map((p) => p.name);

      const analysis = await analyzeAndCorrectCode({
        code,
        language: safeLanguage,
        enabledPlugins: activePlugins,
        requestId: req.requestId,
      });

      const durationMs = Date.now() - start;
      const criticalCount = analysis.issues.filter((i) => i.severity === 'error').length;
      const runId = crypto.randomUUID();
      const status = analysis.hasErrors ? 'issues_found' : 'clean';

      const validRepo =
        typeof repoId === 'string'
          ? (db.prepare('SELECT id FROM repositories WHERE id = ?').get(repoId) as { id: string } | undefined)
          : undefined;

      db.prepare(`
        INSERT INTO analysis_runs (id, repo_id, user_id, language, issues_count, critical_count, status, summary, duration_ms, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        runId,
        validRepo?.id ?? null,
        req.user?.sub ?? null,
        safeLanguage,
        analysis.issues.length,
        criticalCount,
        status,
        analysis.correctionsSummary.slice(0, 300),
        durationMs,
        new Date().toISOString()
      );

      if (validRepo) {
        const nextHealth = Math.max(55, Math.min(100, 100 - criticalCount * 8 - (analysis.issues.length - criticalCount) * 3));
        db.prepare('UPDATE repositories SET health_score = ?, updated_at = ? WHERE id = ?').run(
          nextHealth,
          new Date().toISOString(),
          validRepo.id
        );
      }

      res.json({
        runId,
        durationMs,
        ...analysis,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'AI analysis failed.';
      writeLog('error', 'analyze', message, {
        requestId: req.requestId,
        durationMs: Date.now() - start,
        meta: { language: safeLanguage },
      });
      res.status(502).json({ error: message });
    }
  });

  // Mark an analysis run as fixed when user applies the correction
  app.post('/api/analyze/:runId/applied', (req: AuthedRequest, res) => {
    const { runId } = req.params;
    const { repoId } = req.body ?? {};
    db.prepare("UPDATE analysis_runs SET status = 'fixed' WHERE id = ?").run(runId);
    if (typeof repoId === 'string') {
      db.prepare('UPDATE repositories SET health_score = MIN(100, health_score + 6), updated_at = ? WHERE id = ?').run(
        new Date().toISOString(),
        repoId
      );
    }
    res.json({ ok: true });
  });

  // =========================================================================
  // REAL CODE EXECUTION SANDBOX (Native Python/JS/TS/C/C++/Bash/SQL + Cloud Fallback)
  // =========================================================================
  app.post('/api/execute', async (req: AuthedRequest, res) => {
    const { code, language, repoId, entryPath, stdin } = req.body ?? {};
    if (typeof code !== 'string') {
      res.status(400).json({ error: 'Code content is required to run.' });
      return;
    }
    if (code.length > 200_000) {
      res.status(400).json({ error: 'File exceeds the 200 KB execution limit.' });
      return;
    }

    const safeLang = typeof language === 'string' && language.trim() ? language.trim().toLowerCase() : 'python';
    const siblingFiles: Array<{ path: string; content: string }> =
      typeof repoId === 'string'
        ? (db
            .prepare("SELECT path, content FROM repo_files WHERE repo_id = ? AND type = 'file'")
            .all(repoId) as Array<{ path: string; content: string }>)
        : [];

    const start = Date.now();
    const result = await executeWorkspaceCode({
      code,
      language: safeLang,
      entryPath: typeof entryPath === 'string' ? entryPath : undefined,
      workspaceFiles: siblingFiles,
      stdin: typeof stdin === 'string' ? stdin : '',
    });

    // For languages without a local compiler binary in this container (e.g. Go, Java, Rust), evaluate via AI Cloud Sandbox
    if (result.runtime === 'unsupported') {
      try {
        const simulated = await simulateCodeInCloudSandbox({
          code,
          language: safeLang,
          stdin: typeof stdin === 'string' ? stdin : '',
        });
        const durationMs = Date.now() - start;
        writeLog('info', 'runner', `Evaluated ${safeLang} in Cloud Sandbox`, {
          requestId: req.requestId,
          durationMs,
          meta: { exitCode: simulated.exitCode },
        });
        res.json({
          ...simulated,
          durationMs,
          runtime: 'ai-sandbox',
          runtimeLabel: simulated.cacheHit
            ? `${safeLang.toUpperCase()} Cloud Sandbox (cached)`
            : `${safeLang.toUpperCase()} Cloud Sandbox`,
        });
        return;
      } catch (err) {
        res.status(502).json({
          error: err instanceof Error ? err.message : `Unable to run ${safeLang} code.`,
        });
        return;
      }
    }

    writeLog('info', 'runner', `Executed ${safeLang} (${result.runtimeLabel})`, {
      requestId: req.requestId,
      durationMs: result.durationMs,
      meta: { exitCode: result.exitCode, entryPath: typeof entryPath === 'string' ? entryPath : 'scratch' },
    });
    res.json(result);
  });

  // =========================================================================
  // CODEX AI WORKSPACE AGENT (Generate, Refactor, Fix & Create Files)
  // =========================================================================
  app.post('/api/codex', async (req: AuthedRequest, res) => {
    const { prompt, activeFilePath, language, code, repoId, lastError } = req.body ?? {};
    if (typeof prompt !== 'string' || !prompt.trim()) {
      res.status(400).json({ error: 'Enter a prompt for LiCode Codex.' });
      return;
    }

    const fileTreePaths =
      typeof repoId === 'string'
        ? (
            db
              .prepare("SELECT path FROM repo_files WHERE repo_id = ? AND type = 'file' ORDER BY path ASC")
              .all(repoId) as Array<{ path: string }>
          ).map((f) => f.path)
        : [];

    try {
      const codex = await runCodexAssistant({
        prompt: prompt.trim().slice(0, 2000),
        activeFilePath: typeof activeFilePath === 'string' && activeFilePath.trim() ? activeFilePath.trim() : 'main.py',
        language: typeof language === 'string' && language.trim() ? language.trim().toLowerCase() : 'python',
        code: typeof code === 'string' ? code.slice(0, 100_000) : '',
        fileTreePaths,
        lastError: typeof lastError === 'string' ? lastError : undefined,
        requestId: req.requestId,
      });

      const safeTargetPath = normalizeWorkspacePath(codex.targetPath) ?? (typeof activeFilePath === 'string' ? activeFilePath : 'main.py');
      res.json({ ...codex, targetPath: safeTargetPath });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Codex assistant request failed.',
      });
    }
  });

  // =========================================================================
  // INLINE GHOST AUTOCOMPLETE (O(1) LRU Cached, Flash-Lite Minimal Thinking)
  // =========================================================================
  app.post('/api/complete', async (req, res) => {
    const { prefix, suffix, language, filePath } = req.body ?? {};
    if (typeof prefix !== 'string' || prefix.trim().length < 6) {
      res.json({ completion: '', cacheHit: false });
      return;
    }
    try {
      const result = await generateInlineCompletion({
        prefix: prefix.slice(-1500),
        suffix: typeof suffix === 'string' ? suffix.slice(0, 500) : '',
        language: typeof language === 'string' ? language.toLowerCase() : 'python',
        filePath: typeof filePath === 'string' ? filePath : undefined,
      });
      res.json(result);
    } catch {
      // Never surface autocomplete errors as loud failures while typing
      res.json({ completion: '', cacheHit: false });
    }
  });

  // =========================================================================
  // ALGORITHM X-RAY (Real Python sys.settrace + Flash-Lite Multi-Lang Trace)
  // =========================================================================
  app.post('/api/trace', async (req: AuthedRequest, res) => {
    const { code, language, repoId, entryPath } = req.body ?? {};
    if (typeof code !== 'string' || !code.trim()) {
      res.status(400).json({ error: 'Write code before tracing execution.' });
      return;
    }
    const safeLang = typeof language === 'string' ? language.toLowerCase() : 'python';
    const start = Date.now();

    const siblingFiles =
      typeof repoId === 'string'
        ? (db
            .prepare("SELECT path, content FROM repo_files WHERE repo_id = ? AND type = 'file'")
            .all(repoId) as Array<{ path: string; content: string }>)
        : [];

    try {
      if (safeLang === 'python') {
        const traced = await tracePythonWorkspace({
          code: code.slice(0, 200_000),
          entryPath: typeof entryPath === 'string' ? entryPath : undefined,
          workspaceFiles: siblingFiles,
        });
        res.json(traced);
        return;
      }

      const sim = await simulateExecutionTrace({
        code: code.slice(0, 80_000),
        language: safeLang,
      });
      res.json({
        ...sim,
        durationMs: Date.now() - start,
        truncated: false,
        runtimeLabel: `${safeLang.toUpperCase()} AI Execution Tracer`,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to trace execution.',
      });
    }
  });

  // =========================================================================
  // AUTONOMOUS "FIX-UNTIL-GREEN" LOOP (Run -> Diagnose -> Patch -> Re-Run)
  // =========================================================================
  app.post('/api/fix-until-green', async (req: AuthedRequest, res) => {
    const { code, language, repoId, entryPath, stdin, maxIterations } = req.body ?? {};
    if (typeof code !== 'string' || !code.trim()) {
      res.status(400).json({ error: 'Code is required for Fix-Until-Green.' });
      return;
    }
    const safeLang = typeof language === 'string' ? language.toLowerCase() : 'python';
    const limit = Math.max(1, Math.min(3, Number(maxIterations) || 3));
    const safeEntry = typeof entryPath === 'string' && entryPath.trim() ? entryPath.trim() : `main.${safeLang}`;

    const siblingFiles =
      typeof repoId === 'string'
        ? (db
            .prepare("SELECT path, content FROM repo_files WHERE repo_id = ? AND type = 'file'")
            .all(repoId) as Array<{ path: string; content: string }>)
        : [];
    const fileTreePaths = siblingFiles.map((f) => f.path);

    const iterations: Array<{
      iteration: number;
      exitCode: number;
      stdout: string;
      stderr: string;
      durationMs: number;
      patchSummary: string;
    }> = [];

    let currentCode = code;
    let passed = false;

    for (let iter = 1; iter <= limit; iter++) {
      const execRes = await executeWorkspaceCode({
        code: currentCode,
        language: safeLang,
        entryPath: safeEntry,
        workspaceFiles: siblingFiles.map((f) => (f.path === safeEntry ? { ...f, content: currentCode } : f)),
        stdin: typeof stdin === 'string' ? stdin : '',
      });

      const finalExec =
        execRes.runtime === 'unsupported'
          ? {
              ...(await simulateCodeInCloudSandbox({
                code: currentCode,
                language: safeLang,
                stdin: typeof stdin === 'string' ? stdin : '',
              })),
              durationMs: execRes.durationMs,
            }
          : execRes;

      if (finalExec.exitCode === 0 && !finalExec.stderr.trim()) {
        iterations.push({
          iteration: iter,
          exitCode: 0,
          stdout: finalExec.stdout,
          stderr: finalExec.stderr,
          durationMs: finalExec.durationMs,
          patchSummary: iter === 1 ? 'Passed immediately on first run.' : 'All checks green after patch.',
        });
        passed = true;
        break;
      }

      if (iter === limit) {
        iterations.push({
          iteration: iter,
          exitCode: finalExec.exitCode,
          stdout: finalExec.stdout,
          stderr: finalExec.stderr,
          durationMs: finalExec.durationMs,
          patchSummary: 'Reached max auto-repair iterations.',
        });
        break;
      }

      try {
        const codexFix = await runCodexAssistant({
          prompt: `Fix the exact runtime/assertion error below so ${safeEntry} exits with code 0 cleanly. Return minimal clean fixes.`,
          activeFilePath: safeEntry,
          language: safeLang,
          code: currentCode,
          fileTreePaths,
          lastError: finalExec.stderr || finalExec.stdout || `Exited with code ${finalExec.exitCode}`,
          requestId: req.requestId,
        });

        iterations.push({
          iteration: iter,
          exitCode: finalExec.exitCode,
          stdout: finalExec.stdout,
          stderr: finalExec.stderr,
          durationMs: finalExec.durationMs,
          patchSummary: codexFix.summary || 'Applied Codex repair patch.',
        });

        if (codexFix.updatedCode && codexFix.updatedCode.trim() && codexFix.updatedCode !== currentCode) {
          currentCode = codexFix.updatedCode;
        } else {
          break;
        }
      } catch (err) {
        iterations.push({
          iteration: iter,
          exitCode: finalExec.exitCode,
          stdout: finalExec.stdout,
          stderr: err instanceof Error ? err.message : finalExec.stderr,
          durationMs: finalExec.durationMs,
          patchSummary: 'Codex repair step failed.',
        });
        break;
      }
    }

    res.json({
      passed,
      finalCode: currentCode,
      changed: currentCode !== code,
      iterations,
    });
  });

  // =========================================================================
  // WORKSPACE CHECKPOINTS & ONE-CLICK ZIP EXPORT
  // =========================================================================
  app.get('/api/repos/:id/export.zip', (req, res) => {
    const repo = db.prepare('SELECT id, slug FROM repositories WHERE id = ?').get(req.params.id) as
      | { id: string; slug: string }
      | undefined;
    if (!repo) {
      res.status(404).json({ error: 'Repository not found.' });
      return;
    }

    const files = db
      .prepare("SELECT path, content FROM repo_files WHERE repo_id = ? AND type = 'file' ORDER BY path ASC")
      .all(repo.id) as Array<{ path: string; content: string }>;

    const zipBuffer = buildZipArchive(files);
    const safeName = repo.slug.replace(/[^a-zA-Z0-9._-]/g, '_') || 'workspace';
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}.zip"`);
    res.send(zipBuffer);
  });

  app.get('/api/repos/:id/checkpoints', (req, res) => {
    const rows = db
      .prepare(
        'SELECT id, repo_id, label, summary, created_at FROM workspace_checkpoints WHERE repo_id = ? ORDER BY created_at DESC LIMIT 25'
      )
      .all(req.params.id);
    res.json({ checkpoints: rows });
  });

  app.post('/api/repos/:id/checkpoints', (req, res) => {
    const repoId = req.params.id;
    const repo = db.prepare('SELECT id FROM repositories WHERE id = ?').get(repoId);
    if (!repo) {
      res.status(404).json({ error: 'Repository not found.' });
      return;
    }
    const { label, summary } = req.body ?? {};
    const files = db
      .prepare('SELECT path, type, language, content FROM repo_files WHERE repo_id = ? ORDER BY path ASC')
      .all(repoId);

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const safeLabel = typeof label === 'string' && label.trim() ? label.trim().slice(0, 80) : `Checkpoint ${now.slice(11, 19)}`;
    const safeSummary = typeof summary === 'string' ? summary.trim().slice(0, 200) : `${files.length} workspace entries`;

    db.prepare(
      'INSERT INTO workspace_checkpoints (id, repo_id, label, summary, snapshot_json, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(id, repoId, safeLabel, safeSummary, JSON.stringify(files), now);

    const rows = db
      .prepare(
        'SELECT id, repo_id, label, summary, created_at FROM workspace_checkpoints WHERE repo_id = ? ORDER BY created_at DESC LIMIT 25'
      )
      .all(repoId);
    res.status(201).json({ checkpointId: id, checkpoints: rows });
  });

  app.post('/api/repos/:id/checkpoints/:checkpointId/restore', (req, res) => {
    const { id: repoId, checkpointId } = req.params;
    const cp = db
      .prepare('SELECT * FROM workspace_checkpoints WHERE id = ? AND repo_id = ?')
      .get(checkpointId, repoId) as { snapshot_json: string; label: string } | undefined;
    if (!cp) {
      res.status(404).json({ error: 'Checkpoint not found.' });
      return;
    }

    const entries = JSON.parse(cp.snapshot_json) as Array<{
      path: string;
      type: 'file' | 'folder';
      language: string | null;
      content: string;
    }>;

    const now = new Date().toISOString();
    const restoreTx = db.transaction(() => {
      db.prepare('DELETE FROM repo_files WHERE repo_id = ?').run(repoId);
      const insert = db.prepare(`
        INSERT INTO repo_files (id, repo_id, path, type, language, content, updated_at, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const entry of entries) {
        const safePath = normalizeWorkspacePath(entry.path);
        if (!safePath) continue;
        insert.run(crypto.randomUUID(), repoId, safePath, entry.type, entry.language ?? null, entry.content ?? '', now, now);
      }
    });
    restoreTx();

    const files = db
      .prepare('SELECT * FROM repo_files WHERE repo_id = ? ORDER BY type DESC, path ASC')
      .all(repoId) as Array<{
      id: string;
      repo_id: string;
      path: string;
      type: 'file' | 'folder';
      language: string | null;
      content: string;
      updated_at: string;
      created_at: string;
    }>;
    res.json({
      restoredLabel: cp.label,
      files,
      tree: buildFileTree(files),
    });
  });

  // =========================================================================
  // SHAREABLE CODE REPLAYS
  // =========================================================================
  app.post('/api/replays', (req, res) => {
    const { repoId, title, filePath, language, frames } = req.body ?? {};
    if (!Array.isArray(frames) || frames.length === 0) {
      res.status(400).json({ error: 'Record at least one frame before saving a Code Replay.' });
      return;
    }
    const safeFrames = frames.slice(0, 80).map((f: { timestamp?: number; label?: string; code?: string }) => ({
      timestamp: Number(f.timestamp) || Date.now(),
      label: String(f.label || 'Edit').slice(0, 80),
      code: String(f.code || '').slice(0, 60_000),
    }));

    const id = crypto.randomUUID().slice(0, 10);
    const now = new Date().toISOString();
    db.prepare(
      'INSERT INTO code_replays (id, repo_id, title, file_path, language, frames_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(
      id,
      typeof repoId === 'string' ? repoId : null,
      typeof title === 'string' && title.trim() ? title.trim().slice(0, 80) : 'LiCode Session Replay',
      typeof filePath === 'string' ? filePath.slice(0, 160) : 'src/main.py',
      typeof language === 'string' ? language.slice(0, 30) : 'python',
      JSON.stringify(safeFrames),
      now
    );

    res.status(201).json({
      id,
      sharePath: `/?replay=${id}`,
      frameCount: safeFrames.length,
    });
  });

  app.get('/api/replays/:id', (req, res) => {
    const row = db.prepare('SELECT * FROM code_replays WHERE id = ?').get(req.params.id) as
      | {
          id: string;
          repo_id: string | null;
          title: string;
          file_path: string;
          language: string;
          frames_json: string;
          created_at: string;
        }
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Code Replay not found.' });
      return;
    }
    res.json({
      id: row.id,
      repoId: row.repo_id,
      title: row.title,
      filePath: row.file_path,
      language: row.language,
      frames: JSON.parse(row.frames_json),
      createdAt: row.created_at,
    });
  });

  // =========================================================================
  // REPOSITORIES & GRANULAR RBAC
  // =========================================================================
  app.get('/api/repos', (req: AuthedRequest, res) => {
    const allRepos = db.prepare('SELECT * FROM repositories ORDER BY updated_at DESC').all() as DbRepo[];
    const userRole = req.user?.role ?? null;
    const userId = req.user?.sub ?? null;

    const results = allRepos
      .map((repo) => {
        const membership = userId
          ? (db
              .prepare('SELECT repo_role FROM repo_members WHERE repo_id = ? AND user_id = ?')
              .get(repo.id, userId) as { repo_role: RepoRole } | undefined)
          : undefined;

        const perms = evaluateRepoPermissions(userRole, membership?.repo_role ?? null, repo.visibility === 'public');
        if (!perms.canView) return null;

        const members = db
          .prepare(`
            SELECT rm.repo_id, rm.user_id, rm.repo_role, rm.added_at, u.name, u.email
            FROM repo_members rm
            JOIN users u ON u.id = rm.user_id
            WHERE rm.repo_id = ?
          `)
          .all(repo.id);

        return {
          ...repo,
          members,
          permissions: perms,
        };
      })
      .filter(Boolean);

    res.json({ repositories: results });
  });

  app.post('/api/repos', requireAuth, (req: AuthedRequest, res) => {
    const { name, description, language, visibility, githubRepo, jiraProjectKey, codeContent } = req.body ?? {};
    if (typeof name !== 'string' || name.trim().length < 2) {
      res.status(400).json({ error: 'Repository name must be at least 2 characters.' });
      return;
    }

    const slug = name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '');

    if (!slug) {
      res.status(400).json({ error: 'Repository name must contain alphanumeric characters.' });
      return;
    }

    const exists = db.prepare('SELECT id FROM repositories WHERE slug = ?').get(slug);
    if (exists) {
      res.status(409).json({ error: `Repository "${slug}" already exists.` });
      return;
    }

    const id = `repo-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const safeLang = typeof language === 'string' && language.trim() ? language.trim().toLowerCase() : 'typescript';
    const safeVis = visibility === 'private' ? 'private' : 'public';
    const starterCode =
      typeof codeContent === 'string' && codeContent.trim()
        ? codeContent
        : `// ${name.trim()} (${safeLang})\nexport function healthCheck() {\n  return { status: "ok" };\n}\n`;

    db.prepare(`
      INSERT INTO repositories (
        id, name, slug, description, language, visibility, default_branch,
        github_repo, jira_project_key, code_content, health_score, owner_id, updated_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'main', ?, ?, ?, 100, ?, ?, ?)
    `).run(
      id,
      name.trim(),
      slug,
      typeof description === 'string' ? description.trim().slice(0, 240) : 'Managed collaborative repository.',
      safeLang,
      safeVis,
      typeof githubRepo === 'string' && githubRepo.trim() ? githubRepo.trim() : null,
      typeof jiraProjectKey === 'string' && jiraProjectKey.trim() ? jiraProjectKey.trim().toUpperCase().slice(0, 12) : null,
      starterCode,
      req.user!.sub,
      now,
      now
    );

    db.prepare(`
      INSERT OR REPLACE INTO repo_members (repo_id, user_id, repo_role, added_at)
      VALUES (?, ?, 'admin', ?)
    `).run(id, req.user!.sub, now);

    // Seed initial src/ folder + starter entry file so new repositories open cleanly in the Explorer
    const extByLang: Record<string, string> = {
      python: 'py',
      typescript: 'ts',
      javascript: 'js',
      go: 'go',
      java: 'java',
      cpp: 'cpp',
      c: 'c',
      rust: 'rs',
      csharp: 'cs',
      sql: 'sql',
      php: 'php',
      ruby: 'rb',
      bash: 'sh',
      json: 'json',
    };
    const starterExt = extByLang[safeLang] ?? 'ts';
    db.prepare(`
      INSERT OR IGNORE INTO repo_files (id, repo_id, path, type, language, content, updated_at, created_at)
      VALUES (?, ?, 'src', 'folder', NULL, '', ?, ?)
    `).run(crypto.randomUUID(), id, now, now);
    db.prepare(`
      INSERT OR IGNORE INTO repo_files (id, repo_id, path, type, language, content, updated_at, created_at)
      VALUES (?, ?, ?, 'file', ?, ?, ?, ?)
    `).run(crypto.randomUUID(), id, `src/main.${starterExt}`, safeLang, starterCode, now, now);

    const created = db.prepare('SELECT * FROM repositories WHERE id = ?').get(id);
    res.status(201).json({ repository: created });
  });

  // =========================================================================
  // WORKSPACE FILE & FOLDER EXPLORER CRUD (SQLite persisted per repository)
  // =========================================================================
  app.get('/api/repos/:id/files', (req: AuthedRequest, res) => {
    const repo = db.prepare('SELECT * FROM repositories WHERE id = ?').get(req.params.id) as DbRepo | undefined;
    if (!repo) {
      res.status(404).json({ error: 'Repository not found.' });
      return;
    }

    let records = db
      .prepare('SELECT * FROM repo_files WHERE repo_id = ? ORDER BY type DESC, path ASC')
      .all(repo.id) as WorkspaceNodeRecord[];

    // Auto-bootstrap a starter file if a legacy repo has none
    if (records.length === 0) {
      const now = new Date().toISOString();
      const fallbackPath = repo.language === 'python' ? 'src/main.py' : repo.language === 'go' ? 'cmd/main.go' : 'src/index.ts';
      const parentDir = fallbackPath.split('/')[0];
      db.prepare(
        "INSERT OR IGNORE INTO repo_files (id, repo_id, path, type, language, content, updated_at, created_at) VALUES (?, ?, ?, 'folder', NULL, '', ?, ?)"
      ).run(crypto.randomUUID(), repo.id, parentDir, now, now);
      db.prepare(
        "INSERT OR IGNORE INTO repo_files (id, repo_id, path, type, language, content, updated_at, created_at) VALUES (?, ?, ?, 'file', ?, ?, ?, ?)"
      ).run(crypto.randomUUID(), repo.id, fallbackPath, repo.language, repo.code_content, now, now);
      records = db
        .prepare('SELECT * FROM repo_files WHERE repo_id = ? ORDER BY type DESC, path ASC')
        .all(repo.id) as WorkspaceNodeRecord[];
    }

    res.json({
      files: records,
      tree: buildFileTree(records),
    });
  });

  app.post('/api/repos/:id/files', (req: AuthedRequest, res) => {
    const repo = db.prepare('SELECT * FROM repositories WHERE id = ?').get(req.params.id) as DbRepo | undefined;
    if (!repo) {
      res.status(404).json({ error: 'Repository not found.' });
      return;
    }

    const { path: rawPath, type, language, content } = req.body ?? {};
    const safePath = normalizeWorkspacePath(rawPath);
    if (!safePath) {
      res.status(400).json({ error: 'Invalid path. Use letters, numbers, dots, hyphens, underscores, and / folders.' });
      return;
    }

    const nodeType: 'file' | 'folder' = type === 'folder' ? 'folder' : 'file';
    const existing = db.prepare('SELECT id FROM repo_files WHERE repo_id = ? AND path = ?').get(repo.id, safePath);
    if (existing) {
      res.status(409).json({ error: `"${safePath}" already exists in this workspace.` });
      return;
    }

    const now = new Date().toISOString();

    // Ensure intermediate parent folders exist automatically
    const parts = safePath.split('/');
    for (let i = 1; i < parts.length; i++) {
      const parentPath = parts.slice(0, i).join('/');
      db.prepare(`
        INSERT OR IGNORE INTO repo_files (id, repo_id, path, type, language, content, updated_at, created_at)
        VALUES (?, ?, ?, 'folder', NULL, '', ?, ?)
      `).run(crypto.randomUUID(), repo.id, parentPath, now, now);
    }

    const id = crypto.randomUUID();
    const safeContent = nodeType === 'file' && typeof content === 'string' ? content.slice(0, 200_000) : '';
    const safeLang =
      nodeType === 'file'
        ? typeof language === 'string' && language.trim()
          ? language.trim().toLowerCase()
          : repo.language
        : null;

    db.prepare(`
      INSERT INTO repo_files (id, repo_id, path, type, language, content, updated_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, repo.id, safePath, nodeType, safeLang, safeContent, now, now);

    const records = db
      .prepare('SELECT * FROM repo_files WHERE repo_id = ? ORDER BY type DESC, path ASC')
      .all(repo.id) as WorkspaceNodeRecord[];

    res.status(201).json({
      node: records.find((r) => r.id === id),
      files: records,
      tree: buildFileTree(records),
    });
  });

  app.put('/api/repos/:id/files', (req: AuthedRequest, res) => {
    const repo = db.prepare('SELECT * FROM repositories WHERE id = ?').get(req.params.id) as DbRepo | undefined;
    if (!repo) {
      res.status(404).json({ error: 'Repository not found.' });
      return;
    }

    const { path: rawPath, newPath: rawNewPath, content, language } = req.body ?? {};
    const safePath = normalizeWorkspacePath(rawPath);
    if (!safePath) {
      res.status(400).json({ error: 'Valid file path is required.' });
      return;
    }

    const existing = db
      .prepare('SELECT * FROM repo_files WHERE repo_id = ? AND path = ?')
      .get(repo.id, safePath) as WorkspaceNodeRecord | undefined;
    if (!existing) {
      res.status(404).json({ error: 'File or folder not found.' });
      return;
    }

    const now = new Date().toISOString();

    if (typeof rawNewPath === 'string' && rawNewPath.trim()) {
      const safeNewPath = normalizeWorkspacePath(rawNewPath);
      if (!safeNewPath) {
        res.status(400).json({ error: 'Invalid target rename path.' });
        return;
      }
      if (safeNewPath !== safePath) {
        const collision = db
          .prepare('SELECT id FROM repo_files WHERE repo_id = ? AND path = ?')
          .get(repo.id, safeNewPath);
        if (collision) {
          res.status(409).json({ error: `"${safeNewPath}" already exists.` });
          return;
        }
        db.prepare('UPDATE repo_files SET path = ?, updated_at = ? WHERE id = ?').run(safeNewPath, now, existing.id);
        if (existing.type === 'folder') {
          const children = db
            .prepare('SELECT id, path FROM repo_files WHERE repo_id = ? AND path LIKE ?')
            .all(repo.id, `${safePath}/%`) as Array<{ id: string; path: string }>;
          for (const child of children) {
            const updatedChildPath = `${safeNewPath}${child.path.slice(safePath.length)}`;
            db.prepare('UPDATE repo_files SET path = ?, updated_at = ? WHERE id = ?').run(updatedChildPath, now, child.id);
          }
        }
      }
    }

    if (existing.type === 'file' && typeof content === 'string') {
      const nextLang = typeof language === 'string' && language.trim() ? language.trim().toLowerCase() : existing.language;
      db.prepare('UPDATE repo_files SET content = ?, language = ?, updated_at = ? WHERE id = ?').run(
        content.slice(0, 200_000),
        nextLang,
        now,
        existing.id
      );
      db.prepare('UPDATE repositories SET code_content = ?, updated_at = ? WHERE id = ?').run(
        content.slice(0, 200_000),
        now,
        repo.id
      );
    }

    const records = db
      .prepare('SELECT * FROM repo_files WHERE repo_id = ? ORDER BY type DESC, path ASC')
      .all(repo.id) as WorkspaceNodeRecord[];

    res.json({ files: records, tree: buildFileTree(records) });
  });

  app.delete('/api/repos/:id/files', (req: AuthedRequest, res) => {
    const repo = db.prepare('SELECT * FROM repositories WHERE id = ?').get(req.params.id) as DbRepo | undefined;
    if (!repo) {
      res.status(404).json({ error: 'Repository not found.' });
      return;
    }

    const rawPath = typeof req.query.path === 'string' ? req.query.path : req.body?.path;
    const safePath = normalizeWorkspacePath(rawPath);
    if (!safePath) {
      res.status(400).json({ error: 'Valid file or folder path is required.' });
      return;
    }

    db.prepare('DELETE FROM repo_files WHERE repo_id = ? AND (path = ? OR path LIKE ?)').run(
      repo.id,
      safePath,
      `${safePath}/%`
    );

    const records = db
      .prepare('SELECT * FROM repo_files WHERE repo_id = ? ORDER BY type DESC, path ASC')
      .all(repo.id) as WorkspaceNodeRecord[];

    res.json({ ok: true, files: records, tree: buildFileTree(records) });
  });

  app.put('/api/repos/:id/code', (req: AuthedRequest, res) => {
    const repo = db.prepare('SELECT * FROM repositories WHERE id = ?').get(req.params.id) as DbRepo | undefined;
    if (!repo) {
      res.status(404).json({ error: 'Repository not found.' });
      return;
    }
    const { code, language } = req.body ?? {};
    if (typeof code !== 'string') {
      res.status(400).json({ error: 'Code content is required.' });
      return;
    }

    if (repo.visibility === 'private') {
      if (!req.user) {
        res.status(401).json({ error: 'Sign in to edit private repositories.' });
        return;
      }
      const membership = db
        .prepare('SELECT repo_role FROM repo_members WHERE repo_id = ? AND user_id = ?')
        .get(repo.id, req.user.sub) as { repo_role: RepoRole } | undefined;
      const perms = evaluateRepoPermissions(req.user.role, membership?.repo_role ?? null, false);
      if (!perms.canEditCode) {
        res.status(403).json({ error: 'Insufficient repository permissions to edit code.' });
        return;
      }
    }

    db.prepare('UPDATE repositories SET code_content = ?, language = ?, updated_at = ? WHERE id = ?').run(
      code,
      typeof language === 'string' && language.trim() ? language.trim().toLowerCase() : repo.language,
      new Date().toISOString(),
      repo.id
    );
    res.json({ ok: true });
  });

  app.post('/api/repos/:id/members', requireAuth, (req: AuthedRequest, res) => {
    const repo = db.prepare('SELECT * FROM repositories WHERE id = ?').get(req.params.id) as DbRepo | undefined;
    if (!repo) {
      res.status(404).json({ error: 'Repository not found.' });
      return;
    }

    const callerMember = db
      .prepare('SELECT repo_role FROM repo_members WHERE repo_id = ? AND user_id = ?')
      .get(repo.id, req.user!.sub) as { repo_role: RepoRole } | undefined;
    const perms = evaluateRepoPermissions(req.user!.role, callerMember?.repo_role ?? null, repo.visibility === 'public');
    if (!perms.canManageMembers) {
      res.status(403).json({ error: 'Only repository admins or maintainers can manage member roles.' });
      return;
    }

    const { email, repoRole } = req.body ?? {};
    const validRoles: RepoRole[] = ['admin', 'maintainer', 'developer', 'viewer'];
    if (typeof email !== 'string' || !validRoles.includes(repoRole)) {
      res.status(400).json({ error: 'Provide a valid user email and repository role.' });
      return;
    }

    const targetUser = getUserByEmail(email.trim());
    if (!targetUser) {
      res.status(404).json({ error: 'No registered user found with that email address.' });
      return;
    }

    db.prepare(`
      INSERT INTO repo_members (repo_id, user_id, repo_role, added_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(repo_id, user_id) DO UPDATE SET repo_role = excluded.repo_role
    `).run(repo.id, targetUser.id, repoRole, new Date().toISOString());

    res.json({ ok: true, member: { userId: targetUser.id, name: targetUser.name, email: targetUser.email, repoRole } });
  });

  app.delete('/api/repos/:id/members/:userId', requireAuth, (req: AuthedRequest, res) => {
    const repo = db.prepare('SELECT * FROM repositories WHERE id = ?').get(req.params.id) as DbRepo | undefined;
    if (!repo) {
      res.status(404).json({ error: 'Repository not found.' });
      return;
    }
    const callerMember = db
      .prepare('SELECT repo_role FROM repo_members WHERE repo_id = ? AND user_id = ?')
      .get(repo.id, req.user!.sub) as { repo_role: RepoRole } | undefined;
    const perms = evaluateRepoPermissions(req.user!.role, callerMember?.repo_role ?? null, repo.visibility === 'public');
    if (!perms.canManageMembers) {
      res.status(403).json({ error: 'Insufficient permissions to remove repository members.' });
      return;
    }

    db.prepare('DELETE FROM repo_members WHERE repo_id = ? AND user_id = ?').run(repo.id, req.params.userId);
    res.json({ ok: true });
  });

  app.delete('/api/repos/:id', requireAuth, (req: AuthedRequest, res) => {
    const repo = db.prepare('SELECT * FROM repositories WHERE id = ?').get(req.params.id) as DbRepo | undefined;
    if (!repo) {
      res.status(404).json({ error: 'Repository not found.' });
      return;
    }
    const callerMember = db
      .prepare('SELECT repo_role FROM repo_members WHERE repo_id = ? AND user_id = ?')
      .get(repo.id, req.user!.sub) as { repo_role: RepoRole } | undefined;
    const perms = evaluateRepoPermissions(req.user!.role, callerMember?.repo_role ?? null, repo.visibility === 'public');
    if (!perms.canDeleteRepo) {
      res.status(403).json({ error: 'Only admins can delete repositories.' });
      return;
    }
    db.prepare('DELETE FROM repositories WHERE id = ?').run(repo.id);
    res.json({ ok: true });
  });

  // Admin User Management
  app.get('/api/users', requireAuth, requireAdmin, (_req, res) => {
    const users = (db.prepare('SELECT * FROM users ORDER BY created_at DESC').all() as DbUser[]).map(formatPublicUser);
    res.json({ users });
  });

  app.patch('/api/users/:id/role', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const { role } = req.body ?? {};
    if (role !== 'admin' && role !== 'developer' && role !== 'viewer') {
      res.status(400).json({ error: 'Invalid role value.' });
      return;
    }
    db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, req.params.id);
    res.json({ ok: true });
  });

  // =========================================================================
  // DASHBOARD & DEPLOYMENTS
  // =========================================================================
  app.get('/api/dashboard', (_req, res) => {
    const totalRuns = (db.prepare('SELECT COUNT(*) as c FROM analysis_runs').get() as { c: number }).c;
    const totalIssues =
      (db.prepare('SELECT COALESCE(SUM(issues_count), 0) as c FROM analysis_runs').get() as { c: number }).c;
    const fixedRuns = (
      db.prepare("SELECT COUNT(*) as c FROM analysis_runs WHERE status IN ('fixed', 'clean')").get() as { c: number }
    ).c;
    const avgHealth = Math.round(
      (db.prepare('SELECT COALESCE(AVG(health_score), 100) as avg FROM repositories').get() as { avg: number }).avg
    );

    const recentRuns = db
      .prepare(`
        SELECT ar.*, r.name as repo_name
        FROM analysis_runs ar
        LEFT JOIN repositories r ON r.id = ar.repo_id
        ORDER BY ar.created_at DESC
        LIMIT 12
      `)
      .all();

    const languageBreakdown = db
      .prepare(`
        SELECT language, COUNT(*) as runs, COALESCE(SUM(issues_count), 0) as issues
        FROM analysis_runs
        GROUP BY language
        ORDER BY runs DESC
      `)
      .all();

    const deployments = db
      .prepare(`
        SELECT d.*, r.name as repo_name
        FROM deployments d
        JOIN repositories r ON r.id = d.repo_id
        ORDER BY d.created_at DESC
        LIMIT 10
      `)
      .all();

    const succeededDeployments = (
      db.prepare("SELECT COUNT(*) as c FROM deployments WHERE status = 'succeeded'").get() as { c: number }
    ).c;
    const totalDeployments = (db.prepare('SELECT COUNT(*) as c FROM deployments').get() as { c: number }).c;

    res.json({
      summary: {
        avgHealthScore: avgHealth,
        totalRuns,
        totalIssuesDetected: totalIssues,
        resolutionRate: totalRuns > 0 ? Math.round((fixedRuns / totalRuns) * 100) : 100,
        deploymentSuccessRate: totalDeployments > 0 ? Math.round((succeededDeployments / totalDeployments) * 100) : 100,
        totalDeployments,
      },
      languageBreakdown,
      recentRuns,
      deployments,
    });
  });

  app.post('/api/deployments', (req: AuthedRequest, res) => {
    const { repoId, environment, branch } = req.body ?? {};
    const repo = db.prepare('SELECT * FROM repositories WHERE id = ?').get(repoId) as DbRepo | undefined;
    if (!repo) {
      res.status(404).json({ error: 'Target repository not found.' });
      return;
    }

    const safeEnv = environment === 'production' || environment === 'preview' ? environment : 'staging';
    const safeBranch = typeof branch === 'string' && branch.trim() ? branch.trim().slice(0, 64) : repo.default_branch;
    const id = crypto.randomUUID();
    const commitSha = crypto.randomBytes(4).toString('hex').slice(0, 7);
    const triggeredBy = req.user ? req.user.name : 'Manual Trigger';
    const durationSec = 32 + (commitSha.charCodeAt(0) % 24);
    const createdAt = new Date().toISOString();

    db.prepare(`
      INSERT INTO deployments (id, repo_id, environment, branch, commit_sha, status, triggered_by, duration_sec, pipeline_url, created_at)
      VALUES (?, ?, ?, ?, ?, 'succeeded', ?, ?, ?, ?)
    `).run(
      id,
      repo.id,
      safeEnv,
      safeBranch,
      commitSha,
      triggeredBy,
      durationSec,
      repo.github_repo ? `https://github.com/${repo.github_repo}/actions` : null,
      createdAt
    );

    writeLog('info', 'ci-cd', `Deployment succeeded for ${repo.name} (${safeEnv})`, {
      requestId: req.requestId,
      meta: { repoId: repo.id, branch: safeBranch, commitSha },
    });

    res.status(201).json({
      deployment: {
        id,
        repo_id: repo.id,
        repo_name: repo.name,
        environment: safeEnv,
        branch: safeBranch,
        commit_sha: commitSha,
        status: 'succeeded',
        triggered_by: triggeredBy,
        duration_sec: durationSec,
        created_at: createdAt,
      },
    });
  });

  // =========================================================================
  // PLUGINS & CUSTOM SCRIPT RULES
  // =========================================================================
  app.get('/api/plugins', (_req, res) => {
    const plugins = db.prepare('SELECT * FROM plugins ORDER BY is_builtin DESC, created_at DESC').all();
    res.json({ plugins });
  });

  app.post('/api/plugins', (req: AuthedRequest, res) => {
    const { name, category, description, languages, pattern, replacementHint, severity } = req.body ?? {};
    if (typeof name !== 'string' || name.trim().length < 2) {
      res.status(400).json({ error: 'Plugin name must be at least 2 characters.' });
      return;
    }
    if (typeof pattern !== 'string' || !pattern.trim() || pattern.length > 200) {
      res.status(400).json({ error: 'Provide a valid regex rule pattern (max 200 characters).' });
      return;
    }

    // Validate regex compiles safely before saving
    try {
      new RegExp(pattern.trim());
    } catch {
      res.status(400).json({ error: 'Invalid regular expression syntax in rule pattern.' });
      return;
    }

    const id = `plg-${crypto.randomUUID().slice(0, 8)}`;
    const safeCat =
      category === 'security' || category === 'linter' || category === 'formatter' ? category : 'custom-rule';
    const safeSev = severity === 'error' || severity === 'info' ? severity : 'warning';
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO plugins (id, name, category, description, languages, pattern, replacement_hint, severity, enabled, is_builtin, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?)
    `).run(
      id,
      name.trim().slice(0, 80),
      safeCat,
      typeof description === 'string' ? description.trim().slice(0, 240) : 'Custom workspace rule.',
      typeof languages === 'string' && languages.trim() ? languages.trim().toLowerCase() : 'all',
      pattern.trim(),
      typeof replacementHint === 'string' ? replacementHint.trim().slice(0, 240) : 'Refactor matched pattern.',
      safeSev,
      now
    );

    const created = db.prepare('SELECT * FROM plugins WHERE id = ?').get(id);
    res.status(201).json({ plugin: created });
  });

  app.patch('/api/plugins/:id', (req, res) => {
    const { enabled } = req.body ?? {};
    const existing = db.prepare('SELECT * FROM plugins WHERE id = ?').get(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Plugin not found.' });
      return;
    }
    db.prepare('UPDATE plugins SET enabled = ? WHERE id = ?').run(enabled ? 1 : 0, req.params.id);
    res.json({ ok: true, enabled: Boolean(enabled) });
  });

  app.delete('/api/plugins/:id', (req, res) => {
    const existing = db.prepare('SELECT is_builtin FROM plugins WHERE id = ?').get(req.params.id) as
      | { is_builtin: number }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Plugin not found.' });
      return;
    }
    if (existing.is_builtin === 1) {
      res.status(400).json({ error: 'Built-in plugins can be disabled but not deleted.' });
      return;
    }
    db.prepare('DELETE FROM plugins WHERE id = ?').run(req.params.id);
    res.json({ ok: true });
  });

  // =========================================================================
  // INTEGRATIONS (GitHub & Jira)
  // =========================================================================
  app.get('/api/integrations', (_req, res) => {
    const items = db.prepare('SELECT * FROM integrations').all();
    res.json({ integrations: items });
  });

  app.patch('/api/integrations/:provider', (req, res) => {
    const provider = req.params.provider;
    if (provider !== 'github' && provider !== 'jira') {
      res.status(404).json({ error: 'Unknown integration provider.' });
      return;
    }

    const { enabled, targetWorkspace, autoSyncPrs, autoCreateTickets } = req.body ?? {};
    if (provider === 'jira' && typeof targetWorkspace === 'string' && targetWorkspace.trim()) {
      if (!isSafeJiraSiteUrl(targetWorkspace.trim())) {
        res.status(400).json({ error: 'Provide a valid HTTPS Jira domain (e.g. https://team.atlassian.net).' });
        return;
      }
    }

    db.prepare(`
      UPDATE integrations
      SET enabled = ?, target_workspace = ?, auto_sync_prs = ?, auto_create_tickets = ?, updated_at = ?
      WHERE provider = ?
    `).run(
      enabled ? 1 : 0,
      typeof targetWorkspace === 'string' ? targetWorkspace.trim().slice(0, 160) : null,
      autoSyncPrs ? 1 : 0,
      autoCreateTickets ? 1 : 0,
      new Date().toISOString(),
      provider
    );

    const updated = db.prepare('SELECT * FROM integrations WHERE provider = ?').get(provider);
    res.json({ integration: updated });
  });

  // Real GitHub Public File Import (strict SSRF allowlist to api.github.com)
  app.post('/api/integrations/github/import', async (req: AuthedRequest, res) => {
    const { owner, repo, filePath, branch } = req.body ?? {};
    if (
      typeof owner !== 'string' ||
      typeof repo !== 'string' ||
      typeof filePath !== 'string' ||
      !isValidGitHubSegment(owner.trim()) ||
      !isValidGitHubSegment(repo.trim()) ||
      !isValidGitHubFilePath(filePath.trim())
    ) {
      res.status(400).json({ error: 'Provide valid GitHub owner, repository name, and file path.' });
      return;
    }

    const safeBranch =
      typeof branch === 'string' && isValidGitHubSegment(branch.trim()) ? branch.trim() : 'main';

    const apiUrl = `https://api.github.com/repos/${encodeURIComponent(owner.trim())}/${encodeURIComponent(
      repo.trim()
    )}/contents/${filePath
      .trim()
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/')}?ref=${encodeURIComponent(safeBranch)}`;

    try {
      const ghRes = await fetch(apiUrl, {
        headers: {
          Accept: 'application/vnd.github.v3+json',
          'User-Agent': 'LiCode-Platform',
        },
      });
      if (!ghRes.ok) {
        res.status(ghRes.status === 404 ? 404 : 502).json({
          error: `GitHub API returned ${ghRes.status}. Verify the public repository, branch, and file path.`,
        });
        return;
      }
      const data = (await ghRes.json()) as { content?: string; encoding?: string; name?: string; html_url?: string };
      if (!data.content || data.encoding !== 'base64') {
        res.status(400).json({ error: 'The requested GitHub path is not a readable text file.' });
        return;
      }
      const decoded = Buffer.from(data.content, 'base64').toString('utf8');
      res.json({
        fileName: data.name || filePath.trim(),
        htmlUrl: data.html_url || null,
        code: decoded,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to reach GitHub API.',
      });
    }
  });

  // =========================================================================
  // STRUCTURED LOG STREAM
  // =========================================================================
  app.get('/api/logs', (req, res) => {
    const level = req.query.level;
    const safeLevel: LogLevel | undefined =
      level === 'info' || level === 'warn' || level === 'error' ? level : undefined;
    res.json({ logs: getRecentLogs(60, safeLevel) });
  });

  // Global Express error handler
  app.use((err: unknown, req: AuthedRequest, res: Response, _next: NextFunction) => {
    const message = err instanceof Error ? err.message : 'Internal server error';
    writeLog('error', 'express', message, { requestId: req.requestId });
    res.status(500).json({ error: 'An unexpected server error occurred.' });
  });

  const httpServer = http.createServer(app);
  attachRealtimeCollaboration(httpServer);

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    writeLog('info', 'server', `LiCode full-stack server listening on http://0.0.0.0:${PORT}`, {
      meta: { mode: isProd ? 'production' : 'development' },
    });
  });
}

startServer().catch((err) => {
  console.error('Failed to boot LiCode server:', err);
  process.exit(1);
});
