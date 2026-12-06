// How the outline reads as a course: each section is a module the learner works
// through, its modules are lessons (docs/adr/0003). Pure, so it can be tested.
import { outline, type OutlineSection } from './outline.ts';

export type ModuleCompletion = {
  done: number;
  total: number;
  /** The first lesson not done yet: where Start/Continue goes. */
  next?: { slug: string; title: string };
  complete: boolean;
};

export function moduleProgress(
  section: OutlineSection,
  isDone: (slug: string) => boolean
): ModuleCompletion {
  const total = section.modules.length;
  const done = section.modules.filter((m) => isDone(m.slug)).length;
  return {
    done,
    total,
    next: section.modules.find((m) => !isDone(m.slug)),
    complete: total > 0 && done === total,
  };
}

/** The modules before and after this one in course order, and its 1-based number. */
export function moduleNeighbours(slug: string) {
  const i = outline.findIndex((s) => s.slug === slug);
  return {
    number: i + 1,
    count: outline.length,
    prev: i > 0 ? outline[i - 1] : undefined,
    next: i >= 0 ? outline[i + 1] : undefined,
  };
}

/** Where a lesson sits in its module, 1-based, for "Lesson 2 of 5". */
export function lessonPosition(slug: string) {
  for (const section of outline) {
    const i = section.modules.findIndex((m) => m.slug === slug);
    if (i >= 0)
      return { section, number: i + 1, count: section.modules.length };
  }
  return undefined;
}
