import type { WorkspaceView } from '../types';

export type ToolCategory = 'all' | 'coding' | 'ai' | 'collaboration' | 'security';

export interface PlatformTool {
  id: string;
  index: string;
  name: string;
  category: Exclude<ToolCategory, 'all'>;
  categoryLabel: string;
  taskSummary: string;
  howItWorks: string;
  entryPoint: string;
  targetView: Exclude<WorkspaceView, 'landing'>;
  featured?: boolean;
}

export interface TutorialStep {
  id: string;
  stepNumber: number;
  title: string;
  estimatedMinutes: number;
  toolsUsed: string[];
  goal: string;
  actions: string[];
  proTip: string;
  targetView: Exclude<WorkspaceView, 'landing'> | 'auth';
  ctaLabel: string;
}

export type VideoSceneKind =
  | 'workspace-files'
  | 'run-code'
  | 'ai-fix'
  | 'xray-preview'
  | 'search-checkpoints'
  | 'admin-dashboard';

export interface VideoScene {
  startSec: number;
  endSec: number;
  title: string;
  caption: string;
  narration: string;
  actionLabel: string;
  sceneKind: VideoSceneKind;
  cursor: { x: number; y: number; clicking?: boolean };
  highlightRect?: { x: number; y: number; w: number; h: number };
  activeLine?: number;
  codeLines: string[];
  outputLines: string[];
  sideInfoTitle: string;
  sideInfoRows: Array<{ label: string; value: string; tone?: 'neutral' | 'success' | 'warn' | 'accent' }>;
}

export interface VideoChapter {
  id: string;
  chapterNumber: number;
  title: string;
  durationSec: number;
  category: string;
  summary: string;
  toolsCovered: string[];
  targetView: Exclude<WorkspaceView, 'landing'> | 'auth';
  scenes: VideoScene[];
}

export const PLATFORM_TOOLS: PlatformTool[] = [
  {
    id: 'multi-file-ide',
    index: '01',
    name: 'Multi-File Explorer & Resizable Split-Screen',
    category: 'coding',
    categoryLabel: 'Coding & Execution',
    taskSummary:
      'Create nested project folders and source files, edit two files side by side, and drag panel borders smoothly.',
    howItWorks:
      'Files persist in SQLite per repository, while CSS custom properties keep Explorer, Editor, Inspector, and Console resizing fluid without layout stutter.',
    entryPoint: 'Left Explorer · Split-Screen toolbar button · Pane handles',
    targetView: 'editor',
    featured: true,
  },
  {
    id: 'instant-runner',
    index: '02',
    name: 'Native Code Runner & Scorecard Diff',
    category: 'coding',
    categoryLabel: 'Coding & Execution',
    taskSummary:
      'Run Python, TypeScript, JavaScript, C/C++, Bash, and in-memory SQL directly with real stdout, stderr, and speedup diffs.',
    howItWorks:
      'Compiles TypeScript in-process with esbuild, caches identical runs in O(1) time, and compares each run against the previous execution.',
    entryPoint: 'Run Code button · Output Terminal tab',
    targetView: 'editor',
    featured: true,
  },
  {
    id: 'ai-corrector',
    index: '03',
    name: 'AI Code Corrector & Patch Diff Engine',
    category: 'ai',
    categoryLabel: 'AI & Debugging',
    taskSummary:
      'Detects syntax, logic, security, and performance bugs and proposes exact line-level patches you can review before applying.',
    howItWorks:
      'Combines instant local static checks with structured Gemini patch hunks and an O(n log n) Patience diff view.',
    entryPoint: 'Analyze & Correct button · Right Analysis Inspector',
    targetView: 'editor',
    featured: true,
  },
  {
    id: 'fix-until-green',
    index: '04',
    name: 'Autonomous Fix-Until-Green Loop',
    category: 'ai',
    categoryLabel: 'AI & Debugging',
    taskSummary:
      'Executes failing code, feeds the real compiler or runtime error to Codex, patches automatically, and re-runs until it passes.',
    howItWorks:
      'Runs up to 3 automated compile-and-repair cycles with a step-by-step timeline and automatically creates a restore checkpoint first.',
    entryPoint: 'Output Terminal (on error) · Codex & Auto-Fix tab',
    targetView: 'editor',
  },
  {
    id: 'algorithm-xray',
    index: '05',
    name: 'Algorithm X-Ray Live Visualizer',
    category: 'ai',
    categoryLabel: 'AI & Debugging',
    taskSummary:
      'Step line by line through program execution to inspect live local variables, call stack frames, and console output.',
    howItWorks:
      'Uses Python sys.settrace inside an isolated sandbox (with AI trace fallback for other languages) and highlights each active line in the editor.',
    entryPoint: 'Bottom Console · Algorithm X-Ray tab',
    targetView: 'editor',
  },
  {
    id: 'codex-ghost',
    index: '06',
    name: 'Codex Agent & Ghost Autocomplete',
    category: 'ai',
    categoryLabel: 'AI & Debugging',
    taskSummary:
      'Generate or refactor files from plain-English instructions and accept inline gray ghost completions with the Tab key.',
    howItWorks:
      'Ghost autocomplete debounces after typing pauses and cancels stale requests automatically so typing never lags.',
    entryPoint: 'Ghost toggle in Editor · Codex & Auto-Fix tab',
    targetView: 'editor',
  },
  {
    id: 'live-web-preview',
    index: '07',
    name: 'Sandboxed Live Web Preview',
    category: 'coding',
    categoryLabel: 'Coding & Execution',
    taskSummary:
      'Preview HTML, CSS, and JavaScript workspace files live as you type inside an isolated browser sandbox.',
    howItWorks:
      'Bundles sibling CSS and JS files into a debounced iframe with strict sandbox isolation so preview scripts cannot access your session.',
    entryPoint: 'Bottom Console · Live Preview tab',
    targetView: 'editor',
  },
  {
    id: 'global-search',
    index: '08',
    name: 'Global Search, Replace & Command Palette',
    category: 'coding',
    categoryLabel: 'Coding & Execution',
    taskSummary:
      'Find text or regular expressions across every file in your repository, jump directly to any line, or run any IDE command from the keyboard.',
    howItWorks:
      'Scans workspace files in memory with case-sensitive and regex toggles plus Ctrl/Cmd+K quick command switching.',
    entryPoint: 'Ctrl/Cmd + Shift + F · Ctrl/Cmd + K · Toolbar icons',
    targetView: 'editor',
  },
  {
    id: 'realtime-replays',
    index: '09',
    name: 'Per-File Live Collaboration & Code Replays',
    category: 'collaboration',
    categoryLabel: 'Collaboration & Git',
    taskSummary:
      'Collaborate in real time with live teammate cursors per file and record shareable timeline replays of your debugging sessions.',
    howItWorks:
      'WebSocket rooms maintain independent buffers per file path so teammates editing different files never overwrite each other.',
    entryPoint: 'Live status indicator · Checkpoints & Replay icon',
    targetView: 'editor',
  },
  {
    id: 'checkpoints-zip',
    index: '10',
    name: 'Workspace Checkpoints & One-Click ZIP Export',
    category: 'collaboration',
    categoryLabel: 'Collaboration & Git',
    taskSummary:
      'Create manual or automatic safety snapshots before AI edits, roll back multi-file changes in one click, or export the full repo as a ZIP archive.',
    howItWorks:
      'Stores versioned workspace snapshots in SQLite and builds standard PKZIP archives on the server with zip-slip path validation.',
    entryPoint: 'History icon & ZIP Download icon in Editor toolbar',
    targetView: 'editor',
  },
  {
    id: 'rbac-repositories',
    index: '11',
    name: 'RBAC Repositories & Admin Access Control',
    category: 'security',
    categoryLabel: 'Security & Ops',
    taskSummary:
      'Claim the Workspace Admin account, create public or private repositories, and assign granular Admin, Maintainer, Developer, or Viewer roles.',
    howItWorks:
      'Backed by scrypt password hashing, HMAC-SHA256 signed session tokens, GitHub OAuth sign-in, and server-side RBAC enforcement.',
    entryPoint: 'Sign In / Claim Admin · Repositories sidebar view',
    targetView: 'repositories',
  },
  {
    id: 'dashboard-integrations',
    index: '12',
    name: 'Health Dashboard, CI/CD, GitHub/Jira & Plugins',
    category: 'security',
    categoryLabel: 'Security & Ops',
    taskSummary:
      'Track project health scores and deployment pipelines, connect GitHub and Jira workflows, and write custom regex lint rules.',
    howItWorks:
      'Aggregates real SQLite analysis runs and deployment events while running declarative custom plugins instantaneously in the editor.',
    entryPoint: 'Health Dashboard & Integrations & Plugins views',
    targetView: 'dashboard',
  },
];

