export type GlobalRole = 'admin' | 'developer' | 'viewer';
export type RepoRole = 'admin' | 'maintainer' | 'developer' | 'viewer';

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  role: GlobalRole;
  provider: 'local' | 'github' | 'jira';
  createdAt?: string;
}

export interface AuthStatusResponse {
  adminClaimed: boolean;
  adminPasscodeConfigured: boolean;
  oauth: {
    github: { configured: boolean; callbackUrl: string };
    jira: { configured: boolean; callbackUrl: string };
  };
  user: UserProfile | null;
}

export interface RepoPermissions {
  canView: boolean;
  canEditCode: boolean;
  canDeploy: boolean;
  canManageMembers: boolean;
  canDeleteRepo: boolean;
}

export interface RepoMember {
  repo_id: string;
  user_id: string;
  repo_role: RepoRole;
  added_at: string;
  name: string;
  email: string;
}

export interface RepositoryItem {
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
  members: RepoMember[];
  permissions: RepoPermissions;
}

export interface CodeIssue {
  line: number;
  column?: number;
  severity: 'error' | 'warning' | 'info';
  category: 'Syntax' | 'Logic' | 'Security' | 'Performance' | 'Style';
  message: string;
  explanation: string;
  suggestion: string;
  source?: 'ai' | 'plugin' | 'static';
  pluginName?: string;
}

export interface TestSuggestion {
  name: string;
  input: string;
  expectedOutput: string;
  rationale: string;
}

export interface AnalysisResponse {
  runId: string;
  durationMs: number;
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

export interface PluginItem {
  id: string;
  name: string;
  category: 'linter' | 'security' | 'formatter' | 'custom-rule';
  description: string;
  languages: string;
  pattern: string | null;
  replacement_hint: string | null;
  severity: 'error' | 'warning' | 'info';
  enabled: number;
  is_builtin: number;
  created_at: string;
}

export interface IntegrationItem {
  provider: 'github' | 'jira';
  enabled: number;
  connected_account: string | null;
  target_workspace: string | null;
  auto_sync_prs: number;
  auto_create_tickets: number;
  updated_at: string;
}

export interface DeploymentItem {
  id: string;
  repo_id: string;
  repo_name: string;
  environment: 'production' | 'staging' | 'preview';
  branch: string;
  commit_sha: string;
  status: 'succeeded' | 'running' | 'failed' | 'queued';
  triggered_by: string;
  duration_sec: number;
  pipeline_url: string | null;
  created_at: string;
}

export interface AnalysisRunRecord {
  id: string;
  repo_id: string | null;
  repo_name: string | null;
  language: string;
  issues_count: number;
  critical_count: number;
  status: 'clean' | 'issues_found' | 'fixed' | 'error';
  summary: string;
  duration_ms: number;
  created_at: string;
}

export interface DashboardPayload {
  summary: {
    avgHealthScore: number;
    totalRuns: number;
    totalIssuesDetected: number;
    resolutionRate: number;
    deploymentSuccessRate: number;
    totalDeployments: number;
  };
  languageBreakdown: Array<{ language: string; runs: number; issues: number }>;
  recentRuns: AnalysisRunRecord[];
  deployments: DeploymentItem[];
}

export interface CollaboratorPeer {
  clientId: string;
  name: string;
  color: string;
  line: number;
  selectionEndLine?: number;
  filePath?: string;
  role: string;
}

export interface LogEntry {
  id: string;
  timestamp: string;
  level: 'info' | 'warn' | 'error';
  scope: string;
  message: string;
  requestId?: string;
  durationMs?: number;
  meta?: Record<string, string | number | boolean | null>;
}

export interface WorkspaceFileRecord {
  id: string;
  repo_id: string;
  path: string;
  type: 'file' | 'folder';
  language: string | null;
  content: string;
  updated_at: string;
  created_at: string;
}

export interface FileTreeNode {
  id: string;
  name: string;
  path: string;
  type: 'file' | 'folder';
  language: string | null;
  children?: FileTreeNode[];
}

export interface ExecutionOutput {
  stdout: string;
  stderr: string;
  exitCode: number;
  durationMs: number;
  compileMs?: number;
  cacheHit?: boolean;
  runtime: 'native' | 'sqlite-memory' | 'ai-sandbox' | 'unsupported';
  runtimeLabel: string;
  timedOut?: boolean;
  ranFile?: string;
}

export interface CodexResult {
  action: 'edit_file' | 'create_file' | 'explain';
  targetPath: string;
  language: string;
  summary: string;
  updatedCode: string;
  suggestedSteps: string[];
}

export interface TraceStep {
  step: number;
  line: number;
  event: 'line' | 'call' | 'return';
  funcName: string;
  locals: Record<string, string>;
  stack: string[];
  stdout: string;
}

export interface TraceExecutionResult {
  steps: TraceStep[];
  stdout: string;
  stderr: string;
  exitCode: number;
  durationMs: number;
  truncated: boolean;
  runtimeLabel: string;
}

export interface FixUntilGreenIteration {
  iteration: number;
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
  patchSummary: string;
}

export interface FixUntilGreenResult {
  passed: boolean;
  finalCode: string;
  changed: boolean;
  iterations: FixUntilGreenIteration[];
}

export interface CheckpointItem {
  id: string;
  repo_id: string;
  label: string;
  summary: string;
  created_at: string;
}

export interface ReplayFrame {
  timestamp: number;
  label: string;
  code: string;
}

export interface SavedReplay {
  id: string;
  repoId: string | null;
  title: string;
  filePath: string;
  language: string;
  frames: ReplayFrame[];
  createdAt: string;
}

export type WorkspaceView = 'landing' | 'editor' | 'dashboard' | 'repositories' | 'integrations' | 'docs';

