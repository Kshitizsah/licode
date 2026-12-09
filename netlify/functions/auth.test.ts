import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuthHandler } from './auth.ts';

function createTempStorePath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'licode-auth-fn-'));
  return path.join(dir, 'users.json');
}

test('Netlify auth function validates 4 fields, verifies setup passcode, saves bcrypt admin, blocks duplicates, and supports login', async () => {
  const storePath = createTempStorePath();
  const setupPasscode = 'NETLIFY_SETUP_CODE_2026';
  const handler = createAuthHandler({ storePath, adminPasscode: setupPasscode });

  try {
    // 1. Initial status reports adminClaimed: false and adminPasscodeConfigured: true
    const statusBefore = await handler({
      httpMethod: 'GET',
      path: '/api/auth/status',
    });
    assert.equal(statusBefore.statusCode, 200);
    assert.match(statusBefore.headers['Content-Type'], /application\/json/i);
    const statusBeforeBody = JSON.parse(statusBefore.body);
    assert.equal(statusBeforeBody.adminClaimed, false);
    assert.equal(statusBeforeBody.adminPasscodeConfigured, true);

    // 2. Rejects invalid setup passcode with 403 JSON
    const wrongPassRes = await handler({
      httpMethod: 'POST',
      path: '/api/auth/claim-admin',
      body: JSON.stringify({
        name: 'Primary Admin',
        email: 'admin@licode.dev',
        password: 'SuperSecurePassword!2026',
        passcode: 'WRONG_CODE',
      }),
    });
    assert.equal(wrongPassRes.statusCode, 403);
    assert.match(wrongPassRes.headers['Content-Type'], /application\/json/i);
    assert.match(JSON.parse(wrongPassRes.body).error, /invalid workspace admin passcode/i);

    // 3. First valid Claim Admin with correct passcode succeeds with 201 and redirectTo: dashboard
    const claimRes = await handler({
      httpMethod: 'POST',
      path: '/api/auth/claim-admin',
      body: JSON.stringify({
        name: 'Primary Admin',
        email: 'Admin@LiCode.dev',
        password: 'SuperSecurePassword!2026',
        passcode: setupPasscode,
      }),
    });
    assert.equal(claimRes.statusCode, 201);
    assert.match(claimRes.headers['Content-Type'], /application\/json/i);
    const claimBody = JSON.parse(claimRes.body);
    assert.ok(claimBody.token);
    assert.equal(claimBody.user.role, 'admin');
    assert.equal(claimBody.user.email, 'admin@licode.dev');
    assert.equal(claimBody.redirectTo, 'dashboard');

    // Verify stored password is a bcrypt hash and never plaintext
    const persisted = JSON.parse(fs.readFileSync(storePath, 'utf8'));
    assert.equal(persisted.users.length, 1);
    assert.match(persisted.users[0].password_hash, /^\$2[aby]\$12\$/);
    assert.notEqual(persisted.users[0].password_hash, 'SuperSecurePassword!2026');

    // 4. Subsequent duplicate Claim Admin attempt blocked with 403 JSON even with passcode
    const duplicateClaimRes = await handler({
      httpMethod: 'POST',
      path: '/api/auth/claim-admin',
      body: JSON.stringify({
        name: 'Second Admin',
        email: 'second@licode.dev',
        password: 'AnotherPassword!2026',
        passcode: setupPasscode,
      }),
    });
    assert.equal(duplicateClaimRes.statusCode, 403);
    assert.match(JSON.parse(duplicateClaimRes.body).error, /already been claimed/i);

    // 5. Status reports adminClaimed: true
    const statusAfter = await handler({
      httpMethod: 'GET',
      path: '/.netlify/functions/auth/status',
    });
    assert.equal(statusAfter.statusCode, 200);
    assert.equal(JSON.parse(statusAfter.body).adminClaimed, true);

    // 6. Login works after registration & /me returns admin user
    const loginRes = await handler({
      httpMethod: 'POST',
      path: '/api/auth/login',
      body: JSON.stringify({
        email: 'admin@licode.dev',
        password: 'SuperSecurePassword!2026',
      }),
    });
    assert.equal(loginRes.statusCode, 200);
    const loginBody = JSON.parse(loginRes.body);
    assert.ok(loginBody.token);

    const meRes = await handler({
      httpMethod: 'GET',
      path: '/api/auth/me',
      headers: { Authorization: `Bearer ${loginBody.token}` },
    });
    assert.equal(meRes.statusCode, 200);
    assert.equal(JSON.parse(meRes.body).user.role, 'admin');

    // 7. Malformed JSON and unknown subpaths always return JSON
    const malformedRes = await handler({
      httpMethod: 'POST',
      path: '/api/auth/claim-admin',
      body: '{invalid-json',
    });
    assert.equal(malformedRes.statusCode, 400);
    assert.match(malformedRes.headers['Content-Type'], /application\/json/i);

    const notFoundRes = await handler({
      httpMethod: 'GET',
      path: '/api/auth/unknown-route',
    });
    assert.equal(notFoundRes.statusCode, 404);
    assert.match(notFoundRes.headers['Content-Type'], /application\/json/i);
  } finally {
    fs.rmSync(path.dirname(storePath), { recursive: true, force: true });
  }
});
