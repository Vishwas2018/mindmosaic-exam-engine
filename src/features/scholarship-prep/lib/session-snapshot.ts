import { z } from "zod";

/**
 * Autosave for an in-progress Vihaan practice session.
 *
 * The runner keeps the student's answers in React state only, so a refresh, a
 * sleeping tablet or a mis-tap on "Exit" used to throw away a whole timed drill.
 * A snapshot of the session (question ids, responses, position and start time,
 * never an answer key) is written to localStorage on every change and read
 * back on the next visit, where the dashboard offers to resume it.
 *
 * The snapshot holds only what the student typed or picked. Keys are per
 * account so two children sharing a browser never see each other's work.
 */

export const VIHAAN_SNAPSHOT_VERSION = 1;

export const VIHAAN_ATTEMPT_MODES = ["diagnostic", "practice", "sectional", "mock", "writing"] as const;
export type VihaanAttemptMode = (typeof VIHAAN_ATTEMPT_MODES)[number];

const snapshotSchema = z.object({
  version: z.literal(VIHAAN_SNAPSHOT_VERSION),
  sessionKey: z.string().min(1).max(200),
  title: z.string().min(1).max(200),
  subject: z.string().min(1).max(60),
  attemptMode: z.enum(VIHAAN_ATTEMPT_MODES),
  durationMinutes: z.number().int().positive().max(600).optional(),
  questionIds: z.array(z.string().min(1)).min(1).max(200),
  responses: z.record(z.string(), z.unknown()),
  currentIndex: z.number().int().min(0),
  startedAt: z.number().int().positive(),
  savedAt: z.number().int().positive(),
});

export type VihaanSessionSnapshot = z.infer<typeof snapshotSchema>;

/** Abandoned snapshots older than this are ignored and cleared rather than offered for resume. */
export const VIHAAN_SNAPSHOT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export type SnapshotStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function vihaanSnapshotStorageKey(userId: string, scope: "dashboard" | "diagnostic" | "daily-timed" | "daily-writing"): string {
  return `mindmosaic:vihaan:session:v${VIHAAN_SNAPSHOT_VERSION}:${scope}:${userId}`;
}

function defaultStorage(): SnapshotStorage | null {
  try {
    return typeof window !== "undefined" && window.localStorage ? window.localStorage : null;
  } catch {
    // Access to localStorage throws in some privacy modes; autosave then degrades to off.
    return null;
  }
}

export function parseVihaanSnapshot(raw: unknown): VihaanSessionSnapshot | null {
  const parsed = snapshotSchema.safeParse(raw);
  if (!parsed.success) return null;
  const snapshot = parsed.data;
  if (snapshot.currentIndex >= snapshot.questionIds.length) return null;
  if (new Set(snapshot.questionIds).size !== snapshot.questionIds.length) return null;
  return snapshot;
}

export function readVihaanSnapshot(
  key: string,
  options: { storage?: SnapshotStorage | null; now?: number } = {},
): VihaanSessionSnapshot | null {
  const storage = options.storage === undefined ? defaultStorage() : options.storage;
  if (!storage) return null;
  let raw: string | null;
  try {
    raw = storage.getItem(key);
  } catch {
    return null;
  }
  if (!raw) return null;
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    clearVihaanSnapshot(key, storage);
    return null;
  }
  const snapshot = parseVihaanSnapshot(json);
  const now = options.now ?? Date.now();
  if (!snapshot || now - snapshot.savedAt > VIHAAN_SNAPSHOT_MAX_AGE_MS) {
    clearVihaanSnapshot(key, storage);
    return null;
  }
  return snapshot;
}

export function writeVihaanSnapshot(
  key: string,
  snapshot: VihaanSessionSnapshot,
  storage: SnapshotStorage | null = defaultStorage(),
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(key, JSON.stringify(snapshot));
    return true;
  } catch {
    // Quota exceeded or storage disabled: the session still works, it just cannot be resumed.
    return false;
  }
}

export function clearVihaanSnapshot(key: string, storage: SnapshotStorage | null = defaultStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(key);
  } catch {
    /* nothing to clear */
  }
}

/** True when the snapshot belongs to exactly this ordered question set. */
export function snapshotMatchesQuestions(
  snapshot: VihaanSessionSnapshot,
  questionIds: readonly string[],
): boolean {
  return (
    snapshot.questionIds.length === questionIds.length &&
    snapshot.questionIds.every((id, index) => id === questionIds[index])
  );
}

/**
 * Seconds left on a timed snapshot, measured from its original start, so time spent
 * away still counts (as it would in a real sitting). Null for untimed sessions.
 */
export function snapshotRemainingSeconds(
  snapshot: Pick<VihaanSessionSnapshot, "durationMinutes" | "startedAt">,
  now: number = Date.now(),
): number | null {
  if (!snapshot.durationMinutes) return null;
  const elapsed = Math.floor((now - snapshot.startedAt) / 1000);
  return Math.max(0, snapshot.durationMinutes * 60 - elapsed);
}

/** Counts answered items for the resume prompt; an empty string or empty array is not an answer. */
export function countAnsweredInSnapshot(snapshot: Pick<VihaanSessionSnapshot, "responses">): number {
  return Object.values(snapshot.responses).filter((value) => {
    if (value === undefined || value === null) return false;
    if (typeof value === "string") return value.trim().length > 0;
    if (Array.isArray(value)) return value.length > 0;
    if (typeof value === "object") return Object.keys(value).length > 0;
    return true;
  }).length;
}
