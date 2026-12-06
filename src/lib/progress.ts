// Quiz progress and study-plan tier, kept in browser storage.
// Survives storage that is empty, corrupted, missing or throwing: it then lives in memory for the session.

export const PASS_THRESHOLD = 0.8;
export const TIERS = ['short', 'medium', 'long'] as const;
export type Tier = (typeof TIERS)[number];

type KV = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};
/** `read`: lessons the learner reached the end of (docs/adr/0003). */
type State = { scores: Record<string, number>; read: string[]; tier?: Tier };

const KEY = 'sdn-progress';

function parse(raw: string | null): State {
  try {
    const v = JSON.parse(raw ?? '');
    const scores: Record<string, number> = {};
    if (v && typeof v.scores === 'object' && !Array.isArray(v.scores))
      for (const [k, s] of Object.entries(v.scores))
        if (typeof s === 'number' && s >= 0 && s <= 1) scores[k] = s;
    const read = Array.isArray(v?.read)
      ? v.read.filter((x: unknown) => typeof x === 'string')
      : [];
    return {
      scores,
      read,
      tier: TIERS.includes(v?.tier) ? v.tier : undefined,
    };
  } catch {
    return { scores: {}, read: [] };
  }
}

export function createProgress(storage: KV | null) {
  let state: State;
  try {
    state = parse(storage?.getItem(KEY) ?? null);
  } catch {
    state = { scores: {}, read: [] };
  }
  const save = () => {
    try {
      storage?.setItem(KEY, JSON.stringify(state));
    } catch {
      // Blocked or full: keep the in-memory state.
    }
  };
  const bestScore = (slug: string): number | undefined => state.scores[slug];
  const isPassed = (slug: string) => (bestScore(slug) ?? 0) >= PASS_THRESHOLD;

  return {
    recordScore(slug: string, correct: number, total: number) {
      const score = total > 0 ? correct / total : 0;
      if (score > (bestScore(slug) ?? -1)) {
        state.scores[slug] = score;
        save();
      }
    },
    bestScore,
    isPassed,
    isRead: (slug: string) => state.read.includes(slug),
    markRead(slug: string) {
      if (state.read.includes(slug)) return;
      state.read.push(slug);
      save();
    },
    getTier: () => state.tier,
    setTier(tier: Tier) {
      state.tier = tier;
      save();
    },
    /** First slug of the tier's list whose quiz isn't passed yet. */
    nextUnfinished: (tierSlugs: string[]) =>
      tierSlugs.find((s) => !isPassed(s)),
  };
}
