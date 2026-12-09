import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { writeLog } from './logger.ts';
import { applyLinePatches, hashKey, LruCache, type LinePatch } from './perfEngine.ts';

export interface CodeIssue {
  line: number;
  column?: number;
  severity: 'error' | 'warning' | 'info';
  category: 'Syntax' | 'Logic' | 'Security' | 'Performance' | 'Style';
  message: string;
  explanation: string;
  suggestion: string;
}

export interface TestSuggestion {
  name: string;
  input: string;
  expectedOutput: string;
  rationale: string;
}

export interface CodeAnalysisResult {
  language: string;
  hasErrors: boolean;
  issues: CodeIssue[];
  correctedCode: string;
  correctionsSummary: string;
  optimizations: string[];
  testCases: TestSuggestion[];
  complexityScore: string;
  modelUsed: string;
  cacheHit?: boolean;
  patchCount?: number;
}

// Fastest zero-thinking model from @google/genai model catalog for near-instant IDE latency
const FAST_MODEL = 'gemini-3.1-flash-lite';

// Strict O(1) content-addressed LRU caches for instant repeat analysis & cloud sandbox runs
const analysisCache = new LruCache<string, CodeAnalysisResult>(128);
const sandboxCache = new LruCache<string, { stdout: string; stderr: string; exitCode: number }>(128);

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('API_KEY') || msg.includes('PERMISSION_DENIED') || msg.includes('400')) {
        throw err;
      }
      if (attempt < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, 350 * Math.pow(2, attempt)));
      }
    }
  }
  throw lastError;
}

function addLineNumbers(code: string): string {
  const lines = code.replace(/\r\n/g, '\n').split('\n');
  const out = new Array<string>(lines.length);
  for (let i = 0; i < lines.length; i++) {
    out[i] = `${i + 1}|${lines[i]}`;
  }
  return out.join('\n');
}

