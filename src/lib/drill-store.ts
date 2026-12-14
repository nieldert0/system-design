// Per-question drill progress with spaced review, plus which book chapters were read.
// Pure: storage is injected, and a null, corrupt or throwing store just means memory only.

export type KV = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

export type QuestionStats = {
  slug: string;
  attempts: number;
  correct: number;
  streak: number;
  lastCorrect: boolean;
  flagged: boolean;
  lastAnsweredAt: number;
  nextReviewAt: number;
  intervalStep: number;
};

export type DrillState = {
  version: 1;
  chaptersRead: string[];
  questions: Record<string, QuestionStats>;
};

export type TopicStats = {
  answered: number;
  mastered: number;
  weak: number;
  due: number;
  flagged: number;
  accuracy: number;
  pct: number;
};

export type DueQuestion = {
  questionId: string;
  slug: string;
  overdueMs: number;
  missed: boolean;
  flagged: boolean;
};

export type WeakQuestion = {
  questionId: string;
  slug: string;
  missed: boolean;
  flagged: boolean;
};

export const DRILL_KEY = 'sdn-drills';
export const DAY_MS = 86_400_000;
export const INTERVALS_DAYS = [1, 3, 7, 14, 30];

const empty = (): DrillState => ({
  version: 1,
  chaptersRead: [],
  questions: {},
});

const blankStats = (slug: string): QuestionStats => ({
  slug,
  attempts: 0,
  correct: 0,
  streak: 0,
  lastCorrect: false,
  flagged: false,
  lastAnsweredAt: 0,
  nextReviewAt: 0,
  intervalStep: 0,
});

const num = (v: unknown, d = 0) =>
  typeof v === 'number' && Number.isFinite(v) ? v : d;

function sanitizeStats(raw: unknown): QuestionStats | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.slug !== 'string' || !r.slug) return undefined;
  return {
    slug: r.slug,
    attempts: num(r.attempts),
    correct: num(r.correct),
    streak: num(r.streak),
    lastCorrect: r.lastCorrect === true,
    flagged: r.flagged === true,
    lastAnsweredAt: num(r.lastAnsweredAt),
    nextReviewAt: num(r.nextReviewAt),
    intervalStep: Math.min(
      INTERVALS_DAYS.length - 1,
      Math.max(0, num(r.intervalStep))
    ),
  };
}

function sanitizeState(raw: unknown): DrillState | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  if (!r.questions || typeof r.questions !== 'object') return undefined;
  const state = empty();
  if (Array.isArray(r.chaptersRead))
    state.chaptersRead = [
      ...new Set(r.chaptersRead.filter((c) => typeof c === 'string')),
    ] as string[];
  for (const [id, s] of Object.entries(r.questions as object)) {
    const clean = sanitizeStats(s);
    if (clean) state.questions[id] = clean;
  }
  return state;
}

/** The last fenced JSON block that parses as drill state, then text after "resume from:", then the whole text. */
function findStateBlock(raw: string): DrillState | undefined {
  const fences = [...raw.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)].map(
    (f) => f[1]
  );
  const after = raw
    .split(/resume from:/i)
    .slice(1)
    .at(-1);
  for (const text of [...fences.reverse(), after, raw]) {
    if (!text) continue;
    try {
      const s = sanitizeState(JSON.parse(text.trim()));
      if (s) return s;
    } catch {
      // try the next candidate
    }
  }
  return undefined;
}

