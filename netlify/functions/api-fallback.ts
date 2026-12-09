interface NetlifyEvent {
  httpMethod: string;
  path: string;
}

interface NetlifyResponse {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

function jsonResponse(statusCode: number, payload: Record<string, unknown>): NetlifyResponse {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
    body: JSON.stringify(payload),
  };
}

function extractSubpath(rawPath: string): string {
  const clean = (rawPath || '').split('?')[0];
  return clean
    .replace(/^\/\.netlify\/functions\/api-fallback\/?/, '')
    .replace(/^\/api\/?/, '')
    .replace(/^\/+|\/+$/g, '');
}

export const handler = async (event: NetlifyEvent): Promise<NetlifyResponse> => {
  const method = (event.httpMethod || 'GET').toUpperCase();
  const subpath = extractSubpath(event.path);

  if (method === 'OPTIONS') {
    return {
      statusCode: 204,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      },
      body: '',
    };
  }

  if (subpath === 'health' && method === 'GET') {
    return jsonResponse(200, {
      status: 'ok',
      runtime: 'netlify-functions',
      timestamp: new Date().toISOString(),
    });
  }

  if (subpath === 'dashboard' && method === 'GET') {
    return jsonResponse(200, {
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
        database: 'netlify-serverless',
        uptimeSeconds: Math.floor(process.uptime()),
        activeWsRooms: 0,
      },
    });
  }

  if (subpath === 'repos' && method === 'GET') {
    return jsonResponse(200, {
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
  }

  if (subpath === 'plugins' && method === 'GET') {
    return jsonResponse(200, { plugins: [] });
  }

  if (subpath === 'integrations' && method === 'GET') {
    return jsonResponse(200, { integrations: [] });
  }

  if (subpath === 'logs' && method === 'GET') {
    return jsonResponse(200, { logs: [] });
  }

  return jsonResponse(501, {
    error: `API route /api/${subpath} requires the full Express backend server. Set VITE_API_BASE_URL or configure the backend proxy in netlify.toml.`,
  });
};
