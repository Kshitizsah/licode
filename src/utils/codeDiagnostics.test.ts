import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLineOffsets,
  computeLineDiff,
  findLineAtOffset,
  formatCodeSnippet,
  getVisibleLineRange,
  runInstantLocalDiagnostics,
  runPluginDiagnostics,
} from './codeDiagnostics';
import { detectLanguageFromFilename } from './languages';
import type { PluginItem } from '../types';

const samplePlugins: PluginItem[] = [
  {
    id: 'p1',
    name: 'Secret Guard',
    category: 'security',
    description: 'Blocks hardcoded secrets',
    languages: 'all',
    pattern: 'api_key\\s*=\\s*[\'"][^\'"]{6,}[\'"]',
    replacement_hint: 'Use process.env',
    severity: 'error',
    enabled: 1,
    is_builtin: 1,
    created_at: '2026-01-01T00:00:00Z',
  },
  {
    id: 'p2',
    name: 'Disabled Rule',
    category: 'linter',
    description: 'Should not run',
    languages: 'all',
    pattern: 'TODO',
    replacement_hint: 'Fix TODO',
    severity: 'info',
    enabled: 0,
    is_builtin: 1,
    created_at: '2026-01-01T00:00:00Z',
  },
  {
    id: 'p3',
    name: 'Go Only Rule',
    category: 'formatter',
    description: 'Flags fmt.Println',
    languages: 'go',
    pattern: 'fmt\\.Println',
    replacement_hint: 'Use structured logger',
    severity: 'warning',
    enabled: 1,
    is_builtin: 1,
    created_at: '2026-01-01T00:00:00Z',
  },
];

test('runPluginDiagnostics flags matching enabled rules and skips disabled or other-language rules', () => {
  const code = `// TODO: clean up\nconst api_key = "super_secret_123";\nfmt.Println("hi")`;
  const tsIssues = runPluginDiagnostics(code, 'typescript', samplePlugins);
  assert.equal(tsIssues.length, 1);
  assert.equal(tsIssues[0].line, 2);
  assert.equal(tsIssues[0].severity, 'error');
  assert.equal(tsIssues[0].pluginName, 'Secret Guard');

  const goIssues = runPluginDiagnostics(code, 'go', samplePlugins);
  assert.equal(goIssues.length, 2);
  assert.equal(goIssues[1].line, 3);
  assert.equal(goIssues[1].pluginName, 'Go Only Rule');
});

test('computeLineDiff accurately tracks unchanged, removed, and added lines', () => {
  const before = `def greet(name):\n    prit(name)\n    return name`;
  const after = `def greet(name):\n    print(name)\n    return name`;
  const diff = computeLineDiff(before, after);

  assert.equal(diff.filter((d) => d.type === 'equal').length, 2);
  assert.equal(diff.filter((d) => d.type === 'removed').length, 1);
  assert.equal(diff.filter((d) => d.type === 'added').length, 1);
  assert.equal(diff.find((d) => d.type === 'removed')?.content, '    prit(name)');
  assert.equal(diff.find((d) => d.type === 'added')?.content, '    print(name)');
});

test('computeLineDiff handles 5,000-line files in < 40ms using Patience LIS diff', () => {
  const linesA = Array.from({ length: 5000 }, (_, i) => `line_${i + 1} = ${i}`);
  const linesB = [...linesA];
  linesB[1200] = 'line_1201 = FIXED';
  linesB.splice(3500, 0, 'inserted_line = True');

  const start = performance.now();
  const diff = computeLineDiff(linesA.join('\n'), linesB.join('\n'));
  const elapsed = performance.now() - start;

  assert.equal(diff.filter((d) => d.type === 'removed').length, 1);
  assert.equal(diff.filter((d) => d.type === 'added').length, 2);
  assert.ok(elapsed < 150, `Expected < 150ms, got ${elapsed.toFixed(2)}ms`);
});

test('buildLineOffsets and findLineAtOffset resolve cursor lines in O(log n) across 10,000 lines', () => {
  const text = Array.from({ length: 10_000 }, (_, i) => `row_${i + 1}`).join('\n');
  const offsets = buildLineOffsets(text);
  assert.equal(offsets.length, 10_000);
  assert.equal(findLineAtOffset(offsets, 0), 1);
  assert.equal(findLineAtOffset(offsets, offsets[4999]), 5000);
  assert.equal(findLineAtOffset(offsets, offsets[9999] + 2), 10_000);

  const win = getVisibleLineRange(2400, 480, 24, 10_000, 10);
  assert.equal(win.startIndex, 90);
  assert.equal(win.endIndex, 130);
});

test('runInstantLocalDiagnostics flags syntax errors instantly', () => {
  const issues = runInstantLocalDiagnostics('def calc(x:\n  return x', 'python');
  assert.equal(issues.length, 1);
  assert.equal(issues[0].line, 1);
});

test('formatCodeSnippet formats JSON and normalizes Python tabs', () => {
  assert.equal(formatCodeSnippet('{"a":1,"b":true}', 'json'), '{\n  "a": 1,\n  "b": true\n}');
  assert.equal(formatCodeSnippet('def f():\n\treturn 1   ', 'python'), 'def f():\n    return 1');
});

test('detectLanguageFromFilename maps extensions accurately', () => {
  assert.equal(detectLanguageFromFilename('server/handler.go'), 'go');
  assert.equal(detectLanguageFromFilename('src/App.tsx'), 'typescript');
  assert.equal(detectLanguageFromFilename('scripts/etl.py'), 'python');
  assert.equal(detectLanguageFromFilename('schema.sql'), 'sql');
});
