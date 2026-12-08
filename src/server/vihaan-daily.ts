import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import historyJson from "@/features/scholarship-prep/content/vihaan-learning-history.json";
import {
  DAILY_RECORDED_STEPS,
  DAILY_TIME_ZONE,
  buildDailyPlan,
  dailyPlanSchema,
  localDateIn,
  resolveDailyDay,
  type DailyPlan,
  type DailyRecordedStep,
  type PortalDailyRecord,
  type ResolvedDay,
} from "@/features/scholarship-prep/lib/daily-session";
import {
  learningHistorySchema,
  summariseHistory,
  type DailySubject,
  type HistorySignals,
  type LearningHistory,
} from "@/features/scholarship-prep/lib/learning-history";
import type { PracticeSelectable } from "@/features/scholarship-prep/lib/practice";
import type { RecordedOutcome } from "@/features/scholarship-prep/lib/practice";

/**
 * The learning history recorded from Vihaan's earlier tutoring. Validated on every read: a malformed
 * file yields null (no history) rather than a guessed one.
 */
export function getVihaanLearningHistory(): LearningHistory | null {
  const parsed = learningHistorySchema.safeParse(historyJson);
  return parsed.success ? parsed.data : null;
}

const RECORDED_STEPS: ReadonlySet<string> = new Set(DAILY_RECORDED_STEPS);

/**
 * Daily-session steps the student has saved, read from his own exam sessions (RLS: a student reads
 * only his own). Synthetic E2E sessions are left out unless asked for.
 */
export async function loadVihaanDailyRecords(
  supabase: SupabaseClient,
  studentId: string,
  options: { readonly includeSyntheticE2e?: boolean } = {},
): Promise<PortalDailyRecord[]> {
  const { data, error } = await supabase
    .from("exam_sessions")
    .select("config")
    .eq("student_id", studentId)
    .not("config->daily", "is", null)
    .order("created_at", { ascending: false })
    .limit(500);
  if (error || !data) return [];
  const records: PortalDailyRecord[] = [];
  for (const row of data as { config: unknown }[]) {
    const config = row.config as { daily?: unknown; isSyntheticE2e?: unknown } | null;
    if (!config || (config.isSyntheticE2e === true && !options.includeSyntheticE2e)) continue;
    const raw = config.daily as Record<string, unknown> | undefined;
    if (
      raw &&
      typeof raw.day === "number" &&
      Number.isInteger(raw.day) &&
      typeof raw.date === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(raw.date) &&
      typeof raw.step === "string" &&
      RECORDED_STEPS.has(raw.step)
    ) {
      const planned = Array.isArray(raw.planned)
        ? (raw.planned.filter((p) => typeof p === "string" && RECORDED_STEPS.has(p)) as DailyRecordedStep[])
        : undefined;
      const plan = dailyPlanSchema.safeParse(raw.plan);
      records.push({
        day: raw.day,
        date: raw.date,
        step: raw.step as DailyRecordedStep,
        ...(planned && planned.length > 0 ? { planned } : {}),
        ...(typeof raw.lessonId === "string" ? { lessonId: raw.lessonId } : {}),
        ...(plan.success ? { plan: plan.data } : {}),
      });
    }
  }
  return records;
}

export interface VihaanToday extends ResolvedDay {
  readonly date: string;
  readonly history: HistorySignals;
  /** Today's plan: the one saved with an earlier step if it is still valid, otherwise freshly built. */
  readonly plan: DailyPlan;
  readonly focusSubject: DailySubject;
  /** Plain-language note about history still to be added, or null. */
  readonly historyNotice: string | null;
}

/**
 * Which day today's session is and its plan, for the dashboard and the session page. A plan saved with
 * an earlier step is reused (same questions on any device) provided every question is still in the bank.
 */
export async function resolveVihaanToday<Q extends PracticeSelectable & { readonly prompt?: string }>(
  supabase: SupabaseClient,
  studentId: string,
  bank: readonly Q[],
  outcomes: readonly RecordedOutcome[],
  options: { readonly includeSyntheticE2e?: boolean; readonly now?: Date } = {},
): Promise<VihaanToday> {
  const history = summariseHistory(getVihaanLearningHistory());
  const records = await loadVihaanDailyRecords(supabase, studentId, options);
  const date = localDateIn(DAILY_TIME_ZONE, options.now);
  const resolved = resolveDailyDay({ historyLastDay: history.lastCompletedDay, portalRecords: records, today: date });
  const ids = new Set(bank.map((q) => q.id));
  const stored = resolved.storedPlan;
  const storedUsable =
    stored !== null &&
    stored.day === resolved.day &&
    [...stored.revision.questionIds, ...stored.guided.poolIds, ...stored.timed.poolIds].every((id) => ids.has(id));
  // What earlier days did, from the plans saved with them: avoids repeating a subject back to back.
  const earlier = records
    .filter((r) => r.plan && r.day < resolved.day)
    .sort((a, b) => b.day - a.day)[0]?.plan;
  const plan = storedUsable
    ? stored
    : buildDailyPlan({
        bank,
        outcomes,
        history,
        day: resolved.day,
        date: resolved.storedPlan?.date ?? date,
        seed: studentId,
        lessonsTaught: resolved.lessonsTaught,
        ...(earlier ? { previousFocus: earlier.focusSubject, previousWritingGenre: earlier.writing.genre } : {}),
      });
  const pending = history.daysAwaitingResults;
  return {
    ...resolved,
    date,
    history,
    plan,
    focusSubject: plan.focusSubject,
    historyNotice:
      pending.length > 0
        ? `Day${pending.length > 1 ? "s" : ""} ${pending.join(", ")} ${pending.length > 1 ? "were" : "was"} completed with your tutor before MindMosaic. Their results are still to be added, so today's plan uses what MindMosaic has recorded so far.`
        : null,
  };
}
