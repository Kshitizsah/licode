import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as esbuild from 'esbuild';
import type { ExecutionFileInput } from './codeRunner.ts';
import { isPathConfined, normalizeWorkspacePath } from './workspaceUtils.ts';

export interface InteractiveRunSession {
  sendStdin: (line: string) => void;
  sendEof: () => void;
  kill: () => void;
}

export interface InteractiveRunCallbacks {
  onReady: (runtimeLabel: string) => void;
  onStdout: (chunk: string) => void;
  onStderr: (chunk: string) => void;
  onExit: (info: {
    exitCode: number;
    durationMs: number;
    runtimeLabel: string;
    timedOut: boolean;
  }) => void;
}

const MAX_STREAM_BYTES = 64 * 1024;
const INTERACTIVE_TIMEOUT_MS = 45_000;
const HAS_STDBUF = fs.existsSync('/usr/bin/stdbuf');

function buildSandboxEnv(cwd: string): NodeJS.ProcessEnv {
  return {
    PATH: '/usr/local/bin:/usr/bin:/bin',
    HOME: cwd,
    TMPDIR: cwd,
    NODE_ENV: 'sandbox',
    PYTHONDONTWRITEBYTECODE: '1',
    PYTHONUNBUFFERED: '1',
  };
}

function compileNativeBinary(
  compiler: string,
  args: string[],
  cwd: string
): Promise<{ ok: boolean; stderr: string; exitCode: number }> {
  return new Promise((resolve) => {
    const proc = spawn(compiler, args, {
      cwd,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: buildSandboxEnv(cwd),
    });
    let stderr = '';
    const timer = setTimeout(() => proc.kill('SIGKILL'), 6000);
    proc.stderr.on('data', (d: Buffer) => {
      if (stderr.length < MAX_STREAM_BYTES) stderr += d.toString('utf8');
    });
    proc.on('error', (err) => {
      clearTimeout(timer);
      resolve({ ok: false, stderr: err.message, exitCode: 127 });
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      resolve({ ok: code === 0, stderr, exitCode: code ?? 1 });
    });
  });
}

/**
 * Starts a live, sandboxed interactive process for programs that read stdin
 * (Python input(), C scanf(), C++ cin, Node readline/stdin, Bash read).
 * Automatically flushes prompts in real time and cleans up temp directories on exit.
 */
