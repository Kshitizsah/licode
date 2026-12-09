export function normalizeBaseUrl(raw?: string | null): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  return trimmed.replace(/\/+$/, '');
}

function getConfiguredApiBase(): string {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  return normalizeBaseUrl(env?.VITE_API_BASE_URL);
}

function getConfiguredWsUrl(): string {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  return normalizeBaseUrl(env?.VITE_WS_URL);
}

/**
 * Resolves a relative API path (e.g. "/api/repos") against VITE_API_BASE_URL
 * when the frontend is hosted separately (e.g. Netlify -> Cloud Run/Render).
 * Leaves paths relative when running same-origin.
 */
export function resolveApiUrl(path: string, baseOverride?: string): string {
  const base = baseOverride !== undefined ? normalizeBaseUrl(baseOverride) : getConfiguredApiBase();
  if (!base) return path;
  if (/^https?:\/\//i.test(path)) return path;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${base}${normalizedPath}`;
}

/**
 * Resolves the WebSocket URL for collaboration rooms and live interactive terminal runs.
 * Priority: VITE_WS_URL -> derived from VITE_API_BASE_URL -> same-origin window.location.
 */
export function resolveWsUrl(
  wsPath = '/ws',
  options?: {
    wsUrl?: string;
    apiBaseUrl?: string;
    pageProtocol?: string;
    pageHost?: string;
  }
): string {
  const normalizedPath = wsPath.startsWith('/') ? wsPath : `/${wsPath}`;

  const explicitWs =
    options?.wsUrl !== undefined ? normalizeBaseUrl(options.wsUrl) : getConfiguredWsUrl();
  if (explicitWs) {
    if (explicitWs.endsWith(normalizedPath)) return explicitWs;
    return `${explicitWs}${normalizedPath}`;
  }

  const apiBase =
    options?.apiBaseUrl !== undefined ? normalizeBaseUrl(options.apiBaseUrl) : getConfiguredApiBase();
  if (apiBase) {
    if (apiBase.startsWith('https://')) {
      return `wss://${apiBase.slice('https://'.length)}${normalizedPath}`;
    }
    if (apiBase.startsWith('http://')) {
      return `ws://${apiBase.slice('http://'.length)}${normalizedPath}`;
    }
  }

  const protocol =
    options?.pageProtocol ??
    (typeof window !== 'undefined' ? window.location.protocol : 'http:');
  const host =
    options?.pageHost ??
    (typeof window !== 'undefined' ? window.location.host : 'localhost:3000');
  const wsProto = protocol === 'https:' ? 'wss:' : 'ws:';
  return `${wsProto}//${host}${normalizedPath}`;
}

/**
 * Checks whether an OAuth popup postMessage origin is trusted (same origin,
 * Cloud Run, localhost, or the configured VITE_API_BASE_URL backend origin).
 */
export function isAllowedOAuthOrigin(
  origin: string,
  pageOrigin: string,
  apiBaseUrl?: string
): boolean {
  if (!origin) return false;
  if (origin === pageOrigin) return true;
  if (origin.endsWith('.run.app') || origin.includes('localhost')) return true;

  const base = apiBaseUrl !== undefined ? normalizeBaseUrl(apiBaseUrl) : getConfiguredApiBase();
  if (base) {
    try {
      if (new URL(base).origin === origin) return true;
    } catch {
      // Ignore malformed env URL
    }
  }
  return false;
}

let fetchWrapped = false;

/**
 * Installs a lightweight global fetch interceptor once at app boot so every
 * relative `/api/*` request automatically routes to `VITE_API_BASE_URL` when
 * the static SPA is deployed on Netlify separately from the Node.js backend.
 */
export function installApiFetchBase(): void {
  if (fetchWrapped || typeof window === 'undefined' || typeof window.fetch !== 'function') {
    return;
  }
  const base = getConfiguredApiBase();
  if (!base) return;

  fetchWrapped = true;
  const nativeFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    if (typeof input === 'string' && input.startsWith('/api/')) {
      return nativeFetch(resolveApiUrl(input, base), init);
    }
    if (input instanceof Request) {
      const url = new URL(input.url);
      if (url.origin === window.location.origin && url.pathname.startsWith('/api/')) {
        const rewritten = `${base}${url.pathname}${url.search}`;
        return nativeFetch(new Request(rewritten, input), init);
      }
    }
    return nativeFetch(input, init);
  };
}
