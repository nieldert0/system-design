// Reactive browser-only Svelte 5 state wrapping `createMastery`.
// Hydrated in `+layout.svelte` on mount so SSR prerendering never mismatches.
import {
  createMastery,
  type DiagnosticResult,
  type LearningMode,
  type ProbeOutcome,
  type TargetLevel,
} from './mastery.js';

const noop = createMastery(null);
let real: typeof noop | undefined;
let version = $state(0);

const get = () => {
  void version;
  return real ?? noop;
};

export function hydrateMastery() {
  let storage: Storage | null = null;
  try {
    storage = window.localStorage;
  } catch {
    // Blocked storage: lives in memory for this visit only.
  }
  real = createMastery(storage);
  version++;
}

export const mastery = {
  getMode: () => get().getMode(),
  setMode(mode: LearningMode) {
    (real ?? noop).setMode(mode);
    version++;
  },
  getModule: (slug: string) => get().getModule(slug),
  setTarget(slug: string, target: TargetLevel, subskillIds?: string[]) {
    (real ?? noop).setTarget(slug, target, subskillIds);
    version++;
  },
  setFocus(slug: string, subskillId: string) {
    (real ?? noop).setFocus(slug, subskillId);
    version++;
  },
  placeFromDiagnostic(
    slug: string,
    subskillIds: string[],
    results: DiagnosticResult[]
  ) {
    (real ?? noop).placeFromDiagnostic(slug, subskillIds, results);
    version++;
  },
  recordProbeAttempt(
    slug: string,
    subskillId: string,
    probeId: string,
    outcome: ProbeOutcome,
    subskillIds?: string[]
  ) {
    const res = (real ?? noop).recordProbeAttempt(
      slug,
      subskillId,
      probeId,
      outcome,
      subskillIds
    );
    version++;
    return res;
  },
  recordDevilsAdvocate(
    slug: string,
    subskillId: string,
    passed: boolean,
    subskillIds?: string[]
  ) {
    const lv = (real ?? noop).recordDevilsAdvocate(
      slug,
      subskillId,
      passed,
      subskillIds
    );
    version++;
    return lv;
  },
  recordTeachIt(
    slug: string,
    subskillId: string,
    passed: boolean,
    subskillIds?: string[]
  ) {
    const lv = (real ?? noop).recordTeachIt(
      slug,
      subskillId,
      passed,
      subskillIds
    );
    version++;
    return lv;
  },
  recordCapstone(
    slug: string,
    passed: boolean,
    missedSubskills: string[],
    subskillIds?: string[]
  ) {
    (real ?? noop).recordCapstone(slug, passed, missedSubskills, subskillIds);
    version++;
  },
  allAtTarget: (slug: string, subskillIds: string[]) =>
    get().allAtTarget(slug, subskillIds),
  isMastered: (slug: string, subskillIds?: string[]) =>
    get().isMastered(slug, subskillIds),
  getDueReviews: () => get().getDueReviews(),
  resetModule(slug: string) {
    (real ?? noop).resetModule(slug);
    version++;
  },
  serializeState: (slug?: string) => get().serializeState(slug),
  importState(raw: string) {
    const count = (real ?? noop).importState(raw);
    version++;
    return count;
  },
};
