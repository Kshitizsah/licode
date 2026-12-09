import crypto from 'node:crypto';

/**
 * Strict O(1) time-complexity Least Recently Used (LRU) cache
 * backed by JavaScript Map's doubly-linked insertion order.
 */
export class LruCache<K, V> {
  private readonly capacity: number;
  private readonly map = new Map<K, V>();

  constructor(capacity = 128) {
    this.capacity = Math.max(1, capacity);
  }

  get(key: K): V | undefined {
    if (!this.map.has(key)) return undefined;
    const value = this.map.get(key)!;
    // Refresh recency in O(1)
    this.map.delete(key);
    this.map.set(key, value);
    return value;
  }

  set(key: K, value: V): void {
    if (this.map.has(key)) {
      this.map.delete(key);
    } else if (this.map.size >= this.capacity) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey !== undefined) {
        this.map.delete(oldestKey);
      }
    }
    this.map.set(key, value);
  }

  has(key: K): boolean {
    return this.map.has(key);
  }

  delete(key: K): boolean {
    return this.map.delete(key);
  }

  get size(): number {
    return this.map.size;
  }

  clear(): void {
    this.map.clear();
  }
}

/**
 * Fast content-addressed hash for O(1) cache key lookup.
 */
export function hashKey(...parts: Array<string | number | undefined | null>): string {
  const hash = crypto.createHash('sha256');
  for (const part of parts) {
    hash.update(String(part ?? ''));
    hash.update('\x00');
  }
  return hash.digest('hex');
}

export interface LinePatch {
  /** 1-indexed inclusive start line */
  startLine: number;
  /** 1-indexed inclusive end line (can be < startLine for pure insertion before startLine) */
  endLine: number;
  /** Replacement text (can span multiple lines or be empty string to delete lines) */
  replacement: string;
}

/**
 * Deterministic O(N + K log K) line-range patch applicator.
 * Applies compact AI hunks to arbitrarily long files without asking the LLM
 * to re-emit thousands of unchanged lines.
 */
export function applyLinePatches(originalCode: string, patches: LinePatch[]): string {
  if (!patches || patches.length === 0) return originalCode;

  const lines = originalCode.replace(/\r\n/g, '\n').split('\n');
  const total = lines.length;

  // Normalize and sort patches ascending by startLine, discarding invalid/overlapping ranges
  const normalized = patches
    .filter((p) => Number.isFinite(p.startLine) && Number.isFinite(p.endLine))
    .map((p) => ({
      startLine: Math.max(1, Math.min(total + 1, Math.trunc(p.startLine))),
      endLine: Math.max(0, Math.min(total, Math.trunc(p.endLine))),
      replacement: typeof p.replacement === 'string' ? p.replacement.replace(/\r\n/g, '\n') : '',
    }))
    .sort((a, b) => a.startLine - b.startLine || a.endLine - b.endLine);

  const output: string[] = [];
  let cursor = 1; // 1-indexed next original line to copy

  for (const patch of normalized) {
    if (patch.startLine < cursor) {
      // Skip overlapping hunk safely
      continue;
    }

    // Copy unchanged lines before this patch in O(gap)
    while (cursor < patch.startLine && cursor <= total) {
      output.push(lines[cursor - 1]);
      cursor += 1;
    }

    // Emit replacement lines (empty string deletes the range if endLine >= startLine)
    if (patch.replacement.length > 0) {
      const replLines = patch.replacement.split('\n');
      for (const rl of replLines) {
        output.push(rl);
      }
    } else if (patch.endLine < patch.startLine) {
      // Pure empty-line insertion
      output.push('');
    }

    if (patch.endLine >= patch.startLine) {
      cursor = patch.endLine + 1;
    }
  }

  // Copy remaining trailing lines
  while (cursor <= total) {
    output.push(lines[cursor - 1]);
    cursor += 1;
  }

  return output.join('\n');
}

export interface StaticDiagnostic {
  line: number;
  severity: 'error' | 'warning' | 'info';
  category: 'Syntax' | 'Logic' | 'Security' | 'Performance' | 'Style';
  message: string;
  explanation: string;
  suggestion: string;
}

/**
 * Single-pass O(N) local static analyzer that catches unbalanced delimiters,
 * malformed JSON, and common syntax bugs in < 1ms without waiting for network I/O.
 */
export function runInstantStaticChecks(code: string, language: string): StaticDiagnostic[] {
  const lang = language.toLowerCase();
  const diagnostics: StaticDiagnostic[] = [];

  if (lang === 'json') {
    try {
      JSON.parse(code);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid JSON syntax';
      diagnostics.push({
        line: 1,
        severity: 'error',
        category: 'Syntax',
        message: msg,
        explanation: 'JSON parser failed to parse the document structure.',
        suggestion: 'Check for trailing commas, unquoted keys, or missing closing braces.',
      });
    }
    return diagnostics;
  }

  // O(N) stack-based delimiter balance pass (ignoring string literals and single-line comments)
  const stack: Array<{ ch: string; line: number }> = [];
  const pairs: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
  const closingToOpen: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

  let line = 1;
  let inQuote: string | null = null;
  let inLineComment = false;
  let inBlockComment = false;
  const isHashCommentLang = lang === 'python' || lang === 'ruby' || lang === 'bash';

  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    const next = code[i + 1];

    if (ch === '\n') {
      line += 1;
      inLineComment = false;
      if (inQuote && inQuote !== '`') {
        inQuote = null;
      }
      continue;
    }

    if (inLineComment) continue;

    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i += 1;
      }
      continue;
    }

    if (inQuote) {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === inQuote) {
        inQuote = null;
      }
      continue;
    }

    if (isHashCommentLang && ch === '#') {
      inLineComment = true;
      continue;
    }
    if (!isHashCommentLang && ch === '/' && next === '/') {
      inLineComment = true;
      i += 1;
      continue;
    }
    if (!isHashCommentLang && ch === '/' && next === '*') {
      inBlockComment = true;
      i += 1;
      continue;
    }

    if (ch === '"' || ch === "'" || (ch === '`' && (lang === 'javascript' || lang === 'typescript' || lang === 'go'))) {
      inQuote = ch;
      continue;
    }

    if (pairs[ch]) {
      stack.push({ ch, line });
    } else if (closingToOpen[ch]) {
      const top = stack[stack.length - 1];
      if (!top || top.ch !== closingToOpen[ch]) {
        diagnostics.push({
          line,
          severity: 'error',
          category: 'Syntax',
          message: `Unexpected closing delimiter "${ch}" on line ${line}`,
          explanation: `Found "${ch}" without a matching opening "${closingToOpen[ch]}".`,
          suggestion: `Remove the extra "${ch}" or add the missing opening "${closingToOpen[ch]}".`,
        });
        if (diagnostics.length >= 12) return diagnostics;
      } else {
        stack.pop();
      }
    }
  }

  for (let k = stack.length - 1; k >= 0 && diagnostics.length < 12; k--) {
    const unclosed = stack[k];
    diagnostics.push({
      line: unclosed.line,
      severity: 'error',
      category: 'Syntax',
      message: `Unclosed "${unclosed.ch}" opened on line ${unclosed.line}`,
      explanation: `Reached end of file without closing "${pairs[unclosed.ch]}".`,
      suggestion: `Add a matching "${pairs[unclosed.ch]}" to close the block or expression.`,
    });
  }

  return diagnostics.sort((a, b) => a.line - b.line);
}
