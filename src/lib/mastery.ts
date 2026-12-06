// Socratic mastery engine: 0-5 subskill levels, strict promotion rules, spaced review with demotion,
// preferred module mode, and portable `save state` / `resume from:` serialization.
// Stored under its own key (`sdn-mastery`), beside the v1 quiz progress in `sdn-progress` (`src/lib/progress.ts`).
import { TIERS, type Tier } from './progress.ts';
import type { SubskillDef, TutorBank } from './tutor.ts';

export type Level = 0 | 1 | 2 | 3 | 4 | 5;
export type TargetLevel = 4 | 5;
export type LearningMode = 'reference' | 'tutor';

export const LEVEL_LABELS: Record<Level, string> = {
  0: 'unaware',
  1: 'heard of it',
  2: 'can follow along',
  3: 'can do with help',
  4: 'can do independently',
  5: 'can teach it / handle edge cases',
};

const INTERVALS_DAYS = [1, 3, 7, 14, 30] as const;
const DAY_MS = 86_400_000;
/** An unprompted answer counts as delayed recall only this long after the subskill was last checked. */
export const RECALL_GAP_MS = 3_600_000;
const KEY = 'sdn-mastery';

export type SubskillProgress = {
  level: Level;
  independentChecks: string[];
  /** Distinct probe angles among the independent checks. */
  independentAngles: string[];
  unpromptedChecks: number;
  assistedChecks: number;
  devilsAdvocatePassed: boolean;
  teachItPassed: boolean;
  misconceptions: string[];
  lastCheckedAt: number;
  nextReviewAt: number;
  intervalStep: number;
};

export type ModuleProgress = {
  placed: boolean;
  target: TargetLevel;
  currentFocus?: string;
  subskills: Record<string, SubskillProgress>;
  capstonePassedAt?: number;
};

export type MasteryState = {
  version: 2;
  mode?: LearningMode;
  tier?: Tier;
  modules: Record<string, ModuleProgress>;
};

export type KV = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

export type DiagnosticResult = {
  subskills: string[];
  difficulty: 'easy' | 'standard' | 'hard';
  correct: boolean;
};

export type ProbeOutcome = {
  correct: boolean;
  assisted: boolean;
  unprompted: boolean;
  isReview?: boolean;
  angle: string;
  misconceptionTag?: string;
};

export type DueReview = {
  slug: string;
  subskillId: string;
  level: Level;
  overdueMs: number;
};

export function emptySubskill(): SubskillProgress {
  return {
    level: 0,
    independentChecks: [],
    independentAngles: [],
    unpromptedChecks: 0,
    assistedChecks: 0,
    devilsAdvocatePassed: false,
    teachItPassed: false,
    misconceptions: [],
    lastCheckedAt: 0,
    nextReviewAt: 0,
    intervalStep: 0,
  };
}

function emptyModule(subskillIds: string[] = []): ModuleProgress {
  const subskills: Record<string, SubskillProgress> = {};
  for (const id of subskillIds) subskills[id] = emptySubskill();
  return { placed: false, target: 4, subskills };
}

function clampLevel(n: unknown): Level {
  if (typeof n !== 'number' || !Number.isInteger(n)) return 0;
  if (n <= 0) return 0;
  if (n >= 5) return 5;
  return n as Level;
}

