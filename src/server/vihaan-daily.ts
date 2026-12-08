import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import historyJson from "@/features/scholarship-prep/content/vihaan-learning-history.json";
import {
  DAILY_RECORDED_STEPS,
  DAILY_TIME_ZONE,
  focusForDay,
  localDateIn,
  resolveDailyDay,
  subjectStandings,
  type DailyRecordedStep,
  type PortalDailyRecord,
} from "@/features/scholarship-prep/lib/daily-session";
import {
  learningHistorySchema,
  summariseHistory,
  type DailySubject,
  type HistorySignals,
  type LearningHistory,
} from "@/features/scholarship-prep/lib/learning-history";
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
    const daily = config.daily as { day?: unknown; date?: unknown; step?: unknown } | undefined;
    if (
      daily &&
      typeof daily.day === "number" &&
      Number.isInteger(daily.day) &&
      typeof daily.date === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(daily.date) &&
      typeof daily.step === "string" &&
      RECORDED_STEPS.has(daily.step)
    ) {
      records.push({ day: daily.day, date: daily.date, step: daily.step as DailyRecordedStep });
    }
  }
  return records;
}

export interface VihaanToday {
  readonly date: string;
  readonly day: number;
  readonly continuing: boolean;
  readonly stepsDoneToday: readonly DailyRecordedStep[];
  readonly history: HistorySignals;
  readonly focusSubject: DailySubject;
  readonly weakestSubject: DailySubject | undefined;
  /** Plain-language note about history still to be added, or null. */
  readonly historyNotice: string | null;
}

/** Which day today's session is, and what it focuses on, for the dashboard and the session page. */
export async function resolveVihaanToday(
  supabase: SupabaseClient,
  studentId: string,
  outcomes: readonly RecordedOutcome[],
  options: { readonly includeSyntheticE2e?: boolean; readonly now?: Date } = {},
): Promise<VihaanToday> {
  const history = summariseHistory(getVihaanLearningHistory());
  const records = await loadVihaanDailyRecords(supabase, studentId, options);
  const date = localDateIn(DAILY_TIME_ZONE, options.now);
  const resolved = resolveDailyDay({ historyLastDay: history.lastCompletedDay, portalRecords: records, today: date });
  const withEvidence = subjectStandings(outcomes, history).filter((s) => s.accuracy !== null);
  const weakestSubject = withEvidence.length
    ? [...withEvidence].sort((a, b) => a.accuracy! - b.accuracy!)[0]!.subject
    : undefined;
  const pending = history.daysAwaitingResults;
  return {
    date,
    ...resolved,
    history,
    focusSubject: focusForDay(resolved.day, weakestSubject),
    weakestSubject,
    historyNotice:
      pending.length > 0
        ? `Day${pending.length > 1 ? "s" : ""} ${pending.join(", ")} were completed with your tutor before MindMosaic. Their results are still to be added, so today's plan uses what MindMosaic has recorded so far.`
        : null,
  };
}
