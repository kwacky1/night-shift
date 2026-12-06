// Which sound goes with which state change. Pure: no Web Audio here, so node:test can check the
// whole table. main.js plays whatever cuesFor returns after every dispatch.
import { ActionTypes } from '../core/actions.js';
import { powerLevel, powerStatus } from '../core/power.js';

const T = ActionTypes;

// Bit Rot op ticks. The intern's moves come down the line a little lower (the :remote variant).
export const OP_CUES = { shl: 'op:shl', shr: 'op:shr', xor: 'op:xor' };
export const opCue = (op, by) => `${OP_CUES[op?.type] ?? OP_CUES.xor}${by === 'intern' ? ':remote' : ''}`;

export const END_CUES = { clock: 'end:clock', blackout: 'end:blackout' };
export const AUDIT_ENDINGS = ['typing', 'both', 'yourname', 'again', 'management', 'equipment'];
export const auditEndingCue = (id) => `end:audit:${AUDIT_ENDINGS.includes(id) ? id : 'equipment'}`;

// Intern line statuses (ui.internStatus, not game state) and their cues.
export const LINE_CUES = { connecting: 'dialTone', online: 'connect', failed: 'lineBlocked', taken: 'lineBlocked', outdated: 'lineBlocked' };
export const lineCue = (prev, next) => (prev === next ? null : LINE_CUES[next] ?? null);

// Low-power warning beeps: one for LOW, two for BROWNOUT, three for CRITICAL. Only on the way down.
const STATUS_RANK = { ok: 0, flicker: 1, brownout: 2, critical: 3, blackout: 4 };
export const LOW_POWER_CUES = { flicker: 'lowPower1', brownout: 'lowPower2', critical: 'lowPower3' };

// Story alerts get their own sting, not the error ding.
export const STORY_ALERTS = { 'HEAD OFFICE': 'headOffice' };

export const ALL_CUES = [
  'click', 'windowOpen', 'windowClose', 'error', 'rename',
  ...Object.values(OP_CUES).flatMap((c) => [c, `${c}:remote`]), 'noChange', 'sectorRecovered', 'sectorFailed', 'keyUnlock',
  'msgIn', 'msgOut', 'ghost', 'dialTone', 'connect', 'lineBlocked',
  ...Object.values(LOW_POWER_CUES), 'brownoutBuzz', 'stall', 'blackout',
  'headOffice', 'auditOpen', ...Object.values(END_CUES), ...AUDIT_ENDINGS.map(auditEndingCue),
];

// Replays and resets must never set off a burst of sounds.
const SILENT = new Set([T.HYDRATE, T.NEW_SHIFT]);

const puzzleCues = (prev, next, action, out) => {
  for (const [id, p] of Object.entries(next.puzzles ?? {})) {
    const q = prev.puzzles?.[id];
    if (!q || q === p) continue;
    if ((p.history?.length ?? 0) > (q.history?.length ?? 0)) {
      const opIndex = action.type === T.PUZZLE_APPLY_OP && action.puzzleId === id ? action.opIndex : null;
      out.push(opCue(p.ops?.[opIndex], p.by?.at(-1)));
    }
    if ((p.noop?.seq ?? 0) > (q.noop?.seq ?? 0)) out.push('noChange');
    if ((p.unlocked?.length ?? 0) > (q.unlocked?.length ?? 0)) out.push('keyUnlock');
    if (p.solved && !q.solved) out.push('sectorRecovered');
    if (p.failed && !q.failed) out.push('sectorFailed');
  }
};

// A blip per batch of new chat lines. System lines that only narrate something that already has
// its own cue (an intern op, a key, a promotion) stay quiet; #0117 always gets the glitch.
const messageCues = (prev, next, out) => {
  const before = prev.intern?.nextMsgId ?? 0;
  const fresh = (next.intern?.messages ?? []).filter((m) => m.id >= before);
  if (!fresh.length) return;
  if (fresh.some((m) => m.from === 'ghost')) out.push('ghost');
  else if (fresh.some((m) => m.from === 'player')) out.push('msgOut');
  else if (fresh.some((m) => m.from === 'intern') || !out.length) out.push('msgIn');
};

const powerCues = (prev, next, out) => {
  if (next.phase !== 'desktop' || prev.phase !== 'desktop') return;
  const was = powerStatus(prev);
  const now = powerStatus(next);
  const worse = STATUS_RANK[now] > STATUS_RANK[was];
  if (worse && LOW_POWER_CUES[now]) out.push(LOW_POWER_CUES[now]);
  if ((worse && now === 'brownout') || (next.power?.surgeSeq ?? 0) > (prev.power?.surgeSeq ?? 0)) out.push('brownoutBuzz');
  // A running GEARGRIND.EXE reports story stalls back as a stall of its own, so only cough for a
  // story stall here when nobody's driving (otherwise it would cough twice).
  const driven = (next.stats?.stalls ?? 0) > (prev.stats?.stalls ?? 0);
  const story = (next.power?.stallSeq ?? 0) > (prev.power?.stallSeq ?? 0) && !prev.power?.generator?.running;
  if (driven || story) out.push('stall');
};

// The cues for one dispatch, in play order, without repeats.
export const cuesFor = (prev, next, action = {}) => {
  if (!prev || !next || prev === next || SILENT.has(action.type)) return [];
  if (next.phase === 'over' && prev.phase !== 'over') {
    const end = next.shiftEnd ?? {};
    if (end.reason === 'blackout') return ['blackout', END_CUES.blackout];
    if (end.reason === 'audit') return [auditEndingCue(end.ending?.id)];
    return [END_CUES.clock];
  }
  if (next.phase !== 'desktop' || prev.phase !== 'desktop') return [];
  const out = [];
  if (next.windows.length > prev.windows.length) out.push('windowOpen');
  else if (next.windows.length < prev.windows.length) out.push('windowClose');
  if (next.alert && next.alert !== prev.alert) out.push(STORY_ALERTS[next.alert.title] ?? 'error');
  if (next.blame?.open && !prev.blame?.open) out.push('auditOpen');
  if (action.type === T.RENAME_FILE && next.files !== prev.files && !next.alert) out.push('rename');
  puzzleCues(prev, next, action, out);
  messageCues(prev, next, out);
  powerCues(prev, next, out);
  return [...new Set(out)];
};

// The mainframe hum follows mainframe power: quieter, lower and shakier as it drains, silent when
// the mainframe is dark, frozen for the audit, or the shift is over. level is 0..1 of the ambient
// bus, pitch in Hz, wobble 0..1.
export const HUM_HZ = 50;
const WOBBLE = { ok: 0, flicker: 0.2, brownout: 0.5, critical: 1 };
export const ambientFor = (state) => {
  const silent = { level: 0, pitch: HUM_HZ, wobble: 0 };
  if (!state || state.phase !== 'desktop' || state.blame?.open) return silent;
  const status = powerStatus(state);
  if (status === 'blackout') return silent;
  const p = Math.max(0, Math.min(1, powerLevel(state) / 100));
  return {
    level: Math.round((0.25 + 0.75 * p) * 1000) / 1000,
    pitch: Math.round(HUM_HZ * (0.8 + 0.2 * p) * 100) / 100,
    wobble: WOBBLE[status] ?? 0,
  };
};