export async function analyzeAndCorrectCode(params: {
  code: string;
  language: string;
  enabledPlugins?: string[];
  requestId?: string;
}): Promise<CodeAnalysisResult> {
  const pluginKey = (params.enabledPlugins ?? []).slice().sort().join(',');
  const cacheKey = hashKey('analyze-v2', params.language, pluginKey, params.code);

  // O(1) cache hit returns in < 1ms
  const cached = analysisCache.get(cacheKey);
  if (cached) {
    return { ...cached, cacheHit: true };
  }

  const ai = getAiClient();
  const start = Date.now();
  const pluginNote =
    params.enabledPlugins && params.enabledPlugins.length > 0
      ? `Active workspace plugins: ${params.enabledPlugins.join(', ')}.`
      : '';

  const numberedSource = addLineNumbers(params.code);

  // Line-Patch Mode: model emits ONLY minimal line-range patches instead of re-emitting
  // hundreds or thousands of unchanged lines — 10x-40x fewer output tokens on long files!
  const prompt = `Analyze this line-numbered ${params.language} file for syntax errors, runtime exceptions, logical bugs, security flaws, and algorithmic inefficiencies.
${pluginNote}

IMPORTANT SPEED RULE:
- Do NOT repeat unchanged code.
- Put ONLY the minimal 1-indexed line-range edits needed to fix errors in "edits" (empty array if code is already valid).
- Each edit replaces lines [startLine..endLine] inclusive with "replacement" (do NOT include line numbers like "12|" inside replacement).
- Keep explanations, optimizations (max 3), and testCases (max 2) crisp and concise.
- Include Big-O complexity in "complexityScore" (e.g. "O(n) time / O(1) space").

Numbered source (${params.language}):
${numberedSource}`;

  const response = await withRetry(() =>
    ai.models.generateContent({
      model: FAST_MODEL,
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        systemInstruction:
          'You are LiCode Fast Analyzer. Return exact 1-indexed line issues and minimal line-range edits only. Never invent phantom bugs when code is valid. Never include line-number prefixes in replacement text.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            hasErrors: { type: Type.BOOLEAN },
            issues: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  line: { type: Type.INTEGER },
                  severity: { type: Type.STRING, enum: ['error', 'warning', 'info'] },
                  category: { type: Type.STRING, enum: ['Syntax', 'Logic', 'Security', 'Performance', 'Style'] },
                  message: { type: Type.STRING },
                  explanation: { type: Type.STRING },
                  suggestion: { type: Type.STRING },
                },
                required: ['line', 'severity', 'category', 'message', 'explanation', 'suggestion'],
              },
            },
            edits: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  startLine: { type: Type.INTEGER },
                  endLine: { type: Type.INTEGER },
                  replacement: { type: Type.STRING },
                },
                required: ['startLine', 'endLine', 'replacement'],
              },
            },
            correctionsSummary: { type: Type.STRING },
            optimizations: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            testCases: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  input: { type: Type.STRING },
                  expectedOutput: { type: Type.STRING },
                  rationale: { type: Type.STRING },
                },
                required: ['name', 'input', 'expectedOutput', 'rationale'],
              },
            },
            complexityScore: { type: Type.STRING },
          },
          required: [
            'hasErrors',
            'issues',
            'edits',
            'correctionsSummary',
            'optimizations',
            'testCases',
            'complexityScore',
          ],
        },
      },
    })
  );

  const rawText = (response.text ?? '').trim();
  if (!rawText) {
    throw new Error('AI analysis returned an empty response.');
  }

  const parsed = JSON.parse(rawText) as {
    hasErrors: boolean;
    issues: CodeIssue[];
    edits: LinePatch[];
    correctionsSummary: string;
    optimizations: string[];
    testCases: TestSuggestion[];
    complexityScore: string;
  };

  const edits = Array.isArray(parsed.edits) ? parsed.edits : [];
  // Apply compact hunks deterministically in O(N + K log K)
  const correctedCode = edits.length > 0 ? applyLinePatches(params.code, edits) : params.code;
  const durationMs = Date.now() - start;

  writeLog('info', 'gemini', 'Completed fast patch-based code analysis', {
    requestId: params.requestId,
    durationMs,
    meta: {
      language: params.language,
      issuesFound: parsed.issues?.length ?? 0,
      patchCount: edits.length,
      model: FAST_MODEL,
    },
  });

  const result: CodeAnalysisResult = {
    language: params.language,
    hasErrors: Boolean(parsed.hasErrors || (parsed.issues && parsed.issues.length > 0)),
    issues: Array.isArray(parsed.issues) ? parsed.issues : [],
    correctedCode,
    correctionsSummary:
      typeof parsed.correctionsSummary === 'string'
        ? parsed.correctionsSummary
        : 'Analysis completed.',
    optimizations: Array.isArray(parsed.optimizations) ? parsed.optimizations : [],
    testCases: Array.isArray(parsed.testCases) ? parsed.testCases : [],
    complexityScore: typeof parsed.complexityScore === 'string' ? parsed.complexityScore : 'O(n) time',
    modelUsed: FAST_MODEL,
    cacheHit: false,
    patchCount: edits.length,
  };

  analysisCache.set(cacheKey, result);
  return result;
}

export interface CodexResponse {
  action: 'edit_file' | 'create_file' | 'explain';
  targetPath: string;
  language: string;
  summary: string;
  updatedCode: string;
  suggestedSteps: string[];
}

export async function runCodexAssistant(params: {
  prompt: string;
  activeFilePath: string;
  language: string;
  code: string;
  fileTreePaths: string[];
  lastError?: string;
  requestId?: string;
}): Promise<CodexResponse> {
  const ai = getAiClient();
  const start = Date.now();
  const lineCount = params.code.split('\n').length;
  const usePatchMode = lineCount > 60;

  const fullPrompt = `You are LiCode Codex — a fast autonomous IDE coding agent.
Active file: ${params.activeFilePath} (${params.language}, ${lineCount} lines)
Workspace files: ${params.fileTreePaths.slice(0, 30).join(', ') || params.activeFilePath}
${params.lastError ? `Latest terminal error:\n${params.lastError.slice(0, 1200)}\n` : ''}
Current file:
${usePatchMode ? addLineNumbers(params.code) : `\`\`\`${params.language}\n${params.code}\n\`\`\``}

Developer request:
${params.prompt}

Rules:
- "edit_file": ${
    usePatchMode
      ? 'Prefer returning ONLY minimal 1-indexed line patches in "edits" (and leave updatedCode empty) so long files update instantaneously.'
      : `return the complete updated code for "${params.activeFilePath}" in "updatedCode" (leave "edits" empty).`
  }
