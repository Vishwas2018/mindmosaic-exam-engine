import { z } from "zod";

/**
 * Learning days Vihaan completed outside MindMosaic (Days 1–3 were tutored through ChatGPT), recorded so
 * the daily sessions continue from them instead of restarting. Only results actually reported by that
 * tutoring may be recorded: a day with no reported results stays `completed_results_pending`, which counts
 * the day as done but contributes nothing to personalisation.
 */

export const DAILY_SUBJECTS = [
  "numeracy",
  "numerical_reasoning",
  "verbal_reasoning",
  "reading",
  "writing",
] as const;
export type DailySubject = (typeof DAILY_SUBJECTS)[number];

const subjectSchema = z.enum(DAILY_SUBJECTS);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const scoreSchema = z
  .object({
    /** "mixed" when the tutoring reported one total across several subjects: never split it by guesswork. */
    subject: z.union([subjectSchema, z.literal("mixed")]),
    /** Bank skill id (e.g. scholarship.rc-factual-inference) when the result was for one skill. */
    skill: z.string().min(1).optional(),
    topic: z.string().min(1).optional(),
    correct: z.number().int().min(0),
    total: z.number().int().min(1),
    note: z.string().max(400).optional(),
  })
  .refine((s) => s.correct <= s.total, { message: "correct cannot exceed total" });

const focusSchema = z.object({
  subject: subjectSchema,
  skill: z.string().min(1).optional(),
  topic: z.string().min(1).optional(),
  note: z.string().min(1).max(400).optional(),
});

/**
 * Writing marked by the earlier tutoring, kept on the rubric it was actually marked with. Rubrics differ
 * between sittings (five criteria out of 25, four out of 20) and are NOT converted to MindMosaic's
 * six-criterion rubric: a conversion would invent marks nobody gave.
 */
const writingSchema = z
  .object({
    /** Absent for skill exercises that were not a full piece. */
    genre: z.enum(["narrative", "persuasive", "descriptive", "expository"]).optional(),
    rubric: z.object({
      name: z.string().min(1).max(120),
      criteria: z
        .array(
          z.object({
            id: z.string().regex(/^[a-z][a-z0-9_]*$/),
            label: z.string().min(1).max(80),
            score: z.number().int().min(0),
            max: z.number().int().min(1),
          }),
        )
        .min(1)
        .max(12),
    }),
    /** The total as reported by the tutoring; must equal the sum of the criteria. */
    total: z.number().int().min(0),
    max: z.number().int().min(1),
    /** Weaknesses named in the feedback, in the tutoring's own words. */
    weaknesses: z.array(z.string().min(1).max(200)).max(12),
    feedback: z.string().min(1).max(1200).optional(),
  })
  .superRefine((w, ctx) => {
    if (w.rubric.criteria.some((c) => c.score > c.max)) {
      ctx.addIssue({ code: "custom", message: "A criterion score cannot exceed its maximum.", path: ["rubric"] });
    }
    const sum = w.rubric.criteria.reduce((n, c) => n + c.score, 0);
    const max = w.rubric.criteria.reduce((n, c) => n + c.max, 0);
    if (sum !== w.total || max !== w.max) {
      ctx.addIssue({
        code: "custom",
        message: `Criteria add up to ${sum}/${max} but the reported total is ${w.total}/${w.max}.`,
        path: ["total"],
      });
    }
  });

const daySchema = z
  .object({
    day: z.number().int().min(1).max(999),
    /** Which sitting of the day: a day can have a main session and an extra one (e.g. an evening challenge). */
    part: z.string().regex(/^[a-z][a-z0-9_-]*$/).default("main"),
    date: isoDate.nullable(),
    source: z.enum(["chatgpt", "tutor", "parent"]),
    status: z.enum(["completed_results_pending", "recorded"]),
    subjectsCovered: z.array(subjectSchema),
    scores: z.array(scoreSchema),
    strengths: z.array(focusSchema),
    weaknesses: z.array(focusSchema),
    writing: z.array(writingSchema).default([]),
    notes: z.string().max(1200).optional(),
  })
  .superRefine((day, ctx) => {
    if (day.status === "completed_results_pending") {
      const hasResults =
        day.scores.length > 0 || day.strengths.length > 0 || day.weaknesses.length > 0 || day.writing.length > 0;
      if (hasResults) {
        ctx.addIssue({
          code: "custom",
          message: "A day with results must have status 'recorded'.",
          path: ["status"],
        });
      }
    }
  });

