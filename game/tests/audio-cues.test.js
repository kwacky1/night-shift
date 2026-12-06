// Which state changes make which sound (audio/cues.js). No Web Audio needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { reducer } from '../src/core/reducer.js';
import { actions } from '../src/core/actions.js';
import { createInitialState } from '../src/core/initialState.js';
import { shiftMinutes } from '../src/core/story.js';
import { ALL_CUES, AUDIT_ENDINGS, ambientFor, auditEndingCue, cuesFor, lineCue } from '../src/audio/cues.js';
import { RECIPES } from '../src/audio/synth.js';

const load = async (name) => JSON.parse(await readFile(new URL(`../data/${name}`, import.meta.url), 'utf8'));
const files = await load('files.json');
const puzzles = await load('puzzles.json');
const story = await load('story.json');
const night = await load('night.json');
const blame = await load('blame.json');
const data = { files, puzzles, night: { ...night, power: { ...night.power, drainPerMinute: 0 } }, story, blame };

const desktop = () => [actions.bootComplete(), actions.clockIn()].reduce(reducer, createInitialState(data));
const step = (s, action) => {
  const next = reducer(s, action);
  return { s: next, cues: cuesFor(s, next, action) };
};
const tickTo = (s, hhmm) => step(s, actions.tick((hhmm === '06:00' ? 480 : shiftMinutes(hhmm)) - s.clock.elapsed));
const withPuzzle = (s, id, patch) => ({ ...s, puzzles: { ...s.puzzles, [id]: { ...s.puzzles[id], ...patch } } });
const withPower = (s, level) => ({ ...s, power: { ...s.power, level } });

test('every cue has a synth recipe, and every audit ending has its own cue', () => {
  for (const cue of ALL_CUES) assert.equal(typeof RECIPES[cue], 'function', cue);
  assert.equal(new Set(ALL_CUES).size, ALL_CUES.length);
  assert.deepEqual(blame.endings.map((e) => e.id).sort(), [...AUDIT_ENDINGS].sort());
  for (const id of AUDIT_ENDINGS) assert.equal(auditEndingCue(id), `end:audit:${id}`);
});

test('windows open and close', () => {
  let { s, cues } = step(desktop(), actions.openFile('readme'));
  assert.deepEqual(cues, ['windowOpen']);
  ({ cues } = step(s, actions.closeWindow(s.windows[0].id)));
  assert.deepEqual(cues, ['windowClose']);
});

test('an error box dings; a story alert stings instead', () => {
  const s = desktop();
  assert.deepEqual(step(s, actions.renameFile('readme', 'NOT A VALID NAME')).cues, ['error']);
  assert.deepEqual(step(s, actions.enterKey('badge', 3, '0x1234')).cues, ['error']);
  const { cues } = tickTo(s, '05:00');
  assert.ok(cues.includes('headOffice'));
  assert.ok(!cues.includes('error'));
});

test('renaming a file', () => {
  assert.deepEqual(step(desktop(), actions.renameFile('readme', 'NOTES.TXT')).cues, ['rename']);
});

test('Bit Rot: a tick per op type, lower when the intern does it', () => {
  const s = desktop();
  assert.deepEqual(step(s, actions.applyOp('payroll', 0)).cues, ['op:shl']);
  assert.deepEqual(step(s, actions.applyOp('payroll', 2)).cues, ['op:xor']);
  assert.deepEqual(step(s, actions.applyOp('badge', 1)).cues, ['op:shr']);
  const remote = step(s, { ...actions.applyOp('payroll', 1), actor: 'intern' });
  assert.deepEqual(remote.cues, ['op:shr:remote'], 'the system line about it stays quiet');
});

test('Bit Rot: NO CHANGE, recovered, lost and the keyed unlock', () => {
  const s = desktop();
  assert.deepEqual(step(withPuzzle(s, 'payroll', { value: 0 }), actions.applyOp('payroll', 0)).cues, ['noChange']);
  const solved = step(withPuzzle(s, 'payroll', { value: 0x3c3c ^ 0x0f0f }), actions.applyOp('payroll', 2));
  assert.ok(solved.s.puzzles.payroll.solved);
  assert.deepEqual(solved.cues, ['op:xor', 'sectorRecovered']);
  const nearlyOut = withPuzzle(s, 'payroll', { history: [1, 2, 3, 4, 5], by: Array(5).fill('player') });
  assert.deepEqual(step(nearlyOut, actions.applyOp('payroll', 0)).cues, ['op:shl', 'sectorFailed']);
  assert.deepEqual(step(s, actions.enterKey('badge', 3, '0x0117')).cues, ['keyUnlock']);
});

test('INTERN.EXE: blips in and out, #0117 glitches', () => {
  const s = desktop();
  assert.deepEqual(step(s, actions.chatSend('hello?')).cues, ['msgOut']);
  assert.deepEqual(step(s, actions.chatSend('hi', 'intern', { scripted: true })).cues, ['msgIn']);
  assert.ok(tickTo(s, '22:40').cues.includes('ghost'));
  assert.deepEqual(tickTo(s, '22:05').cues, ['msgIn'], 'Facilities posts');
  assert.deepEqual(step(tickTo(s, '22:06').s, actions.tick(1)).cues, [], 'a quiet minute is quiet');
});

