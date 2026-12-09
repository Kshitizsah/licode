import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Circle,
  Code2,
  Moon,
  PlayCircle,
  RotateCcw,
  Search,
  Sun,
} from 'lucide-react';
import type { UserProfile, WorkspaceView } from '../types';
import {
  PLATFORM_TOOLS,
  TUTORIAL_STEPS,
  computeTutorialProgress,
  filterToolsByCategory,
  type ToolCategory,
} from '../utils/landingGuides';
import { InteractiveVideoGuide } from './InteractiveVideoGuide';

interface LandingPageViewProps {
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  currentUser: UserProfile | null;
  onOpenDestination: (target: Exclude<WorkspaceView, 'landing'> | 'auth') => void;
}

const HERO_IMAGE_SRC = '/src/assets/images/hero_licode_workspace_1796820785417.jpg';
const STORAGE_KEY = 'licode_tutorial_completed_v1';

const CATEGORY_TABS: Array<{ id: ToolCategory; label: string }> = [
  { id: 'all', label: 'All Tools (12)' },
  { id: 'coding', label: 'Coding & Execution' },
  { id: 'ai', label: 'AI & Debugging' },
  { id: 'collaboration', label: 'Collaboration & Git' },
  { id: 'security', label: 'Security & Ops' },
];

const PLATFORM_PILLARS = [
  {
    metric: '14+ Languages',
    title: 'Multi-File Cloud IDE',
    detail:
      'Nested folders, syntax highlighting, resizable split panes, side-by-side Split-Screen, and instant Command Palette navigation.',
  },
  {
    metric: 'O(1) Cached Runs',
    title: 'Native Sandbox Execution',
    detail:
      'Execute Python, TypeScript via in-process esbuild, C/C++, JavaScript, Bash, and in-memory SQL with Scorecard speedup diffs.',
  },
  {
    metric: 'Line-Level AI',
    title: 'Fix-Until-Green & X-Ray',
    detail:
      'Automated compile-and-repair loops, Patience diff previews, Ghost autocomplete, and Python sys.settrace variable stepping.',
  },
  {
    metric: '4 RBAC Roles',
    title: 'Team Security & DevOps',
    detail:
      'Per-file WebSocket sync, Workspace Checkpoints, GitHub & Jira workflows, custom regex plugins, and CI/CD health monitoring.',
  },
];

