// What the learner has done with each topic, read from the reactive drill and mastery stores.
// Reading no longer counts: a topic is done when its questions are answered well.
import { drills } from './drill-state.svelte.js';
import { mastery } from './mastery-state.svelte.js';
import { progress } from './progress-state.svelte.js';

export type TopicStatus =
  | { kind: 'due'; count: number }
  | { kind: 'done'; mastered: number }
  | { kind: 'progress'; pct: number; answered: number }
  | { kind: 'none' };
/** @deprecated use TopicStatus */
export type LessonStatus = TopicStatus;

export const lessonDone = (slug: string) =>
  drills.isTopicComplete(slug) ||
  mastery.isMastered(slug) ||
  progress.isPassed(slug);

export const dueLessons = () =>
  new Set(drills.getDueQuestions().map((d) => d.slug));

export const dueCounts = () => drills.getDueBySlug();

export function lessonStatus(
  slug: string,
  due?: Map<string, number> | Set<string>
): TopicStatus {
  const dueMap = due ?? drills.getDueBySlug();
  if (dueMap.has(slug)) {
    const count =
      dueMap instanceof Map
        ? (dueMap.get(slug) ?? 1)
        : drills.getTopicStats(slug).due || 1;
    return { kind: 'due', count };
  }
  const stats = drills.getTopicStats(slug);
  if (lessonDone(slug)) return { kind: 'done', mastered: stats.mastered };
  if (stats.answered > 0)
    return { kind: 'progress', pct: stats.pct, answered: stats.answered };
  return { kind: 'none' };
}