test('intern line cues', () => {
  assert.equal(lineCue('offline', 'connecting'), 'dialTone');
  assert.equal(lineCue('connecting', 'online'), 'connect');
  assert.equal(lineCue('connecting', 'failed'), 'lineBlocked');
  assert.equal(lineCue('online', 'taken'), 'lineBlocked');
  assert.equal(lineCue('connecting', 'outdated'), 'lineBlocked');
  assert.equal(lineCue('online', 'online'), null);
  assert.equal(lineCue('online', 'offline'), null);
});

test('power: warning beeps at each threshold, only on the way down', () => {
  const s = desktop();
  const cross = (from, to) => cuesFor(withPower(s, from), withPower(s, to), actions.tick(1));
  assert.deepEqual(cross(51, 49), ['lowPower1']);
  assert.deepEqual(cross(31, 29), ['lowPower2', 'brownoutBuzz']);
  assert.deepEqual(cross(16, 14), ['lowPower3']);
  assert.deepEqual(cross(80, 10), ['lowPower3'], 'a big drop beeps once, for where it landed');
  assert.deepEqual(cross(49, 51), []);
  assert.deepEqual(cross(14, 16), []);
  assert.deepEqual(cross(45, 44), []);
});

test('power: surge buzz, stall cough and the blackout', () => {
  const s = desktop();
  const surge = tickTo(s, '01:13');
  assert.ok(surge.cues.includes('brownoutBuzz'));
  assert.ok(surge.cues.includes('ghost'));
  assert.ok(tickTo(s, '03:40').cues.includes('stall'), 'story stall with nobody driving');
  const driving = { ...s, power: { ...s.power, generator: { ...s.power.generator, running: true } } };
  assert.ok(!tickTo(driving, '03:40').cues.includes('stall'), 'GEARGRIND.EXE reports that one itself');
  assert.deepEqual(step(s, actions.driveReport({ stalls: 1, stalled: true })).cues, ['stall']);
  const dying = { ...withPower(s, 0.5), power: { ...s.power, level: 0.5, config: { ...s.power.config, drainPerMinute: 1 } } };
  const out = step(dying, actions.tick(5));
  assert.equal(out.s.shiftEnd.reason, 'blackout');
  assert.deepEqual(out.cues, ['blackout', 'end:blackout']);
});

test('story: 05:00 Head Office, 06:00 audit, one cue per ending', () => {
  const at5 = tickTo(desktop(), '05:00');
  const opened = tickTo(reducer(at5.s, actions.dismissAlert()), '06:00');
  assert.ok(opened.s.blame.open);
  assert.ok(opened.cues.includes('auditOpen'));
  const end = (shiftEnd) => cuesFor(opened.s, { ...opened.s, phase: 'over', shiftEnd }, { type: 'BLAME_SUBMIT' });
  for (const id of AUDIT_ENDINGS) assert.deepEqual(end({ reason: 'audit', ending: { id } }), [`end:audit:${id}`]);
  assert.deepEqual(end({ reason: 'clock' }), ['end:clock']);
  assert.deepEqual(end({ reason: 'blackout' }), ['blackout', 'end:blackout']);
});

test('reloads, new shifts and the boot screens are silent', () => {
  const s = desktop();
  const busy = reducer(reducer(s, actions.openFile('readme')), actions.chatSend('hi'));
  assert.deepEqual(cuesFor(s, busy, actions.hydrate(busy)), []);
  assert.deepEqual(cuesFor(busy, createInitialState(data), actions.newShift(createInitialState(data))), []);
  const boot = createInitialState(data);
  assert.deepEqual(cuesFor(boot, reducer(boot, actions.bootComplete()), actions.bootComplete()), []);
  assert.deepEqual(cuesFor(s, s, actions.tick(0)), []);
});

test('the mainframe hum follows power and stops when the mainframe does', () => {
  const s = desktop();
  const levels = [100, 80, 50, 30, 15, 5].map((l) => ambientFor(withPower(s, l)));
  for (let i = 1; i < levels.length; i++) {
    assert.ok(levels[i].level < levels[i - 1].level, 'quieter as power drains');
    assert.ok(levels[i].pitch < levels[i - 1].pitch, 'lower as power drains');
    assert.ok(levels[i].wobble >= levels[i - 1].wobble, 'shakier as power drains');
  }
  assert.ok(levels.every((a) => a.level > 0 && a.level <= 1));
  assert.equal(ambientFor(withPower(s, 0)).level, 0);
  assert.equal(ambientFor(createInitialState(data)).level, 0, 'not on the boot screen');
  assert.equal(ambientFor({ ...s, phase: 'over' }).level, 0);
  assert.equal(ambientFor({ ...s, blame: { ...s.blame, open: true } }).level, 0, 'NS-02 is frozen for the audit');
});
