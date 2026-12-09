import crypto from 'node:crypto';
import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import {
  constantTimeStringEqual,
  hashPassword,
  signSessionToken,
  validateRegistrationInput,
  verifyPassword,
  verifySessionToken,
  type GlobalRole,
} from '../server/authUtils.ts';

export interface VercelRequest extends IncomingMessage {
  query?: Record<string, string | string[] | undefined>;
  body?: unknown;
}

export interface VercelResponse extends ServerResponse {
  status?: (code: number) => VercelResponse;
  json?: (body: unknown) => void;
}

interface StoredUser {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  role: GlobalRole;
  provider: 'local' | 'github' | 'jira';
  created_at: string;
}

interface AuthStoreData {
  users: StoredUser[];
}

const DEFAULT_STORE_PATH = process.env.LICODE_AUTH_STORE_PATH || '/tmp/licode-vercel-auth.json';
const MAX_BODY_BYTES = 1024 * 1024;

function sendJson(res: VercelResponse, statusCode: number, payload: Record<string, unknown>): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(JSON.stringify(payload));
}

function readStore(storePath: string): AuthStoreData {
  try {
    if (!fs.existsSync(storePath)) {
      return { users: [] };
    }
    const raw = fs.readFileSync(storePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<AuthStoreData>;
    return { users: Array.isArray(parsed.users) ? parsed.users : [] };
  } catch {
    return { users: [] };
  }
}

function writeStore(storePath: string, data: AuthStoreData): void {
  const dir = path.dirname(storePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${storePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), { mode: 0o600 });
  fs.renameSync(tmpPath, storePath);
}

function extractSubpath(req: VercelRequest): string {
  const queryRoute = req.query?.route;
  if (typeof queryRoute === 'string' && queryRoute.trim()) {
    return queryRoute.trim().replace(/^\/+|\/+$/g, '');
  }
  if (Array.isArray(queryRoute) && queryRoute.length > 0) {
    return queryRoute.join('/').replace(/^\/+|\/+$/g, '');
  }

  const rawUrl = req.url || '';
  try {
    const parsed = new URL(rawUrl, 'http://localhost');
    const routeParam = parsed.searchParams.get('route');
    if (routeParam) {
      return routeParam.replace(/^\/+|\/+$/g, '');
    }
    return parsed.pathname
      .replace(/^\/api\/auth\/?/, '')
      .replace(/^\/+|\/+$/g, '');
  } catch {
    return '';
  }
}

function getHeader(req: VercelRequest, name: string): string | undefined {
  const value = req.headers?.[name.toLowerCase()];
  if (Array.isArray(value)) return value[0];
  return value;
}

async function readJsonBody(
  req: VercelRequest
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; error: string }> {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'string') {
      if (!req.body.trim()) return { ok: true, data: {} };
      try {
        const parsed = JSON.parse(req.body);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return { ok: false, error: 'Request body must be a JSON object.' };
        }
        return { ok: true, data: parsed as Record<string, unknown> };
      } catch {
        return { ok: false, error: 'Invalid JSON request payload.' };
      }
    }
    if (typeof req.body === 'object' && !Array.isArray(req.body)) {
      return { ok: true, data: req.body as Record<string, unknown> };
    }
    return { ok: false, error: 'Request body must be a JSON object.' };
  }

  const chunks: Buffer[] = [];
  let totalBytes = 0;
  try {
    for await (const chunk of req) {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk) : Buffer.from(chunk);
      totalBytes += buf.length;
      if (totalBytes > MAX_BODY_BYTES) {
        return { ok: false, error: 'Request payload too large.' };
      }
      chunks.push(buf);
    }
  } catch {
    return { ok: false, error: 'Unable to read request body.' };
  }

  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) {
    return { ok: true, data: {} };
  }
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, error: 'Request body must be a JSON object.' };
    }
    return { ok: true, data: parsed as Record<string, unknown> };
  } catch {
    return { ok: false, error: 'Invalid JSON request payload.' };
  }
}

