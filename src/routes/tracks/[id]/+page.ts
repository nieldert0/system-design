import { error } from '@sveltejs/kit';
import { findTrack, tracks } from '#lib/book-map.js';
import type { EntryGenerator, PageLoad } from './$types';

export const entries: EntryGenerator = () => tracks.map((t) => ({ id: t.id }));

export const load: PageLoad = ({ params }) => {
  const track = findTrack(params.id);
  if (!track) error(404, 'Track not found');
  return { track };
};
