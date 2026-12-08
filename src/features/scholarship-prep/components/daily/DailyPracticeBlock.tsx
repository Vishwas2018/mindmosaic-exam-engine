"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Lightbulb, XCircle } from "lucide-react";

import { ExamQuestion } from "@/features/exam-engine/components/ExamQuestion";
import type { CandidateQuestion } from "@/features/exam-engine/types";
import type { PracticeBlockState, QuestionFeedback } from "../../lib/daily-progress";
import { nextLevel, pickNextGuided, type Difficulty } from "../../lib/daily-session";

export interface PracticeBlockSaveRequest {
  readonly questionIds: readonly string[];
  readonly responses: Readonly<Record<string, string>>;
  readonly startedAt: number;
}

const LEVEL_LABEL: Readonly<Record<Difficulty, string>> = {
  easy: "Foundation",
  medium: "Core",
  challenging: "Stretch",
};

function optionLabel(question: CandidateQuestion, optionId: string): string {
  const index = question.options.findIndex((o) => o.id === optionId);
  const option = question.options[index];
  if (!option) return optionId;
  const letter = String.fromCharCode(65 + index);
  const text = option.text || option.accessibleLabel || "";
  return text ? `${letter}. ${text}` : letter;
}

/**
 * Tutored practice: one question at a time. The student commits an answer, then gets immediate
 * feedback (right or not, the right answer, the explanation and a worked solution) before moving on.
 *
 * - "fixed" runs a set list (the revision warm-up).
 * - "adaptive" picks each next question from a pool at a level that rises after two correct answers
 *   and drops after a mistake.
 *
 * When the block ends it is saved as one attempt; the save is retried from the button if it fails,
 * and never blocks the student from continuing.
 */
