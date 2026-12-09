import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { verifyPassword, verifySessionToken } from './authUtils.ts';
import { executeClaimAdmin } from './claimAdminService.ts';

function createIsolatedDb(): Database.Database {
  const mem = new Database(':memory:');
  mem.exec(`
    CREATE TABLE users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      password_hash TEXT,
      role TEXT NOT NULL DEFAULT 'developer',
      provider TEXT NOT NULL DEFAULT 'local',
      oauth_sub TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE repositories (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      owner_id TEXT
    );
    INSERT INTO repositories (id, name, owner_id) VALUES ('repo-1', 'starter', NULL);
  `);
  return mem;
}

test('executeClaimAdmin validates all 4 fields, verifies setup passcode, hashes password with bcrypt, and locks out duplicate claims', () => {
  const memDb = createIsolatedDb();
  const setupPasscode = 'TEST_ADMIN_SETUP_CODE_99';

  try {
    // 1. Missing setup passcode rejected
    const missingPasscode = executeClaimAdmin(
      memDb,
      {
        name: 'Alex Rivera',
        email: 'admin@company.com',
        password: 'StrongPassword!2026',
        passcode: '',
      },
      setupPasscode
    );
    assert.equal(missingPasscode.ok, false);
    if (!missingPasscode.ok) {
      assert.equal(missingPasscode.status, 400);
      assert.match(missingPasscode.error, /passcode is required/i);
    }

    // 2. Invalid setup passcode rejected with 403
    const wrongPasscode = executeClaimAdmin(
      memDb,
      {
        name: 'Alex Rivera',
        email: 'admin@company.com',
        password: 'StrongPassword!2026',
        passcode: 'WRONG_PASSCODE',
      },
      setupPasscode
    );
    assert.equal(wrongPasscode.ok, false);
    if (!wrongPasscode.ok) {
      assert.equal(wrongPasscode.status, 403);
      assert.match(wrongPasscode.error, /invalid workspace admin passcode/i);
    }

    // 3. Valid details + correct setup passcode creates first admin
    const success = executeClaimAdmin(
      memDb,
      {
        name: 'Alex Rivera',
        email: 'Admin@Company.com',
        password: 'StrongPassword!2026',
        passcode: setupPasscode,
      },
      setupPasscode
    );
    assert.equal(success.ok, true);
    if (success.ok) {
      assert.equal(success.status, 201);
      assert.equal(success.user.role, 'admin');
      assert.equal(success.user.email, 'admin@company.com');
      assert.equal(success.redirectTo, 'dashboard');
      const payload = verifySessionToken(success.token);
      assert.ok(payload);
      assert.equal(payload.role, 'admin');
    }

    // 4. Verify DB persistence, bcrypt hash (never plaintext), login verification, and repo ownership
    const savedUser = memDb
      .prepare('SELECT id, email, name, role, password_hash FROM users WHERE email = ?')
      .get('admin@company.com') as {
      id: string;
      email: string;
      name: string;
      role: string;
      password_hash: string;
    };
    assert.ok(savedUser);
    assert.equal(savedUser.role, 'admin');
    assert.match(savedUser.password_hash, /^\$2[aby]\$12\$/);
    assert.notEqual(savedUser.password_hash, 'StrongPassword!2026');
    assert.equal(verifyPassword('StrongPassword!2026', savedUser.password_hash), true);
    assert.equal(verifyPassword('WrongPassword!2026', savedUser.password_hash), false);

    const repo = memDb.prepare('SELECT owner_id FROM repositories WHERE id = ?').get('repo-1') as {
      owner_id: string | null;
    };
    assert.equal(repo.owner_id, savedUser.id);

    // 5. Duplicate admin claim blocked with 403 EVEN with the valid setup passcode
    const duplicate = executeClaimAdmin(
      memDb,
      {
        name: 'Second Admin',
        email: 'second@company.com',
        password: 'AnotherStrongPassword!2026',
        passcode: setupPasscode,
      },
      setupPasscode
    );
    assert.equal(duplicate.ok, false);
    if (!duplicate.ok) {
      assert.equal(duplicate.status, 403);
      assert.match(duplicate.error, /already been claimed/i);
    }
  } finally {
    memDb.close();
  }
});
