import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { GlobalRole, RepoRole } from './authUtils.ts';

const DATA_DIR = process.env.LICODE_DATA_DIR?.trim()
  ? path.resolve(process.env.LICODE_DATA_DIR.trim())
  : path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'licode.sqlite');
export const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export const DATABASE_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  password_hash TEXT,
  role TEXT NOT NULL CHECK(role IN ('admin', 'developer', 'viewer')) DEFAULT 'developer',
  provider TEXT NOT NULL CHECK(provider IN ('local', 'github', 'jira')) DEFAULT 'local',
  oauth_sub TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS repositories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  description TEXT NOT NULL,
  language TEXT NOT NULL,
  visibility TEXT NOT NULL CHECK(visibility IN ('public', 'private')) DEFAULT 'public',
  default_branch TEXT NOT NULL DEFAULT 'main',
  github_repo TEXT,
  jira_project_key TEXT,
  code_content TEXT NOT NULL,
  health_score INTEGER NOT NULL DEFAULT 94,
  owner_id TEXT,
  updated_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS repo_members (
  repo_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  repo_role TEXT NOT NULL CHECK(repo_role IN ('admin', 'maintainer', 'developer', 'viewer')),
  added_at TEXT NOT NULL,
  PRIMARY KEY (repo_id, user_id),
  FOREIGN KEY (repo_id) REFERENCES repositories(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS analysis_runs (
  id TEXT PRIMARY KEY,
  repo_id TEXT,
  user_id TEXT,
  language TEXT NOT NULL,
  issues_count INTEGER NOT NULL DEFAULT 0,
  critical_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK(status IN ('clean', 'issues_found', 'fixed', 'error')),
  summary TEXT NOT NULL,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (repo_id) REFERENCES repositories(id) ON DELETE SET NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS deployments (
  id TEXT PRIMARY KEY,
  repo_id TEXT NOT NULL,
  environment TEXT NOT NULL CHECK(environment IN ('production', 'staging', 'preview')),
  branch TEXT NOT NULL,
  commit_sha TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('succeeded', 'running', 'failed', 'queued')),
  triggered_by TEXT NOT NULL,
  duration_sec INTEGER NOT NULL DEFAULT 42,
  pipeline_url TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (repo_id) REFERENCES repositories(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS plugins (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK(category IN ('linter', 'security', 'formatter', 'custom-rule')),
  description TEXT NOT NULL,
  languages TEXT NOT NULL,
  pattern TEXT,
  replacement_hint TEXT,
  severity TEXT NOT NULL CHECK(severity IN ('error', 'warning', 'info')) DEFAULT 'warning',
  enabled INTEGER NOT NULL DEFAULT 1,
  is_builtin INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS integrations (
  provider TEXT PRIMARY KEY CHECK(provider IN ('github', 'jira')),
  enabled INTEGER NOT NULL DEFAULT 0,
  connected_account TEXT,
  target_workspace TEXT,
  auto_sync_prs INTEGER NOT NULL DEFAULT 1,
  auto_create_tickets INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS repo_files (
  id TEXT PRIMARY KEY,
  repo_id TEXT NOT NULL,
  path TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('file', 'folder')),
  language TEXT,
  content TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(repo_id, path),
  FOREIGN KEY (repo_id) REFERENCES repositories(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS workspace_checkpoints (
  id TEXT PRIMARY KEY,
  repo_id TEXT NOT NULL,
  label TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  snapshot_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (repo_id) REFERENCES repositories(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS code_replays (
  id TEXT PRIMARY KEY,
  repo_id TEXT,
  title TEXT NOT NULL,
  file_path TEXT NOT NULL,
  language TEXT NOT NULL,
  frames_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
`;

db.exec(DATABASE_SCHEMA_SQL);

function seedIfEmpty(): void {
  const repoCount = (db.prepare('SELECT COUNT(*) as count FROM repositories').get() as { count: number }).count;
  const now = new Date().toISOString();

  if (repoCount === 0) {
    const repos = [
      {
        id: 'repo-py-core',
        name: 'payment-reconciler',
        slug: 'payment-reconciler',
        description: 'Automated ledger verification worker with async retry queues and Python type checks.',
        language: 'python',
        visibility: 'public',
        default_branch: 'main',
        github_repo: 'licode-org/payment-reconciler',
        jira_project_key: 'PAY',
        health_score: 92,
        code_content: `# LiCode Multi-File Python Workspace
from tax import apply_tax

def calculate_invoice(items, tax_rate=0.08):
    subtotal = sum(item["price"] * item["qty"] for item in items)
    return apply_tax(subtotal, tax_rate)

orders = [
    {"price": 49.5, "qty": 2},
    {"price": 19.0, "qty": 1},
]
total = calculate_invoice(orders)
print(f"Invoice Total: \${total:.2f}")`,
      },
      {
        id: 'repo-ts-gateway',
        name: 'realtime-collab-gateway',
        slug: 'realtime-collab-gateway',
        description: 'TypeScript API gateway handling WebSocket rooms, rate limits, and RBAC guards.',
        language: 'typescript',
        visibility: 'public',
        default_branch: 'main',
        github_repo: 'licode-org/realtime-collab-gateway',
        jira_project_key: 'CORE',
        health_score: 97,
        code_content: `import { canPublishRelease, type Collaborator } from './rbac';

const team: Collaborator[] = [
  { id: 'u1', name: 'Maya', role: 'admin' },
  { id: 'u2', name: 'Devon', role: 'viewer' },
];

for (const member of team) {
  console.log(\`\${member.name} (\${member.role}) -> publish=\${canPublishRelease(team, member.id)}\`);
}`,
      },
      {
        id: 'repo-go-scheduler',
        name: 'edge-runner-scheduler',
        slug: 'edge-runner-scheduler',
        description: 'Go worker pool coordinating regional sandbox containers and health probes.',
        language: 'go',
        visibility: 'private',
        default_branch: 'main',
        github_repo: 'licode-org/edge-runner-scheduler',
        jira_project_key: 'INFRA',
        health_score: 89,
        code_content: `package main

import (
\t"fmt"
\t"sync"
)

func dispatchJobs(jobs []string) {
\tvar wg sync.WaitGroup
\tfor _, job := range jobs {
\t\twg.Add(1)
\t\tgo func(name string) {
\t\t\tdefer wg.Done()
\t\t\tfmt.Printf("Running job: %s\\n", name)
\t\t}(job)
\t}
\twg.Wait()
}

func main() {
\tdispatchJobs([]string{"lint", "unit-test", "deploy"})
}`,
      },
    ];

    const insertRepo = db.prepare(`
      INSERT INTO repositories (
        id, name, slug, description, language, visibility, default_branch,
        github_repo, jira_project_key, code_content, health_score, owner_id, updated_at, created_at
      ) VALUES (
        @id, @name, @slug, @description, @language, @visibility, @default_branch,
        @github_repo, @jira_project_key, @code_content, @health_score, NULL, @updated_at, @created_at
      )
    `);

    for (const r of repos) {
      insertRepo.run({ ...r, updated_at: now, created_at: now });
    }
  }

  const runCount = (db.prepare('SELECT COUNT(*) as count FROM analysis_runs').get() as { count: number }).count;
  if (runCount === 0) {
    const insertRun = db.prepare(`
      INSERT INTO analysis_runs (id, repo_id, user_id, language, issues_count, critical_count, status, summary, duration_ms, created_at)
      VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?)
    `);
    const daysAgo = (d: number) => new Date(Date.now() - d * 86400_000).toISOString();
    insertRun.run(crypto.randomUUID(), 'repo-py-core', 'python', 2, 1, 'fixed', 'Resolved undefined NameError on print call and variable typo.', 640, daysAgo(5));
    insertRun.run(crypto.randomUUID(), 'repo-ts-gateway', 'typescript', 0, 0, 'clean', 'No syntax or logical defects found in RBAC guard.', 480, daysAgo(4));
    insertRun.run(crypto.randomUUID(), 'repo-go-scheduler', 'go', 1, 1, 'fixed', 'Captured loop variable in goroutine closure to avoid race condition.', 710, daysAgo(3));
    insertRun.run(crypto.randomUUID(), 'repo-py-core', 'python', 3, 1, 'fixed', 'Added missing division-by-zero guard and normalized float rounding.', 590, daysAgo(2));
    insertRun.run(crypto.randomUUID(), 'repo-ts-gateway', 'typescript', 1, 0, 'issues_found', 'Flagged unhandled promise rejection in webhook handler.', 520, daysAgo(1));
    insertRun.run(crypto.randomUUID(), 'repo-go-scheduler', 'go', 0, 0, 'clean', 'All WaitGroup increments balanced and context cancellations clean.', 450, daysAgo(0));
  }

  const depCount = (db.prepare('SELECT COUNT(*) as count FROM deployments').get() as { count: number }).count;
  if (depCount === 0) {
    const insertDep = db.prepare(`
      INSERT INTO deployments (id, repo_id, environment, branch, commit_sha, status, triggered_by, duration_sec, pipeline_url, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
    insertDep.run(crypto.randomUUID(), 'repo-ts-gateway', 'production', 'main', 'a84c19f', 'succeeded', 'GitHub Actions', 48, 'https://github.com/licode-org/realtime-collab-gateway/actions', hoursAgo(18));
    insertDep.run(crypto.randomUUID(), 'repo-py-core', 'staging', 'release/v2.4', 'c19e42b', 'succeeded', 'CI Bot', 37, 'https://github.com/licode-org/payment-reconciler/actions', hoursAgo(9));
    insertDep.run(crypto.randomUUID(), 'repo-go-scheduler', 'production', 'main', 'f02d8a1', 'failed', 'GitHub Actions', 29, 'https://github.com/licode-org/edge-runner-scheduler/actions', hoursAgo(4));
    insertDep.run(crypto.randomUUID(), 'repo-go-scheduler', 'staging', 'fix/goroutine-wg', 'e91b33c', 'succeeded', 'CI Bot', 41, 'https://github.com/licode-org/edge-runner-scheduler/actions', hoursAgo(1));
  }

  const pluginCount = (db.prepare('SELECT COUNT(*) as count FROM plugins').get() as { count: number }).count;
  if (pluginCount === 0) {
    const insertPlugin = db.prepare(`
      INSERT INTO plugins (id, name, category, description, languages, pattern, replacement_hint, severity, enabled, is_builtin, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertPlugin.run(
      'plg-sec-secrets',
      'Secret & Credential Guard',
      'security',
      'Flags hardcoded API keys, private tokens, or password literals before commit.',
      'all',
      '(api_key|secret_key|password)\\s*[:=]\\s*[\'"][^\'"]{6,}[\'"]',
      'Load sensitive credentials from environment variables via process.env or os.environ.',
      'error',
      1,
      1,
      now
    );
    insertPlugin.run(
      'plg-eval-ban',
      'Unsafe Dynamic Eval Guard',
      'security',
      'Detects eval(), exec(), or new Function() calls that introduce code injection risks.',
      'javascript,typescript,python',
      '\\b(eval|exec)\\s*\\(',
      'Replace dynamic evaluation with explicit parsers or validated dispatch maps.',
      'error',
      1,
      1,
      now
    );
    insertPlugin.run(
      'plg-todo-tracker',
      'Unresolved FIXME / TODO Tracker',
      'linter',
      'Highlights leftover TODO or FIXME markers so Jira tickets can be linked before merge.',
      'all',
      '\\b(TODO|FIXME|HACK)\\b',
      'Create a tracked Jira ticket or resolve the pending task before production deploy.',
      'info',
      1,
      1,
      now
    );
    insertPlugin.run(
      'plg-console-noise',
      'Production Debug Print Checker',
      'formatter',
      'Identifies raw console.log or fmt.Println statements that should use structured logging.',
      'javascript,typescript,go',
      '\\b(console\\.log|fmt\\.Println)\\s*\\(',
      'Switch to structured JSON logger with level and correlation metadata.',
      'warning',
      0,
      1,
      now
    );
  }

  const integrationCount = (db.prepare('SELECT COUNT(*) as count FROM integrations').get() as { count: number }).count;
  if (integrationCount === 0) {
    const insertInt = db.prepare(`
      INSERT INTO integrations (provider, enabled, connected_account, target_workspace, auto_sync_prs, auto_create_tickets, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    insertInt.run('github', 0, null, 'licode-org', 1, 0, now);
    insertInt.run('jira', 0, null, 'https://licode-team.atlassian.net', 0, 1, now);
  }

  const fileCount = (db.prepare('SELECT COUNT(*) as count FROM repo_files').get() as { count: number }).count;
  if (fileCount === 0) {
    const insertNode = db.prepare(`
      INSERT OR IGNORE INTO repo_files (id, repo_id, path, type, language, content, updated_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const seedFiles: Array<{
      repoId: string;
      path: string;
      type: 'file' | 'folder';
      language: string | null;
      content: string;
    }> = [
      // Repo 1: Python multi-file project
      { repoId: 'repo-py-core', path: 'src', type: 'folder', language: null, content: '' },
      { repoId: 'repo-py-core', path: 'tests', type: 'folder', language: null, content: '' },
      {
        repoId: 'repo-py-core',
        path: 'src/main.py',
        type: 'file',
        language: 'python',
        content: `# LiCode Multi-File Python Workspace
from tax import apply_tax

def calculate_invoice(items, tax_rate=0.08):
    subtotal = sum(item["price"] * item["qty"] for item in items)
    return apply_tax(subtotal, tax_rate)

orders = [
    {"price": 49.5, "qty": 2},
    {"price": 19.0, "qty": 1},
]
total = calculate_invoice(orders)
print(f"Invoice Total: \${total:.2f}")`,
      },
      {
        repoId: 'repo-py-core',
        path: 'src/tax.py',
        type: 'file',
        language: 'python',
        content: `def apply_tax(subtotal: float, rate: float = 0.08) -> float:
    """Return subtotal plus rounded tax amount."""
    return round(subtotal * (1 + rate), 2)`,
      },
      {
        repoId: 'repo-py-core',
        path: 'tests/test_invoice.py',
        type: 'file',
        language: 'python',
        content: `import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))
from tax import apply_tax

assert apply_tax(100.0, 0.08) == 108.0, "Expected 108.0"
assert apply_tax(0.0, 0.08) == 0.0, "Expected 0.0"
print("All Python invoice assertions passed!")`,
      },
      {
        repoId: 'repo-py-core',
        path: 'README.md',
        type: 'file',
        language: 'json',
        content: `# payment-reconciler\n\nRun \`src/main.py\` or \`tests/test_invoice.py\` directly using the Run button.`,
      },

      // Repo 2: TypeScript multi-file project
      { repoId: 'repo-ts-gateway', path: 'src', type: 'folder', language: null, content: '' },
      {
        repoId: 'repo-ts-gateway',
        path: 'src/rbac.ts',
        type: 'file',
        language: 'typescript',
        content: `export interface Collaborator {
  id: string;
  name: string;
  role: 'admin' | 'developer' | 'viewer';
}

export function canPublishRelease(users: Collaborator[], targetId: string): boolean {
  const member = users.find((u) => u.id === targetId);
  return Boolean(member && (member.role === 'admin' || member.role === 'developer'));
}`,
      },
      {
        repoId: 'repo-ts-gateway',
        path: 'src/index.ts',
        type: 'file',
        language: 'typescript',
        content: `import { canPublishRelease, type Collaborator } from './rbac';

const team: Collaborator[] = [
  { id: 'u1', name: 'Maya', role: 'admin' },
  { id: 'u2', name: 'Devon', role: 'viewer' },
];

for (const member of team) {
  console.log(\`\${member.name} (\${member.role}) -> publish=\${canPublishRelease(team, member.id)}\`);
}`,
      },
      { repoId: 'repo-ts-gateway', path: 'web', type: 'folder', language: null, content: '' },
      {
        repoId: 'repo-ts-gateway',
        path: 'web/index.html',
        type: 'file',
        language: 'javascript',
        content: `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <style>
    body { margin: 0; font-family: system-ui, sans-serif; background: #0b1120; color: #e2e8f0; display: grid; place-items: center; min-height: 100vh; }
    .card { background: #111827; border: 1px solid #1e293b; border-radius: 14px; padding: 24px 28px; max-width: 380px; width: 100%; }
    h1 { margin: 0 0 8px; font-size: 18px; }
    p { margin: 0 0 16px; color: #94a3b8; font-size: 13px; }
    button { background: #2563eb; color: #fff; border: 0; border-radius: 8px; padding: 9px 14px; font-weight: 600; cursor: pointer; }
    button:hover { background: #3b82f6; }
  </style>
</head>
<body>
  <div class="card">
    <h1>LiCode Live Web Preview</h1>
    <p>Edit HTML, CSS, or JS and watch updates render live in an isolated sandbox.</p>
    <button id="btn">Clicks: 0</button>
  </div>
  <script>
    let count = 0;
    document.getElementById('btn').addEventListener('click', (e) => {
      count += 1;
      e.target.textContent = 'Clicks: ' + count;
    });
  </script>
</body>
</html>`,
      },

      // Repo 3: Go multi-file project
      { repoId: 'repo-go-scheduler', path: 'cmd', type: 'folder', language: null, content: '' },
      {
        repoId: 'repo-go-scheduler',
        path: 'cmd/main.go',
        type: 'file',
        language: 'go',
        content: `package main

import (
\t"fmt"
\t"sync"
)

func dispatchJobs(jobs []string) {
\tvar wg sync.WaitGroup
\tfor _, job := range jobs {
\t\twg.Add(1)
\t\tgo func(name string) {
\t\t\tdefer wg.Done()
\t\t\tfmt.Printf("Running job: %s\\n", name)
\t\t}(job)
\t}
\twg.Wait()
}

func main() {
\tdispatchJobs([]string{"lint", "unit-test", "deploy"})
}`,
      },
    ];

    for (const f of seedFiles) {
      insertNode.run(crypto.randomUUID(), f.repoId, f.path, f.type, f.language, f.content, now, now);
    }
  }
}

seedIfEmpty();

export interface DbUser {
  id: string;
  email: string;
  name: string;
  password_hash: string | null;
  role: GlobalRole;
  provider: 'local' | 'github' | 'jira';
  oauth_sub: string | null;
  created_at: string;
}

export interface DbRepo {
  id: string;
  name: string;
  slug: string;
  description: string;
  language: string;
  visibility: 'public' | 'private';
  default_branch: string;
  github_repo: string | null;
  jira_project_key: string | null;
  code_content: string;
  health_score: number;
  owner_id: string | null;
  updated_at: string;
  created_at: string;
}

export interface DbRepoMember {
  repo_id: string;
  user_id: string;
  repo_role: RepoRole;
  added_at: string;
  email?: string;
  name?: string;
}

export function hasAnyAdmin(): boolean {
  const row = db.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'admin'").get() as { count: number };
  return row.count > 0;
}

export function getUserById(id: string): DbUser | undefined {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) as DbUser | undefined;
}

export function getUserByEmail(email: string): DbUser | undefined {
  return db.prepare('SELECT * FROM users WHERE lower(email) = lower(?)').get(email) as DbUser | undefined;
}