export const TUTORIAL_STEPS: TutorialStep[] = [
  {
    id: 'step-claim-admin',
    stepNumber: 1,
    title: 'Claim Admin or Sign In to Unlock Workspace Controls',
    estimatedMinutes: 1,
    toolsUsed: ['RBAC Authentication', 'Claim Admin', 'GitHub OAuth'],
    goal: 'Create the primary Workspace Admin account (or sign in as a developer) so you can manage private repositories and team roles.',
    actions: [
      'Click the Sign In button in the top-right corner of the workspace.',
      'On a fresh workspace, the Claim Admin tab opens automatically. Enter your Full Name, Work Email, and a password (8+ characters).',
      'Click Create Admin Account to sign in immediately with Admin privileges and ownership of seeded repositories.',
      'Open Repositories in the sidebar anytime to create private repos or assign Maintainer, Developer, or Viewer roles to teammates.',
    ],
    proTip:
      'You can also connect GitHub OAuth in your environment settings so teammates sign in with one click.',
    targetView: 'auth',
    ctaLabel: 'Open Sign In / Claim Admin',
  },
  {
    id: 'step-files-split',
    stepNumber: 2,
    title: 'Manage Files, Folders & Resizable Split-Screen',
    estimatedMinutes: 2,
    toolsUsed: ['File Explorer', 'Resizable Panes', 'Split-Screen Editor'],
    goal: 'Organize a multi-file project and arrange your workspace layout to view two files simultaneously.',
    actions: [
      'Open Code Editor and select a repository from the top toolbar dropdown (for example, payment-reconciler).',
      'Use the New File or New Folder icon in the Explorer panel to add nested paths like src/discount.py or tests/check.py.',
      'Drag the vertical handle between Explorer, Editor, and Analysis Results — or the horizontal bar above the Console — to resize panes smoothly.',
      'Click the Split-Screen button in the top-right toolbar to open a second file side by side with independent editing and saving.',
    ],
    proTip:
      'Press Ctrl/Cmd + K anytime to open the Command Palette and jump to any file or workspace action in two keystrokes.',
    targetView: 'editor',
    ctaLabel: 'Try File Explorer & Split-Screen',
  },
  {
    id: 'step-run-scorecard',
    stepNumber: 3,
    title: 'Execute Code & Inspect Speedup Scorecard Diffs',
    estimatedMinutes: 2,
    toolsUsed: ['Native Code Runner', 'stdin Input', 'Scorecard Diff'],
    goal: 'Run your active file with sibling imports, inspect real stdout/stderr, and compare performance across consecutive runs.',
    actions: [
      'Open src/main.py (Python) or switch to realtime-collab-gateway and open src/index.ts (TypeScript).',
      'Optional: type test input into the stdin field inside the Output Terminal panel.',
      'Click Run Code (or press Ctrl/Cmd + Enter) to execute natively inside the isolated sandbox.',
      'Edit your code and click Run Code a second time to view the Run Diff badge showing exact execution speedup and error deltas.',
    ],
    proTip:
      'Identical code runs hit the O(1) execution cache instantly while TypeScript compiles in-process via esbuild.',
    targetView: 'editor',
    ctaLabel: 'Run Code in Editor',
  },
  {
    id: 'step-ai-fix',
    stepNumber: 4,
    title: 'Debug with Analyze & Correct and Fix-Until-Green',
    estimatedMinutes: 2,
    toolsUsed: ['AI Code Corrector', 'Patience Patch Diff', 'Fix-Until-Green'],
    goal: 'Find bugs across syntax, logic, security, and performance, review exact line diffs, or let the autonomous loop fix failing runs.',
    actions: [
      'Click Analyze & Correct in the toolbar to inspect line-referenced diagnostics in the right Analysis Results panel.',
      'Review the proposed patch diff in the Diff view, then click Apply Fix to update your file cleanly.',
      'If a code run exits with an error in the Output Terminal, click Fix Until Green to automatically run, patch from real stderr, and verify until Exit 0.',
      'Every automated AI edit creates a Workspace Checkpoint first so you can undo multi-file edits safely.',
    ],
    proTip:
      'Use the Codex & Auto-Fix tab in the bottom console to ask for custom refactors or brand-new test files in plain English.',
    targetView: 'editor',
    ctaLabel: 'Try AI Debugger',
  },
  {
    id: 'step-xray-preview',
    stepNumber: 5,
    title: 'Visualize Logic with Algorithm X-Ray & Live Web Preview',
    estimatedMinutes: 2,
    toolsUsed: ['Algorithm X-Ray', 'Live Preview'],
    goal: 'Watch variables and call stacks change step by step in Python, or preview live HTML/CSS/JS interfaces.',
    actions: [
      'In the bottom console, click the Algorithm X-Ray tab and press Trace Current File.',
      'Use Prev, Play, Next, or drag the amber timeline slider to step through execution while watching the active line highlight in the editor.',
      'Inspect Local Variables and Call Stack frames at every step to spot off-by-one or state bugs immediately.',
      'Switch to the realtime-collab-gateway repository, open web/index.html, and click Live Preview to see instant sandboxed HTML/CSS/JS rendering.',
    ],
    proTip:
      'Live Preview automatically inlines sibling .css and .js files from the same repository without exposing your session cookies.',
    targetView: 'editor',
    ctaLabel: 'Open X-Ray & Preview',
  },
  {
    id: 'step-search-ghost',
    stepNumber: 6,
    title: 'Master Global Search, Ghost Autocomplete & Checkpoints',
    estimatedMinutes: 2,
    toolsUsed: ['Global Search & Replace', 'Ghost Autocomplete', 'Checkpoints', 'ZIP Export'],
    goal: 'Refactor across multiple files safely, speed up coding with inline AI suggestions, and export or replay your work.',
    actions: [
      'Press Ctrl/Cmd + Shift + F (or click the Search icon) to search across all files with plain text or regex and batch-replace matches.',
      'Keep Ghost enabled in the editor bar: pause briefly while typing to see an inline suggestion, then press Tab to accept or Esc to dismiss.',
      'Click the History icon to save a named Workspace Checkpoint, restore an earlier state, or record a shareable Code Replay link.',
      'Click the ZIP Export icon anytime to download your entire multi-file repository as a standard .zip archive.',
    ],
    proTip:
      'Share any ?replay=<id> URL with teammates so they can scrub through your exact debugging timeline frame by frame.',
    targetView: 'editor',
    ctaLabel: 'Open Editor Tools',
  },
  {
    id: 'step-ops-dashboard',
    stepNumber: 7,
    title: 'Monitor Health, Connect GitHub/Jira & Author Plugins',
    estimatedMinutes: 2,
    toolsUsed: ['Health Dashboard', 'CI/CD Pipelines', 'GitHub & Jira', 'Custom Plugins'],
    goal: 'Track code quality metrics, run deployments, sync issues, and enforce team-specific lint rules.',
    actions: [
      'Open Health Dashboard in the sidebar to view live average health scores, language issue breakdowns, and recent analysis runs.',
      'Trigger a staging or production deployment directly from the Deployment Pipelines card to record real CI/CD status.',
      'Visit Integrations & Plugins to connect GitHub or Jira, import real GitHub files into LiCode, and toggle or create custom regex lint plugins.',
      'Visit Architecture & Docs whenever you need the full SQLite schema, REST API catalog, or deployment reference.',
    ],
    proTip:
      'Custom plugins run locally in O(N) time inside the editor Problems tab without waiting for network calls.',
    targetView: 'dashboard',
    ctaLabel: 'View Health Dashboard',
  },
];

