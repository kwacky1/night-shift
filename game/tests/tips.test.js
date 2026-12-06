import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { reducer } from '../src/core/reducer.js';
import { actions } from '../src/core/actions.js';
import { createInitialState } from '../src/core/initialState.js';
import { migrateSave } from '../src/core/save.js';
import { dueTips, hillStartHint, POWER_FIRST_LINE, POWER_FIRST_RELAY, POWER_TOAST, sanitiseTips, tipDue, tipSeen, TIP_IDS } from '../src/core/tips.js';

const load = async (name) => JSON.parse(await readFile(new URL(`../data/${name}`, import.meta.url), 'utf8'));
const gearbox = await load('gearbox.json');
const data = { files: await load('files.json'), puzzles: await load('puzzles.json'), night: await load('night.json'), story: await load('story.json'), blame: await load('blame.json') };
const noDrain = { ...data, night: { ...data.night, power: { ...data.night.power, drainPerMinute: 0 } } };

const desktop = (d = noDrain) => [actions.bootComplete(), actions.clockIn()].reduce(reducer, createInitialState(d));
const at = (s, minutes) => reducer(s, actions.tick(minutes - s.clock.elapsed));
const withPower = (s, level) => ({ ...s, power: { ...s.power, level } });
const tipLines = (s) => s.intern.messages.filter((m) => m.text === POWER_FIRST_LINE || m.text === POWER_FIRST_RELAY);

test('a fresh game has no tips seen', () => {
  assert.deepEqual(createInitialState(data).tips, { seen: [] });
  assert.deepEqual(TIP_IDS, ['power-first', 'power-low', 'hill-start']);
});

test('power first is due from 22:05 to 22:29 on the first shift only', () => {
  const s = desktop();
  assert.deepEqual(dueTips(s), []);
  assert.deepEqual(dueTips(at(s, 4)), []);
  assert.deepEqual(dueTips(at(s, 5)), ['power-first']);
  assert.deepEqual(dueTips(at(s, 29)), ['power-first']);
  assert.deepEqual(dueTips(at(s, 30)), [], 'a late load skips it rather than nagging later in the night');
  assert.deepEqual(dueTips({ ...at(s, 5), shiftNumber: 2 }), []);
  assert.equal(tipDue({ ...at(s, 5), phase: 'clockin' }, 'power-first'), false);
  assert.equal(tipDue(at(s, 5), 'nonsense'), false);
});

test('the scripted intern says power first once', () => {
  let s = at(desktop(), 5);
  s = reducer(s, actions.showTip('power-first'));
  assert.ok(tipSeen(s, 'power-first'));
  const lines = tipLines(s);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].from, 'intern');
  assert.equal(lines[0].scripted, true);
  assert.equal(lines[0].at, '22:05');
  assert.equal(s.stats.scriptedReplies, 0, 'nobody asked, so it is not a scripted reply');
  assert.equal(reducer(s, actions.showTip('power-first')), s, 'a second fire does nothing');
  assert.deepEqual(dueTips(s), []);
});

test('a real intern gets a SYSTEM line to relay that wakes read_messages', () => {
  let s = at(desktop(), 6);
  s = reducer(s, actions.showTip('power-first', { relay: true }));
  const [line] = tipLines(s);
  assert.equal(line.from, 'system');
  assert.equal(line.text, POWER_FIRST_RELAY);
  assert.equal(line.ping, true);
  assert.equal(reducer(s, actions.showTip('power-first')), s);
});

test('power first is refused when it is not due', () => {
  const s = desktop();
  assert.equal(reducer(s, actions.showTip('power-first')), s);
  const late = at(s, 40);
  assert.equal(reducer(late, actions.showTip('power-first')), late);
  assert.equal(reducer(s, actions.showTip('bogus')), s);
});

test('power low fires the first time power drops under 50%, once', () => {
  let s = at(desktop(), 60);
  assert.equal(tipDue(withPower(s, 50), 'power-low'), false);
  s = withPower(s, 49.5);
  assert.deepEqual(dueTips(s), ['power-low']);
  const fired = reducer(s, actions.showTip('power-low'));
  assert.ok(tipSeen(fired, 'power-low'));
  assert.equal(fired.intern.messages.length, s.intern.messages.length, 'the toast is UI only: no chat line');
  const recovered = withPower(fired, 70);
  assert.deepEqual(dueTips(withPower(recovered, 20)), [], 'a later dip does not bring it back');
  const dipped = withPower(recovered, 20);
  assert.equal(reducer(dipped, actions.showTip('power-low')), dipped);
});

