"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { CalendarDays, CheckCircle2, Circle, Clock, Target } from "lucide-react";

import type { CandidateQuestion } from "@/features/exam-engine/types";
import { VIHAAN_CONCEPT_LESSONS } from "../../content/concept-lessons";
import { isVihaanAttemptScoredResponse } from "../../lib/attempt-contract";
import {
  dailyProgressStorageKey,
  newDailyProgress,
  readDailyProgress,
  writeDailyProgress,
  type DailyProgress,
  type QuestionFeedback,
} from "../../lib/daily-progress";
import {
  analyseWriting,
  buildRecommendations,
  pickTimedQuestions,
  SCHOLARSHIP_TARGET,
  type DailyPlan,
  type DailyRecordedStep,
  type DailyStepKind,
} from "../../lib/daily-session";
import { vihaanSnapshotStorageKey } from "../../lib/session-snapshot";
import { VihaanDiagnosticExamRunner } from "../DiagnosticExamRunner";
import { DailyLesson } from "./DailyLesson";
import { DailyPracticeBlock, type PracticeBlockSaveRequest } from "./DailyPracticeBlock";
import { DailyWriting } from "./DailyWriting";

function firstName(displayName: string | null): string {
  return displayName?.trim().split(/\s+/)[0] || "there";
}

/**
 * Vihaan's guided 60-minute daily learning session. One screen per step, in order, with a single
 * "continue" action, so he can work through the whole hour on his own:
 * plan → revision of earlier mistakes → concept lesson → guided practice with instant feedback →
 * independent timed check → writing lesson → plan and timed writing with feedback → summary and
 * tomorrow's plan. Progress autosaves in this browser after every action; each practice, timed and
 * writing step is also saved to his progress on the server with the day and step it belongs to.
 */
