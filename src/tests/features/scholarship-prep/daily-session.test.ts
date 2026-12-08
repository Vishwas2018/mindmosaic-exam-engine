import { describe, expect, it } from "vitest";

import historyJson from "@/features/scholarship-prep/content/vihaan-learning-history.json";
import { getVerifiedVihaanAllPublishedQuestions } from "@/features/scholarship-prep/content/questions/vihaan-pilot-questions";
import { VIHAAN_CONCEPT_LESSONS } from "@/features/scholarship-prep/content/concept-lessons";
import {
  analyseWriting,
  buildDailyPlan,
  buildRecommendations,
  DAILY_STEP_MINUTES,
  daysBetween,
  localDateIn,
  nextLevel,
  pickNextGuided,
  pickTimedQuestions,
  resolveDailyDay,
  startingLevel,
} from "@/features/scholarship-prep/lib/daily-session";
import {
  EMPTY_HISTORY_SIGNALS,
  learningHistorySchema,
  summariseHistory,
  type LearningHistory,
} from "@/features/scholarship-prep/lib/learning-history";
import type { RecordedOutcome } from "@/features/scholarship-prep/lib/practice";

const bank = getVerifiedVihaanAllPublishedQuestions();
const byId = new Map(bank.map((q) => [q.id, q]));
const recordedHistory = learningHistorySchema.parse(historyJson);
const signals = summariseHistory(recordedHistory);

function outcome(questionId: string, status: RecordedOutcome["status"], submittedAt = "2026-12-05T09:00:00Z"): RecordedOutcome {
  const q = byId.get(questionId)!;
  return {
    responseId: `${questionId}-${submittedAt}`,
    questionId,
    topic: q.metadata.topic,
    subject: q.metadata.subject,
    submittedAt,
    elapsedSeconds: 30,
    status,
  };
}

describe("Vihaan learning history (Days 1–3 from ChatGPT tutoring)", () => {
  it("records Days 1–3 as completed with results still pending, inventing no scores", () => {
    expect(recordedHistory.days.map((d) => d.day)).toEqual([1, 2, 3]);
    for (const day of recordedHistory.days) {
      expect(day.status).toBe("completed_results_pending");
      expect(day.scores).toEqual([]);
      expect(day.weaknesses).toEqual([]);
      expect(day.writing).toBeNull();
    }
    expect(signals.lastCompletedDay).toBe(3);
    expect(signals.daysAwaitingResults).toEqual([1, 2, 3]);
    expect(signals.subjectAccuracy).toEqual({});
  });

  it("refuses results on a day still marked as pending, impossible scores and duplicate days", () => {
    const base = recordedHistory.days[0]!;
    const withResults = { ...recordedHistory, days: [{ ...base, scores: [{ subject: "reading", correct: 3, total: 5 }] }] };
    expect(learningHistorySchema.safeParse(withResults).success).toBe(false);
    const impossible = {
      ...recordedHistory,
      days: [{ ...base, status: "recorded", scores: [{ subject: "reading", correct: 6, total: 5 }] }],
    };
    expect(learningHistorySchema.safeParse(impossible).success).toBe(false);
    expect(learningHistorySchema.safeParse({ ...recordedHistory, days: [base, base] }).success).toBe(false);
  });

  it("any skill named in the history exists in the question bank", () => {
    const skills = new Set(bank.map((q) => q.metadata.skill));
    for (const day of recordedHistory.days) {
      for (const entry of [...day.scores, ...day.strengths, ...day.weaknesses]) {
        if (entry.skill) expect(skills.has(entry.skill)).toBe(true);
      }
    }
  });
});

describe("which day today is", () => {
  it("continues from Day 3 of earlier tutoring: tomorrow is Day 4", () => {
    expect(resolveDailyDay({ historyLastDay: 3, portalRecords: [], today: "2026-12-09" })).toEqual({
      day: 4,
      continuing: false,
      stepsDoneToday: [],
    });
  });

  it("keeps the same day all day once started, and moves on the next session day", () => {
    const records = [
      { day: 4, date: "2026-12-09", step: "revision" as const },
      { day: 4, date: "2026-12-09", step: "guided" as const },
    ];
    expect(resolveDailyDay({ historyLastDay: 3, portalRecords: records, today: "2026-12-09" })).toEqual({
      day: 4,
      continuing: true,
      stepsDoneToday: ["revision", "guided"],
    });
    // A rest day between sessions never skips a day.
    expect(resolveDailyDay({ historyLastDay: 3, portalRecords: records, today: "2026-12-11" }).day).toBe(5);
  });

  it("dates sessions in Melbourne time", () => {
    // 2026-12-08T14:00Z is 01:00 on 9 December in Melbourne (daylight saving, UTC+11).
    expect(localDateIn("Australia/Melbourne", new Date("2026-12-08T14:00:00Z"))).toBe("2026-12-09");
    expect(daysBetween("2026-12-09", "2027-02-13")).toBe(66);
  });
});