function parseStored(raw: string | null): MasteryState {
  try {
    const v = JSON.parse(raw ?? '');
    if (!v || typeof v !== 'object' || Array.isArray(v))
      return { version: 2, modules: {} };
    const modules: Record<string, ModuleProgress> = {};
    if (
      v.modules &&
      typeof v.modules === 'object' &&
      !Array.isArray(v.modules)
    ) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- parsed, untyped input
      for (const [slug, m] of Object.entries<any>(v.modules)) {
        if (!m || typeof m !== 'object') continue;
        const subskills: Record<string, SubskillProgress> = {};
        if (m.subskills && typeof m.subskills === 'object') {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any -- parsed, untyped input
          for (const [sid, sp] of Object.entries<any>(m.subskills)) {
            if (!sp || typeof sp !== 'object') continue;
            subskills[sid] = {
              level: clampLevel(sp.level),
              independentChecks: Array.isArray(sp.independentChecks)
                ? sp.independentChecks.filter(
                    (x: unknown) => typeof x === 'string'
                  )
                : [],
              independentAngles: Array.isArray(sp.independentAngles)
                ? sp.independentAngles.filter(
                    (x: unknown) => typeof x === 'string'
                  )
                : [],
              unpromptedChecks:
                typeof sp.unpromptedChecks === 'number' &&
                sp.unpromptedChecks >= 0
                  ? sp.unpromptedChecks
                  : 0,
              assistedChecks:
                typeof sp.assistedChecks === 'number' && sp.assistedChecks >= 0
                  ? sp.assistedChecks
                  : 0,
              devilsAdvocatePassed: sp.devilsAdvocatePassed === true,
              teachItPassed: sp.teachItPassed === true,
              misconceptions: Array.isArray(sp.misconceptions)
                ? sp.misconceptions.filter(
                    (x: unknown) => typeof x === 'string'
                  )
                : [],
              lastCheckedAt:
                typeof sp.lastCheckedAt === 'number' ? sp.lastCheckedAt : 0,
              nextReviewAt:
                typeof sp.nextReviewAt === 'number' ? sp.nextReviewAt : 0,
              intervalStep:
                typeof sp.intervalStep === 'number' && sp.intervalStep >= 0
                  ? sp.intervalStep
                  : 0,
            };
          }
        }
        modules[slug] = {
          placed: m.placed === true,
          target: m.target === 5 ? 5 : 4,
          currentFocus:
            typeof m.currentFocus === 'string' ? m.currentFocus : undefined,
          subskills,
          capstonePassedAt:
            typeof m.capstonePassedAt === 'number'
              ? m.capstonePassedAt
              : undefined,
        };
      }
    }
    return {
      version: 2,
      mode: v.mode === 'reference' || v.mode === 'tutor' ? v.mode : undefined,
      tier: TIERS.includes(v.tier) ? v.tier : undefined,
      modules,
    };
  } catch {
    return { version: 2, modules: {} };
  }
}

/** A failed review or capstone: one level down, and the evidence for the old level is spent. */
function demote(sp: SubskillProgress, now: number): boolean {
  if (sp.level <= 1) return false;
  sp.level = (sp.level - 1) as Level;
  sp.independentChecks = [];
  sp.independentAngles = [];
  sp.unpromptedChecks = 0;
  sp.intervalStep = 0;
  sp.nextReviewAt = now + DAY_MS;
  return true;
}

function clearEvidenceAbove(sp: SubskillProgress, level: Level) {
  if (level < 5) {
    sp.devilsAdvocatePassed = false;
    sp.teachItPassed = false;
  }
  if (level < 4) {
    sp.independentChecks = [];
    sp.independentAngles = [];
    sp.unpromptedChecks = 0;
  }
  if (level < 3) sp.assistedChecks = 0;
  // Restart the review schedule, as a demotion does.
  sp.intervalStep = 0;
  sp.nextReviewAt = 0;
}