- "create_file": propose a clean relative path in "targetPath" and full runnable code in "updatedCode".
- "explain": leave "updatedCode" and "edits" empty and explain clearly in "summary".
Provide 2 concise next steps in "suggestedSteps".`;

  const response = await withRetry(() =>
    ai.models.generateContent({
      model: FAST_MODEL,
      contents: fullPrompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        systemInstruction:
          'You are LiCode Codex, an ultra-fast software engineering assistant inside a web IDE. Output clean, runnable, bug-free code with optimal time complexity.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            action: { type: Type.STRING, enum: ['edit_file', 'create_file', 'explain'] },
            targetPath: { type: Type.STRING },
            language: { type: Type.STRING },
            summary: { type: Type.STRING },
            updatedCode: { type: Type.STRING },
            edits: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  startLine: { type: Type.INTEGER },
                  endLine: { type: Type.INTEGER },
                  replacement: { type: Type.STRING },
                },
                required: ['startLine', 'endLine', 'replacement'],
              },
            },
            suggestedSteps: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: ['action', 'targetPath', 'language', 'summary', 'updatedCode', 'edits', 'suggestedSteps'],
        },
      },
    })
  );

  const rawText = (response.text ?? '').trim();
  if (!rawText) {
    throw new Error('Codex returned an empty response.');
  }
  const parsed = JSON.parse(rawText) as CodexResponse & { edits?: LinePatch[] };
  let finalCode = parsed.updatedCode ?? '';
  if (parsed.action === 'edit_file' && !finalCode.trim() && Array.isArray(parsed.edits) && parsed.edits.length > 0) {
    finalCode = applyLinePatches(params.code, parsed.edits);
  }

  writeLog('info', 'codex', 'Completed fast Codex IDE request', {
    requestId: params.requestId,
    durationMs: Date.now() - start,
    meta: { action: parsed.action, targetPath: parsed.targetPath, patchMode: usePatchMode },
  });

  return {
    action: parsed.action,
    targetPath: parsed.targetPath,
    language: parsed.language,
    summary: parsed.summary,
    updatedCode: finalCode,
    suggestedSteps: Array.isArray(parsed.suggestedSteps) ? parsed.suggestedSteps : [],
  };
}

export async function simulateCodeInCloudSandbox(params: {
  code: string;
  language: string;
  stdin?: string;
}): Promise<{ stdout: string; stderr: string; exitCode: number; cacheHit?: boolean }> {
  const key = hashKey('sandbox-v2', params.language, params.stdin ?? '', params.code);
  const cached = sandboxCache.get(key);
  if (cached) {
    return { ...cached, cacheHit: true };
  }

  const ai = getAiClient();
  const response = await withRetry(() =>
    ai.models.generateContent({
      model: FAST_MODEL,
      contents: `Act as an exact compiler and runtime evaluator for ${params.language}.
Execute the code step by step. Put compile/runtime errors in stderr (exitCode=1) or exact output in stdout (exitCode=0).
${params.stdin ? `Standard input:\n${params.stdin}\n` : ''}
Code:
\`\`\`${params.language}
${params.code}
\`\`\``,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            stdout: { type: Type.STRING },
            stderr: { type: Type.STRING },
            exitCode: { type: Type.INTEGER },
          },
          required: ['stdout', 'stderr', 'exitCode'],
        },
      },
    })
  );

  const rawText = (response.text ?? '').trim();
  const parsed = JSON.parse(rawText) as { stdout: string; stderr: string; exitCode: number };
  const result = {
    stdout: parsed.stdout ?? '',
    stderr: parsed.stderr ?? '',
    exitCode: typeof parsed.exitCode === 'number' ? parsed.exitCode : 0,
  };
  sandboxCache.set(key, result);
  return { ...result, cacheHit: false };
}

const completionCache = new LruCache<string, string>(256);

/**
 * Ultra-fast inline ghost-text autocomplete using Flash-Lite minimal thinking + O(1) LRU cache.
 */
