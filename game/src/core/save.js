// Save loading and migration. Pure, so it can be tested without a browser.
// The rule: never hand back a save the player can't play. Anything odd starts a fresh shift.
import { STATE_VERSION, createInitialState } from './initialState.js';
import { createPower } from './power.js';
import { endShift } from './shift.js';
import { shiftMinutes } from './story.js';
import { sanitiseTips } from './tips.js';

const PLAYABLE = ['desktop', 'over'];

// Saved puzzle progress laid over the current puzzle definitions (data changes reach old saves).
const mergePuzzles = (fresh, saved) => {
  const puzzles = { ...fresh };
  for (const [id, p] of Object.entries(saved ?? {})) {
    if (!puzzles[id]) continue;
    const { value, history = [], unlocked, solved, failed } = p;
    const by = Array.isArray(p.by) && p.by.length === history.length ? p.by : history.map(() => 'player');
    puzzles[id] = { ...puzzles[id], value, history, by, unlocked: unlocked ?? [], solved: Boolean(solved), failed: Boolean(failed), solvedBy: p.solvedBy ?? (solved ? 'player' : null) };
  }
  return puzzles;
};

// Week 2 (v2) saves: keep what the player did (names, locks, puzzle progress, chat), take
// everything else (new files, power, story) from the fresh data.
const fromV2 = (saved, data) => {
  const fresh = createInitialState(data);
  const files = { ...fresh.files };
  for (const [id, f] of Object.entries(saved.files ?? {})) {
    if (files[id]) files[id] = { ...files[id], name: f.name ?? files[id].name, locked: Boolean(f.locked) };
  }
  const puzzles = mergePuzzles(fresh.puzzles, saved.puzzles);
  const { shiftOver, ...flags } = saved.flags ?? {};
  return {
    ...fresh,
    phase: 'desktop',
    clock: { ...fresh.clock, elapsed: Math.min(fresh.clock.length, saved.clock?.elapsed ?? 0) },
    files,
    puzzles,
    desktop: { positions: { ...fresh.desktop.positions, ...(saved.desktop?.positions ?? {}) } },
    flags,
    log: saved.log ?? [],
    intern: { ...fresh.intern, ...(saved.intern ?? {}) },
    windows: [],
    nextWindowId: saved.nextWindowId ?? 1,
    nextZ: saved.nextZ ?? 1,
    // Old saves don't know which timed beats would have fired, so treat the past as done.
    story: { ...fresh.story, fired: fresh.story.beats.filter((b) => b.at && shiftMinutes(b.at) <= (saved.clock?.elapsed ?? 0)).map((b) => b.id) },
    ...(shiftOver ? { _over: true } : {}),
  };
};

// Week 3 (v3) saves: the same shift carries on. Puzzle and file definitions (hands, quotas,
// BLAME.EXE) and the story text come from the current data; progress comes from the save.
const fromV3 = (saved, data) => {
  const fresh = createInitialState(data);
  const files = { ...fresh.files };
  for (const [id, f] of Object.entries(saved.files ?? {})) {
    if (files[id]) files[id] = { ...files[id], name: f.name ?? files[id].name, locked: Boolean(f.locked), dormant: Boolean(f.dormant) };
  }
  return {
    ...saved,
    version: STATE_VERSION,
    files,
    puzzles: mergePuzzles(fresh.puzzles, saved.puzzles),
    stats: { ...fresh.stats, ...(saved.stats ?? {}) },
    story: { ...fresh.story, fired: saved.story?.fired ?? [] },
    blame: fresh.blame,
  };
};

// Returns a playable state (phase 'desktop' or 'over') or null for "start a fresh game".
export const migrateSave = (saved, data) => {
  try {
    if (!saved || typeof saved !== 'object' || !PLAYABLE.includes(saved.phase)) return null;
    let s;
    if (saved.version === STATE_VERSION) s = saved;
    else if (saved.version === 3) s = fromV3(saved, data);
    else if (saved.version === 2) s = fromV2(saved, data);
    else return null;
    if (!s.files || !s.puzzles || !s.clock || !s.power || !s.intern) return null;
    // Power tuning lives in data, so a saved shift picks up the current balance.
    if (data?.night?.power) s = { ...s, power: { ...s.power, config: createPower(data.night.power).config } };
    const { _over, ...state } = s;
    s = { ...state, tips: sanitiseTips(state.tips) };
    if (s.phase === 'desktop' && !s.blame?.open && (_over || s.clock.elapsed >= s.clock.length)) s = endShift(s, 'clock');
    else if (s.phase === 'desktop' && s.power.level <= 0) s = endShift(s, 'blackout');
    if (s.phase === 'over' && !s.shiftEnd) s = endShift({ ...s, phase: 'desktop' }, 'clock');
    return s;
  } catch {
    return null;
  }
};
