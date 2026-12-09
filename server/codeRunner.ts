import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import * as esbuild from 'esbuild';
import { hashKey, LruCache } from './perfEngine.ts';
import { isPathConfined, normalizeWorkspacePath } from './workspaceUtils.ts';

export interface ExecutionFileInput {
  path: string;
  content: string;
}

export interface ExecutionResult {
  stdout: string;
  stderr: string;
  exitCode: number;
  durationMs: number;
  compileMs?: number;
  cacheHit?: boolean;
  runtime: 'native' | 'sqlite-memory' | 'ai-sandbox' | 'unsupported';
  runtimeLabel: string;
  timedOut?: boolean;
}

const MAX_OUTPUT_BYTES = 64 * 1024;
const EXECUTION_TIMEOUT_MS = 5000;

// O(1) content-addressed compiled-artifact caches (never caches non-deterministic runtime stdout,
// only deterministic compilation outputs like esbuild JS bundles and compiled C/C++ binaries!)
const tsBundleCache = new LruCache<string, string>(64);
const nativeBinaryCache = new LruCache<string, string>(32);
const BIN_CACHE_DIR = path.join(os.tmpdir(), 'licode-bin-cache');

function ensureBinCacheDir(): void {
  if (!fs.existsSync(BIN_CACHE_DIR)) {
    fs.mkdirSync(BIN_CACHE_DIR, { recursive: true });
  }
}

function hashWorkspaceInputs(
  lang: string,
  entryRel: string,
  code: string,
  workspaceFiles?: ExecutionFileInput[]
): string {
  const parts: Array<string> = [lang, entryRel, code];
  if (Array.isArray(workspaceFiles) && workspaceFiles.length > 0) {
    const sorted = [...workspaceFiles]
      .slice(0, 60)
      .sort((a, b) => a.path.localeCompare(b.path));
    for (const f of sorted) {
      parts.push(f.path, f.content);
    }
  }
  return hashKey(...parts);
}

function runProcess(
  command: string,
  args: string[],
  cwd: string,
  stdinText: string
): Promise<{ stdout: string; stderr: string; exitCode: number; timedOut: boolean }> {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd,
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
      // Stripped environment: zero host secrets (GEMINI_API_KEY, SESSION_SECRET, OAuth secrets) exposed
      env: {
        PATH: '/usr/local/bin:/usr/bin:/bin',
        HOME: cwd,
        TMPDIR: cwd,
        NODE_ENV: 'sandbox',
        PYTHONDONTWRITEBYTECODE: '1',
      },
    });

    let stdout = '';
    let stderr = '';
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, EXECUTION_TIMEOUT_MS);

    child.stdout.on('data', (chunk: Buffer) => {
      if (stdout.length < MAX_OUTPUT_BYTES) {
        stdout += chunk.toString('utf8');
        if (stdout.length > MAX_OUTPUT_BYTES) {
          stdout = `${stdout.slice(0, MAX_OUTPUT_BYTES)}\n[Output truncated at 64 KB]`;
        }
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      if (stderr.length < MAX_OUTPUT_BYTES) {
        stderr += chunk.toString('utf8');
        if (stderr.length > MAX_OUTPUT_BYTES) {
          stderr = `${stderr.slice(0, MAX_OUTPUT_BYTES)}\n[Error output truncated at 64 KB]`;
        }
      }
    });

    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({
        stdout,
        stderr: stderr || err.message,
        exitCode: 127,
        timedOut: false,
      });
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({
        stdout,
        stderr: timedOut ? `${stderr}\nExecution timed out after ${EXECUTION_TIMEOUT_MS / 1000}s.`.trim() : stderr,
        exitCode: timedOut ? 124 : code ?? 1,
        timedOut,
      });
    });

    if (stdinText) {
      child.stdin.write(stdinText.slice(0, 8192));
    }
    child.stdin.end();
  });
}

