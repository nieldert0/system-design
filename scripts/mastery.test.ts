import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMastery, renderAsciiMap } from '../src/lib/mastery.ts';

const memory = (init: Record<string, string> = {}) => {
  const data = { ...init };
  return {
    getItem: (k: string) => data[k] ?? null,
    setItem: (k: string, v: string) => void (data[k] = v),
  };
};

test('diagnostic caps placement at level 3 and sets focus to lowest subskill', () => {
  const m = createMastery(memory());
  m.placeFromDiagnostic(
    'cap',
    ['a', 'b', 'c'],
    [
      { subskills: ['a'], difficulty: 'hard', correct: true },
      { subskills: ['b'], difficulty: 'easy', correct: false },
      { subskills: ['c'], difficulty: 'standard', correct: true },
    ],
    1000
  );
  const mod = m.getModule('cap')!;
  assert.equal(mod.placed, true);
  assert.equal(mod.subskills.a.level, 3);
  assert.equal(mod.subskills.b.level, 0);
  assert.equal(mod.subskills.c.level, 2);
  assert.equal(mod.currentFocus, 'b');
});

const H = 3_600_000;
const ok = (angle: string, unprompted = false, isReview = false) => ({
  correct: true,
  assisted: false,
  unprompted,
  isReview,
  angle,
});

test('level 4 requires 2+ independent checks and at least 1 unprompted recall', () => {
  const m = createMastery(memory());
  const ids = ['a', 'b'];
  // First unassisted check (not unprompted) -> level 3, not 4
  m.recordProbeAttempt('cap', 'a', 'p1', ok('predict'), ids, 1000);
  assert.equal(m.getModule('cap')!.subskills.a.level, 3);
  // Second distinct unassisted check, still not unprompted -> stays 3
  m.recordProbeAttempt('cap', 'a', 'p2', ok('explain'), ids, 2000);
  assert.equal(m.getModule('cap')!.subskills.a.level, 3);
  // Unprompted recall in a later sitting -> promotes to 4
  m.recordProbeAttempt('cap', 'a', 'p2', ok('explain', true), ids, 2000 + 2 * H);
  assert.equal(m.getModule('cap')!.subskills.a.level, 4);
});

test('level 4 needs checks on two distinct angles', () => {
  const m = createMastery(memory());
  m.recordProbeAttempt('cap', 'a', 'p1', ok('apply'), ['a'], 1000);
  m.recordProbeAttempt('cap', 'a', 'p2', ok('apply', true), ['a'], 1000 + 2 * H);
  assert.equal(m.getModule('cap')!.subskills.a.level, 3);
  m.recordProbeAttempt('cap', 'a', 'p3', ok('flaw', true), ['a'], 1000 + 4 * H);
  assert.equal(m.getModule('cap')!.subskills.a.level, 4);
});

test('an unprompted answer in the same sitting is not delayed recall', () => {
  const m = createMastery(memory());
  m.recordProbeAttempt('cap', 'a', 'p1', ok('predict', true), ['a'], 1000);
  m.recordProbeAttempt('cap', 'a', 'p2', ok('explain', true), ['a'], 60_000);
  assert.equal(m.getModule('cap')!.subskills.a.level, 3);
  // A spaced review counts however soon it comes.
  m.recordProbeAttempt('cap', 'a', 'p3', ok('apply', true, true), ['a'], 120_000);
  assert.equal(m.getModule('cap')!.subskills.a.level, 4);
});

test('assisted checks alone never grant level 4', () => {
  const m = createMastery(memory());
  m.recordProbeAttempt(
    'cap',
    'a',
    'p1',
    { correct: true, assisted: true, unprompted: true, angle: 'predict' },
    ['a'],
    1000
  );
  m.recordProbeAttempt(
    'cap',
    'a',
    'p2',
    { correct: true, assisted: true, unprompted: true, angle: 'predict' },
    ['a'],
    2000
  );
  assert.equal(m.getModule('cap')!.subskills.a.level, 3);
});

test('level 5 requires level 4 + devils advocate + teach-it', () => {
  const m = createMastery(memory());
  m.recordProbeAttempt('cap', 'a', 'p1', ok('predict'), ['a'], 1000);
  m.recordProbeAttempt('cap', 'a', 'p2', ok('explain', true, true), ['a'], 2000);
  assert.equal(m.getModule('cap')!.subskills.a.level, 4);
  m.recordDevilsAdvocate('cap', 'a', true, ['a'], 3000);
  assert.equal(m.getModule('cap')!.subskills.a.level, 4);
  m.recordTeachIt('cap', 'a', true, ['a'], 4000);
  assert.equal(m.getModule('cap')!.subskills.a.level, 5);
});

const reachLevel4 = () => {
  const m = createMastery(memory());
  m.recordProbeAttempt('cap', 'a', 'p1', ok('predict'), ['a'], 1000);
  m.recordProbeAttempt('cap', 'a', 'p2', ok('explain', true, true), ['a'], 2000);
  assert.equal(m.getModule('cap')!.subskills.a.level, 4);
  return m;
};
const missedReview = { correct: false, assisted: true, unprompted: false, isReview: true, angle: 'apply' };

