// Data types for colocated `<slug>.tutor.yaml` Socratic tutoring banks.
// Shared by runtime components and build-time validation (`scripts/check-content.ts`).

export type Difficulty = 'easy' | 'standard' | 'hard';
export type ProbeAngle = 'predict' | 'explain' | 'flaw' | 'apply' | 'connect';

export type SubskillDef = {
  id: string;
  title: string;
  /** Heading id in the module's reference prose (for deep-linking micro-explanations). */
  sectionAnchor?: string;
  /** Short 2-3 sentence primer shown only when starting this subskill at Level 0-1 before questioning. */
  intro?: string;
};

export type NarrowingFollowUp = {
  prompt: string;
  options: string[];
  correct: number;
};

export type ChoiceOption = {
  text: string;
  /** Tag recorded when the learner picks this distractor (for spaced review & AI handoff). */
  misconceptionTag?: string;
  /** Required on every wrong option: a narrowing counter-question that exposes the flaw without revealing the answer. */
  followUp?: NarrowingFollowUp;
};

export type NumericMisconception = {
  min?: number;
  max?: number;
  tag: string;
  followUp: NarrowingFollowUp;
};

export type DevilsAdvocate = {
  prompt: string;
  options: string[];
  correct: number;
  explanation: string;
};

export type TeachItCheck = {
  prompt: string;
  /** Explicit criteria the learner must cover in their own 2-3 sentence explanation. */
  rubric: string[];
  /** Flaw-spotting check verifying they can distinguish an accurate explanation from plausible-but-flawed ones. */
  flawCheck: {
    prompt: string;
    options: string[];
    correct: number;
    explanation: string;
  };
};

export type DiagnosticQuestion = {
  id: string;
  difficulty: Difficulty;
  subskills: string[];
  prompt: string;
  options: string[];
  correct: number;
  /** Shown after answering in drill mode. */
  explanation?: string;
};

type BaseProbe = {
  id: string;
  subskill: string;
  angle: ProbeAngle;
  difficulty: Difficulty;
  prompt: string;
  /** Concise 2-4 sentence explanation shown only after 2 failed attempts or "Just tell me". */
  microExplanation: string;
  referenceAnchor?: string;
  devilsAdvocate?: DevilsAdvocate;
};

export type ChoiceProbe = BaseProbe & {
  type: 'choice';
  options: ChoiceOption[];
  correct: number;
};

export type NumericProbe = BaseProbe & {
  type: 'numeric';
  answer: number;
  unit?: string;
  /** Relative tolerance (e.g. 0.2 allows ±20%). Defaults to 0.15 if omitted. */
  tolerance?: number;
  misconceptions?: NumericMisconception[];
  /** Fallback narrowing follow-up when a wrong number doesn't match a specific band. */
  defaultFollowUp: NarrowingFollowUp;
};

export type TutorProbe = ChoiceProbe | NumericProbe;

export type CapstoneStage =
  | {
      type: 'choice';
      prompt: string;
      options: string[];
      correct: number;
      explanation: string;
    }
  | {
      type: 'numeric';
      prompt: string;
      answer: number;
      unit?: string;
      tolerance?: number;
      explanation: string;
    };

export type TutorBank = {
  module: string;
  subskills: SubskillDef[];
  diagnostic: DiagnosticQuestion[];
  probes: TutorProbe[];
  teachIt: Record<string, TeachItCheck>;
  capstone: {
    title: string;
    scenario: string;
    subskills: string[];
    stages: CapstoneStage[];
  };
};
