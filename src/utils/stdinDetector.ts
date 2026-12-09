export interface StdinDetectionResult {
  needsInput: boolean;
  reasons: string[];
  supportsLiveInteractive: boolean;
}

const LIVE_INTERACTIVE_LANGUAGES = new Set([
  'python',
  'javascript',
  'typescript',
  'c',
  'cpp',
  'bash',
]);

/**
 * Strips single-line and block comments in O(n) single pass so commented-out
 * examples like `# name = input()` or `// scanf("%d", &n)` do not falsely
 * trigger manual input detection.
 */
export function stripCommentsForStdinScan(code: string, language: string): string {
  const lang = language.toLowerCase();
  const isHashComment = lang === 'python' || lang === 'bash' || lang === 'ruby';
  const isSqlComment = lang === 'sql';

  let out = '';
  let i = 0;
  const n = code.length;
  let inSingle = false;
  let inDouble = false;
  let inBacktick = false;

  while (i < n) {
    const ch = code[i];
    const next = i + 1 < n ? code[i + 1] : '';

    // Preserve string literals as empty quotes so we don't confuse quotes with comments
    if (inSingle) {
      if (ch === '\\' && i + 1 < n) {
        i += 2;
        continue;
      }
      if (ch === "'") inSingle = false;
      i += 1;
      continue;
    }
    if (inDouble) {
      if (ch === '\\' && i + 1 < n) {
        i += 2;
        continue;
      }
      if (ch === '"') inDouble = false;
      i += 1;
      continue;
    }
    if (inBacktick) {
      if (ch === '\\' && i + 1 < n) {
        i += 2;
        continue;
      }
      if (ch === '`') inBacktick = false;
      i += 1;
      continue;
    }

    if (isHashComment && ch === '#') {
      while (i < n && code[i] !== '\n') i += 1;
      continue;
    }
    if (isSqlComment && ch === '-' && next === '-') {
      while (i < n && code[i] !== '\n') i += 1;
      continue;
    }
    if (!isHashComment && !isSqlComment && ch === '/' && next === '/') {
      while (i < n && code[i] !== '\n') i += 1;
      continue;
    }
    if (!isHashComment && ch === '/' && next === '*') {
      i += 2;
      while (i + 1 < n && !(code[i] === '*' && code[i + 1] === '/')) i += 1;
      i = Math.min(n, i + 2);
      out += ' ';
      continue;
    }

    if (ch === "'") {
      inSingle = true;
      out += "''";
      i += 1;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      out += '""';
      i += 1;
      continue;
    }
    if (ch === '`' && (lang === 'javascript' || lang === 'typescript' || lang === 'go')) {
      inBacktick = true;
      out += '``';
      i += 1;
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
}

const LANGUAGE_INPUT_PATTERNS: Record<string, Array<{ regex: RegExp; label: string }>> = {
  python: [
    { regex: /(?:^|[^.\w])input\s*\(/m, label: 'input()' },
    { regex: /\bsys\.stdin\b/, label: 'sys.stdin' },
    { regex: /\bfileinput\.input\s*\(/, label: 'fileinput.input()' },
  ],
  javascript: [
    { regex: /\bprocess\.stdin\b/, label: 'process.stdin' },
    { regex: /\breadline\.createInterface\b/, label: 'readline' },
    { regex: /\breadFileSync\s*\(\s*0\b/, label: 'readFileSync(0)' },
    { regex: /(?:^|[^.\w])prompt\s*\(/m, label: 'prompt()' },
  ],
  typescript: [
    { regex: /\bprocess\.stdin\b/, label: 'process.stdin' },
    { regex: /\breadline\.createInterface\b/, label: 'readline' },
    { regex: /\breadFileSync\s*\(\s*0\b/, label: 'readFileSync(0)' },
    { regex: /(?:^|[^.\w])prompt\s*\(/m, label: 'prompt()' },
  ],
  c: [
    { regex: /\bscanf\s*\(/, label: 'scanf()' },
    { regex: /\bgetchar\s*\(/, label: 'getchar()' },
    { regex: /\bfgets\s*\([^)]*\bstdin\b/, label: 'fgets(stdin)' },
    { regex: /\bgetline\s*\([^)]*\bstdin\b/, label: 'getline(stdin)' },
  ],
  cpp: [
    { regex: /\b(?:std::)?cin\s*>>/, label: 'cin >>' },
    { regex: /\b(?:std::)?getline\s*\(\s*(?:std::)?cin\b/, label: 'getline(cin)' },
    { regex: /\bscanf\s*\(/, label: 'scanf()' },
    { regex: /\bgetchar\s*\(/, label: 'getchar()' },
  ],
  bash: [
    { regex: /(?:^|[;&|]\s*)read(?:\s+-[a-zA-Z0-9]+|\s+[a-zA-Z_])/m, label: 'read' },
  ],
  go: [
    { regex: /\bfmt\.Scan(?:f|ln)?\s*\(/, label: 'fmt.Scan()' },
    { regex: /\bos\.Stdin\b/, label: 'os.Stdin' },
  ],
  java: [
    { regex: /\bScanner\s*\(\s*System\.in\b/, label: 'Scanner(System.in)' },
    { regex: /\bSystem\.in\b/, label: 'System.in' },
  ],
  rust: [
    { regex: /\bstdin\s*\(\s*\)/, label: 'io::stdin()' },
    { regex: /\bread_line\s*\(/, label: 'read_line()' },
  ],
  csharp: [
    { regex: /\bConsole\.Read(?:Line|Key)?\s*\(/, label: 'Console.ReadLine()' },
  ],
  php: [
    { regex: /\b(?:fgets|fread)\s*\(\s*STDIN\b/, label: 'STDIN' },
    { regex: /\breadline\s*\(/, label: 'readline()' },
  ],
  ruby: [
    { regex: /(?:^|[^.\w])gets\b/m, label: 'gets' },
    { regex: /\bSTDIN\b/, label: 'STDIN' },
  ],
};

/**
 * Inspects source code to determine whether the program expects manual stdin input.
 * Returns false for programs that produce output without reading stdin.
 */
export function detectProgramNeedsInput(code: string, language: string): StdinDetectionResult {
  const lang = language.toLowerCase();
  const supportsLiveInteractive = LIVE_INTERACTIVE_LANGUAGES.has(lang);

  if (!code || !code.trim()) {
    return { needsInput: false, reasons: [], supportsLiveInteractive };
  }

  const patterns = LANGUAGE_INPUT_PATTERNS[lang];
  if (!patterns || patterns.length === 0) {
    return { needsInput: false, reasons: [], supportsLiveInteractive };
  }

  const sanitized = stripCommentsForStdinScan(code, lang);
  const reasons: string[] = [];

  for (const { regex, label } of patterns) {
    if (regex.test(sanitized)) {
      reasons.push(label);
    }
  }

  return {
    needsInput: reasons.length > 0,
    reasons,
    supportsLiveInteractive,
  };
}

/**
 * Detects whether a runtime error message indicates the program tried to read
 * from stdin when EOF was reached (e.g., an imported helper called input()).
 */
export function isStdinEofError(stderr: string): boolean {
  if (!stderr) return false;
  return (
    /EOFError:\s*EOF when reading a line/i.test(stderr) ||
    /NoSuchElementException/i.test(stderr) ||
    /unexpected EOF/i.test(stderr) ||
    /end of file/i.test(stderr)
  );
}
