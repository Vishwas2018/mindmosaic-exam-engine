"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, Clock } from "lucide-react";

import { ExamQuestion } from "@/features/exam-engine/components/ExamQuestion";
import type { SubmissionReason } from "@/features/exam-engine/scoring";
import type { CandidateAnswer, CandidateQuestion } from "@/features/exam-engine/types";
import {
  isVihaanAttemptScoredResponse,
  type VihaanAttemptScoredResponse,
} from "@/features/scholarship-prep/lib/attempt-contract";
import {
  clearVihaanSnapshot,
  readVihaanSnapshot,
  snapshotMatchesQuestions,
  snapshotRemainingSeconds,
  writeVihaanSnapshot,
  VIHAAN_SNAPSHOT_VERSION,
  type VihaanAttemptMode,
} from "@/features/scholarship-prep/lib/session-snapshot";

export interface DiagnosticCompletionResult {
  score: number;
  total: number;
  accuracy: number;
  timeTakenSeconds: number;
  responses: Record<string, unknown>;
  /** The full scored response, including per-question details and post-submit review material. */
  scored: VihaanAttemptScoredResponse;
}

function formatSubjectLabel(subject: string): string {
  const cleaned = subject === "numeracy" ? "Mathematics" : subject.replace(/_/g, " ");
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function formatCountdown(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

type Phase = "starting" | "in_progress" | "submitting" | "submitted";
type SaveStatus = "idle" | "saving" | "saved" | "error";

/**
 * Runs one Vihaan practice, drill, writing or diagnostic session.
 *
 * - The browser only ever holds answer-free questions (`CandidateQuestion`). Scoring happens on the
 *   server when the student submits; answer keys, explanations and worked solutions arrive in that
 *   response, for exactly the submitted questions.
 * - With a `storageKey`, answers, position and start time are autosaved on every change and restored
 *   on the next visit, so a refresh or an accidental exit does not lose the session. Timed sessions
 *   keep counting from the original start.
 * - If the server scores the attempt but cannot save it, the results still show and the student can
 *   retry the save. If the submission itself fails, the session stays open with every answer intact.
 */
export function VihaanDiagnosticExamRunner({
  questions,
  subject,
  sessionTitle,
  sessionKey,
  attemptMode,
  durationMinutes,
  isSyntheticE2e = false,
  storageKey,
  onComplete,
  onExit,
  requestExtras,
  resultsTitle = "Diagnostic Results",
  resultsAction,
}: {
  questions: readonly CandidateQuestion[];
  subject: string;
  sessionTitle?: string;
  /** Stable identity for this session, kept in the autosave snapshot. */
  sessionKey?: string;
  attemptMode?: VihaanAttemptMode;
  durationMinutes?: number;
  isSyntheticE2e?: boolean;
  /** localStorage key for autosave/resume; omit to disable autosave. */
  storageKey?: string;
  onComplete?: (result: DiagnosticCompletionResult) => void;
  onExit?: () => void;
  /** Extra fields for the attempt request (e.g. the daily-session day and step). */
  requestExtras?: Readonly<Record<string, unknown>>;
  resultsTitle?: string;
  /** Replaces "Back to dashboard" on the results screen (e.g. "Continue to writing"). */
  resultsAction?: { readonly label: string; readonly onClick: () => void };
}) {
  const [phase, setPhase] = useState<Phase>("starting");
  const [currentIndex, setCurrentIndex] = useState(0);
  const [responses, setResponses] = useState<Record<string, CandidateAnswer>>({});
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [resumed, setResumed] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(
    durationMinutes ? durationMinutes * 60 : null,
  );
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<VihaanAttemptScoredResponse | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");

  const submittingRef = useRef(false);
  const lastRequestBodyRef = useRef<string | null>(null);
  const questionIds = questions.map((q) => q.id);
  const questionIdsKey = questionIds.join("|");
  const resolvedMode: VihaanAttemptMode =
    attemptMode ?? (questions.length >= 20 ? "diagnostic" : "practice");
  const title = sessionTitle ?? formatSubjectLabel(subject);

  // Start or resume once on the client. Restoring happens after mount (never during render) so the
  // server-rendered markup and the first client render agree.
  useEffect(() => {
    if (questions.length === 0) return;
    const ids = questionIdsKey.split("|");
    const snapshot = storageKey ? readVihaanSnapshot(storageKey) : null;
    /* eslint-disable react-hooks/set-state-in-effect -- one-time hydration from browser storage, which the server cannot read */
    if (snapshot && snapshotMatchesQuestions(snapshot, ids)) {
      setResponses(snapshot.responses as Record<string, CandidateAnswer>);
      setCurrentIndex(snapshot.currentIndex);
      setStartedAt(snapshot.startedAt);
      setRemainingSeconds(snapshotRemainingSeconds(snapshot));
      setResumed(true);
    } else {
      setStartedAt(Date.now());
    }
    setPhase("in_progress");
    /* eslint-enable react-hooks/set-state-in-effect */
    // Re-run only when the session's question set or storage slot changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [questionIdsKey, storageKey]);

  // Autosave every change while the session is open.
  useEffect(() => {
    if (!storageKey || phase !== "in_progress" || startedAt === null) return;
    writeVihaanSnapshot(storageKey, {
      version: VIHAAN_SNAPSHOT_VERSION,
      sessionKey: sessionKey ?? `session-${questionIdsKey}`.slice(0, 200),
      title,
      subject,
      attemptMode: resolvedMode,
      ...(durationMinutes ? { durationMinutes } : {}),
      questionIds: questionIdsKey.split("|"),
      responses,
      currentIndex,
      startedAt,
      savedAt: Date.now(),
    });
  }, [
    storageKey,
    phase,
    startedAt,
    responses,
    currentIndex,
    sessionKey,
    questionIdsKey,
    title,
    subject,
    resolvedMode,
    durationMinutes,
  ]);

  const postAttempt = useCallback(async (body: string) => {
    const response = await fetch("/api/student/vihaan/attempt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    });
    const data: unknown = await response.json().catch(() => null);
    return { ok: response.ok, data };
  }, []);

  const submit = useCallback(
    async (reason: SubmissionReason) => {
      if (submittingRef.current || startedAt === null) return;
      submittingRef.current = true;
      setPhase("submitting");
      setSubmitError(null);
      setSaveStatus("saving");

      const submittedAt =
        reason === "timer_expired" && durationMinutes
          ? Math.min(Date.now(), startedAt + durationMinutes * 60_000)
          : Date.now();
      const body = JSON.stringify({
        questionIds: questionIdsKey.split("|"),
        subject,
        mode: resolvedMode,
        title: sessionTitle,
        isSyntheticE2e: isSyntheticE2e || undefined,
        startedAt,
        submittedAt,
        submissionReason: reason,
        responses,
        ...requestExtras,
      });
      lastRequestBodyRef.current = body;

      try {
        const { ok, data } = await postAttempt(body);
        if (!isVihaanAttemptScoredResponse(data)) {
          // Not scored: keep the session open with every answer, so the student can try again.
          const message =
            data && typeof data === "object" && "error" in data && typeof data.error === "string"
              ? data.error
              : "The server did not accept the submission.";
          throw new Error(message);
        }
        setOutcome(data);
        setSaveStatus(ok && data.persisted ? "saved" : "error");
        setPhase("submitted");
        if (storageKey) clearVihaanSnapshot(storageKey);
        onComplete?.({
          score: data.result.correctCount,
          total: data.result.totalQuestions,
          accuracy: data.result.objectivePercentage,
          timeTakenSeconds: data.result.timeTakenSeconds,
          responses,
          scored: data,
        });
      } catch (error) {
        setSubmitError(
          `${error instanceof Error ? error.message : "Network error"}. Your answers are still here, so you can submit again.`,
        );
        setSaveStatus("idle");
        setPhase("in_progress");
      } finally {
        submittingRef.current = false;
      }
    },
    [
      startedAt,
      durationMinutes,
      questionIdsKey,
      subject,
      resolvedMode,
      sessionTitle,
      isSyntheticE2e,
      responses,
      postAttempt,
      storageKey,
      onComplete,
      requestExtras,
    ],
  );

  // Countdown, measured from the (possibly restored) start time. Expiry submits automatically.
  useEffect(() => {
    if (phase !== "in_progress" || !durationMinutes || startedAt === null) return;
    const update = () => {
      const left = snapshotRemainingSeconds({ durationMinutes, startedAt });
      setRemainingSeconds(left);
      if (left === 0) void submit("timer_expired");
    };
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [phase, durationMinutes, startedAt, submit]);

  const retrySave = async () => {
    const body = lastRequestBodyRef.current;
    if (!body) return;
    setSaveStatus("saving");
    try {
      const { ok, data } = await postAttempt(body);
      setSaveStatus(ok && isVihaanAttemptScoredResponse(data) && data.persisted ? "saved" : "error");
    } catch {
      setSaveStatus("error");
    }
  };

  if (questions.length === 0) {
    return (
      <section
        data-testid="diagnostic-empty-state"
        className="rounded-2xl border border-mm-line bg-white p-6 shadow-sm space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-2xl font-black tracking-tight text-ink">Diagnostic Assessment</h1>
            <p className="mt-1 text-sm font-semibold text-mm-muted">
              No approved diagnostic questions available yet
            </p>
          </div>
          <span className="rounded border border-mm-line bg-mm-tint/40 px-2.5 py-1 text-[11px] font-semibold text-mm-muted">
            Draft — awaiting human approval
          </span>
        </div>
        <p className="text-sm text-mm-muted">
          The diagnostic bank is currently in draft review pending human sign-off (
          <code>approvedBy</code>). Unapproved draft questions are never served to students.
        </p>
        <div>
          <Link
            href="/student/vihaan"
            className="inline-flex items-center gap-2 rounded-btn border border-primary/30 bg-white px-3.5 py-2 text-xs font-semibold text-primary shadow-xs hover:border-primary hover:bg-mm-tint"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to Vihaan Scholarship Prep
          </Link>
        </div>
      </section>
    );
  }

  if (phase === "submitted" && outcome) {
    const examResult = outcome.result;
    const reviewList = outcome.review.questions;
    const solutionsById = outcome.review.solutionsById;
    const detailById = new Map(examResult.questionDetails.map((d) => [d.questionId, d]));

    return (
      <div
        data-testid="diagnostic-results"
        className="rounded-2xl border border-mm-line bg-white p-6 shadow-sm space-y-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-5 w-5 text-emerald-600" aria-hidden="true" />
            <h2 className="text-xl font-bold text-ink">{resultsTitle}</h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {saveStatus === "saved" && (
              <span
                data-testid="vihaan-attempt-persisted"
                className="rounded border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700"
              >
                Saved to progress
              </span>
            )}
            {saveStatus === "saving" && (
              <span
                data-testid="vihaan-attempt-saving"
                className="rounded border border-mm-line bg-mm-page/60 px-2.5 py-0.5 text-xs font-semibold text-mm-muted"
              >
                Saving progress...
              </span>
            )}
            {saveStatus === "error" && (
              <>
                <span
                  data-testid="vihaan-attempt-save-error"
                  role="status"
                  className="rounded border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800"
                >
                  Could not sync to server
                </span>
                <button
                  type="button"
                  data-testid="vihaan-attempt-retry-save"
                  onClick={() => void retrySave()}
                  className="rounded-btn border border-primary/30 bg-white px-2.5 py-0.5 text-xs font-semibold text-primary shadow-xs hover:border-primary hover:bg-mm-tint"
                >
                  Retry saving
                </button>
              </>
            )}
            <span className="rounded border border-mm-line bg-mm-tint/40 px-2.5 py-0.5 text-xs font-semibold text-mm-muted">
              {examResult.objectivePercentage}% accuracy
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div className="rounded-xl border border-mm-line bg-mm-page/50 p-4 text-center">
            <p className="text-xs font-semibold text-mm-muted uppercase tracking-wider">Score</p>
            <p className="text-2xl font-bold text-ink">{examResult.objectivePercentage}%</p>
          </div>
          <div className="rounded-xl border border-mm-line bg-mm-page/50 p-4 text-center">
            <p className="text-xs font-semibold text-mm-muted uppercase tracking-wider">Correct</p>
            <p className="text-2xl font-bold text-ink">{examResult.correctCount}</p>
          </div>
          <div className="rounded-xl border border-mm-line bg-mm-page/50 p-4 text-center">
            <p className="text-xs font-semibold text-mm-muted uppercase tracking-wider">Total</p>
            <p className="text-2xl font-bold text-ink">{examResult.totalQuestions}</p>
          </div>
          <div className="rounded-xl border border-mm-line bg-mm-page/50 p-4 text-center">
            <p className="text-xs font-semibold text-mm-muted uppercase tracking-wider">Time</p>
            <p className="text-2xl font-bold text-ink">{examResult.timeTakenSeconds}s</p>
          </div>
        </div>

        {examResult.manualReviewQuestions > 0 && (
          <p className="text-xs text-mm-muted">
            {examResult.manualReviewQuestions} response
            {examResult.manualReviewQuestions === 1 ? " is" : "s are"} pending manual review and
            excluded from objective accuracy.
          </p>
        )}

        <div className="space-y-3">
          {reviewList.map((q) => {
            const detail = detailById.get(q.id);
            const solution = solutionsById[q.id];
            const badgeLabel = detail?.pendingManualReview
              ? "Pending review"
              : detail?.status === "correct"
                ? "Correct"
                : detail?.status === "incorrect"
                  ? "Incorrect"
                  : "Unanswered";
            return (
              <div key={q.id} className="rounded-xl border border-mm-line bg-mm-page/50 p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-ink">{q.prompt || q.id}</h3>
                  <span className="rounded border border-mm-line bg-white px-2 py-0.5 text-[10px] font-semibold text-mm-muted">
                    {badgeLabel}
                  </span>
                </div>
                <p className="mt-1.5 text-xs text-mm-muted">
                  {q.explanation || "No explanation available."}
                </p>
                {solution && solution.workedSolution.length > 0 && (
                  <div
                    data-testid={`vihaan-worked-solution-${q.id}`}
                    className="rounded-lg border border-mm-line/80 bg-white p-3"
                  >
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-mm-muted">
                      Worked solution
                    </p>
                    <ol className="mt-1 list-decimal space-y-1 pl-4 text-xs text-ink">
                      {solution.workedSolution.map((step, index) => (
                        <li key={index}>{step}</li>
                      ))}
                    </ol>
                  </div>
                )}
                {solution?.rubric && (
                  <div
                    data-testid={`vihaan-writing-rubric-${q.id}`}
                    className="rounded-lg border border-mm-line/80 bg-white p-3"
                  >
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-mm-muted">
                      Writing rubric (1–5 scale)
                    </p>
                    <p className="mt-1 text-xs text-ink">{solution.rubric}</p>
                  </div>
                )}
                {solution?.sampleResponse && (
                  <div
                    data-testid={`vihaan-sample-response-${q.id}`}
                    className="rounded-lg border border-mm-line/80 bg-white p-3"
                  >
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-mm-muted">
                      Sample planning response
                    </p>
                    <p className="mt-1 text-xs text-ink">{solution.sampleResponse}</p>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex justify-end">
          {resultsAction ? (
            <button
              type="button"
              data-testid="vihaan-results-continue"
              onClick={resultsAction.onClick}
              className="inline-flex items-center gap-2 rounded-btn border border-primary bg-primary px-4 py-2 text-xs font-semibold text-white shadow-xs hover:opacity-95"
            >
              {resultsAction.label}
            </button>
          ) : onExit ? (
            <button
              type="button"
              onClick={onExit}
              className="inline-flex items-center gap-2 rounded-btn border border-primary/30 bg-white px-3.5 py-2 text-xs font-semibold text-primary shadow-xs hover:border-primary hover:bg-mm-tint"
            >
              Back to dashboard
            </button>
          ) : (
            <Link
              href="/student/vihaan"
              className="inline-flex items-center gap-2 rounded-btn border border-primary/30 bg-white px-3.5 py-2 text-xs font-semibold text-primary shadow-xs hover:border-primary hover:bg-mm-tint"
            >
              Back to dashboard
            </Link>
          )}
        </div>
      </div>
    );
  }

  if (phase === "starting") {
    return (
      <div className="flex flex-col items-center justify-center h-64 rounded-2xl border border-mm-line bg-white p-6 text-mm-muted">
        <Clock className="h-8 w-8" aria-hidden="true" />
        <p className="mt-2 text-sm">Starting diagnostic session...</p>
      </div>
    );
  }

  const currentQuestion = questions[currentIndex];
  if (!currentQuestion) {
    return null;
  }

  const isSubmitting = phase === "submitting";
  const isLastQuestion = currentIndex === questions.length - 1;
  const exitLabel = storageKey ? "Save & exit" : "Exit";

  return (
    <div className="rounded-2xl border border-mm-line bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex items-center gap-3">
          <h2 className="text-xl font-bold text-ink">{title}</h2>
          <p className="text-xs text-mm-muted">
            Question {currentIndex + 1} of {questions.length}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {remainingSeconds !== null && (
            <span
              data-testid="vihaan-exam-timer"
              className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-mono font-semibold text-amber-900"
            >
              <Clock className="h-3 w-3" aria-hidden="true" />
              {formatCountdown(remainingSeconds)}
            </span>
          )}
          <span className="px-2 py-0.5 rounded border border-mm-line bg-mm-tint/40 text-[10px] font-semibold text-mm-muted">
            Question {currentIndex + 1} of {questions.length}
          </span>
          {onExit ? (
            <button
              type="button"
              onClick={onExit}
              className="inline-flex items-center gap-1 rounded-btn border border-mm-line bg-white px-2.5 py-1 text-[11px] font-semibold text-mm-muted hover:text-ink"
            >
              {exitLabel}
            </button>
          ) : (
            <Link
              href="/student/vihaan"
              className="inline-flex items-center gap-1 rounded-btn border border-mm-line bg-white px-2.5 py-1 text-[11px] font-semibold text-mm-muted hover:text-ink"
            >
              {exitLabel}
            </Link>
          )}
        </div>
      </div>

      {resumed && (
        <p
          data-testid="vihaan-session-resumed"
          role="status"
          className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800"
        >
          Welcome back. Your earlier answers have been restored.
        </p>
      )}

      {submitError && (
        <p
          data-testid="vihaan-submit-error"
          role="alert"
          className="mb-4 rounded-lg border border-mm-coral/40 bg-mm-tint/40 px-3 py-2 text-xs font-semibold text-mm-coral"
        >
          {submitError}
        </p>
      )}

      <div className="mb-4">
        <ExamQuestion
          question={currentQuestion}
          answer={responses[currentQuestion.id]}
          onAnswerChange={(answer) =>
            setResponses((previous) => ({ ...previous, [currentQuestion.id]: answer }))
          }
          disabled={isSubmitting}
        />
      </div>

      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => setCurrentIndex((index) => Math.max(0, index - 1))}
          disabled={currentIndex === 0 || isSubmitting}
          className="rounded-btn border border-primary/30 bg-white px-3 py-1.5 text-xs font-semibold text-primary shadow-xs hover:border-primary hover:bg-mm-tint disabled:bg-mm-page/50 disabled:text-mm-muted disabled:border-mm-line"
        >
          Previous
        </button>
        <div className="flex items-center gap-2">
          {!isLastQuestion && (
            <button
              type="button"
              onClick={() => setCurrentIndex((index) => Math.min(questions.length - 1, index + 1))}
              disabled={isSubmitting}
              className="rounded-btn border border-primary/30 bg-white px-3 py-1.5 text-xs font-semibold text-primary shadow-xs hover:border-primary hover:bg-mm-tint disabled:bg-mm-page/50 disabled:text-mm-muted disabled:border-mm-line"
            >
              Next
            </button>
          )}
          {isLastQuestion && (
            <button
              type="button"
              onClick={() => void submit("user_submitted")}
              disabled={isSubmitting}
              className="rounded-btn border border-primary bg-primary px-4 py-1.5 text-xs font-semibold text-white shadow-xs hover:opacity-95 disabled:opacity-50"
            >
              {isSubmitting ? "Submitting..." : "Submit Exam"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
