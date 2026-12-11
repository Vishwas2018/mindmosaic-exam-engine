/**
 * A-06 / A-11: approved items found defective after approval are withdrawn from serving without touching their
 * revision-bound approval evidence (editing the content would invalidate the evidence and empty the whole bank).
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

/* Loads the whole question bank; the 5s default is not enough on a saturated host (reproduced under CPU load). */
describe("withdrawn approved questions", { timeout: 30_000 }, () => {
  it("never serves man-544d2533ffb571a742b0c691 (answer stated in its stem) in enforce mode", async () => {
    vi.stubEnv("MM_PUBLICATION_GATE", "enforce");
    vi.resetModules();
    const { getExamBank, getGuestExamBank, WITHDRAWN_QUESTION_IDS } = await import("@/server/exam-bank");
    const { getPublicationEligibility } = await import("@/server/publication-evidence");

    const id = "man-544d2533ffb571a742b0c691";
    expect(WITHDRAWN_QUESTION_IDS.has(id)).toBe(true);
    // Its approval evidence is still valid — withdrawal is not a governance failure.
    const report = getPublicationEligibility();
    expect(report.problems).toEqual([]);
    expect(report.approvals.has(id)).toBe(true);

    for (const bank of ["practice", "published", "curated"] as const) {
      expect(getExamBank(bank).some((q) => q.id === id)).toBe(false);
    }
    expect(getGuestExamBank("published").some((q) => q.id === id)).toBe(false);
    // Everything else approved is still served.
    expect(getExamBank("published").length).toBe(report.approvals.size + report.automated.size - WITHDRAWN_QUESTION_IDS.size);
    vi.unstubAllEnvs();
  });

  it("still resolves a withdrawn item for sittings that already contain it (Codex P2 on #137)", async () => {
    vi.stubEnv("MM_PUBLICATION_GATE", "enforce");
    vi.resetModules();
    const { getExamBank, getResolutionExamBank } = await import("@/server/exam-bank");
    const id = "man-544d2533ffb571a742b0c691";
    expect(getExamBank("published").some((q) => q.id === id)).toBe(false);
    expect(getResolutionExamBank("published").some((q) => q.id === id)).toBe(true);
    // Resolution never widens the gate: it is the same approved set plus withdrawn items only.
    const allocatable = new Set(getExamBank("published").map((q) => q.id));
    expect(getResolutionExamBank("published").filter((q) => !allocatable.has(q.id)).map((q) => q.id)).toEqual([id]);
    vi.unstubAllEnvs();
  });

  it("never serves vihaan-e500-m069 (no correct option)", async () => {
    const { getVerifiedVihaanAllPublishedQuestions, getVerifiedVihaanExpansionPublication } = await import(
      "@/features/scholarship-prep/content/questions/vihaan-pilot-questions"
    );
    expect(getVerifiedVihaanExpansionPublication().ok).toBe(true);
    expect(getVerifiedVihaanAllPublishedQuestions().some((q) => q.id === "vihaan-e500-m069")).toBe(false);
  });
});
