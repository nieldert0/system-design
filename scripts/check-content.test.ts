import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkGlossary,
  checkModule,
  checkStudyPlan,
  checkTutorBank,
  CASE_STUDY_SECTIONS,
  DEPTH_SECTIONS,
  readModules,
  readTutorBanks,
} from './check-content.ts';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TutorBank } from '../src/lib/tutor.ts';

const words = (n: number) => Array(n).fill('word').join(' ');
const deep = (
  headings: string[],
  { links = 2, questions = 3, length = 1600 } = {}
) =>
  headings
    .map((h) => {
      if (h === 'Go deeper')
        return `## ${h}\n${Array(links).fill('- [Doc](https://x): adds y').join('\n')}\n`;
      if (h === 'Common follow-up questions')
        return `## ${h}\n${Array(questions).fill('### Why?\nBecause.').join('\n')}\n`;
      return `## ${h}\n`;
    })
    .join('') + words(length);
const outline = [
  {
    slug: 's',
    title: 'S',
    summary: 'A module.',
    modules: [
      { slug: 'a', title: 'A' },
      { slug: 'b', title: 'B' },
    ],
  },
];
const bare = () => ({
  file: 'a.md',
  slug: 'a',
  metadata: {
    slug: 'a',
    title: 'A',
    section: 's',
    readFirst: ['b'],
    sources: [
      {
        id: 'p',
        title: 'Primer',
        url: 'https://x',
        license: 'CC BY 4.0',
        use: 'copied',
      },
    ],
    quiz: Array(5).fill({
      prompt: 'Q?',
      options: ['a', 'b'],
      correct: 0,
      explanation: 'E.',
    }),
  } as Record<string, any>, // eslint-disable-line @typescript-eslint/no-explicit-any -- frontmatter fixture
  body: '## What it is\nx <Src id="p" />\n## How it works\n## Trade-offs\n## Interview tips\n',
});
const good = () => {
  const mod = bare();
  mod.body += deep(DEPTH_SECTIONS);
  return mod;
};
const errs = (mod = good()) => checkModule(mod, outline);

test('a valid module passes', () => assert.deepEqual(errs(), []));
test('missing required section fails', () => {
  const mod = good();
  mod.body = mod.body.replace('## Trade-offs\n', '');
  assert.match(errs(mod).join(), /Trade-offs/);
});
test('source without license fails', () => {
  const mod = good();
  delete mod.metadata.sources[0].license;
  assert.match(errs(mod).join(), /license/);
});
test('no sources fails', () => {
  const mod = good();
  mod.metadata.sources = [];
  assert.match(errs(mod).join(), /source/);
});
test('chip pointing at an undeclared source fails', () => {
  const mod = good();
  mod.body += '<Src id="nope" />';
  assert.match(errs(mod).join(), /nope/);
});
test('unknown read-first slug fails', () => {
  const mod = good();
  mod.metadata.readFirst = ['ghost'];
  assert.match(errs(mod).join(), /ghost/);
});
test('module not in the outline fails', () => {
  const mod = good();
  mod.slug = 'zzz';
  mod.metadata.slug = 'zzz';
  assert.match(errs(mod).join(), /zzz/);
});
test('frontmatter disagreeing with outline fails', () => {
  const mod = good();
  mod.metadata.title = 'Wrong';
  assert.match(errs(mod).join(), /title/);
});

const q = (correct = 0) => ({
  prompt: 'Q?',
  options: ['a', 'b', 'c'],
  correct,
  explanation: 'Because.',
});
const withQuiz = (quiz: unknown) => {
  const mod = good();
  mod.metadata.quiz = quiz;
  return errs(mod).join();
};

test('quiz must have 5 to 8 questions', () => {
  assert.match(withQuiz([q(), q(), q(), q()]), /5.8 questions/);
  assert.match(withQuiz(Array(9).fill(q())), /5.8 questions/);
  assert.match(withQuiz(undefined), /5.8 questions/);
  assert.equal(withQuiz(Array(5).fill(q())), '');
});
test('each question needs exactly one valid correct option', () => {
  assert.match(withQuiz([...Array(4).fill(q()), q(3)]), /question 5.*correct/);
  assert.match(
    withQuiz([...Array(4).fill(q()), { ...q(), correct: [0, 1] }]),
    /question 5.*correct/
  );
});
test('each question needs an explanation and a prompt', () => {
  assert.match(
    withQuiz([...Array(4).fill(q()), { ...q(), explanation: '' }]),
    /question 5.*explanation/
  );
  assert.match(
    withQuiz([...Array(4).fill(q()), { ...q(), prompt: '' }]),
    /question 5.*prompt/
  );
});