export function createDrillStore(storage: KV | null) {
  let state = load();

  function load(): DrillState {
    try {
      const raw = storage?.getItem(DRILL_KEY);
      if (!raw) return empty();
      return sanitizeState(JSON.parse(raw)) ?? empty();
    } catch {
      return empty();
    }
  }

  function save() {
    try {
      storage?.setItem(DRILL_KEY, JSON.stringify(state));
    } catch {
      // Quota or blocked storage: keep going in memory.
    }
  }

  const entries = (slug?: string) =>
    Object.entries(state.questions).filter(
      ([, s]) => slug === undefined || s.slug === slug
    );

  const isMastered = (s: QuestionStats) => s.lastCorrect && s.streak >= 1;
  const isWeak = (s: QuestionStats) =>
    (s.attempts > 0 && !s.lastCorrect) || s.flagged;
  const isDue = (s: QuestionStats, now: number) =>
    s.nextReviewAt > 0 && s.nextReviewAt <= now;

  function getTopicStats(
    slug: string,
    totalQuestions?: number,
    now = Date.now()
  ): TopicStats {
    let answered = 0,
      mastered = 0,
      weak = 0,
      due = 0,
      flagged = 0,
      attempts = 0,
      correct = 0;
    for (const [, s] of entries(slug)) {
      if (s.attempts > 0) answered++;
      if (isMastered(s)) mastered++;
      if (isWeak(s)) weak++;
      if (isDue(s, now)) due++;
      if (s.flagged) flagged++;
      attempts += s.attempts;
      correct += s.correct;
    }
    const pct = totalQuestions
      ? Math.round((mastered / totalQuestions) * 100)
      : answered
        ? Math.round((mastered / answered) * 100)
        : 0;
    return {
      answered,
      mastered,
      weak,
      due,
      flagged,
      accuracy: attempts ? Math.round((correct / attempts) * 100) : 0,
      pct: Math.min(100, pct),
    };
  }

  function setChapterRead(chapterId: string, read: boolean) {
    const has = state.chaptersRead.includes(chapterId);
    if (read && !has) state.chaptersRead.push(chapterId);
    else if (!read && has)
      state.chaptersRead = state.chaptersRead.filter((c) => c !== chapterId);
    else return;
    save();
  }

  return {
    recordAnswer(
      questionId: string,
      slug: string,
      correct: boolean,
      now = Date.now()
    ) {
      const prev = state.questions[questionId] ?? blankStats(slug);
      const s: QuestionStats = { ...prev, slug, attempts: prev.attempts + 1 };
      s.lastAnsweredAt = now;
      if (correct) {
        s.correct = prev.correct + 1;
        s.streak = prev.streak + 1;
        const fresh = prev.attempts === 0 || !prev.lastCorrect;
        if (fresh) {
          s.intervalStep = 0;
          s.nextReviewAt = now + INTERVALS_DAYS[0] * DAY_MS;
        } else if (isDue(prev, now) || prev.nextReviewAt === 0) {
          s.intervalStep = Math.min(
            INTERVALS_DAYS.length - 1,
            prev.intervalStep + 1
          );
          s.nextReviewAt = now + INTERVALS_DAYS[s.intervalStep] * DAY_MS;
        }
        // Answered again before it was due: keep the schedule.
        s.lastCorrect = true;
      } else {
        s.streak = 0;
        s.lastCorrect = false;
        s.intervalStep = 0;
        s.nextReviewAt = now;
      }
      state.questions[questionId] = s;
      save();
      return s;
    },

    toggleFlag(questionId: string, slug: string) {
      const s = state.questions[questionId] ?? blankStats(slug);
      state.questions[questionId] = { ...s, flagged: !s.flagged };
      save();
      return state.questions[questionId].flagged;
    },

    setChapterRead,
    toggleChapterRead(chapterId: string) {
      const next = !state.chaptersRead.includes(chapterId);
      setChapterRead(chapterId, next);
      return next;
    },
    isChapterRead: (chapterId: string) =>
      state.chaptersRead.includes(chapterId),
    getChaptersRead: () => [...state.chaptersRead],

    getQuestion: (questionId: string): QuestionStats | undefined =>
      state.questions[questionId],

    getTopicStats,

    isTopicPracticed: (slug: string) => getTopicStats(slug).answered >= 1,

    isTopicComplete(slug: string, totalQuestions?: number) {
      const t = getTopicStats(slug, totalQuestions);
      if (totalQuestions && t.mastered / totalQuestions >= 0.7) return true;
      return (
        t.mastered > 0 &&
        t.mastered >= Math.min(5, totalQuestions ?? 5) &&
        t.weak === 0
      );
    },

    getDueQuestions(now = Date.now()): DueQuestion[] {
      return entries()
        .filter(([, s]) => isDue(s, now))
        .map(([questionId, s]) => ({
          questionId,
          slug: s.slug,
          overdueMs: now - s.nextReviewAt,
          missed: !s.lastCorrect,
          flagged: s.flagged,
        }))
        .sort(
          (a, b) =>
            Number(b.missed) - Number(a.missed) || b.overdueMs - a.overdueMs
        );
    },

    getWeakQuestions(): WeakQuestion[] {
      return entries()
        .filter(([, s]) => isWeak(s))
        .map(([questionId, s]) => ({
          questionId,
          slug: s.slug,
          missed: s.attempts > 0 && !s.lastCorrect,
          flagged: s.flagged,
        }));
    },

    getDueBySlug(now = Date.now()) {
      const m = new Map<string, number>();
      for (const [, s] of entries())
        if (isDue(s, now)) m.set(s.slug, (m.get(s.slug) ?? 0) + 1);
      return m;
    },

    getAllStats(now = Date.now()) {
      let totalAnswered = 0,
        totalMastered = 0,
        totalWeak = 0,
        totalDue = 0,
        totalFlagged = 0,
        attempts = 0,
        correct = 0;
      for (const [, s] of entries()) {
        if (s.attempts > 0) totalAnswered++;
        if (isMastered(s)) totalMastered++;
        if (isWeak(s)) totalWeak++;
        if (isDue(s, now)) totalDue++;
        if (s.flagged) totalFlagged++;
        attempts += s.attempts;
        correct += s.correct;
      }
      return {
        totalAnswered,
        totalMastered,
        totalWeak,
        totalDue,
        totalFlagged,
        accuracy: attempts ? Math.round((correct / attempts) * 100) : 0,
      };
    },

    resetTopic(slug: string) {
      for (const [id] of entries(slug)) delete state.questions[id];
      save();
    },
    resetAll() {
      state = empty();
      save();
    },

    /** A `resume from:` block, optionally for one topic only. */
    serializeState(slug?: string): string {
      const payload: DrillState = {
        version: 1,
        chaptersRead: [...state.chaptersRead],
        questions: Object.fromEntries(entries(slug)),
      };
      return `resume from:\n\`\`\`json\n${JSON.stringify(payload, null, 2)}\n\`\`\``;
    },

    /** Merge a pasted state block. Returns the number of questions restored; throws on invalid input. */
    importState(raw: string): number {
      const parsed = findStateBlock(raw);
      if (!parsed) throw new Error('No valid drill state block found.');
      state.chaptersRead = [
        ...new Set([...state.chaptersRead, ...parsed.chaptersRead]),
      ];
      Object.assign(state.questions, parsed.questions);
      save();
      return Object.keys(parsed.questions).length;
    },
  };
}

export type DrillStore = ReturnType<typeof createDrillStore>;

/** A prompt to paste into an external LLM for verbal follow-up on weak spots. */
export function buildDrillAiPrompt(
  title: string,
  weakPrompts: string[],
  stateBlock: string
): string {
  const list = weakPrompts.length
    ? weakPrompts.map((p, i) => `${i + 1}. ${p}`).join('\n')
    : '(none recorded yet)';
  return [
    `I'm drilling "${title}" from the book System Design on AWS (Kumar & Singh, O'Reilly).`,
    'These are the questions I missed or flagged:',
    list,
    '',
    'Quiz me verbally on these one at a time. Ask, wait for my answer, then probe my reasoning with a follow-up before explaining. Keep each turn short.',
    'When we finish, emit an updated `resume from:` JSON block in the exact same schema so I can import it back.',
    '',
    stateBlock,
  ].join('\n');
}
