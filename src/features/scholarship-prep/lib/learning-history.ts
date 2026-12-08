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
    subject: subjectSchema,
    /** Bank skill id (e.g. scholarship.rc-factual-inference) when the result was for one skill. */
    skill: z.string().min(1).optional(),
    topic: z.string().min(1).optional(),
    correct: z.number().int().min(0),
    total: z.number().int().min(1),
  })
  .refine((s) => s.correct <= s.total, { message: "correct cannot exceed total" });

const focusSchema = z.object({
  subject: subjectSchema,
  skill: z.string().min(1).optional(),
  topic: z.string().min(1).optional(),
  note: z.string().min(1).max(400).optional(),
});

const writingSchema = z.object({
  genre: z.enum(["narrative", "persuasive", "descriptive", "expository"]),
  /** Scores on the scholarship-written-expression rubric (1–5 per criterion), only if actually marked. */
  rubricScores: z
    .record(
      z.enum(["punctuation", "creativity", "construction", "grammar", "spelling", "relevance"]),
      z.number().int().min(1).max(5),
    )
    .optional(),
  feedback: z.string().min(1).max(1200).optional(),
});

const daySchema = z
  .object({
    day: z.number().int().min(1).max(999),
    date: isoDate.nullable(),
    source: z.enum(["chatgpt", "tutor", "parent"]),
    status: z.enum(["completed_results_pending", "recorded"]),
    subjectsCovered: z.array(subjectSchema),
    scores: z.array(scoreSchema),
    strengths: z.array(focusSchema),
    weaknesses: z.array(focusSchema),
    writing: writingSchema.nullable(),
    notes: z.string().max(1200).optional(),
  })
  .superRefine((day, ctx) => {
    if (day.status === "completed_results_pending") {
      const hasResults =
        day.scores.length > 0 || day.strengths.length > 0 || day.weaknesses.length > 0 || day.writing !== null;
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
    const seen = new Set<number>();
    history.days.forEach((d, index) => {
      if (seen.has(d.day)) ctx.addIssue({ code: "custom", message: `Duplicate day ${d.day}`, path: ["days", index] });
      seen.add(d.day);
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
  readonly weaknesses: readonly { subject: DailySubject; skill?: string; topic?: string; note?: string }[];
  readonly strengths: readonly { subject: DailySubject; skill?: string; topic?: string; note?: string }[];
  readonly writing: readonly NonNullable<LearningHistoryDay["writing"]>[];
}

export const EMPTY_HISTORY_SIGNALS: HistorySignals = {
  lastCompletedDay: 0,
  daysAwaitingResults: [],
  subjectAccuracy: {},
  weaknesses: [],
  strengths: [],
  writing: [],
};

export function summariseHistory(history: LearningHistory | null): HistorySignals {
  if (!history || history.days.length === 0) return EMPTY_HISTORY_SIGNALS;
  const subjectAccuracy: Partial<Record<DailySubject, { correct: number; total: number }>> = {};
  for (const day of history.days) {
    for (const score of day.scores) {
      const current = subjectAccuracy[score.subject] ?? { correct: 0, total: 0 };
      subjectAccuracy[score.subject] = {
        correct: current.correct + score.correct,
        total: current.total + score.total,
      };
    }
  }
  const sorted = [...history.days].sort((a, b) => a.day - b.day);
  return {
    lastCompletedDay: Math.max(...history.days.map((d) => d.day)),
    daysAwaitingResults: sorted.filter((d) => d.status === "completed_results_pending").map((d) => d.day),
    subjectAccuracy,
    // Most recent first, so the freshest weaknesses drive revision.
    weaknesses: [...sorted].reverse().flatMap((d) => d.weaknesses),
    strengths: [...sorted].reverse().flatMap((d) => d.strengths),
    writing: sorted.flatMap((d) => (d.writing ? [d.writing] : [])),
  };
}
