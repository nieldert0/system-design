import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  lessonPosition,
  moduleNeighbours,
  moduleProgress,
} from '../src/lib/course.ts';
import { findSection, outline } from '../src/lib/outline.ts';

const linux = findSection('linux')!;
const [first, second] = linux.modules.map((m) => m.slug);

test('a fresh module starts at its first lesson', () => {
  const p = moduleProgress(linux, () => false);
  assert.deepEqual(
    [p.done, p.total, p.next?.slug, p.complete],
    [0, 2, first, false]
  );
});

test('continue skips lessons already done, in any order', () => {
  const p = moduleProgress(linux, (s) => s === first);
  assert.equal(p.next?.slug, second);
  const q = moduleProgress(linux, (s) => s === second);
  assert.equal(q.next?.slug, first);
});

test('a module is complete when every lesson is done', () => {
  const p = moduleProgress(linux, () => true);
  assert.deepEqual([p.done, p.next, p.complete], [2, undefined, true]);
});

test('modules are numbered in course order with their neighbours', () => {
  const n = moduleNeighbours('linux');
  assert.equal(n.count, outline.length);
  assert.equal(outline[n.number - 1].slug, 'linux');
  assert.equal(n.prev?.slug, outline[n.number - 2].slug);
  assert.equal(n.next?.slug, outline[n.number].slug);
  assert.equal(moduleNeighbours(outline[0].slug).prev, undefined);
  assert.equal(moduleNeighbours(outline.at(-1)!.slug).next, undefined);
});

test('a lesson knows its module and position', () => {
  const p = lessonPosition(second)!;
  assert.deepEqual([p.section.slug, p.number, p.count], ['linux', 2, 2]);
  assert.equal(lessonPosition('not-a-lesson'), undefined);
});
