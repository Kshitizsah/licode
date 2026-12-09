import test from 'node:test';
import assert from 'node:assert/strict';
import { buildZipArchive, crc32Buffer, tracePythonWorkspace } from './ideEngines';

test('crc32Buffer and buildZipArchive produce valid PKZIP buffers and drop unsafe traversal paths', () => {
  assert.equal(crc32Buffer(Buffer.from('123456789', 'utf8')), 0xcbf43926);

  const zip = buildZipArchive([
    { path: 'src/main.py', content: 'print("hello")' },
    { path: '../../etc/passwd', content: 'blocked' },
    { path: 'README.md', content: '# Demo' },
  ]);

  // Starts with PK\x03\x04 local file header and ends with PK\x05\x06 EOCD
  assert.equal(zip.readUInt32LE(0), 0x04034b50);
  const eocdOffset = zip.length - 22;
  assert.equal(zip.readUInt32LE(eocdOffset), 0x06054b50);
  // Only 2 safe files included (traversal path dropped)
  assert.equal(zip.readUInt16LE(eocdOffset + 8), 2);
  assert.equal(zip.includes(Buffer.from('src/main.py')), true);
  assert.equal(zip.includes(Buffer.from('etc/passwd')), false);
});

test('tracePythonWorkspace captures real line-by-line steps, locals, call stack, and stdout', async () => {
  const code = `def double(n):
    res = n * 2
    return res

x = 5
y = double(x)
print(y)`;

  const trace = await tracePythonWorkspace({ code, entryPath: 'src/demo.py' });
  assert.equal(trace.exitCode, 0, trace.stderr);
  assert.equal(trace.stdout.trim(), '10');
  assert.ok(trace.steps.length >= 4);
  const insideDouble = trace.steps.find((s) => s.funcName === 'double' && s.locals.res === '10');
  assert.ok(insideDouble, 'Expected tracer to capture local variable res=10 inside double()');
  assert.ok(insideDouble.stack.includes('double'));
});
