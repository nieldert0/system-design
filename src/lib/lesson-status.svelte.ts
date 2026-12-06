// What the learner has done with each lesson, read from the reactive progress stores.
import { socraticReady } from './content.js';
import { mastery } from './mastery-state.svelte.js';
import { progress } from './progress-state.svelte.js';

export type LessonStatus =
  | { kind: 'due' }
  | { kind: 'done'; mastered: boolean }
  | { kind: 'read' }
  | { kind: 'level'; percent: number }
  | { kind: 'tutor' }
  | { kind: 'none' };

/**
 * Done, for module progress and Continue: read to the end, quiz passed, or
 * mastered in tutor mode. Most lessons have no quiz, so reading must count.
 */
export const lessonDone = (slug: string) =>
  progress.isRead(slug) || mastery.isMastered(slug) || progress.isPassed(slug);

export const dueLessons = () =>
  new Set(mastery.getDueReviews().map((r) => r.slug));

export function lessonStatus(slug: string, due: Set<string>): LessonStatus {
  if (due.has(slug)) return { kind: 'due' };
  const mastered = mastery.isMastered(slug);
  if (mastered || progress.isPassed(slug)) return { kind: 'done', mastered };
  const m = mastery.getModule(slug);
  const levels = m?.placed
    ? Object.values(m.subskills).map((s) => s.level)
    : [];
  if (levels.length) {
    const sum = levels.reduce<number>((a, b) => a + b, 0);
    return {
      kind: 'level',
      percent: Math.round((sum / (levels.length * 5)) * 100),
    };
  }
  if (progress.isRead(slug)) return { kind: 'read' };
  return socraticReady.has(slug) ? { kind: 'tutor' } : { kind: 'none' };
}