export const VIDEO_CHAPTERS: VideoChapter[] = [
  {
    id: 'ch-workspace',
    chapterNumber: 1,
    title: 'Workspace Tour, Multi-File Explorer & Split-Screen',
    durationSec: 40,
    category: 'Getting Started',
    summary:
      'Learn how to navigate LiCode, create nested files and folders, resize panels smoothly, and edit two files side by side.',
    toolsCovered: ['File Explorer', 'Resizable Panes', 'Split-Screen', 'Command Palette'],
    targetView: 'editor',
    scenes: [
      {
        startSec: 0,
        endSec: 13,
        title: 'Creating Nested Files & Folders',
        caption: 'Click + File in the Explorer to add nested source files like src/tax.py inside your repository.',
        narration:
          'Start in the left Explorer panel. Click New File or New Folder to organize multi-file projects saved directly in your workspace.',
        actionLabel: 'Explorer · + New File',
        sceneKind: 'workspace-files',
        cursor: { x: 0.19, y: 0.24, clicking: true },
        highlightRect: { x: 0.03, y: 0.18, w: 0.21, h: 0.62 },
        activeLine: 2,
        codeLines: [
          '# payment-reconciler / src/main.py',
          'from tax import apply_tax',
          '',
          'def calculate_invoice(items, rate=0.08):',
          '    subtotal = sum(i["price"] * i["qty"] for i in items)',
          '    return apply_tax(subtotal, rate)',
        ],
        outputLines: ['Created src/tax.py in payment-reconciler', 'Workspace synced across active room'],
        sideInfoTitle: 'Workspace Tree',
        sideInfoRows: [
          { label: 'src/main.py', value: 'Active', tone: 'accent' },
          { label: 'src/tax.py', value: 'Created', tone: 'success' },
          { label: 'tests/test_invoice.py', value: 'Ready' },
        ],
      },
      {
        startSec: 13,
        endSec: 27,
        title: 'Dragging Resizable Split Panes',
        caption: 'Drag the hairline handles between Explorer, Editor, Inspector, and Console to customize your layout.',
        narration:
          'Every workspace border is draggable. Pull the vertical or horizontal grip handles to expand your editor or bottom console at sixty frames per second.',
        actionLabel: 'Drag Pane Handle',
        sceneKind: 'workspace-files',
        cursor: { x: 0.25, y: 0.48, clicking: true },
        highlightRect: { x: 0.24, y: 0.18, w: 0.02, h: 0.62 },
        activeLine: 5,
        codeLines: [
          '# payment-reconciler / src/main.py',
          'from tax import apply_tax',
          '',
          'def calculate_invoice(items, rate=0.08):',
          '    subtotal = sum(i["price"] * i["qty"] for i in items)',
          '    return apply_tax(subtotal, rate)',
        ],
        outputLines: ['Explorer width: 256px · Inspector width: 320px', 'Console height: 224px (smooth CSS vars)'],
        sideInfoTitle: 'Layout Controls',
        sideInfoRows: [
          { label: 'Explorer Pane', value: 'Resizable', tone: 'accent' },
          { label: 'Inspector Pane', value: 'Collapsible' },
          { label: 'Console Height', value: 'Draggable', tone: 'success' },
        ],
      },
      {
        startSec: 27,
        endSec: 40,
        title: 'Opening Split-Screen Secondary Editor',
        caption: 'Click the Split-Screen button to compare and edit src/main.py alongside src/tax.py simultaneously.',
        narration:
          'Need two files open at once? Click Split-Screen in the top toolbar to open a secondary editor pane with its own file switcher and save button.',
        actionLabel: 'Toolbar · Split-Screen',
        sceneKind: 'workspace-files',
        cursor: { x: 0.81, y: 0.1, clicking: true },
        highlightRect: { x: 0.52, y: 0.19, w: 0.24, h: 0.56 },
        activeLine: 6,
        codeLines: [
          'Left: src/main.py        | Right: src/tax.py',
          'from tax import apply_tax| def apply_tax(amount, rate):',
          'total = apply_tax(99, .08)|     return round(amount * (1 + rate), 2)',
          'print(f"Total: ${total}")| ',
        ],
        outputLines: ['Split-Screen active: src/main.py | src/tax.py', 'Press Ctrl/Cmd + K anytime for Command Palette'],
        sideInfoTitle: 'Split Editor',
        sideInfoRows: [
          { label: 'Primary Pane', value: 'src/main.py', tone: 'accent' },
          { label: 'Secondary Pane', value: 'src/tax.py', tone: 'success' },
          { label: 'Shortcut', value: 'Ctrl/Cmd + K' },
        ],
      },
    ],
  },
  {
    id: 'ch-run-ghost',
    chapterNumber: 2,
    title: 'Ghost Autocomplete, Native Execution & Scorecard Diff',
    durationSec: 42,
    category: 'Coding & Execution',
    summary:
      'Use Tab-to-accept Ghost AI completions, execute code natively with sibling imports, and read Scorecard performance diffs.',
    toolsCovered: ['Ghost Autocomplete', 'Native Code Runner', 'Scorecard Diff'],
    targetView: 'editor',
    scenes: [
      {
        startSec: 0,
        endSec: 14,
        title: 'Accepting Inline Ghost Autocomplete',
        caption: 'Pause briefly while typing to preview a gray Ghost suggestion, then press Tab to accept or Esc to dismiss.',
        narration:
          'With Ghost Autocomplete enabled, LiCode suggests the next line after a short typing pause. Press Tab to insert it cleanly without losing focus.',
        actionLabel: 'Press Tab · Accept Ghost',
        sceneKind: 'run-code',
        cursor: { x: 0.56, y: 0.44, clicking: false },
        highlightRect: { x: 0.27, y: 0.39, w: 0.46, h: 0.08 },
        activeLine: 4,
        codeLines: [
          'orders = [{"price": 49.5, "qty": 2}, {"price": 19.0, "qty": 1}]',
          'total = calculate_invoice(orders)',
          '# Ghost suggestion: print(f"Invoice Total: ${total:.2f}")',
          'print(f"Invoice Total: ${total:.2f}")  <-- [Tab to accept]',
        ],
        outputLines: ['Ghost Autocomplete ready (debounced 800ms · O(1) cache)'],
        sideInfoTitle: 'Ghost Status',
        sideInfoRows: [
          { label: 'Accept', value: 'Tab key', tone: 'success' },
          { label: 'Dismiss', value: 'Esc key' },
          { label: 'Toggle', value: 'Ghost button', tone: 'accent' },
        ],
      },
      {
        startSec: 14,
        endSec: 28,
        title: 'Running Multi-File Code Natively',
        caption: 'Click Run Code (Ctrl/Cmd + Enter) to execute Python, TypeScript, C++, JS, Bash, or SQL with real stdout.',
        narration:
          'Click Run Code to execute your file natively inside the sandbox. Sibling files in your repository import automatically and print straight to the Output Terminal.',
        actionLabel: 'Click Run Code',
        sceneKind: 'run-code',
        cursor: { x: 0.47, y: 0.1, clicking: true },
        highlightRect: { x: 0.41, y: 0.07, w: 0.12, h: 0.07 },
        activeLine: 4,
        codeLines: [
          'from tax import apply_tax',
          'orders = [{"price": 49.5, "qty": 2}, {"price": 19.0, "qty": 1}]',
          'total = calculate_invoice(orders)',
          'print(f"Invoice Total: ${total:.2f}")',
        ],
        outputLines: ['> python3 src/main.py', 'Invoice Total: $127.44', 'Exit 0 · 38ms · Python 3 Native Sandbox'],
        sideInfoTitle: 'Execution Result',
        sideInfoRows: [
          { label: 'Exit Code', value: '0 (Passed)', tone: 'success' },
          { label: 'Runtime', value: '38 ms', tone: 'accent' },
          { label: 'Engine', value: 'Native Sandbox' },
        ],
      },
      {
        startSec: 28,
        endSec: 42,
        title: 'Reading Before/After Scorecard Diffs',
        caption: 'Consecutive runs display a Run Diff badge showing exact execution speedup and error deltas.',
        narration:
          'When you optimize your code and run it again, the Output Terminal shows a Scorecard Diff comparing runtime speed and error status against the previous run.',
        actionLabel: 'Scorecard · Run Diff',
        sceneKind: 'run-code',
        cursor: { x: 0.42, y: 0.82, clicking: false },
        highlightRect: { x: 0.05, y: 0.74, w: 0.88, h: 0.2 },
        activeLine: 4,
        codeLines: [
          'from tax import apply_tax',
          'orders = [{"price": 49.5, "qty": 2}, {"price": 19.0, "qty": 1}]',
          'total = calculate_invoice(orders)',
          'print(f"Invoice Total: ${total:.2f}")',
        ],
        outputLines: ['Invoice Total: $127.44', 'Run Diff: 38ms -> 2ms (95% faster · Cache Hit)', 'Status: Exit 0 -> Exit 0'],
        sideInfoTitle: 'Scorecard Diff',
        sideInfoRows: [
          { label: 'Speedup', value: '95% faster', tone: 'success' },
          { label: 'Cache', value: 'O(1) Hit', tone: 'accent' },
          { label: 'Errors Delta', value: '0 remaining' },
        ],
      },
    ],
  },
  {
    id: 'ch-ai-debug',
    chapterNumber: 3,
    title: 'AI Code Corrector, Patch Diffs & Fix-Until-Green',
    durationSec: 45,
    category: 'AI & Debugging',
    summary:
      'Diagnose errors in seconds, inspect exact line patches before applying, and run the autonomous Fix-Until-Green loop.',
    toolsCovered: ['Analyze & Correct', 'Inline Diff View', 'Fix-Until-Green', 'Codex Agent'],
    targetView: 'editor',
    scenes: [
      {
        startSec: 0,
        endSec: 15,
        title: 'Detecting Bugs with Analyze & Correct',
        caption: 'Click Analyze & Correct to pinpoint syntax, NameError, security, and logic bugs with exact line numbers.',
        narration:
          'When your code has a bug like a misspelled function call or undefined variable, click Analyze and Correct. LiCode pinpoints every issue in the Analysis Inspector.',
        actionLabel: 'Analyze & Correct',
        sceneKind: 'ai-fix',
        cursor: { x: 0.58, y: 0.1, clicking: true },
        highlightRect: { x: 0.76, y: 0.19, w: 0.21, h: 0.56 },
        activeLine: 3,
        codeLines: [
          'def calculate_total(subtotal, tax=0.08):',
          '    final_amout = subtotal * (1 + tax)',
          '    prit(f"Total: {final_amount:.2f}")  # <-- Error',
          '    return final_amount',
        ],
        outputLines: ['Line 2: Typo in variable name "final_amout"', 'Line 3: Undefined function "prit" -> use "print"'],
        sideInfoTitle: 'Analysis Inspector',
        sideInfoRows: [
          { label: 'Line 2', value: 'Logic Error', tone: 'warn' },
          { label: 'Line 3', value: 'NameError', tone: 'warn' },
          { label: 'Patch Ready', value: '2 hunks', tone: 'accent' },
        ],
      },
      {
        startSec: 15,
        endSec: 30,
        title: 'Reviewing the Patch Diff & Applying Fixes',
        caption: 'Compare removed red lines against green replacements, then click Apply Fix (auto-checkpoint saved first).',
        narration:
          'Switch to the Diff tab to inspect exact line-level changes. Clicking Apply Fix updates your code cleanly and automatically records a rollback checkpoint first.',
        actionLabel: 'Apply Patch Fix',
        sceneKind: 'ai-fix',
        cursor: { x: 0.85, y: 0.25, clicking: true },
        highlightRect: { x: 0.27, y: 0.26, w: 0.47, h: 0.34 },
        activeLine: 3,
        codeLines: [
          '  def calculate_total(subtotal, tax=0.08):',
          '-     final_amout = subtotal * (1 + tax)',
          '+     final_amount = subtotal * (1 + tax)',
          '-     prit(f"Total: {final_amount:.2f}")',
          '+     print(f"Total: {final_amount:.2f}")',
        ],
        outputLines: ['Safety Checkpoint saved automatically', 'Applied 2 patch hunks in 3ms'],
        sideInfoTitle: 'Patch Summary',
        sideInfoRows: [
          { label: 'Checkpoint', value: 'Auto-saved', tone: 'success' },
          { label: 'Algorithm', value: 'Patience LIS' },
          { label: 'Apply Time', value: '3 ms', tone: 'accent' },
        ],
      },
      {
        startSec: 30,
        endSec: 45,
        title: 'Running the Autonomous Fix-Until-Green Loop',
        caption: 'On any failing run, click Fix Until Green to automatically execute, patch from real stderr, and verify Exit 0.',
        narration:
          'Prefer hands-free debugging? Click Fix Until Green in the terminal. LiCode executes your file, feeds real runtime errors to Codex, patches the bug, and verifies a clean Exit zero.',
        actionLabel: 'Fix Until Green · Passed',
        sceneKind: 'ai-fix',
        cursor: { x: 0.68, y: 0.78, clicking: true },
        highlightRect: { x: 0.05, y: 0.74, w: 0.88, h: 0.2 },
        activeLine: 3,
        codeLines: [
          'def calculate_total(subtotal, tax=0.08):',
          '    final_amount = subtotal * (1 + tax)',
          '    print(f"Total: {final_amount:.2f}")',
          '    return final_amount',
        ],
        outputLines: [
          'Iteration 1: Exit 1 -> NameError: name "prit" is not defined',
          'Iteration 2: Patched lines 2-3 -> Exit 0 (Total: 127.44) · GREEN',
        ],
        sideInfoTitle: 'Fix-Until-Green',
        sideInfoRows: [
          { label: 'Iteration 1', value: 'Exit 1 (Fixed)', tone: 'warn' },
          { label: 'Iteration 2', value: 'Exit 0 (Green)', tone: 'success' },
          { label: 'Final State', value: 'Verified', tone: 'success' },
        ],
      },
    ],
  },
  {
    id: 'ch-xray-preview',
    chapterNumber: 4,
    title: 'Algorithm X-Ray Live Visualizer & Web Preview',
    durationSec: 40,
    category: 'Visual Debugging',
    summary:
      'Trace Python variables and call stacks step by step in Algorithm X-Ray, then live-preview HTML/CSS/JS workspaces.',
    toolsCovered: ['Algorithm X-Ray', 'Live Web Preview'],
    targetView: 'editor',
    scenes: [
      {
        startSec: 0,
        endSec: 20,
        title: 'Stepping Through Variables in Algorithm X-Ray',
        caption: 'Open Algorithm X-Ray, click Trace Current File, and scrub steps to watch active lines, locals, and call stack.',
        narration:
          'Open the Algorithm X-Ray tab and click Trace Current File. Drag the amber scrubber or click Play to watch each line light up while local variables and the call stack update in real time.',
        actionLabel: 'Algorithm X-Ray · Step 7/22',
        sceneKind: 'xray-preview',
        cursor: { x: 0.44, y: 0.84, clicking: true },
        highlightRect: { x: 0.05, y: 0.72, w: 0.88, h: 0.22 },
        activeLine: 3,
        codeLines: [
          'def calculate_invoice(items, tax_rate=0.08):',
          '    subtotal = sum(i["price"] * i["qty"] for i in items)',
          '    return apply_tax(subtotal, tax_rate)   # <-- Active Step 7',
          'total = calculate_invoice(orders)',
        ],
        outputLines: ['Step 7 / 22 · Line 3 (line in calculate_invoice)', 'Locals: subtotal=118.0, tax_rate=0.08 · Stack: <module> -> calculate_invoice'],
        sideInfoTitle: 'Local Variables',
        sideInfoRows: [
          { label: 'subtotal', value: '118.0', tone: 'accent' },
          { label: 'tax_rate', value: '0.08' },
          { label: 'Call Stack', value: 'calculate_invoice', tone: 'success' },
        ],
      },
      {
        startSec: 20,
        endSec: 40,
        title: 'Live Sandboxed HTML/CSS/JS Preview',
        caption: 'Switch to Live Preview to render workspace HTML, CSS, and JavaScript live inside an isolated sandbox.',
        narration:
          'Building a web interface? Click the Live Preview tab. LiCode automatically bundles sibling CSS and JavaScript files and renders changes live inside a strict sandbox.',
        actionLabel: 'Live Preview · web/index.html',
        sceneKind: 'xray-preview',
        cursor: { x: 0.56, y: 0.74, clicking: true },
        highlightRect: { x: 0.27, y: 0.2, w: 0.47, h: 0.48 },
        activeLine: 2,
        codeLines: [
          '<!-- web/index.html -->',
          '<section class="card"><h1>LiCode Live Web Preview</h1>',
          '  <button id="counter">Clicked 3 times</button>',
          '</section>',
        ],
        outputLines: ['Live Preview · web/index.html (sandbox="allow-scripts")', 'Debounced 220ms auto-reload active'],
        sideInfoTitle: 'Preview Sandbox',
        sideInfoRows: [
          { label: 'Source', value: 'web/index.html', tone: 'accent' },
          { label: 'Isolation', value: 'allow-scripts only', tone: 'success' },
          { label: 'Reload', value: 'Auto (220ms)' },
        ],
      },
    ],
  },
  {
    id: 'ch-search-checkpoints',
    chapterNumber: 5,
    title: 'Global Search, Checkpoints, Code Replays & ZIP Export',
    durationSec: 42,
    category: 'Collaboration & Safety',
    summary:
      'Search and replace across all files, restore Workspace Checkpoints, share Code Replay links, and export a ZIP archive.',
    toolsCovered: ['Global Search', 'Workspace Checkpoints', 'Code Replays', 'ZIP Export'],
    targetView: 'editor',
    scenes: [
      {
        startSec: 0,
        endSec: 14,
        title: 'Multi-File Search & Batch Replace',
        caption: 'Press Ctrl/Cmd + Shift + F to search plain text or regex across all files and jump straight to any match.',
        narration:
          'Press Control Shift F to search across your entire repository. Filter by case sensitivity or regular expressions, click any match to jump directly to that line, or batch-replace across files.',
        actionLabel: 'Ctrl+Shift+F · Global Search',
        sceneKind: 'search-checkpoints',
        cursor: { x: 0.78, y: 0.1, clicking: true },
        highlightRect: { x: 0.22, y: 0.2, w: 0.54, h: 0.46 },
        activeLine: 2,
        codeLines: [
          'Search: apply_tax  (3 matches across 2 files)',
          '  src/main.py:2   from tax import apply_tax',
          '  src/main.py:6   return apply_tax(subtotal, tax_rate)',
          '  src/tax.py:1    def apply_tax(amount, rate):',
        ],
        outputLines: ['Matched 3 occurrences across 2 workspace files'],
        sideInfoTitle: 'Search Options',
        sideInfoRows: [
          { label: 'Case Match', value: 'Aa toggle' },
          { label: 'Regex Mode', value: '.* toggle', tone: 'accent' },
          { label: 'Action', value: 'Jump / Replace All', tone: 'success' },
        ],
      },
      {
        startSec: 14,
        endSec: 28,
        title: 'Saving & Restoring Workspace Checkpoints',
        caption: 'Open History to save named snapshots or restore multi-file changes in a single click.',
        narration:
          'Click the History icon in the toolbar to manage Workspace Checkpoints. Save a labeled snapshot before any refactor, or click Restore to roll back the entire repository instantly.',
        actionLabel: 'History · Restore Checkpoint',
        sceneKind: 'search-checkpoints',
        cursor: { x: 0.84, y: 0.1, clicking: true },
        highlightRect: { x: 0.24, y: 0.22, w: 0.5, h: 0.44 },
        activeLine: 1,
        codeLines: [
          'Checkpoints (payment-reconciler):',
          '  1. Before AI Fix · 4 files · Restore',
          '  2. Manual snapshot: Release v1.2 · 4 files · Restore',
        ],
        outputLines: ['Restored 4 files cleanly from checkpoint #2'],
        sideInfoTitle: 'Time Travel',
        sideInfoRows: [
          { label: 'Auto-Save', value: 'Before every AI fix', tone: 'success' },
          { label: 'Restore', value: '1-click multi-file', tone: 'accent' },
          { label: 'Storage', value: 'SQLite WAL' },
        ],
      },
      {
        startSec: 28,
        endSec: 42,
        title: 'Shareable Code Replays & One-Click ZIP Export',
        caption: 'Record a session to generate a ?replay= link, or click the ZIP icon to download your full project archive.',
        narration:
          'Switch to Code Replay inside the History modal to record edits and generate a shareable link. Whenever you need an offline copy, click Export ZIP to download your entire multi-file project.',
        actionLabel: 'Export ZIP · Share Replay',
        sceneKind: 'search-checkpoints',
        cursor: { x: 0.87, y: 0.1, clicking: true },
        highlightRect: { x: 0.82, y: 0.06, w: 0.08, h: 0.08 },
        activeLine: 2,
        codeLines: [
          'Replay URL: https://licode.app/?replay=rpl_94a2f8',
          'ZIP Archive: payment-reconciler.zip (4 files · CRC32 verified)',
        ],
        outputLines: ['Downloaded payment-reconciler.zip (2.4 KB)', 'Shareable Replay link copied to clipboard'],
        sideInfoTitle: 'Export & Share',
        sideInfoRows: [
          { label: 'ZIP Export', value: 'O(N) PKZIP', tone: 'success' },
          { label: 'Code Replay', value: '?replay= URL', tone: 'accent' },
          { label: 'Live Sync', value: 'Per-file WS' },
        ],
      },
    ],
  },
  {
    id: 'ch-admin-ops',
    chapterNumber: 6,
    title: 'Claim Admin, RBAC Repos, Integrations & Health Dashboard',
    durationSec: 42,
    category: 'Security & DevOps',
    summary:
      'Set up your Workspace Admin account, configure repository permissions, connect GitHub/Jira, and monitor deployments.',
    toolsCovered: ['Claim Admin', 'RBAC Repositories', 'GitHub & Jira', 'Health Dashboard'],
    targetView: 'dashboard',
    scenes: [
      {
        startSec: 0,
        endSec: 14,
        title: 'Claiming Admin & Managing Repository Roles',
        caption: 'Click Sign In -> Claim Admin to create the primary administrator, then assign roles in Repositories.',
        narration:
          'Click Sign In in the header and complete Claim Admin to unlock global administrator controls. Inside Repositories, create private projects and assign Admin, Maintainer, Developer, or Viewer permissions.',
        actionLabel: 'Sign In · Claim Admin',
        sceneKind: 'admin-dashboard',
        cursor: { x: 0.92, y: 0.06, clicking: true },
        highlightRect: { x: 0.25, y: 0.2, w: 0.5, h: 0.48 },
        activeLine: 1,
        codeLines: [
          'Workspace Admin: Alex Rivera (admin role)',
          'Repository: payment-reconciler (private)',
          '  Maya Patel    -> maintainer (edit + deploy)',
          '  Devon Brooks  -> viewer     (read-only)',
        ],
        outputLines: ['Admin account verified · RBAC permissions enforced server-side'],
        sideInfoTitle: 'RBAC Hierarchy',
        sideInfoRows: [
          { label: 'Admin', value: 'Full Control', tone: 'accent' },
          { label: 'Maintainer', value: 'Edit + Deploy', tone: 'success' },
          { label: 'Viewer', value: 'Read Only' },
        ],
      },
      {
        startSec: 14,
        endSec: 28,
        title: 'Connecting GitHub, Jira & Custom Lint Plugins',
        caption: 'Open Integrations & Plugins to sync GitHub files, link Jira tickets, and add custom regex lint rules.',
        narration:
          'In Integrations and Plugins, connect GitHub or Jira workflows, import files directly into your editor, or author declarative regex lint rules that run instantaneously as you type.',
        actionLabel: 'Integrations & Plugins',
        sceneKind: 'admin-dashboard',
        cursor: { x: 0.1, y: 0.44, clicking: true },
        highlightRect: { x: 0.03, y: 0.39, w: 0.16, h: 0.08 },
        activeLine: 2,
        codeLines: [
          'GitHub OAuth: Connected · Auto-sync PRs enabled',
          'Jira Cloud:   Connected · Project LICODE',
          'Custom Rule:  No Hardcoded Secrets (severity: error)',
        ],
        outputLines: ['Plugin "No Hardcoded Secrets" active across Python & TypeScript'],
        sideInfoTitle: 'Workflow Stack',
        sideInfoRows: [
          { label: 'GitHub', value: 'Import + PR Sync', tone: 'success' },
          { label: 'Jira', value: 'Auto Tickets', tone: 'accent' },
          { label: 'Plugins', value: 'Custom Regex' },
        ],
      },
      {
        startSec: 28,
        endSec: 42,
        title: 'Monitoring Health Scores & Triggering CI/CD',
        caption: 'Use the Health Dashboard to monitor code quality trends and trigger staging or production deployments.',
        narration:
          'Finally, open the Health Dashboard to monitor average health scores, language issue rates, and CI/CD deployment history. Click Trigger Deployment to launch and track new builds.',
        actionLabel: 'Health Dashboard · Deploy',
        sceneKind: 'admin-dashboard',
        cursor: { x: 0.1, y: 0.28, clicking: true },
        highlightRect: { x: 0.24, y: 0.18, w: 0.72, h: 0.56 },
        activeLine: 3,
        codeLines: [
          'Avg Health Score: 92 / 100   |  Deploy Success: 98.4%',
          'Pipeline #412 · production · main · Succeeded (24s)',
          'Pipeline #413 · staging    · feat/xray · Succeeded (19s)',
        ],
        outputLines: ['All 12 LiCode tools working together in one workspace'],
        sideInfoTitle: 'Live Health KPIs',
        sideInfoRows: [
          { label: 'Health Score', value: '92 / 100', tone: 'success' },
          { label: 'Deploy Rate', value: '98.4%', tone: 'accent' },
          { label: 'Architecture', value: 'Full Docs Included' },
        ],
      },
    ],
  },
];

