import "./allow-server-only.mts";

import { CONTENT_HOLDS } from "@/features/content-governance/content-holds";
import { publishedExamBank } from "@/content/questions/practice-bank";
import {
  WRITING_APPROVALS_DIRECTORY,
  getSourceManifestForQuestion,
  recordApprovalsToDisk,
  validateApprovalBatch,
  type ApprovalInputRow,
  type BatchValidationResult,
} from "@/features/content-governance/approval-verification";
import { canonicalQuestionHash } from "@/features/content-governance/publication-integrity";
import { AMC_EXCLUDED_FROM_REVIEW, loadAmcReviewTargets } from "./amc-review-sources.mjs";
import { loadWritingDraftSubjects } from "./writing-draft-tasks";

/**
 * The one way a person's reviewed rows become approval records, whether they arrive as a CSV
 * (`content:record-approvals`) or from the review dashboard. Validates the whole batch before any write.
 */
export async function validateReviewedRows(
  rows: readonly ApprovalInputRow[],
  reviewer: string,
): Promise<BatchValidationResult> {
  // Private draft review targets do not enter any served or assembled bank.
  const draftTargets = rows.some((row) => /^roadmap-amc-y[35]-[0-9]{3}$/.test(row.questionId))
    ? await loadAmcReviewTargets() : [];
  const authoredIds = new Set(publishedExamBank.map((question) => question.id));
  return validateApprovalBatch({
    rows,
    reviewerFullName: reviewer.trim(),
    questionBank: [...publishedExamBank, ...draftTargets.filter((target) => !authoredIds.has(target.question.id)).map((target) => target.question)],
    writingPrompts: await loadWritingDraftSubjects(),
    excludedReviewIds: new Set([...Object.keys(AMC_EXCLUDED_FROM_REVIEW), ...Object.keys(CONTENT_HOLDS)]),
    reviewSourceResolver: async (question) => {
      const target = draftTargets.find((entry) => entry.question.id === question.id);
      if (!target) return getSourceManifestForQuestion(question);
      if (canonicalQuestionHash(question) !== target.source.contentHash) throw new Error(`Stale AMC review source: ${question.id}`);
      return { revision: target.source.revision, sourceManifestHash: target.sourceManifestHash };
    },
  });
}

export async function writeReviewedRows(validation: BatchValidationResult): Promise<void> {
  if (!validation.ok) throw new Error("Refusing to record an invalid approval batch.");
  if (validation.newApprovals.length > 0) await recordApprovalsToDisk(validation.newApprovals);
  if (validation.newWritingApprovals.length > 0) {
    await recordApprovalsToDisk(validation.newWritingApprovals, WRITING_APPROVALS_DIRECTORY);
  }
}
