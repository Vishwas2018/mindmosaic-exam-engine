import type { VisualAsset } from "@/features/exam-engine/types";

export type LessonPhase = "guided" | "check";

export interface QuestionState {
  readonly answer: number | null;
  readonly correct: boolean;
  /** No more tries: the steps and the answer are shown. */
  readonly finished: boolean;
  readonly hint?: string;
  readonly steps?: readonly string[];
  readonly correctAnswer?: number;
}

export interface QuestionView {
  readonly id: string;
  readonly prompt: string;
  readonly unit: string;
  readonly visual: unknown;
  readonly state: QuestionState;
}

export const asVisual = (visual: unknown): VisualAsset => visual as VisualAsset;
