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

import { POST } from "@/app/api/student/vihaan/check/route";
import { getVerifiedVihaanAllPublishedQuestions } from "@/features/scholarship-prep/content/questions/vihaan-pilot-questions";

const bank = getVerifiedVihaanAllPublishedQuestions();
const mcq = bank.find((q) => q.answerKey.kind === "single_option")!;
const essay = bank.find((q) => q.answerKey.kind === "manual")!;
const correctId = mcq.answerKey.kind === "single_option" ? mcq.answerKey.optionId : "";
const wrongId = mcq.options.find((o) => o.id !== correctId)!.id;

function request(body: unknown) {
  return new Request("http://127.0.0.1/api/student/vihaan/check", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://127.0.0.1" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/student/vihaan/check — guided-practice feedback for one answered question", () => {
  beforeEach(() => {
    mockGetUser.mockReset().mockResolvedValue({ data: { user: { id: ALLOWED_ID } } });
  });

  it("marks a correct answer and returns the explanation and worked solution", async () => {
    const response = await POST(request({ questionId: mcq.id, answer: correctId }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ questionId: mcq.id, correct: true, correctOptionId: correctId });
    expect(body.explanation.length).toBeGreaterThan(0);
    expect(Array.isArray(body.workedSolution)).toBe(true);
  });

  it("marks a wrong answer and shows the right one", async () => {
    const body = await (await POST(request({ questionId: mcq.id, answer: wrongId }))).json();
    expect(body).toMatchObject({ correct: false, correctOptionId: correctId });
  });

  it("refuses answers that are not options, essays and unknown ids", async () => {
    expect((await POST(request({ questionId: mcq.id, answer: "zz" }))).status).toBe(400);
    expect((await POST(request({ questionId: essay.id, answer: "a" }))).status).toBe(400);
    expect((await POST(request({ questionId: "nope", answer: "a" }))).status).toBe(400);
  });

  it("reveals nothing to an unauthenticated or non-allowlisted caller", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } });
    const anon = await POST(request({ questionId: mcq.id, answer: correctId }));
    expect(anon.status).toBe(401);
    expect(JSON.stringify(await anon.json())).not.toMatch(/correct|explanation/);
    mockGetUser.mockResolvedValue({ data: { user: { id: "someone-else" } } });
    const other = await POST(request({ questionId: mcq.id, answer: correctId }));
    expect(other.status).toBe(403);
    expect(JSON.stringify(await other.json())).not.toMatch(/correct|explanation/);
  });
});