export async function generateInlineCompletion(params: {
  prefix: string;
  suffix: string;
  language: string;
  filePath?: string;
}): Promise<{ completion: string; cacheHit: boolean }> {
  const trimmedPrefix = params.prefix.slice(-1200);
  const trimmedSuffix = params.suffix.slice(0, 400);
  const cacheKey = hashKey('ghost-v1', params.language, trimmedPrefix, trimmedSuffix);
  const cached = completionCache.get(cacheKey);
  if (cached !== undefined) {
    return { completion: cached, cacheHit: true };
  }

  const ai = getAiClient();
  const response = await ai.models.generateContent({
    model: FAST_MODEL,
    contents: `Complete the code at <CURSOR> in ${params.language} (${params.filePath || 'file'}).
Return ONLY 1 short line (or at most 2 lines) to insert directly at <CURSOR>. Do NOT repeat text before <CURSOR>. If no obvious completion exists, return empty string.

Code before <CURSOR>:
${trimmedPrefix}
<CURSOR>
Code after <CURSOR>:
${trimmedSuffix}`,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
      systemInstruction:
        'You are an ultra-fast inline IDE autocomplete engine. Return JSON with a single short "completion" string that continues seamlessly from <CURSOR>. Never wrap in markdown fences.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          completion: { type: Type.STRING },
        },
        required: ['completion'],
      },
    },
  });

  const rawText = (response.text ?? '').trim();
  const parsed = rawText ? (JSON.parse(rawText) as { completion?: string }) : {};
  const completion = typeof parsed.completion === 'string' ? parsed.completion.slice(0, 220) : '';
  completionCache.set(cacheKey, completion);
  return { completion, cacheHit: false };
}

/**
 * Flash-Lite step trace fallback for non-Python languages in Algorithm X-Ray.
 */
export async function simulateExecutionTrace(params: {
  code: string;
  language: string;
}): Promise<{
  steps: Array<{
    step: number;
    line: number;
    event: 'line' | 'call' | 'return';
    funcName: string;
    locals: Record<string, string>;
    stack: string[];
    stdout: string;
  }>;
  stdout: string;
  stderr: string;
  exitCode: number;
}> {
  const ai = getAiClient();
  const response = await withRetry(() =>
    ai.models.generateContent({
      model: FAST_MODEL,
      contents: `Trace the execution of this line-numbered ${params.language} program step by step (max 25 key steps).
Return JSON with steps (step, line, event, funcName, localsJson as JSON object string of key variables, stack array, cumulative stdout), final stdout, stderr, and exitCode.

${addLineNumbers(params.code)}`,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            steps: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  step: { type: Type.INTEGER },
                  line: { type: Type.INTEGER },
                  event: { type: Type.STRING, enum: ['line', 'call', 'return'] },
                  funcName: { type: Type.STRING },
                  localsJson: { type: Type.STRING },
                  stack: { type: Type.ARRAY, items: { type: Type.STRING } },
                  stdout: { type: Type.STRING },
                },
                required: ['step', 'line', 'event', 'funcName', 'localsJson', 'stack', 'stdout'],
              },
            },
            stdout: { type: Type.STRING },
            stderr: { type: Type.STRING },
            exitCode: { type: Type.INTEGER },
          },
          required: ['steps', 'stdout', 'stderr', 'exitCode'],
        },
      },
    })
  );

  const rawText = (response.text ?? '').trim();
  const parsed = JSON.parse(rawText) as {
    steps: Array<{
      step: number;
      line: number;
      event: 'line' | 'call' | 'return';
      funcName: string;
      localsJson: string;
      stack: string[];
      stdout: string;
    }>;
    stdout: string;
    stderr: string;
    exitCode: number;
  };

  return {
    steps: (parsed.steps ?? []).map((s, i) => {
      let locals: Record<string, string> = {};
      try {
        const obj = JSON.parse(s.localsJson || '{}');
        if (obj && typeof obj === 'object') {
          for (const [k, v] of Object.entries(obj)) {
            locals[k] = String(v);
          }
        }
      } catch {
        locals = {};
      }
      return {
        step: i + 1,
        line: s.line,
        event: s.event,
        funcName: s.funcName || 'main',
        locals,
        stack: Array.isArray(s.stack) ? s.stack : ['main'],
        stdout: s.stdout || '',
      };
    }),
    stdout: parsed.stdout || '',
    stderr: parsed.stderr || '',
    exitCode: typeof parsed.exitCode === 'number' ? parsed.exitCode : 0,
  };
}

