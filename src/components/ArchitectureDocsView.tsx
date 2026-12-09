import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Copy,
  Database,
  GitBranch,
  Play,
  Server,
} from 'lucide-react';
import { toast } from 'sonner';

type DocSection = 'architecture' | 'schema' | 'api' | 'cicd';

interface ApiEndpointDoc {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'WS';
  path: string;
  auth: string;
  purpose: string;
  testable?: boolean;
}

const API_ENDPOINTS: ApiEndpointDoc[] = [
  { method: 'GET', path: '/api/health', auth: 'Public', purpose: 'Service liveness, uptime, and SQLite row counts', testable: true },
  { method: 'GET', path: '/api/auth/status', auth: 'Public', purpose: 'Admin bootstrap state, OAuth callback URLs, current session', testable: true },
  { method: 'POST', path: '/api/auth/claim-admin', auth: 'Bootstrap', purpose: 'One-time creation of initial Workspace Admin account' },
  { method: 'POST', path: '/api/auth/register', auth: 'Public', purpose: 'Register developer account with scrypt password hashing' },
  { method: 'POST', path: '/api/auth/login', auth: 'Public', purpose: 'Authenticate and issue signed HMAC-SHA256 Bearer token' },
  { method: 'GET', path: '/api/auth/oauth/:provider/url', auth: 'Public', purpose: 'Generate GitHub or Jira OAuth 2.0 popup authorization URL' },
  { method: 'POST', path: '/api/analyze', auth: 'Optional Bearer', purpose: 'Server-side Gemini AI syntax/logic debugger, auto-fix & unit test generator' },
  { method: 'POST', path: '/api/execute', auth: 'Public Sandbox', purpose: 'Hardened ephemeral native execution (Python, TS, JS, C, C++, Bash, SQL) + Cloud Sandbox' },
  { method: 'POST', path: '/api/codex', auth: 'Public Workspace', purpose: 'Codex IDE Agent for prompt-driven refactoring, error fixing, and file generation' },
  { method: 'GET', path: '/api/repos/:id/files', auth: 'Public / RBAC', purpose: 'Fetch nested workspace folder & file tree persisted in SQLite' },
  { method: 'POST', path: '/api/repos/:id/files', auth: 'Public / RBAC', purpose: 'Create new files or folders inside a repository workspace' },
  { method: 'GET', path: '/api/repos', auth: 'RBAC Filtered', purpose: 'List visible repositories with computed per-user ACL flags', testable: true },
  { method: 'POST', path: '/api/repos', auth: 'Bearer', purpose: 'Create collaborative repository and assign creator as Repo Admin' },
  { method: 'POST', path: '/api/repos/:id/members', auth: 'Repo Admin/Maintainer', purpose: 'Assign granular repository role (admin, maintainer, developer, viewer)' },
  { method: 'GET', path: '/api/dashboard', auth: 'Public', purpose: 'Aggregated health score, language metrics, recent runs, deployments', testable: true },
  { method: 'POST', path: '/api/deployments', auth: 'Optional Bearer', purpose: 'Trigger CI/CD deployment record for production/staging/preview' },
  { method: 'GET', path: '/api/plugins', auth: 'Public', purpose: 'List built-in security/linter plugins and custom regex rule scripts', testable: true },
  { method: 'POST', path: '/api/integrations/github/import', auth: 'Public', purpose: 'SSRF-validated fetch of public GitHub file directly into editor' },
  { method: 'GET', path: '/api/logs', auth: 'Public', purpose: 'Structured JSON application logs with secret redaction', testable: true },
  { method: 'WS', path: '/ws', auth: 'Room Isolated', purpose: 'Real-time multi-user code edits, language sync, and cursor line presence' },
];

const DOCKERFILE_SNIPPET = `FROM node:22-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run lint && npm test && npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/package*.json ./
RUN npm ci --omit=dev
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server.ts ./server.ts
COPY --from=builder /app/server ./server
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://localhost:3000/api/health || exit 1
CMD ["npx", "tsx", "server.ts"]`;

const GITHUB_ACTIONS_SNIPPET = `name: LiCode CI/CD Pipeline
on:
  push:
    branches: [main]
  pull_request:
    branches: [main]

jobs:
  verify-and-deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
      - run: npm ci
      - name: TypeScript Strict Check
        run: npm run lint
      - name: Unit Tests (node:test)
        run: npm test
      - name: Production Bundle
        run: npm run build
      - name: Deploy to Cloud Run
        if: github.ref == 'refs/heads/main'
        uses: google-github-actions/deploy-cloudrun@v2
        with:
          service: licode-platform
          region: us-central1
          source: .`;