export function DailyPracticeBlock({
  mode,
  questionsById,
  fixedIds = [],
  poolIds = [],
  targetCount,
  state,
  onStateChange,
  checkAnswer,
  save,
  hint,
  onContinue,
  continueLabel,
  testIdPrefix,
}: {
  mode: "fixed" | "adaptive";
  questionsById: ReadonlyMap<string, CandidateQuestion>;
  fixedIds?: readonly string[];
  poolIds?: readonly string[];
  targetCount: number;
  state: PracticeBlockState;
  onStateChange: (next: PracticeBlockState) => void;
  checkAnswer: (questionId: string, answer: string) => Promise<QuestionFeedback>;
  save: (request: PracticeBlockSaveRequest) => Promise<boolean>;
  hint?: { readonly title: string; readonly text: string };
  onContinue: () => void;
  continueLabel: string;
  testIdPrefix: string;
}) {
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [hintOpen, setHintOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [viewingFeedback, setViewingFeedback] = useState<string | null>(null);

  const pool = poolIds.map((id) => questionsById.get(id)).filter((q): q is CandidateQuestion => Boolean(q));
  const order = mode === "fixed" ? fixedIds.filter((id) => questionsById.has(id)) : state.order;
  const answeredCount = order.filter((id) => state.feedback[id]).length;
  const currentId = order.find((id) => !state.feedback[id]) ?? null;
  const remainingPool = pool.filter((q) => !order.includes(q.id)).length;
  const total = mode === "fixed" ? order.length : Math.min(targetCount, order.length + remainingPool);
  const finished = total > 0 && answeredCount >= total;

  // Adaptive mode chooses the next question once the previous one is answered. The choice is stored, so
  // a reload shows the same question.
  const needsNext = mode === "adaptive" && !state.done && !currentId && !finished;
  useEffect(() => {
    if (!needsNext) return;
    const next = pickNextGuided(pool, new Set(order), state.level ?? "medium");
    if (next) onStateChange({ ...state, order: [...order, next.id], startedAt: state.startedAt ?? Date.now() });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsNext]);

  async function handleCheck(questionId: string) {
    const answer = state.answers[questionId];
    if (!answer || checking) return;
    setChecking(true);
    setCheckError(null);
    try {
      const feedback = await checkAnswer(questionId, answer);
      const results = [...order.filter((id) => state.feedback[id]).map((id) => state.feedback[id]!.correct), feedback.correct];
      onStateChange({
        ...state,
        order,
        startedAt: state.startedAt ?? Date.now(),
        feedback: { ...state.feedback, [questionId]: feedback },
        ...(mode === "adaptive" ? { level: nextLevel(state.level ?? "medium", results) } : {}),
      });
      setViewingFeedback(questionId);
      setHintOpen(false);
    } catch {
      setCheckError("Could not check that answer. Check your connection and try again; your answer is kept.");
    } finally {
      setChecking(false);
    }
  }

  async function handleFinish() {
    setSaving(true);
    const answered = order.filter((id) => state.feedback[id]);
    const ok = await save({
      questionIds: answered,
      responses: Object.fromEntries(answered.map((id) => [id, state.answers[id]!])),
      startedAt: state.startedAt ?? Date.now(),
    });
    setSaving(false);
    onStateChange({ ...state, order, done: true, saveStatus: ok ? "saved" : "error" });
  }

  if (state.done) {
    const correct = order.filter((id) => state.feedback[id]?.correct).length;
    const answered = order.filter((id) => state.feedback[id]).length;
    return (
      <div data-testid={`${testIdPrefix}-complete`} className="space-y-4">
        <p className="text-lg font-bold text-ink">
          {correct} out of {answered} correct.
        </p>
        <p className="text-sm text-mm-muted">
          {correct === answered
            ? "Every one right. Great focus."
            : "The questions you missed are saved and will come back in a later revision warm-up."}
        </p>
        {state.saveStatus === "saved" ? (
          <p data-testid={`${testIdPrefix}-saved`} className="text-xs font-semibold text-emerald-700">
            Saved to your progress.
          </p>
        ) : (
          <div className="flex items-center gap-2">
            <p className="text-xs font-semibold text-amber-800">Not saved to your progress yet.</p>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleFinish()}
              className="rounded-btn border border-primary/30 bg-white px-2.5 py-1 text-xs font-semibold text-primary"
            >
              {saving ? "Saving..." : "Try saving again"}
            </button>
          </div>
        )}
        <button
          type="button"
          data-testid="daily-continue"
          onClick={onContinue}
          className="rounded-btn border border-primary bg-primary px-4 py-2 text-sm font-semibold text-white shadow-xs hover:opacity-95"
        >
          {continueLabel}
        </button>
      </div>
    );
  }

  const feedbackQuestion = viewingFeedback ? questionsById.get(viewingFeedback) : null;
  const feedback = viewingFeedback ? state.feedback[viewingFeedback] : null;
  const displayId = feedbackQuestion ? viewingFeedback : currentId;
  const displayQuestion = displayId ? questionsById.get(displayId) : null;
  const position = displayId ? order.indexOf(displayId) + 1 : answeredCount;
  const levelShown = displayQuestion?.metadata.difficulty;

  return (
    <div className="space-y-4" data-testid={`${testIdPrefix}-block`}>
      <div className="flex flex-wrap items-center gap-2 text-xs text-mm-muted">
        <span className="font-semibold text-ink">
          Question {Math.max(position, 1)} of {Math.max(total, 1)}
        </span>
        {mode === "adaptive" && levelShown && (
          <span data-testid="daily-level" className="rounded border border-mm-line bg-mm-tint/40 px-2 py-0.5 font-semibold">
            {LEVEL_LABEL[levelShown as Difficulty] ?? levelShown} level
          </span>
        )}
      </div>

      {displayQuestion && (
        <ExamQuestion
          question={displayQuestion}
          answer={state.answers[displayQuestion.id]}
          onAnswerChange={(answer) => {
            if (state.feedback[displayQuestion.id] || typeof answer !== "string") return;
            onStateChange({ ...state, order, answers: { ...state.answers, [displayQuestion.id]: answer } });
          }}
          disabled={Boolean(state.feedback[displayQuestion.id]) || checking}
        />
      )}

      {checkError && (
        <p role="alert" className="text-xs font-semibold text-mm-coral">
          {checkError}
        </p>
      )}

      {feedback && feedbackQuestion ? (
        <div
          data-testid="daily-feedback"
          role="status"
          className={`space-y-2 rounded-xl border p-4 ${feedback.correct ? "border-emerald-200 bg-emerald-50" : "border-amber-200 bg-amber-50"}`}
        >
          <p className="flex items-center gap-2 text-sm font-bold text-ink">
            {feedback.correct ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
            ) : (
              <XCircle className="h-4 w-4 text-amber-700" aria-hidden="true" />
            )}
            {feedback.correct
              ? "Correct!"
              : `Not quite. The answer is ${optionLabel(feedbackQuestion, feedback.correctOptionId)}.`}
          </p>
          {feedback.explanation &&
            feedback.explanation.replace(/\s+/g, " ").trim() !==
              feedback.workedSolution.join(" ").replace(/\s+/g, " ").trim() && (
              <p className="text-sm text-ink">{feedback.explanation}</p>
            )}
          {feedback.workedSolution.length > 0 && (
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-mm-muted">Worked solution</p>
              <ol className="mt-1 list-decimal space-y-1 pl-4 text-sm text-ink">
                {feedback.workedSolution.map((step, index) => (
                  <li key={index}>{step}</li>
                ))}
              </ol>
            </div>
          )}
          <div className="pt-1">
            {finished ? (
              <button
                type="button"
                data-testid="daily-finish-block"
                disabled={saving}
                onClick={() => void handleFinish()}
                className="rounded-btn border border-primary bg-primary px-4 py-2 text-sm font-semibold text-white shadow-xs hover:opacity-95 disabled:opacity-50"
              >
                {saving ? "Saving..." : "Finish this part"}
              </button>
            ) : (
              <button
                type="button"
                data-testid="daily-next-question"
                onClick={() => setViewingFeedback(null)}
                className="rounded-btn border border-primary bg-primary px-4 py-2 text-sm font-semibold text-white shadow-xs hover:opacity-95"
              >
                Next question
              </button>
            )}
          </div>
        </div>
      ) : displayQuestion ? (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="daily-check-answer"
            disabled={!state.answers[displayQuestion.id] || checking}
            onClick={() => void handleCheck(displayQuestion.id)}
            className="rounded-btn border border-primary bg-primary px-4 py-2 text-sm font-semibold text-white shadow-xs hover:opacity-95 disabled:opacity-50"
          >
            {checking ? "Checking..." : "Check my answer"}
          </button>
          {hint && (
            <button
              type="button"
              data-testid="daily-hint"
              onClick={() => setHintOpen((open) => !open)}
              className="inline-flex items-center gap-1 rounded-btn border border-primary/30 bg-white px-3 py-2 text-sm font-semibold text-primary"
            >
              <Lightbulb className="h-4 w-4" aria-hidden="true" />
              {hintOpen ? "Hide hint" : "Need a hint?"}
            </button>
          )}
        </div>
      ) : needsNext ? (
        <p className="text-sm text-mm-muted">Choosing your next question...</p>
      ) : null}

      {hintOpen && hint && !feedback && (
        <div data-testid="daily-hint-text" className="rounded-xl border border-mm-line bg-mm-page/60 p-3 text-sm text-ink">
          <p className="font-semibold">{hint.title}</p>
          <p className="mt-1">{hint.text}</p>
        </div>
      )}

      {!displayQuestion && finished && (
        <button
          type="button"
          data-testid="daily-finish-block"
          disabled={saving}
          onClick={() => void handleFinish()}
          className="rounded-btn border border-primary bg-primary px-4 py-2 text-sm font-semibold text-white"
        >
          Finish this part
        </button>
      )}
    </div>
  );
}
