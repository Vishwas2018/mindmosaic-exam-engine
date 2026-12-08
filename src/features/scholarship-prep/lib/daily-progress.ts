import { z } from "zod";

import type { DailyPlan } from "./daily-session";

/**
 * The daily session's progress, autosaved in this browser after every action so a reload, a closed tab
 * or "Save & exit" resumes at the same step with the same questions. The plan is frozen here on first
 * load: rebuilding it after a step is saved would pick different questions mid-session. Attempts are
 * saved on the server step by step (with the day and step), so the record of what was done never
 * depends on this store.
 */

export const DAILY_PROGRESS_VERSION = 1;

export function dailyProgressStorageKey(userId: string): string {
  return `mindmosaic:vihaan:daily:v${DAILY_PROGRESS_VERSION}:${userId}`;
}

const feedbackSchema = z.object({
  correct: z.boolean(),
  correctOptionId: z.string(),
  explanation: z.string(),
  workedSolution: z.array(z.string()),
});
export type QuestionFeedback = z.infer<typeof feedbackSchema>;

const practiceBlockSchema = z.object({
  /** Questions shown so far, in order (for guided practice, chosen adaptively one at a time). */
  order: z.array(z.string()),
  answers: z.record(z.string(), z.string()),
  feedback: z.record(z.string(), feedbackSchema),
  level: z.enum(["easy", "medium", "challenging"]).optional(),
  startedAt: z.number().int().positive().optional(),
  saveStatus: z.enum(["idle", "saved", "error"]),
  done: z.boolean(),
});
export type PracticeBlockState = z.infer<typeof practiceBlockSchema>;

const stepResultSchema = z.object({
  correct: z.number().int().min(0),
  total: z.number().int().min(0),
  missedTopics: z.array(z.string()),
});

const progressSchema = z.object({
  version: z.literal(DAILY_PROGRESS_VERSION),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  day: z.number().int().min(1),
  plan: z.custom<DailyPlan>(
    (value) =>
      typeof value === "object" &&
      value !== null &&
      (value as DailyPlan).version === 1 &&
      Array.isArray((value as DailyPlan).steps) &&
      typeof (value as DailyPlan).day === "number",
  ),
  stepIndex: z.number().int().min(0),
  lessonStepsShown: z.record(z.string(), z.number().int().min(0)),
  revision: practiceBlockSchema,
  guided: practiceBlockSchema,
  timed: z.object({
    questionIds: z.array(z.string()),
    result: stepResultSchema.nullable(),
  }),
  writing: z.object({
    phase: z.enum(["plan", "write", "feedback"]),
    plan: z.record(z.string(), z.string().max(2000)),
    planStartedAt: z.number().int().positive().optional(),
    responseText: z.string().max(20000).nullable(),
    selfAssessment: z.record(z.string(), z.number().int().min(1).max(5)),
  }),
  completedAt: z.number().int().positive().nullable(),
});
export type DailyProgress = z.infer<typeof progressSchema>;

export function emptyPracticeBlock(): PracticeBlockState {
  return { order: [], answers: {}, feedback: {}, saveStatus: "idle", done: false };
}

export function newDailyProgress(plan: DailyPlan): DailyProgress {
  return {
    version: DAILY_PROGRESS_VERSION,
    date: plan.date,
    day: plan.day,
    plan,
    stepIndex: 0,
    lessonStepsShown: {},
    revision: { ...emptyPracticeBlock(), order: [...plan.revision.questionIds] },
    guided: { ...emptyPracticeBlock(), level: plan.guided.startLevel },
    timed: { questionIds: [], result: null },
    writing: { phase: "plan", plan: {}, responseText: null, selfAssessment: {} },
    completedAt: null,
  };
}

type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;

function browserStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Today's saved progress, if it is for this date and day. Progress from an earlier date, or for a
 * different day number than the server resolved, is ignored (and cleared once unreadable).
 */
export function readDailyProgress(
  key: string,
  expected: { readonly date: string; readonly day: number },
  storage: Storage | null = browserStorage(),
): DailyProgress | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = progressSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) {
      storage.removeItem(key);
      return null;
    }
    if (parsed.data.date !== expected.date || parsed.data.day !== expected.day) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

export function writeDailyProgress(key: string, progress: DailyProgress, storage: Storage | null = browserStorage()): boolean {
  if (!storage) return false;
  try {
    storage.setItem(key, JSON.stringify(progress));
    return true;
  } catch {
    return false;
  }
}