describe("Day 4 plan for 9 December 2026", () => {
  const plan = buildDailyPlan({ bank, outcomes: [], history: signals, day: 4, date: "2026-12-09", seed: "vihaan" });

  it("is a 60-minute guided session, about a third of it writing", () => {
    expect(plan.steps.reduce((sum, s) => sum + s.minutes, 0)).toBe(60);
    const writing = DAILY_STEP_MINUTES.writing_lesson + DAILY_STEP_MINUTES.writing;
    expect(writing / 60).toBeGreaterThanOrEqual(0.3);
    expect(writing / 60).toBeLessThanOrEqual(0.35);
    expect(plan.steps.map((s) => s.kind)).toEqual([
      "welcome",
      "revision",
      "lesson",
      "guided",
      "timed",
      "writing_lesson",
      "writing",
      "summary",
    ]);
  });

  it("focuses on Reading Comprehension with a narrative writing task, 66 days before the exam", () => {
    expect(plan.day).toBe(4);
    expect(plan.focusSubject).toBe("reading");
    expect(plan.writing.genre).toBe("narrative");
    expect(plan.daysToExam).toBe(66);
    expect(VIHAAN_CONCEPT_LESSONS.find((l) => l.id === plan.lessonId)?.subject).toBe("reading");
  });

  it("uses only verified, published, non-mock bank questions of the right subjects", () => {
    const ids = [...plan.revision.questionIds, ...plan.guided.poolIds, ...plan.timed.poolIds, plan.writing.promptId!];
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      const q = byId.get(id);
      expect(q?.status).toBe("published");
    }
    expect(plan.guided.poolIds.every((id) => byId.get(id)!.metadata.subject === "reading")).toBe(true);
    expect(plan.timed.poolIds.every((id) => byId.get(id)!.metadata.subject === "reading")).toBe(true);
    expect(plan.timed.count).toBe(6);
    expect(byId.get(plan.writing.promptId!)!.metadata.subject).toBe("writing");
    expect(plan.revision.questionIds).toHaveLength(4);
    expect(plan.revision.questionIds.every((id) => byId.get(id)!.metadata.subject !== "reading")).toBe(true);
  });

  it("teaches before practice: guided practice opens on the lesson's skill", () => {
    const lesson = VIHAAN_CONCEPT_LESSONS.find((l) => l.id === plan.lessonId)!;
    expect(byId.get(plan.guided.poolIds[0]!)!.metadata.skill).toBe(lesson.skillId);
    const levels = new Set(plan.guided.poolIds.map((id) => byId.get(id)!.metadata.difficulty));
    expect(levels).toEqual(new Set(["easy", "medium", "challenging"]));
  });

  it("is the same plan when rebuilt for the same student and day", () => {
    expect(buildDailyPlan({ bank, outcomes: [], history: signals, day: 4, date: "2026-12-09", seed: "vihaan" })).toEqual(plan);
  });
});

describe("personalisation from his record", () => {
  it("revises his most recent mistakes first and never re-serves questions he has already done", () => {
    const reading = bank.filter((q) => q.metadata.subject === "reading" && q.answerKey.kind === "single_option");
    const maths = bank.filter((q) => q.metadata.subject === "numeracy" && q.answerKey.kind === "single_option");
    const outcomes = [
      outcome(maths[0]!.id, "incorrect", "2026-12-01T09:00:00Z"),
      outcome(maths[1]!.id, "incorrect", "2026-12-03T09:00:00Z"),
      outcome(maths[2]!.id, "correct", "2026-12-03T09:00:00Z"),
      outcome(reading[0]!.id, "correct"),
    ];
    const plan = buildDailyPlan({ bank, outcomes, history: EMPTY_HISTORY_SIGNALS, day: 4, date: "2026-12-09", seed: "v" });
    expect(plan.revision.questionIds.slice(0, 2)).toEqual([maths[1]!.id, maths[0]!.id]);
    expect(plan.revision.source).toBe("mixed");
    expect(plan.guided.poolIds).not.toContain(reading[0]!.id);
    expect(plan.timed.poolIds).not.toContain(reading[0]!.id);
  });

  it("starts lower when a subject is going badly and higher when it is going well", () => {
    expect(startingLevel(null)).toBe("medium");
    expect(startingLevel(40)).toBe("easy");
    expect(startingLevel(90)).toBe("challenging");
    const reading = bank.filter((q) => q.metadata.subject === "reading" && q.answerKey.kind === "single_option");
    const weak = reading.slice(0, 5).map((q) => outcome(q.id, "incorrect"));
    const plan = buildDailyPlan({ bank, outcomes: weak, history: EMPTY_HISTORY_SIGNALS, day: 4, date: "2026-12-09", seed: "v" });
    expect(plan.guided.startLevel).toBe("easy");
  });

  it("uses weaknesses reported by earlier tutoring for revision and lesson choice", () => {
    const history: LearningHistory = {
      ...recordedHistory,
      days: [
        ...recordedHistory.days.slice(0, 2),
        {
          ...recordedHistory.days[2]!,
          status: "recorded",
          scores: [{ subject: "reading", correct: 4, total: 10 }],
          weaknesses: [{ subject: "reading", skill: "scholarship.rc-authorial-craft" }],
        },
      ],
    };
    const plan = buildDailyPlan({ bank, outcomes: [], history: summariseHistory(history), day: 4, date: "2026-12-09", seed: "v" });
    expect(plan.lessonId).toBe("lesson-rc-craft");
    expect(plan.guided.startLevel).toBe("easy");
    expect(plan.revision.questionIds.some((id) => byId.get(id)!.metadata.skill === "scholarship.rc-authorial-craft")).toBe(true);
  });
});

