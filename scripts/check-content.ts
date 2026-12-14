// Build-time content check: fails the build when a module is malformed.
import { readdirSync, readFileSync } from 'node:fs';
import { parse } from 'yaml';
import {
  outline as siteOutline,
  type OutlineSection,
  type Visual,
} from '../src/lib/outline.ts';
import {
  glossary as siteGlossary,
  type GlossaryEntry,
} from '../src/lib/glossary.ts';
import {
  bookChapters as siteBookChapters,
  bonusCaseStudySlugs as siteBonusSlugs,
  deepDiveModules as siteDeepDives,
} from '../src/lib/book-map.ts';
import { studyPlan as siteStudyPlan } from '../src/lib/study-plan.ts';
import type { TutorBank } from '../src/lib/tutor.ts';
import type { ChapterBank } from '../src/lib/chapter-bank-schema.ts';
import {
  checkAnswerLengths,
  checkInlineStep,
  INLINE_STEP_BASELINE,
  LENGTH_TELL_BASELINE,
} from './answer-quality.ts';

export const REQUIRED_SECTIONS = [
  'What it is',
  'How it works',
  'Trade-offs',
  'Interview tips',
];
const USES = ['copied', 'reworded', 'quoted'];
const DIFFICULTIES = ['easy', 'standard', 'hard'];
const ANGLES = ['predict', 'explain', 'flaw', 'apply', 'connect'];
// The depth standard every module meets.
export const DEPTH_SECTIONS = [
  'Worked example',
  'In the real world',
  'Common follow-up questions',
  'Go deeper',
];
export const CASE_STUDY_SECTIONS = [
  'Requirements',
  'Capacity estimates',
  'API',
  'Data model',
  'High-level design',
  'Deep dives',
  'Bottlenecks and scaling',
  'Common follow-up questions',
  'Go deeper',
];
export const MIN_WORDS = { concept: 1500, caseStudy: 2000 };

function sectionBody(body: string, heading: string): string {
  const start = body.search(new RegExp(`^## ${heading}\\s*$`, 'm'));
  if (start < 0) return '';
  const rest = body.slice(start).replace(/^.*\n/, '');
  const end = rest.search(/^## /m);
  return end < 0 ? rest : rest.slice(0, end);
}

export function wordCount(body: string): number {
  const text = body
    .replace(/<script[\s\S]*?<\/script>/g, '')
    .replace(/<[^>]+>/g, ' ');
  return text.split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w)).length;
}

type Mod = {
  file: string;
  slug: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- parsed, untyped input
  metadata: Record<string, any>;
  body: string;
};

