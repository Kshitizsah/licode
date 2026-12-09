import React, { useEffect, useState } from 'react';
import {
  Camera,
  Check,
  Copy,
  Film,
  History,
  Play,
  RotateCcw,
  Share2,
  Square,
  X,
} from 'lucide-react';
import type { CheckpointItem, ReplayFrame, SavedReplay } from '../types';

interface HistoryReplayModalProps {
  open: boolean;
  initialTab?: 'checkpoints' | 'replay';
  onClose: () => void;
  checkpoints: CheckpointItem[];
  onCreateCheckpoint: (label: string) => Promise<void>;
  onRestoreCheckpoint: (checkpointId: string) => Promise<void>;
  recording: boolean;
  recordedFrames: ReplayFrame[];
  onToggleRecording: () => void;
  onSaveAndShareReplay: (title: string) => Promise<string | null>;
  loadedReplay: SavedReplay | null;
  onApplyReplayFrame: (code: string) => void;
}

export function HistoryReplayModal({
  open,
  initialTab = 'checkpoints',
  onClose,
  checkpoints,
  onCreateCheckpoint,
  onRestoreCheckpoint,
  recording,
  recordedFrames,
  onToggleRecording,
  onSaveAndShareReplay,
  loadedReplay,
  onApplyReplayFrame,
}: HistoryReplayModalProps) {
  const [tab, setTab] = useState<'checkpoints' | 'replay'>(initialTab);
  const [checkpointLabel, setCheckpointLabel] = useState('');
  const [replayTitle, setReplayTitle] = useState('');
  const [saving, setSaving] = useState(false);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [scrubIdx, setScrubIdx] = useState(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTab(loadedReplay ? 'replay' : initialTab);
    setScrubIdx(0);
    setPlaying(false);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, initialTab, loadedReplay, onClose]);

  const activeFrames = loadedReplay ? loadedReplay.frames : recordedFrames;

  useEffect(() => {
    if (!playing || activeFrames.length <= 1) return;
    const timer = window.setInterval(() => {
      setScrubIdx((prev) => {
        if (prev >= activeFrames.length - 1) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 850);
    return () => window.clearInterval(timer);
  }, [playing, activeFrames.length]);

  if (!open) return null;

  const currentFrame = activeFrames[Math.min(scrubIdx, Math.max(0, activeFrames.length - 1))];

  const handleSaveCheckpoint = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onCreateCheckpoint(checkpointLabel.trim() || `Manual snapshot`);
      setCheckpointLabel('');
    } finally {
      setSaving(false);
    }
  };

  const handlePublishReplay = async () => {
    setSaving(true);
    try {
      const url = await onSaveAndShareReplay(replayTitle.trim() || 'LiCode Debugging Replay');
      if (url) setShareUrl(url);
    } finally {
      setSaving(false);
    }
  };

  const handleCopyShare = async () => {
    if (!shareUrl) return;
    await navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Workspace checkpoints and code replay"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1525]">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setTab('checkpoints')}
              className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium cursor-pointer ${
                tab === 'checkpoints'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <History className="h-3.5 w-3.5 text-blue-500" />
              <span>Checkpoints ({checkpoints.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('replay')}
              className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium cursor-pointer ${
                tab === 'replay'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Film className="h-3.5 w-3.5 text-emerald-500" />
              <span>Code Replay ({activeFrames.length} frames)</span>
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close checkpoints and replay modal"
            className="rounded-md p-1 text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-4">
          {tab === 'checkpoints' && (
            <>
              <form onSubmit={handleSaveCheckpoint} className="flex items-center gap-2">
                <input
                  type="text"
                  value={checkpointLabel}
                  onChange={(e) => setCheckpointLabel(e.target.value)}
                  placeholder="Checkpoint label (e.g. Before refactor)..."
                  className="h-9 flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0A0F1C] px-3 text-xs text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                >
                  <Camera className="h-3.5 w-3.5" />
                  <span>Save Checkpoint</span>
                </button>
              </form>

              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                LiCode automatically creates a safety checkpoint before every AI Auto-Fix, Codex update, or Fix-Until-Green run so you can roll back entire multi-file changes in one click.
              </p>

              {checkpoints.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-800 py-8 text-center text-xs text-slate-500">
                  No checkpoints yet. Save one above or run an AI fix to create an automatic restore point.
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden">
                  {checkpoints.map((cp) => (
                    <div
                      key={cp.id}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-white dark:bg-[#0A0F1C]"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {cp.label}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {cp.summary} · {new Date(cp.created_at).toLocaleTimeString()}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onRestoreCheckpoint(cp.id)}
                        className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 px-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer shrink-0"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Restore</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {tab === 'replay' && (
            <div className="space-y-4">
              {!loadedReplay && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0A0F1C] p-3">
                  <div className="space-y-0.5">
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {recording ? 'Recording live session frames...' : 'Record a Shareable Code Replay'}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Captures edits, runs, and fixes so teammates can scrub through your debugging session.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onToggleRecording}
                    className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-white cursor-pointer ${
                      recording ? 'bg-red-600 hover:bg-red-500' : 'bg-emerald-600 hover:bg-emerald-500'
                    }`}
                  >
                    {recording ? <Square className="h-3.5 w-3.5" /> : <Film className="h-3.5 w-3.5" />}
                    <span>{recording ? 'Stop Recording' : 'Start Recording'}</span>
                  </button>
                </div>
              )}

              {activeFrames.length > 0 ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setPlaying((p) => !p)}
                        className="inline-flex h-8 items-center gap-1 rounded-md bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-500 cursor-pointer"
                      >
                        {playing ? <Square className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                        <span>{playing ? 'Pause' : 'Play'}</span>
                      </button>
                      <span className="font-mono text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                        Frame {Math.min(scrubIdx + 1, activeFrames.length)} / {activeFrames.length}
                        {currentFrame ? ` · ${currentFrame.label}` : ''}
                      </span>
                    </div>
                    {currentFrame && (
                      <button
                        type="button"
                        onClick={() => {
                          onApplyReplayFrame(currentFrame.code);
                          onClose();
                        }}
                        className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 px-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500 cursor-pointer"
                      >
                        <span>Load into Editor</span>
                      </button>
                    )}
                  </div>

                  <input
                    type="range"
                    min={0}
                    max={Math.max(0, activeFrames.length - 1)}
                    value={Math.min(scrubIdx, Math.max(0, activeFrames.length - 1))}
                    onChange={(e) => {
                      setPlaying(false);
                      setScrubIdx(Number(e.target.value));
                    }}
                    aria-label="Replay timeline scrubber"
                    className="w-full accent-blue-600 cursor-pointer"
                  />

                  {currentFrame && (
                    <pre className="max-h-56 overflow-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0A0F1C] p-3 font-mono text-xs text-slate-800 dark:text-slate-200 whitespace-pre">
                      {currentFrame.code}
                    </pre>
                  )}

                  {!loadedReplay && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <input
                        type="text"
                        value={replayTitle}
                        onChange={(e) => setReplayTitle(e.target.value)}
                        placeholder="Replay title..."
                        className="h-9 flex-1 min-w-[180px] rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0A0F1C] px-3 text-xs text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={handlePublishReplay}
                        disabled={saving}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-60 cursor-pointer"
                      >
                        <Share2 className="h-3.5 w-3.5" />
                        <span>Generate Share Link</span>
                      </button>
                    </div>
                  )}

                  {shareUrl && (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/25 px-3 py-2">
                      <span className="font-mono text-xs text-emerald-800 dark:text-emerald-300 truncate">
                        {shareUrl}
                      </span>
                      <button
                        type="button"
                        onClick={handleCopyShare}
                        className="inline-flex h-7 items-center gap-1 rounded-md bg-emerald-600 px-2.5 text-xs font-semibold text-white hover:bg-emerald-500 cursor-pointer shrink-0"
                      >
                        {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                        <span>{copied ? 'Copied' : 'Copy Link'}</span>
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-800 py-8 text-center text-xs text-slate-500">
                  Click &ldquo;Start Recording&rdquo;, edit or run your code, then return here to scrub and share a Code Replay link.
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
