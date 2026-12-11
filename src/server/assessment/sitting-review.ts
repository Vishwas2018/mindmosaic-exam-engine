import "server-only";

import {
  formatCorrectAnswer,
  formatResponse,
} from "@/features/exam-engine/components/answer-format";
import type { ExamResult } from "@/features/exam-engine/scoring/exam-report";
import { examBankIdSchema } from "@/features/exam-engine/scoring/server-scoring-contract";
import type { AuthoringQuestion, ExamResponses } from "@/features/exam-engine/types";
import { getResolutionExamBank } from "@/server/exam-bank";
import { withScholarshipSample } from "@/server/scholarship-sample-preview";

import type { DispatchClient } from "./read-dispatch";

export interface SittingReviewItem {
  readonly number: number;
  readonly questionId: string;
  readonly topic: string | null;
  readonly prompt: string;
  readonly stimulus: AuthoringQuestion["stimulus"];
  readonly visuals: AuthoringQuestion["visuals"];
  readonly status: "correct" | "incorrect" | "unanswered" | "pending";
  readonly earned: number;
  readonly available: number;
  readonly answered: string | null;
  readonly correctAnswer: string | null;
  readonly explanation: string | null;
}

export interface SittingReview {
  readonly studentId: string;
  readonly submittedAt: string;
  readonly items: readonly SittingReviewItem[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A FINISHED sitting, question by question, with the student's answers and the right ones.
 *
 * Access is row-level security alone: the student, their linked parent and their teacher can read these rows, and
 * nobody else gets one. The answer key is disclosed only because an attempt row exists, and a sitting can have only
 * one, so nothing here can help with a paper still in progress. Null means "nothing to show" for every reason alike.
 */
export async function loadSittingReview(supabase: DispatchClient, sessionId: string): Promise<SittingReview | null> {
  if (!UUID.test(sessionId)) return null;

  const [{ data: session }, { data: attempt }] = await Promise.all([
    supabase.from("exam_sessions").select("student_id, config, selected_question_ids").eq("id", sessionId).maybeSingle(),
    supabase.from("exam_attempts").select("responses, result, submitted_at").eq("session_id", sessionId).maybeSingle(),
  ]);
  if (!session || !attempt) return null;

  const bankId = examBankIdSchema.safeParse((session.config as Record<string, unknown> | null)?.bankId);
  if (!bankId.success) return null;

  const bank = await withScholarshipSample(getResolutionExamBank(bankId.data), session.student_id as string);
  const byId = new Map(bank.map((question) => [question.id, question]));
  const responses = attempt.responses as ExamResponses;
  const details = new Map(
    ((attempt.result as Partial<ExamResult> | null)?.questionDetails ?? []).map((detail) => [detail.questionId, detail]),
  );

  return {
    studentId: session.student_id as string,
    submittedAt: attempt.submitted_at as string,
    items: (session.selected_question_ids as string[]).map((questionId, index): SittingReviewItem => {
      const question = byId.get(questionId);
      const detail = details.get(questionId);
      const person = Boolean(detail?.requiresManualMarking || detail?.pendingManualReview);
      return {
        number: index + 1,
        questionId,
        topic: question?.metadata.topic ?? null,
        prompt: question?.prompt ?? "This question has been taken out of the question bank, so it can't be shown again.",
        stimulus: question?.stimulus,
        visuals: question?.visuals ?? [],
        status: person ? "pending" : !detail?.attempted ? "unanswered" : detail.status === "correct" ? "correct" : "incorrect",
        earned: detail?.awardedMarks ?? 0,
        available: detail?.availableMarks ?? question?.metadata.marks ?? 0,
        answered: question && detail?.attempted ? formatResponse(question, responses[questionId]) : null,
        correctAnswer: question && !person ? formatCorrectAnswer(question) : null,
        explanation: question?.explanation ?? null,
      };
    }),
  };
}
