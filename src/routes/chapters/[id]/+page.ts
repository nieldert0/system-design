import { error } from '@sveltejs/kit';
import { bookChapters, findChapter } from '#lib/book-map.js';
import { loadChapterBank } from '#lib/chapter-banks.js';
import type { EntryGenerator, PageLoad } from './$types';

export const entries: EntryGenerator = () =>
  bookChapters.map((c) => ({ id: c.id }));

export const load: PageLoad = async ({ params }) => {
  const chapter = findChapter(params.id);
  if (!chapter) error(404, 'Chapter not found');
  const loaded = await loadChapterBank(chapter.id);
  if (!loaded) error(404, 'Chapter question bank not found');
  const nextChapter = bookChapters.find((c) => c.number === chapter.number + 1);
  return {
    chapter,
    questions: loaded.questions,
    recap: loaded.recap,
    nextChapter,
  };
};