test('hill start fires once, only on the desktop', () => {
  const s = at(desktop(), 60);
  assert.equal(tipDue({ ...s, phase: 'over' }, 'hill-start'), false);
  const fired = reducer(s, actions.showTip('hill-start'));
  assert.ok(tipSeen(fired, 'hill-start'));
  assert.equal(reducer(fired, actions.showTip('hill-start')), fired);
});

test('nothing fires while parked for the audit or during it', () => {
  const s = withPower(at(desktop(), 6), 40);
  assert.deepEqual(dueTips({ ...s, clock: { ...s.clock, waiting: true } }), []);
  assert.deepEqual(dueTips({ ...s, blame: { ...s.blame, open: true } }), []);
});

test('tips seen carry into the next shift and never fire again', () => {
  let s = reducer(at(desktop(), 5), actions.showTip('power-first'));
  s = reducer(withPower(s, 45), actions.showTip('power-low'));
  s = reducer(s, actions.showTip('hill-start'));
  s = reducer(s, actions.tick(480));
  assert.equal(s.phase, 'over');
  s = reducer(s, actions.newShift(createInitialState(noDrain)));
  s = [actions.clockIn()].reduce(reducer, s);
  assert.equal(s.shiftNumber, 2);
  assert.deepEqual(s.tips.seen, ['power-first', 'power-low', 'hill-start']);
  s = withPower(at(s, 5), 40);
  assert.deepEqual(dueTips(s), []);
  assert.equal(tipLines(s).length, 0);
});

test('a second shift never says power first, even if the first never did', () => {
  let s = reducer(desktop(), actions.tick(480));
  s = [actions.newShift(createInitialState(noDrain)), actions.clockIn()].reduce(reducer, s);
  s = at(s, 5);
  assert.equal(tipDue(s, 'power-first'), false);
  assert.equal(tipDue(withPower(s, 40), 'power-low'), true, 'power low has not been shown in this save yet');
});

test('saves keep the tips seen; old saves and junk get a clean slice', () => {
  const s = reducer(at(desktop(), 5), actions.showTip('power-first'));
  const loaded = migrateSave(JSON.parse(JSON.stringify(s)), noDrain);
  assert.deepEqual(loaded.tips, { seen: ['power-first'] });
  assert.deepEqual(dueTips(loaded), []);
  const { tips, ...old } = JSON.parse(JSON.stringify(at(desktop(), 5)));
  assert.deepEqual(migrateSave(old, noDrain).tips, { seen: [] });
  assert.deepEqual(migrateSave({ ...old, tips: { seen: ['hill-start', 'evil', 'hill-start', 7] } }, noDrain).tips, { seen: ['hill-start'] });
  assert.deepEqual(migrateSave({ ...old, tips: 'nope' }, noDrain).tips, { seen: [] });
  assert.deepEqual(sanitiseTips(undefined), { seen: [] });
});

test('the hill start hint uses the bindings and launch revs, and spoils nothing', () => {
  const { title, text } = hillStartHint(gearbox, { clutch: 'Space', down: 'Left Shift' });
  assert.equal(title, 'STALLED ON A HILL?');
  assert.match(text, /Hold Space/);
  assert.match(text, /Tap Left Shift down to 1st/);
  assert.match(text, new RegExp(`past ${gearbox.launchRpm}`));
  assert.ok(text.length <= 200);
  const copy = [POWER_FIRST_LINE, POWER_FIRST_RELAY, POWER_TOAST.title, POWER_TOAST.text, text].join(' ');
  assert.ok(POWER_FIRST_LINE.length <= 280 && POWER_FIRST_RELAY.length <= 280, 'fits a chat bubble');
  for (const word of [/0117/, /BLAME/i, /audit/i, /TIMECLK/i, /GENSET/i, /PAYROLL/i, /SHIFTLOG/i, /key/i]) assert.doesNotMatch(copy, word);
});