export const learningHistorySchema = z
  .object({
    schemaVersion: z.literal(1),
    studentLabel: z.string().min(1),
    note: z.string().optional(),
    days: z.array(daySchema),
  })
  .superRefine((history, ctx) => {
    const seen = new Set<string>();
    history.days.forEach((d, index) => {
      const key = `${d.day}:${d.part}`;
      if (seen.has(key)) ctx.addIssue({ code: "custom", message: `Duplicate day ${d.day} (${d.part})`, path: ["days", index] });
      seen.add(key);
    });
  });

export type LearningHistory = z.infer<typeof learningHistorySchema>;
export type LearningHistoryDay = LearningHistory["days"][number];

export interface HistorySignals {
  /** Highest day number recorded as completed outside the portal (0 when none). */
  readonly lastCompletedDay: number;
  /** Days counted as complete but with no results supplied yet. */
  readonly daysAwaitingResults: readonly number[];
  readonly subjectAccuracy: Readonly<Partial<Record<DailySubject, { correct: number; total: number }>>>;
  /** Scores reported as one total across several subjects (never split by subject). */
  readonly mixedAccuracy: { readonly correct: number; readonly total: number };
  readonly weaknesses: readonly HistoryFocus[];
  readonly strengths: readonly HistoryFocus[];
  readonly writing: readonly (LearningHistoryDay["writing"][number] & { readonly day: number })[];
  /** Writing weaknesses named by the tutoring, most recent first, without duplicates. */
  readonly writingWeaknesses: readonly string[];
}

export interface HistoryFocus {
  readonly subject: DailySubject;
  readonly skill?: string;
  readonly topic?: string;
  readonly note?: string;
  readonly day: number;
}

export const EMPTY_HISTORY_SIGNALS: HistorySignals = {
  lastCompletedDay: 0,
  daysAwaitingResults: [],
  subjectAccuracy: {},
  mixedAccuracy: { correct: 0, total: 0 },
  weaknesses: [],
  strengths: [],
  writing: [],
  writingWeaknesses: [],
};

export function summariseHistory(history: LearningHistory | null): HistorySignals {
  if (!history || history.days.length === 0) return EMPTY_HISTORY_SIGNALS;
  const subjectAccuracy: Partial<Record<DailySubject, { correct: number; total: number }>> = {};
  const mixed = { correct: 0, total: 0 };
  for (const day of history.days) {
    for (const score of day.scores) {
      if (score.subject === "mixed") {
        mixed.correct += score.correct;
        mixed.total += score.total;
        continue;
      }
      const current = subjectAccuracy[score.subject] ?? { correct: 0, total: 0 };
      subjectAccuracy[score.subject] = {
        correct: current.correct + score.correct,
        total: current.total + score.total,
      };
    }
  }
  // Most recent sitting first, so the freshest weaknesses drive revision.
  const recentFirst = [...history.days].sort((a, b) => b.day - a.day || b.part.localeCompare(a.part));
  const completeDays = [...new Set(history.days.map((d) => d.day))];
  const pendingDays = completeDays
    .filter((day) => history.days.filter((d) => d.day === day).every((d) => d.status === "completed_results_pending"))
    .sort((a, b) => a - b);
  const writingWeaknesses: string[] = [];
  for (const day of recentFirst) {
    for (const w of day.writing) for (const t of w.weaknesses) if (!writingWeaknesses.includes(t)) writingWeaknesses.push(t);
  }
  return {
    lastCompletedDay: Math.max(...history.days.map((d) => d.day)),
    daysAwaitingResults: pendingDays,
    subjectAccuracy,
    mixedAccuracy: mixed,
    weaknesses: recentFirst.flatMap((d) => d.weaknesses.map((w) => ({ ...w, day: d.day }))),
    strengths: recentFirst.flatMap((d) => d.strengths.map((w) => ({ ...w, day: d.day }))),
    writing: [...history.days]
      .sort((a, b) => a.day - b.day)
      .flatMap((d) => d.writing.map((w) => ({ ...w, day: d.day }))),
    writingWeaknesses,
  };
}
