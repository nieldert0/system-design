import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMastery, emptySubskill } from '../src/lib/mastery.ts';
import type { ModuleProgress } from '../src/lib/mastery.ts';
import {
  capstoneResult,
  correctOutcome,
  pickCapstoneProbes,
  pickNextStep,
  tellMeOutcome,
  type PickInput,
} from '../src/lib/tutor-session.ts';
import type { TutorBank, TutorProbe } from '../src/lib/tutor.ts';

const D = 86_400_000;
const probe = (id: string, subskill: string): TutorProbe => ({
  id,
  subskill,
  type: 'choice',
  angle: 'apply',
  difficulty: 'standard',
  prompt: id,
  microExplanation: '',
  options: [],
  correct: 0,
});
const bank = {
  module: 'cap',
  subskills: ['a', 'b', 'c'].map((id) => ({ id, title: id })),
  diagnostic: [],
  probes: ['a', 'b', 'c'].flatMap((s) => [
    probe(`${s}1`, s),
    probe(`${s}2`, s),
  ]),
  teachIt: {},
  capstone: { title: '', scenario: '', subskills: [], stages: [] },
} as unknown as TutorBank;

const mod = (
  levels: Record<string, number>,
  extra: Partial<ModuleProgress> = {}
): ModuleProgress => ({
  placed: true,
  target: 4,
  subskills: Object.fromEntries(
    Object.entries(levels).map(([id, level]) => [
      id,
      { ...emptySubskill(), level: level as 0 },
    ])
  ),
  ...extra,
});
const input = (
  m: ModuleProgress,
  over: Partial<PickInput> = {}
): PickInput => ({
  bank,
  mod: m,
  now: 10 * D,
  turnCount: 1,
  recentProbeIds: [],
  seenIntros: [],
  difficulty: 'standard',
  ...over,
});

test('a due review is served before the focus subskill', () => {
  const m = mod({ a: 1, b: 3, c: 3 }, { currentFocus: 'a' });
  m.subskills.c.nextReviewAt = 9 * D;
  const step = pickNextStep(input(m));
  assert.equal(step.kind === 'probe' && step.probe.subskill, 'c');
  assert.equal(step.kind === 'probe' && step.isReview, true);
});

test('a probe mixed in on turn 4 is practice, not a review', () => {
  const m = mod({ a: 1, b: 3, c: 0 }, { currentFocus: 'a' });
  m.subskills.b.nextReviewAt = 20 * D; // not due
  const step = pickNextStep(input(m, { turnCount: 4 }));
  assert.equal(step.kind === 'probe' && step.probe.subskill, 'b');
  assert.equal(step.kind === 'probe' && step.isReview, false);
});

test('mixed-in practice minutes apart does not reach level 4', () => {
  const ms = createMastery(null);
  ms.placeFromDiagnostic(
    'cap',
    ['a', 'b'],
    [{ subskills: ['b'], difficulty: 'hard', correct: true }],
    0
  );
  for (const [i, angle] of ['apply', 'explain'].entries()) {
    const m = ms.getModule('cap')!;
    const step = pickNextStep(
      input(m, { now: 60_000 * (i + 1), turnCount: 4 * (i + 1) })
    );
    assert.ok(step.kind === 'probe' && step.probe.subskill === 'b');
    ms.recordProbeAttempt(
      'cap',
      'b',
      step.probe.id,
      {
        correct: true,
        assisted: false,
        unprompted: true,
        isReview: step.isReview,
        angle,
      },
      ['a', 'b'],
      60_000 * (i + 1)
    );
  }
  assert.equal(ms.getModule('cap')!.subskills.b.level, 3);
});

test('keep drilling a mastered module serves a due subskill first', () => {
  const m = mod({ a: 4, b: 4, c: 4 });
  m.subskills.c.nextReviewAt = 9 * D;
  const step = pickNextStep(input(m, { keepDrilling: true }));
  assert.equal(step.kind === 'probe' && step.probe.subskill, 'c');
});

test('keep drilling with nothing due picks the least recently checked', () => {
  const m = mod({ a: 4, b: 4, c: 4 });
  m.subskills.a.lastCheckedAt = 3;
  m.subskills.b.lastCheckedAt = 1;
  m.subskills.c.lastCheckedAt = 2;
  const step = pickNextStep(input(m, { keepDrilling: true }));
  assert.equal(step.kind === 'probe' && step.probe.subskill, 'b');
});

test("caving to the devil's advocate counts as assisted, not independent", () => {
  const p = probe('a1', 'a');
  const ms = createMastery(null);
  ms.recordProbeAttempt(
    'cap',
    'a',
    'a1',
    correctOutcome({
      probe: p,
      usedAssist: false,
      isReview: false,
      lastExplanationSubskill: null,
      devilsAdvocatePassed: false,
    }),
    ['a']
  );
  const sp = ms.getModule('cap')!.subskills.a;
  assert.deepEqual(sp.independentChecks, []);
  assert.equal(sp.assistedChecks, 1);
});

test('"Just tell me" before answering a review counts as a missed review', () => {
  const p = probe('a1', 'a');
  assert.equal(tellMeOutcome({ probe: p, isReview: false, attempts: 0 }), null);
  assert.equal(tellMeOutcome({ probe: p, isReview: true, attempts: 1 }), null);
  const out = tellMeOutcome({ probe: p, isReview: true, attempts: 0 })!;
  assert.equal(out.correct, false);
  assert.equal(out.isReview, true);
});

test('the final assessment prefers unseen probes and varies on retake', () => {
  const b = {
    ...bank,
    probes: ['a1', 'a2', 'a3'].map((id) => probe(id, 'a')),
    subskills: [{ id: 'a', title: 'a' }],
  } as TutorBank;
  const ids = (seen: string[], attempt: number) =>
    pickCapstoneProbes(b, seen, attempt).map((x) => x.probe.id);
  assert.deepEqual(ids(['a1', 'a3'], 0), ['a2']);
  assert.notDeepEqual(ids(['a1', 'a2', 'a3'], 0), ids(['a1', 'a2', 'a3'], 1));
});

test('a missed integrative stage fails without demoting a subskill', () => {
  assert.deepEqual(capstoneResult(9, 10, [], true), {
    passed: false,
    missed: [],
  });
  assert.deepEqual(capstoneResult(9, 10, ['b'], false), {
    passed: true,
    missed: [],
  });
  assert.deepEqual(capstoneResult(6, 10, ['b'], false), {
    passed: false,
    missed: ['b'],
  });
});

test('picking a due subskill from the skill map serves it as a review', () => {
  const m = mod({ a: 1, b: 3, c: 3 }, { currentFocus: 'a' });
  m.subskills.b.nextReviewAt = 9 * D;
  m.subskills.c.nextReviewAt = 8 * D;
  const step = pickNextStep(input(m, { overrideFocus: 'b' }));
  assert.equal(step.kind === 'probe' && step.probe.subskill, 'b');
  assert.equal(step.kind === 'probe' && step.isReview, true);
});
