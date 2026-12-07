import { error } from '@sveltejs/kit';
import { findSection, outline } from '#lib/outline.js';
import type { EntryGenerator, PageLoad } from './$types';

export const entries: EntryGenerator = () =>
  outline.map((s) => ({ slug: s.slug }));

export const load: PageLoad = ({ params }) => {
  const section = findSection(params.slug);
  if (!section) error(404, 'Module not found');
  return { section };
};
