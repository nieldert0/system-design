import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  chapterBankToQuestions,
  chapterBankToRecap,
  type ChapterBank,
  type ChapterQuestionRaw,
} from '../src/lib/chapter-bank-schema.ts';
import { checkChapterBank } from './check-content.ts';

const EXPL =
  'Because this is the reason, explained at length so the rule about sixty characters passes.';
const PROMPT = 'Which option is right for this design question?';

const mcq = (
  id: string,
  options = ['Alpha option', 'Bravo option', 'Charl option', 'Delta option'],
  correct = 0,
  kind: 'mcq' | 'scenario' | 'edge-case' = 'mcq'
): ChapterQuestionRaw => ({
  id,
  kind,
  difficulty: 'standard',
  prompt: PROMPT,
  options,
  correct,
  explanation: EXPL,
});
const num = (id: string): ChapterQuestionRaw => ({
  id,
  kind: 'numeric',
  difficulty: 'hard',
  prompt: PROMPT,
  answer: 42,
  unit: 'ms',
  explanation: EXPL,
});

// Valid bank: 14 questions, 2 numeric, 4 scenario/edge, correct index rotates.
function validBank(): ChapterBank {
  const questions: ChapterQuestionRaw[] = [num('n1'), num('n2')];
  for (let i = 0; i < 12; i++)
    questions.push(mcq(`q${i}`, undefined, i % 4, i < 4 ? 'scenario' : 'mcq'));
  return {
    id: 'ch-01',
    title: 'Trade-offs',
    recap: [1, 2, 3, 4].map((i) => ({ title: `T${i}`, summary: `S${i}` })),
    questions,
  };
}
const has = (errs: string[], re: RegExp) =>
  assert.ok(
    errs.some((e) => re.test(e)),
    `expected ${re} in ${errs.join(' | ')}`
  );

test('chapterBankToQuestions converts ids, slug, choice and numeric fields', () => {
  const bank = validBank();
  const qs = chapterBankToQuestions(bank);
  assert.equal(qs.length, 14);
  assert.equal(qs[0].id, 'ch-01:n1');
  assert.equal(qs[0].slug, 'ch-01');
  assert.equal(qs[0].topicTitle, 'Trade-offs');
  assert.equal(qs[0].kind, 'numeric');
  assert.equal(qs[0].tolerance, 0.15);
  assert.equal(qs[0].unit, 'ms');
  assert.equal(qs[2].kind, 'scenario');
  assert.equal(qs[2].options?.length, 4);
  assert.equal(qs[2].correct, 0);
  const recap = chapterBankToRecap(bank);
  assert.deepEqual(recap[1], { id: 'ch-01:r:1', title: 'T2', summary: 'S2' });
});

test('valid bank passes', () => {
  assert.deepEqual(checkChapterBank('ch-01.yaml', validBank(), 14), []);
});

test('requires id, title, recap and question minimums', () => {
  const b = validBank();
  b.title = '';
  b.recap = b.recap.slice(0, 3);
  b.questions = b.questions.slice(0, 5);
  const errs = checkChapterBank('x', b, 14);
  has(errs, /missing title/);
  has(errs, /at least 4 recap/);
  has(errs, /at least 14 questions/);
  has(errs, /at least 4 scenario/);
});

test('requires 2 numeric questions', () => {
  const b = validBank();
  b.questions[0] = mcq('x0', undefined, 1);
  has(checkChapterBank('x', b, 14), /at least 2 numeric/);
});

test('bonus banks need 10 questions and 3 scenarios', () => {
  const b = validBank();
  b.id = 'bonus-typeahead';
  b.questions = b.questions.slice(0, 2).concat(b.questions.slice(3, 11)); // 3 scenario, 10 total
  assert.deepEqual(checkChapterBank('x', b), []);
});

