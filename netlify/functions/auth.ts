import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  constantTimeStringEqual,
  hashPassword,
  signSessionToken,
  validateRegistrationInput,
  verifyPassword,
  verifySessionToken,
  type GlobalRole,
} from '../../server/authUtils.ts';

export interface NetlifyEvent {
  httpMethod: string;
  path: string;
  headers?: Record<string, string | undefined>;
  body?: string | null;
  isBase64Encoded?: boolean;
}

export interface NetlifyResponse {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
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

const DEFAULT_STORE_PATH = process.env.LICODE_AUTH_STORE_PATH || '/tmp/licode-netlify-auth.json';

function jsonResponse(statusCode: number, payload: Record<string, unknown>): NetlifyResponse {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
    body: JSON.stringify(payload),
  };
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

function extractSubpath(rawPath: string): string {
  const clean = (rawPath || '').split('?')[0];
  return clean
    .replace(/^\/\.netlify\/functions\/auth\/?/, '')
    .replace(/^\/api\/auth\/?/, '')
    .replace(/^\/+|\/+$/g, '');
}

function getHeader(headers: Record<string, string | undefined> | undefined, name: string): string | undefined {
  if (!headers) return undefined;
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target) {
      return value;
    }
  }
  return undefined;
}

function parseJsonBody(event: NetlifyEvent): { ok: true; data: Record<string, unknown> } | { ok: false; error: string } {
  if (!event.body) {
    return { ok: true, data: {} };
  }
  try {
    const raw = event.isBase64Encoded
      ? Buffer.from(event.body, 'base64').toString('utf8')
      : event.body;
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

export function createAuthHandler(options?: { storePath?: string; adminPasscode?: string }) {
  const storePath = options?.storePath || DEFAULT_STORE_PATH;

  return async function authHandler(event: NetlifyEvent): Promise<NetlifyResponse> {
    try {
      const method = (event.httpMethod || 'GET').toUpperCase();
      if (method === 'OPTIONS') {
        return {
          statusCode: 204,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type, Authorization',
          },
          body: '',
        };
      }

      const subpath = extractSubpath(event.path);
      const envPasscode = (
        options?.adminPasscode !== undefined ? options.adminPasscode : process.env.LICODE_ADMIN_PASSCODE ?? ''
      ).trim();

      const authHeader = getHeader(event.headers, 'authorization');
      const tokenUser =
        authHeader && authHeader.startsWith('Bearer ')
          ? verifySessionToken(authHeader.slice(7).trim())
          : null;

      // GET /api/auth/status
      if (subpath === 'status') {
        if (method !== 'GET') {
          return jsonResponse(405, { error: 'Method not allowed. Use GET.' });
        }
        const store = readStore(storePath);
        const adminClaimed = store.users.some((u) => u.role === 'admin');
        const host = getHeader(event.headers, 'host');
        const proto = getHeader(event.headers, 'x-forwarded-proto') || 'https';
        const baseUrl = (process.env.APP_URL || (host ? `${proto}://${host}` : 'https://localhost')).replace(/\/$/, '');

        return jsonResponse(200, {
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
      }

      // POST /api/auth/claim-admin
      if (subpath === 'claim-admin') {
        if (method !== 'POST') {
          return jsonResponse(405, { error: 'Method not allowed. Use POST.' });
        }
        const bodyRes = parseJsonBody(event);
        if (!bodyRes.ok) {
          return jsonResponse(400, { error: bodyRes.error });
        }

        const { name, email, password, passcode } = bodyRes.data;
        const validation = validateRegistrationInput({ name, email, password });
        if (!validation.ok) {
          return jsonResponse(400, { error: validation.error });
        }

        if (envPasscode) {
          if (typeof passcode !== 'string' || !passcode.trim()) {
            return jsonResponse(400, { error: 'Admin setup passcode is required.' });
          }
          if (!constantTimeStringEqual(passcode.trim(), envPasscode)) {
            return jsonResponse(403, { error: 'Invalid workspace admin passcode.' });
          }
        }

        const store = readStore(storePath);
        if (store.users.some((u) => u.role === 'admin')) {
          return jsonResponse(403, {
            error: 'Workspace admin has already been claimed. Only initial setup can claim admin privileges.',
          });
        }

        if (store.users.some((u) => u.email.toLowerCase() === validation.email)) {
          return jsonResponse(409, { error: 'An account with this email already exists.' });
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

        return jsonResponse(201, {
          token,
          user: publicUser,
          redirectTo: 'dashboard',
        });
      }

      // POST /api/auth/register
      if (subpath === 'register') {
        if (method !== 'POST') {
          return jsonResponse(405, { error: 'Method not allowed. Use POST.' });
        }
        const bodyRes = parseJsonBody(event);
        if (!bodyRes.ok) {
          return jsonResponse(400, { error: bodyRes.error });
        }

        const validation = validateRegistrationInput({
          name: bodyRes.data.name,
          email: bodyRes.data.email,
          password: bodyRes.data.password,
        });
        if (!validation.ok) {
          return jsonResponse(400, { error: validation.error });
        }

        const store = readStore(storePath);
        if (store.users.some((u) => u.email.toLowerCase() === validation.email)) {
          return jsonResponse(409, { error: 'An account with that email already exists.' });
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

        return jsonResponse(201, {
          token,
          user: publicUser,
        });
      }

      // POST /api/auth/login
      if (subpath === 'login') {
        if (method !== 'POST') {
          return jsonResponse(405, { error: 'Method not allowed. Use POST.' });
        }
        const bodyRes = parseJsonBody(event);
        if (!bodyRes.ok) {
          return jsonResponse(400, { error: bodyRes.error });
        }

        const { email, password } = bodyRes.data;
        if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
          return jsonResponse(400, { error: 'Email and password are required.' });
        }

        const store = readStore(storePath);
        const user = store.users.find((u) => u.email.toLowerCase() === email.trim().toLowerCase());
        if (!user || !verifyPassword(password, user.password_hash)) {
          return jsonResponse(401, { error: 'Invalid email or password.' });
        }

        const publicUser = formatPublicUser(user);
        const token = signSessionToken(publicUser);

        return jsonResponse(200, {
          token,
          user: publicUser,
        });
      }

      // GET /api/auth/me
      if (subpath === 'me') {
        if (method !== 'GET') {
          return jsonResponse(405, { error: 'Method not allowed. Use GET.' });
        }
        if (!tokenUser) {
          return jsonResponse(401, { error: 'Authentication required. Sign in to continue.' });
        }
        const store = readStore(storePath);
        const user = store.users.find((u) => u.id === tokenUser.sub);
        if (!user) {
          return jsonResponse(404, { error: 'User account not found.' });
        }
        return jsonResponse(200, { user: formatPublicUser(user) });
      }

      // GET /api/auth/oauth/:provider/url
      if (subpath.startsWith('oauth/') && subpath.endsWith('/url')) {
        const provider = subpath.split('/')[1] || 'oauth';
        return jsonResponse(400, {
          error: `${provider} OAuth requires connecting the full Express backend and configuring OAuth credentials.`,
        });
      }

      return jsonResponse(404, { error: `Unknown auth endpoint: /api/auth/${subpath}` });
    } catch {
      return jsonResponse(500, { error: 'An unexpected authentication server error occurred.' });
    }
  };
}

export const handler = createAuthHandler();
