import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDrillAiPrompt,
  createDrillStore,
  DAY_MS,
  DRILL_KEY,
  type KV,
} from '../src/lib/drill-store.ts';

const mem = (): KV & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
  };
};
const T = 1_000_000_000_000;

test('null, corrupt and throwing storage are safe', () => {
  const a = createDrillStore(null);
  a.recordAnswer('q', 's', true, T);
  assert.equal(a.getQuestion('q')?.attempts, 1);

  const bad = mem();
  bad.data.set(DRILL_KEY, '{not json');
  assert.deepEqual(createDrillStore(bad).getAllStats().totalAnswered, 0);

  const throwing: KV = {
    getItem: () => {
      throw new Error('blocked');
    },
    setItem: () => {
      throw new Error('quota');
    },
  };
  const t = createDrillStore(throwing);
  t.recordAnswer('q', 's', false, T);
  assert.equal(t.getQuestion('q')?.lastCorrect, false);
});

test('persists across instances', () => {
  const kv = mem();
  createDrillStore(kv).recordAnswer('q', 's', true, T);
  assert.equal(createDrillStore(kv).getQuestion('q')?.correct, 1);
});

test('spaced intervals climb only when due; a miss is due immediately', () => {
  const s = createDrillStore(null);
  let q = s.recordAnswer('q', 's', true, T);
  assert.deepEqual([q.intervalStep, q.nextReviewAt], [0, T + DAY_MS]);
  // Early repeat keeps schedule.
  q = s.recordAnswer('q', 's', true, T + 1000);
  assert.deepEqual(
    [q.intervalStep, q.nextReviewAt, q.streak],
    [0, T + DAY_MS, 2]
  );
  const t2 = T + DAY_MS;
  q = s.recordAnswer('q', 's', true, t2);
  assert.deepEqual([q.intervalStep, q.nextReviewAt], [1, t2 + 3 * DAY_MS]);
  q = s.recordAnswer('q', 's', false, t2 + 5);
  assert.deepEqual(
    [
      q.streak,
      q.lastCorrect,
      q.intervalStep,
      q.nextReviewAt,
      q.attempts,
      q.correct,
    ],
    [0, false, 0, t2 + 5, 4, 3]
  );
  assert.equal(s.getDueQuestions(t2 + 5)[0].missed, true);
  q = s.recordAnswer('q', 's', true, t2 + 10);
  assert.deepEqual([q.intervalStep, q.nextReviewAt], [0, t2 + 10 + DAY_MS]);
  // Step caps at 30 days.
  let now = q.nextReviewAt;
  for (let i = 0; i < 8; i++) {
    q = s.recordAnswer('q', 's', true, now);
    now = q.nextReviewAt;
  }
  assert.equal(q.intervalStep, 4);
});

test('flags, topic stats, completion', () => {
  const s = createDrillStore(null);
  assert.equal(s.toggleFlag('f', 'a'), true);
  assert.equal(s.getQuestion('f')?.attempts, 0);
  assert.equal(s.isTopicPracticed('a'), false);
  for (const id of ['1', '2', '3', '4', '5']) s.recordAnswer(id, 'a', true, T);
  let st = s.getTopicStats('a', 10, T);
  assert.deepEqual(
    [st.answered, st.mastered, st.weak, st.flagged, st.pct, st.accuracy],
    [5, 5, 1, 1, 50, 100]
  );
  assert.equal(s.isTopicPracticed('a'), true);
  assert.equal(s.isTopicComplete('a'), false); // flagged → weak
  s.toggleFlag('f', 'a');
  assert.equal(s.isTopicComplete('a'), true);
  s.recordAnswer('6', 'a', false, T);
  assert.equal(s.isTopicComplete('a'), false);
  assert.equal(s.isTopicComplete('a', 7), true); // 5/7 ≥ 0.7
  assert.equal(s.isTopicComplete('a', 3), true);
  st = s.getTopicStats('a', undefined, T);
  assert.equal(st.pct, Math.round((5 / 6) * 100));
  assert.equal(st.due, 1);
  assert.equal(s.getTopicStats('empty').pct, 0);
});

test('due, weak, by slug, all stats, resets', () => {
  const s = createDrillStore(null);
  s.recordAnswer('a1', 'a', true, T);
  s.recordAnswer('b1', 'b', false, T + 10);
  s.recordAnswer('b2', 'b', false, T + 20);
  const later = T + 2 * DAY_MS;
  const due = s.getDueQuestions(later);
  assert.deepEqual(
    due.map((d) => d.questionId),
    ['b1', 'b2', 'a1']
  );
  assert.deepEqual(
    [...s.getDueBySlug(later)],
    [
      ['a', 1],
      ['b', 2],
    ]
  );
  assert.deepEqual(
    s
      .getWeakQuestions()
      .map((w) => w.questionId)
      .sort(),
    ['b1', 'b2']
  );
  const all = s.getAllStats(later);
  assert.deepEqual(
    [
      all.totalAnswered,
      all.totalMastered,
      all.totalWeak,
      all.totalDue,
      all.accuracy,
    ],
    [3, 1, 2, 3, 33]
  );
  s.resetTopic('b');
  assert.equal(s.getAllStats().totalAnswered, 1);
  s.setChapterRead('ch-01', true);
  s.resetAll();
  assert.equal(s.getAllStats().totalAnswered, 0);
  assert.deepEqual(s.getChaptersRead(), []);
});

test('chapters read', () => {
  const s = createDrillStore(null);
  assert.equal(s.toggleChapterRead('ch-01'), true);
  s.setChapterRead('ch-01', true);
  assert.deepEqual(s.getChaptersRead(), ['ch-01']);
  assert.equal(s.isChapterRead('ch-01'), true);
  assert.equal(s.toggleChapterRead('ch-01'), false);
  assert.equal(s.isChapterRead('ch-01'), false);
});

test('serialize and import round trip', () => {
  const s = createDrillStore(null);
  s.recordAnswer('a1', 'a', true, T);
  s.recordAnswer('b1', 'b', false, T);
  s.setChapterRead('ch-02', true);
  const block = s.serializeState();
  assert.match(block, /^resume from:\n```json\n[\s\S]*\n```$/);
  assert.ok(!s.serializeState('a').includes('b1'));

  const t = createDrillStore(null);
  const reply = `old:\n\`\`\`json\n{"nope":1}\n\`\`\`\nnew:\n${block}`;
  assert.equal(t.importState(reply), 2);
  assert.equal(t.getQuestion('b1')?.lastCorrect, false);
  assert.deepEqual(t.getChaptersRead(), ['ch-02']);
  assert.throws(() => t.importState('garbage'));
  assert.throws(() => t.importState('```json\n{"questions": 5}\n```'));
});

test('AI prompt includes weak prompts and state', () => {
  const p = buildDrillAiPrompt('CDN', ['Why TTL?'], 'resume from:\nX');
  assert.match(p, /CDN/);
  assert.match(p, /1\. Why TTL\?/);
  assert.ok(p.endsWith('resume from:\nX'));
  assert.match(buildDrillAiPrompt('x', [], ''), /none recorded/);
});
