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
  const day = (n: number, part: string) => recordedHistory.days.find((d) => d.day === n && d.part === part)!;

  it("imports the confirmed Day 1 and Day 3 results with the tutor's original rubrics", () => {
    expect(recordedHistory.days.map((d) => `${d.day}:${d.part}`)).toEqual(["1:main", "2:main", "3:main", "3:evening"]);
    expect(day(1, "main").scores.map((s) => [s.subject, s.correct, s.total])).toEqual([
      ["numeracy", 2, 2],
      ["numerical_reasoning", 2, 2],
      ["verbal_reasoning", 1, 2],
      ["reading", 2, 2],
    ]);
    const d1 = day(1, "main").writing[0]!;
    expect(d1.rubric.name).toBe("Persuasive writing: five criteria, each out of 5");
    expect(d1.rubric.criteria.map((c) => [c.id, c.score, c.max])).toEqual([
      ["ideas", 3, 5],
      ["organisation", 2, 5],
      ["vocabulary", 2, 5],
      ["argument_development", 2, 5],
      ["grammar_punctuation", 3, 5],
    ]);
    expect([d1.total, d1.max]).toEqual([12, 25]);
    expect([day(3, "main").writing[0]!.total, day(3, "main").writing[0]!.max]).toEqual([14, 25]);
    // The evening exercises keep their own four-criterion rubric: not converted to the portal's six.
    const evening = day(3, "evening").writing[0]!;
    expect(evening.rubric.criteria).toHaveLength(4);
    expect([evening.total, evening.max]).toEqual([9, 20]);
  });

  it("never splits a mixed score across subjects and never invents Day 2", () => {
    expect(day(3, "main").scores).toEqual([expect.objectContaining({ subject: "mixed", correct: 14, total: 14 })]);
    expect(day(3, "evening").scores).toEqual([expect.objectContaining({ subject: "mixed", correct: 7, total: 12 })]);
    const d2 = day(2, "main");
    expect(d2.status).toBe("completed_results_pending");
    expect(d2.scores).toEqual([]);
    expect(d2.writing).toEqual([]);
    expect(signals.lastCompletedDay).toBe(3);
    expect(signals.daysAwaitingResults).toEqual([2]);
    expect(signals.mixedAccuracy).toEqual({ correct: 21, total: 26 });
    expect(signals.subjectAccuracy.verbal_reasoning).toEqual({ correct: 1, total: 2 });
  });

  it("refuses results on a pending day, impossible scores, totals that do not add up and duplicate days", () => {
    const base = recordedHistory.days[1]!;
    const withResults = { ...recordedHistory, days: [{ ...base, scores: [{ subject: "reading", correct: 3, total: 5 }] }] };
    expect(learningHistorySchema.safeParse(withResults).success).toBe(false);
    const impossible = {
      ...recordedHistory,
      days: [{ ...base, status: "recorded", scores: [{ subject: "reading", correct: 6, total: 5 }] }],
    };
    expect(learningHistorySchema.safeParse(impossible).success).toBe(false);
    expect(learningHistorySchema.safeParse({ ...recordedHistory, days: [base, base] }).success).toBe(false);
    const d1 = day(1, "main");
    const badTotal = { ...recordedHistory, days: [{ ...d1, writing: [{ ...d1.writing[0]!, total: 20 }] }] };
    expect(learningHistorySchema.safeParse(badTotal).success).toBe(false);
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
    expect(resolveDailyDay({ historyLastDay: 3, portalRecords: [], today: "2026-12-09" })).toMatchObject({
      day: 4,
      continuing: false,
      complete: false,
      stepsDone: [],
    });
  });

  const ALL = ["revision", "guided", "timed", "writing"] as const;
  const rec = (step: (typeof ALL)[number], date = "2026-12-09", day = 4) => ({ day, date, step, planned: ALL });

  it("does not advance after a single saved step: the unfinished day is resumed, even on a later date", () => {
    const records = [rec("revision"), rec("guided")];
    expect(resolveDailyDay({ historyLastDay: 3, portalRecords: records, today: "2026-12-09" })).toMatchObject({
      day: 4,
      continuing: true,
      complete: false,
      stepsDone: ["revision", "guided"],
    });
    const later = resolveDailyDay({ historyLastDay: 3, portalRecords: records, today: "2026-12-11" });
    expect(later).toMatchObject({ day: 4, continuing: true, complete: false, resumedFromEarlier: true });
  });

  it("moves to the next day only once every planned step is saved", () => {
    const records = ALL.map((s) => rec(s));
    expect(resolveDailyDay({ historyLastDay: 3, portalRecords: records, today: "2026-12-09" })).toMatchObject({
      day: 4,
      complete: true,
    });
    expect(resolveDailyDay({ historyLastDay: 3, portalRecords: records, today: "2026-12-10" })).toMatchObject({
      day: 5,
      continuing: false,
    });
  });

  it("treats a day with no known plan as unfinished and carries lessons taught", () => {
    const old = [{ day: 4, date: "2026-12-09", step: "revision" as const, lessonId: "lesson-vr-logic" }];
    const r = resolveDailyDay({ historyLastDay: 3, portalRecords: old, today: "2026-12-10" });
    expect(r).toMatchObject({ day: 4, complete: false });
    expect(r.lessonsTaught).toEqual(["lesson-vr-logic"]);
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

  it("follows his demonstrated weaknesses, not the fixed rotation: Verbal Reasoning logic and persuasive writing", () => {
    expect(plan.day).toBe(4);
    expect(plan.focusSubject).toBe("verbal_reasoning");
    expect(plan.focusReason).toMatch(/logical deduction/);
    expect(plan.daysToExam).toBe(66);
    expect(VIHAAN_CONCEPT_LESSONS.find((l) => l.id === plan.lessonId)?.subject).toBe("verbal_reasoning");
    expect(plan.writing.genre).toBe("persuasive");
    expect(plan.writing.lastMarks).toContain("14/25");
    expect(plan.writing.focusThemes.join(" ")).toMatch(/Sentence construction/);
    expect(VIHAAN_CONCEPT_LESSONS.find((l) => l.id === plan.writing.lessonId)?.subject).toBe("writing");
  });

  it("revises the maths topics he got wrong on Day 3 and says why, and previews a different day tomorrow", () => {
    const reasons = Object.values(plan.revision.reasons).join(" | ");
    expect(reasons).toMatch(/Ratios/);
    expect(reasons).toMatch(/Averages/);
    expect(reasons).toMatch(/Multi-step/);
    expect(plan.tomorrow.day).toBe(5);
    expect(plan.tomorrow.focusSubject).not.toBe(plan.focusSubject);
  });

  it("uses only verified, published, non-mock bank questions of the right subjects", () => {
    const ids = [...plan.revision.questionIds, ...plan.guided.poolIds, ...plan.timed.poolIds, plan.writing.promptId!];
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      const q = byId.get(id);
      expect(q?.status).toBe("published");
    }
    expect(plan.guided.poolIds.every((id) => byId.get(id)!.metadata.subject === plan.focusSubject)).toBe(true);
    expect(plan.timed.poolIds.every((id) => byId.get(id)!.metadata.subject === plan.focusSubject)).toBe(true);
    expect(plan.timed.count).toBe(8);
    expect(byId.get(plan.writing.promptId!)!.metadata.subject).toBe("writing");
    expect(plan.revision.questionIds).toHaveLength(4);
    expect(plan.revision.questionIds.some((id) => byId.get(id)!.metadata.subject === "numeracy")).toBe(true);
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
        recordedHistory.days[1]!,
        {
          ...recordedHistory.days[0]!,
          scores: [{ subject: "reading", correct: 4, total: 10 }],
          strengths: [],
          weaknesses: [{ subject: "reading", skill: "scholarship.rc-authorial-craft" }],
          writing: [],
        },
      ],
    };
    const plan = buildDailyPlan({ bank, outcomes: [], history: summariseHistory(history), day: 4, date: "2026-12-09", seed: "v" });
    expect(plan.lessonId).toBe("lesson-rc-craft");
    expect(plan.guided.startLevel).toBe("easy");
    expect(byId.get(plan.guided.poolIds[0]!)!.metadata.skill).toBe("scholarship.rc-authorial-craft");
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
    expect(recs.tomorrow.focusLabel).toBe(plan.tomorrow.focusLabel);
    expect(recs.tomorrow.note).toContain("Purpose of a repeated detail");
    expect(recs.workOn.join(" ")).toContain("Guided Verbal Reasoning: 3/6");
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

describe("question bank exhaustion", () => {
  it("recycles earlier questions (wrong ones first) instead of failing once the unseen pool runs out", () => {
    const verbal = bank.filter((q) => q.metadata.subject === "verbal_reasoning");
    const outcomes = verbal.map((q, i) => outcome(q.id, i % 30 === 0 ? "incorrect" : "correct", `2026-12-0${(i % 8) + 1}T09:00:00Z`));
    const plan = buildDailyPlan({ bank, outcomes, history: signals, day: 4, date: "2026-12-09", seed: "vihaan" });
    expect(plan.focusSubject).toBe("verbal_reasoning");
    expect(plan.bank.unseenBySubject.verbal_reasoning).toBe(0);
    expect(plan.bank.recycled).toBeGreaterThan(0);
    expect(plan.guided.poolIds.length).toBeGreaterThanOrEqual(plan.guided.count);
    expect(plan.timed.poolIds.length).toBeGreaterThanOrEqual(plan.timed.count);
  });
});

describe("concept lesson coverage", () => {
  it("has a lesson for every weakness reported so far, with verified worked examples", () => {
    const ids = new Set(VIHAAN_CONCEPT_LESSONS.map((l) => l.id));
    for (const id of [
      "lesson-math-averages",
      "lesson-math-multistep",
      "lesson-vr-conditional",
      "lesson-writing-counterargument",
      "lesson-writing-formal-register",
      "lesson-writing-sentences",
      "lesson-writing-paragraphs",
      "lesson-writing-punctuation",
    ]) {
      expect(ids.has(id)).toBe(true);
    }
    for (const l of VIHAAN_CONCEPT_LESSONS) {
      expect(l.workedExample.steps.length).toBeGreaterThanOrEqual(2);
      expect(l.workedExample.answer.length).toBeGreaterThan(0);
    }
    expect(new Set(VIHAAN_CONCEPT_LESSONS.map((l) => l.id)).size).toBe(VIHAAN_CONCEPT_LESSONS.length);
  });

  it("teaches a different lesson once one has been taught", () => {
    const first = buildDailyPlan({ bank, outcomes: [], history: signals, day: 4, date: "2026-12-09", seed: "v" });
    const next = buildDailyPlan({
      bank, outcomes: [], history: signals, day: 5, date: "2026-12-10", seed: "v",
      lessonsTaught: [first.lessonId, first.writing.lessonId],
    });
    expect(next.writing.lessonId).not.toBe(first.writing.lessonId);
  });
});
