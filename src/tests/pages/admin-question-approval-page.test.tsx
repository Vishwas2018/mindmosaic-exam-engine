import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Regression for the 2026-12-07 admin audit finding P1-3: /admin/questions/[id]/approval called the legacy
 * approveDraft action, which refuses every request once the revision-bound decisions table exists (it does on DEV),
 * so the Approve button could never succeed. The page now renders the same DecisionPanel as Draft review and records
 * through recordReviewDecision whenever extended decisions are available.
 */

const mocks = vi.hoisted(() => ({
  getDraft: vi.fn(),
  record: vi.fn(),
  legacy: vi.fn(),
  guard: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }), redirect: vi.fn(), notFound: vi.fn() }));
vi.mock("@/server/admin-page-guard", () => ({ requireAdminPage: mocks.guard }));
vi.mock("@/features/admin/preview-mode", () => ({ isAdminPreviewEnabled: vi.fn(async () => false) }));
vi.mock("@/server/admin-workspace-data", () => ({
  getAuthenticatedDevAdminData: vi.fn(async () => ({ reviewer: { name: "Admin (12345678)" } })),
}));
vi.mock("@/server/admin-library-data", () => ({ getAdminQuestionDetail: vi.fn(() => null) }));
vi.mock("@/features/admin/components/AdminShellPage", () => ({
  AdminShellPage: ({ content }: { content: React.ReactNode }) => <div>{content}</div>,
}));
vi.mock("@/app/admin/review/actions", () => ({
  getDraftForApproval: mocks.getDraft,
  recordReviewDecision: mocks.record,
  approveDraft: mocks.legacy,
}));

import AdminQuestionApprovalPage from "@/app/admin/questions/[questionId]/approval/page";

const HASH = "a".repeat(64);
const PUBLISHED = "b".repeat(64);

function draft(extended: boolean) {
  return {
    bankId: "scholarship-y6-core",
    bankLabel: "Scholarship Y6",
    approvalsAvailable: true,
    extendedDecisionsAvailable: extended,
    reviewer: { userId: "admin-1", email: "reviewer@example.com", displayName: "Maya Chen" },
    entry: {
      kind: "scholarship",
      bankId: "scholarship-y6-core",
      question: { id: "sch-y6-q-001", prompt: "Which word completes the analogy?" },
      contentHash: HASH,
      publishedContentHash: PUBLISHED,
      sourceRevision: "abcdef1234",
      itemKind: "question",
      decisionHistory: [],
    },
  };
}

async function renderPage() {
  const ui = await AdminQuestionApprovalPage({ params: Promise.resolve({ questionId: "sch-y6-q-001" }) });
  return render(ui);
}

describe("single-question approval page", () => {
  beforeEach(() => {
    mocks.getDraft.mockReset();
    mocks.record.mockReset();
    mocks.legacy.mockReset();
    mocks.guard.mockReset();
  });

  it("checks the admin role at page level before loading the draft", async () => {
    mocks.getDraft.mockResolvedValue(draft(true));
    await renderPage();
    expect(mocks.guard).toHaveBeenCalledWith("/admin/questions");
    expect(mocks.guard.mock.invocationCallOrder[0]).toBeLessThan(mocks.getDraft.mock.invocationCallOrder[0]!);
  });

  it("records an approval through recordReviewDecision, never the legacy action, when decisions are available", async () => {
    mocks.getDraft.mockResolvedValue(draft(true));
    mocks.record.mockResolvedValue({
      decision: {
        id: "d1",
        decision: "approve",
        approvedBy: "admin-1",
        reviewerName: "Maya Chen",
        reviewerEmail: "reviewer@example.com",
        decidedAt: "2026-12-07T00:00:00.000Z",
        contentHash: HASH,
        publishedContentHash: PUBLISHED,
        sourceRevision: "abcdef1234",
        revisionNumber: 0,
        notes: "",
        blindSolved: false,
        checks: {
          correctness: true,
          originality: true,
          ageAppropriateness: true,
          editorialInterpretation: true,
          difficultyCalibrated: true,
        },
        evidenceFingerprint: "f".repeat(64),
        matchesCurrentRevision: true,
        isLegacyApproval: false,
      },
    });
    const user = userEvent.setup();
    await renderPage();

    for (const box of screen.getAllByRole("checkbox")) await user.click(box);
    const submit = screen.getAllByRole("button").find((b) => /record|approve/i.test(b.textContent ?? "") && !b.hasAttribute("aria-pressed"));
    expect(submit).toBeDefined();
    expect(submit).toBeEnabled();
    await user.click(submit!);

    await waitFor(() => expect(mocks.record).toHaveBeenCalledTimes(1));
    expect(mocks.legacy).not.toHaveBeenCalled();
    expect(mocks.record.mock.calls[0]![0]).toMatchObject({
      bankId: "scholarship-y6-core",
      questionId: "sch-y6-q-001",
      contentHash: HASH,
      publishedContentHash: PUBLISHED,
      decision: "approve",
    });
  });

  it("offers revise and reject alongside approve", async () => {
    mocks.getDraft.mockResolvedValue(draft(true));
    await renderPage();
    const kinds = screen.getAllByRole("button").filter((b) => b.hasAttribute("aria-pressed")).map((b) => b.textContent);
    expect(kinds.join(" ")).toMatch(/Approve/);
    expect(kinds.join(" ")).toMatch(/revision/i);
    expect(kinds.join(" ")).toMatch(/Reject/);
  });

  it("states that approval is not publication and names the real bank", async () => {
    mocks.getDraft.mockResolvedValue(draft(true));
    await renderPage();
    expect(screen.getByText(/Approval is not publication/)).toBeInTheDocument();
    expect(screen.getByText("Scholarship Y6 · enforce")).toBeInTheDocument();
  });
});
