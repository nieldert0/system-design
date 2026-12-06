import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkAnswerLengths, checkInlineStep } from './answer-quality.ts';

test('a right answer much longer than the wrong ones fails', () => {
  const errs = checkAnswerLengths('m.tutor.yaml', {
    probes: [
      {
        id: 'p1',
        options: [
          { text: 'A long, careful and precise right answer' },
          { text: 'Nope' },
        ],
        correct: 0,
      },
    ],
  });
  assert.equal(errs.length, 1);
  assert.match(errs[0], /^m\.tutor\.yaml probes\[0\] \(p1\): right answer is/);
});

test('options of similar length pass, including nested follow-ups', () =>
  assert.deepEqual(
    checkAnswerLengths('m.tutor.yaml', {
      options: [
        {
          text: 'Cache the result',
          followUp: { options: ['Yes it is', 'No it is not'], correct: 1 },
        },
        { text: 'Shard the table' },
      ],
      correct: 0,
    }),
    []
  ));

test('a follow-up with a length tell is found', () =>
  assert.equal(
    checkAnswerLengths('m.tutor.yaml', {
      options: ['Cache it', 'Shard it'],
      correct: 0,
      followUp: {
        options: ['A much longer and detailed correct reply', 'No'],
        correct: 0,
      },
    }).length,
    1
  ));

test('socratic module without an inline step fails', () => {
  assert.equal(checkInlineStep('m.md', 'Prose only').length, 1);
  assert.deepEqual(
    checkInlineStep('m.md', '<SocraticStep\n\tprompt="x"\n>'),
    []
  );
});

test('short options a few characters apart are not flagged', () =>
  assert.deepEqual(
    checkAnswerLengths('m.tutor.yaml', {
      options: ['2,400', '240'],
      correct: 0,
    }),
    []
  ));