function executeSqlInMemory(sqlCode: string): ExecutionResult {
  const start = Date.now();
  const memDb = new Database(':memory:');
  try {
    memDb.exec(`
      CREATE TABLE repositories (id TEXT PRIMARY KEY, name TEXT, language TEXT, health_score INTEGER);
      CREATE TABLE analysis_runs (id TEXT PRIMARY KEY, repo_id TEXT, status TEXT, issues_count INTEGER);
      INSERT INTO repositories VALUES
        ('r1', 'payment-reconciler', 'python', 94),
        ('r2', 'realtime-collab-gateway', 'typescript', 98),
        ('r3', 'edge-runner-scheduler', 'go', 91);
      INSERT INTO analysis_runs VALUES
        ('a1', 'r1', 'fixed', 2),
        ('a2', 'r1', 'fixed', 1),
        ('a3', 'r2', 'clean', 0),
        ('a4', 'r3', 'fixed', 1);
    `);

    const statements = sqlCode
      .split(';')
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && !s.startsWith('--'));

    const outputParts: string[] = [];
    for (const stmtText of statements) {
      const stmt = memDb.prepare(stmtText);
      if (stmt.reader) {
        const rows = stmt.all().slice(0, 100) as Array<Record<string, unknown>>;
        if (rows.length === 0) {
          outputParts.push('(0 rows returned)');
        } else {
          const cols = Object.keys(rows[0]);
          const header = cols.join(' | ');
          const sep = cols.map((c) => '-'.repeat(Math.max(c.length, 6))).join('-+-');
          const lines = rows.map((r) => cols.map((c) => String(r[c] ?? 'NULL')).join(' | '));
          outputParts.push([header, sep, ...lines].join('\n'));
        }
      } else {
        const info = stmt.run();
        outputParts.push(`Query OK (${info.changes} row${info.changes === 1 ? '' : 's'} affected)`);
      }
    }

    return {
      stdout: outputParts.join('\n\n') || 'SQL executed cleanly.',
      stderr: '',
      exitCode: 0,
      durationMs: Date.now() - start,
      runtime: 'sqlite-memory',
      runtimeLabel: 'SQLite In-Memory Sandbox',
    };
  } catch (err) {
    return {
      stdout: '',
      stderr: err instanceof Error ? err.message : 'SQL execution failed.',
      exitCode: 1,
      durationMs: Date.now() - start,
      runtime: 'sqlite-memory',
      runtimeLabel: 'SQLite In-Memory Sandbox',
    };
  } finally {
    memDb.close();
  }
}

