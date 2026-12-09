import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createVercelAuthHandler, type VercelRequest, type VercelResponse } from '../api/auth.ts';
import fallbackHandler from '../api/fallback.ts';

function createMockReq(options: {
  method: string;
  url: string;
  query?: Record<string, string | string[] | undefined>;
  headers?: Record<string, string>;
  body?: unknown;
  rawBody?: string;
}): VercelRequest {
  const stream = Readable.from(options.rawBody !== undefined ? [Buffer.from(options.rawBody)] : []);
  return Object.assign(stream, {
    method: options.method,
    url: options.url,
    query: options.query,
    headers: options.headers ?? {},
    body: options.body,
  }) as unknown as VercelRequest;
}

function createMockRes() {
  const headers: Record<string, string> = {};
  let body = '';
  const res = {
    statusCode: 200,
    setHeader(key: string, value: string | string[]) {
      headers[key.toLowerCase()] = Array.isArray(value) ? value.join(', ') : String(value);
      return this;
    },
    end(chunk?: string | Buffer) {
      if (chunk !== undefined) {
        body += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
      }
      return this;
    },
  } as unknown as VercelResponse;

  return {
    res,
    getStatus: () => res.statusCode,
    getHeader: (k: string) => headers[k.toLowerCase()],
    getBody: () => body,
    getJson: () => JSON.parse(body),
  };
}

test('Vercel /api/auth function validates Claim Admin, hashes password with bcrypt, locks duplicates, and supports login', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'licode-vercel-auth-'));
  const storePath = path.join(tmpDir, 'users.json');
  const setupPasscode = 'VERCEL_SETUP_2026';
  const handler = createVercelAuthHandler({ storePath, adminPasscode: setupPasscode });

  try {
    // 1. Status check before claim
    const statusRes = createMockRes();
    await handler(
      createMockReq({ method: 'GET', url: '/api/auth?route=status', query: { route: 'status' } }),
      statusRes.res
    );
    assert.equal(statusRes.getStatus(), 200);
    assert.match(statusRes.getHeader('content-type'), /application\/json/i);
    assert.equal(statusRes.getJson().adminClaimed, false);
    assert.equal(statusRes.getJson().adminPasscodeConfigured, true);

    // 2. Wrong setup passcode rejected with 403 JSON
    const wrongPassRes = createMockRes();
    await handler(
      createMockReq({
        method: 'POST',
        url: '/api/auth?route=claim-admin',
        query: { route: 'claim-admin' },
        body: {
          name: 'Alex Rivera',
          email: 'admin@company.com',
          password: 'StrongPassword!2026',
          passcode: 'WRONG',
        },
      }),
      wrongPassRes.res
    );
    assert.equal(wrongPassRes.getStatus(), 403);
    assert.match(wrongPassRes.getJson().error, /invalid workspace admin passcode/i);

    // 3. Valid Claim Admin succeeds with 201 JSON and bcrypt hash on disk
    const claimRes = createMockRes();
    await handler(
      createMockReq({
        method: 'POST',
        url: '/api/auth?route=claim-admin',
        query: { route: 'claim-admin' },
        rawBody: JSON.stringify({
          name: 'Alex Rivera',
          email: 'Admin@Company.com',
          password: 'StrongPassword!2026',
          passcode: setupPasscode,
        }),
      }),
      claimRes.res
    );
    assert.equal(claimRes.getStatus(), 201);
    const claimJson = claimRes.getJson();
    assert.ok(claimJson.token);
    assert.equal(claimJson.user.role, 'admin');
    assert.equal(claimJson.redirectTo, 'dashboard');

    const stored = JSON.parse(fs.readFileSync(storePath, 'utf8'));
    assert.match(stored.users[0].password_hash, /^\$2[aby]\$12\$/);
    assert.notEqual(stored.users[0].password_hash, 'StrongPassword!2026');

    // 4. Duplicate Claim Admin rejected with 403 JSON even with passcode
    const dupRes = createMockRes();
    await handler(
      createMockReq({
        method: 'POST',
        url: '/api/auth?route=claim-admin',
        query: { route: 'claim-admin' },
        body: {
          name: 'Second Admin',
          email: 'second@company.com',
          password: 'AnotherPassword!2026',
          passcode: setupPasscode,
        },
      }),
      dupRes.res
    );
    assert.equal(dupRes.getStatus(), 403);
    assert.match(dupRes.getJson().error, /already been claimed/i);

    // 5. Login and /me work after registration
    const loginRes = createMockRes();
    await handler(
      createMockReq({
        method: 'POST',
        url: '/api/auth?route=login',
        query: { route: 'login' },
        body: { email: 'admin@company.com', password: 'StrongPassword!2026' },
      }),
      loginRes.res
    );
    assert.equal(loginRes.getStatus(), 200);
    const loginToken = loginRes.getJson().token;

    const meRes = createMockRes();
    await handler(
      createMockReq({
        method: 'GET',
        url: '/api/auth?route=me',
        query: { route: 'me' },
        headers: { authorization: `Bearer ${loginToken}` },
      }),
      meRes.res
    );
    assert.equal(meRes.getStatus(), 200);
    assert.equal(meRes.getJson().user.role, 'admin');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Vercel /api/fallback always returns JSON for health, dashboard, and unknown endpoints', async () => {
  const healthRes = createMockRes();
  await fallbackHandler(
    createMockReq({ method: 'GET', url: '/api/fallback?route=health', query: { route: 'health' } }),
    healthRes.res
  );
  assert.equal(healthRes.getStatus(), 200);
  assert.equal(healthRes.getJson().runtime, 'vercel-serverless');

  const dashRes = createMockRes();
  await fallbackHandler(
    createMockReq({ method: 'GET', url: '/api/fallback?route=dashboard', query: { route: 'dashboard' } }),
    dashRes.res
  );
  assert.equal(dashRes.getStatus(), 200);
  assert.equal(dashRes.getJson().systemHealth.database, 'vercel-serverless');

  const unknownRes = createMockRes();
  await fallbackHandler(
    createMockReq({ method: 'POST', url: '/api/fallback?route=unknown', query: { route: 'unknown' } }),
    unknownRes.res
  );
  assert.equal(unknownRes.getStatus(), 501);
  assert.match(unknownRes.getHeader('content-type'), /application\/json/i);
});
