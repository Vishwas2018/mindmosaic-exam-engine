"use client";

import { useState } from "react";

import { Card, buttonClasses } from "@/components/ui";
import { promptLayoutClass } from "@/features/exam-engine/question-renderers/renderer-utils";
import { VisualRenderer } from "@/features/exam-engine/visual-renderers";
import { skillLabel } from "@/features/parent-dashboard/skill-label";
import type { SittingReviewItem } from "@/server/assessment/sitting-review";

const STATUS_LABEL: Record<SittingReviewItem["status"], string> = {
  correct: "Correct",
  incorrect: "Not correct",
  unanswered: "Not answered",
  pending: "Not yet marked",
};

export function SittingReviewList({ items }: { items: readonly SittingReviewItem[] }) {
  const [filter, setFilter] = useState<"all" | SittingReviewItem["status"]>("all");
  const filters = [
    { id: "all" as const, label: "All", count: items.length },
    ...(["incorrect", "unanswered", "pending"] as const).map((id) => ({
      id, label: STATUS_LABEL[id], count: items.filter((item) => item.status === id).length,
    })).filter(({ count }) => count > 0),
  ];
  const shown = filter === "all" ? items : items.filter((item) => item.status === filter);

  return (
    <>
      <div className="mt-6 flex flex-wrap gap-2">
        {filters.map(({ id, label, count }) => (
          <button
            key={id}
            type="button"
            aria-pressed={filter === id}
            onClick={() => setFilter(id)}
            className={buttonClasses({ variant: filter === id ? "primary" : "secondary", size: "sm" })}
          >
            {label} {count}
          </button>
        ))}
      </div>
      <ol className="mt-6 space-y-6">
        {shown.map((item) => (
          <li key={item.questionId} data-testid="sitting-review-item">
            <Card variant="default" className="p-4 sm:p-6">
              <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs font-semibold text-plum-muted">
                <h2 className="text-sm font-semibold text-primary">
                  Question {item.number}
                  {item.topic ? <span className="font-medium text-plum-muted"> · {skillLabel(item.topic)}</span> : null}
                </h2>
                <span>
                  {STATUS_LABEL[item.status]}
                  {item.status === "pending" ? "" : ` · ${item.earned} of ${item.available}`}
                </span>
              </div>
              {item.stimulus && (
                <details className="mt-3 rounded-xl bg-surface-container-low p-4 text-sm leading-6 text-plum-muted">
                  <summary className="cursor-pointer font-semibold text-plum-dark">{item.stimulus.title ?? "Reading passage"}</summary>
                  <p className="mt-2 whitespace-pre-wrap">{item.stimulus.body}</p>
                </details>
              )}
              <p className={`mt-3 text-base font-semibold leading-7 text-plum-dark ${promptLayoutClass(item.prompt)}`}>{item.prompt}</p>
              {item.visuals.map((visual) => (
                <div key={visual.id} className="mt-4"><VisualRenderer visual={visual} /></div>
              ))}
              <dl className="mt-4 grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl bg-surface-container-low p-4">
                  <dt className="text-xs font-semibold text-plum-muted">Your answer</dt>
                  <dd className="mt-1.5 text-sm font-semibold text-plum-dark">{item.answered ?? "Not answered"}</dd>
                </div>
                {item.correctAnswer && (
                  <div className="rounded-xl bg-teal-light/60 p-4">
                    <dt className="text-xs font-semibold text-teal-accent">Correct answer</dt>
                    <dd className="mt-1.5 text-sm font-semibold text-plum-dark">{item.correctAnswer}</dd>
                  </div>
                )}
              </dl>
              {item.explanation && <p className="mt-4 text-sm leading-6 text-plum-muted">{item.explanation}</p>}
            </Card>
          </li>
        ))}
      </ol>
    </>
  );
}