/**
 * The JSON state block in a pasted reply. A reply may repeat the old block
 * before the updated one, so the last "resume from:" block wins, then fenced
 * blocks from last to first, then the whole text.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- parsed, untyped input
function findStateBlock(raw: string): any {
  const fences = [...raw.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)].map(
    (f) => f[1]
  );
  const after = raw
    .split(/resume from:/i)
    .slice(1)
    .at(-1);
  const afterFence = after?.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1];
  for (const text of [afterFence, after, ...fences.reverse(), raw]) {
    if (!text) continue;
    try {
      const parsed = JSON.parse(text.trim());
      if (
        parsed &&
        typeof parsed === 'object' &&
        parsed.modules &&
        typeof parsed.modules === 'object'
      )
        return parsed;
    } catch {
      // not this one
    }
  }
  return null;
}

function recomputeLevel(sp: SubskillProgress): Level {
  // Strict evaluation rules from socratic-tutor:
  // - Level 5: Level 4 earned + Devil's Advocate defense + Teach-it check.
  // - Level 4: >= 2 independent unassisted checks on distinct angles AND >= 1 unprompted/delayed recall.
  // - Level 3: >= 1 unassisted check OR >= 2 assisted checks (or placed at 3 by hard diagnostic).
  // - Level 2: >= 1 check (assisted or unassisted).
  let next: Level = sp.level;
  if (
    sp.independentChecks.length >= 2 &&
    sp.independentAngles.length >= 2 &&
    sp.unpromptedChecks >= 1
  ) {
    next = sp.devilsAdvocatePassed && sp.teachItPassed ? 5 : 4;
  } else if (sp.independentChecks.length >= 1 || sp.assistedChecks >= 2) {
    next = Math.max(next, 3) as Level;
  } else if (sp.assistedChecks >= 1) {
    next = Math.max(next, 2) as Level;
  }
  return clampLevel(next);
}

export function overallPercent(
  subskills: SubskillDef[],
  mod: ModuleProgress | undefined
): number {
  if (!subskills.length || !mod) return 0;
  const sum = subskills.reduce(
    (acc, s) => acc + (mod.subskills[s.id]?.level ?? 0),
    0
  );
  return Math.round((sum / (subskills.length * 5)) * 100);
}

export function renderBar(level: number, max = 5, width = 10): string {
  const filled = Math.max(
    0,
    Math.min(width, Math.round((level / max) * width))
  );
  return '\u2588'.repeat(filled) + '\u2591'.repeat(width - filled);
}

export function renderAsciiMap(
  title: string,
  subskills: SubskillDef[],
  mod: ModuleProgress | undefined
): string {
  const pct = overallPercent(subskills, mod);
  const overallBar = renderBar(pct, 100, 10);
  const nameWidth = Math.max(20, ...subskills.map((s) => s.title.length + 2));
  const header = `Topic: ${title}   overall: ${overallBar} ${pct}%`;
  const rule = '-'.repeat(Math.max(60, header.length));
  const rows = subskills.map((s) => {
    const sp = mod?.subskills[s.id];
    const lv = sp?.level ?? 0;
    const tag =
      mod?.currentFocus === s.id
        ? '  <- current focus'
        : lv >= 5
          ? '  * mastery'
          : lv >= 4
            ? '  * independent'
            : '';
    return `${s.title.padEnd(nameWidth)} [${renderBar(lv, 5, 10)}]  ${lv}/5${tag}`;
  });
  return [header, rule, ...rows, rule].join('\n');
}

export function createMastery(storage: KV | null) {
  let state: MasteryState;
  try {
    state = parseStored(storage?.getItem(KEY) ?? null);
  } catch {
    state = { version: 2, modules: {} };
  }

  const save = () => {
    try {
      storage?.setItem(KEY, JSON.stringify(state));
    } catch {
      // Storage blocked or full: keep in-memory state for this session.
    }
  };

  const ensureModule = (
    slug: string,
    subskillIds: string[] = []
  ): ModuleProgress => {
    let mod = state.modules[slug];
    if (!mod) {
      mod = emptyModule(subskillIds);
      state.modules[slug] = mod;
    } else {
      for (const id of subskillIds)
        if (!mod.subskills[id]) mod.subskills[id] = emptySubskill();
    }
    return mod;
  };

  const ensureSubskill = (
    slug: string,
    subskillId: string
  ): SubskillProgress => {
    const mod = ensureModule(slug, [subskillId]);
    return mod.subskills[subskillId];
  };

  const pickLowestFocus = (
    mod: ModuleProgress,
    subskillIds: string[]
  ): string | undefined => {
    const ids = subskillIds.length ? subskillIds : Object.keys(mod.subskills);
    let bestId: string | undefined;
    let bestLevel = Infinity;
    for (const id of ids) {
      const lv = mod.subskills[id]?.level ?? 0;
      if (lv < mod.target && lv < bestLevel) {
        bestLevel = lv;
        bestId = id;
      }
    }
    return bestId;
  };

  return {
    getState: (): MasteryState => state,
    getMode: (): LearningMode | undefined => state.mode,
    setMode(mode: LearningMode) {
      state.mode = mode;
      save();
    },
    getModule: (slug: string): ModuleProgress | undefined =>
      state.modules[slug],
    setTarget(slug: string, target: TargetLevel, subskillIds: string[] = []) {
      const mod = ensureModule(slug, subskillIds);
      mod.target = target;
      if (
        !mod.currentFocus ||
        (mod.subskills[mod.currentFocus]?.level ?? 0) >= target
      ) {
        mod.currentFocus = pickLowestFocus(mod, subskillIds);
      }
      save();
    },
    setFocus(slug: string, subskillId: string) {
      const mod = ensureModule(slug, [subskillId]);
      mod.currentFocus = subskillId;
      save();
    },
    placeFromDiagnostic(
      slug: string,
      subskillIds: string[],
      results: DiagnosticResult[],
      now = Date.now()
    ) {
      const mod = ensureModule(slug, subskillIds);
      const placedLevels: Record<string, Level> = {};
      for (const id of subskillIds) placedLevels[id] = 1;

      for (const r of results) {
        for (const sid of r.subskills) {
          if (!mod.subskills[sid]) mod.subskills[sid] = emptySubskill();
          if (r.correct) {
            // Diagnostic caps placement at Level 3; Levels 4-5 must be earned independently.
            const candidate: Level = r.difficulty === 'hard' ? 3 : 2;
            placedLevels[sid] = Math.max(
              placedLevels[sid] ?? 1,
              candidate
            ) as Level;
          } else if (r.difficulty === 'easy') {
            placedLevels[sid] = 0;
          }
        }
      }

      for (const id of subskillIds) {
        const sp = mod.subskills[id];
        sp.level = Math.max(sp.level, placedLevels[id] ?? 0) as Level;
        sp.lastCheckedAt = now;
        if (sp.level >= 2 && !sp.nextReviewAt) sp.nextReviewAt = now + DAY_MS;
      }
      mod.placed = true;
      mod.currentFocus = pickLowestFocus(mod, subskillIds);
      save();
    },
    recordProbeAttempt(
      slug: string,
      subskillId: string,
      probeId: string,
      outcome: ProbeOutcome,
      subskillIds: string[] = [],
      now = Date.now()
    ) {
      const mod = ensureModule(
        slug,
        subskillIds.length ? subskillIds : [subskillId]
      );
      const sp = ensureSubskill(slug, subskillId);
      const previousCheckAt = sp.lastCheckedAt;
      sp.lastCheckedAt = now;

      if (!outcome.correct) {
        if (
          outcome.misconceptionTag &&
          !sp.misconceptions.includes(outcome.misconceptionTag)
        ) {
          sp.misconceptions.push(outcome.misconceptionTag);
        }
        // Failed spaced review demotes level by 1 and returns subskill to focus.
        const demoted = Boolean(outcome.isReview) && demote(sp, now);
        if (demoted) {
          mod.capstonePassedAt = undefined;
          mod.currentFocus = subskillId;
        }
        save();
        return { level: sp.level, demoted };
      }

      if (outcome.assisted) {
        sp.assistedChecks += 1;
      } else {
        if (!sp.independentChecks.includes(probeId))
          sp.independentChecks.push(probeId);
        if (!sp.independentAngles.includes(outcome.angle))
          sp.independentAngles.push(outcome.angle);
        const delayed =
          outcome.isReview ||
          (previousCheckAt > 0 && now - previousCheckAt >= RECALL_GAP_MS);
        if (outcome.unprompted && delayed) sp.unpromptedChecks += 1;
      }

      const prev = sp.level;
      sp.level = recomputeLevel(sp);
      if (outcome.isReview || sp.level >= 2) {
        // Only a review answered once due climbs the 1/3/7/14/30-day ladder.
        // Ordinary practice restarts the current interval from now.
        const wasDue = sp.nextReviewAt > 0 && now >= sp.nextReviewAt;
        const climb = outcome.isReview && wasDue && !outcome.assisted;
        const step = Math.min(
          INTERVALS_DAYS.length - 1,
          sp.intervalStep + (climb ? 1 : 0)
        );
        sp.intervalStep = step;
        sp.nextReviewAt = now + INTERVALS_DAYS[step] * DAY_MS;
      }
      if (sp.level >= mod.target && mod.currentFocus === subskillId) {
        mod.currentFocus = pickLowestFocus(mod, subskillIds);
      }
      save();
      return { level: sp.level, promoted: sp.level > prev };
    },
    recordDevilsAdvocate(
      slug: string,
      subskillId: string,
      passed: boolean,
      subskillIds: string[] = []
    ) {
      const mod = ensureModule(
        slug,
        subskillIds.length ? subskillIds : [subskillId]
      );
      const sp = ensureSubskill(slug, subskillId);
      // The probe answer that follows records the check; stamping it here
      // would make that answer look minutes-fresh and lose delayed recall.
      if (passed) {
        sp.devilsAdvocatePassed = true;
        sp.level = recomputeLevel(sp);
        if (sp.level >= mod.target && mod.currentFocus === subskillId) {
          mod.currentFocus = pickLowestFocus(mod, subskillIds);
        }
      }
      save();
      return sp.level;
    },
    recordTeachIt(
      slug: string,
      subskillId: string,
      passed: boolean,
      subskillIds: string[] = [],
      now = Date.now()
    ) {
      const mod = ensureModule(
        slug,
        subskillIds.length ? subskillIds : [subskillId]
      );
      const sp = ensureSubskill(slug, subskillId);
      sp.lastCheckedAt = now;
      if (passed) {
        sp.teachItPassed = true;
        sp.level = recomputeLevel(sp);
        if (sp.level >= mod.target && mod.currentFocus === subskillId) {
          mod.currentFocus = pickLowestFocus(mod, subskillIds);
        }
      }
      save();
      return sp.level;
    },
    recordCapstone(
      slug: string,
      passed: boolean,
      missedSubskills: string[],
      subskillIds: string[] = [],
      now = Date.now()
    ) {
      const mod = ensureModule(slug, subskillIds);
      if (passed) {
        mod.capstonePassedAt = now;
        for (const sid of Object.keys(mod.subskills)) {
          const sp = mod.subskills[sid];
          sp.lastCheckedAt = now;
          const step = Math.min(INTERVALS_DAYS.length - 1, sp.intervalStep + 1);
          sp.intervalStep = step;
          sp.nextReviewAt = now + INTERVALS_DAYS[step] * DAY_MS;
        }
      } else {
        mod.capstonePassedAt = undefined;
        for (const sid of missedSubskills) {
          const sp = mod.subskills[sid];
          if (sp) demote(sp, now);
        }
        mod.currentFocus =
          missedSubskills[0] ?? pickLowestFocus(mod, subskillIds);
      }
      save();
    },
    allAtTarget(slug: string, subskillIds: string[]): boolean {
      const mod = state.modules[slug];
      if (!mod || !subskillIds.length) return false;
      return subskillIds.every(
        (id) => (mod.subskills[id]?.level ?? 0) >= mod.target
      );
    },
    isMastered(slug: string, subskillIds?: string[]): boolean {
      const mod = state.modules[slug];
      if (!mod?.capstonePassedAt) return false;
      const ids = subskillIds?.length
        ? subskillIds
        : Object.keys(mod.subskills);
      return (
        ids.length > 0 &&
        ids.every((id) => (mod.subskills[id]?.level ?? 0) >= mod.target)
      );
    },
    getDueReviews(now = Date.now()): DueReview[] {
      const due: DueReview[] = [];
      for (const [slug, mod] of Object.entries(state.modules)) {
        for (const [subskillId, sp] of Object.entries(mod.subskills)) {
          if (sp.level >= 2 && sp.nextReviewAt > 0 && sp.nextReviewAt <= now) {
            due.push({
              slug,
              subskillId,
              level: sp.level,
              overdueMs: now - sp.nextReviewAt,
            });
          }
        }
      }
      return due.sort((a, b) => b.overdueMs - a.overdueMs);
    },
    resetModule(slug: string) {
      delete state.modules[slug];
      save();
    },
    /** Emit a compact, human-readable `resume from:` block compatible with socratic-tutor sessions. */
    serializeState(slug?: string): string {
      const subset = slug ? { [slug]: state.modules[slug] } : state.modules;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- parsed, untyped input
      const payload: Record<string, any> = { v: 2, modules: {} };
      for (const [s, mod] of Object.entries(subset)) {
        if (!mod) continue;
        const levels: Record<string, number> = {};
        const misconceptions: Record<string, string[]> = {};
        for (const [sid, sp] of Object.entries(mod.subskills)) {
          levels[sid] = sp.level;
          if (sp.misconceptions.length) misconceptions[sid] = sp.misconceptions;
        }
        payload.modules[s] = {
          placed: mod.placed,
          target: mod.target,
          focus: mod.currentFocus,
          capstone: Boolean(mod.capstonePassedAt),
          levels,
          ...(Object.keys(misconceptions).length ? { misconceptions } : {}),
        };
      }
      return `resume from:\n\`\`\`json\n${JSON.stringify(payload, null, 2)}\n\`\`\``;
    },
    /** Restore state from a pasted `save state` / `resume from:` block. Returns count of restored modules or throws on invalid input. */
    importState(raw: string, now = Date.now()): number {
      const parsed = findStateBlock(raw);
      if (!parsed) throw new Error('Invalid state block: missing modules');
      let count = 0;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- parsed, untyped input
      for (const [slug, m] of Object.entries<any>(parsed.modules)) {
        if (
          !m ||
          typeof m !== 'object' ||
          !m.levels ||
          typeof m.levels !== 'object'
        )
          continue;
        const mod = ensureModule(slug, Object.keys(m.levels));
        mod.placed = m.placed !== false;
        if (m.target === 4 || m.target === 5) mod.target = m.target;
        if (
          typeof m.focus === 'string' &&
          (Object.hasOwn(m.levels, m.focus) ||
            Object.hasOwn(mod.subskills, m.focus))
        )
          mod.currentFocus = m.focus;
        if (m.capstone === true && !mod.capstonePassedAt)
          mod.capstonePassedAt = now;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- parsed, untyped input
        for (const [sid, lv] of Object.entries<any>(m.levels)) {
          const sp = mod.subskills[sid] ?? emptySubskill();
          const imported = clampLevel(lv);
          // A lower level must stick: drop the evidence that earned the old one,
          // or recomputeLevel restores it on the next answer.
          if (imported < sp.level) clearEvidenceAbove(sp, imported);
          sp.level = imported;
          sp.lastCheckedAt = now;
          if (sp.level >= 2 && !sp.nextReviewAt) sp.nextReviewAt = now + DAY_MS;
          if (sp.level >= 4) {
            if (sp.independentChecks.length < 2)
              sp.independentChecks = ['imported-1', 'imported-2'];
            if (sp.independentAngles.length < 2)
              sp.independentAngles = ['imported-1', 'imported-2'];
            sp.unpromptedChecks = Math.max(sp.unpromptedChecks, 1);
          }
          if (sp.level >= 5) {
            sp.devilsAdvocatePassed = true;
            sp.teachItPassed = true;
          }
          const tags = m.misconceptions?.[sid];
          if (Array.isArray(tags)) {
            for (const t of tags)
              if (typeof t === 'string' && !sp.misconceptions.includes(t))
                sp.misconceptions.push(t);
          }
          mod.subskills[sid] = sp;
        }
        count++;
      }
      if (count === 0)
        throw new Error('No module states found in pasted block');
      save();
      return count;
    },
  };
}

/** Build a ready-to-paste prompt for continuing free-text Socratic drilling in any LLM running socratic-tutor. */
export function buildAiHandoffPrompt(
  title: string,
  bank: TutorBank,
  mod: ModuleProgress | undefined,
  stateBlock: string
): string {
  const map = renderAsciiMap(title, bank.subskills, mod);
  return [
    `Tutor me on "${title}" using the socratic-tutor method (one question at a time, no lecturing, strict evaluation, devil's advocate on right answers, spaced review).`,
    '',
    'Current skill map:',
    map,
    '',
    stateBlock,
    '',
    'When we finish, emit an updated `resume from:` JSON block in the exact same schema so I can import my new levels back into System Design Notes.',
  ].join('\n');
}
