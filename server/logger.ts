import crypto from 'node:crypto';

export type LogLevel = 'info' | 'warn' | 'error';

export interface StructuredLogEntry {
  id: string;
  timestamp: string;
  level: LogLevel;
  scope: string;
  message: string;
  requestId?: string;
  durationMs?: number;
  meta?: Record<string, string | number | boolean | null>;
}

const MAX_BUFFER = 250;
const logBuffer: StructuredLogEntry[] = [];

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordHash',
  'token',
  'authorization',
  'secret',
  'apiKey',
  'accessToken',
  'refreshToken',
  'clientSecret',
]);

function sanitizeMeta(
  meta?: Record<string, unknown>
): Record<string, string | number | boolean | null> | undefined {
  if (!meta) return undefined;
  const cleaned: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(meta)) {
    if (SENSITIVE_KEYS.has(key.toLowerCase())) {
      cleaned[key] = '[REDACTED]';
      continue;
    }
    if (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean' ||
      value === null
    ) {
      cleaned[key] = value;
    } else if (value !== undefined) {
      cleaned[key] = String(value).slice(0, 200);
    }
  }
  return cleaned;
}

export function writeLog(
  level: LogLevel,
  scope: string,
  message: string,
  options?: {
    requestId?: string;
    durationMs?: number;
    meta?: Record<string, unknown>;
  }
): StructuredLogEntry {
  const entry: StructuredLogEntry = {
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    level,
    scope,
    message,
    requestId: options?.requestId,
    durationMs: options?.durationMs,
    meta: sanitizeMeta(options?.meta),
  };

  logBuffer.unshift(entry);
  if (logBuffer.length > MAX_BUFFER) {
    logBuffer.length = MAX_BUFFER;
  }

  const line = JSON.stringify(entry);
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.log(line);
  }

  return entry;
}

export function getRecentLogs(limit = 60, level?: LogLevel): StructuredLogEntry[] {
  const safeLimit = Math.max(1, Math.min(limit, MAX_BUFFER));
  const filtered = level ? logBuffer.filter((item) => item.level === level) : logBuffer;
  return filtered.slice(0, safeLimit);
}
