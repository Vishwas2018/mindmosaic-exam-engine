import { z } from "zod";

import { hashJson } from "@/features/question-factory/provenance/content-hash";
import { writingTaskSchema, type WritingTask } from "@/features/writing/task";

/**
 * Owner-authorised automated approval (ADR-018, AGENTS.md rule 8).
 *
 * The platform owner has authorised questions to be approved without a person reading each one, when a model that did
 * not write the question has solved the exact content blind and agrees with its answer key. This is deliberately NOT a
 * `human_publication_approval`: a record here says `humanReviewed: false`, names the owner only as the person who
 * authorised the process, and is never shown or counted as a human review. It is not honoured in production.
 */

/** Append-only. Withdraw an authorisation by setting `active: false`: every question it opened then closes. */
export const OWNER_AUTHORISATIONS: Readonly<Record<string, { readonly authorisedBy: string; readonly date: string; readonly active: boolean }>> =
  Object.freeze({
    "OA-2026-12-11": Object.freeze({ authorisedBy: "Vishwas Joshi", date: "2026-12-11", active: true }),
  });

export const VALIDATION_METHODS = ["blind_solve", "read_through"] as const;

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const provider = z.enum(["anthropic", "openai"]);

const passSchema = z.object({
  provider,
  model: z.string().min(1),
  /** blind_solve: answered without seeing the key. read_through: read with the key in view. */
  method: z.enum(VALIDATION_METHODS),
  date: z.iso.date(),
}).strict();

export const automatedApprovalRecordSchema = z.object({
  questionId: z.string().min(1),
  revision: z.number().int().nonnegative(),
  contentHash: digest,
  sourceManifestHash: digest.nullable(),
  /** The provider that wrote the question, where the repository records it. */
  generatorProvider: provider.nullable(),
  passes: z.array(passSchema).min(1),
}).strict();

export type AutomatedApprovalRecord = z.infer<typeof automatedApprovalRecordSchema>;

/** A writing prompt has no answer to solve, so both providers read it. The snapshot is what a child is served. */
const promptRecordSchema = z.object({
  promptId: z.string().min(1),
  revision: z.number().int().nonnegative(),
  contentHash: digest,
  passes: z.array(passSchema).min(2),
  prompt: writingTaskSchema,
}).strict();

export const automatedApprovalBatchSchema = z.object({
  kind: z.literal("owner_authorised_automated_approval"),
  schemaVersion: z.literal(1),
  batchId: z.string().min(1),
  authorisationId: z.string().min(1),
  humanReviewed: z.literal(false),
  executedBy: z.object({ provider, model: z.string().min(1) }).strict(),
  executedAt: z.iso.datetime({ offset: true }),
  records: z.array(automatedApprovalRecordSchema),
  prompts: z.array(promptRecordSchema),
  fingerprint: digest,
}).strict();

export type AutomatedApprovalBatch = z.infer<typeof automatedApprovalBatchSchema>;

export interface AutomatedApproval extends AutomatedApprovalRecord {
  readonly batchId: string;
  readonly authorisationId: string;
  readonly authorisedBy: string;
  readonly approvedAt: string;
}

export function automatedBatchFingerprint(batch: Omit<AutomatedApprovalBatch, "fingerprint">): string {
  return hashJson(batch);
}

/**
 * Why this record's checks are not enough, or null. A provider that did not write the question must have solved it
 * blind. Where the author is not recorded, two providers must have checked it, so at least one is independent.
 */
export function validationShortfall(record: AutomatedApprovalRecord): string | null {
  if (record.generatorProvider === null && new Set(record.passes.map((pass) => pass.provider)).size < 2) return "needs_two_providers";
  if (!record.passes.some((pass) => pass.method === "blind_solve" && pass.provider !== record.generatorProvider)) {
    return "needs_independent_blind_solve";
  }
  return null;
}

export interface AutomatedApprovalReport {
  readonly approvals: ReadonlyMap<string, AutomatedApproval>;
  readonly prompts: readonly WritingTask[];
  readonly problems: readonly string[];
}

/** Reads every batch, fail closed: any unreadable, altered, duplicated or under-checked evidence is a problem. */
export function readAutomatedApprovals(rawBatches: readonly unknown[]): AutomatedApprovalReport {
  const approvals = new Map<string, AutomatedApproval>();
  const prompts = new Map<string, WritingTask>();
  const problems: string[] = [];
  for (const raw of rawBatches) {
    const parsed = automatedApprovalBatchSchema.safeParse(raw);
    if (!parsed.success) { problems.push("invalid_automated_approval_batch"); continue; }
    const { fingerprint, ...facts } = parsed.data;
    if (fingerprint !== automatedBatchFingerprint(facts)) { problems.push(`${facts.batchId}: automated_approval_fingerprint_mismatch`); continue; }
    const authorisation = Object.hasOwn(OWNER_AUTHORISATIONS, facts.authorisationId) ? OWNER_AUTHORISATIONS[facts.authorisationId] : undefined;
    if (!authorisation) { problems.push(`${facts.batchId}: unknown_owner_authorisation`); continue; }
    if (!authorisation.active) continue;
    for (const record of facts.records) {
      const shortfall = validationShortfall(record);
      if (shortfall) { problems.push(`${record.questionId}: ${shortfall}`); continue; }
      if (approvals.has(record.questionId)) { problems.push(`${record.questionId}: duplicate_automated_approval`); continue; }
      approvals.set(record.questionId, {
        ...record, batchId: facts.batchId, authorisationId: facts.authorisationId,
        authorisedBy: authorisation.authorisedBy, approvedAt: facts.executedAt,
      });
    }
    for (const record of facts.prompts) {
      if (new Set(record.passes.map((pass) => pass.provider)).size < 2) problems.push(`${record.promptId}: needs_two_providers`);
      else if (prompts.has(record.promptId)) problems.push(`${record.promptId}: duplicate_automated_approval`);
      else if (record.prompt.id !== record.promptId || hashJson(record.prompt) !== record.contentHash) problems.push(`${record.promptId}: approved_content_mismatch`);
      else prompts.set(record.promptId, record.prompt);
    }
  }
  return { approvals, prompts: [...prompts.values()], problems };
}
