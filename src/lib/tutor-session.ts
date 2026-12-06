// What the tutor asks next. Pure, so the session's rules can be tested
// without mounting the Svelte component.
import type { ModuleProgress, ProbeOutcome } from './mastery.ts';
import type { Difficulty, TutorBank, TutorProbe } from './tutor.ts';

export type NextStep =
  | { kind: 'probe'; probe: TutorProbe; isReview: boolean }
  | { kind: 'intro'; subskill: string }
  | { kind: 'teach'; subskill: string }
  | { kind: 'none' };

export type PickInput = {
  bank: TutorBank;
  mod: ModuleProgress;
  now: number;
  turnCount: number;
  recentProbeIds: string[];
  seenIntros: string[];
  difficulty: Difficulty;
  /** The learner chose this subskill (skill map, intro). */
  overrideFocus?: string;
  /** "Keep drilling" on a module already at target. */
  keepDrilling?: boolean;
};

const INTERLEAVE_EVERY = 4;

/** Subskills of this module whose spaced review has come due, most overdue first. */
export function dueSubskills(
  mod: ModuleProgress,
  ids: string[],
  now: number
): string[] {
  return ids
    .filter((id) => {
      const sp = mod.subskills[id];
      return (
        sp && sp.level >= 2 && sp.nextReviewAt > 0 && sp.nextReviewAt <= now
      );
    })
    .sort(
      (a, b) => mod.subskills[a].nextReviewAt - mod.subskills[b].nextReviewAt
    );
}

function freshProbe(
  bank: TutorBank,
  subskill: string,
  recent: string[]
): TutorProbe | undefined {
  const pool = bank.probes.filter((p) => p.subskill === subskill);
  return pool.find((p) => !recent.includes(p.id)) ?? pool[0];
}

export function pickNextStep(input: PickInput): NextStep {
  const {
    bank,
    mod,
    now,
    turnCount,
    recentProbeIds,
    seenIntros,
    difficulty,
    overrideFocus,
  } = input;
  const ids = bank.subskills.map((s) => s.id);
  const target = mod.target;
  const level = (id: string) => mod.subskills[id]?.level ?? 0;

  // 1. A due spaced review comes first. A picked subskill that is due is still
  // served as its review, so choosing it from the map cannot dodge one.
  const due = dueSubskills(mod, ids, now);
  const reviewable = overrideFocus
    ? due.filter((id) => id === overrideFocus)
    : due;
  for (const id of reviewable) {
    const probe = freshProbe(bank, id, recentProbeIds);
    if (probe) return { kind: 'probe', probe, isReview: true };
  }

  let focus =
    overrideFocus ?? mod.currentFocus ?? ids.find((id) => level(id) < target);
  if (!focus && input.keepDrilling) {
    // Least recently checked, so drilling spreads across the module.
    focus = [...ids].sort(
      (a, b) =>
        (mod.subskills[a]?.lastCheckedAt ?? 0) -
        (mod.subskills[b]?.lastCheckedAt ?? 0)
    )[0];
  }

  // 2. Every 4th turn, mix in an earlier subskill. It is practice, not a
  // spaced review: it neither counts as delayed recall nor demotes on a miss.
  if (!overrideFocus && turnCount > 0 && turnCount % INTERLEAVE_EVERY === 0) {
    const earlier = ids.filter((id) => id !== focus && level(id) >= 2);
    if (earlier.length) {
      const probe = freshProbe(
        bank,
        earlier[turnCount % earlier.length],
        recentProbeIds
      );
      if (probe) return { kind: 'probe', probe, isReview: false };
    }
  }

  if (!focus) return { kind: 'none' };

  const sp = mod.subskills[focus];
  const def = bank.subskills.find((s) => s.id === focus);
  // New material at level 0-1 gets a short intro before the first question.
  if (def?.intro && level(focus) <= 1 && !seenIntros.includes(focus)) {
    return { kind: 'intro', subskill: focus };
  }
  // Pushing for level 5 with the devil's advocate passed: the Teach-it check.
  if (
    target === 5 &&
    sp &&
    sp.level >= 4 &&
    sp.devilsAdvocatePassed &&
    !sp.teachItPassed &&
    bank.teachIt[focus]
  ) {
    return { kind: 'teach', subskill: focus };
  }

  const pool = bank.probes.filter((p) => p.subskill === focus);
  const unseen = pool.filter((p) => !recentProbeIds.includes(p.id));
  const candidates = unseen.length ? unseen : pool;
  let chosen: TutorProbe | undefined;
  if (target === 5 && sp && sp.level >= 4 && !sp.devilsAdvocatePassed) {
    chosen = candidates.find((p) => Boolean(p.devilsAdvocate));
  }
  chosen ??=
    candidates.find((p) => p.difficulty === difficulty) ?? candidates[0];
  return chosen
    ? { kind: 'probe', probe: chosen, isReview: false }
    : { kind: 'none' };
}

/**
 * The outcome of a correct answer. Caving to the devil's advocate means the
 * learner could not defend it, so it counts as assisted, not independent.
 */
export function correctOutcome(a: {
  probe: TutorProbe;
  usedAssist: boolean;
  isReview: boolean;
  lastExplanationSubskill: string | null;
  devilsAdvocatePassed?: boolean;
}): ProbeOutcome {
  return {
    correct: true,
    assisted: a.usedAssist || a.devilsAdvocatePassed === false,
    unprompted: a.isReview || a.lastExplanationSubskill !== a.probe.subskill,
    isReview: a.isReview,
    angle: a.probe.angle,
  };
}

/**
 * Asking for the answer to a review before trying counts as a missed review.
 * After an attempt the miss is already recorded, so there is nothing to add.
 */
export function tellMeOutcome(a: {
  probe: TutorProbe;
  isReview: boolean;
  attempts: number;
}): ProbeOutcome | null {
  if (!a.isReview || a.attempts > 0) return null;
  return {
    correct: false,
    assisted: true,
    unprompted: true,
    isReview: true,
    angle: a.probe.angle,
  };
}

/**
 * One probe per subskill for the final assessment. Probes the learner has not
 * seen come first; when all are seen, each retake rotates to a different one.
 */
export function pickCapstoneProbes(
  bank: TutorBank,
  seen: string[],
  attempt: number
): { subskill: string; probe: TutorProbe }[] {
  return bank.subskills.flatMap((s) => {
    const pool = bank.probes.filter((p) => p.subskill === s.id);
    const unseen = pool.filter((p) => !seen.includes(p.id));
    const from = unseen.length ? unseen : pool;
    const probe = from[attempt % Math.max(from.length, 1)];
    return probe ? [{ subskill: s.id, probe }] : [];
  });
}

/**
 * Pass needs 85% and every integrative stage right. Integrative stages test
 * subskills together, so a miss there fails the assessment but names no
 * single subskill to demote; the probe misses do that.
 */
export function capstoneResult(
  correct: number,
  total: number,
  missedSubskills: string[],
  integrativeMissed: boolean
): { passed: boolean; missed: string[] } {
  const passed = total > 0 && correct / total >= 0.85 && !integrativeMissed;
  return { passed, missed: passed ? [] : missedSubskills };
}
