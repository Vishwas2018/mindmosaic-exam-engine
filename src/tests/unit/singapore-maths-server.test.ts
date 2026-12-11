import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { LESSONS } from "@/features/singapore-maths/lessons";
import { itemHash, itemsOf, openLessons, progressOf, stateOf, viewOf, type AnswerRow } from "@/server/singapore-maths";

const lesson = LESSONS[0]!;
const items = itemsOf(lesson);
const guided = items.find((item) => item.phase === "guided")!;
const check = items.find((item) => item.phase === "check")!;
const row = (question_id: string, attempt: number, answer: number, correct: boolean): AnswerRow => ({ question_id, attempt, answer, correct });

describe("Singapore Maths marking", () => {
  it("has one worked example, four guided and five check questions, with ids the table accepts", () => {
    expect(items.map((item) => item.phase)).toEqual(["example", ...Array(4).fill("guided"), ...Array(5).fill("check")]);
    const ids = LESSONS.flatMap(itemsOf).map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^sg-[a-z0-9-]{1,60}$/);
  });

  it("never sends the answer or steps to the browser before the question is finished", () => {
    for (const item of LESSONS.flatMap(itemsOf).filter((candidate) => candidate.phase !== "example")) {
      const view = viewOf(item, []);
      expect(view.state).toEqual({ answer: null, correct: false, finished: false });
      expect(Object.keys(view).sort()).toEqual(["id", "prompt", "state", "unit", "visual"]);
    }
  });

  it("gives guided questions three tries, hinting after a wrong one, then shows the steps", () => {
    const wrong = [row(guided.id, 1, 1, false)];
    expect(stateOf(guided, wrong)).toEqual({ answer: 1, correct: false, finished: false, hint: guided.hint });
    const out = [...wrong, row(guided.id, 2, 2, false), row(guided.id, 3, 3, false)];
    expect(stateOf(guided, out)).toMatchObject({ finished: true, correct: false, correctAnswer: guided.answer, steps: guided.steps });
  });

  it("gives a check question one try", () => {
    expect(stateOf(check, [row(check.id, 1, check.answer + 1, false)])).toMatchObject({ finished: true, correct: false, correctAnswer: check.answer });
  });

  it("counts progress from finished questions only", () => {
    const rows = [row(guided.id, 1, guided.answer, true), row(check.id, 1, check.answer, true)];
    expect(progressOf(lesson, rows)).toEqual({ guidedFinished: 1, checkFinished: 1, checkCorrect: 1, guidedTotal: 4, checkTotal: 5 });
  });

  it("opens only lessons whose approvals match the content exactly", () => {
    for (const open of openLessons()) expect(LESSONS).toContain(open);
    expect(itemHash(guided)).not.toBe(itemHash({ ...guided, answer: guided.answer + 1 }));
  });
});
