import { error } from '@sveltejs/kit';
import { deepDiveModules, findDeepDive } from '#lib/book-map.js';
import { loadBank } from '#lib/chapter-banks.js';
import type { EntryGenerator, PageLoad } from './$types';

export const entries: EntryGenerator = () =>
  deepDiveModules.map((d) => ({ id: d.id }));

export const load: PageLoad = async ({ params }) => {
  const mod = findDeepDive(params.id);
  if (!mod) error(404, 'Deep dive not found');
  const loaded = await loadBank(mod.id);
  if (!loaded) error(404, 'Deep dive question bank not found');
  const idx = deepDiveModules.findIndex((d) => d.id === mod.id);
  const nextMod = deepDiveModules[idx + 1];
  return {
    mod,
    questions: loaded.questions,
    recap: loaded.recap,
    nextMod,
  };
};