test('after a demotion, one assisted answer does not restore the level', () => {
  const m = reachLevel4();
  m.recordProbeAttempt('cap', 'a', 'p3', missedReview, ['a'], 3000);
  assert.equal(m.getModule('cap')!.subskills.a.level, 3);
  m.recordProbeAttempt('cap', 'a', 'p1', { ...ok('predict'), assisted: true }, ['a'], 4000);
  assert.equal(m.getModule('cap')!.subskills.a.level, 3);
  m.recordProbeAttempt('cap', 'a', 'p1', ok('predict'), ['a'], 5000);
  assert.equal(m.getModule('cap')!.subskills.a.level, 3);
});

test('after a demotion, one unprompted review does not restore the level', () => {
  const m = reachLevel4();
  m.recordProbeAttempt('cap', 'a', 'p3', missedReview, ['a'], 3000);
  m.recordProbeAttempt('cap', 'a', 'p3', ok('apply', true, true), ['a'], 4000);
  assert.equal(m.getModule('cap')!.subskills.a.level, 3);
  m.recordProbeAttempt('cap', 'a', 'p4', ok('flaw', true, true), ['a'], 5000);
  assert.equal(m.getModule('cap')!.subskills.a.level, 4);
});

test('demoted is reported only when the level actually dropped', () => {
  const m = createMastery(memory());
  const res = m.recordProbeAttempt('cap', 'a', 'p1', missedReview, ['a'], 1000);
  assert.equal(res.demoted, false);
  const m4 = reachLevel4();
  assert.equal(m4.recordProbeAttempt('cap', 'a', 'p3', missedReview, ['a'], 3000).demoted, true);
});

test('failed spaced review demotes level by 1 and clears capstone mastery', () => {
  const m = createMastery(memory());
  const ids = ['a'];
  m.recordProbeAttempt(
    'cap',
    'a',
    'p1',
    ok('predict'),
    ids,
    1000
  );
  m.recordProbeAttempt(
    'cap',
    'a',
    'p2',
    ok('explain', true, true),
    ids,
    2000
  );
  m.recordCapstone('cap', true, [], ids, 3000);
  assert.equal(m.isMastered('cap', ids), true);

  m.recordProbeAttempt(
    'cap',
    'a',
    'p1',
    {
      correct: false,
      assisted: false,
      unprompted: true,
      isReview: true,
      angle: 'predict',
      misconceptionTag: 'stale-ca',
    },
    ids,
    4000
  );
  assert.equal(m.getModule('cap')!.subskills.a.level, 3);
  assert.equal(m.isMastered('cap', ids), false);
  assert.deepEqual(m.getModule('cap')!.subskills.a.misconceptions, [
    'stale-ca',
  ]);
});

test('a resumed level 4 can still earn level 5', () => {
  const m1 = reachLevel4();
  const m2 = createMastery(memory());
  m2.importState(m1.serializeState('cap'), 9000);
  m2.recordDevilsAdvocate('cap', 'a', true, ['a'], 9000);
  m2.recordTeachIt('cap', 'a', true, ['a'], 9000);
  assert.equal(m2.getModule('cap')!.subskills.a.level, 5);
});

test('save state and resume from round-trip cleanly', () => {
  const m1 = createMastery(memory());
  m1.placeFromDiagnostic(
    'cap',
    ['a', 'b'],
    [{ subskills: ['a'], difficulty: 'hard', correct: true }],
    1000
  );
  m1.recordProbeAttempt(
    'cap',
    'b',
    'p1',
    {
      correct: false,
      assisted: false,
      unprompted: false,
      misconceptionTag: 'ca-myth',
    },
    ['a', 'b'],
    2000
  );
  const exported = m1.serializeState('cap');
  assert.match(exported, /^resume from:/);

  const m2 = createMastery(memory());
  const count = m2.importState(exported, 5000);
  assert.equal(count, 1);
  assert.equal(m2.getModule('cap')!.subskills.a.level, 3);
  assert.deepEqual(m2.getModule('cap')!.subskills.b.misconceptions, [
    'ca-myth',
  ]);
});

test('ASCII skill map renders block bars and current focus marker', () => {
  const m = createMastery(memory());
  m.placeFromDiagnostic(
    'cap',
    ['a', 'b'],
    [{ subskills: ['a'], difficulty: 'hard', correct: true }],
    1000
  );
  const ascii = renderAsciiMap(
    'CAP theorem',
    [
      { id: 'a', title: 'CP vs AP' },
      { id: 'b', title: 'PACELC' },
    ],
    m.getModule('cap')
  );
  assert.match(ascii, /Topic: CAP theorem/);
  assert.match(ascii, /██████░░░░/);
  assert.match(ascii, /<- current focus/);
});