function formatPublicUser(user: StoredUser) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    provider: user.provider,
  };
}

export function createVercelAuthHandler(options?: { storePath?: string; adminPasscode?: string }) {
  const storePath = options?.storePath || DEFAULT_STORE_PATH;

  return async function vercelAuthHandler(req: VercelRequest, res: VercelResponse): Promise<void> {
    try {
      const method = (req.method || 'GET').toUpperCase();
      if (method === 'OPTIONS') {
        res.statusCode = 204;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
        res.end();
        return;
      }

      const subpath = extractSubpath(req);
      const envPasscode = (
        options?.adminPasscode !== undefined ? options.adminPasscode : process.env.LICODE_ADMIN_PASSCODE ?? ''
      ).trim();

      const authHeader = getHeader(req, 'authorization');
      const tokenUser =
        authHeader && authHeader.startsWith('Bearer ')
          ? verifySessionToken(authHeader.slice(7).trim())
          : null;

      // GET /api/auth/status
      if (subpath === 'status') {
        if (method !== 'GET') {
          sendJson(res, 405, { error: 'Method not allowed. Use GET.' });
          return;
        }
        const store = readStore(storePath);
        const adminClaimed = store.users.some((u) => u.role === 'admin');
        const host = getHeader(req, 'x-forwarded-host') || getHeader(req, 'host');
        const proto = getHeader(req, 'x-forwarded-proto') || 'https';
        const baseUrl = (process.env.APP_URL || (host ? `${proto}://${host}` : 'https://localhost')).replace(/\/$/, '');

        sendJson(res, 200, {
          adminClaimed,
          adminPasscodeConfigured: Boolean(envPasscode),
          oauth: {
            github: {
              configured: Boolean(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET),
              callbackUrl: `${baseUrl}/auth/github/callback`,
            },
            jira: {
              configured: Boolean(process.env.JIRA_CLIENT_ID && process.env.JIRA_CLIENT_SECRET),
              callbackUrl: `${baseUrl}/auth/jira/callback`,
            },
          },
          user: tokenUser
            ? {
                id: tokenUser.sub,
                email: tokenUser.email,
                name: tokenUser.name,
                role: tokenUser.role,
                provider: tokenUser.provider,
              }
            : null,
        });
        return;
      }

      // POST /api/auth/claim-admin
      if (subpath === 'claim-admin') {
        if (method !== 'POST') {
          sendJson(res, 405, { error: 'Method not allowed. Use POST.' });
          return;
        }
        const bodyRes = await readJsonBody(req);
        if (!bodyRes.ok) {
          sendJson(res, 400, { error: bodyRes.error });
          return;
        }

        const { name, email, password, passcode } = bodyRes.data;
        const validation = validateRegistrationInput({ name, email, password });
        if (!validation.ok) {
          sendJson(res, 400, { error: validation.error });
          return;
        }

        if (envPasscode) {
          if (typeof passcode !== 'string' || !passcode.trim()) {
            sendJson(res, 400, { error: 'Admin setup passcode is required.' });
            return;
          }
          if (!constantTimeStringEqual(passcode.trim(), envPasscode)) {
            sendJson(res, 403, { error: 'Invalid workspace admin passcode.' });
            return;
          }
        }

        const store = readStore(storePath);
        if (store.users.some((u) => u.role === 'admin')) {
          sendJson(res, 403, {
            error: 'Workspace admin has already been claimed. Only initial setup can claim admin privileges.',
          });
          return;
        }

        if (store.users.some((u) => u.email.toLowerCase() === validation.email)) {
          sendJson(res, 409, { error: 'An account with this email already exists.' });
          return;
        }

        const newUser: StoredUser = {
          id: crypto.randomUUID(),
          email: validation.email,
          name: validation.name,
          password_hash: hashPassword(validation.password),
          role: 'admin',
          provider: 'local',
          created_at: new Date().toISOString(),
        };

        store.users.push(newUser);
        writeStore(storePath, store);

        const publicUser = formatPublicUser(newUser);
        const token = signSessionToken(publicUser);

        sendJson(res, 201, {
          token,
          user: publicUser,
          redirectTo: 'dashboard',
        });
        return;
      }

      // POST /api/auth/register
      if (subpath === 'register') {
        if (method !== 'POST') {
          sendJson(res, 405, { error: 'Method not allowed. Use POST.' });
          return;
        }
        const bodyRes = await readJsonBody(req);
        if (!bodyRes.ok) {
          sendJson(res, 400, { error: bodyRes.error });
          return;
        }

        const validation = validateRegistrationInput({
          name: bodyRes.data.name,
          email: bodyRes.data.email,
          password: bodyRes.data.password,
        });
        if (!validation.ok) {
          sendJson(res, 400, { error: validation.error });
          return;
        }

        const store = readStore(storePath);
        if (store.users.some((u) => u.email.toLowerCase() === validation.email)) {
          sendJson(res, 409, { error: 'An account with that email already exists.' });
          return;
        }

        const newUser: StoredUser = {
          id: crypto.randomUUID(),
          email: validation.email,
          name: validation.name,
          password_hash: hashPassword(validation.password),
          role: 'developer',
          provider: 'local',
          created_at: new Date().toISOString(),
        };

        store.users.push(newUser);
        writeStore(storePath, store);

        const publicUser = formatPublicUser(newUser);
        const token = signSessionToken(publicUser);

        sendJson(res, 201, {
          token,
          user: publicUser,
        });
        return;
      }

      // POST /api/auth/login
      if (subpath === 'login') {
        if (method !== 'POST') {
          sendJson(res, 405, { error: 'Method not allowed. Use POST.' });
          return;
        }
        const bodyRes = await readJsonBody(req);
        if (!bodyRes.ok) {
          sendJson(res, 400, { error: bodyRes.error });
          return;
        }

        const { email, password } = bodyRes.data;
        if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
          sendJson(res, 400, { error: 'Email and password are required.' });
          return;
        }

        const store = readStore(storePath);
        const user = store.users.find((u) => u.email.toLowerCase() === email.trim().toLowerCase());
        if (!user || !verifyPassword(password, user.password_hash)) {
          sendJson(res, 401, { error: 'Invalid email or password.' });
          return;
        }

        const publicUser = formatPublicUser(user);
        const token = signSessionToken(publicUser);

        sendJson(res, 200, {
          token,
          user: publicUser,
        });
        return;
      }

      // GET /api/auth/me
      if (subpath === 'me') {
        if (method !== 'GET') {
          sendJson(res, 405, { error: 'Method not allowed. Use GET.' });
          return;
        }
        if (!tokenUser) {
          sendJson(res, 401, { error: 'Authentication required. Sign in to continue.' });
          return;
        }
        const store = readStore(storePath);
        const user = store.users.find((u) => u.id === tokenUser.sub);
        if (!user) {
          sendJson(res, 404, { error: 'User account not found.' });
          return;
        }
        sendJson(res, 200, { user: formatPublicUser(user) });
        return;
      }

      // GET /api/auth/oauth/:provider/url
      if (subpath.startsWith('oauth/') && subpath.endsWith('/url')) {
        const provider = subpath.split('/')[1] || 'oauth';
        sendJson(res, 400, {
          error: `${provider} OAuth requires connecting the full Express backend and configuring OAuth credentials.`,
        });
        return;
      }

      sendJson(res, 404, { error: `Unknown auth endpoint: /api/auth/${subpath}` });
    } catch {
      sendJson(res, 500, { error: 'An unexpected authentication server error occurred.' });
    }
  };
}

export default createVercelAuthHandler();
