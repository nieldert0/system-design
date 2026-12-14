import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkNumericAnswer,
  extractQuestions,
  extractRecap,
  selectDrillQuestions,
  type DrillQuestion,
} from '../src/lib/questions.ts';
import type { TutorBank } from '../src/lib/tutor.ts';

const fu = { prompt: 'f', options: ['a', 'b'], correct: 0 };
const bank: TutorBank = {
  module: 'cdn',
  subskills: [
    { id: 's1', title: 'Edge caching', intro: 'Edges cache near users.' },
    { id: 's2', title: 'Invalidation' },
  ],
  diagnostic: [
    {
      id: 'd1',
      difficulty: 'easy',
      subskills: ['s1'],
      prompt: 'Diag?',
      options: ['x', 'y'],
      correct: 1,
    },
    {
      id: 'd2',
      difficulty: 'easy',
      subskills: ['s2'],
      prompt: 'Diag2?',
      options: ['x', 'y'],
      correct: 0,
      explanation: 'Because.',
    },
  ],
  probes: [
    {
      id: 'p1',
      type: 'choice',
      subskill: 's1',
      angle: 'predict',
      difficulty: 'standard',
      prompt: 'What happens on a miss?',
      microExplanation: 'Origin fetch.',
      options: [{ text: 'Origin fetch' }, { text: 'Error', followUp: fu }],
      correct: 0,
      devilsAdvocate: {
        prompt: 'But what if origin is down?',
        options: ['stale', 'fail'],
        correct: 0,
        explanation: 'Serve stale.',
      },
    },
    {
      id: 'p2',
      type: 'numeric',
      subskill: 's2',
      angle: 'apply',
      difficulty: 'hard',
      prompt: 'How many seconds?',
      microExplanation: '60s.',
      answer: 60,
      unit: 's',
      defaultFollowUp: fu,
    },
  ],
  teachIt: {},
  capstone: {
    title: 'Global site',
    scenario: 'You run a global site.',
    subskills: ['s1'],
    stages: [
      {
        type: 'choice',
        prompt: 'Pick TTL',
        options: ['1s', '1h'],
        correct: 1,
        explanation: 'Longer TTL.',
      },
      {
        type: 'numeric',
        prompt: 'Hit ratio %?',
        answer: 90,
        tolerance: 0.1,
        explanation: '90.',
      },
    ],
  },
};

test('extracts every source with the right ids and kinds', () => {
  const qs = extractQuestions('cdn', 'CDN', bank, [
    {
      prompt: 'what happens on a MISS?',
      options: ['a'],
      correct: 0,
      explanation: 'dup',
    },
    { prompt: 'Quiz only', options: ['a', 'b'], correct: 1, explanation: 'q' },
  ]);
  const byId = Object.fromEntries(qs.map((q) => [q.id, q]));
  assert.deepEqual(
    qs.map((q) => q.id),
    [
      'cdn:diag:d1',
      'cdn:diag:d2',
      'cdn:probe:p1',
      'cdn:edge:p1',
      'cdn:probe:p2',
      'cdn:scenario:0',
      'cdn:scenario:1',
      'cdn:quiz:1',
    ]
  );
  assert.equal(byId['cdn:diag:d1'].explanation, 'Edges cache near users.');
  assert.equal(byId['cdn:diag:d2'].explanation, 'Because.');
  assert.deepEqual(byId['cdn:probe:p1'].options, ['Origin fetch', 'Error']);
  assert.equal(byId['cdn:probe:p1'].subskillTitle, 'Edge caching');
  const edge = byId['cdn:edge:p1'];
  assert.equal(edge.kind, 'edge-case');
  assert.equal(edge.difficulty, 'hard');
  assert.equal(edge.scenarioContext, 'What happens on a miss?');
  assert.equal(edge.explanation, 'Serve stale.');
  const num = byId['cdn:probe:p2'];
  assert.equal(num.kind, 'numeric');
  assert.equal(num.tolerance, 0.15);
  assert.equal(num.unit, 's');
  assert.equal(byId['cdn:scenario:1'].tolerance, 0.1);
  assert.equal(byId['cdn:scenario:0'].scenarioTitle, 'Global site');
  assert.equal(byId['cdn:quiz:1'].difficulty, 'standard');
});

