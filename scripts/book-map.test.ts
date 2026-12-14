import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bonusCaseStudySlugs,
  bookChapters,
  bookParts,
  chaptersForSlug,
  deepDiveModules,
  findDeepDive,
  findChapter,
  findTrack,
  findTrackUnit,
  allTrackUnits,
  tracks,
  slugsForChapters,
} from '../src/lib/book-map.ts';
import { allModules } from '../src/lib/outline.ts';

const slugs = new Set(allModules.map((m) => m.slug));

test('3 parts and 18 numbered chapters', () => {
  assert.equal(bookParts.length, 3);
  assert.equal(bookChapters.length, 18);
  bookChapters.forEach((c, i) => {
    assert.equal(c.number, i + 1);
    assert.equal(c.id, `ch-${String(i + 1).padStart(2, '0')}`);
    assert.ok(bookParts.some((p) => p.id === c.part));
  });
});

test('every chapter slug exists in the outline', () => {
  for (const c of bookChapters)
    for (const s of c.slugs) assert.ok(slugs.has(s), `${c.id}: ${s}`);
});

test('every bonus case study exists and is not in a chapter', () => {
  for (const s of bonusCaseStudySlugs) {
    assert.ok(slugs.has(s), s);
    assert.deepEqual(chaptersForSlug(s), []);
  }
});

test('helpers', () => {
  assert.equal(findChapter('ch-09')?.title, 'AWS Network Services');
  assert.equal(findChapter('nope'), undefined);
  assert.deepEqual(
    chaptersForSlug('dns').map((c) => c.id),
    ['ch-06', 'ch-09']
  );
  const merged = slugsForChapters(['ch-04', 'ch-09']);
  assert.equal(merged.filter((s) => s === 'cdn').length, 1);
  assert.deepEqual(merged.slice(0, 3), [
    'where-to-cache',
    'cache-strategies-and-eviction',
    'cdn',
  ]);
  assert.deepEqual(slugsForChapters(['missing']), []);
});

test('13 deep dives with unique dd-* ids and outline slugs', () => {
  assert.equal(deepDiveModules.length, 13);
  const ids = deepDiveModules.map((d) => d.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const d of deepDiveModules) {
    assert.match(d.id, /^dd-[a-z0-9-]+$/);
    assert.ok(d.slugs.length > 0, d.id);
    for (const s of d.slugs) assert.ok(slugs.has(s), `${d.id}: ${s}`);
    assert.equal(findDeepDive(d.id), d);
  }
  assert.equal(findDeepDive('nope'), undefined);
});

test('7 tracks cover every chapter, deep dive and bonus exactly once', () => {
  assert.equal(tracks.length, 7);
  const units = allTrackUnits();
  assert.equal(units.length, 37);
  const ids = units.map((u) => u.id);
  assert.equal(new Set(ids).size, ids.length, 'duplicate unit ids');
  const expected = [
    ...bookChapters.map((c) => c.id),
    ...deepDiveModules.map((d) => d.id),
    ...bonusCaseStudySlugs,
  ];
  assert.deepEqual([...ids].sort(), [...expected].sort());
  for (const t of tracks)
    t.units.forEach((u, i) => {
      assert.equal(u.trackId, t.id);
      assert.equal(u.trackTitle, t.title);
      assert.equal(u.number, i + 1);
      assert.equal(u.topics.length, 4, u.id);
      assert.ok(u.incidentLabel.length > 0, u.id);
      if (u.kind === 'chapter') {
        const c = findChapter(u.id)!;
        assert.deepEqual(u.statsSlugs, [c.id, ...c.slugs]);
        assert.equal(u.chapterNumber, c.number);
        assert.equal(u.questionCount, 16);
      } else if (u.kind === 'deep-dive') {
        assert.deepEqual(u.statsSlugs, [u.id]);
        assert.equal(u.questionCount, 16);
      } else {
        assert.deepEqual(u.statsSlugs, [u.id]);
        assert.equal(u.questionCount, 12);
      }
    });
});

test('track helpers', () => {
  assert.equal(findTrack('cybersecurity')?.units.length, 4);
  assert.equal(findTrack('nope'), undefined);
  assert.equal(
    findTrackUnit('dd-caching-deep')?.trackId,
    'advanced-system-design'
  );
  assert.equal(findTrackUnit('payment-system')?.kind, 'bonus');
  assert.equal(findTrackUnit('nope'), undefined);
});
