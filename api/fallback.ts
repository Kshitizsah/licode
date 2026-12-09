import type { IncomingMessage, ServerResponse } from 'node:http';

interface VercelRequest extends IncomingMessage {
  query?: Record<string, string | string[] | undefined>;
}

function sendJson(res: ServerResponse, statusCode: number, payload: Record<string, unknown>): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(JSON.stringify(payload));
}

function extractSubpath(req: VercelRequest): string {
  const queryRoute = req.query?.route;
  if (typeof queryRoute === 'string' && queryRoute.trim()) {
    return queryRoute.trim().replace(/^\/+|\/+$/g, '');
  }
  if (Array.isArray(queryRoute) && queryRoute.length > 0) {
    return queryRoute.join('/').replace(/^\/+|\/+$/g, '');
  }

  try {
    const parsed = new URL(req.url || '', 'http://localhost');
    const routeParam = parsed.searchParams.get('route');
    if (routeParam) {
      return routeParam.replace(/^\/+|\/+$/g, '');
    }
    return parsed.pathname.replace(/^\/api\/?/, '').replace(/^\/+|\/+$/g, '');
  } catch {
    return '';
  }
}

export default async function handler(req: VercelRequest, res: ServerResponse): Promise<void> {
  const method = (req.method || 'GET').toUpperCase();
  const subpath = extractSubpath(req);

  if (method === 'OPTIONS') {
    res.statusCode = 204;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.end();
    return;
  }

  if (subpath === 'health' && method === 'GET') {
    sendJson(res, 200, {
      status: 'ok',
      runtime: 'vercel-serverless',
      timestamp: new Date().toISOString(),
    });
    return;
  }

  if (subpath === 'dashboard' && method === 'GET') {
    sendJson(res, 200, {
      metrics: {
        totalExecutions: 0,
        passRate: 100,
        avgLatencyMs: 0,
        activeRepositories: 1,
        openVulnerabilities: 0,
        recentDeploymentsCount: 0,
      },
      languageBreakdown: [
        { language: 'python', runs: 0, avgMs: 0 },
        { language: 'javascript', runs: 0, avgMs: 0 },
      ],
      recentRuns: [],
      recentDeployments: [],
      systemHealth: {
        database: 'vercel-serverless',
        uptimeSeconds: Math.floor(process.uptime()),
        activeWsRooms: 0,
      },
    });
    return;
  }

  if (subpath === 'repos' && method === 'GET') {
    sendJson(res, 200, {
      repositories: [
        {
          id: 'repo-py-core',
          name: 'licode-starter-workspace',
          description: 'Default workspace repository',
          language: 'python',
          visibility: 'public',
          default_branch: 'main',
          github_url: null,
          owner_id: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      ],
    });
    return;
  }

  if (subpath === 'plugins' && method === 'GET') {
    sendJson(res, 200, { plugins: [] });
    return;
  }

  if (subpath === 'integrations' && method === 'GET') {
    sendJson(res, 200, { integrations: [] });
    return;
  }

  if (subpath === 'logs' && method === 'GET') {
    sendJson(res, 200, { logs: [] });
    return;
  }

  sendJson(res, 501, {
    error: `API route /api/${subpath} requires the full Express backend server. Set VITE_API_BASE_URL in Vercel Environment Variables to connect your hosted backend.`,
  });
}
