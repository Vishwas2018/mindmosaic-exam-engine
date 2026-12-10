import { describe, expect, it, vi } from "vitest";

import { publishedExamBank } from "@/content/questions/practice-bank";
import { CONTENT_HOLDS } from "@/features/content-governance/content-holds";
import { scoreFillBlank, scoreShortAnswer } from "@/features/exam-engine/scoring/question-scorers";
import { toCandidateQuestion } from "@/features/exam-engine/types";
import { getPublicationEligibility } from "@/server/publication-evidence";

vi.mock("server-only", () => ({}));

const byId = new Map(publishedExamBank.map((question) => [question.id, question]));
const item = (id: string) => byId.get(id)!;

describe("smart punctuation from tablets", () => {
  it("accepts a curly apostrophe where the key has a straight one", () => {
    const q = item("man-fbfac93a756ff12990000197");
    expect(scoreFillBlank(q, { "blank-1": "don\u2019t" }).correct).toBe(true);
    expect(scoreFillBlank(q, { "blank-1": "don't" }).correct).toBe(true);
    expect(scoreFillBlank(q, { "blank-1": "dont" }).correct).toBe(false);
  });

  it("applies to short answers as well", () => {
    const q = { ...item("naplan-y3-language-dd-008"), answerKey: { kind: "text" as const, acceptableAnswers: ["can't"], caseSensitive: false, trimWhitespace: true } };
    expect(scoreShortAnswer(q, "Can\u2019t").correct).toBe(true);
  });
});

describe("answer option order", () => {
  const factory = publishedExamBank.filter((q) => q.id.startsWith("man-") && q.answerKey.kind === "single_option" && q.options.length === 4);

  it("does not let a child score by always choosing the same position", () => {
    const counts = [0, 0, 0, 0];
    for (const q of factory) {
      const key = q.answerKey as { optionId: string };
      counts[toCandidateQuestion(q).options.findIndex((option) => option.id === key.optionId)] += 1;
    }
    expect(factory.length).toBeGreaterThan(150);
    expect(Math.max(...counts) / factory.length).toBeLessThan(0.36);
  });

  it("keeps every option, is stable, and is idempotent", () => {
    for (const q of factory) {
      const once = toCandidateQuestion(q).options.map((o) => o.id);
      expect([...once].sort()).toEqual(q.options.map((o) => o.id).sort());
      expect(toCandidateQuestion({ ...q, options: once.map((id) => q.options.find((o) => o.id === id)!) }).options.map((o) => o.id)).toEqual(once);
    }
  });

  it("leaves hand-authored, numeric and letter-referencing items in authored order", () => {
    for (const id of ["icas-y3-spelling-b-012", "man-0a9582ad58ada29b79be2269", "man-239212ab3dbc0ffb6b1f8acc"]) {
      expect(toCandidateQuestion(item(id)).options.map((o) => o.id)).toEqual(item(id).options.map((o) => o.id));
    }
  });
});

describe("content holds", () => {
  it("names real, unsigned items with a reason", () => {
    const signed = getPublicationEligibility().approvals;
    for (const [id, reason] of Object.entries(CONTENT_HOLDS)) {
      expect(byId.has(id), id).toBe(true);
      expect(signed.has(id), id).toBe(false);
      expect(reason.length).toBeGreaterThan(5);
    }
  });
});
