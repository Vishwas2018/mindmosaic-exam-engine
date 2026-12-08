import type { ExamResult } from "@/features/exam-engine/scoring";
import type { ReviewQuestion } from "@/features/exam-engine/types";
import type { VihaanSolutionDetail } from "@/features/scholarship-prep/lib/practice";

/**
 * What `POST /api/student/vihaan/attempt` returns once it has scored a submission.
 *
 * Scoring is server-side: the browser never holds an answer key, explanation or worked
 * solution before it submits. Review material for exactly the submitted questions comes
 * back here, after the attempt. It also comes back when saving the attempt failed
 * (`persisted: false`), so the student still sees their results and can retry the save.
 */
export interface VihaanAttemptReview {
  readonly questions: readonly ReviewQuestion[];
  readonly solutionsById: Readonly<Record<string, VihaanSolutionDetail>>;
}

export interface VihaanAttemptScoredResponse {
  readonly persisted: boolean;
  readonly sessionId?: string;
  readonly attemptId?: string;
  readonly writingAttemptIds?: readonly string[];
  readonly error?: string;
  readonly result: ExamResult;
  readonly review: VihaanAttemptReview;
}

export function isVihaanAttemptScoredResponse(value: unknown): value is VihaanAttemptScoredResponse {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<VihaanAttemptScoredResponse>;
  return (
    typeof candidate.persisted === "boolean" &&
    !!candidate.result &&
    typeof candidate.result === "object" &&
    !!candidate.review &&
    Array.isArray(candidate.review.questions) &&
    !!candidate.review.solutionsById &&
    typeof candidate.review.solutionsById === "object"
  );
}
