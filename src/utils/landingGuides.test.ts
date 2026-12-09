import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PLATFORM_TOOLS,
  TUTORIAL_STEPS,
  VIDEO_CHAPTERS,
  computeTutorialProgress,
  filterToolsByCategory,
  formatTimecode,
  getActiveVideoScene,
} from './landingGuides.ts';

test('filterToolsByCategory filters accurately by category and keyword query', () => {
  const all = filterToolsByCategory(PLATFORM_TOOLS, 'all');
  assert.equal(all.length, PLATFORM_TOOLS.length);

  const aiOnly = filterToolsByCategory(PLATFORM_TOOLS, 'ai');
  assert.ok(aiOnly.length >= 3);
  assert.ok(aiOnly.every((tool) => tool.category === 'ai'));

  const xrayMatch = filterToolsByCategory(PLATFORM_TOOLS, 'all', 'sys.settrace');
  assert.equal(xrayMatch.length, 1);
  assert.equal(xrayMatch[0].id, 'algorithm-xray');
});

test('computeTutorialProgress calculates exact completion percentage and next step', () => {
  const empty = computeTutorialProgress(TUTORIAL_STEPS, new Set());
  assert.equal(empty.completedCount, 0);
  assert.equal(empty.percent, 0);
  assert.equal(empty.nextStep?.id, TUTORIAL_STEPS[0].id);

  const partial = computeTutorialProgress(
    TUTORIAL_STEPS,
    new Set([TUTORIAL_STEPS[0].id, TUTORIAL_STEPS[1].id])
  );
  assert.equal(partial.completedCount, 2);
  assert.equal(partial.nextStep?.id, TUTORIAL_STEPS[2].id);
  assert.equal(partial.percent, Math.round((2 / TUTORIAL_STEPS.length) * 100));

  const full = computeTutorialProgress(
    TUTORIAL_STEPS,
    new Set(TUTORIAL_STEPS.map((s) => s.id))
  );
  assert.equal(full.percent, 100);
  assert.equal(full.nextStep, null);
});

test('getActiveVideoScene resolves scene index, clamped progress, and formatTimecode', () => {
  const chapter = VIDEO_CHAPTERS[0];
  const start = getActiveVideoScene(chapter, 0);
  assert.equal(start.sceneIndex, 0);
  assert.equal(start.sceneProgress, 0);

  const mid = getActiveVideoScene(chapter, 20);
  assert.equal(mid.sceneIndex, 1);
  assert.ok(mid.sceneProgress > 0 && mid.sceneProgress < 1);

  const end = getActiveVideoScene(chapter, 999);
  assert.equal(end.sceneIndex, chapter.scenes.length - 1);
  assert.equal(end.sceneProgress, 1);

  assert.equal(formatTimecode(0), '00:00');
  assert.equal(formatTimecode(65), '01:05');
  assert.equal(formatTimecode(-4), '00:00');
});
