"use client";

import { AlertTriangle, BookOpen } from "lucide-react";

import type { VihaanConceptLesson } from "../../content/concept-lessons";

/**
 * Concept teaching: the idea first, then a worked example revealed one step at a time, as a tutor
 * would talk it through, then the common trap. Continue unlocks once the whole example is shown.
 */
export function DailyLesson({
  lesson,
  stepsShown,
  onShowStep,
  onContinue,
  continueLabel,
  intro,
}: {
  lesson: VihaanConceptLesson;
  stepsShown: number;
  onShowStep: (count: number) => void;
  onContinue: () => void;
  continueLabel: string;
  intro?: string;
}) {
  const { workedExample } = lesson;
  const allShown = stepsShown >= workedExample.steps.length;
  return (
    <div className="space-y-5" data-testid="daily-lesson">
      {intro && <p className="text-sm text-mm-muted">{intro}</p>}
      <div className="rounded-xl border border-mm-line bg-mm-page/50 p-4">
        <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-mm-muted">
          <BookOpen className="h-4 w-4" aria-hidden="true" /> The idea
        </p>
        <p className="mt-2 text-base text-ink">{lesson.summary}</p>
      </div>

      <div className="rounded-xl border border-mm-line bg-white p-4 space-y-3">
        <p className="text-xs font-semibold uppercase tracking-wider text-mm-muted">Worked example</p>
        <p className="text-sm font-semibold text-ink">{workedExample.problem}</p>
        <ol className="list-decimal space-y-2 pl-5 text-sm text-ink" data-testid="daily-lesson-steps">
          {workedExample.steps.slice(0, stepsShown).map((step, index) => (
            <li key={index}>{step}</li>
          ))}
        </ol>
        {allShown ? (
          <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800">
            Answer: {workedExample.answer}
          </p>
        ) : (
          <button
            type="button"
            data-testid="daily-lesson-next-step"
            onClick={() => onShowStep(stepsShown + 1)}
            className="rounded-btn border border-primary/30 bg-white px-3 py-1.5 text-sm font-semibold text-primary hover:border-primary hover:bg-mm-tint"
          >
            {stepsShown === 0 ? "Show me the first step" : "Show the next step"}
          </button>
        )}
      </div>

      {allShown && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-900">
            <AlertTriangle className="h-4 w-4" aria-hidden="true" /> Watch out
          </p>
          <p className="mt-1 text-sm text-ink">{lesson.commonTrap}</p>
        </div>
      )}

      <button
        type="button"
        data-testid="daily-continue"
        disabled={!allShown}
        onClick={onContinue}
        className="rounded-btn border border-primary bg-primary px-4 py-2 text-sm font-semibold text-white shadow-xs hover:opacity-95 disabled:opacity-50"
      >
        {allShown ? continueLabel : "Work through the example to continue"}
      </button>
    </div>
  );
}
