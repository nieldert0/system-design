// Schema and conversion for dedicated chapter question banks (src/content/chapters/*.yaml).
// Pure, so Node scripts and tests can import it.
import type { DrillQuestion, RecapItem } from './questions.ts';

type QuestionBase = {
  id: string;
  difficulty: 'standard' | 'hard';
  scenarioTitle?: string;
  scenarioContext?: string;
  prompt: string;
  explanation: string;
};

export type ChapterQuestionRaw =
  | (QuestionBase & {
      kind: 'mcq' | 'scenario' | 'edge-case';
      options: string[];
      correct: number;
    })
  | (QuestionBase & {
      kind: 'numeric';
      answer: number;
      unit?: string;
      tolerance?: number;
    });

export type ChapterBank = {
  /** 'ch-01'..'ch-18' or 'bonus-<slug>' */
  id: string;
  title: string;
  recap: { title: string; summary: string }[];
  questions: ChapterQuestionRaw[];
};

const DEFAULT_TOLERANCE = 0.15;

export function chapterBankToQuestions(bank: ChapterBank): DrillQuestion[] {
  return (bank.questions ?? []).map((q) => {
    const common = {
      id: `${bank.id}:${q.id}`,
      slug: bank.id,
      topicTitle: bank.title,
      difficulty: q.difficulty,
      scenarioTitle: q.scenarioTitle,
      scenarioContext: q.scenarioContext,
      prompt: q.prompt,
      explanation: q.explanation,
    };
    return q.kind === 'numeric'
      ? {
          ...common,
          kind: 'numeric' as const,
          answer: q.answer,
          unit: q.unit,
          tolerance: q.tolerance ?? DEFAULT_TOLERANCE,
        }
      : {
          ...common,
          kind: q.kind,
          options: q.options,
          correct: q.correct,
        };
  });
}

export function chapterBankToRecap(bank: ChapterBank): RecapItem[] {
  return (bank.recap ?? []).map((r, i) => ({
    id: `${bank.id}:r:${i}`,
    title: r.title,
    summary: r.summary,
  }));
}
