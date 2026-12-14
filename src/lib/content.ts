import type { Component } from 'svelte';
import { parse } from 'yaml';
import { allModules } from './outline.js';
import {
  extractQuestions,
  extractRecap,
  type DrillQuestion,
  type RecapItem,
} from './questions.js';
import type { TutorBank } from './tutor.js';

export type Source = {
  id: string;
  title: string;
  url: string;
  license: string;
  use: 'copied' | 'reworded' | 'quoted';
};
export type Question = {
  prompt: string;
  options: string[];
  correct: number;
  explanation: string;
};
export type ModuleMeta = {
  slug: string;
  title: string;
  section: string;
  upgraded?: boolean;
  socratic?: boolean;
  readFirst?: string[];
  sources: Source[];
  quiz: Question[];
};

const docs = import.meta.glob<{ default: Component; metadata: ModuleMeta }>(
  '/src/content/modules/*.md'
);
const tutorFiles = import.meta.glob<string>(
  '/src/content/modules/*.tutor.yaml',
  {
    query: '?raw',
    import: 'default',
  }
);
const path = (slug: string) => `/src/content/modules/${slug}.md`;
const tutorPath = (slug: string) => `/src/content/modules/${slug}.tutor.yaml`;

/** Slugs of modules that have a colocated Socratic tutor bank. */
export const socraticReady = new Set(
  Object.keys(tutorFiles).map((p) =>
    p.slice(p.lastIndexOf('/') + 1, -'.tutor.yaml'.length)
  )
);
/** Slugs of topics with prose or a question bank, used to generate the statically rendered pages. */
export const written = new Set([
  ...Object.keys(docs).map((p) => p.slice(p.lastIndexOf('/') + 1, -3)),
  ...socraticReady,
]);

export const loadModule = async (slug: string) => {
  const load = docs[path(slug)];
  return load ? load() : undefined;
};

export const loadTutorBank = async (
  slug: string
): Promise<TutorBank | undefined> => {
  const load = tutorFiles[tutorPath(slug)];
  if (!load) return undefined;
  const raw = await load();
  return parse(raw) as TutorBank;
};

export const findModule = (slug: string) =>
  allModules.find((m) => m.slug === slug);

/** Nearest module before and after this one in outline order. */
export const neighbours = (slug: string) => {
  const ready = allModules.filter(
    (m) => written.has(m.slug) || m.slug === slug
  );
  const i = ready.findIndex((m) => m.slug === slug);
  return { prev: ready[i - 1], next: ready[i + 1] };
};

export type TopicQuestions = {
  questions: DrillQuestion[];
  recap: RecapItem[];
  bank?: TutorBank;
};

/** A topic's drill questions from its tutor bank and frontmatter quiz. */
export const loadTopicQuestions = async (
  slug: string
): Promise<TopicQuestions | undefined> => {
  const [bank, mod] = await Promise.all([
    loadTutorBank(slug),
    loadModule(slug),
  ]);
  if (!bank && !mod) return undefined;
  const title = findModule(slug)?.title ?? mod?.metadata.title ?? slug;
  return {
    questions: extractQuestions(slug, title, bank, mod?.metadata.quiz),
    recap: extractRecap(bank),
    bank,
  };
};

export const loadMultipleTopicQuestions = async (
  slugs: string[]
): Promise<DrillQuestion[]> => {
  const all = await Promise.all(slugs.map(loadTopicQuestions));
  return all.flatMap((t) => t?.questions ?? []);
};
