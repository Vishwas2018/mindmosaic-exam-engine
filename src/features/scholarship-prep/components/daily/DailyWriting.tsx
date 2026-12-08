"use client";

import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, CircleAlert } from "lucide-react";

import type { CandidateQuestion } from "@/features/exam-engine/types";
import { scholarshipWrittenExpressionRubric } from "@/features/writing/rubrics/scholarship-written-expression";
import type { DailyProgress } from "../../lib/daily-progress";
import {
  analyseWriting,
  WRITING_PLAN_PROMPTS,
  type WritingGenre,
} from "../../lib/daily-session";
import { VihaanDiagnosticExamRunner } from "../DiagnosticExamRunner";

type WritingState = DailyProgress["writing"];

/**
 * Writing in three phases: plan (a genre-specific planner, 3 minutes), write (the timed task, 15
 * minutes, saved for rubric marking), then feedback (automatic editing checks plus a self-check
 * against the same rubric his parent marks with).
 */
export function DailyWriting({
  prompt,
  genre,
  planMinutes,
  writeMinutes,
  state,
  onStateChange,
  storageKey,
  requestExtras,
  isSyntheticE2e,
  onContinue,
}: {
  prompt: CandidateQuestion;
  genre: WritingGenre;
  planMinutes: number;
  writeMinutes: number;
  state: WritingState;
  onStateChange: (next: WritingState) => void;
  storageKey: string;
  requestExtras: Readonly<Record<string, unknown>>;
  isSyntheticE2e: boolean;
  onContinue: () => void;
}) {
  const planFields = WRITING_PLAN_PROMPTS[genre];
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (state.phase !== "plan") return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [state.phase]);

  const planSecondsLeft = state.planStartedAt
    ? Math.max(0, planMinutes * 60 - Math.floor((now - state.planStartedAt) / 1000))
    : planMinutes * 60;
  const analysis = useMemo(
    () => (state.responseText !== null ? analyseWriting(state.responseText, genre) : null),
    [state.responseText, genre],
  );

  if (state.phase === "plan") {
    return (
      <div className="space-y-4" data-testid="daily-writing-plan">
        <div className="rounded-xl border border-mm-line bg-mm-page/50 p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-mm-muted">Today&apos;s writing task</p>
          <p className="mt-1 text-base font-semibold text-ink">{prompt.prompt}</p>
        </div>
        <div className="flex items-center justify-between">
          <p className="text-sm text-ink">
            <span className="font-semibold">Plan first ({planMinutes} minutes).</span> Short notes are fine;
            nobody marks the plan.
          </p>
          <span
            data-testid="daily-plan-timer"
            className="rounded border border-amber-200 bg-amber-50 px-2 py-0.5 font-mono text-xs font-semibold text-amber-900"
          >
            {String(Math.floor(planSecondsLeft / 60)).padStart(2, "0")}:{String(planSecondsLeft % 60).padStart(2, "0")}
          </span>
        </div>
        {planSecondsLeft === 0 && (
          <p role="status" className="text-sm font-semibold text-amber-800">
            Planning time is up. Start writing now.
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          {planFields.map((field) => (
            <label key={field.id} className="block rounded-xl border border-mm-line bg-white p-3">
              <span className="text-sm font-semibold text-ink">{field.label}</span>
              <span className="block text-xs text-mm-muted">{field.hint}</span>
              <textarea
                data-testid={`daily-plan-${field.id}`}
                value={state.plan[field.id] ?? ""}
                rows={3}
                onChange={(event) =>
                  onStateChange({
                    ...state,
                    planStartedAt: state.planStartedAt ?? Date.now(),
                    plan: { ...state.plan, [field.id]: event.target.value },
                  })
                }
                className="mt-2 w-full rounded-lg border border-mm-line p-2 text-sm"
              />
            </label>
          ))}
        </div>
        <button
          type="button"
          data-testid="daily-start-writing"
          onClick={() => onStateChange({ ...state, phase: "write" })}
          className="rounded-btn border border-primary bg-primary px-4 py-2 text-sm font-semibold text-white shadow-xs hover:opacity-95"
        >
          Start writing ({writeMinutes} minutes)
        </button>
      </div>
    );
  }

  if (state.phase === "write") {
    const planLines = planFields.filter((f) => state.plan[f.id]?.trim());
    return (
      <div className="space-y-4" data-testid="daily-writing-write">
        {planLines.length > 0 && (
          <div className="rounded-xl border border-mm-line bg-mm-page/50 p-3 text-sm">
            <p className="text-xs font-semibold uppercase tracking-wider text-mm-muted">Your plan</p>
            <ul className="mt-1 space-y-1">
              {planLines.map((f) => (
                <li key={f.id}>
                  <span className="font-semibold">{f.label}:</span> {state.plan[f.id]}
                </li>
              ))}
            </ul>
          </div>
        )}
        <p className="text-sm text-ink">
          Write for about {writeMinutes - 2} minutes, then use the last 2 minutes to read it through and fix
          punctuation and spelling. Leave a blank line between paragraphs.
        </p>
        <VihaanDiagnosticExamRunner
          questions={[prompt]}
          subject="writing"
          sessionTitle="Timed writing"
          sessionKey={`daily-writing-${prompt.id}`}
          attemptMode="writing"
          durationMinutes={writeMinutes}
          isSyntheticE2e={isSyntheticE2e}
          storageKey={storageKey}
          requestExtras={requestExtras}
          resultsTitle="Your writing is saved"
          onComplete={(result) => {
            const text = result.responses[prompt.id];
            onStateChange({ ...state, responseText: typeof text === "string" ? text : "" });
          }}
          resultsAction={{
            label: "See my feedback",
            onClick: () => onStateChange({ ...state, phase: "feedback" }),
          }}
        />
      </div>
    );
  }

  const criteria = scholarshipWrittenExpressionRubric.criteria;
  const selfDone = criteria.every((c) => state.selfAssessment[c.id]);
  return (
    <div className="space-y-5" data-testid="daily-writing-feedback">
      {analysis && (
        <div className="rounded-xl border border-mm-line bg-white p-4">
          <p className="text-sm font-bold text-ink">
            Editing checks: {analysis.words} words, {analysis.paragraphs} paragraph
            {analysis.paragraphs === 1 ? "" : "s"}, {analysis.sentences} sentences
          </p>
          <ul className="mt-2 space-y-1.5" data-testid="daily-writing-checks">
            {analysis.checks.map((check) => (
              <li key={check.id} className="flex items-start gap-2 text-sm text-ink">
                {check.ok ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
                ) : (
                  <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                )}
                <span>{check.message}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-mm-muted">
            These are automatic checks of length, paragraphs and sentences, not a mark. Your parent marks
            the piece on the six criteria below.
          </p>
        </div>
      )}

      <div className="rounded-xl border border-mm-line bg-white p-4 space-y-3">
        <p className="text-sm font-bold text-ink">Check your own writing (1 = just starting, 5 = excellent)</p>
        {criteria.map((criterion) => (
          <fieldset key={criterion.id} className="space-y-1">
            <legend className="text-sm font-semibold text-ink">
              {criterion.label} <span className="font-normal text-mm-muted">{criterion.lookFor}</span>
            </legend>
            <div className="flex gap-2">
              {[1, 2, 3, 4, 5].map((level) => (
                <label key={level} className="inline-flex items-center gap-1 text-sm">
                  <input
                    type="radio"
                    name={`self-${criterion.id}`}
                    data-testid={`daily-self-${criterion.id}-${level}`}
                    checked={state.selfAssessment[criterion.id] === level}
                    onChange={() =>
                      onStateChange({ ...state, selfAssessment: { ...state.selfAssessment, [criterion.id]: level } })
                    }
                  />
                  {level}
                </label>
              ))}
            </div>
          </fieldset>
        ))}
      </div>

      <button
        type="button"
        data-testid="daily-continue"
        disabled={!selfDone}
        onClick={onContinue}
        className="rounded-btn border border-primary bg-primary px-4 py-2 text-sm font-semibold text-white shadow-xs hover:opacity-95 disabled:opacity-50"
      >
        {selfDone ? "See how today went" : "Rate each criterion to continue"}
      </button>
    </div>
  );
}
