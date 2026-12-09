export interface SafeJsonResult<T = Record<string, unknown>> {
  ok: boolean;
  status: number;
  contentType: string;
  data: T | null;
  error: string | null;
}

/**
 * Safely inspects a Fetch Response's status, Content-Type, and raw body text
 * before parsing JSON. Prevents "Unexpected token '<'" crashes when a proxy,
 * CDN, or SPA fallback returns HTML (e.g. "<html><head>..." or "<!DOCTYPE html>").
 */
export async function safeParseJsonResponse<T = Record<string, unknown>>(
  res: Response
): Promise<SafeJsonResult<T>> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();

  let rawText = '';
  try {
    rawText = await res.text();
  } catch {
    return {
      ok: false,
      status: res.status,
      contentType,
      data: null,
      error: 'Unable to read response from the server.',
    };
  }

  const trimmed = rawText.trim();
  const loweredStart = trimmed.slice(0, 64).toLowerCase();

  if (!trimmed) {
    return {
      ok: false,
      status: res.status,
      contentType,
      data: null,
      error: res.ok
        ? 'Server returned an empty response.'
        : `Request failed with HTTP ${res.status}.`,
    };
  }

  const looksLikeHtml =
    contentType.includes('text/html') ||
    loweredStart.startsWith('<!doctype') ||
    loweredStart.startsWith('<html') ||
    loweredStart.startsWith('<head') ||
    loweredStart.startsWith('<body');

  if (looksLikeHtml) {
    if (res.redirected || res.status === 302 || loweredStart.includes('302 found')) {
      return {
        ok: false,
        status: res.status,
        contentType,
        data: null,
        error:
          'Session redirect detected while reaching the API. Please refresh the page and try again.',
      };
    }
    if (res.status >= 500) {
      return {
        ok: false,
        status: res.status,
        contentType,
        data: null,
        error: `Backend server returned an HTML error page (HTTP ${res.status}). Please retry in a moment or check the backend deployment logs.`,
      };
    }
    return {
      ok: false,
      status: res.status,
      contentType,
      data: null,
      error: `API returned HTML instead of JSON (HTTP ${res.status}). Verify the backend API route or Netlify Functions configuration.`,
    };
  }

  const isJsonContentType =
    !contentType ||
    contentType.includes('application/json') ||
    contentType.includes('+json');

  if (!isJsonContentType) {
    return {
      ok: false,
      status: res.status,
      contentType,
      data: null,
      error: `Unexpected response format (${contentType || 'unknown'}, HTTP ${res.status}).`,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return {
      ok: false,
      status: res.status,
      contentType,
      data: null,
      error: `Server returned malformed JSON (HTTP ${res.status}).`,
    };
  }

  if (!res.ok) {
    const serverError =
      parsed &&
      typeof parsed === 'object' &&
      'error' in parsed &&
      typeof (parsed as { error?: unknown }).error === 'string'
        ? (parsed as { error: string }).error
        : `Request failed with HTTP ${res.status}.`;
    return {
      ok: false,
      status: res.status,
      contentType,
      data: parsed as T,
      error: serverError,
    };
  }

  return {
    ok: true,
    status: res.status,
    contentType,
    data: parsed as T,
    error: null,
  };
}
