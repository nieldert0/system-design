// Reactive browser-only Svelte 5 state wrapping `createDrillStore`.
// Hydrated in `+layout.svelte` on mount so SSR prerendering never mismatches.
import { createDrillStore } from './drill-store.js';

const noop = createDrillStore(null);
let real: typeof noop | undefined;
let version = $state(0);

const get = () => {
  void version;
  return real ?? noop;
};
const write = () => real ?? noop;

export function hydrateDrills() {
  let storage: Storage | null = null;
  try {
    storage = window.localStorage;
  } catch {
    // Blocked storage: lives in memory for this visit only.
  }
  real = createDrillStore(storage);
  version++;
}

export const drills = {
  recordAnswer(
    questionId: string,
    slug: string,
    correct: boolean,
    now?: number
  ) {
    const s = write().recordAnswer(questionId, slug, correct, now);
    version++;
    return s;
  },
  toggleFlag(questionId: string, slug: string) {
    const f = write().toggleFlag(questionId, slug);
    version++;
    return f;
  },
  toggleChapterRead(chapterId: string) {
    const r = write().toggleChapterRead(chapterId);
    version++;
    return r;
  },
  setChapterRead(chapterId: string, read: boolean) {
    write().setChapterRead(chapterId, read);
    version++;
  },
  isChapterRead: (chapterId: string) => get().isChapterRead(chapterId),
  getChaptersRead: () => get().getChaptersRead(),
  getQuestion: (questionId: string) => get().getQuestion(questionId),
  getTopicStats: (slug: string, totalQuestions?: number) =>
    get().getTopicStats(slug, totalQuestions),
  isTopicPracticed: (slug: string) => get().isTopicPracticed(slug),
  isTopicComplete: (slug: string, totalQuestions?: number) =>
    get().isTopicComplete(slug, totalQuestions),
  getDueQuestions: (now?: number) => get().getDueQuestions(now),
  getWeakQuestions: () => get().getWeakQuestions(),
  getDueBySlug: (now?: number) => get().getDueBySlug(now),
  getAllStats: () => get().getAllStats(),
  resetTopic(slug: string) {
    write().resetTopic(slug);
    version++;
  },
  resetAll() {
    write().resetAll();
    version++;
  },
  serializeState: (slug?: string) => get().serializeState(slug),
  importState(raw: string) {
    const count = write().importState(raw);
    version++;
    return count;
  },
};
