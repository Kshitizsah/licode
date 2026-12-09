import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isPathConfined, normalizeWorkspacePath } from './workspaceUtils.ts';

export interface ZipEntryInput {
  path: string;
  content: string | Buffer;
}

// Precomputed IEEE 802.3 CRC-32 table (O(1) per byte during ZIP packaging)
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32Buffer(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Pure O(N) PKZIP store-mode archive builder (zero external dependencies).
 * Sanitizes every entry path so downloaded ZIPs never contain zip-slip traversal entries.
 */
export function buildZipArchive(entries: ZipEntryInput[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;
  let validCount = 0;

  for (const entry of entries) {
    const safePath = normalizeWorkspacePath(entry.path);
    if (!safePath) continue;

    const nameBuf = Buffer.from(safePath, 'utf8');
    const dataBuf = Buffer.isBuffer(entry.content)
      ? entry.content
      : Buffer.from(entry.content, 'utf8');
    const crc = crc32Buffer(dataBuf);
    const size = dataBuf.length;

    // Local File Header (30 bytes + name)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // Local file header signature
    localHeader.writeUInt16LE(20, 4); // Version needed to extract (2.0)
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(0, 8); // Compression method: 0 (store)
    localHeader.writeUInt16LE(0, 10); // Mod time
    localHeader.writeUInt16LE(0, 12); // Mod date
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(size, 18); // Compressed size
    localHeader.writeUInt32LE(size, 22); // Uncompressed size
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // Extra field length

    localParts.push(localHeader, nameBuf, dataBuf);

    // Central Directory Header (46 bytes + name)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // Central directory signature
    centralHeader.writeUInt16LE(20, 4); // Version made by
    centralHeader.writeUInt16LE(20, 6); // Version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 flag
    centralHeader.writeUInt16LE(0, 10); // Store
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(size, 20);
    centralHeader.writeUInt32LE(size, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42); // Relative offset of local header

    centralParts.push(centralHeader, nameBuf);

    offset += localHeader.length + nameBuf.length + dataBuf.length;
    validCount += 1;
  }

  const centralDirBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // End of central directory signature
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(validCount, 8);
  eocd.writeUInt16LE(validCount, 10);
  eocd.writeUInt32LE(centralDirBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDirBuf, eocd]);
}

export interface TraceStep {
  step: number;
  line: number;
  event: 'line' | 'call' | 'return';
  funcName: string;
  locals: Record<string, string>;
  stack: string[];
  stdout: string;
}

export interface TraceExecutionResult {
  steps: TraceStep[];
  stdout: string;
  stderr: string;
  exitCode: number;
  durationMs: number;
  truncated: boolean;
  runtimeLabel: string;
}

const PYTHON_TRACER_HARNESS = `
import sys, json, io, os

target_file = os.path.abspath(sys.argv[1])
max_steps = 120
steps = []
truncated = False
buf = io.StringIO()
orig_stdout = sys.stdout

def safe_repr(val):
    try:
        r = repr(val)
        return r if len(r) <= 80 else r[:77] + "..."
    except Exception:
        return "<unprintable>"

def tracer(frame, event, arg):
    global truncated
    if os.path.abspath(frame.f_code.co_filename) != target_file:
        return None
    if event not in ("line", "call", "return"):
        return tracer
    if int(frame.f_lineno) <= 0:
        return tracer
    if len(steps) >= max_steps:
        truncated = True
        sys.settrace(None)
        return None

    locals_map = {}
    for k, v in list(frame.f_locals.items())[:12]:
        if k.startswith("__"):
            continue
        if callable(v) and not isinstance(v, (int, float, str, list, dict, tuple, set, bool)):
            continue
        locals_map[str(k)] = safe_repr(v)

    stack = []
    cur = frame
    while cur is not None and len(stack) < 8:
        if os.path.abspath(cur.f_code.co_filename) == target_file:
            stack.append(cur.f_code.co_name)
        cur = cur.f_back
    stack.reverse()

    steps.append({
        "step": len(steps) + 1,
        "line": int(frame.f_lineno),
        "event": event,
        "funcName": frame.f_code.co_name,
        "locals": locals_map,
        "stack": stack,
        "stdout": buf.getvalue()[-240:],
    })
    return tracer

exit_code = 0
err_text = ""
try:
    with open(target_file, "r", encoding="utf-8") as fh:
        source = fh.read()
    code_obj = compile(source, target_file, "exec")
    sys.path.insert(0, os.path.dirname(target_file))
    sys.stdout = buf
    ns = {"__name__": "__main__", "__file__": target_file}
    sys.settrace(tracer)
    exec(code_obj, ns, ns)
except Exception as exc:
    exit_code = 1
    err_text = f"{type(exc).__name__}: {exc}"
finally:
    sys.settrace(None)
    sys.stdout = orig_stdout

orig_stdout.write(json.dumps({
    "steps": steps,
    "stdout": buf.getvalue(),
    "stderr": err_text,
    "exitCode": exit_code,
    "truncated": truncated,
}))
`;

/**
 * Sandboxed real Python step-by-step execution tracer ("Algorithm X-Ray").
 * Runs inside ephemeral tmpDir with stripped env, shell: false, and 3.5s timeout.
 */
export async function tracePythonWorkspace(params: {
  code: string;
  entryPath?: string;
  workspaceFiles?: Array<{ path: string; content: string }>;
}): Promise<TraceExecutionResult> {
  const start = Date.now();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'licode-trace-'));
  try {
    if (Array.isArray(params.workspaceFiles)) {
      for (const file of params.workspaceFiles.slice(0, 60)) {
        const target = isPathConfined(tmpDir, file.path);
        if (!target) continue;
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, file.content.slice(0, 200_000), 'utf8');
      }
    }

    const entryRel = (params.entryPath && normalizeWorkspacePath(params.entryPath)) || 'main.py';
    const entryAbs = isPathConfined(tmpDir, entryRel);
    if (!entryAbs) {
      throw new Error('Invalid trace target path.');
    }
    fs.mkdirSync(path.dirname(entryAbs), { recursive: true });
    fs.writeFileSync(entryAbs, params.code, 'utf8');

    const harnessAbs = path.join(tmpDir, '__licode_tracer.py');
    fs.writeFileSync(harnessAbs, PYTHON_TRACER_HARNESS, 'utf8');

    const raw = await new Promise<{ stdout: string; stderr: string; exitCode: number }>((resolve) => {
      const child = spawn('python3', ['-s', '-E', harnessAbs, entryAbs], {
        cwd: tmpDir,
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: {
          PATH: '/usr/local/bin:/usr/bin:/bin',
          HOME: tmpDir,
          TMPDIR: tmpDir,
          PYTHONDONTWRITEBYTECODE: '1',
        },
      });
      let out = '';
      let err = '';
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
      }, 3500);
      child.stdout.on('data', (c: Buffer) => {
        if (out.length < 256_000) out += c.toString('utf8');
      });
      child.stderr.on('data', (c: Buffer) => {
        if (err.length < 32_000) err += c.toString('utf8');
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        resolve({ stdout: out, stderr: err, exitCode: code ?? 1 });
      });
      child.on('error', (e) => {
        clearTimeout(timer);
        resolve({ stdout: '', stderr: e.message, exitCode: 1 });
      });
    });

    if (raw.stdout.trim().startsWith('{')) {
      const parsed = JSON.parse(raw.stdout) as Omit<TraceExecutionResult, 'durationMs' | 'runtimeLabel'>;
      return {
        ...parsed,
        durationMs: Date.now() - start,
        runtimeLabel: 'Python 3 Live Tracer (sys.settrace)',
      };
    }

    return {
      steps: [],
      stdout: raw.stdout,
      stderr: raw.stderr || 'Unable to capture trace frames.',
      exitCode: raw.exitCode || 1,
      durationMs: Date.now() - start,
      truncated: false,
      runtimeLabel: 'Python 3 Live Tracer',
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
