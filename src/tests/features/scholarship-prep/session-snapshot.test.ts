import { describe, expect, it } from "vitest";

import {
  clearVihaanSnapshot,
  countAnsweredInSnapshot,
  parseVihaanSnapshot,
  readVihaanSnapshot,
  snapshotMatchesQuestions,
  snapshotRemainingSeconds,
  vihaanSnapshotStorageKey,
  VIHAAN_SNAPSHOT_MAX_AGE_MS,
  VIHAAN_SNAPSHOT_VERSION,
  writeVihaanSnapshot,
  type SnapshotStorage,
  type VihaanSessionSnapshot,
} from "@/features/scholarship-prep/lib/session-snapshot";

function memoryStorage(): SnapshotStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

const NOW = 1_800_000_000_000;

function snapshot(overrides: Partial<VihaanSessionSnapshot> = {}): VihaanSessionSnapshot {
  return {
    version: VIHAAN_SNAPSHOT_VERSION,
    sessionKey: "sectional-numeracy-1",
    title: "Timed Sectional Test — numeracy",
    subject: "numeracy",
    attemptMode: "sectional",
    durationMinutes: 15,
    questionIds: ["vihaan-e500-m001", "vihaan-e500-m002", "vihaan-e500-m003"],
    responses: { "vihaan-e500-m001": "b" },
    currentIndex: 1,
    startedAt: NOW - 60_000,
    savedAt: NOW - 1_000,
    ...overrides,
  };
}

describe("Vihaan session snapshot (autosave/resume)", () => {
  it("scopes storage keys per account and per surface so siblings on one browser never share work", () => {
    const a = vihaanSnapshotStorageKey("student-a", "dashboard");
    expect(a).not.toBe(vihaanSnapshotStorageKey("student-b", "dashboard"));
    expect(a).not.toBe(vihaanSnapshotStorageKey("student-a", "diagnostic"));
  });

  it("round-trips a snapshot through storage", () => {
    const storage = memoryStorage();
    expect(writeVihaanSnapshot("k", snapshot(), storage)).toBe(true);
    expect(readVihaanSnapshot("k", { storage, now: NOW })).toEqual(snapshot());
  });

  it("stores only question ids and the student's own responses, never answer keys or explanations", () => {
    const storage = memoryStorage();
    writeVihaanSnapshot("k", snapshot(), storage);
    const raw = storage.data.get("k")!;
    expect(raw).not.toMatch(/answerKey|explanation|workedSolution|correctOptionId/);
  });

  it("rejects malformed, inconsistent or foreign-version snapshots and clears unreadable ones", () => {
    expect(parseVihaanSnapshot(null)).toBeNull();
    expect(parseVihaanSnapshot({ ...snapshot(), version: 99 })).toBeNull();
    expect(parseVihaanSnapshot({ ...snapshot(), currentIndex: 3 })).toBeNull();
    expect(parseVihaanSnapshot({ ...snapshot(), questionIds: ["a", "a"] })).toBeNull();
    expect(parseVihaanSnapshot({ ...snapshot(), attemptMode: "exam" })).toBeNull();

    const storage = memoryStorage();
    storage.data.set("k", "{not json");
    expect(readVihaanSnapshot("k", { storage, now: NOW })).toBeNull();
    expect(storage.data.has("k")).toBe(false);
  });

  it("drops snapshots older than the maximum age instead of offering a stale resume", () => {
    const storage = memoryStorage();
    writeVihaanSnapshot("k", snapshot({ savedAt: NOW - VIHAAN_SNAPSHOT_MAX_AGE_MS - 1 }), storage);
    expect(readVihaanSnapshot("k", { storage, now: NOW })).toBeNull();
    expect(storage.data.has("k")).toBe(false);
  });

  it("degrades to no autosave when storage is unavailable or throws", () => {
    const throwing: SnapshotStorage = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: () => {
        throw new Error("denied");
      },
    };
    expect(writeVihaanSnapshot("k", snapshot(), throwing)).toBe(false);
    expect(readVihaanSnapshot("k", { storage: throwing, now: NOW })).toBeNull();
    expect(() => clearVihaanSnapshot("k", throwing)).not.toThrow();
    expect(writeVihaanSnapshot("k", snapshot(), null)).toBe(false);
    expect(readVihaanSnapshot("k", { storage: null, now: NOW })).toBeNull();
  });

  it("matches only the exact ordered question set", () => {
    const s = snapshot();
    expect(snapshotMatchesQuestions(s, s.questionIds)).toBe(true);
    expect(snapshotMatchesQuestions(s, [...s.questionIds].reverse())).toBe(false);
    expect(snapshotMatchesQuestions(s, s.questionIds.slice(0, 2))).toBe(false);
  });

  it("keeps the timer running from the original start and never goes negative", () => {
    expect(snapshotRemainingSeconds(snapshot(), NOW)).toBe(15 * 60 - 60);
    expect(snapshotRemainingSeconds(snapshot({ startedAt: NOW - 16 * 60_000 }), NOW)).toBe(0);
    expect(snapshotRemainingSeconds(snapshot({ durationMinutes: undefined }), NOW)).toBeNull();
  });

  it("counts only real answers", () => {
    expect(
      countAnsweredInSnapshot({
        responses: { a: "b", b: "", c: "   ", d: [], e: ["x"], f: {}, g: { k: 1 }, h: null, i: 4 },
      }),
    ).toBe(4);
  });
});
