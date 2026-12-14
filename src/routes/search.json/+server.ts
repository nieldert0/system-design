// Build-time search index: tracks, book chapters, deep dives, topics and glossary terms.
import { json } from '@sveltejs/kit';
import { allModules } from '#lib/outline.js';
import {
  bookChapters,
  bookParts,
  deepDiveModules,
  tracks,
} from '#lib/book-map.js';
import { glossary } from '#lib/glossary.js';

export const prerender = true;

export type SearchEntry = {
  kind: 'track' | 'chapter' | 'deep-dive' | 'topic' | 'term';
  label: string;
  context: string;
  href: string;
};

export function GET() {
  const entries: SearchEntry[] = tracks.map((t) => ({
    kind: 'track',
    label: t.title,
    context: `${t.units.length} units`,
    href: `/tracks/${t.id}`,
  }));
  for (const c of bookChapters)
    entries.push({
      kind: 'chapter',
      label: `Ch. ${c.number}: ${c.title}`,
      context: bookParts.find((p) => p.id === c.part)?.title ?? '',
      href: `/chapters/${c.id}`,
    });
  for (const d of deepDiveModules)
    entries.push({
      kind: 'deep-dive',
      label: d.title,
      context: `Deep dive · ${d.tag}`,
      href: `/deep-dives/${d.id}`,
    });
  for (const m of allModules)
    entries.push({
      kind: 'topic',
      label: m.title,
      context: m.sectionTitle,
      href: `/modules/${m.slug}`,
    });
  for (const g of glossary)
    entries.push({
      kind: 'term',
      label: g.term,
      context: 'Glossary',
      href: `/glossary#${g.id}`,
    });
  return json(entries);
}
