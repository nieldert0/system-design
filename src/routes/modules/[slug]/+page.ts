import { error } from '@sveltejs/kit';
import { findModule, loadModule, loadTopicQuestions } from '#lib/content.js';
import { loadBonusBank } from '#lib/chapter-banks.js';
import { allModules } from '#lib/outline.js';
import { hasDiagrams } from '#lib/diagram-map.js';
import type { EntryGenerator, PageLoad } from './$types';

export const entries: EntryGenerator = () =>
  allModules.map((m) => ({ slug: m.slug }));

export const load: PageLoad = async ({ params }) => {
  const mod = findModule(params.slug);
  if (!mod) error(404, 'Topic not found');
  // Bonus case studies use their dedicated bank; other topics (⌘K jumps) use the topic bank.
  const [bonus, doc] = await Promise.all([
    loadBonusBank(params.slug),
    loadModule(params.slug),
  ]);
  const topicData = bonus ?? (await loadTopicQuestions(params.slug));
  if (!topicData) error(404, 'Topic not found');
  return {
    slug: params.slug,
    title: mod.title,
    section: mod.section,
    sectionTitle: mod.sectionTitle,
    questions: topicData.questions,
    recap: topicData.recap,
    docComponent: doc?.default,
    meta: doc?.metadata,
    hasDiagrams: hasDiagrams(params.slug),
  };
};