export function ArchitectureDocsView() {
  const [section, setSection] = useState<DocSection>('architecture');
  const [schemaSql, setSchemaSql] = useState<string>('Loading live schema...');
  const [liveResponse, setLiveResponse] = useState<{ endpoint: string; status: number; body: string } | null>(null);
  const [testingPath, setTestingPath] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/docs/schema')
      .then((r) => r.json())
      .then((d) => setSchemaSql(d.ddl || ''))
      .catch(() => setSchemaSql('-- Unable to load schema'));
  }, []);

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${label} copied.`);
    } catch {
      toast.error('Clipboard unavailable.');
    }
  };

  const handleTryEndpoint = async (endpointPath: string) => {
    setTestingPath(endpointPath);
    try {
      const res = await fetch(endpointPath);
      const data = await res.json();
      setLiveResponse({
        endpoint: endpointPath,
        status: res.status,
        body: JSON.stringify(data, null, 2),
      });
    } catch (err) {
      setLiveResponse({
        endpoint: endpointPath,
        status: 500,
        body: JSON.stringify({ error: err instanceof Error ? err.message : 'Request failed' }, null, 2),
      });
    } finally {
      setTestingPath(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-white">
            System Architecture, Schema &amp; Deployment Blueprint
          </h1>
          <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
            Complete full-stack reference for LiCode: data flow, normalized SQL schema, live API playground, and CI/CD pipelines.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-200/70 dark:bg-[#111827] p-1 border border-slate-200 dark:border-slate-800">
          {(
            [
              { id: 'architecture', label: 'Architecture & Flow' },
              { id: 'schema', label: 'Database Schema' },
              { id: 'api', label: 'API Reference' },
              { id: 'cicd', label: 'CI/CD & Cloud Deploy' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                section === item.id
                  ? 'bg-white dark:bg-blue-600 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {section === 'architecture' && (
        <div className="space-y-5">
          {/* Interactive SVG System Architecture & Data Flow Diagram */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5">
            <div className="flex items-center gap-2 mb-4">
              <Server className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                End-to-End System Architecture &amp; Real-Time Data Flow
              </h2>
            </div>

            <div className="overflow-x-auto">
              <svg
                viewBox="0 0 980 280"
                className="w-full min-w-[720px] h-auto"
                role="img"
                aria-label="LiCode system architecture diagram showing React frontend, Node.js Express and WebSocket server, SQLite database, Gemini AI engine, and GitHub/Jira OAuth"
              >
                <defs>
                  <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                    <path d="M 0 1 L 10 5 L 0 9 z" fill="#3b82f6" />
                  </marker>
                </defs>

                {/* Frontend Box */}
                <rect x="20" y="65" width="200" height="150" rx="10" className="fill-slate-100 dark:fill-[#0D1424] stroke-slate-300 dark:stroke-slate-700" strokeWidth="1.5" />
                <text x="120" y="96" textAnchor="middle" className="fill-slate-900 dark:fill-white text-[13px] font-semibold">React 19 + Vite Client</text>
                <text x="120" y="122" textAnchor="middle" className="fill-slate-600 dark:fill-slate-400 text-[11px]">Prism Syntax Editor</text>
                <text x="120" y="142" textAnchor="middle" className="fill-slate-600 dark:fill-slate-400 text-[11px]">Live Plugin Linter</text>
                <text x="120" y="162" textAnchor="middle" className="fill-slate-600 dark:fill-slate-400 text-[11px]">WebSocket Room Client</text>
                <text x="120" y="182" textAnchor="middle" className="fill-slate-600 dark:fill-slate-400 text-[11px]">Health &amp; RBAC Console</text>

                {/* Arrow 1 */}
                <line x1="220" y1="120" x2="295" y2="120" stroke="#3b82f6" strokeWidth="2" markerEnd="url(#arrow)" />
                <text x="257" y="110" textAnchor="middle" className="fill-blue-600 dark:fill-blue-400 text-[10px] font-mono">REST / Bearer</text>
                <line x1="295" y1="160" x2="220" y2="160" stroke="#10b981" strokeWidth="2" markerEnd="url(#arrow)" />
                <text x="257" y="177" textAnchor="middle" className="fill-emerald-600 dark:fill-emerald-400 text-[10px] font-mono">WS /ws Sync</text>

                {/* Node Backend Box */}
                <rect x="300" y="45" width="240" height="190" rx="10" className="fill-blue-50/70 dark:fill-blue-950/30 stroke-blue-400 dark:stroke-blue-700" strokeWidth="1.5" />
                <text x="420" y="76" textAnchor="middle" className="fill-slate-900 dark:fill-white text-[13px] font-semibold">Node.js + Express + WS</text>
                <text x="420" y="102" textAnchor="middle" className="fill-slate-600 dark:fill-slate-300 text-[11px]">Scrypt Auth &amp; HMAC Tokens</text>
                <text x="420" y="122" textAnchor="middle" className="fill-slate-600 dark:fill-slate-300 text-[11px]">Granular Repository RBAC</text>
                <text x="420" y="142" textAnchor="middle" className="fill-slate-600 dark:fill-slate-300 text-[11px]">Room State &amp; Cursor Sync</text>
                <text x="420" y="162" textAnchor="middle" className="fill-slate-600 dark:fill-slate-300 text-[11px]">SSRF-Safe GitHub Importer</text>
                <text x="420" y="182" textAnchor="middle" className="fill-slate-600 dark:fill-slate-300 text-[11px]">Structured JSON Logger</text>
                <text x="420" y="206" textAnchor="middle" className="fill-blue-700 dark:fill-blue-400 text-[10px] font-mono">Port 3000 Single Origin</text>

                {/* Arrows to Downstream */}
                <line x1="540" y1="80" x2="640" y2="55" stroke="#3b82f6" strokeWidth="2" markerEnd="url(#arrow)" />
                <line x1="540" y1="140" x2="640" y2="140" stroke="#3b82f6" strokeWidth="2" markerEnd="url(#arrow)" />
                <line x1="540" y1="200" x2="640" y2="225" stroke="#3b82f6" strokeWidth="2" markerEnd="url(#arrow)" />

                {/* Gemini AI Engine */}
                <rect x="645" y="15" width="310" height="72" rx="10" className="fill-slate-100 dark:fill-[#0D1424] stroke-slate-300 dark:stroke-slate-700" strokeWidth="1.5" />
                <text x="800" y="42" textAnchor="middle" className="fill-slate-900 dark:fill-white text-[12px] font-semibold">AI Code Analysis &amp; Correction Engine</text>
                <text x="800" y="64" textAnchor="middle" className="fill-slate-600 dark:fill-slate-400 text-[11px]">Structured JSON Diagnostics, Fixes &amp; Test Cases</text>

                {/* SQLite WAL */}
                <rect x="645" y="104" width="310" height="72" rx="10" className="fill-slate-100 dark:fill-[#0D1424] stroke-slate-300 dark:stroke-slate-700" strokeWidth="1.5" />
                <text x="800" y="131" textAnchor="middle" className="fill-slate-900 dark:fill-white text-[12px] font-semibold">SQLite WAL Persistence (PostgreSQL-Ready)</text>
                <text x="800" y="153" textAnchor="middle" className="fill-slate-600 dark:fill-slate-400 text-[11px]">users · repos · members · runs · deployments</text>

                {/* OAuth & External Integrations */}
                <rect x="645" y="193" width="310" height="72" rx="10" className="fill-slate-100 dark:fill-[#0D1424] stroke-slate-300 dark:stroke-slate-700" strokeWidth="1.5" />
                <text x="800" y="220" textAnchor="middle" className="fill-slate-900 dark:fill-white text-[12px] font-semibold">External Workflow Integrations</text>
                <text x="800" y="242" textAnchor="middle" className="fill-slate-600 dark:fill-slate-400 text-[11px]">GitHub OAuth + REST Import · Jira Cloud OAuth 2.0 (3LO)</text>
              </svg>
            </div>
          </section>

          {/* Competitive Platform Benchmark */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Platform Capability Benchmark
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0D1424] text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Capability</th>
                    <th className="px-4 py-2.5 font-medium text-blue-600 dark:text-blue-400">LiCode</th>
                    <th className="px-4 py-2.5 font-medium">Replit</th>
                    <th className="px-4 py-2.5 font-medium">GitHub Codespaces</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
                  <tr>
                    <td className="px-4 py-3 font-medium">Structured AI Error + One-Click Diff Fix</td>
                    <td className="px-4 py-3 text-emerald-700 dark:text-emerald-400 font-medium">Built-in (Line + Explanation + Tests)</td>
                    <td className="px-4 py-3">Chat-oriented assistant</td>
                    <td className="px-4 py-3">Requires paid Copilot extension</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-3 font-medium">Real-Time WebSocket Room Sync</td>
                    <td className="px-4 py-3 text-emerald-700 dark:text-emerald-400 font-medium">Native room sync + cursor gutter</td>
                    <td className="px-4 py-3">Native multiplayer</td>
                    <td className="px-4 py-3">Via Live Share extension</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-3 font-medium">Custom Declarative Security &amp; Lint Plugins</td>
                    <td className="px-4 py-3 text-emerald-700 dark:text-emerald-400 font-medium">Instant regex rule engine (safe, no eval)</td>
                    <td className="px-4 py-3">Language server configs</td>
                    <td className="px-4 py-3">VS Code extensions</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-3 font-medium">Integrated Project Health &amp; CI/CD Telemetry</td>
                    <td className="px-4 py-3 text-emerald-700 dark:text-emerald-400 font-medium">Unified dashboard + GitHub/Jira hooks</td>
                    <td className="px-4 py-3">Deployment logs only</td>
                    <td className="px-4 py-3">Separate GitHub Actions tab</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {section === 'schema' && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <Database className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Relational Database Schema (7 Normalized Tables)
              </h2>
            </div>
            <button
              type="button"
              onClick={() => handleCopy(schemaSql, 'Database SQL DDL')}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-300 dark:border-slate-700 px-3 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>Copy SQL DDL</span>
            </button>
          </div>
          <pre className="overflow-x-auto bg-slate-50 dark:bg-[#0A0F1C] p-5 font-mono text-xs leading-6 text-slate-800 dark:text-slate-200">
            {schemaSql}
          </pre>
        </section>
      )}

      {section === 'api' && (
        <div className="space-y-5">
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                REST &amp; WebSocket API Endpoints
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0D1424] text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Method</th>
                    <th className="px-4 py-2.5 font-medium">Endpoint</th>
                    <th className="px-4 py-2.5 font-medium">Auth</th>
                    <th className="px-4 py-2.5 font-medium">Purpose</th>
                    <th className="px-4 py-2.5 font-medium text-right">Live Test</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {API_ENDPOINTS.map((ep) => (
                    <tr key={`${ep.method}-${ep.path}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="px-4 py-3 font-mono font-semibold text-blue-600 dark:text-blue-400">
                        {ep.method}
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-900 dark:text-slate-100">{ep.path}</td>
                      <td className="px-4 py-3 text-slate-500">{ep.auth}</td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{ep.purpose}</td>
                      <td className="px-4 py-3 text-right">
                        {ep.testable ? (
                          <button
                            type="button"
                            disabled={testingPath === ep.path}
                            onClick={() => handleTryEndpoint(ep.path)}
                            className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 px-2.5 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Play className="h-3 w-3" />
                            <span>{testingPath === ep.path ? 'Running...' : 'Try'}</span>
                          </button>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {liveResponse && (
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
              <div className="flex items-center justify-between px-5 py-3 border-b border-slate-200 dark:border-slate-800 text-xs">
                <span className="font-mono font-semibold text-slate-900 dark:text-white">
                  GET {liveResponse.endpoint}
                </span>
                <span className="font-mono text-emerald-600 dark:text-emerald-400">
                  HTTP {liveResponse.status}
                </span>
              </div>
              <pre className="max-h-72 overflow-auto bg-slate-50 dark:bg-[#0A0F1C] p-4 font-mono text-xs text-slate-800 dark:text-slate-200">
                {liveResponse.body}
              </pre>
            </section>
          )}
        </div>
      )}

      {section === 'cicd' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Server className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Production Multi-Stage Dockerfile
                </h2>
              </div>
              <button
                type="button"
                onClick={() => handleCopy(DOCKERFILE_SNIPPET, 'Dockerfile')}
                className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 px-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5" />
                <span>Copy</span>
              </button>
            </div>
            <pre className="overflow-x-auto bg-slate-50 dark:bg-[#0A0F1C] p-4 font-mono text-xs leading-6 text-slate-800 dark:text-slate-200">
              {DOCKERFILE_SNIPPET}
            </pre>
          </section>

          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <GitBranch className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  GitHub Actions CI/CD Workflow
                </h2>
              </div>
              <button
                type="button"
                onClick={() => handleCopy(GITHUB_ACTIONS_SNIPPET, 'GitHub Actions workflow')}
                className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 px-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5" />
                <span>Copy</span>
              </button>
            </div>
            <pre className="overflow-x-auto bg-slate-50 dark:bg-[#0A0F1C] p-4 font-mono text-xs leading-6 text-slate-800 dark:text-slate-200">
              {GITHUB_ACTIONS_SNIPPET}
            </pre>
          </section>
        </div>
      )}
    </div>
  );
}
