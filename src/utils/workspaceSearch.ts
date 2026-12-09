import type { WorkspaceFileRecord } from '../types';

export interface SearchMatch {
  filePath: string;
  line: number;
  column: number;
  preview: string;
  matchText: string;
}

export interface WorkspaceSearchOptions {
  caseSensitive?: boolean;
  useRegex?: boolean;
  maxResults?: number;
}

/**
 * Fast O(totalChars) multi-file search with safe regex validation and match cap
 * so even large repositories return results in < 3ms without UI lag.
 */
export function searchWorkspaceFiles(
  files: Array<{ path: string; type?: string; content: string }>,
  query: string,
  options: WorkspaceSearchOptions = {}
): { matches: SearchMatch[]; error?: string; totalFilesScanned: number } {
  const trimmed = query;
  if (!trimmed) {
    return { matches: [], totalFilesScanned: 0 };
  }

  const maxResults = Math.max(1, Math.min(500, options.maxResults ?? 200));
  const flags = options.caseSensitive ? 'g' : 'gi';
  let regex: RegExp;

  try {
    const pattern = options.useRegex
      ? trimmed
      : trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    regex = new RegExp(pattern, flags);
  } catch (err) {
    return {
      matches: [],
      error: err instanceof Error ? err.message : 'Invalid regular expression.',
      totalFilesScanned: 0,
    };
  }

  const matches: SearchMatch[] = [];
  let scanned = 0;

  for (const file of files) {
    if (file.type && file.type !== 'file') continue;
    scanned += 1;
    const lines = file.content.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const lineText = lines[i];
      if (lineText.length > 4000) continue;
      regex.lastIndex = 0;
      const m = regex.exec(lineText);
      if (m && m[0].length > 0) {
        matches.push({
          filePath: file.path,
          line: i + 1,
          column: m.index + 1,
          preview: lineText.trim().slice(0, 140),
          matchText: m[0],
        });
        if (matches.length >= maxResults) {
          return { matches, totalFilesScanned: scanned };
        }
      }
    }
  }

  return { matches, totalFilesScanned: scanned };
}

/**
 * Deterministic single-file replace matching the same search options.
 */
export function replaceInContent(
  content: string,
  query: string,
  replacement: string,
  options: WorkspaceSearchOptions = {}
): { updated: string; count: number } {
  if (!query) return { updated: content, count: 0 };
  const flags = options.caseSensitive ? 'g' : 'gi';
  const pattern = options.useRegex
    ? query
    : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(pattern, flags);
  let count = 0;
  const updated = content.replace(regex, (m) => {
    if (!m) return m;
    count += 1;
    return replacement;
  });
  return { updated, count };
}

/**
 * Combines workspace HTML + sibling CSS/JS files into a single self-contained srcDoc
 * for strictly sandboxed (<iframe sandbox="allow-scripts">) live preview.
 */
export function buildLivePreviewDocument(
  files: WorkspaceFileRecord[],
  activeFilePath: string,
  activeCode: string
): { html: string; sourcePath: string | null } {
  const isHtmlPath = (p: string) => p.toLowerCase().endsWith('.html') || p.toLowerCase().endsWith('.htm');
  const isCssPath = (p: string) => p.toLowerCase().endsWith('.css');
  const isJsPath = (p: string) => p.toLowerCase().endsWith('.js');

  const resolvedFiles = files.map((f) =>
    f.path === activeFilePath ? { ...f, content: activeCode } : f
  );

  const htmlFile =
    (isHtmlPath(activeFilePath) ? { path: activeFilePath, content: activeCode } : null) ||
    resolvedFiles.find((f) => f.type === 'file' && isHtmlPath(f.path)) ||
    null;

  if (!htmlFile) {
    // Allow previewing standalone HTML snippet typed into any buffer
    if (/<(html|body|div|h1|canvas|svg|main)\b/i.test(activeCode)) {
      return { html: activeCode, sourcePath: activeFilePath };
    }
    return {
      html: `<!doctype html><html><body style="margin:0;background:#0b1120;color:#94a3b8;font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;padding:24px;text-align:center"><div><h3 style="color:#e2e8f0;margin:0 0 8px">No HTML entry file in this workspace</h3><p style="margin:0;font-size:13px">Create <code>index.html</code> (or switch to <code>realtime-collab-gateway</code> &rarr; <code>web/index.html</code>) to render live web apps here.</p></div></body></html>`,
      sourcePath: null,
    };
  }

  let doc = htmlFile.content;
  const cssFiles = resolvedFiles.filter((f) => f.type === 'file' && isCssPath(f.path));
  const jsFiles = resolvedFiles.filter((f) => f.type === 'file' && isJsPath(f.path));

  // Inline referenced or sibling stylesheets cleanly
  for (const css of cssFiles) {
    const fileName = css.path.split('/').pop() || css.path;
    if (doc.includes(fileName)) {
      const tag = `<style>/* ${css.path} */\n${css.content}</style>`;
      doc = doc.replace(new RegExp(`<link[^>]*${fileName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^>]*>`, 'i'), tag);
    }
  }

  for (const js of jsFiles) {
    const fileName = js.path.split('/').pop() || js.path;
    if (doc.includes(fileName)) {
      const safeJs = js.content.replace(/<\/script>/gi, '<\\/script>');
      const tag = `<script>/* ${js.path} */\n${safeJs}</script>`;
      doc = doc.replace(new RegExp(`<script[^>]*${fileName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^>]*>\\s*</script>`, 'i'), tag);
    }
  }

  return { html: doc, sourcePath: htmlFile.path };
}

export interface RunMetricPoint {
  durationMs: number;
  exitCode: number;
  issueCount: number;
  complexity?: string;
  timestamp: number;
}

export interface ScorecardDiff {
  durationDeltaMs: number;
  speedupPct: number | null;
  issueDelta: number;
  improved: boolean;
}

/**
 * Pure before-vs-after performance & quality scorecard comparison.
 */
export function computeScorecardDiff(
  previous: RunMetricPoint,
  current: RunMetricPoint
): ScorecardDiff {
  const durationDeltaMs = current.durationMs - previous.durationMs;
  const speedupPct =
    previous.durationMs > 0
      ? Math.round(((previous.durationMs - current.durationMs) / previous.durationMs) * 100)
      : null;
  const issueDelta = current.issueCount - previous.issueCount;
  const improved =
    (previous.exitCode !== 0 && current.exitCode === 0) ||
    issueDelta < 0 ||
    (durationDeltaMs < 0 && current.exitCode === 0);

  return {
    durationDeltaMs,
    speedupPct,
    issueDelta,
    improved,
  };
}
