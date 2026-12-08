import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/config", () => ({ isSupabaseConfigured: true }));
vi.mock("@/features/auth/require-origin", () => ({ checkOrigin: () => ({ ok: true }) }));

const ALLOWED_ID = "vihaan-route-test-student";

vi.mock("@/features/scholarship-prep/lib/vihaan-scholarship-prep", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/scholarship-prep/lib/vihaan-scholarship-prep")>();
  return {
    ...actual,
    isVihaanScholarshipPrepEnabledFor: (userId: string | null | undefined) => userId === ALLOWED_ID,
  };
});

const mockGetUser = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: mockGetUser },
    from: (table: string) => {
      if (table !== "profiles") throw new Error(`unexpected table: ${table}`);
      return { select: () => ({ eq: () => ({ single: async () => ({ data: { role: "student" } }) }) }) };
    },
  })),
}));

const mockCreateSession = vi.fn();
const mockRecordAttempt = vi.fn();
vi.mock("@/server/exam-write/legacy-exam-writes", () => ({
  createLegacyExamSession: (...args: unknown[]) => mockCreateSession(...args),
  recordLegacyExamAttempt: (...args: unknown[]) => mockRecordAttempt(...args),
}));

vi.mock("@/server/writing/service", () => ({
  startWritingAttempt: vi.fn(async () => ({ ok: true, value: { id: "w-1" } })),
  submitWritingAttempt: vi.fn(async () => ({ ok: true, value: { id: "w-1" } })),
}));

import { POST } from "@/app/api/student/vihaan/attempt/route";
import { isVihaanAttemptScoredResponse } from "@/features/scholarship-prep/lib/attempt-contract";
import { getVerifiedVihaanAllPublishedQuestions } from "@/features/scholarship-prep/content/questions/vihaan-pilot-questions";

const bank = getVerifiedVihaanAllPublishedQuestions();
const mcq = bank.filter((q) => q.answerKey.kind === "single_option").slice(0, 2);

function correctOption(question: (typeof bank)[number]): string {
  if (question.answerKey.kind !== "single_option") throw new Error("fixture must be single_option");
  return question.answerKey.optionId;
}

function request(body: unknown) {
  return new Request("http://127.0.0.1/api/student/vihaan/attempt", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://127.0.0.1" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/student/vihaan/attempt — server-side scoring and post-submit review", () => {
  beforeEach(() => {
    mockGetUser.mockReset().mockResolvedValue({ data: { user: { id: ALLOWED_ID } } });
    mockCreateSession.mockReset().mockResolvedValue({ sessionId: "s-1", error: null });
    mockRecordAttempt.mockReset().mockResolvedValue({ attemptId: "a-1", error: null });
  });

  it("scores on the server and returns review material for exactly the submitted questions", async () => {
    expect(mcq).toHaveLength(2);
    const response = await POST(
      request({
        questionIds: mcq.map((q) => q.id),
        subject: "numeracy",
        mode: "practice",
        responses: { [mcq[0]!.id]: correctOption(mcq[0]!) },
      }),
    );
    expect(response.status).toBe(200);
    const body: unknown = await response.json();
    expect(isVihaanAttemptScoredResponse(body)).toBe(true);
    if (!isVihaanAttemptScoredResponse(body)) return;

    expect(body.persisted).toBe(true);
    expect(body.result.correctCount).toBe(1);
    expect(body.result.totalQuestions).toBe(2);
    expect(body.review.questions.map((q) => q.id)).toEqual(mcq.map((q) => q.id));
    expect(body.review.questions.every((q) => "answerKey" in q)).toBe(true);
    expect(Object.keys(body.review.solutionsById).sort()).toEqual(mcq.map((q) => q.id).sort());
  });

  it("still returns the scored result and review when saving fails, flagged persisted:false", async () => {
    mockCreateSession.mockResolvedValue({
      sessionId: null,
      error: { code: "not_configured", message: "Exam writes are not configured." },
    });
    const response = await POST(
      request({ questionIds: [mcq[0]!.id], subject: "numeracy", responses: {} }),
    );
    expect(response.status).toBe(500);
    const body: unknown = await response.json();
    expect(isVihaanAttemptScoredResponse(body)).toBe(true);
    if (!isVihaanAttemptScoredResponse(body)) return;
    expect(body.persisted).toBe(false);
    expect(body.error).toBe("Exam writes are not configured.");
    expect(body.result.totalQuestions).toBe(1);
    expect(body.review.questions).toHaveLength(1);
  });

  it("records a timer-expired submission as such", async () => {
    const response = await POST(
      request({
        questionIds: [mcq[0]!.id],
        subject: "numeracy",
        submissionReason: "timer_expired",
        responses: {},
      }),
    );
    const body: unknown = await response.json();
    expect(isVihaanAttemptScoredResponse(body) && body.result.submissionReason).toBe("timer_expired");
  });

  it("records which daily-session day and step an attempt belongs to", async () => {
    const response = await POST(
      request({
        questionIds: [mcq[0]!.id],
        subject: "numeracy",
        mode: "practice",
        responses: {},
        daily: { day: 4, date: "2026-12-09", step: "guided" },
      }),
    );
    expect(response.status).toBe(200);
    const config = (mockCreateSession.mock.calls[0]![0] as { config: Record<string, unknown> }).config;
    expect(config.daily).toEqual({ day: 4, date: "2026-12-09", step: "guided" });

    const invalid = await POST(
      request({ questionIds: [mcq[0]!.id], responses: {}, daily: { day: 4, date: "9/12/2026", step: "guided" } }),
    );
    expect(invalid.status).toBe(400);
  });

  it("reveals nothing to an unauthenticated or non-allowlisted caller", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } });
    const anon = await POST(request({ questionIds: [mcq[0]!.id], responses: {} }));
    expect(anon.status).toBe(401);
    expect(JSON.stringify(await anon.json())).not.toMatch(/answerKey|review/);

    mockGetUser.mockResolvedValue({ data: { user: { id: "someone-else" } } });
    const other = await POST(request({ questionIds: [mcq[0]!.id], responses: {} }));
    expect(other.status).toBe(403);
    expect(JSON.stringify(await other.json())).not.toMatch(/answerKey|review/);
    expect(mockCreateSession).not.toHaveBeenCalled();
  });

  it("rejects ids outside the approved bank before scoring", async () => {
    const response = await POST(request({ questionIds: ["not-a-real-id"], responses: {} }));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: "invalid_question_id" });
  });
});
