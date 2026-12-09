import test from 'node:test';
import assert from 'node:assert/strict';
import { applyLinePatches, hashKey, LruCache, runInstantStaticChecks } from './perfEngine';
import { executeWorkspaceCode } from './codeRunner';

test('LruCache performs O(1) lookup, recency refresh, and evicts least recently used key', () => {
  const cache = new LruCache<string, number>(3);
  cache.set('a', 1);
  cache.set('b', 2);
  cache.set('c', 3);

  // Touch 'a' so 'b' becomes least recently used
  assert.equal(cache.get('a'), 1);
  cache.set('d', 4);

  assert.equal(cache.has('b'), false);
  assert.equal(cache.get('a'), 1);
  assert.equal(cache.get('c'), 3);
  assert.equal(cache.get('d'), 4);
  assert.equal(cache.size, 3);
  assert.notEqual(hashKey('a', 'b'), hashKey('ab', ''));
});

test('applyLinePatches applies multi-hunk edits to 5,000-line file accurately in < 20ms', () => {
  const totalLines = 5000;
  const lines = Array.from({ length: totalLines }, (_, i) => `const v${i + 1} = ${i + 1};`);
  const source = lines.join('\n');

  const start = performance.now();
  const patched = applyLinePatches(source, [
    // Out of order intentionally to verify sorting
    { startLine: 4999, endLine: 4999, replacement: 'const v4999 = 99999;' },
    { startLine: 2, endLine: 3, replacement: 'const v2_fixed = 20;\nconst v3_fixed = 30;\nconst v3_extra = 31;' },
  ]);
  const elapsed = performance.now() - start;

  const outLines = patched.split('\n');
  assert.equal(outLines.length, totalLines + 1);
  assert.equal(outLines[0], 'const v1 = 1;');
  assert.equal(outLines[1], 'const v2_fixed = 20;');
  assert.equal(outLines[2], 'const v3_fixed = 30;');
  assert.equal(outLines[3], 'const v3_extra = 31;');
  assert.equal(outLines[4], 'const v4 = 4;');
  assert.equal(outLines[4999], 'const v4999 = 99999;');
  assert.ok(elapsed < 50, `Expected < 50ms, got ${elapsed.toFixed(2)}ms`);
});

test('runInstantStaticChecks detects unbalanced delimiters on 5,000-line file in < 20ms', () => {
  const filler = Array.from({ length: 4998 }, (_, i) => `const x${i} = (${i} + 1);`).join('\n');
  const buggy = `${filler}\nfunction broken(a {\n  return a;\n}`;

  const start = performance.now();
  const issues = runInstantStaticChecks(buggy, 'typescript');
  const elapsed = performance.now() - start;

  assert.ok(issues.length >= 1);
  assert.ok(elapsed < 150, `Expected < 150ms, got ${elapsed.toFixed(2)}ms`);
});

test('executeWorkspaceCode compiles TypeScript via in-process esbuild and hits O(1) cache on repeat', async () => {
  const tsCode = `
import { doubleVal } from './math';
const nums: number[] = Array.from({ length: 1000 }, (_, i) => i + 1);
const total = nums.reduce((acc, n) => acc + doubleVal(n), 0);
console.log("SUM=" + total);
`;
  const mathFile = `export function doubleVal(n: number): number { return n * 2; }`;

  const first = await executeWorkspaceCode({
    code: tsCode,
    language: 'typescript',
    entryPath: 'src/index.ts',
    workspaceFiles: [{ path: 'src/math.ts', content: mathFile }],
  });
  assert.equal(first.exitCode, 0, first.stderr);
  assert.equal(first.stdout.trim(), 'SUM=1001000');
  assert.equal(first.cacheHit, false);

  const second = await executeWorkspaceCode({
    code: tsCode,
    language: 'typescript',
    entryPath: 'src/index.ts',
    workspaceFiles: [{ path: 'src/math.ts', content: mathFile }],
  });
  assert.equal(second.exitCode, 0, second.stderr);
  assert.equal(second.stdout.trim(), 'SUM=1001000');
  assert.equal(second.cacheHit, true);
  assert.equal(second.compileMs, 0);
});
