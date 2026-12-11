import { describe, expect, it } from "vitest";

import { LESSONS } from "@/features/singapore-maths/lessons";
import { answerOf, stepsOf, visualOf } from "@/features/singapore-maths/models";
import { validateBarModelVisual } from "@/features/visuals/bar-model/pipeline";

const all = LESSONS.flatMap((lesson) =>
  [lesson.example, ...lesson.guided, ...lesson.check].map(([prompt, unit, model], index) =>
    ({ lesson, prompt, unit, model, key: `sg-${lesson.id}-${index}` })));

describe("Singapore Maths lessons", () => {
  it.each(all.map((q) => [q.key, q] as const))("%s: the picture solves to the marked answer, and the steps end there", (_key, { lesson, prompt, model, key }) => {
    const result = validateBarModelVisual(visualOf(model, key, lesson.title));
    expect(result.schemaIssues).toEqual([]);
    expect(result.issues.filter((issue) => issue.severity === "error")).toEqual([]);
    const { numerator, denominator } = result.solution!.target!;
    expect(Number(numerator) / Number(denominator)).toBe(answerOf(model));
    expect(Number.isInteger(answerOf(model)) && answerOf(model) > 0).toBe(true);
    expect(stepsOf(model).at(-1)).toContain(String(answerOf(model)));
    expect(prompt.endsWith("?")).toBe(true);
  });

  it("labels every bar piece with words short enough to show whole", () => {
    for (const { model, key } of all) {
      for (const bar of visualOf(model, key, "x").data.bars as { segments: { label?: string; units?: number }[] }[]) {
        for (const { label = "", units } of bar.segments) {
          const room = units === undefined ? 8 : Math.floor((units * 43 - 8) / 7) - (units === 1 ? 1 : 0);
          expect(label.length, `${key}: "${label}"`).toBeLessThanOrEqual(room);
        }
      }
    }
  });

  it("covers Years 3 to 6 with unique ids and prompts, a worked example, guided practice and a check", () => {
    expect([...new Set(LESSONS.map(({ year }) => year))]).toEqual([3, 4, 5, 6]);
    expect(new Set(LESSONS.map(({ id }) => id)).size).toBe(LESSONS.length);
    expect(new Set(all.map(({ prompt }) => prompt)).size).toBe(all.length);
    for (const lesson of LESSONS) {
      expect(lesson.guided).toHaveLength(4);
      expect(lesson.check).toHaveLength(5);
    }
  });
});
