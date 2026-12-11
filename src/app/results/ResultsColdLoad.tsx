"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Minus } from "lucide-react";

import { AppHeader } from "@/components/shell/AppHeader";
import { Badge, Card, buttonClasses } from "@/components/ui";
import { formatSubmittedAt, type AttemptSummary } from "@/features/student/attempt-summary";

import { fetchAttemptHistory } from "./history-fetch";

import { countLabel } from "@/lib/format-count";
/**
 * What /results shows when the in-memory exam store is empty.
 *
 * The store only holds the attempt just submitted, so any refresh — or
 * following the Results nav item at any other moment — used to render "No
 * results to show yet" even for a student with five finished sessions on
 * their dashboard. The Results nav item was a dead end after every refresh.
 *
 * Guests keep exactly the old empty state: they have no server-side
 * attempts at all, by design, so there is nothing else to offer them.
 *
 * The post-submit flow is untouched. This component is only reached when
 * `status !== "submitted"`, so a live result still renders from the store
 * with its full question-by-question review.
 */

/* Each row opens /results/[id]: the stored sitting, question by question. */
function AttemptRow({ attempt }: { attempt: AttemptSummary }) {
  const blank = attempt.attemptedQuestions === 0;

  return (
    <li
      data-testid="attempt-history-row"
      className="flex flex-wrap items-center justify-between gap-3 border-t border-primary/8 px-6 py-4 first:border-t-0"
    >
      <div className="min-w-0">
        <Link
          href={`/results/${attempt.id}`}
          className="inline-flex min-h-11 items-center text-sm font-semibold text-primary underline underline-offset-4"
        >
          {attempt.title}
        </Link>
        <p className="mt-0.5 text-xs font-semibold text-plum-muted">
          {formatSubmittedAt(attempt.submittedAt)}
          {attempt.totalQuestions !== null ? ` · ${countLabel(attempt.totalQuestions, "question")}` : ""}
          {attempt.timing ? ` · ${attempt.timing === "timed" ? "Timed" : "Untimed"}` : ""}
          {attempt.pendingManualReview ? " · some marks pending" : ""}
        </p>
      </div>

      {blank ? (
        /* Not "0%" — see the dashboard fix. A paper submitted without an
           answer is not a score, and showing one here would reintroduce
           exactly the confusion that reported as broken aggregation. */
        <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-plum-muted">
          <Minus aria-hidden="true" className="h-4 w-4" />
          No answers
        </span>
      ) : attempt.scorePercent === null ? (
        <span className="text-sm font-semibold text-plum-muted">Awaiting marking</span>
      ) : (
        <span className="text-lg font-semibold tabular-nums text-plum-dark">{attempt.scorePercent}%</span>
      )}
    </li>
  );
}

/** Every state keeps the app header, a page heading and somewhere to go next. */
export function ResultsColdLoad() {
  return (
    <div className="min-h-screen bg-mm-tint-soft">
      <AppHeader />
      <ColdLoadBody />
    </div>
  );
}

function ColdLoadBody() {
  const [state, setState] = useState<
    { kind: "loading" } | { kind: "guest" } | { kind: "ready"; attempts: readonly AttemptSummary[] }
  >({ kind: "loading" });

  useEffect(() => {
    let cancelled = false;
    fetchAttemptHistory()
      .then((outcome) => {
        if (cancelled) return;
        setState(
          outcome.kind === "guest"
            ? { kind: "guest" }
            : { kind: "ready", attempts: outcome.attempts },
        );
      })
      .catch(() => {
        /* Fail soft to the guest view: it is the honest floor, and this
           screen is read-only. */
        if (!cancelled) setState({ kind: "guest" });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (state.kind === "loading") {
    return (
      <main id="main-content" className="site-width py-16 text-center">
        <h1 className="text-2xl font-semibold text-plum-dark">Your results</h1>
        <p role="status" className="mt-3 text-plum-muted">Looking for your results…</p>
      </main>
    );
  }

  if (state.kind === "guest" || state.attempts.length === 0) {
    return (
      <main id="main-content" className="site-width py-16 text-center">
        <h1 className="text-2xl font-semibold text-plum-dark">No results to show yet</h1>
        <p className="mx-auto mt-3 max-w-md text-plum-muted">
          {state.kind === "guest"
            ? "Finish some practice to see your results here."
            : "When you finish some practice, your score and every explanation will be saved here."}
        </p>
        <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
          <Link href="/practice" className={buttonClasses({ variant: "primary", size: "lg" })}>Choose some practice</Link>
          {state.kind === "ready" && (
            <Link href="/student" className={buttonClasses({ variant: "secondary", size: "lg" })}>Back to dashboard</Link>
          )}
        </div>
      </main>
    );
  }

  return (
    <main id="main-content" className="site-width py-10 sm:py-14">
      <div className="mx-auto max-w-3xl">
        <div className="text-center">
          <p className="text-sm font-semibold uppercase tracking-[0.14em] text-primary">
            Your history
          </p>
          <h1 className="font-[family-name:var(--font-display)] tracking-[-0.02em] mt-2 font-jakarta text-3xl font-semibold tracking-[-0.035em] text-plum-dark sm:text-4xl">
            Finished sessions
          </h1>
          <p className="mx-auto mt-3 max-w-xl text-base leading-7 text-plum-muted">
            Every session you have submitted, newest first. Open one
            to see your answers and the explanations again.
          </p>
        </div>

        <Card variant="default" className="mt-8 overflow-hidden">
          <div className="flex items-center justify-between gap-3 border-b border-primary/8 px-6 py-4">
            <h2 className="font-[family-name:var(--font-display)] tracking-[-0.02em] font-jakarta text-sm font-semibold text-plum-dark">Sessions</h2>
            <Badge variant="purple">{state.attempts.length} finished</Badge>
          </div>
          <ol>
            {state.attempts.map((attempt) => (
              <AttemptRow key={attempt.id} attempt={attempt} />
            ))}
          </ol>
        </Card>

        <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
          <Link href="/practice" className={buttonClasses({ variant: "primary", size: "lg" })}>
            Start another session
            <ArrowRight aria-hidden="true" className="h-5 w-5" />
          </Link>
          <Link href="/student" className={buttonClasses({ variant: "secondary", size: "lg" })}>
            Back to dashboard
          </Link>
        </div>
      </div>
    </main>
  );
}
