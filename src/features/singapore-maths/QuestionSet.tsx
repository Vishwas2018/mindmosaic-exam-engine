"use client";

import { useRef, useState } from "react";

import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { VisualRenderer } from "@/features/exam-engine/visual-renderers";

import { asVisual, type LessonPhase, type QuestionState, type QuestionView } from "./types";

/** One question at a time. The server marks and remembers every answer, so a refresh carries on where the child left off. */
export function QuestionSet({ phase, questions }: { phase: LessonPhase; questions: readonly QuestionView[] }) {
  const firstOpen = questions.findIndex((question) => !question.state.finished);
  const [index, setIndex] = useState(firstOpen === -1 ? questions.length : firstOpen);
  const [states, setStates] = useState<Record<string, QuestionState>>(() =>
    Object.fromEntries(questions.map((question) => [question.id, question.state])));
  const [entry, setEntry] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const go = (next: number) => {
    setIndex(next);
    setEntry("");
    setError("");
    requestAnimationFrame(() => headingRef.current?.focus());
  };

  if (index >= questions.length) {
    const correct = questions.filter((question) => states[question.id]!.correct).length;
    return (
      <div>
        <h3 ref={headingRef} tabIndex={-1} className="text-lg font-bold text-mm-ink outline-none">
          {phase === "check" ? `You got ${correct} out of ${questions.length}.` : "Practice finished. Now try the check."}
        </h3>
        <ol className="mt-3 flex flex-wrap gap-2">
          {questions.map((question, i) => (
            <li key={question.id}>
              <Button variant="secondary" size="sm" onClick={() => go(i)}>
                Question {i + 1}: {states[question.id]!.correct ? "correct" : "look again"}
              </Button>
            </li>
          ))}
        </ol>
      </div>
    );
  }

  const question = questions[index]!;
  const state = states[question.id]!;

  const submit = async () => {
    const value = entry.trim().replace(/[,\s$]/g, "");
    if (!/^\d{1,7}$/.test(value)) {
      setError("Type your answer as a whole number.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/practice/singapore-maths/answer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ questionId: question.id, answer: Number(value) }),
      });
      if (!response.ok) throw new Error(String(response.status));
      const next = (await response.json()) as QuestionState;
      setStates((all) => ({ ...all, [question.id]: next }));
      if (!next.finished) setEntry("");
    } catch {
      setError("Your answer was not saved. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-w-0">
      <h3 ref={headingRef} tabIndex={-1} className="text-sm font-bold text-mm-ink-soft outline-none">
        Question {index + 1} of {questions.length}
      </h3>
      <p className="mt-2 max-w-prose text-lg text-mm-ink">{question.prompt}</p>
      <div className="mt-4 min-w-0">
        <VisualRenderer visual={asVisual(question.visual)} />
      </div>

      {state.finished ? null : (
        <form
          className="mt-4 flex max-w-md flex-wrap items-end gap-3"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <Input
            label={`Your answer (${question.unit})`}
            inputMode="numeric"
            autoComplete="off"
            value={entry}
            onChange={(event) => {
              setEntry(event.target.value);
              setError("");
            }}
            error={error}
          />
          <Button type="submit" disabled={saving}>{saving ? "Checking…" : "Check my answer"}</Button>
        </form>
      )}

      <div aria-live="polite" className="mt-4 max-w-prose">
        {state.finished ? (
          <div className="rounded-xl bg-mm-tint-soft p-4">
            <p className="font-bold text-mm-ink">
              {state.correct
                ? `Yes! The answer is ${state.correctAnswer} ${question.unit}.`
                : `You answered ${state.answer}. The answer is ${state.correctAnswer} ${question.unit}.`}
            </p>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-mm-ink">
              {state.steps?.map((step) => <li key={step}>{step}</li>)}
            </ol>
          </div>
        ) : state.hint ? (
          <p className="rounded-xl bg-mm-tint-soft p-4 text-mm-ink">
            <strong>{state.answer} is not right yet.</strong> {state.hint}
          </p>
        ) : null}
      </div>

      <div className="mt-4 flex flex-wrap gap-3">
        {index > 0 ? <Button variant="ghost" onClick={() => go(index - 1)}>Back</Button> : null}
        {state.finished ? <Button onClick={() => go(index + 1)}>{index + 1 === questions.length ? "Finish" : "Next question"}</Button> : null}
      </div>
    </div>
  );
}