test('duplicate ids, bad kind, difficulty, short prompt/explanation', () => {
  const b = validBank();
  b.questions[5] = { ...b.questions[5], id: 'q0' } as ChapterQuestionRaw;
  b.questions[6] = {
    ...b.questions[6],
    kind: 'essay',
  } as unknown as ChapterQuestionRaw;
  b.questions[7] = {
    ...b.questions[7],
    difficulty: 'easy',
  } as unknown as ChapterQuestionRaw;
  b.questions[8] = {
    ...b.questions[8],
    prompt: 'short?',
    explanation: 'short',
  };
  const errs = checkChapterBank('x', b, 14);
  has(errs, /duplicate question id "q0"/);
  has(errs, /invalid kind "essay"/);
  has(errs, /difficulty must be/);
  has(errs, /prompt must be at least 25/);
  has(errs, /explanation must be at least 60/);
});

test('choice questions need exactly 4 options', () => {
  const b = validBank();
  b.questions[7] = mcq('q5', ['Alpha opt', 'Bravo opt', 'Charl opt']);
  has(checkChapterBank('x', b, 14), /exactly 4 options \(has 3\)/);
});

test('options are capped at 100 chars', () => {
  const b = validBank();
  const long = 'x'.repeat(101);
  b.questions[7] = mcq('q5', [long, long, long, long], 1);
  has(checkChapterBank('x', b, 14), /101 chars \(max 100\)/);
});

test('correct must be 0..3', () => {
  const b = validBank();
  b.questions[7] = mcq('q5', undefined, 4);
  has(checkChapterBank('x', b, 14), /correct must be an integer 0\.\.3/);
});

test('numeric needs a finite answer and a unit', () => {
  const b = validBank();
  b.questions[0] = { ...num('n1'), answer: Infinity, unit: '' };
  const errs = checkChapterBank('x', b, 14);
  has(errs, /finite number/);
  has(errs, /needs a unit/);
});

test('flags right answer over 1.25× the longest wrong (and >= 8 chars more)', () => {
  const b = validBank();
  // right 42, wrong 32: 1.31×, +10 chars; spread 42/32 < 1.55 so only rule 1 fires.
  b.questions[7] = mcq(
    'q5',
    ['a'.repeat(42), 'b'.repeat(32), 'c'.repeat(32), 'd'.repeat(32)],
    0
  );
  const errs = checkChapterBank('x', b, 14);
  has(errs, /over 1\.25×/);
  assert.ok(!errs.some((e) => /spread/.test(e)));
  // Short options: big ratio but under 8 chars more passes.
  b.questions[7] = mcq('q5', ['2,400', '240', '24', '24k'], 0);
  assert.deepEqual(checkChapterBank('x', b, 14), []);
});

test('flags option spread over 1.55× (and >= 14 chars)', () => {
  const b = validBank();
  // Correct is a mid-length option, but one wrong option is much longer.
  b.questions[7] = mcq(
    'q5',
    ['a'.repeat(20), 'b'.repeat(20), 'c'.repeat(36), 'd'.repeat(20)],
    0
  );
  const errs = checkChapterBank('x', b, 14);
  has(errs, /spread 20\.\.36/);
  assert.ok(!errs.some((e) => /1\.25×/.test(e)));
});

test('flags banks where the right answer is strictly longest over 40% of the time', () => {
  const b = validBank();
  const longestRight = (id: string) =>
    mcq(
      id,
      ['Alpha option!', 'Bravo option', 'Charl option', 'Delta option'],
      0
    );
  // 12 choice questions; 5 strictly longest = 41.7%.
  for (let i = 0; i < 5; i++)
    b.questions[2 + i + 4] = longestRight(`q${4 + i}`);
  has(checkChapterBank('x', b, 14), /strictly the longest option in 5\/12/);
  // 4 of 12 = 33% passes.
  b.questions[10] = mcq('q8', undefined, 2);
  assert.deepEqual(checkChapterBank('x', b, 14), []);
});
