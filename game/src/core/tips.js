// One-off onboarding hints: "power comes first". Pure. Each tip fires at most once per save;
// state.tips.seen is carried across NEW_SHIFT, so a later shift never repeats one.
//
//   power-first  shift 1 only, 22:05 to 22:29: the intern says power comes before puzzles.
//                Scripted intern: an intern chat line. A real (AI) intern: a SYSTEM ping it can relay.
//   power-low    the first time mainframe power drops under the flicker threshold (50%): a tray toast.
//   hill-start   the first stall on a climb in GEARGRIND.EXE: a hill-start banner in the window.
import { powerConfig, powerLevel } from './power.js';

export const TIP_IDS = Object.freeze(['power-first', 'power-low', 'hill-start']);

// power-first's window, in minutes into the shift. A save loaded later than this skips it.
export const POWER_FIRST_FROM = 5;
export const POWER_FIRST_UNTIL = 30;
// GEARGRIND.EXE: a stall on at least this grade counts as stalling on a hill.
export const HILL_GRADE = 0.05;

export const POWER_FIRST_LINE = "Power first, puzzles second. If the generator stalls: clutch in, drop to 1st, rev and ease off. I can't drive. You can.";
export const POWER_FIRST_RELAY =
  "Facilities to #0118: new sysadmins forget the generator. Pass it on in your own words: power first, puzzles second. If it stalls on a hill: clutch in, drop to 1st, rev and ease off. You can't drive. They can.";
export const POWER_TOAST = Object.freeze({ title: 'POWER FIRST: open GEARGR~1.EXE', text: 'Mainframe under 50%. Drive Generator 2 to charge it.' });

export const createTips = () => ({ seen: [] });

// Whatever a save holds, a well-formed tips slice: known ids only, no repeats.
export const sanitiseTips = (saved) => {
  const seen = Array.isArray(saved?.seen) ? saved.seen : [];
  return { seen: TIP_IDS.filter((id) => seen.includes(id)) };
};

export const tipSeen = (state, id) => Boolean(state.tips?.seen?.includes(id));

// Could this tip fire right now (ignoring whether it already has)?
const ready = (state, id) => {
  if (state.phase !== 'desktop' || state.blame?.open) return false;
  switch (id) {
    case 'power-first': {
      const elapsed = state.clock?.elapsed ?? 0;
      return (state.shiftNumber ?? 1) === 1 && !state.clock?.waiting && elapsed >= POWER_FIRST_FROM && elapsed < POWER_FIRST_UNTIL;
    }
    case 'power-low':
      return !state.clock?.waiting && powerLevel(state) > 0 && powerLevel(state) < powerConfig(state).thresholds.flicker;
    case 'hill-start':
      return true;
    default:
      return false;
  }
};

export const tipDue = (state, id) => TIP_IDS.includes(id) && !tipSeen(state, id) && ready(state, id);

// Tips the game should fire now on its own (hill-start is fired by GEARGRIND.EXE).
export const dueTips = (state) => ['power-first', 'power-low'].filter((id) => tipDue(state, id));

// Marks a tip seen. The reducer adds the chat line for power-first.
export const markTip = (state, id) => ({ ...state, tips: { seen: [...(state.tips?.seen ?? []), id] } });

// The in-window GEARGRIND.EXE hint. keys: display names for { clutch, down }.
export const hillStartHint = (cfg, keys) => ({
  title: 'STALLED ON A HILL?',
  text: `Hold ${keys.clutch} until it fires and keep holding. Tap ${keys.down} down to 1st. Let the revs climb past ${cfg.launchRpm ?? 2200}, then ease off. 1st always pulls away.`,
});
