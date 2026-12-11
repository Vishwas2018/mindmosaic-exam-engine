import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { publishedExamBank } from "@/content/questions/practice-bank";
import { loadSittingReview } from "@/server/assessment/sitting-review";

const ID = "11111111-1111-4111-8111-111111111111";
const question = publishedExamBank.find((q) => q.answerKey.kind === "single_option")!;

function client(session: unknown, attempt: unknown) {
  const from = (table: string) => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: table === "exam_sessions" ? session : attempt }) }) }),
  });
  return { from } as unknown as Parameters<typeof loadSittingReview>[0];
}
const session = { student_id: "s", config: { bankId: "published" }, selected_question_ids: [question.id, "gone"] };
const attempt = {
  submitted_at: "2026-12-11T00:00:00Z",
  responses: { [question.id]: "definitely-wrong" },
  result: { questionDetails: [{ questionId: question.id, status: "incorrect", attempted: true, requiresManualMarking: false, pendingManualReview: false, awardedMarks: 0, availableMarks: 1 }] },
};

describe("loadSittingReview", () => {
  it("shows each question with the right answer and explanation, and survives a question that has left the bank", async () => {
    const review = await loadSittingReview(client(session, attempt), ID);
    expect(review!.items).toHaveLength(2);
    expect(review!.items[0]).toMatchObject({ status: "incorrect", prompt: question.prompt, explanation: question.explanation });
    expect(review!.items[0].correctAnswer).toBeTruthy();
    expect(review!.items[1]).toMatchObject({ status: "unanswered", correctAnswer: null });
  });

  it("never discloses answers before the sitting is submitted, or for a row the caller cannot see", async () => {
    expect(await loadSittingReview(client(session, null), ID)).toBeNull();
    expect(await loadSittingReview(client(null, attempt), ID)).toBeNull();
    expect(await loadSittingReview(client(session, attempt), "1,student_id.neq.x")).toBeNull();
  });
});