export async function startInteractiveExecution(
  params: {
    code: string;
    language: string;
    entryPath?: string;
    workspaceFiles?: ExecutionFileInput[];
  },
  callbacks: InteractiveRunCallbacks
): Promise<InteractiveRunSession> {
  const lang = params.language.toLowerCase();
  const start = Date.now();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'licode-live-'));

  let child: ChildProcessWithoutNullStreams | null = null;
  let cleaned = false;
  let timedOut = false;
  let timeoutHandle: NodeJS.Timeout | null = null;

  const cleanupDir = () => {
    if (cleaned) return;
    cleaned = true;
    if (timeoutHandle) {
      clearTimeout(timeoutHandle);
      timeoutHandle = null;
    }
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  };

  const noopSession: InteractiveRunSession = {
    sendStdin: () => {},
    sendEof: () => {},
    kill: () => cleanupDir(),
  };

  try {
    if (Array.isArray(params.workspaceFiles)) {
      for (const file of params.workspaceFiles.slice(0, 60)) {
        const safeTarget = isPathConfined(tmpDir, file.path);
        if (!safeTarget) continue;
        fs.mkdirSync(path.dirname(safeTarget), { recursive: true });
        fs.writeFileSync(safeTarget, file.content.slice(0, 200_000), 'utf8');
      }
    }

    const defaultNames: Record<string, string> = {
      python: 'main.py',
      javascript: 'main.mjs',
      typescript: 'main.ts',
      c: 'main.c',
      cpp: 'main.cpp',
      bash: 'main.sh',
    };

    const normalizedEntry = params.entryPath ? normalizeWorkspacePath(params.entryPath) : null;
    const entryRel = normalizedEntry || defaultNames[lang] || 'main.txt';
    const entryAbs = isPathConfined(tmpDir, entryRel);
    if (!entryAbs) {
      callbacks.onStderr('Invalid entry file path.\n');
      callbacks.onExit({
        exitCode: 1,
        durationMs: Date.now() - start,
        runtimeLabel: 'Sandbox Error',
        timedOut: false,
      });
      cleanupDir();
      return noopSession;
    }

    fs.mkdirSync(path.dirname(entryAbs), { recursive: true });
    fs.writeFileSync(entryAbs, params.code, 'utf8');

    let command = '';
    let args: string[] = [];
    let runtimeLabel = lang;

    if (lang === 'python') {
      command = 'python3';
      args = ['-u', '-s', '-E', entryAbs];
      runtimeLabel = 'Python 3 (Live Interactive)';
    } else if (lang === 'javascript') {
      command = 'node';
      args = [entryAbs];
      runtimeLabel = 'Node.js (Live Interactive)';
    } else if (lang === 'typescript') {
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
        const bundlePath = path.join(tmpDir, '__licode_live.cjs');
        fs.writeFileSync(bundlePath, built.outputFiles[0]?.text ?? '', 'utf8');
        command = 'node';
        args = [bundlePath];
        runtimeLabel = 'TypeScript (Live Interactive)';
      } catch (err) {
        callbacks.onStderr(`${err instanceof Error ? err.message : 'TypeScript compilation failed.'}\n`);
        callbacks.onExit({
          exitCode: 1,
          durationMs: Date.now() - start,
          runtimeLabel: 'TypeScript (esbuild)',
          timedOut: false,
        });
        cleanupDir();
        return noopSession;
      }
    } else if (lang === 'bash') {
      command = 'bash';
      args = [entryAbs];
      runtimeLabel = 'GNU Bash (Live Interactive)';
    } else if (lang === 'c' || lang === 'cpp') {
      const compiler = lang === 'cpp' ? 'g++' : 'gcc';
      const binPath = path.join(tmpDir, 'program.out');
      const compileArgs =
        lang === 'cpp'
          ? ['-O0', '-pipe', '-std=c++17', entryAbs, '-o', binPath]
          : ['-O0', '-pipe', entryAbs, '-o', binPath];
      const compiled = await compileNativeBinary(compiler, compileArgs, tmpDir);
      if (!compiled.ok) {
        callbacks.onStderr(compiled.stderr || `${compiler} compilation failed.\n`);
        callbacks.onExit({
          exitCode: compiled.exitCode,
          durationMs: Date.now() - start,
          runtimeLabel: `${compiler.toUpperCase()} Compiler`,
          timedOut: false,
        });
        cleanupDir();
        return noopSession;
      }
      if (HAS_STDBUF) {
        command = '/usr/bin/stdbuf';
        args = ['-o0', '-e0', binPath];
      } else {
        command = binPath;
        args = [];
      }
      runtimeLabel = `${compiler.toUpperCase()} (Live Interactive)`;
    } else {
      callbacks.onStderr(`Live interactive execution is not available for "${lang}" in this container.\n`);
      callbacks.onExit({
        exitCode: 127,
        durationMs: Date.now() - start,
        runtimeLabel: lang,
        timedOut: false,
      });
      cleanupDir();
      return noopSession;
    }

    callbacks.onReady(runtimeLabel);

    child = spawn(command, args, {
      cwd: tmpDir,
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: buildSandboxEnv(tmpDir),
    });

    let stdoutBytes = 0;
    let stderrBytes = 0;

    timeoutHandle = setTimeout(() => {
      timedOut = true;
      child?.kill('SIGKILL');
    }, INTERACTIVE_TIMEOUT_MS);

    child.stdout.on('data', (chunk: Buffer) => {
      if (stdoutBytes >= MAX_STREAM_BYTES) return;
      const text = chunk.toString('utf8');
      stdoutBytes += text.length;
      callbacks.onStdout(text);
    });

    child.stderr.on('data', (chunk: Buffer) => {
      if (stderrBytes >= MAX_STREAM_BYTES) return;
      const text = chunk.toString('utf8');
      stderrBytes += text.length;
      callbacks.onStderr(text);
    });

    child.on('error', (err) => {
      callbacks.onStderr(`${err.message}\n`);
      callbacks.onExit({
        exitCode: 127,
        durationMs: Date.now() - start,
        runtimeLabel,
        timedOut: false,
      });
      cleanupDir();
    });

    child.on('close', (code) => {
      if (timedOut) {
        callbacks.onStderr(`\nExecution timed out after ${INTERACTIVE_TIMEOUT_MS / 1000}s waiting for input.\n`);
      }
      callbacks.onExit({
        exitCode: timedOut ? 124 : code ?? 1,
        durationMs: Date.now() - start,
        runtimeLabel,
        timedOut,
      });
      cleanupDir();
    });

    return {
      sendStdin: (line: string) => {
        if (!child || child.killed || child.stdin.destroyed) return;
        const safeLine = line.slice(0, 4096);
        child.stdin.write(`${safeLine}\n`);
      },
      sendEof: () => {
        if (!child || child.killed || child.stdin.destroyed) return;
        child.stdin.end();
      },
      kill: () => {
        if (child && !child.killed) {
          child.kill('SIGKILL');
        }
        cleanupDir();
      },
    };
  } catch (err) {
    callbacks.onStderr(`${err instanceof Error ? err.message : 'Unable to start interactive process.'}\n`);
    callbacks.onExit({
      exitCode: 1,
      durationMs: Date.now() - start,
      runtimeLabel: 'Sandbox Error',
      timedOut: false,
    });
    cleanupDir();
    return noopSession;
  }
}
