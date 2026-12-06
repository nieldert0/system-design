import { test } from 'node:test';
import assert from 'node:assert/strict';
import { displayOrder } from '../src/lib/shuffle.ts';

test('display order is a permutation', () => {
  for (const n of [0, 1, 2, 3, 4, 7]) {
    const order = displayOrder(n, `q${n}`);
    assert.deepEqual(
      [...order].sort((a, b) => a - b),
      [...Array(n).keys()]
    );
  }
});

test('the same seed always gives the same order', () =>
  assert.deepEqual(displayOrder(4, 'why udp?'), displayOrder(4, 'why udp?')));

test('the first option lands in every position across many questions', () => {
  const counts = [0, 0, 0, 0];
  for (let i = 0; i < 400; i++)
    counts[displayOrder(4, `prompt ${i}`).indexOf(0)]++;
  for (const c of counts)
    assert.ok(c > 60 && c < 140, `uneven spread ${counts}`);
});
