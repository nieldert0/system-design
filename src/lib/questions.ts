// Flattens a topic's tutor bank and frontmatter quiz into rapid-fire drill questions.
// Pure, so Node scripts and tests can import it.
import { displayOrder } from './shuffle.ts';
import type { Difficulty, TutorBank } from './tutor.ts';

export type QuestionKind = 'mcq' | 'numeric' | 'scenario' | 'edge-case';

export type DrillQuestion = {
  id: string;
  slug: string;
  topicTitle: string;
  subskill?: string;
  subskillTitle?: string;
  kind: QuestionKind;
  difficulty: Difficulty;
  angle?: string;
  scenarioTitle?: string;
  scenarioContext?: string;
  prompt: string;
  options?: string[];
  correct?: number;
  answer?: number;
  unit?: string;
  tolerance?: number;
  explanation: string;
};

export type RecapItem = { id: string; title: string; summary: string };

export type DrillFilter = {
  kinds?: QuestionKind[];
  difficulty?: Difficulty | 'all';
  limit?: number;
  onlyIds?: Set<string>;
  prioritizeIds?: Set<string>;
  seed: number;
};

type QuizItem = {
  prompt: string;
  options: string[];
  correct: number;
  explanation: string;
};

const DEFAULT_TOLERANCE = 0.15;
const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

export function extractQuestions(
  slug: string,
  topicTitle: string,
  bank?: TutorBank,
  quiz?: QuizItem[]
): DrillQuestion[] {
  const out: DrillQuestion[] = [];
  const subskills = bank?.subskills ?? [];
  const titleOf = (id?: string) => subskills.find((s) => s.id === id)?.title;
  const introOf = (id?: string) => subskills.find((s) => s.id === id)?.intro;
  const base = { slug, topicTitle };

  for (const d of bank?.diagnostic ?? []) {
    const sub = d.subskills?.[0];
    out.push({
      ...base,
      id: `${slug}:diag:${d.id}`,
      kind: 'mcq',
      difficulty: d.difficulty,
      subskill: sub,
      subskillTitle: titleOf(sub),
      prompt: d.prompt,
      options: d.options,
      correct: d.correct,
      explanation:
        d.explanation ??
        d.subskills?.map(introOf).find(Boolean) ??
        'Review the key concept for this topic.',
    });
  }

  for (const p of bank?.probes ?? []) {
    const common = {
      ...base,
      id: `${slug}:probe:${p.id}`,
      difficulty: p.difficulty,
      angle: p.angle,
      subskill: p.subskill,
      subskillTitle: titleOf(p.subskill),
      prompt: p.prompt,
      explanation: p.microExplanation,
    };
    if (p.type === 'numeric') {
      out.push({
        ...common,
        kind: 'numeric',
        answer: p.answer,
        unit: p.unit,
        tolerance: p.tolerance ?? DEFAULT_TOLERANCE,
      });
    } else {
      out.push({
        ...common,
        kind: 'mcq',
        options: p.options.map((o) => o.text),
        correct: p.correct,
      });
    }
    if (p.devilsAdvocate) {
      out.push({
        ...base,
        id: `${slug}:edge:${p.id}`,
        kind: 'edge-case',
        difficulty: 'hard',
        subskill: p.subskill,
        subskillTitle: titleOf(p.subskill),
        scenarioTitle: 'Edge-case challenge',
        scenarioContext: p.prompt,
        prompt: p.devilsAdvocate.prompt,
        options: p.devilsAdvocate.options,
        correct: p.devilsAdvocate.correct,
        explanation: p.devilsAdvocate.explanation,
      });
    }
  }

  bank?.capstone?.stages?.forEach((stage, i) => {
    const common = {
      ...base,
      id: `${slug}:scenario:${i}`,
      kind: 'scenario' as const,
      difficulty: 'hard' as const,
      scenarioTitle: bank.capstone.title,
      scenarioContext: bank.capstone.scenario,
      prompt: stage.prompt,
      explanation: stage.explanation,
    };
    if (stage.type === 'numeric') {
      out.push({
        ...common,
        answer: stage.answer,
        unit: stage.unit,
        tolerance: stage.tolerance ?? DEFAULT_TOLERANCE,
      });
    } else {
      out.push({ ...common, options: stage.options, correct: stage.correct });
    }
  });

  // Frontmatter quiz last, skipping prompts the tutor bank already asks.
  const seen = new Set(out.map((q) => norm(q.prompt)));
  (quiz ?? []).forEach((q, i) => {
    const key = norm(q.prompt);
    if (seen.has(key)) return;
    seen.add(key);
    out.push({
      ...base,
      id: `${slug}:quiz:${i}`,
      kind: 'mcq',
      difficulty: 'standard',
      prompt: q.prompt,
      options: q.options,
      correct: q.correct,
      explanation: q.explanation,
    });
  });

  return out;
}

export function extractRecap(bank?: TutorBank): RecapItem[] {
  return (bank?.subskills ?? [])
    .filter((s) => s.intro)
    .map((s) => ({ id: s.id, title: s.title, summary: s.intro! }));
}

export function checkNumericAnswer(
  q: DrillQuestion,
  rawInput: string
): { valid: boolean; correct: boolean } {
  const cleaned = rawInput.replace(/,/g, '').trim();
  const val = Number(cleaned);
  if (!cleaned || !Number.isFinite(val) || q.answer === undefined)
    return { valid: false, correct: false };
  const tol = q.tolerance ?? DEFAULT_TOLERANCE;
  const allowed = q.answer === 0 ? tol : Math.abs(q.answer) * tol;
  return { valid: true, correct: Math.abs(val - q.answer) <= allowed };
}

const shuffled = (qs: DrillQuestion[], seed: string) =>
  displayOrder(qs.length, seed).map((i) => qs[i]);

export function selectDrillQuestions(
  questions: DrillQuestion[],
  opts: DrillFilter
): DrillQuestion[] {
  let pool = questions;
  if (opts.kinds?.length)
    pool = pool.filter((q) => opts.kinds!.includes(q.kind));
  if (opts.difficulty && opts.difficulty !== 'all')
    pool = pool.filter((q) => q.difficulty === opts.difficulty);
  if (opts.onlyIds) pool = pool.filter((q) => opts.onlyIds!.has(q.id));

  const seed = String(opts.seed);
  let result: DrillQuestion[];
  if (opts.prioritizeIds?.size) {
    const first = pool.filter((q) => opts.prioritizeIds!.has(q.id));
    const rest = pool.filter((q) => !opts.prioritizeIds!.has(q.id));
    result = [...shuffled(first, `${seed}:p`), ...shuffled(rest, `${seed}:r`)];
  } else {
    result = shuffled(pool, seed);
  }
  return opts.limit && opts.limit > 0 ? result.slice(0, opts.limit) : result;
}
