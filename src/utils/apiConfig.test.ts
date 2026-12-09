import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isAllowedOAuthOrigin,
  normalizeBaseUrl,
  resolveApiUrl,
  resolveWsUrl,
} from './apiConfig';

test('normalizeBaseUrl and resolveApiUrl handle trailing slashes and same-origin fallback', () => {
  assert.equal(normalizeBaseUrl('https://api.example.com///'), 'https://api.example.com');
  assert.equal(resolveApiUrl('/api/repos', ''), '/api/repos');
  assert.equal(
    resolveApiUrl('/api/repos', 'https://licode-api.onrender.com/'),
    'https://licode-api.onrender.com/api/repos'
  );
  assert.equal(
    resolveApiUrl('https://other.example.com/data', 'https://licode-api.onrender.com'),
    'https://other.example.com/data'
  );
});

test('resolveWsUrl derives wss/ws from VITE_API_BASE_URL, explicit VITE_WS_URL, or page host', () => {
  assert.equal(
    resolveWsUrl('/ws', { wsUrl: 'wss://ws.licode.dev/' }),
    'wss://ws.licode.dev/ws'
  );
  assert.equal(
    resolveWsUrl('/ws', { wsUrl: '', apiBaseUrl: 'https://licode-api.onrender.com/' }),
    'wss://licode-api.onrender.com/ws'
  );
  assert.equal(
    resolveWsUrl('/ws', { wsUrl: '', apiBaseUrl: 'http://localhost:4000' }),
    'ws://localhost:4000/ws'
  );
  assert.equal(
    resolveWsUrl('/ws', {
      wsUrl: '',
      apiBaseUrl: '',
      pageProtocol: 'https:',
      pageHost: 'licode.netlify.app',
    }),
    'wss://licode.netlify.app/ws'
  );
});

test('isAllowedOAuthOrigin trusts same-origin and configured backend origin while rejecting unknown origins', () => {
  assert.equal(
    isAllowedOAuthOrigin('https://licode.netlify.app', 'https://licode.netlify.app', ''),
    true
  );
  assert.equal(
    isAllowedOAuthOrigin(
      'https://licode-api.onrender.com',
      'https://licode.netlify.app',
      'https://licode-api.onrender.com/'
    ),
    true
  );
  assert.equal(
    isAllowedOAuthOrigin(
      'https://evil.example.com',
      'https://licode.netlify.app',
      'https://licode-api.onrender.com'
    ),
    false
  );
});
