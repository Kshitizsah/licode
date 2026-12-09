import test from 'node:test';
import assert from 'node:assert/strict';
import { safeParseJsonResponse } from './safeJson';

test('safeParseJsonResponse parses valid JSON 201 responses', async () => {
  const res = new Response(JSON.stringify({ token: 'abc', user: { role: 'admin' } }), {
    status: 201,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
  const result = await safeParseJsonResponse<{ token: string; user: { role: string } }>(res);
  assert.equal(result.ok, true);
  assert.equal(result.status, 201);
  assert.equal(result.data?.token, 'abc');
  assert.equal(result.error, null);
});

test('safeParseJsonResponse extracts server error message from non-2xx JSON', async () => {
  const res = new Response(JSON.stringify({ error: 'Invalid workspace admin passcode.' }), {
    status: 403,
    headers: { 'Content-Type': 'application/json' },
  });
  const result = await safeParseJsonResponse(res);
  assert.equal(result.ok, false);
  assert.equal(result.status, 403);
  assert.equal(result.error, 'Invalid workspace admin passcode.');
});

test('safeParseJsonResponse safely handles nginx <html><head> 302 redirect HTML without SyntaxError', async () => {
  const res = new Response(
    '<html><head><title>302 Found</title></head><body><center><h1>302 Found</h1></center></body></html>',
    {
      status: 302,
      headers: { 'Content-Type': 'text/html' },
    }
  );
  const result = await safeParseJsonResponse(res);
  assert.equal(result.ok, false);
  assert.equal(result.data, null);
  assert.match(result.error || '', /Session redirect detected/i);
});

test('safeParseJsonResponse safely handles <!DOCTYPE html> SPA fallback and 503 HTML pages', async () => {
  const spaRes = new Response('<!DOCTYPE html><html><body>SPA</body></html>', {
    status: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
  const spaParsed = await safeParseJsonResponse(spaRes);
  assert.equal(spaParsed.ok, false);
  assert.match(spaParsed.error || '', /HTML instead of JSON/i);

  const outageRes = new Response('<html><head><title>503</title></head><body>Service Unavailable</body></html>', {
    status: 503,
    headers: { 'Content-Type': 'text/html' },
  });
  const outageParsed = await safeParseJsonResponse(outageRes);
  assert.equal(outageParsed.ok, false);
  assert.match(outageParsed.error || '', /503/);
});

test('safeParseJsonResponse handles empty and malformed bodies safely', async () => {
  const emptyRes = new Response('', { status: 500 });
  const emptyParsed = await safeParseJsonResponse(emptyRes);
  assert.equal(emptyParsed.ok, false);
  assert.match(emptyParsed.error || '', /500/);

  const badJsonRes = new Response('{broken json', {
    status: 502,
    headers: { 'Content-Type': 'application/json' },
  });
  const badParsed = await safeParseJsonResponse(badJsonRes);
  assert.equal(badParsed.ok, false);
  assert.match(badParsed.error || '', /malformed JSON/i);
});