export function VihaanDailySession({
  userId,
  displayName,
  serverPlan,
  bank,
  stepsDoneToday,
  complete = false,
  resumedFromEarlier = false,
  todayDate,
  historyNotice,
  isSyntheticE2e = false,
}: {
  userId: string;
  displayName: string | null;
  serverPlan: DailyPlan;
  /** Answer-free questions; feedback and scoring come from the server. */
  bank: readonly CandidateQuestion[];
  stepsDoneToday: readonly DailyRecordedStep[];
  /** Every step of this day is already saved: show the finished state, do not restart it. */
  complete?: boolean;
  /** This day was started on an earlier date and is being finished now. */
  resumedFromEarlier?: boolean;
  /** Today's date in Melbourne: saved steps are stamped with it. */
  todayDate?: string;
  historyNotice: string | null;
  isSyntheticE2e?: boolean;
}) {
  const storageKey = dailyProgressStorageKey(userId);
  const [progress, setProgress] = useState<DailyProgress | null>(null);
  const questionsById = useMemo(() => new Map(bank.map((q) => [q.id, q])), [bank]);

  // Restore today's progress from this browser, or start the plan the server built.
  useEffect(() => {
    const saved = readDailyProgress(storageKey, { date: serverPlan.date, day: serverPlan.day });
    let initial = saved ?? newDailyProgress(serverPlan);
    if (!saved && stepsDoneToday.length > 0) {
      // Started on another device or an earlier day: land on the step after the last one saved.
      const lastDone = Math.max(
        ...initial.plan.steps.map((st, i) => (stepsDoneToday.includes(st.kind as DailyRecordedStep) ? i : -1)),
      );
      initial = { ...initial, stepIndex: Math.min(initial.plan.steps.length - 1, Math.max(0, lastDone + 1)) };
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time hydration from browser storage
    setProgress(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey, serverPlan.date, serverPlan.day]);

  const update = useCallback(
    (next: DailyProgress) => {
      setProgress(next);
      writeDailyProgress(storageKey, next);
    },
    [storageKey],
  );

  const plan = progress?.plan ?? serverPlan;
  const dailyMeta = useCallback(
    (step: DailyRecordedStep) => ({
      daily: {
        day: plan.day,
        date: todayDate ?? plan.date,
        step,
        planned: plan.planned,
        lessonId: plan.lessonId,
        plan,
      },
    }),
    [plan, todayDate],
  );
  const timedExtras = useMemo(() => dailyMeta("timed"), [dailyMeta]);
  const writingExtras = useMemo(() => dailyMeta("writing"), [dailyMeta]);

  const checkAnswer = useCallback(async (questionId: string, answer: string): Promise<QuestionFeedback> => {
    const response = await fetch("/api/student/vihaan/check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ questionId, answer }),
    });
    if (!response.ok) throw new Error(`check failed: ${response.status}`);
    const data = (await response.json()) as QuestionFeedback;
    return {
      correct: Boolean(data.correct),
      correctOptionId: String(data.correctOptionId),
      explanation: String(data.explanation ?? ""),
      workedSolution: Array.isArray(data.workedSolution) ? data.workedSolution.map(String) : [],
    };
  }, []);

  const saveBlock = useCallback(
    async (step: "revision" | "guided", subject: string, title: string, request: PracticeBlockSaveRequest) => {
      if (request.questionIds.length === 0) return true;
      try {
        const response = await fetch("/api/student/vihaan/attempt", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            questionIds: request.questionIds,
            subject,
            mode: "practice",
            title,
            isSyntheticE2e: isSyntheticE2e || undefined,
            startedAt: request.startedAt,
            submittedAt: Date.now(),
            responses: request.responses,
            ...dailyMeta(step),
          }),
        });
        const data: unknown = await response.json().catch(() => null);
        return response.ok && isVihaanAttemptScoredResponse(data) && data.persisted;
      } catch {
        return false;
      }
    },
    [dailyMeta, isSyntheticE2e],
  );

  if (!progress) {
    return (
      <div className="flex h-64 items-center justify-center rounded-2xl border border-mm-line bg-white text-mm-muted">
        Getting today&apos;s session ready...
      </div>
    );
  }

  if (complete) {
    return (
      <div className="space-y-4 rounded-2xl border border-mm-line bg-white p-6 shadow-sm" data-testid="daily-complete">
        <h1 className="text-2xl font-black text-ink">Day {plan.day} is done. Well done!</h1>
        <p className="text-sm text-ink">
          Every part of today&apos;s session is saved. Your next session is Day {plan.tomorrow.day}:{" "}
          <span className="font-semibold">{plan.tomorrow.focusLabel}</span>. {plan.tomorrow.reason}
        </p>
        <Link
          href="/student/vihaan"
          className="inline-flex rounded-btn border border-primary bg-primary px-4 py-2 text-sm font-semibold text-white shadow-xs hover:opacity-95"
        >
          Back to my dashboard
        </Link>
      </div>
    );
  }

  const step = plan.steps[progress.stepIndex] ?? plan.steps[plan.steps.length - 1]!;
  const advance = (patch: Partial<DailyProgress> = {}) => {
    const stepIndex = Math.min(progress.stepIndex + 1, plan.steps.length - 1);
    // Reaching the summary marks the day complete in this browser.
    const completedAt = plan.steps[stepIndex]?.kind === "summary" ? (progress.completedAt ?? Date.now()) : progress.completedAt;
    update({ ...progress, ...patch, stepIndex, completedAt });
  };
  const nextTitle = plan.steps[progress.stepIndex + 1]?.title;
  const continueLabel = nextTitle ? `Continue: ${nextTitle}` : "Finish";
  const lesson = VIHAAN_CONCEPT_LESSONS.find((l) => l.id === plan.lessonId)!;
  const writingLesson = VIHAAN_CONCEPT_LESSONS.find((l) => l.id === plan.writing.lessonId)!;
  const prompt = plan.writing.promptId ? questionsById.get(plan.writing.promptId) : undefined;
  const minutesDone = plan.steps.slice(0, progress.stepIndex).reduce((sum, s) => sum + s.minutes, 0);

  return (
    <div className="space-y-6" data-testid="vihaan-daily-session">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-mm-muted">
            Day {plan.day} · Week {plan.week}, session {plan.cycleDay} of 6
          </p>
          <h1 className="text-2xl font-black text-ink">Today&apos;s Learning Session: {plan.focusLabel}</h1>
        </div>
        <Link
          href="/student/vihaan"
          data-testid="daily-save-exit"
          className="rounded-btn border border-mm-line bg-white px-3 py-1.5 text-xs font-semibold text-mm-muted hover:text-ink"
        >
          Save &amp; exit
        </Link>
      </header>

      <nav aria-label="Session steps" className="rounded-2xl border border-mm-line bg-white p-4">
        <div className="mb-2 flex items-center justify-between text-xs text-mm-muted">
          <span>
            Step {progress.stepIndex + 1} of {plan.steps.length}
          </span>
          <span>
            About {Math.max(0, 60 - minutesDone)} minutes left
          </span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-mm-page">
          <div
            className="h-full rounded-full bg-primary transition-all"
            style={{ width: `${Math.round((100 * minutesDone) / 60)}%` }}
          />
        </div>
        <ol className="mt-3 grid grid-cols-1 gap-1 text-xs sm:grid-cols-2 lg:grid-cols-4">
          {plan.steps.map((s, index) => (
            <li
              key={s.kind}
              aria-current={index === progress.stepIndex ? "step" : undefined}
              className={`flex items-center gap-1.5 ${index === progress.stepIndex ? "font-bold text-ink" : index < progress.stepIndex ? "text-emerald-700" : "text-mm-muted"}`}
            >
              {index < progress.stepIndex ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <Circle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              {s.title} ({s.minutes}m)
            </li>
          ))}
        </ol>
      </nav>

      <section
        className="rounded-2xl border border-mm-line bg-white p-6 shadow-sm"
        data-testid={`daily-step-${step.kind}`}
        aria-labelledby="daily-step-heading"
      >
        <h2 id="daily-step-heading" className="mb-4 flex items-center gap-2 text-xl font-bold text-ink">
          {step.title}
          <span className="inline-flex items-center gap-1 rounded border border-mm-line px-2 py-0.5 text-[11px] font-semibold text-mm-muted">
            <Clock className="h-3 w-3" aria-hidden="true" /> {step.minutes} min
          </span>
        </h2>
        {renderStep(step.kind)}
      </section>
    </div>
  );

  function renderStep(kind: DailyStepKind) {
    if (!progress) return null;
    switch (kind) {
      case "welcome":
        return (
          <div className="space-y-4" data-testid="daily-welcome">
            <p className="text-base text-ink">
              Hi {firstName(displayName)}! This is Day {plan.day} of your scholarship preparation.
              {plan.daysToExam > 0 ? ` ${plan.daysToExam} days to go until the ${SCHOLARSHIP_TARGET.exam}.` : ""}
            </p>
            <div className="flex flex-wrap gap-2 text-xs text-mm-muted">
              <span className="inline-flex items-center gap-1 rounded border border-mm-line px-2 py-1">
                <Target className="h-3.5 w-3.5" aria-hidden="true" /> {SCHOLARSHIP_TARGET.school}: {SCHOLARSHIP_TARGET.award}
              </span>
              <span className="inline-flex items-center gap-1 rounded border border-mm-line px-2 py-1">
                <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" /> Exam: 13 February 2027
              </span>
            </div>
            <div>
              <p className="text-sm font-bold text-ink">Today you will:</p>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink" data-testid="daily-objectives">
                {plan.objectives.map((o) => (
                  <li key={o}>{o}</li>
                ))}
              </ul>
            </div>
            <p className="rounded-xl border border-mm-line bg-white p-3 text-sm text-ink" data-testid="daily-focus-reason">
              <span className="font-bold">Why {plan.focusLabel} today:</span> {plan.focusReason}
            </p>
            {plan.writing.lastMarks && (
              <p className="text-sm text-ink" data-testid="daily-last-marks">
                <span className="font-bold">Your last writing marks:</span> {plan.writing.lastMarks}
              </p>
            )}
            {resumedFromEarlier && (
              <p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-ink" data-testid="daily-resumed">
                You started Day {plan.day} earlier and did not finish it, so today you finish Day {plan.day} before moving on.
              </p>
            )}
            {(plan.personalisationNotes.length > 0 || historyNotice) && (
              <div className="rounded-xl border border-mm-line bg-mm-page/50 p-3 text-xs text-mm-muted">
                {historyNotice && <p>{historyNotice}</p>}
                {plan.personalisationNotes.map((n) => (
                  <p key={n}>{n}</p>
                ))}
              </div>
            )}
            <p className="text-sm text-mm-muted">
              Work through each part in order. Your work saves as you go, so you can take a break with
              &quot;Save &amp; exit&quot; and come back.
            </p>
            <button
              type="button"
              data-testid="daily-continue"
              onClick={() => advance()}
              className="rounded-btn border border-primary bg-primary px-5 py-2.5 text-sm font-semibold text-white shadow-xs hover:opacity-95"
            >
              Let&apos;s start
            </button>
          </div>
        );
      case "revision":
        return (
          <div className="space-y-3">
            <p className="text-sm text-mm-muted">
              {plan.revision.source === "mistakes"
                ? "These are questions you got wrong before. Try them again, then check each answer."
                : "A short warm-up across subjects. Answer each one, then check it."}
            </p>
            <DailyPracticeBlock
              mode="fixed"
              questionsById={questionsById}
              fixedIds={plan.revision.questionIds}
              targetCount={plan.revision.questionIds.length}
              state={progress.revision}
              onStateChange={(revision) => update({ ...progress, revision })}
              checkAnswer={checkAnswer}
              save={(request) =>
                saveBlock("revision", "mixed", `Day ${plan.day} · Revision warm-up`, request)
              }
              onContinue={() => advance()}
              continueLabel={continueLabel}
              testIdPrefix="daily-revision"
            />
          </div>
        );
      case "lesson":
        return (
          <DailyLesson
            lesson={lesson}
            stepsShown={progress.lessonStepsShown[lesson.id] ?? 0}
            onShowStep={(count) =>
              update({ ...progress, lessonStepsShown: { ...progress.lessonStepsShown, [lesson.id]: count } })
            }
            onContinue={() => advance()}
            continueLabel={continueLabel}
          />
        );
      case "guided":
        return (
          <div className="space-y-3">
            <p className="text-sm text-mm-muted">
              Practise what you just learned. Answer, then check: you will see straight away whether you
              are right and why. Questions get harder as you get them right.
            </p>
            <DailyPracticeBlock
              mode="adaptive"
              questionsById={questionsById}
              poolIds={plan.guided.poolIds}
              targetCount={plan.guided.count}
              state={progress.guided}
              onStateChange={(guided) => update({ ...progress, guided })}
              checkAnswer={checkAnswer}
              save={(request) =>
                saveBlock("guided", plan.focusSubject, `Day ${plan.day} · Guided practice: ${plan.focusLabel}`, request)
              }
              hint={{ title: lesson.title, text: `${lesson.summary} Watch out: ${lesson.commonTrap}` }}
              onContinue={() => advance()}
              continueLabel={continueLabel}
              testIdPrefix="daily-guided"
            />
          </div>
        );
      case "timed":
        return renderTimed();
      case "writing_lesson":
        return (
          <DailyLesson
            lesson={writingLesson}
            intro={`Today's writing is ${plan.writing.genre}. First, one skill to use in it.`}
            stepsShown={progress.lessonStepsShown[writingLesson.id] ?? 0}
            onShowStep={(count) =>
              update({ ...progress, lessonStepsShown: { ...progress.lessonStepsShown, [writingLesson.id]: count } })
            }
            onContinue={() =>
              advance({ writing: { ...progress.writing, planStartedAt: progress.writing.planStartedAt ?? Date.now() } })
            }
            continueLabel={continueLabel}
          />
        );
      case "writing":
        return prompt ? (
          <DailyWriting
            prompt={prompt}
            genre={plan.writing.genre}
            planMinutes={plan.writing.planMinutes}
            writeMinutes={plan.writing.writeMinutes}
            state={progress.writing}
            onStateChange={(writing) => update({ ...progress, writing })}
            storageKey={vihaanSnapshotStorageKey(userId, "daily-writing")}
            requestExtras={writingExtras}
            isSyntheticE2e={isSyntheticE2e}
            onContinue={() => advance()}
          />
        ) : null;
      case "summary":
        return renderSummary();
    }
  }

  function renderTimed() {
    if (!progress) return null;
    const pool = plan.timed.poolIds.map((id) => questionsById.get(id)).filter((q): q is CandidateQuestion => Boolean(q));
    const timedQuestions = progress.timed.questionIds
      .map((id) => questionsById.get(id))
      .filter((q): q is CandidateQuestion => Boolean(q));
    if (timedQuestions.length === 0) {
      const guidedAnswered = progress.guided.order.filter((id) => progress.guided.feedback[id]);
      const guidedCorrect = guidedAnswered.filter((id) => progress.guided.feedback[id]!.correct).length;
      const guidedAccuracy = guidedAnswered.length ? Math.round((100 * guidedCorrect) / guidedAnswered.length) : null;
      return (
        <div className="space-y-3" data-testid="daily-timed-intro">
          <p className="text-base text-ink">
            Now on your own, like the real exam: {plan.timed.count} questions in {plan.timed.minutes} minutes.
          </p>
          <ul className="list-disc space-y-1 pl-5 text-sm text-ink">
            <li>No hints and no feedback until you submit.</li>
            <li>If a question is taking too long, pick your best answer and move on.</li>
            <li>The timer submits for you when it reaches zero.</li>
          </ul>
          <button
            type="button"
            data-testid="daily-start-timed"
            onClick={() =>
              update({
                ...progress,
                timed: {
                  ...progress.timed,
                  questionIds: pickTimedQuestions(pool, plan.timed.count, guidedAccuracy).map((q) => q.id),
                },
              })
            }
            className="rounded-btn border border-primary bg-primary px-4 py-2 text-sm font-semibold text-white shadow-xs hover:opacity-95"
          >
            Start the timer
          </button>
        </div>
      );
    }
    return (
      <VihaanDiagnosticExamRunner
        questions={timedQuestions}
        subject={plan.focusSubject}
        sessionTitle={`Day ${plan.day} · Timed check: ${plan.focusLabel}`}
        sessionKey={`daily-timed-${plan.date}`}
        attemptMode="sectional"
        durationMinutes={plan.timed.minutes}
        isSyntheticE2e={isSyntheticE2e}
        storageKey={vihaanSnapshotStorageKey(userId, "daily-timed")}
        requestExtras={timedExtras}
        resultsTitle="Timed check results"
        onComplete={(result) => {
          const missed = result.scored.result.questionDetails
            .filter((d) => d.status !== "correct")
            .map((d) => questionsById.get(d.questionId)?.metadata.topic)
            .filter((t): t is string => Boolean(t));
          update({
            ...progress,
            timed: { ...progress.timed, result: { correct: result.score, total: result.total, missedTopics: [...new Set(missed)] } },
          });
        }}
        resultsAction={{ label: continueLabel, onClick: () => advance() }}
      />
    );
  }

  function renderSummary() {
    if (!progress) return null;
    const blockResult = (block: DailyProgress["revision"]) => {
      const answered = block.order.filter((id) => block.feedback[id]);
      if (answered.length === 0) return null;
      const missed = answered
        .filter((id) => !block.feedback[id]!.correct)
        .map((id) => questionsById.get(id)?.metadata.topic)
        .filter((t): t is string => Boolean(t));
      return {
        correct: answered.filter((id) => block.feedback[id]!.correct).length,
        total: answered.length,
        missedTopics: [...new Set(missed)],
      };
    };
    const revision = blockResult(progress.revision);
    const guided = blockResult(progress.guided);
    const timed = progress.timed.result;
    const writingAnalysis =
      progress.writing.responseText !== null ? analyseWriting(progress.writing.responseText, plan.writing.genre) : null;
    const writingWords = writingAnalysis?.words ?? null;
    const recs = buildRecommendations({
      plan,
      revision,
      guided,
      timed,
      writingWords,
      writingChecksToImprove: writingAnalysis?.checks.filter((c) => !c.ok).map((c) => c.message) ?? [],
    });
    const rows: { label: string; value: string }[] = [
      revision ? { label: "Revision", value: `${revision.correct}/${revision.total}` } : null,
      guided ? { label: `Guided ${plan.focusLabel}`, value: `${guided.correct}/${guided.total}` } : null,
      timed ? { label: "Timed check", value: `${timed.correct}/${timed.total}` } : null,
      writingWords !== null ? { label: "Writing", value: `${writingWords} words, saved for marking` } : null,
    ].filter((r): r is { label: string; value: string } => r !== null);

    return (
      <div className="space-y-5" data-testid="daily-summary">
        <p className="text-lg font-bold text-ink">{recs.headline}</p>
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {rows.map((row) => (
            <div key={row.label} className="rounded-xl border border-mm-line bg-mm-page/50 p-3">
              <dt className="text-xs font-semibold uppercase tracking-wider text-mm-muted">{row.label}</dt>
              <dd className="text-lg font-bold text-ink">{row.value}</dd>
            </div>
          ))}
        </dl>
        {recs.strengths.length > 0 && (
          <div>
            <p className="text-sm font-bold text-ink">What went well</p>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-ink">
              {recs.strengths.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
          </div>
        )}
        {recs.workOn.length > 0 && (
          <div>
            <p className="text-sm font-bold text-ink">To work on</p>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-ink">
              {recs.workOn.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
          </div>
        )}
        <div className="rounded-xl border border-primary/30 bg-mm-tint/40 p-4" data-testid="daily-tomorrow">
          <p className="text-sm font-bold text-ink">
            Tomorrow: Day {recs.tomorrow.day}, {recs.tomorrow.focusLabel}
          </p>
          <p className="mt-1 text-sm text-ink">{recs.tomorrow.note}</p>
        </div>
        <Link
          href="/student/vihaan"
          data-testid="daily-finish"
          className="inline-flex rounded-btn border border-primary bg-primary px-4 py-2 text-sm font-semibold text-white shadow-xs hover:opacity-95"
        >
          Finish for today
        </Link>
      </div>
    );
  }
}