describe("adaptive difficulty", () => {
  it("steps up after two correct and down after a mistake", () => {
    expect(nextLevel("medium", [true])).toBe("medium");
    expect(nextLevel("medium", [true, true])).toBe("challenging");
    expect(nextLevel("challenging", [true, true, true])).toBe("challenging");
    expect(nextLevel("medium", [true, false])).toBe("easy");
    expect(nextLevel("easy", [false])).toBe("easy");
  });

  it("picks the next unanswered question at the wanted level, or the nearest", () => {
    const pool = bank.filter((q) => q.metadata.subject === "reading").slice(0, 40);
    const easy = pool.filter((q) => q.metadata.difficulty === "easy");
    const first = pickNextGuided(pool, new Set(), "easy")!;
    expect(first.metadata.difficulty).toBe("easy");
    const allEasyUsed = new Set(easy.map((q) => q.id));
    expect(pickNextGuided(pool, allEasyUsed, "easy")!.metadata.difficulty).toBe("medium");
    expect(pickNextGuided(pool, new Set(pool.map((q) => q.id)), "easy")).toBeNull();
  });

  it("makes the timed check harder after strong guided practice, easier first", () => {
    const pool = bank.filter((q) => q.metadata.subject === "numeracy").slice(0, 60);
    const strong = pickTimedQuestions(pool, 8, 90);
    const weak = pickTimedQuestions(pool, 8, 30);
    const count = (qs: typeof pool, level: string) => qs.filter((q) => q.metadata.difficulty === level).length;
    expect(strong).toHaveLength(8);
    expect(count(strong, "challenging")).toBeGreaterThan(count(weak, "challenging"));
    expect(count(weak, "easy")).toBeGreaterThan(count(strong, "easy"));
    const order = strong.map((q) => ["easy", "medium", "challenging"].indexOf(q.metadata.difficulty));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
});

describe("writing feedback and recommendations", () => {
  it("gives honest editing checks, not a mark", () => {
    const short = analyseWriting("i went to the park. it was very nice. it was very good. it was very fun.", "narrative");
    const failing = short.checks.filter((c) => !c.ok).map((c) => c.id);
    expect(failing).toEqual(expect.arrayContaining(["length", "paragraphs", "starters", "vocabulary", "capitals", "dialogue"]));

    const paragraph = (n: number) =>
      `Paragraph ${n} begins quietly. Mira stood at the gate because the shortcut through the wet garden would have saved her ten long minutes, although it meant trampling the seedlings her neighbour had planted. "Not today," she whispered. ` +
      "Rain gathered along the fence while the bus rumbled somewhere beyond the hill and the clouds hung low over the empty street. ".repeat(3);
    const full = analyseWriting([1, 2, 3, 4].map(paragraph).join("\n\n"), "narrative");
    expect(full.words).toBeGreaterThanOrEqual(250);
    expect(full.paragraphs).toBe(4);
    expect(full.checks.find((c) => c.id === "dialogue")!.ok).toBe(true);
    expect(full.checks.find((c) => c.id === "paragraphs")!.ok).toBe(true);
  });

  it("recommends tomorrow's focus and carries today's missed topics forward", () => {
    const plan = buildDailyPlan({ bank, outcomes: [], history: signals, day: 4, date: "2026-12-09", seed: "vihaan" });
    const recs = buildRecommendations({
      plan,
      revision: { correct: 4, total: 4, missedTopics: [] },
      guided: { correct: 3, total: 6, missedTopics: ["Purpose of a repeated detail"] },
      timed: { correct: 5, total: 6, missedTopics: ["Locate decisive evidence"] },
      writingWords: 180,
      writingChecksToImprove: ["Use at least 3 paragraphs."],
    });
    expect(recs.tomorrow.day).toBe(5);
    expect(recs.tomorrow.focusLabel).toBe("Mathematics");
    expect(recs.tomorrow.note).toContain("Purpose of a repeated detail");
    expect(recs.workOn.join(" ")).toContain("Guided Reading Comprehension: 3/6");
    expect(recs.strengths.join(" ")).toContain("Timed check 5/6");
  });
});

describe("friendly topic names", () => {
  it("drops the bank's subject code from topic labels", async () => {
    const { friendlyTopic } = await import("@/features/scholarship-prep/lib/daily-session");
    expect(friendlyTopic("rc factual inference")).toBe("Factual inference");
    expect(friendlyTopic("maths fractions decimals")).toBe("Fractions decimals");
    expect(friendlyTopic("Locate decisive evidence")).toBe("Locate decisive evidence");
  });
});
