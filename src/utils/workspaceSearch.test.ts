import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLivePreviewDocument,
  computeScorecardDiff,
  replaceInContent,
  searchWorkspaceFiles,
} from './workspaceSearch';
import type { WorkspaceFileRecord } from '../types';

test('searchWorkspaceFiles finds plain-text and regex matches across multiple files safely', () => {
  const files = [
    { path: 'src/main.py', type: 'file', content: 'from tax import apply_tax\nprint(apply_tax(100))' },
    { path: 'src/tax.py', type: 'file', content: 'def apply_tax(subtotal, rate=0.08):\n    return subtotal * (1 + rate)' },
  ];

  const plain = searchWorkspaceFiles(files, 'apply_tax');
  assert.equal(plain.matches.length, 3);
  assert.equal(plain.matches[0].filePath, 'src/main.py');
  assert.equal(plain.matches[0].line, 1);

  const badRegex = searchWorkspaceFiles(files, '[unclosed', { useRegex: true });
  assert.ok(badRegex.error);
  assert.equal(badRegex.matches.length, 0);

  const replaced = replaceInContent('a = foo + FOO', 'foo', 'bar', { caseSensitive: false });
  assert.equal(replaced.updated, 'a = bar + bar');
  assert.equal(replaced.count, 2);
});

test('buildLivePreviewDocument inlines sibling CSS/JS into workspace HTML file', () => {
  const now = '2026-01-01T00:00:00Z';
  const files: WorkspaceFileRecord[] = [
    {
      id: '1',
      repo_id: 'r1',
      path: 'web/index.html',
      type: 'file',
      language: 'javascript',
      content: '<html><head><link rel="stylesheet" href="app.css"></head><body><h1>Hi</h1><script src="app.js"></script></body></html>',
      created_at: now,
      updated_at: now,
    },
    {
      id: '2',
      repo_id: 'r1',
      path: 'web/app.css',
      type: 'file',
      language: 'javascript',
      content: 'h1 { color: cyan; }',
      created_at: now,
      updated_at: now,
    },
    {
      id: '3',
      repo_id: 'r1',
      path: 'web/app.js',
      type: 'file',
      language: 'javascript',
      content: 'console.log("ok");',
      created_at: now,
      updated_at: now,
    },
  ];

  const built = buildLivePreviewDocument(files, 'web/index.html', files[0].content);
  assert.equal(built.sourcePath, 'web/index.html');
  assert.ok(built.html.includes('h1 { color: cyan; }'));
  assert.ok(built.html.includes('console.log("ok");'));
});

test('computeScorecardDiff calculates runtime speedup and issue deltas accurately', () => {
  const diff = computeScorecardDiff(
    { durationMs: 200, exitCode: 1, issueCount: 3, timestamp: 1 },
    { durationMs: 50, exitCode: 0, issueCount: 0, timestamp: 2 }
  );
  assert.equal(diff.durationDeltaMs, -150);
  assert.equal(diff.speedupPct, 75);
  assert.equal(diff.issueDelta, -3);
  assert.equal(diff.improved, true);
});
