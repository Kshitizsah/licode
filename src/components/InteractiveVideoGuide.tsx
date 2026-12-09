import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Captions,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { WorkspaceView } from '../types';
import {
  VIDEO_CHAPTERS,
  formatTimecode,
  getActiveVideoScene,
  type VideoChapter,
  type VideoScene,
} from '../utils/landingGuides';

interface InteractiveVideoGuideProps {
  onOpenDestination: (target: Exclude<WorkspaceView, 'landing'> | 'auth') => void;
}

const CANVAS_W = 960;
const CANVAS_H = 540;
const SPEED_OPTIONS = [0.75, 1, 1.5, 2] as const;

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function drawIdeScreencastFrame(
  ctx: CanvasRenderingContext2D,
  chapter: VideoChapter,
  scene: VideoScene,
  sceneProgress: number,
  elapsedSec: number
) {
  ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

  // Obsidian studio background
  ctx.fillStyle = '#090F1D';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  // Outer IDE window frame
  drawRoundedRect(ctx, 18, 16, CANVAS_W - 36, CANVAS_H - 32, 12);
  ctx.fillStyle = '#0E1525';
  ctx.fill();
  ctx.strokeStyle = '#1E293B';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Top Header Bar
  drawRoundedRect(ctx, 18, 16, CANVAS_W - 36, 42, 12);
  ctx.fillStyle = '#111A2E';
  ctx.fill();
  ctx.fillStyle = '#1E293B';
  ctx.fillRect(18, 57, CANVAS_W - 36, 1);

  // Brand mark inside canvas IDE
  drawRoundedRect(ctx, 32, 26, 22, 22, 6);
  ctx.fillStyle = '#2563EB';
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 12px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('</>', 34, 41);

  ctx.fillStyle = '#F8FAFC';
  ctx.font = '700 14px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('LiCode', 62, 42);

  ctx.fillStyle = '#64748B';
  ctx.font = '500 11px "DM Sans", system-ui, sans-serif';
  ctx.fillText(`Workspace  /  ${chapter.category}`, 124, 41);

  // Toolbar action buttons (Run, Analyze, Search, Split, History, ZIP)
  drawRoundedRect(ctx, 392, 25, 86, 24, 6);
  ctx.fillStyle = '#059669';
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '600 11px "DM Sans", system-ui, sans-serif';
  ctx.fillText('Run Code', 411, 41);

  drawRoundedRect(ctx, 488, 25, 118, 24, 6);
  ctx.fillStyle = '#2563EB';
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText('Analyze & Correct', 501, 41);

  // Utility icon buttons in top right
  const utilityLabels = ['Search', 'Split', 'History', 'ZIP'];
  utilityLabels.forEach((lbl, idx) => {
    const bx = 640 + idx * 54;
    drawRoundedRect(ctx, bx, 25, 46, 24, 6);
    ctx.fillStyle = '#162033';
    ctx.fill();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#CBD5E1';
    ctx.font = '500 10px "DM Sans", system-ui, sans-serif';
    ctx.fillText(lbl, bx + 9, 40);
  });

  // Top-right Sign In / Admin button
  drawRoundedRect(ctx, 866, 25, 62, 24, 6);
  ctx.fillStyle = '#1E293B';
  ctx.fill();
  ctx.fillStyle = '#93C5FD';
  ctx.font = '600 10px "DM Sans", system-ui, sans-serif';
  ctx.fillText('Account', 878, 40);

  // Left Explorer Panel
  drawRoundedRect(ctx, 30, 70, 186, 302, 8);
  ctx.fillStyle = '#0A101E';
  ctx.fill();
  ctx.strokeStyle = '#1E293B';
  ctx.stroke();

  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 11px "DM Sans", system-ui, sans-serif';
  ctx.fillText('Explorer', 44, 92);

  ctx.fillStyle = '#60A5FA';
  ctx.font = '600 11px "JetBrains Mono", monospace';
  ctx.fillText('+ File', 158, 92);

  const treeItems = [
    { name: 'src/', indent: 0, folder: true },
    { name: 'main.py', indent: 1, active: true },
    { name: 'tax.py', indent: 1 },
    { name: 'tests/', indent: 0, folder: true },
    { name: 'test_invoice.py', indent: 1 },
    { name: 'web/', indent: 0, folder: true },
    { name: 'index.html', indent: 1 },
    { name: 'README.md', indent: 0 },
  ];

  treeItems.forEach((item, idx) => {
    const y = 114 + idx * 28;
    if (item.active) {
      drawRoundedRect(ctx, 38, y - 14, 170, 22, 5);
      ctx.fillStyle = 'rgba(37, 99, 235, 0.2)';
      ctx.fill();
    }
    ctx.fillStyle = item.active ? '#93C5FD' : item.folder ? '#E2E8F0' : '#94A3B8';
    ctx.font = item.folder
      ? '600 11px "JetBrains Mono", monospace'
      : '500 11px "JetBrains Mono", monospace';
    ctx.fillText(item.name, 46 + item.indent * 14, y);
  });

  // Center Code / Showcase Viewport
  drawRoundedRect(ctx, 228, 70, 488, 302, 8);
  ctx.fillStyle = '#080D1A';
  ctx.fill();
  ctx.strokeStyle = '#1E293B';
  ctx.stroke();

  // Code pane header bar
  ctx.fillStyle = '#0E1629';
  ctx.fillRect(229, 71, 486, 30);
  ctx.fillStyle = '#1E293B';
  ctx.fillRect(228, 101, 488, 1);

  ctx.fillStyle = '#E2E8F0';
  ctx.font = '600 11px "JetBrains Mono", monospace';
  ctx.fillText(scene.title, 242, 90, 275);

  ctx.save();
  ctx.textAlign = 'right';
  ctx.fillStyle = '#60A5FA';
  ctx.font = '500 10px "JetBrains Mono", monospace';
  ctx.fillText(scene.actionLabel, 704, 90, 175);
  ctx.restore();

  // Code lines with smooth progressive typing reveal
  const totalLines = scene.codeLines.length;
  const revealFactor = Math.min(1, sceneProgress * 1.45 + 0.25);
  scene.codeLines.forEach((line, idx) => {
    const rowY = 128 + idx * 34;
    const isActive = scene.activeLine === idx + 1;
    const isRemoved = line.trimStart().startsWith('- ');
    const isAdded = line.trimStart().startsWith('+ ');

    if (isActive && !isRemoved && !isAdded) {
      ctx.fillStyle =
        scene.sceneKind === 'xray-preview'
          ? 'rgba(245, 158, 11, 0.16)'
          : 'rgba(59, 130, 246, 0.14)';
      ctx.fillRect(229, rowY - 17, 486, 26);
    } else if (isRemoved) {
      ctx.fillStyle = 'rgba(239, 68, 68, 0.15)';
      ctx.fillRect(229, rowY - 17, 486, 26);
    } else if (isAdded) {
      ctx.fillStyle = 'rgba(16, 185, 129, 0.15)';
      ctx.fillRect(229, rowY - 17, 486, 26);
    }

    // Gutter line number
    ctx.fillStyle = isActive ? '#F59E0B' : '#475569';
    ctx.font = '500 11px "JetBrains Mono", monospace';
    ctx.fillText(String(idx + 1).padStart(2, ' '), 240, rowY);

    // Progressive character reveal on last line for lively video pacing
    const visibleChars =
      idx === totalLines - 1
        ? Math.max(8, Math.floor(line.length * revealFactor))
        : line.length;
    const textSlice = line.slice(0, visibleChars);

    if (isRemoved) {
      ctx.fillStyle = '#FCA5A5';
    } else if (isAdded) {
      ctx.fillStyle = '#6EE7B7';
    } else if (line.trimStart().startsWith('#') || line.trimStart().startsWith('<!--')) {
      ctx.fillStyle = '#64748B';
    } else if (line.includes('def ') || line.includes('from ') || line.includes('return ')) {
      ctx.fillStyle = '#93C5FD';
    } else {
      ctx.fillStyle = '#E2E8F0';
    }

    ctx.font = '500 12px "JetBrains Mono", monospace';
    ctx.fillText(textSlice, 272, rowY, 430);
  });

  // Right Inspector / Variable Panel
  drawRoundedRect(ctx, 728, 70, 202, 302, 8);
  ctx.fillStyle = '#0A101E';
  ctx.fill();
  ctx.strokeStyle = '#1E293B';
  ctx.stroke();

  ctx.fillStyle = '#F1F5F9';
  ctx.font = '600 12px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(scene.sideInfoTitle, 742, 95);

  ctx.fillStyle = '#1E293B';
  ctx.fillRect(729, 106, 200, 1);

  scene.sideInfoRows.forEach((row, idx) => {
    const ry = 132 + idx * 54;
    drawRoundedRect(ctx, 740, ry - 16, 178, 42, 6);
    ctx.fillStyle = '#111A2E';
    ctx.fill();
    ctx.strokeStyle = '#1E293B';
    ctx.stroke();

    ctx.fillStyle = '#94A3B8';
    ctx.font = '500 10px "DM Sans", system-ui, sans-serif';
    ctx.fillText(row.label, 750, ry);

    ctx.fillStyle =
      row.tone === 'success'
        ? '#34D399'
        : row.tone === 'warn'
        ? '#FBBF24'
        : row.tone === 'accent'
        ? '#60A5FA'
        : '#E2E8F0';
    ctx.font = '600 12px "JetBrains Mono", monospace';
    ctx.fillText(row.value, 750, ry + 18, 158);
  });

  // Bottom Integrated Console
  drawRoundedRect(ctx, 30, 384, CANVAS_W - 60, 126, 8);
  ctx.fillStyle = '#080D1A';
  ctx.fill();
  ctx.strokeStyle = '#1E293B';
  ctx.stroke();

  const consoleTabs = ['Output Terminal', 'Codex & Auto-Fix', 'Algorithm X-Ray', 'Live Preview', 'Problems'];
  const activeTabIdx =
    scene.sceneKind === 'ai-fix'
      ? 1
      : scene.sceneKind === 'xray-preview'
      ? scene.title.includes('Preview')
        ? 3
        : 2
      : 0;

  consoleTabs.forEach((tab, idx) => {
    const tx = 44 + idx * 124;
    if (idx === activeTabIdx) {
      drawRoundedRect(ctx, tx - 6, 392, 116, 22, 5);
      ctx.fillStyle = '#1E293B';
      ctx.fill();
    }
    ctx.fillStyle = idx === activeTabIdx ? '#F8FAFC' : '#64748B';
    ctx.font = '600 10.5px "DM Sans", system-ui, sans-serif';
    ctx.fillText(tab, tx, 407);
  });

  ctx.fillStyle = '#1E293B';
  ctx.fillRect(31, 420, CANVAS_W - 62, 1);

  scene.outputLines.forEach((outLine, idx) => {
    const oy = 444 + idx * 24;
    ctx.fillStyle =
      outLine.includes('Exit 0') || outLine.includes('GREEN') || outLine.includes('95%')
        ? '#34D399'
        : outLine.includes('Error') || outLine.includes('Exit 1')
        ? '#FBBF24'
        : '#CBD5E1';
    ctx.font = '500 11.5px "JetBrains Mono", monospace';
    ctx.fillText(outLine, 46, oy, CANVAS_W - 96);
  });

  // Highlight region callout box (subtle cobalt hairline pulse)
  if (scene.highlightRect) {
    const pulse = 0.55 + 0.35 * Math.sin(elapsedSec * 4.5);
    const rx = scene.highlightRect.x * CANVAS_W;
    const ry = scene.highlightRect.y * CANVAS_H;
    const rw = scene.highlightRect.w * CANVAS_W;
    const rh = scene.highlightRect.h * CANVAS_H;
    drawRoundedRect(ctx, rx, ry, rw, rh, 8);
    ctx.strokeStyle = `rgba(59, 130, 246, ${pulse.toFixed(2)})`;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // Animated tutorial cursor gliding smoothly to target
  const ease = 1 - Math.pow(1 - Math.min(1, sceneProgress * 2.2), 3);
  const startX = CANVAS_W * 0.45;
  const startY = CANVAS_H * 0.52;
  const cx = startX + (scene.cursor.x * CANVAS_W - startX) * ease;
  const cy = startY + (scene.cursor.y * CANVAS_H - startY) * ease;

  if (scene.cursor.clicking && sceneProgress > 0.35) {
    const ringPhase = ((elapsedSec * 1.6) % 1);
    ctx.beginPath();
    ctx.arc(cx, cy, 8 + ringPhase * 20, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(96, 165, 250, ${(1 - ringPhase) * 0.75})`;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // Crisp vector arrow cursor
  ctx.save();
  ctx.translate(cx, cy);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, 18);
  ctx.lineTo(5, 13.5);
  ctx.lineTo(10, 21);
  ctx.lineTo(13, 19.5);
  ctx.lineTo(8, 12);
  ctx.lineTo(14.5, 11.5);
  ctx.closePath();
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.restore();
}

export function InteractiveVideoGuide({ onOpenDestination }: InteractiveVideoGuideProps) {
  const [chapterIndex, setChapterIndex] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<(typeof SPEED_OPTIONS)[number]>(1);
  const [showCaptions, setShowCaptions] = useState(true);
  const [voiceEnabled, setVoiceEnabled] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const playerContainerRef = useRef<HTMLDivElement>(null);
  const lastFrameRef = useRef<number | null>(null);
  const lastSpokenSceneKeyRef = useRef<string>('');

  const activeChapter = VIDEO_CHAPTERS[chapterIndex] ?? VIDEO_CHAPTERS[0];
  const { scene, sceneIndex, sceneProgress } = useMemo(
    () => getActiveVideoScene(activeChapter, currentTime),
    [activeChapter, currentTime]
  );

  const totalDurationSec = useMemo(
    () => VIDEO_CHAPTERS.reduce((sum, ch) => sum + ch.durationSec, 0),
    []
  );

  // Draw crisp retina frame whenever state updates
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== CANVAS_W * dpr || canvas.height !== CANVAS_H * dpr) {
      canvas.width = CANVAS_W * dpr;
      canvas.height = CANVAS_H * dpr;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.scale(dpr, dpr);
    drawIdeScreencastFrame(ctx, activeChapter, scene, sceneProgress, currentTime);
    ctx.restore();
  }, [activeChapter, scene, sceneProgress, currentTime]);

  // Smooth 60fps animation loop ONLY while playing (zero idle CPU)
  useEffect(() => {
    if (!isPlaying) {
      lastFrameRef.current = null;
      return;
    }
    let rafId = 0;
    const tick = (now: number) => {
      if (lastFrameRef.current === null) {
        lastFrameRef.current = now;
      }
      const deltaSec = Math.min(0.1, (now - lastFrameRef.current) / 1000) * speed;
      lastFrameRef.current = now;

      setCurrentTime((prev) => {
        const next = prev + deltaSec;
        if (next >= activeChapter.durationSec) {
          if (chapterIndex < VIDEO_CHAPTERS.length - 1) {
            setChapterIndex((c) => c + 1);
            return 0;
          }
          setIsPlaying(false);
          return activeChapter.durationSec;
        }
        return next;
      });
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, speed, activeChapter.durationSec, chapterIndex]);

  // Optional browser speech synthesis narration synced to active scene
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (!voiceEnabled || !isPlaying) {
      window.speechSynthesis.cancel();
      return;
    }
    const key = `${activeChapter.id}-${sceneIndex}`;
    if (lastSpokenSceneKeyRef.current === key) return;
    lastSpokenSceneKeyRef.current = key;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(scene.narration);
    utterance.rate = Math.min(1.5, Math.max(0.85, speed));
    window.speechSynthesis.speak(utterance);
  }, [voiceEnabled, isPlaying, activeChapter.id, sceneIndex, scene.narration, speed]);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const handleSelectChapter = useCallback((idx: number, autoplay = true) => {
    lastSpokenSceneKeyRef.current = '';
    setChapterIndex(idx);
    setCurrentTime(0);
    setIsPlaying(autoplay);
  }, []);

  const handleTogglePlay = () => {
    if (currentTime >= activeChapter.durationSec - 0.1) {
      setCurrentTime(0);
    }
    setIsPlaying((prev) => !prev);
  };

  const handleFullscreen = () => {
    const el = playerContainerRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      el.requestFullscreen?.().catch(() => {});
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Main Video Player Column */}
      <div className="lg:col-span-8 space-y-4">
        <div
          ref={playerContainerRef}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-[#090F1D] overflow-hidden"
        >
          {/* 16:9 Canvas Screencast Surface */}
          <div
            className="relative aspect-video w-full cursor-pointer select-none bg-[#090F1D]"
            onClick={handleTogglePlay}
          >
            <canvas
              ref={canvasRef}
              aria-label={`Interactive video guide: ${activeChapter.title}`}
              className="w-full h-full block"
            />

            {/* Center Play Overlay when paused */}
            {!isPlaying && (
              <div className="absolute inset-0 flex items-center justify-center bg-slate-950/35 transition-opacity">
                <button
                  type="button"
                  aria-label="Play video guide"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleTogglePlay();
                  }}
                  className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-blue-600 text-white shadow-lg hover:bg-blue-500 transition-transform hover:scale-105 cursor-pointer"
                >
                  <Play className="h-7 w-7 ml-0.5" />
                </button>
              </div>
            )}

            {/* Live Closed Captions with measured contrast scrim */}
            {showCaptions && (
              <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/95 via-slate-950/75 to-transparent px-5 pt-8 pb-3.5">
                <p className="text-xs sm:text-sm font-medium text-slate-100 leading-relaxed max-w-3xl">
                  {scene.caption}
                </p>
              </div>
            )}
          </div>

          {/* Player Control Bar */}
          <div className="border-t border-slate-800 bg-[#0D1424] px-4 py-3 space-y-2.5">
            {/* Scrubber & Scene Markers */}
            <div className="flex items-center gap-3">
              <span className="font-mono text-xs text-slate-300 tabular-nums shrink-0">
                {formatTimecode(currentTime)}
              </span>
              <input
                type="range"
                min={0}
                max={activeChapter.durationSec}
                step={0.2}
                value={currentTime}
                onChange={(e) => {
                  lastSpokenSceneKeyRef.current = '';
                  setCurrentTime(Number(e.target.value));
                }}
                aria-label="Video guide timeline scrubber"
                className="w-full accent-blue-500 cursor-pointer"
              />
              <span className="font-mono text-xs text-slate-400 tabular-nums shrink-0">
                {formatTimecode(activeChapter.durationSec)}
              </span>
            </div>

            {/* Playback Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleTogglePlay}
                  aria-label={isPlaying ? 'Pause video guide' : 'Play video guide'}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white hover:bg-blue-500 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  <span>{isPlaying ? 'Pause' : 'Play'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectChapter(Math.max(0, chapterIndex - 1), isPlaying)}
                  disabled={chapterIndex === 0}
                  aria-label="Previous chapter"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                >
                  <SkipBack className="h-4 w-4" />
                </button>

                <button
                  type="button"
                  onClick={() =>
                    handleSelectChapter(Math.min(VIDEO_CHAPTERS.length - 1, chapterIndex + 1), isPlaying)
                  }
                  disabled={chapterIndex === VIDEO_CHAPTERS.length - 1}
                  aria-label="Next chapter"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                >
                  <SkipForward className="h-4 w-4" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    lastSpokenSceneKeyRef.current = '';
                    setCurrentTime(0);
                    setIsPlaying(true);
                  }}
                  aria-label="Replay current chapter"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const idx = SPEED_OPTIONS.indexOf(speed);
                    setSpeed(SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length]);
                  }}
                  aria-label="Change playback speed"
                  className="inline-flex h-9 items-center rounded-lg border border-slate-700 px-2.5 font-mono text-xs text-slate-200 hover:bg-slate-800 cursor-pointer tabular-nums"
                >
                  {speed}x
                </button>

                <button
                  type="button"
                  onClick={() => setShowCaptions((v) => !v)}
                  aria-label={showCaptions ? 'Hide captions' : 'Show captions'}
                  className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors cursor-pointer ${
                    showCaptions
                      ? 'border-blue-500/60 bg-blue-600/20 text-blue-300'
                      : 'border-slate-700 text-slate-400 hover:bg-slate-800'
                  }`}
                >
                  <Captions className="h-3.5 w-3.5" />
                  <span>CC</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    lastSpokenSceneKeyRef.current = '';
                    setVoiceEnabled((v) => !v);
                  }}
                  aria-label={voiceEnabled ? 'Mute voice narration' : 'Enable voice narration'}
                  className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors cursor-pointer ${
                    voiceEnabled
                      ? 'border-emerald-500/60 bg-emerald-600/20 text-emerald-300'
                      : 'border-slate-700 text-slate-400 hover:bg-slate-800'
                  }`}
                >
                  {voiceEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                  <span className="hidden sm:inline">Voice</span>
                </button>

                <button
                  type="button"
                  onClick={handleFullscreen}
                  aria-label="Toggle fullscreen video guide"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  <Maximize2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Active Chapter Summary & Scene Jump Strip */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-5">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-mono tabular-nums">
                Chapter {String(activeChapter.chapterNumber).padStart(2, '0')}
              </span>
              <span aria-hidden="true">·</span>
              <span>{activeChapter.category}</span>
              <span aria-hidden="true">·</span>
              <span>{activeChapter.toolsCovered.join(', ')}</span>
            </div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              {activeChapter.title}
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              {activeChapter.summary}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenDestination(activeChapter.targetView)}
            className="inline-flex h-10 shrink-0 items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] px-4 text-xs font-semibold text-slate-900 dark:text-slate-100 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors whitespace-nowrap cursor-pointer"
          >
            <span>Practice in Workspace</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Right-Hand Playlist Sidebar */}
      <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Video Guide Chapters
          </h3>
          <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {VIDEO_CHAPTERS.length} chapters · {formatTimecode(totalDurationSec)}
          </span>
        </div>

        <div className="divide-y divide-slate-200 dark:divide-slate-800/80">
          {VIDEO_CHAPTERS.map((ch, idx) => {
            const isActive = idx === chapterIndex;
            return (
              <button
                key={ch.id}
                type="button"
                onClick={() => handleSelectChapter(idx, true)}
                className={`w-full text-left px-5 py-3.5 transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-blue-600/10 dark:bg-blue-600/15'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-mono tabular-nums font-semibold text-blue-600 dark:text-blue-400">
                        {String(ch.chapterNumber).padStart(2, '0')}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{ch.category}</span>
                    </div>
                    <p
                      className={`text-sm font-medium leading-snug ${
                        isActive
                          ? 'text-blue-700 dark:text-blue-300'
                          : 'text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {ch.title}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {ch.toolsCovered.join(' · ')}
                    </p>
                  </div>
                  <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums shrink-0 pt-0.5">
                    {formatTimecode(ch.durationSec)}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