const entry = () => ({
  id: 'lat',
  term: 'Latency',
  definition: 'Time taken.',
  module: 'a',
  source: { title: 'Primer', url: 'https://x', license: 'CC BY 4.0' },
});
test('a valid glossary passes', () =>
  assert.deepEqual(checkGlossary([entry()], outline), []));
test('glossary entry with unknown teaching module fails', () =>
  assert.match(
    checkGlossary([{ ...entry(), module: 'ghost' }], outline).join(),
    /ghost/
  ));
test('glossary entry missing its source or license fails', () => {
  assert.match(
    checkGlossary([{ ...entry(), source: undefined as never }], outline).join(),
    /source/
  );
  assert.match(
    checkGlossary(
      [{ ...entry(), source: { ...entry().source, license: '' } }],
      outline
    ).join(),
    /license/
  );
});
test('glossary entry missing its definition or a duplicate id fails', () => {
  assert.match(
    checkGlossary([{ ...entry(), definition: '' }], outline).join(),
    /definition/
  );
  assert.match(checkGlossary([entry(), entry()], outline).join(), /duplicate/);
});
test('a term marker citing an unknown glossary id fails', () => {
  const mod = good();
  mod.body += '<Term id="nope">x</Term>';
  assert.match(checkModule(mod, outline, new Set(['lat'])).join(), /nope/);
  mod.body = good().body + '<Term id="lat">x</Term>';
  assert.deepEqual(checkModule(mod, outline, new Set(['lat'])), []);
});

test('study plan with known slugs passes', () =>
  assert.deepEqual(
    checkStudyPlan(
      [{ id: 'short', label: '1 week', slugs: ['a', 'b'] }],
      outline
    ),
    []
  ));
test('study plan with an unknown slug fails', () =>
  assert.match(
    checkStudyPlan(
      [{ id: 'short', label: '1 week', slugs: ['a', 'ghost'] }],
      outline
    ).join(),
    /short.*ghost/
  ));
test('study plan with an empty tier fails', () =>
  assert.match(
    checkStudyPlan(
      [{ id: 'long', label: '3+ months', slugs: [] }],
      outline
    ).join(),
    /long.*empty/
  ));

const kinds = { Flow: 'walkthrough', Pic: 'diagram' } as const;
const visualOutline = (visual: 'walkthrough' | 'diagram' | 'none') => [
  {
    slug: 's',
    title: 'S',
    modules: [
      { slug: 'a', title: 'A', visual },
      { slug: 'b', title: 'B', visual: 'none' as const },
    ],
  },
];
const visualErrs = (visual: 'walkthrough' | 'diagram' | 'none', extra = '') => {
  const mod = good();
  mod.body += extra;
  return checkModule(mod, visualOutline(visual), undefined, kinds).join();
};
test('a module marked walkthrough fails without a walkthrough component', () => {
  assert.match(visualErrs('walkthrough'), /walkthrough/);
  assert.match(visualErrs('walkthrough', '<Pic />'), /walkthrough/);
  assert.equal(visualErrs('walkthrough', '<Flow />'), '');
});
test('a module marked diagram fails without a diagram component', () => {
  assert.match(visualErrs('diagram', '<Flow />'), /diagram/);
  assert.equal(visualErrs('diagram', '<Pic />'), '');
});
test('a module marked none needs no visual', () =>
  assert.equal(visualErrs('none'), ''));

const depth = (extra: string) => {
  const mod = bare();
  mod.body += extra;
  return errs(mod).join();
};

test('a concept module meeting the standard passes', () =>
  assert.equal(depth(deep(DEPTH_SECTIONS)), ''));
test('a module missing a depth section fails', () =>
  assert.match(
    depth(deep(DEPTH_SECTIONS.filter((h) => h !== 'Worked example'))),
    /Worked example/
  ));
test('"Go deeper" needs two links and follow-ups need three questions', () => {
  assert.match(depth(deep(DEPTH_SECTIONS, { links: 1 })), /Go deeper.*2 links/);
  assert.match(depth(deep(DEPTH_SECTIONS, { questions: 2 })), /3 questions/);
});
test('a module below the word floor fails', () =>
  assert.match(depth(deep(DEPTH_SECTIONS, { length: 100 })), /word floor/));
