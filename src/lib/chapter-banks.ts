// Loads dedicated chapter and bonus question banks from src/content/chapters/*.yaml.
import { parse } from 'yaml';
import { loadTopicQuestions } from './content.js';
import {
  chapterBankToQuestions,
  chapterBankToRecap,
  type ChapterBank,
} from './chapter-bank-schema.js';
import type { DrillQuestion, RecapItem } from './questions.js';

export type { ChapterBank, ChapterQuestionRaw } from './chapter-bank-schema.js';

const bankFiles = import.meta.glob<string>('/src/content/chapters/*.yaml', {
  query: '?raw',
  import: 'default',
});
const bankPath = (id: string) => `/src/content/chapters/${id}.yaml`;

export type LoadedBank = {
  questions: DrillQuestion[];
  recap: RecapItem[];
  bank: ChapterBank;
};

const cache = new Map<string, Promise<LoadedBank | undefined>>();

/** A chapter ('ch-04') or bonus ('bonus-payment-system') bank, by id. */
export const loadBank = (id: string): Promise<LoadedBank | undefined> => {
  const load = bankFiles[bankPath(id)];
  if (!load) return Promise.resolve(undefined);
  let p = cache.get(id);
  if (!p) {
    p = load().then((raw) => {
      const bank = parse(raw) as ChapterBank;
      return {
        bank,
        questions: chapterBankToQuestions(bank),
        recap: chapterBankToRecap(bank),
      };
    });
    cache.set(id, p);
  }
  return p;
};

export const hasBank = (id: string) => bankPath(id) in bankFiles;

export const loadChapterBank = (id: string) => loadBank(id);

export const loadBonusBank = (slug: string) => loadBank(`bonus-${slug}`);

/** Questions for review ids: chapter/bonus banks first, legacy topic slugs as fallback. */
export const loadQuestionsForBankIds = async (
  ids: string[]
): Promise<DrillQuestion[]> => {
  const all = await Promise.all(
    ids.map(async (id) =>
      hasBank(id)
        ? ((await loadBank(id))?.questions ?? [])
        : ((await loadTopicQuestions(id))?.questions ?? [])
    )
  );
  return all.flat();
};