export async function executeWorkspaceCode(params: {
  code: string;
  language: string;
  entryPath?: string;
  workspaceFiles?: ExecutionFileInput[];
  stdin?: string;
}): Promise<ExecutionResult> {
  const lang = params.language.toLowerCase();
  const start = Date.now();
  const stdinText = typeof params.stdin === 'string' ? params.stdin : '';

  if (lang === 'json') {
    try {
      const parsed = JSON.parse(params.code);
      return {
        stdout: `Valid JSON\n\n${JSON.stringify(parsed, null, 2)}`,
        stderr: '',
        exitCode: 0,
        durationMs: Date.now() - start,
        runtime: 'native',
        runtimeLabel: 'JSON Validator',
      };
    } catch (err) {
      return {
        stdout: '',
        stderr: err instanceof Error ? err.message : 'Invalid JSON syntax.',
        exitCode: 1,
        durationMs: Date.now() - start,
        runtime: 'native',
        runtimeLabel: 'JSON Validator',
      };
    }
  }

  if (lang === 'sql') {
    return executeSqlInMemory(params.code);
  }

  const nativeSupported = new Set(['python', 'javascript', 'typescript', 'c', 'cpp', 'bash']);
  if (!nativeSupported.has(lang)) {
    return {
      stdout: '',
      stderr: `Local native compiler for "${lang}" is not installed in this container.`,
      exitCode: 127,
      durationMs: Date.now() - start,
      runtime: 'unsupported',
      runtimeLabel: `${lang} (cloud sandbox available)`,
    };
  }

  const defaultFileNames: Record<string, string> = {
    python: 'main.py',
    javascript: 'main.mjs',
    typescript: 'main.ts',
    c: 'main.c',
    cpp: 'main.cpp',
    bash: 'main.sh',
  };

  const normalizedEntry = params.entryPath ? normalizeWorkspacePath(params.entryPath) : null;
  const entryRel = normalizedEntry || defaultFileNames[lang] || 'main.txt';

  // Fast-path O(1) cache lookup for compiled TypeScript bundles & C/C++ binaries
  const sourceHash =
    lang === 'typescript' || lang === 'c' || lang === 'cpp'
      ? hashWorkspaceInputs(lang, entryRel, params.code, params.workspaceFiles)
      : '';

  if (lang === 'typescript') {
    const cachedBundle = tsBundleCache.get(sourceHash);
    if (cachedBundle !== undefined) {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'licode-ts-'));
      try {
        const bundlePath = path.join(tmpDir, 'bundle.cjs');
        fs.writeFileSync(bundlePath, cachedBundle, 'utf8');
        const res = await runProcess('node', [bundlePath], tmpDir, stdinText);
        return {
          ...res,
          durationMs: Date.now() - start,
          compileMs: 0,
          cacheHit: true,
          runtime: 'native',
          runtimeLabel: 'TypeScript (esbuild cached)',
        };
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    }
  }

  if (lang === 'c' || lang === 'cpp') {
    const cachedBin = nativeBinaryCache.get(sourceHash);
    if (cachedBin && fs.existsSync(cachedBin)) {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'licode-bin-'));
      try {
        const executed = await runProcess(cachedBin, [], tmpDir, stdinText);
        return {
          ...executed,
          durationMs: Date.now() - start,
          compileMs: 0,
          cacheHit: true,
          runtime: 'native',
          runtimeLabel: `${lang === 'cpp' ? 'G++' : 'GCC'} (cached binary)`,
        };
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    }
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'licode-run-'));
  try {
    if (Array.isArray(params.workspaceFiles)) {
      for (const file of params.workspaceFiles.slice(0, 60)) {
        const safeTarget = isPathConfined(tmpDir, file.path);
        if (!safeTarget) continue;
        fs.mkdirSync(path.dirname(safeTarget), { recursive: true });
        fs.writeFileSync(safeTarget, file.content.slice(0, 200_000), 'utf8');
      }
    }

    const entryAbs = isPathConfined(tmpDir, entryRel);
    if (!entryAbs) {
      throw new Error('Invalid entry file path.');
    }

    fs.mkdirSync(path.dirname(entryAbs), { recursive: true });
    fs.writeFileSync(entryAbs, params.code, 'utf8');

    if (lang === 'python') {
      const res = await runProcess('python3', ['-s', '-E', entryAbs], tmpDir, stdinText);
      return {
        ...res,
        durationMs: Date.now() - start,
        runtime: 'native',
        runtimeLabel: 'Python 3 (Isolated)',
      };
    }

    if (lang === 'javascript') {
      const res = await runProcess('node', [entryAbs], tmpDir, stdinText);
      return {
        ...res,
        durationMs: Date.now() - start,
        runtime: 'native',
        runtimeLabel: 'Node.js Runtime',
      };
    }

    if (lang === 'typescript') {
      // Ultra-fast in-process esbuild bundler (~5ms vs ~400ms cold tsx spawn)
      const compileStart = Date.now();
      try {
        const built = await esbuild.build({
          entryPoints: [entryAbs],
          bundle: true,
          platform: 'node',
          format: 'cjs',
          target: 'node20',
          write: false,
          logLevel: 'silent',
        });
        const compileMs = Date.now() - compileStart;
        const jsCode = built.outputFiles[0]?.text ?? '';
        tsBundleCache.set(sourceHash, jsCode);

        const bundlePath = path.join(tmpDir, '__licode_bundle.cjs');
        fs.writeFileSync(bundlePath, jsCode, 'utf8');
        const res = await runProcess('node', [bundlePath], tmpDir, stdinText);
        return {
          ...res,
          durationMs: Date.now() - start,
          compileMs,
          cacheHit: false,
          runtime: 'native',
          runtimeLabel: 'TypeScript (esbuild)',
        };
      } catch (buildErr) {
        const compileMs = Date.now() - compileStart;
        const message =
          buildErr instanceof Error ? buildErr.message : 'TypeScript compilation failed.';
        return {
          stdout: '',
          stderr: message,
          exitCode: 1,
          durationMs: Date.now() - start,
          compileMs,
          runtime: 'native',
          runtimeLabel: 'TypeScript (esbuild)',
        };
      }
    }

    if (lang === 'bash') {
      const res = await runProcess('bash', [entryAbs], tmpDir, stdinText);
      return {
        ...res,
        durationMs: Date.now() - start,
        runtime: 'native',
        runtimeLabel: 'GNU Bash',
      };
    }

    if (lang === 'c' || lang === 'cpp') {
      const compiler = lang === 'cpp' ? 'g++' : 'gcc';
      ensureBinCacheDir();
      const cachedBinPath = path.join(BIN_CACHE_DIR, `${sourceHash.slice(0, 24)}.out`);
      const compileStart = Date.now();
      // -O0 -pipe minimizes compile latency for interactive IDE runs
      const compileArgs =
        lang === 'cpp'
          ? ['-O0', '-pipe', '-std=c++17', entryAbs, '-o', cachedBinPath]
          : ['-O0', '-pipe', entryAbs, '-o', cachedBinPath];
      const compiled = await runProcess(compiler, compileArgs, tmpDir, '');
      const compileMs = Date.now() - compileStart;
      if (compiled.exitCode !== 0) {
        return {
          stdout: compiled.stdout,
          stderr: compiled.stderr || `${compiler} compilation failed.`,
          exitCode: compiled.exitCode,
          durationMs: Date.now() - start,
          compileMs,
          runtime: 'native',
          runtimeLabel: `${compiler.toUpperCase()} Compiler`,
        };
      }
      nativeBinaryCache.set(sourceHash, cachedBinPath);
      const executed = await runProcess(cachedBinPath, [], tmpDir, stdinText);
      return {
        ...executed,
        durationMs: Date.now() - start,
        compileMs,
        cacheHit: false,
        runtime: 'native',
        runtimeLabel: `${compiler.toUpperCase()} Native Binary`,
      };
    }

    return {
      stdout: '',
      stderr: 'Unsupported runtime.',
      exitCode: 1,
      durationMs: Date.now() - start,
      runtime: 'unsupported',
      runtimeLabel: lang,
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
