// Content authors tend to put the right answer first, so options are shown in a
// stable, seeded order. Components loop over `displayOrder(...)` and keep using
// the original indexes, so `correct` comparisons are unchanged. Seeded (not
// random) so prerendered HTML and hydration agree and a retry shows the same order.

function hash(seed: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A permutation of 0..n-1 that depends only on `seed`. */
export function displayOrder(n: number, seed: string): number[] {
  const order = Array.from({ length: n }, (_, i) => i);
  const next = rng(hash(seed));
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}