export function LandingPageView({
  theme,
  onToggleTheme,
  currentUser,
  onOpenDestination,
}: LandingPageViewProps) {
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<ToolCategory>('all');
  const [toolSearch, setToolSearch] = useState('');
  const [activeTutorialIndex, setActiveTutorialIndex] = useState(0);
  const [completedStepIds, setCompletedStepIds] = useState<Set<string>>(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return new Set(parsed.filter((item): item is string => typeof item === 'string'));
        }
      }
    } catch {
      // Ignore storage read issues
    }
    return new Set();
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(completedStepIds)));
    } catch {
      // Ignore storage write issues
    }
  }, [completedStepIds]);

  const filteredTools = useMemo(
    () => filterToolsByCategory(PLATFORM_TOOLS, selectedCategory, toolSearch),
    [selectedCategory, toolSearch]
  );

  const tutorialProgress = useMemo(
    () => computeTutorialProgress(TUTORIAL_STEPS, completedStepIds),
    [completedStepIds]
  );

  const activeStep = TUTORIAL_STEPS[activeTutorialIndex] ?? TUTORIAL_STEPS[0];
  const activeStepDone = completedStepIds.has(activeStep.id);

  const toggleStepCompleted = (stepId: string) => {
    setCompletedStepIds((prev) => {
      const next = new Set(prev);
      if (next.has(stepId)) {
        next.delete(stepId);
      } else {
        next.add(stepId);
      }
      return next;
    });
  };

  const scrollToSection = (sectionId: string) => {
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-[#0B1120] dark:text-slate-100">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0B1120]/95 backdrop-blur-xs">
        <div className="max-w-[1280px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single text wordmark */}
          <a
            href="#overview"
            onClick={(e) => {
              e.preventDefault();
              scrollToSection('overview');
            }}
            className="text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            LiCode
          </a>

          {/* Zone 2: 4 clean single-line text nav links */}
          <nav
            aria-label="Landing page sections"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300"
          >
            <button
              type="button"
              onClick={() => scrollToSection('overview')}
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Overview
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('tools')}
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Tools
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('video-guide')}
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Video Guide
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('tutorial')}
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Tutorial
            </button>
          </nav>

          {/* Zone 3: 1 primary CTA button */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => onOpenDestination('editor')}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Launch Editor</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-[1280px] mx-auto px-6">
        {/* Section 1: Hero & Platform Overview */}
        <section id="overview" className="scroll-mt-20 py-14 lg:py-20 space-y-12">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
            <div className="lg:col-span-7 flex flex-col justify-between space-y-7">
              <div className="space-y-5">
                <p className="text-xs font-medium text-blue-600 dark:text-blue-400">
                  Collaborative Cloud IDE · Debugger · DevOps Workspace
                </p>

                <h1 className="text-[clamp(2.25rem,4vw,3.5rem)] font-bold tracking-tight leading-[1.1] text-slate-950 dark:text-white text-balance">
                  Write, execute, debug, and ship multi-file code from one browser workspace.
                </h1>

                <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
                  LiCode brings together a multi-file code editor, native sandbox execution across 14+ languages, automated AI patch debugging, Algorithm X-Ray variable tracing, Live Web Preview, real-time WebSocket collaboration, and role-based repository management without local installation or setup friction.
                </p>
              </div>

              <div className="space-y-6">
                <div className="flex flex-wrap items-center gap-4">
                  <button
                    type="button"
                    onClick={() => onOpenDestination('editor')}
                    className="inline-flex h-11 items-center gap-2 rounded-lg bg-blue-600 px-6 text-sm font-semibold text-white hover:bg-blue-500 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <span>Open Code Editor</span>
                    <ArrowRight className="h-4 w-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => scrollToSection('video-guide')}
                    className="inline-flex h-11 items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 px-5 text-sm font-medium text-slate-800 dark:text-slate-200 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <PlayCircle className="h-4 w-4" />
                    <span>Watch Video Guide</span>
                  </button>

                  {!currentUser && (
                    <button
                      type="button"
                      onClick={() => onOpenDestination('auth')}
                      className="text-sm font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white underline-offset-4 hover:underline transition-colors whitespace-nowrap cursor-pointer"
                    >
                      Sign In or Claim Admin
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-500 dark:text-slate-400 pt-1">
                  <span>Python, TypeScript, Go, C++, SQL &amp; more</span>
                  <span aria-hidden="true">·</span>
                  <span>Per-file WebSocket sync</span>
                  <span aria-hidden="true">·</span>
                  <span>Automatic rollback checkpoints</span>
                  <span aria-hidden="true">·</span>
                  <span>One-click ZIP export</span>
                </div>
              </div>
            </div>

            {/* Right Visual Anchor (16:9 / full-height balanced architectural frame) */}
            <div className="lg:col-span-5">
              <div className="relative h-full min-h-[280px] rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-[#0E1525]">
                {!heroImgFailed ? (
                  <img
                    src={HERO_IMAGE_SRC}
                    alt="LiCode minimalist dark architectural engineering workstation"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center bg-gradient-to-br from-[#0E1525] via-[#13203A] to-[#0B1120]">
                    <Code2 className="h-10 w-10 text-blue-400 mb-3" />
                    <p className="text-sm font-semibold text-white">LiCode Collaborative Workspace</p>
                    <p className="text-xs text-slate-400 mt-1">
                      Multi-file editing, native execution, and real-time debugging
                    </p>
                  </div>
                )}

                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/90 via-slate-950/55 to-transparent p-5">
                  <p className="text-xs font-mono text-blue-300">
                    Workspace ready in browser
                  </p>
                  <p className="text-sm font-medium text-white mt-0.5">
                    12 integrated engineering tools connected to SQLite &amp; live sandboxes
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Full-Width 4-Column Platform Capabilities Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 pt-2">
            {PLATFORM_PILLARS.map((pillar) => (
              <div
                key={pillar.title}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-5 space-y-2"
              >
                <p className="font-mono text-sm font-semibold text-blue-600 dark:text-blue-400 tabular-nums">
                  {pillar.metric}
                </p>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  {pillar.title}
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  {pillar.detail}
                </p>
              </div>
            ))}
          </div>
        </section>

        <hr className="border-slate-200 dark:border-slate-800" />

        {/* Section 2: Tools Used & Their Respective Tasks */}
        <section id="tools" className="scroll-mt-20 py-16 lg:py-20 space-y-8">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            <div className="space-y-2 max-w-2xl">
              <p className="text-xs font-medium text-blue-600 dark:text-blue-400">
                Complete Platform Toolset
              </p>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 dark:text-white text-balance">
                Every tool inside LiCode and the exact task it performs
              </h2>
              <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 leading-relaxed">
                Browse all 12 built-in tools by workflow category, see where each control lives in the interface, and open any tool directly in your workspace.
              </p>
            </div>

            {/* Filter Input */}
            <div className="relative w-full lg:w-72">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="search"
                value={toolSearch}
                onChange={(e) => setToolSearch(e.target.value)}
                aria-label="Filter tools by name or task"
                placeholder="Filter tools by name or task..."
                className="h-10 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0E1525] pl-9 pr-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Interactive Category Segmented Filter Bar */}
          <div
            role="tablist"
            aria-label="Filter platform tools by category"
            className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#0E1525] p-1 w-fit"
          >
            {CATEGORY_TABS.map((cat) => {
              const active = selectedCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`h-9 rounded-md px-3.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>

          {/* Asymmetric Bento / Catalog Grid */}
          {filteredTools.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-800 py-12 text-center space-y-2">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                No tools matched &ldquo;{toolSearch}&rdquo;.
              </p>
              <button
                type="button"
                onClick={() => {
                  setToolSearch('');
                  setSelectedCategory('all');
                }}
                className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                Reset tool filters
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredTools.map((tool, idx) => {
                const spanTwo =
                  selectedCategory === 'all' && !toolSearch.trim() && (idx === 0 || idx === 3);
                return (
                  <article
                    key={tool.id}
                    className={`rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-6 flex flex-col justify-between gap-5 ${
                      spanTwo ? 'lg:col-span-2' : ''
                    }`}
                  >
                    <div className="space-y-3">
                      <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-mono font-semibold text-blue-600 dark:text-blue-400 tabular-nums">
                          {tool.index}.
                        </span>
                        <span>{tool.categoryLabel}</span>
                      </div>

                      <h3 className="text-lg font-semibold text-slate-950 dark:text-white leading-snug">
                        {tool.name}
                      </h3>

                      <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                        {tool.taskSummary}
                      </p>

                      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        {tool.howItWorks}
                      </p>
                    </div>

                    <div className="pt-4 border-t border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {tool.entryPoint}
                      </span>
                      <button
                        type="button"
                        onClick={() => onOpenDestination(tool.targetView)}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:text-blue-500 transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <span>Open Tool</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <hr className="border-slate-200 dark:border-slate-800" />

        {/* Section 3: Interactive Video Guide */}
        <section id="video-guide" className="scroll-mt-20 py-16 lg:py-20 space-y-8">
          <div className="space-y-2 max-w-2xl">
            <p className="text-xs font-medium text-blue-600 dark:text-blue-400">
              Visual Video Walkthrough
            </p>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 dark:text-white text-balance">
              Watch how to manage every tool and complete tasks step by step
            </h2>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 leading-relaxed">
              Play any chapter below to see live cursor actions, code edits, terminal outputs, captions, and optional voice narration covering all 12 LiCode tools.
            </p>
          </div>

          <InteractiveVideoGuide onOpenDestination={onOpenDestination} />
        </section>

        <hr className="border-slate-200 dark:border-slate-800" />

        {/* Section 4: Interactive Step-by-Step User Tutorial Guide */}
        <section id="tutorial" className="scroll-mt-20 py-16 lg:py-20 space-y-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="space-y-2 max-w-2xl">
              <p className="text-xs font-medium text-blue-600 dark:text-blue-400">
                Interactive User Tutorial
              </p>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 dark:text-white text-balance">
                Follow the 7-step guide to master LiCode in minutes
              </h2>
              <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 leading-relaxed">
                Select any step below for exact click-by-click instructions, mark steps done as you practice, and jump straight into the matching workspace screen.
              </p>
            </div>

            <div className="flex items-center gap-4 shrink-0">
              <div className="text-right">
                <p className="font-mono text-xs font-semibold text-slate-900 dark:text-white tabular-nums">
                  {tutorialProgress.completedCount} / {tutorialProgress.totalCount} steps complete ({tutorialProgress.percent}%)
                </p>
                <div className="mt-1.5 h-2 w-48 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-blue-600 transition-transform origin-left"
                    style={{ width: `${tutorialProgress.percent}%` }}
                  />
                </div>
              </div>
              {tutorialProgress.completedCount > 0 && (
                <button
                  type="button"
                  onClick={() => setCompletedStepIds(new Set())}
                  aria-label="Reset tutorial progress"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Step List */}
            <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] overflow-hidden divide-y divide-slate-200 dark:divide-slate-800">
              {TUTORIAL_STEPS.map((step, idx) => {
                const isSelected = idx === activeTutorialIndex;
                const isDone = completedStepIds.has(step.id);
                return (
                  <button
                    key={step.id}
                    type="button"
                    onClick={() => setActiveTutorialIndex(idx)}
                    className={`w-full text-left px-4 py-3.5 transition-colors flex items-start gap-3 cursor-pointer ${
                      isSelected
                        ? 'bg-blue-600/10 dark:bg-blue-600/15'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <span className="mt-0.5 shrink-0">
                      {isDone ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                      ) : (
                        <Circle
                          className={`h-4 w-4 ${
                            isSelected ? 'text-blue-500' : 'text-slate-400 dark:text-slate-600'
                          }`}
                        />
                      )}
                    </span>
                    <div className="min-w-0">
                      <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        Step {String(step.stepNumber).padStart(2, '0')} · {step.estimatedMinutes} min
                      </p>
                      <p
                        className={`text-sm font-medium leading-snug mt-0.5 ${
                          isSelected
                            ? 'text-blue-700 dark:text-blue-300'
                            : 'text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {step.title}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Active Step Detail Card */}
            <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-6 sm:p-8 space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-mono font-semibold text-blue-600 dark:text-blue-400 tabular-nums">
                      Step {String(activeStep.stepNumber).padStart(2, '0')} of {TUTORIAL_STEPS.length}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{activeStep.estimatedMinutes} min walkthrough</span>
                    <span aria-hidden="true">·</span>
                    <span>{activeStep.toolsUsed.join(', ')}</span>
                  </div>
                  <h3 className="text-xl font-bold text-slate-950 dark:text-white">
                    {activeStep.title}
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {activeStep.goal}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => toggleStepCompleted(activeStep.id)}
                  className={`inline-flex h-10 items-center gap-2 rounded-lg border px-3.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    activeStepDone
                      ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-blue-500'
                  }`}
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>{activeStepDone ? 'Completed' : 'Mark Step Done'}</span>
                </button>
              </div>

              <ol className="space-y-3.5">
                {activeStep.actions.map((action, idx) => (
                  <li key={idx} className="flex items-start gap-3.5 text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                    <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-100 dark:bg-slate-800 font-mono text-xs font-semibold text-blue-600 dark:text-blue-400 tabular-nums">
                      {idx + 1}
                    </span>
                    <span className="pt-0.5">{action}</span>
                  </li>
                ))}
              </ol>

              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0A0F1C] px-4 py-3.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                <span className="font-semibold text-slate-900 dark:text-white">Tip: </span>
                {activeStep.proTip}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={activeTutorialIndex === 0}
                    onClick={() => setActiveTutorialIndex((i) => Math.max(0, i - 1))}
                    className="inline-flex h-10 items-center rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                  >
                    Previous Step
                  </button>
                  <button
                    type="button"
                    disabled={activeTutorialIndex === TUTORIAL_STEPS.length - 1}
                    onClick={() =>
                      setActiveTutorialIndex((i) => Math.min(TUTORIAL_STEPS.length - 1, i + 1))
                    }
                    className="inline-flex h-10 items-center rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                  >
                    Next Step
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => onOpenDestination(activeStep.targetView)}
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-blue-600 px-5 text-xs font-semibold text-white hover:bg-blue-500 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <span>{activeStep.ctaLabel}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#090F1D]">
        <div className="max-w-[1280px] mx-auto px-6 py-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="space-y-1">
            <p className="text-base font-bold text-slate-950 dark:text-white">LiCode</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Collaborative cloud IDE, native code runner, AI debugger, and DevOps workspace.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-5 text-xs font-medium text-slate-600 dark:text-slate-400">
            <button
              type="button"
              onClick={() => onOpenDestination('editor')}
              className="hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              Code Editor
            </button>
            <button
              type="button"
              onClick={() => onOpenDestination('dashboard')}
              className="hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              Health Dashboard
            </button>
            <button
              type="button"
              onClick={() => onOpenDestination('repositories')}
              className="hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              Repositories
            </button>
            <button
              type="button"
              onClick={() => onOpenDestination('integrations')}
              className="hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              Integrations &amp; Plugins
            </button>
            <button
              type="button"
              onClick={() => onOpenDestination('docs')}
              className="hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              Architecture &amp; Docs
            </button>
            <button
              type="button"
              onClick={onToggleTheme}
              className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              <span>{theme === 'dark' ? 'Light Theme' : 'Dark Theme'}</span>
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