test('a case study uses its own sections and a higher floor', () => {
  const caseOutline = [
    {
      slug: 'case-studies',
      title: 'C',
      modules: [
        { slug: 'a', title: 'A' },
        { slug: 'b', title: 'B' },
      ],
    },
  ];
  const mod = bare();
  mod.metadata.section = 'case-studies';
  mod.body += deep(CASE_STUDY_SECTIONS, { length: 2100 });
  assert.deepEqual(checkModule(mod, caseOutline), []);
  mod.body = bare().body + deep(CASE_STUDY_SECTIONS, { length: 1600 });
  assert.match(checkModule(mod, caseOutline).join(), /2000-word floor/);
});

const fu = () => ({ prompt: 'Narrow?', options: ['Yes', 'No'], correct: 0 });
const da = () => ({
  prompt: 'Are you sure?',
  options: ['Defend', 'Fold'],
  correct: 0,
  explanation: 'Because.',
});
const subskills = () => [
  { id: 's1', title: 'S1' },
  { id: 's2', title: 'S2' },
  { id: 's3', title: 'S3' },
  { id: 's4', title: 'S4' },
];
const validBank = (): TutorBank => ({
  module: 'a',
  subskills: subskills(),
  diagnostic: [
    {
      id: 'd1',
      difficulty: 'easy',
      subskills: ['s1', 's2'],
      prompt: 'D1?',
      options: ['A', 'B'],
      correct: 0,
    },
    {
      id: 'd2',
      difficulty: 'standard',
      subskills: ['s3'],
      prompt: 'D2?',
      options: ['A', 'B'],
      correct: 0,
    },
    {
      id: 'd3',
      difficulty: 'hard',
      subskills: ['s4'],
      prompt: 'D3?',
      options: ['A', 'B'],
      correct: 0,
    },
  ],
  probes: ['s1', 's2', 's3', 's4'].flatMap((sid) => [
    {
      id: `${sid}-1`,
      subskill: sid,
      angle: 'predict' as const,
      difficulty: 'standard' as const,
      type: 'choice' as const,
      prompt: 'P1?',
      options: [
        { text: 'Right' },
        { text: 'Wrong', misconceptionTag: 'm1', followUp: fu() },
      ],
      correct: 0,
      microExplanation: 'Explain.',
      devilsAdvocate: da(),
    },
    {
      id: `${sid}-2`,
      subskill: sid,
      angle: 'flaw' as const,
      difficulty: 'hard' as const,
      type: 'numeric' as const,
      prompt: 'P2?',
      answer: 42,
      defaultFollowUp: fu(),
      microExplanation: 'Explain.',
    },
  ]),
  teachIt: Object.fromEntries(
    ['s1', 's2', 's3', 's4'].map((sid) => [
      sid,
      {
        prompt: 'Teach it',
        rubric: ['Criterion 1', 'Criterion 2'],
        flawCheck: {
          prompt: 'Which is accurate?',
          options: ['Good', 'Bad'],
          correct: 0,
          explanation: 'Why.',
        },
      },
    ])
  ),
  capstone: {
    title: 'Capstone',
    scenario: 'Combine everything.',
    subskills: ['s1', 's2'],
    stages: [
      {
        type: 'choice',
        prompt: 'Stage 1?',
        options: ['A', 'B'],
        correct: 0,
        explanation: 'E1',
      },
      { type: 'numeric', prompt: 'Stage 2?', answer: 10, explanation: 'E2' },
    ],
  },
});

test('a valid tutor bank passes', () =>
  assert.deepEqual(checkTutorBank('a', validBank()), []));
test('sectionAnchor matching a heading passes', () => {
  const b = validBank();
  b.subskills[0].sectionAnchor = 'how-it-works';
  assert.deepEqual(checkTutorBank('a', b, '## How it works\n\ntext'), []);
});
test('sectionAnchor matching no heading fails', () => {
  const b = validBank();
  b.subskills[0].sectionAnchor = 'gone-section';
  assert.match(
    checkTutorBank('a', b, '## How it works\n').join(),
    /sectionAnchor "gone-section" matches no heading/
  );
});
test('missing tutor bank fails', () =>
  assert.match(checkTutorBank('a', undefined).join(), /missing/));