export function filterToolsByCategory(
  tools: PlatformTool[],
  category: ToolCategory,
  searchQuery = ''
): PlatformTool[] {
  const q = searchQuery.trim().toLowerCase();
  return tools.filter((tool) => {
    const matchesCategory = category === 'all' || tool.category === category;
    if (!matchesCategory) return false;
    if (!q) return true;
    return (
      tool.name.toLowerCase().includes(q) ||
      tool.taskSummary.toLowerCase().includes(q) ||
      tool.howItWorks.toLowerCase().includes(q) ||
      tool.entryPoint.toLowerCase().includes(q) ||
      tool.categoryLabel.toLowerCase().includes(q)
    );
  });
}

export function computeTutorialProgress(
  steps: TutorialStep[],
  completedIds: ReadonlySet<string>
): {
  completedCount: number;
  totalCount: number;
  percent: number;
  nextStep: TutorialStep | null;
} {
  const totalCount = steps.length;
  let completedCount = 0;
  let nextStep: TutorialStep | null = null;

  for (const step of steps) {
    if (completedIds.has(step.id)) {
      completedCount += 1;
    } else if (!nextStep) {
      nextStep = step;
    }
  }

  const percent = totalCount === 0 ? 0 : Math.round((completedCount / totalCount) * 100);
  return { completedCount, totalCount, percent, nextStep };
}

export function getActiveVideoScene(
  chapter: VideoChapter,
  currentTimeSec: number
): { scene: VideoScene; sceneIndex: number; sceneProgress: number } {
  const clamped = Math.max(0, Math.min(currentTimeSec, chapter.durationSec));
  for (let i = 0; i < chapter.scenes.length; i++) {
    const scene = chapter.scenes[i];
    const isLast = i === chapter.scenes.length - 1;
    if (clamped >= scene.startSec && (clamped < scene.endSec || isLast)) {
      const span = Math.max(0.001, scene.endSec - scene.startSec);
      const sceneProgress = Math.max(0, Math.min(1, (clamped - scene.startSec) / span));
      return { scene, sceneIndex: i, sceneProgress };
    }
  }
  const fallback = chapter.scenes[0];
  return { scene: fallback, sceneIndex: 0, sceneProgress: 0 };
}

export function formatTimecode(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