export function checkModule(
  { file, slug, metadata: md, body }: Mod,
  outline: OutlineSection[],
  glossaryIds?: Set<string>,
  visualKinds?: Record<string, Visual>
): string[] {
  const errors: string[] = [];
  const err = (msg: string) => errors.push(`${file}: ${msg}`);
  const slugs = new Set(outline.flatMap((s) => s.modules.map((m) => m.slug)));
  const section = outline.find((s) => s.modules.some((m) => m.slug === slug));
  const entry = section?.modules.find((m) => m.slug === slug);

  if (!section || !entry) err(`slug "${slug}" is not in the outline`);
  else {
    if (md.slug !== slug)
      err(`frontmatter slug "${md.slug}" does not match file name "${slug}"`);
    if (md.title !== entry.title)
      err(`title "${md.title}" does not match outline "${entry.title}"`);
    if (md.section !== section.slug)
      err(`section "${md.section}" does not match outline "${section.slug}"`);
  }
  if (entry && visualKinds && entry.visual !== 'none') {
    const used = [...body.matchAll(/<([A-Z]\w*)/g)].map(
      ([, name]) => visualKinds[name]
    );
    if (!used.includes(entry.visual))
      err(
        `marked visual "${entry.visual}" in the outline but uses no ${entry.visual} component`
      );
  }
  for (const h of REQUIRED_SECTIONS)
    if (!new RegExp(`^## ${h}\\s*$`, 'm').test(body))
      err(`missing section "## ${h}"`);
  const caseStudy = section?.slug === 'case-studies';
  for (const h of caseStudy ? CASE_STUDY_SECTIONS : DEPTH_SECTIONS)
    if (!new RegExp(`^## ${h}\\s*$`, 'm').test(body))
      err(`missing section "## ${h}"`);
  const links = sectionBody(body, 'Go deeper').match(/\]\(https?:\/\//g) ?? [];
  if (links.length < 2) err('"Go deeper" needs at least 2 links');
  const questions =
    sectionBody(body, 'Common follow-up questions').match(/^### /gm) ?? [];
  if (questions.length < 3)
    err(
      '"Common follow-up questions" needs at least 3 questions (### headings)'
    );
  const min = caseStudy ? MIN_WORDS.caseStudy : MIN_WORDS.concept;
  const words = wordCount(body);
  if (words < min) err(`body has ${words} words, below the ${min}-word floor`);
  for (const ref of md.readFirst ?? [])
    if (!slugs.has(ref)) err(`readFirst "${ref}" is an unknown slug`);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- parsed, untyped input
  const sources: any[] = Array.isArray(md.sources) ? md.sources : [];
  if (!sources.length) err('no sources listed');
  for (const [i, s] of sources.entries())
    for (const key of ['id', 'title', 'url', 'license'])
      if (!s?.[key]) err(`source ${i + 1} is missing its ${key}`);
  for (const s of sources)
    if (s && !USES.includes(s.use))
      err(`source "${s.id}" use must be one of ${USES.join('/')}`);
  const ids = new Set(sources.map((s) => s?.id));
  for (const [, id] of body.matchAll(/<Src\s+id="([^"]*)"/g))
    if (!ids.has(id)) err(`chip cites undeclared source "${id}"`);
  if (glossaryIds)
    for (const [, id] of body.matchAll(/<Term\s+id="([^"]*)"/g))
      if (!glossaryIds.has(id)) err(`term "${id}" is not in the glossary`);

  // Every component that wraps content needs a matching closing tag, or Markdown prints the stray one as text.
  // Fenced code is printed literally, so a `<TEXT>` there is not a tag.
  const prose = body.replace(/^```[\s\S]*?^```/gm, '');
  const ATTRS = `(?:"[^"]*"|'[^']*'|\\{[^}]*\\}|[^>"'{])*`;
  for (const name of new Set(
    [...prose.matchAll(/<\/?([A-Z]\w*)/g)].map((m) => m[1])
  )) {
    const opens = [
      ...prose.matchAll(new RegExp(`<${name}\\b${ATTRS}>`, 'g')),
    ].filter((m) => !m[0].endsWith('/>')).length;
    const closes = prose.split(`</${name}>`).length - 1;
    if (opens !== closes)
      err(
        `<${name}> has ${opens} opening and ${closes} closing tags; a stray tag renders as text`
      );
  }
  // Braces inside a quoted component attribute are read as Svelte expressions, and prerender crashes.
  for (const tag of body.matchAll(new RegExp(`<[A-Z]\\w*\\b${ATTRS}>`, 'g')))
    for (const [, name, value] of tag[0].matchAll(/(\w+)="([^"]*)"/g))
      if (/[{}]/.test(value))
        err(
          `attribute ${name}="${value.slice(0, 40)}…" contains { or }, which Svelte runs as code; write :id instead of {id}, or use an attribute={'...'} expression`
        );
  // A blank line inside a component's opening tag ends the HTML block, so Markdown prints the tag as text.
  for (const m of body.matchAll(
    /<([A-Z]\w*)\b(?:"[^"]*"|'[^']*'|\{[^}]*\}|[^>"'{])*?\n[ \t]*\n(?=[ \t]*(?:>|[a-zA-Z]+=))/g
  ))
    err(
      `<${m[1]}> opening tag has a blank line inside it (line ${body.slice(0, m.index).split('\n').length}); remove it or the tag renders as text`
    );
  const quiz = md.quiz;
  if (!Array.isArray(quiz) || quiz.length < 5 || quiz.length > 8)
    err('quiz must have 5-8 questions');
  else
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- parsed, untyped input
    quiz.forEach((q: any, i: number) => {
      const n = `quiz question ${i + 1}`;
      if (!q?.prompt) err(`${n} is missing its prompt`);
      if (!Array.isArray(q?.options) || q.options.length < 2)
        err(`${n} needs at least 2 options`);
      else if (
        !Number.isInteger(q.correct) ||
        q.correct < 0 ||
        q.correct >= q.options.length
      )
        err(`${n} needs exactly one correct option (an index into options)`);
      if (!q?.explanation) err(`${n} is missing its explanation`);
    });
  return errors;
}

export function checkGlossary(
  entries: GlossaryEntry[],
  outline: OutlineSection[]
): string[] {
  const errors: string[] = [];
  const slugs = new Set(outline.flatMap((s) => s.modules.map((m) => m.slug)));
  const seen = new Set<string>();
  for (const e of entries) {
    const err = (msg: string) => errors.push(`glossary "${e.id}": ${msg}`);
    if (seen.has(e.id)) err('duplicate id');
    seen.add(e.id);
    if (!e.term) err('missing term');
    if (!e.definition) err('missing definition');
    if (!slugs.has(e.module))
      err(`teaching module "${e.module}" is an unknown slug`);
    if (!e.source) err('missing source');
    else
      for (const key of ['title', 'url', 'license'] as const)
        if (!e.source[key]) err(`source is missing its ${key}`);
  }
  return errors;
}

// ADR-0001: a choice between alternatives is a section of a parent module, never a module of its own.
export const FOLDED_TOPICS: Record<string, string> = {
  graphql: 'api-design',
  grpc: 'api-design',
  webhook: 'api-design',
  serverless: 'monolith-vs-microservices',
  isolation: 'relational-and-acid',
  'vector-clock': 'consistency-patterns',
};
export function checkOutline(outline: OutlineSection[]): string[] {
  // ADR-0003: a module (outline section) has a landing page at /modules/<slug>, beside its lessons.
  const lessons = new Set(outline.flatMap((s) => s.modules.map((m) => m.slug)));
  const sectionErrors = outline.flatMap((s) => [
    ...(lessons.has(s.slug)
      ? [
          `outline: module "${s.slug}" and a lesson share /modules/${s.slug}; rename one (docs/adr/0003)`,
        ]
      : []),
    ...(s.summary?.trim()
      ? []
      : [
          `outline: module "${s.slug}" needs a one-sentence summary for its landing page (docs/adr/0003)`,
        ]),
  ]);
  return sectionErrors.concat(
    outline
      .flatMap((s) => s.modules)
      .flatMap(({ slug }) =>
        Object.entries(FOLDED_TOPICS)
          .filter(([topic]) => slug.includes(topic))
          .map(
            ([topic, home]) =>
              `outline: "${slug}" should be a section of "${home}", not a module (docs/adr/0001, ${topic})`
          )
      )
  );
}

export function checkBookMap(
  chapters: { id: string; slugs: string[] }[],
  bonusSlugs: string[],
  outline: OutlineSection[]
): string[] {
  const slugs = new Set(outline.flatMap((s) => s.modules.map((m) => m.slug)));
  return [
    ...chapters.flatMap((c) => [
      ...(c.slugs.length ? [] : [`book chapter "${c.id}" has no topics`]),
      ...c.slugs
        .filter((s) => !slugs.has(s))
        .map((s) => `book chapter "${c.id}" cites unknown slug "${s}"`),
    ]),
    ...bonusSlugs
      .filter((s) => !slugs.has(s))
      .map((s) => `bonus case study "${s}" is not in the outline`),
  ];
}

export function checkStudyPlan(
  tiers: { id: string; slugs: string[] }[],
  outline: OutlineSection[]
): string[] {
  const slugs = new Set(outline.flatMap((s) => s.modules.map((m) => m.slug)));
  return tiers.flatMap((t) => [
    ...(t.slugs.length ? [] : [`study plan "${t.id}" is empty`]),
    ...t.slugs
      .filter((s) => !slugs.has(s))
      .map((s) => `study plan "${t.id}" lists unknown slug "${s}"`),
  ]);
}

// Classifies each diagram component by what it wraps: a walkthrough player or a static Diagram.
export function readVisualKinds(
  dir = 'src/lib/diagrams'
): Record<string, Visual> {
  const kinds: Record<string, Visual> = {};
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.svelte'))) {
    const src = readFileSync(`${dir}/${file}`, 'utf8');
    if (/Walkthrough\.svelte/.test(src))
      kinds[file.slice(0, -7)] = 'walkthrough';
    else if (/Diagram\.svelte/.test(src)) kinds[file.slice(0, -7)] = 'diagram';
  }
  return kinds;
}

// Same id the module page gives a heading (src/routes/modules/[slug]/+page.svelte).
export function headingIds(body: string): Set<string> {
  return new Set(
    [...body.matchAll(/^#{2,3} (.+?)\s*$/gm)].map(([, h]) =>
      h
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
    )
  );
}

export function checkTutorBank(
  slug: string,
  bank: TutorBank | undefined,
  body?: string
): string[] {
  const errors: string[] = [];
  const err = (msg: string) => errors.push(`${slug}.tutor.yaml: ${msg}`);
  if (!bank || typeof bank !== 'object') {
    err('missing colocated .tutor.yaml file for socratic module');
    return errors;
  }
  if (bank.module !== slug)
    err(`module "${bank.module}" does not match slug "${slug}"`);

  const subskills = Array.isArray(bank.subskills) ? bank.subskills : [];
  if (subskills.length < 4 || subskills.length > 10)
    err('subskills must have 4-10 items');
  const subskillIds = new Set<string>();
  for (const s of subskills) {
    if (!s?.id || !s?.title) err('every subskill needs an id and title');
    else if (subskillIds.has(s.id)) err(`duplicate subskill id "${s.id}"`);
    else subskillIds.add(s.id);
  }
  if (body !== undefined) {
    const ids = headingIds(body);
    for (const s of subskills)
      if (s?.sectionAnchor && !ids.has(s.sectionAnchor))
        err(
          `subskill "${s.id}" sectionAnchor "${s.sectionAnchor}" matches no heading in ${slug}.md`
        );
  }

  const diagnostic = Array.isArray(bank.diagnostic) ? bank.diagnostic : [];
  if (diagnostic.length < 3 || diagnostic.length > 5)
    err('diagnostic must have 3-5 questions');
  const diagDiffs = new Set<string>();
  diagnostic.forEach((d, i) => {
    const label = `diagnostic ${i + 1}`;
    if (!d?.id || !d?.prompt) err(`${label} needs an id and prompt`);
    if (!DIFFICULTIES.includes(d?.difficulty))
      err(`${label} difficulty must be easy/standard/hard`);
    else diagDiffs.add(d.difficulty);
    if (!Array.isArray(d?.options) || d.options.length < 2)
      err(`${label} needs at least 2 options`);
    else if (
      !Number.isInteger(d.correct) ||
      d.correct < 0 ||
      d.correct >= d.options.length
    )
      err(`${label} needs a valid correct option index`);
    if (!Array.isArray(d?.subskills) || !d.subskills.length)
      err(`${label} must map to at least one subskill`);
    else
      for (const sid of d.subskills)
        if (!subskillIds.has(sid))
          err(`${label} cites unknown subskill "${sid}"`);
  });
  if (diagnostic.length >= 3 && diagDiffs.size < 2)
    err('diagnostic must span at least 2 difficulty levels');

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- parsed, untyped input
  const checkFollowUp = (fu: any, label: string) => {
    if (!fu?.prompt) err(`${label} followUp is missing its prompt`);
    if (!Array.isArray(fu?.options) || fu.options.length < 2)
      err(`${label} followUp needs at least 2 options`);
    else if (
      !Number.isInteger(fu.correct) ||
      fu.correct < 0 ||
      fu.correct >= fu.options.length
    )
      err(`${label} followUp needs a valid correct option index`);
  };

  const probes = Array.isArray(bank.probes) ? bank.probes : [];
  const probesBySubskill = new Map<string, Set<string>>();
  const anglesBySubskill = new Map<string, Set<string>>();
  const devilsBySubskill = new Set<string>();
  const seenProbeIds = new Set<string>();

  probes.forEach((p, i) => {
    const label = `probe ${p?.id ?? i + 1}`;
    if (!p?.id || !p?.prompt) err(`${label} needs an id and prompt`);
    else if (seenProbeIds.has(p.id)) err(`duplicate probe id "${p.id}"`);
    else seenProbeIds.add(p.id);
    if (!subskillIds.has(p?.subskill))
      err(`${label} cites unknown subskill "${p?.subskill}"`);
    if (!ANGLES.includes(p?.angle))
      err(`${label} angle must be one of ${ANGLES.join('/')}`);
    if (!DIFFICULTIES.includes(p?.difficulty))
      err(`${label} difficulty must be easy/standard/hard`);
    if (!p?.microExplanation) err(`${label} is missing microExplanation`);

    if (subskillIds.has(p?.subskill)) {
      if (!probesBySubskill.has(p.subskill))
        probesBySubskill.set(p.subskill, new Set());
      probesBySubskill.get(p.subskill)!.add(p.id);
      if (!anglesBySubskill.has(p.subskill))
        anglesBySubskill.set(p.subskill, new Set());
      anglesBySubskill.get(p.subskill)!.add(p.angle);
      if (p.devilsAdvocate) devilsBySubskill.add(p.subskill);
    }

    if (p?.type === 'choice') {
      if (!Array.isArray(p.options) || p.options.length < 2)
        err(`${label} needs at least 2 options`);
      else if (
        !Number.isInteger(p.correct) ||
        p.correct < 0 ||
        p.correct >= p.options.length
      )
        err(`${label} needs a valid correct option index`);
      else {
        p.options.forEach((opt, oi) => {
          if (!opt?.text) err(`${label} option ${oi + 1} is missing text`);
          if (oi !== p.correct)
            checkFollowUp(opt?.followUp, `${label} option ${oi + 1}`);
        });
      }
    } else if (p?.type === 'numeric') {
      if (typeof p.answer !== 'number' || Number.isNaN(p.answer))
        err(`${label} needs a numeric answer`);
      checkFollowUp(p.defaultFollowUp, `${label} defaultFollowUp`);
      for (const [mi, m] of (p.misconceptions ?? []).entries()) {
        if (!m?.tag) err(`${label} misconception ${mi + 1} needs a tag`);
        checkFollowUp(m?.followUp, `${label} misconception ${mi + 1}`);
      }
    } else {
      err(`${label} type must be "choice" or "numeric"`);
    }

    if (p?.devilsAdvocate) {
      const da = p.devilsAdvocate;
      if (!da.prompt || !da.explanation)
        err(`${label} devilsAdvocate needs prompt and explanation`);
      if (!Array.isArray(da.options) || da.options.length < 2)
        err(`${label} devilsAdvocate needs at least 2 options`);
      else if (
        !Number.isInteger(da.correct) ||
        da.correct < 0 ||
        da.correct >= da.options.length
      )
        err(`${label} devilsAdvocate needs a valid correct index`);
    }
  });

  for (const sid of subskillIds) {
    const count = probesBySubskill.get(sid)?.size ?? 0;
    const angles = anglesBySubskill.get(sid)?.size ?? 0;
    if (count < 2)
      err(
        `subskill "${sid}" needs at least 2 independent probes (found ${count})`
      );
    if (angles < 2)
      err(
        `subskill "${sid}" needs at least 2 distinct probe angles (found ${angles})`
      );
    if (!devilsBySubskill.has(sid))
      err(`subskill "${sid}" needs at least 1 devilsAdvocate challenge`);
    const ti = bank.teachIt?.[sid];
    if (!ti) err(`subskill "${sid}" is missing a teachIt check`);
    else {
      if (!ti.prompt) err(`teachIt "${sid}" is missing prompt`);
      if (!Array.isArray(ti.rubric) || ti.rubric.length < 2)
        err(`teachIt "${sid}" needs at least 2 rubric criteria`);
      if (!ti.flawCheck?.prompt || !ti.flawCheck?.explanation)
        err(`teachIt "${sid}" flawCheck needs prompt and explanation`);
      if (
        !Array.isArray(ti.flawCheck?.options) ||
        ti.flawCheck.options.length < 2
      )
        err(`teachIt "${sid}" flawCheck needs at least 2 options`);
      else if (
        !Number.isInteger(ti.flawCheck.correct) ||
        ti.flawCheck.correct < 0 ||
        ti.flawCheck.correct >= ti.flawCheck.options.length
      )
        err(`teachIt "${sid}" flawCheck needs a valid correct index`);
    }
  }

  const cap = bank.capstone;
  if (!cap || typeof cap !== 'object')
    err('missing capstone integrative assessment');
  else {
    if (!cap.title || !cap.scenario) err('capstone needs title and scenario');
    if (!Array.isArray(cap.subskills) || cap.subskills.length < 2)
      err('capstone must integrate at least 2 subskills');
    else
      for (const sid of cap.subskills)
        if (!subskillIds.has(sid))
          err(`capstone cites unknown subskill "${sid}"`);
    if (!Array.isArray(cap.stages) || cap.stages.length < 2)
      err('capstone needs at least 2 stages');
    else
      cap.stages.forEach((st, i) => {
        const label = `capstone stage ${i + 1}`;
        if (!st?.prompt || !st?.explanation)
          err(`${label} needs prompt and explanation`);
        if (st?.type === 'choice') {
          if (!Array.isArray(st.options) || st.options.length < 2)
            err(`${label} needs at least 2 options`);
          else if (
            !Number.isInteger(st.correct) ||
            st.correct < 0 ||
            st.correct >= st.options.length
          )
            err(`${label} needs a valid correct index`);
        } else if (st?.type === 'numeric') {
          if (typeof st.answer !== 'number' || Number.isNaN(st.answer))
            err(`${label} needs a numeric answer`);
        } else err(`${label} type must be "choice" or "numeric"`);
      });
  }

  return errors;
}

// A YAML syntax error names its file and line instead of crashing the whole check.
function parseYaml(raw: string, file: string, errors: string[]): unknown {
  try {
    return parse(raw);
  } catch (e) {
    const line = (e as { linePos?: { line: number }[] }).linePos?.[0]?.line;
    const msg = (e as Error).message.split('\n')[0];
    errors.push(
      `${file}: invalid YAML${line ? ` at line ${line}` : ''}: ${msg}`
    );
    return undefined;
  }
}

export function readTutorBanks(
  dir = 'src/content/modules',
  errors: string[] = []
): Record<string, TutorBank> {
  const banks: Record<string, TutorBank> = {};
  for (const file of readdirSync(dir).filter((f) =>
    f.endsWith('.tutor.yaml')
  )) {
    const slug = file.slice(0, -'.tutor.yaml'.length);
    const raw = readFileSync(`${dir}/${file}`, 'utf8');
    const bank = parseYaml(raw, file, errors);
    if (bank !== undefined) banks[slug] = bank as TutorBank;
  }
  return banks;
}

export function readModules(
  dir = 'src/content/modules',
  errors: string[] = []
): Mod[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.md'))
    .flatMap((file) => {
      const raw = readFileSync(`${dir}/${file}`, 'utf8');
      const fm = raw.match(/^---\n([\s\S]*?)\n---\n/);
      const metadata = fm
        ? parseYaml(fm[1], `${file} frontmatter`, errors)
        : {};
      if (fm && metadata === undefined) return [];
      return [
        {
          file,
          slug: file.slice(0, -3),
          metadata: (metadata ?? {}) as Mod['metadata'],
          body: fm ? raw.slice(fm[0].length) : raw,
        },
      ];
    });
}

// Chapter question banks (src/content/chapters/*.yaml): strict, no baseline exemptions.
export const CHAPTER_MIN_QUESTIONS = { chapter: 14, bonus: 10 };
export const MAX_OPTION_CHARS = 100;
const CHOICE_KINDS = ['mcq', 'scenario', 'edge-case'];
const CHAPTER_KINDS = [...CHOICE_KINDS, 'numeric'];
const CHAPTER_DIFFICULTIES = ['standard', 'hard'];
const MAX_STRICTLY_LONGEST_SHARE = 0.4;

export function checkChapterBank(
  file: string,
  bank: ChapterBank | undefined,
  minQuestions?: number
): string[] {
  if (!bank || typeof bank !== 'object')
    return [`${file}: empty or invalid bank`];
  const errors: string[] = [];
  const err = (m: string) => errors.push(`${file}: ${m}`);
  const isBonus = String(bank.id ?? '').startsWith('bonus-');
  const min =
    minQuestions ??
    (isBonus ? CHAPTER_MIN_QUESTIONS.bonus : CHAPTER_MIN_QUESTIONS.chapter);
  const minScenario = isBonus ? 3 : 4;

  if (!bank.id) err('missing id');
  if (!bank.title) err('missing title');
  const recap = Array.isArray(bank.recap) ? bank.recap : [];
  if (recap.length < 4)
    err(`needs at least 4 recap items (has ${recap.length})`);
  recap.forEach((r, i) => {
    if (!r?.title || !r?.summary) err(`recap[${i}] needs a title and summary`);
  });

  const questions = Array.isArray(bank.questions) ? bank.questions : [];
  if (questions.length < min)
    err(`needs at least ${min} questions (has ${questions.length})`);
  const numeric = questions.filter((q) => q?.kind === 'numeric').length;
  if (numeric < 2) err(`needs at least 2 numeric questions (has ${numeric})`);
  const scen = questions.filter(
    (q) => q?.kind === 'scenario' || q?.kind === 'edge-case'
  ).length;
  if (scen < minScenario)
    err(
      `needs at least ${minScenario} scenario or edge-case questions (has ${scen})`
    );

  const seen = new Set<string>();
  let choiceCount = 0;
  let strictlyLongest = 0;
  questions.forEach((q, i) => {
    const where = `question ${q?.id ?? `#${i}`}`;
    if (!q?.id) err(`questions[${i}] missing id`);
    else if (seen.has(q.id)) err(`duplicate question id "${q.id}"`);
    else seen.add(q.id);
    if (!CHAPTER_KINDS.includes(q?.kind))
      err(`${where}: invalid kind "${q?.kind}"`);
    if (!CHAPTER_DIFFICULTIES.includes(q?.difficulty))
      err(`${where}: difficulty must be standard or hard`);
    const promptLen =
      typeof q?.prompt === 'string' ? q.prompt.trim().length : 0;
    const ctxLen =
      typeof q?.scenarioContext === 'string'
        ? q.scenarioContext.trim().length
        : 0;
    if (promptLen < 10 || promptLen + ctxLen < 25)
      err(`${where}: prompt must be at least 25 characters`);
    if (typeof q?.explanation !== 'string' || q.explanation.trim().length < 60)
      err(`${where}: explanation must be at least 60 characters`);

    if (q?.kind === 'numeric') {
      if (typeof q.answer !== 'number' || !Number.isFinite(q.answer))
        err(`${where}: numeric answer must be a finite number`);
      if (typeof q.unit !== 'string' || !q.unit.trim())
        err(`${where}: numeric question needs a unit`);
      return;
    }
    if (!CHOICE_KINDS.includes(q?.kind)) return;
    const options = Array.isArray(q.options) ? q.options : [];
    if (options.length !== 4) {
      err(`${where}: needs exactly 4 options (has ${options.length})`);
      return;
    }
    const texts = options.map((o) => (typeof o === 'string' ? o.trim() : ''));
    texts.forEach((t, j) => {
      if (!t) err(`${where}: option ${j} is empty`);
      else if (t.length > MAX_OPTION_CHARS)
        err(
          `${where}: option ${j} is ${t.length} chars (max ${MAX_OPTION_CHARS}); move the reasoning into explanation`
        );
    });
    if (!Number.isInteger(q.correct) || q.correct < 0 || q.correct > 3) {
      err(`${where}: correct must be an integer 0..3`);
      return;
    }
    const lens = texts.map((t) => t.length);
    const right = lens[q.correct];
    const longestWrong = Math.max(...lens.filter((_, j) => j !== q.correct));
    const longest = Math.max(...lens);
    const shortest = Math.min(...lens);
    choiceCount++;
    if (right > longestWrong) strictlyLongest++;
    if (right > 1.25 * longestWrong && right - longestWrong >= 8)
      err(
        `${where}: right answer (${right} chars) is over 1.25× the longest wrong one (${longestWrong}); make options similar in length`
      );
    if (longest > 1.55 * shortest && longest - shortest >= 14)
      err(
        `${where}: option lengths spread ${shortest}..${longest} chars (max 1.55×); make options similar in length`
      );
  });
  if (choiceCount && strictlyLongest / choiceCount > MAX_STRICTLY_LONGEST_SHARE)
    err(
      `correct answer is strictly the longest option in ${strictlyLongest}/${choiceCount} questions (max 40%); balance option lengths`
    );
  return errors;
}

export function readChapterBanks(
  dir = 'src/content/chapters',
  errors: string[] = []
): Record<string, ChapterBank> {
  const banks: Record<string, ChapterBank> = {};
  let files: string[];
  try {
    files = readdirSync(dir).filter((f) => f.endsWith('.yaml'));
  } catch {
    return banks;
  }
  for (const file of files) {
    const bank = parseYaml(
      readFileSync(`${dir}/${file}`, 'utf8'),
      file,
      errors
    );
    if (bank !== undefined)
      banks[file.slice(0, -'.yaml'.length)] = bank as ChapterBank;
  }
  return banks;
}

if (import.meta.main) {
  const ids = new Set(siteGlossary.map((e) => e.id));
  const visualKinds = readVisualKinds();
  const parseErrors: string[] = [];
  const banks = readTutorBanks(undefined, parseErrors);
  const mods = readModules(undefined, parseErrors);
  const outlineSlugs = new Set(
    siteOutline.flatMap((s) => s.modules.map((m) => m.slug))
  );
  const errors = [
    ...parseErrors,
    ...checkOutline(siteOutline),
    ...checkBookMap(
      [...siteBookChapters, ...siteDeepDives],
      siteBonusSlugs,
      siteOutline
    ),
    ...checkGlossary(siteGlossary, siteOutline),
    ...checkStudyPlan(siteStudyPlan, siteOutline),
    ...mods.flatMap((mod) => [
      ...checkModule(mod, siteOutline, ids, visualKinds),
      ...(mod.metadata.socratic === true
        ? checkTutorBank(mod.slug, banks[mod.slug], mod.body)
        : []),
    ]),
  ];
  // Every topic in the outline must have a question bank.
  for (const slug of outlineSlugs) {
    if (!banks[slug])
      errors.push(`${slug}: missing question bank ${slug}.tutor.yaml`);
  }
  // Answer-quality ratchet: modules in a baseline are skipped, and must leave it once fixed.
  for (const mod of mods) {
    const lengthErrs = [
      ...checkAnswerLengths(mod.file, { quiz: mod.metadata.quiz }),
      ...(banks[mod.slug]
        ? checkAnswerLengths(`${mod.slug}.tutor.yaml`, banks[mod.slug])
        : []),
    ];
    if (!LENGTH_TELL_BASELINE.has(mod.slug)) errors.push(...lengthErrs);
    else if (!lengthErrs.length)
      errors.push(
        `${mod.slug}: passes the answer-length rule now; remove it from LENGTH_TELL_BASELINE in scripts/answer-quality.ts`
      );
    if (mod.metadata.socratic !== true) continue;
    const stepErrs = checkInlineStep(mod.file, mod.body);
    if (!INLINE_STEP_BASELINE.has(mod.slug)) errors.push(...stepErrs);
    else if (!stepErrs.length)
      errors.push(
        `${mod.slug}: has an inline <SocraticStep> now; remove it from INLINE_STEP_BASELINE in scripts/answer-quality.ts`
      );
  }
  for (const [slug, bank] of Object.entries(banks)) {
    const mod = mods.find((m) => m.slug === slug);
    if (!mod) {
      if (!outlineSlugs.has(slug)) {
        errors.push(`${slug}.tutor.yaml: slug "${slug}" is not in the outline`);
      } else {
        errors.push(...checkTutorBank(slug, bank));
        if (!LENGTH_TELL_BASELINE.has(slug)) {
          errors.push(...checkAnswerLengths(`${slug}.tutor.yaml`, bank));
        }
      }
    } else if (!mod.metadata.socratic) {
      errors.push(...checkTutorBank(slug, bank, mod.body));
    }
  }
  // Dedicated chapter and bonus banks: every one must exist and pass, no exemptions.
  const chapterBanks = readChapterBanks(undefined, errors);
  const expected = new Map<string, number>([
    ...siteBookChapters.map(
      (c) => [c.id, CHAPTER_MIN_QUESTIONS.chapter] as const
    ),
    ...siteBonusSlugs.map(
      (s) => [`bonus-${s}`, CHAPTER_MIN_QUESTIONS.bonus] as const
    ),
    ...siteDeepDives.map((d) => [d.id, CHAPTER_MIN_QUESTIONS.chapter] as const),
  ]);
  for (const [id, min] of expected) {
    const bank = chapterBanks[id];
    if (!bank) {
      errors.push(
        `src/content/chapters/${id}.yaml: missing chapter question bank`
      );
      continue;
    }
    if (bank.id !== id)
      errors.push(`${id}.yaml: id "${bank.id}" must match the file name`);
    errors.push(...checkChapterBank(`${id}.yaml`, bank, min));
  }
  for (const id of Object.keys(chapterBanks))
    if (!expected.has(id))
      errors.push(
        `${id}.yaml: unknown chapter bank id (not a book chapter, bonus case study or deep dive)`
      );
  if (errors.length) {
    console.error(`Content check failed:\n  ${errors.join('\n  ')}`);
    process.exit(1);
  }
  console.log('Content check passed');
}
