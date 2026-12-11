import { describe, expect, it } from "vitest";

import { questionBank } from "@/content/questions/question-bank";
import {
  automatedBatchFingerprint,
  readAutomatedApprovals,
  type AutomatedApprovalBatch,
  type AutomatedApprovalRecord,
} from "@/features/content-governance/owner-authorised-approval";
import { canonicalQuestionHash, selectApprovedQuestions } from "@/features/content-governance/publication-integrity";

const question = questionBank.find((q) => q.status === "published" && q.answerKey.kind === "single_option")!;
const solve = { provider: "openai" as const, model: "m1", method: "blind_solve" as const, date: "2026-12-11" };
const read = { provider: "anthropic" as const, model: "m2", method: "read_through" as const, date: "2026-12-11" };

function record(over: Partial<AutomatedApprovalRecord> = {}): AutomatedApprovalRecord {
  return { questionId: question.id, revision: 1, contentHash: canonicalQuestionHash(question), sourceManifestHash: null,
    generatorProvider: null, passes: [solve, read], ...over };
}
function batch(records: AutomatedApprovalRecord[], over: Record<string, unknown> = {}): AutomatedApprovalBatch {
  const facts = { kind: "owner_authorised_automated_approval" as const, schemaVersion: 1 as const, batchId: "b",
    authorisationId: "OA-2026-12-11", humanReviewed: false as const, executedBy: { provider: "anthropic" as const, model: "m2" },
    executedAt: "2026-12-11T00:00:00.000Z", records, prompts: [], ...over };
  return { ...facts, fingerprint: automatedBatchFingerprint(facts) };
}
const select = (raw: unknown) => {
  const report = readAutomatedApprovals([raw]);
  return { report, result: selectApprovedQuestions([question], new Set(), [], [], report.approvals) };
};

describe("owner-authorised automated approval (ADR-018)", () => {
  it("opens a checked question without counting it as a human approval", () => {
    const { report, result } = select(batch([record()]));
    expect(report.problems).toEqual([]);
    expect(result.questions).toEqual([question]);
    expect(result.approvals.size).toBe(0);
    expect(result.automated.get(question.id)).toMatchObject({ authorisedBy: "Vishwas Joshi" });
    expect(result.automated.get(question.id)).not.toHaveProperty("approvedBy");
  });

  it("refuses a batch that claims a human review, or is altered, or cites no known authorisation", () => {
    expect(readAutomatedApprovals([batch([record()], { humanReviewed: true })]).problems).toHaveLength(1);
    expect(readAutomatedApprovals([{ ...batch([record()]), executedAt: "2026-12-12T00:00:00.000Z" }]).problems).toHaveLength(1);
    expect(readAutomatedApprovals([batch([record()], { authorisationId: "constructor" })]).problems).toHaveLength(1);
  });

  it("requires independence: two providers for an unknown author, a blind solve by a non-author otherwise", () => {
    const problems = (over: Partial<AutomatedApprovalRecord>) => readAutomatedApprovals([batch([record(over)])]).problems;
    expect(problems({ passes: [solve] })).toEqual([`${question.id}: needs_two_providers`]);
    expect(problems({ generatorProvider: "openai", passes: [solve, read] })).toEqual([`${question.id}: needs_independent_blind_solve`]);
    expect(problems({ generatorProvider: "anthropic", passes: [solve] })).toEqual([]);
  });

  it("closes the question when its content or revision no longer matches", () => {
    expect(select(batch([record({ contentHash: "a".repeat(64) })])).result.problems).toEqual([`${question.id}: approved_content_mismatch`]);
    expect(select(batch([record({ revision: 2 })])).result.problems).toEqual([`${question.id}: approval_revision_mismatch`]);
  });

  it("refuses person-marked questions, duplicates and orphans", () => {
    const manual = questionBank.find((q) => q.answerKey.kind === "manual")!;
    const report = readAutomatedApprovals([batch([record({ questionId: manual.id, contentHash: canonicalQuestionHash(manual) })])]);
    expect(selectApprovedQuestions([manual], new Set(), [], [], report.approvals).questions).toEqual([]);
    expect(readAutomatedApprovals([batch([record(), record()])]).problems).toEqual([`${question.id}: duplicate_automated_approval`]);
    expect(select(batch([record({ questionId: "gone" })])).result.problems).toEqual(["gone: orphan_approval"]);
  });
});
