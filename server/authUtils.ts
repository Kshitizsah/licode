import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';

export type GlobalRole = 'admin' | 'developer' | 'viewer';
export type RepoRole = 'admin' | 'maintainer' | 'developer' | 'viewer';

export interface SessionPayload {
  sub: string;
  email: string;
  name: string;
  role: GlobalRole;
  provider: 'local' | 'github' | 'jira';
  iat: number;
  exp: number;
}

export interface RegistrationValidationSuccess {
  ok: true;
  name: string;
  email: string;
  password: string;
}

export interface RegistrationValidationFailure {
  ok: false;
  error: string;
}

export type RegistrationValidationResult =
  | RegistrationValidationSuccess
  | RegistrationValidationFailure;

const BCRYPT_SALT_ROUNDS = 12;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

export function hashPassword(password: string): string {
  return bcrypt.hashSync(password, BCRYPT_SALT_ROUNDS);
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!password || !storedHash || typeof storedHash !== 'string') {
    return false;
  }

  // Standard bcrypt hashes ($2a$, $2b$, $2y$)
  if (/^\$2[aby]\$\d{2}\$/.test(storedHash)) {
    try {
      return bcrypt.compareSync(password, storedHash);
    } catch {
      return false;
    }
  }

  // Backward-compatible verification for legacy scrypt hashes (salt:hex)
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const keyBuf = Buffer.from(keyHex, 'hex');
    if (derived.length !== keyBuf.length) return false;
    return crypto.timingSafeEqual(derived, keyBuf);
  } catch {
    return false;
  }
}

export function constantTimeStringEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function validateRegistrationInput(input: {
  name: unknown;
  email: unknown;
  password: unknown;
}): RegistrationValidationResult {
  if (typeof input.name !== 'string' || input.name.trim().length < 2) {
    return { ok: false, error: 'Full name must be at least 2 characters.' };
  }
  const normalizedName = input.name.trim();
  if (normalizedName.length > 80) {
    return { ok: false, error: 'Full name must be 80 characters or fewer.' };
  }

  if (typeof input.email !== 'string') {
    return { ok: false, error: 'Please provide a valid work email address.' };
  }
  const normalizedEmail = input.email.trim().toLowerCase();
  if (normalizedEmail.length > 254 || !EMAIL_PATTERN.test(normalizedEmail)) {
    return { ok: false, error: 'Please provide a valid work email address.' };
  }

  if (typeof input.password !== 'string' || input.password.length < 8) {
    return { ok: false, error: 'Password must be at least 8 characters.' };
  }
  if (input.password.length > 128) {
    return { ok: false, error: 'Password must be 128 characters or fewer.' };
  }

  return {
    ok: true,
    name: normalizedName,
    email: normalizedEmail,
    password: input.password,
  };
}

export function signSessionToken(
  user: { id: string; email: string; name: string; role: GlobalRole; provider: 'local' | 'github' | 'jira' },
  ttlSeconds = 60 * 60 * 24
): string {
  const now = Math.floor(Date.now() / 1000);
  const payload: SessionPayload = {
    sub: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    provider: user.provider,
    iat: now,
    exp: now + ttlSeconds,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${signature}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, providedSig] = parts;
  if (!encodedPayload || !providedSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encodedPayload)
    .digest('base64url');

  const sigA = Buffer.from(providedSig);
  const sigB = Buffer.from(expectedSig);
  if (sigA.length !== sigB.length || !crypto.timingSafeEqual(sigA, sigB)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as SessionPayload;
    const now = Math.floor(Date.now() / 1000);
    if (!parsed.sub || !parsed.exp || parsed.exp < now) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export interface RepoPermissionResult {
  canView: boolean;
  canEditCode: boolean;
  canDeploy: boolean;
  canManageMembers: boolean;
  canDeleteRepo: boolean;
}

export function evaluateRepoPermissions(
  globalRole: GlobalRole | null,
  repoRole: RepoRole | null,
  isPublicRepo: boolean
): RepoPermissionResult {
  if (globalRole === 'admin') {
    return {
      canView: true,
      canEditCode: true,
      canDeploy: true,
      canManageMembers: true,
      canDeleteRepo: true,
    };
  }

  if (repoRole === 'admin') {
    return {
      canView: true,
      canEditCode: true,
      canDeploy: true,
      canManageMembers: true,
      canDeleteRepo: true,
    };
  }

  if (repoRole === 'maintainer') {
    return {
      canView: true,
      canEditCode: true,
      canDeploy: true,
      canManageMembers: true,
      canDeleteRepo: false,
    };
  }

  if (repoRole === 'developer' || (globalRole === 'developer' && isPublicRepo)) {
    return {
      canView: true,
      canEditCode: true,
      canDeploy: true,
      canManageMembers: false,
      canDeleteRepo: false,
    };
  }

  return {
    canView: isPublicRepo || repoRole === 'viewer',
    canEditCode: false,
    canDeploy: false,
    canManageMembers: false,
    canDeleteRepo: false,
  };
}

export function isValidGitHubSegment(value: string): boolean {
  return /^[a-zA-Z0-9_.-]{1,100}$/.test(value) && value !== '.' && value !== '..';
}

export function isValidGitHubFilePath(value: string): boolean {
  if (!value || value.length > 260) return false;
  if (value.includes('..') || value.startsWith('/')) return false;
  return /^[a-zA-Z0-9_./-]+$/.test(value);
}

export function isSafeJiraSiteUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return host.endsWith('.atlassian.net') || /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host);
  } catch {
    return false;
  }
}
