import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import {
  constantTimeStringEqual,
  hashPassword,
  signSessionToken,
  validateRegistrationInput,
} from './authUtils.ts';

export interface ClaimAdminInput {
  name: unknown;
  email: unknown;
  password: unknown;
  passcode: unknown;
}

export interface ClaimAdminSuccess {
  ok: true;
  status: 201;
  token: string;
  user: {
    id: string;
    email: string;
    name: string;
    role: 'admin';
    provider: 'local';
  };
  redirectTo: 'dashboard';
}

export interface ClaimAdminFailure {
  ok: false;
  status: number;
  error: string;
}

export type ClaimAdminResult = ClaimAdminSuccess | ClaimAdminFailure;

/**
 * Atomically claims the initial Workspace Admin account inside a SQLite
 * transaction. Enforces:
 * - Validation of all fields (name, email, password, and setup passcode when configured)
 * - Constant-time server-side verification of LICODE_ADMIN_PASSCODE
 * - Bcrypt password hashing (never stores plaintext)
 * - Strictly one-time initial admin claim (blocks all subsequent claims with HTTP 403)
 */
export function executeClaimAdmin(
  database: Database.Database,
  input: ClaimAdminInput,
  expectedPasscode?: string | null
): ClaimAdminResult {
  const configuredPasscode = (expectedPasscode ?? '').trim();

  const validation = validateRegistrationInput({
    name: input.name,
    email: input.email,
    password: input.password,
  });
  if (!validation.ok) {
    return { ok: false, status: 400, error: validation.error };
  }

  if (configuredPasscode) {
    if (typeof input.passcode !== 'string' || !input.passcode.trim()) {
      return { ok: false, status: 400, error: 'Admin setup passcode is required.' };
    }
    if (!constantTimeStringEqual(input.passcode.trim(), configuredPasscode)) {
      return { ok: false, status: 403, error: 'Invalid workspace admin passcode.' };
    }
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const passwordHash = hashPassword(validation.password);

  const txResult = database.transaction((): { ok: true } | ClaimAdminFailure => {
    const existingAdmin = database
      .prepare("SELECT 1 FROM users WHERE role = 'admin' LIMIT 1")
      .get();
    if (existingAdmin) {
      return {
        ok: false,
        status: 403,
        error: 'Workspace admin has already been claimed. Only initial setup can claim admin privileges.',
      };
    }

    const existingEmail = database
      .prepare('SELECT 1 FROM users WHERE lower(email) = lower(?) LIMIT 1')
      .get(validation.email);
    if (existingEmail) {
      return {
        ok: false,
        status: 409,
        error: 'An account with this email already exists.',
      };
    }

    database
      .prepare(`
        INSERT INTO users (id, email, name, password_hash, role, provider, oauth_sub, created_at)
        VALUES (?, ?, ?, ?, 'admin', 'local', NULL, ?)
      `)
      .run(id, validation.email, validation.name, passwordHash, now);

    // Assign admin ownership to existing repositories without an owner
    database
      .prepare('UPDATE repositories SET owner_id = ? WHERE owner_id IS NULL')
      .run(id);

    return { ok: true };
  })();

  if (!txResult.ok) {
    return txResult;
  }

  const publicUser = {
    id,
    email: validation.email,
    name: validation.name,
    role: 'admin' as const,
    provider: 'local' as const,
  };

  return {
    ok: true,
    status: 201,
    token: signSessionToken(publicUser),
    user: publicUser,
    redirectTo: 'dashboard',
  };
}
