import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFileTree, isPathConfined, normalizeWorkspacePath, type WorkspaceNodeRecord } from './workspaceUtils';
import { executeWorkspaceCode } from './codeRunner';

test('normalizeWorkspacePath accepts nested paths and blocks traversal/unsafe inputs', () => {
  assert.equal(normalizeWorkspacePath('src/utils/math.py'), 'src/utils/math.py');
  assert.equal(normalizeWorkspacePath('/src/app.ts/'), 'src/app.ts');
  assert.equal(normalizeWorkspacePath('../etc/passwd'), null);
  assert.equal(normalizeWorkspacePath('src/../secret.txt'), null);
  assert.equal(normalizeWorkspacePath('src\\win.py'), null);
  assert.equal(normalizeWorkspacePath(''), null);
});

test('isPathConfined keeps resolved targets inside sandbox base directory', () => {
  const safe = isPathConfined('/tmp/sandbox-123', 'src/main.py');
  assert.ok(safe && safe.startsWith('/tmp/sandbox-123/'));
  assert.equal(isPathConfined('/tmp/sandbox-123', '../../etc/hosts'), null);
});

test('buildFileTree nests files inside folders and sorts folders first', () => {
  const records: WorkspaceNodeRecord[] = [
    { id: '1', repo_id: 'r1', path: 'README.md', type: 'file', language: 'markdown', content: '', updated_at: '', created_at: '' },
    { id: '2', repo_id: 'r1', path: 'src', type: 'folder', language: null, content: '', updated_at: '', created_at: '' },
    { id: '3', repo_id: 'r1', path: 'src/main.py', type: 'file', language: 'python', content: '', updated_at: '', created_at: '' },
    { id: '4', repo_id: 'r1', path: 'src/helpers.py', type: 'file', language: 'python', content: '', updated_at: '', created_at: '' },
  ];
  const tree = buildFileTree(records);
  assert.equal(tree.length, 2);
  assert.equal(tree[0].name, 'src');
  assert.equal(tree[0].type, 'folder');
  assert.equal(tree[0].children?.length, 2);
  assert.equal(tree[0].children?.[0].name, 'helpers.py');
  assert.equal(tree[1].name, 'README.md');
});

test('executeWorkspaceCode runs Python natively, supports sibling imports, and strips host secrets', async () => {
  process.env.TEST_SECRET_DO_NOT_LEAK = 'super-secret-value';
  const result = await executeWorkspaceCode({
    language: 'python',
    entryPath: 'src/main.py',
    code: 'import os\nfrom helper import double\nprint(double(21))\nprint("LEAK:", os.environ.get("TEST_SECRET_DO_NOT_LEAK", "NONE"))',
    workspaceFiles: [
      { path: 'src/helper.py', content: 'def double(x):\n    return x * 2\n' },
    ],
  });
  assert.equal(result.exitCode, 0);
  assert.equal(result.runtime, 'native');
  assert.ok(result.stdout.includes('42'));
  assert.ok(result.stdout.includes('LEAK: NONE'));
});

test('executeWorkspaceCode runs TypeScript, SQL, and captures runtime stderr cleanly', async () => {
  const tsRes = await executeWorkspaceCode({
    language: 'typescript',
    entryPath: 'index.ts',
    code: 'const sum = (a: number, b: number): number => a + b;\nconsole.log("TS_SUM=" + sum(15, 27));',
  });
  assert.equal(tsRes.exitCode, 0);
  assert.ok(tsRes.stdout.includes('TS_SUM=42'));

  const sqlRes = await executeWorkspaceCode({
    language: 'sql',
    code: 'SELECT name, health_score FROM repositories ORDER BY health_score DESC LIMIT 2;',
  });
  assert.equal(sqlRes.exitCode, 0);
  assert.ok(sqlRes.stdout.includes('realtime-collab-gateway'));

  const errRes = await executeWorkspaceCode({
    language: 'python',
    code: 'prit("broken")',
  });
  assert.notEqual(errRes.exitCode, 0);
  assert.ok(errRes.stderr.includes('NameError'));
});