test('wrong option without narrowing followUp fails', () => {
  const b = validBank();
  const p = b.probes[0];
  if (p.type === 'choice') delete p.options[1].followUp;
  assert.match(checkTutorBank('a', b).join(), /followUp/);
});
test('subskill with fewer than 2 distinct angles fails', () => {
  const b = validBank();
  b.probes[1].angle = 'predict';
  assert.match(checkTutorBank('a', b).join(), /distinct probe angles/);
});
test('subskill missing devilsAdvocate fails', () => {
  const b = validBank();
  delete b.probes[0].devilsAdvocate;
  assert.match(checkTutorBank('a', b).join(), /devilsAdvocate/);
});
test('subskill missing teachIt fails', () => {
  const b = validBank();
  delete b.teachIt.s4;
  assert.match(checkTutorBank('a', b).join(), /teachIt/);
});

test('a folded topic as its own module fails (ADR-0001)', async () => {
  const { checkOutline } = await import('./check-content.ts');
  assert.deepEqual(checkOutline(outline), []);
  const bad = [
    {
      slug: 's',
      title: 'S',
      modules: [{ slug: 'grpc-streaming', title: 'gRPC' }],
    },
  ];
  assert.match(checkOutline(bad as never).join(), /api-design/);
});

test('a blank line inside a component opening tag fails', () => {
  const mod = good();
  mod.body += '<SocraticStep\nlabel="a -> b"\n\n>\n\nText\n</SocraticStep>\n';
  assert.match(errs(mod).join(), /blank line inside/);
  const ok = good();
  ok.body += '<SocraticStep\nlabel="x"\n>\n\nText\n</SocraticStep>\n';
  assert.doesNotMatch(errs(ok).join(), /blank line inside/);
});

test('an orphaned closing tag fails; self-closing and paired tags pass', () => {
  const mod = good();
  mod.body += 'Text\n\n</SocraticStep>\n';
  assert.match(errs(mod).join(), /0 opening and 1 closing/);
  const ok = good();
  ok.body +=
    '<SocraticStep\nlabel="a -> b"\n>\n\nText\n\n</SocraticStep>\n<Src id="p" />\n';
  assert.doesNotMatch(errs(ok).join(), /opening and/);
});
test('a capitalised type inside fenced code is not a stray tag', () => {
  const mod = good();
  mod.body += '\n```sql\nattachments LIST<TEXT>,\n```\n';
  assert.doesNotMatch(errs(mod).join(), /opening and/);
});

test('invalid YAML is reported with file and line instead of crashing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'check-content-'));
  try {
    writeFileSync(
      join(dir, 'bad.tutor.yaml'),
      "module: bad\nprompt: 'it\\'s broken'\n"
    );
    writeFileSync(
      join(dir, 'bad.md'),
      '---\nslug: bad\nexplanation: a: b\n---\nBody\n'
    );
    writeFileSync(join(dir, 'good.md'), '---\nslug: good\n---\nBody\n');
    const errors: string[] = [];
    const banks = readTutorBanks(dir, errors);
    const mods = readModules(dir, errors);
    assert.deepEqual(Object.keys(banks), []);
    assert.deepEqual(
      mods.map((m) => m.slug),
      ['good']
    );
    assert.equal(errors.length, 2);
    assert.match(errors[0], /^bad\.tutor\.yaml: invalid YAML at line 2/);
    assert.match(errors[1], /^bad\.md frontmatter: invalid YAML at line 2/);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('braces inside a quoted component attribute fail', () => {
  const mod = good();
  mod.body +=
    '<SocraticStep\n\tprompt="Call `GET /invoices/{id}` now"\n>\n\nx\n\n</SocraticStep>\n';
  assert.match(errs(mod).join(), /contains \{ or \}/);
  mod.body = mod.body.replace('{id}', ':id');
  assert.deepEqual(errs(mod), []);
});

test('a module slug that matches a lesson slug fails (ADR-0003)', async () => {
  const { checkOutline } = await import('./check-content.ts');
  const bad = [
    {
      slug: 'dns',
      title: 'DNS',
      summary: 'x',
      modules: [{ slug: 'dns', title: 'DNS' }],
    },
  ];
  assert.match(checkOutline(bad as never).join(), /share \/modules\/dns/);
});

test('a module without a summary fails (ADR-0003)', async () => {
  const { checkOutline } = await import('./check-content.ts');
  const bad = [{ slug: 's', title: 'S', summary: ' ', modules: [] }];
  assert.match(checkOutline(bad as never).join(), /summary/);
});