test('no bank falls back to quiz only, defaults explanation', () => {
  const qs = extractQuestions('x', 'X', undefined, [
    { prompt: 'P', options: ['a', 'b'], correct: 0, explanation: 'e' },
  ]);
  assert.equal(qs.length, 1);
  assert.equal(qs[0].id, 'x:quiz:0');
  assert.deepEqual(extractQuestions('x', 'X'), []);
  const noIntro = extractQuestions('x', 'X', {
    ...bank,
    subskills: [],
    probes: [],
    capstone: { ...bank.capstone, stages: [] },
  });
  assert.equal(
    noIntro[0].explanation,
    'Review the key concept for this topic.'
  );
});

test('recap from subskills with intros', () => {
  assert.deepEqual(extractRecap(bank), [
    { id: 's1', title: 'Edge caching', summary: 'Edges cache near users.' },
  ]);
  assert.deepEqual(extractRecap(), []);
});

test('numeric answers', () => {
  const q = { answer: 1000, tolerance: 0.1 } as DrillQuestion;
  assert.deepEqual(checkNumericAnswer(q, '1,050'), {
    valid: true,
    correct: true,
  });
  assert.deepEqual(checkNumericAnswer(q, '1200'), {
    valid: true,
    correct: false,
  });
  assert.deepEqual(checkNumericAnswer(q, 'abc'), {
    valid: false,
    correct: false,
  });
  assert.deepEqual(checkNumericAnswer(q, ''), { valid: false, correct: false });
  const zero = { answer: 0, tolerance: 0.5 } as DrillQuestion;
  assert.equal(checkNumericAnswer(zero, '0.4').correct, true);
  assert.equal(checkNumericAnswer(zero, '0.6').correct, false);
  assert.equal(
    checkNumericAnswer({ answer: 100 } as DrillQuestion, '114').correct,
    true
  );
});

test('selection filters, shuffles deterministically, prioritizes and caps', () => {
  const qs = extractQuestions('cdn', 'CDN', bank);
  const a = selectDrillQuestions(qs, { seed: 7 });
  assert.deepEqual(a, selectDrillQuestions(qs, { seed: 7 }));
  assert.equal(a.length, qs.length);
  assert.deepEqual(new Set(a.map((q) => q.id)), new Set(qs.map((q) => q.id)));

  const nums = selectDrillQuestions(qs, { seed: 1, kinds: ['numeric'] });
  assert.deepEqual(
    nums.map((q) => q.id),
    ['cdn:probe:p2']
  );
  const hard = selectDrillQuestions(qs, { seed: 1, difficulty: 'hard' });
  assert.ok(hard.every((q) => q.difficulty === 'hard'));
  assert.equal(
    selectDrillQuestions(qs, { seed: 1, difficulty: 'all' }).length,
    qs.length
  );
  const only = selectDrillQuestions(qs, {
    seed: 1,
    onlyIds: new Set(['cdn:diag:d1']),
  });
  assert.deepEqual(
    only.map((q) => q.id),
    ['cdn:diag:d1']
  );

  const pri = new Set(['cdn:scenario:1', 'cdn:diag:d2']);
  const p = selectDrillQuestions(qs, { seed: 3, prioritizeIds: pri });
  assert.deepEqual(new Set(p.slice(0, 2).map((q) => q.id)), pri);
  assert.equal(selectDrillQuestions(qs, { seed: 3, limit: 3 }).length, 3);
  assert.equal(
    selectDrillQuestions(qs, { seed: 3, limit: 0 }).length,
    qs.length
  );
});
