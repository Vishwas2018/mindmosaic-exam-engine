/*
 * Turns blind-solve evidence into an owner-authorised automated approval batch (ADR-018).
 *
 *   npx tsx scripts/record-automated-approvals.mts docs/content-status/automated-validation/<file>.json
 *
 * A question is approved only when the blind answer matches the key that is in the bank NOW, the content has not
 * changed since it was solved, the solver raised no concern, and no hold or withdrawal names it. Nothing here signs
 * as a person. Re-running replaces that batch.
 */
import "./lib/allow-server-only.mts";
import { readFileSync, writeFileSync } from "node:fs";
import { z } from "zod";

import { publishedExamBank } from "@/content/questions/practice-bank";
import { CONTENT_HOLDS } from "@/features/content-governance/content-holds";
import {
  automatedApprovalBatchSchema,
  automatedBatchFingerprint,
  validationShortfall,
  type AutomatedApprovalRecord,
} from "@/features/content-governance/owner-authorised-approval";
import { canonicalQuestionHash } from "@/features/content-governance/publication-integrity";
import type { Question } from "@/schemas/question.schema";
import { getPublicationEligibility } from "@/server/publication-evidence";
import { WITHDRAWN_QUESTION_IDS } from "@/server/exam-bank";
import { getSourceManifestForQuestion } from "@/features/content-governance/approval-verification";

const provider = z.enum(["anthropic", "openai"]);
const pass = z.object({ provider, model: z.string(), method: z.enum(["blind_solve", "read_through"]), date: z.string() }).strict();
const evidenceSchema = z.object({
  batchId: z.string(),
  authorisationId: z.string(),
  executedBy: z.object({ provider, model: z.string() }).strict(),
  executedAt: z.string(),
  generatorProvider: provider.nullable(),
  passes: z.array(pass),
  notes: z.string(),
  items: z.array(z.object({
    questionId: z.string(),
    contentHash: z.string(),
    /** The blind solver's answer. Null only where `auditRecord` in `notes` holds the solve. */
    answer: z.string().nullable(),
    blockers: z.array(z.string()),
    note: z.string(),
  }).strict()),
}).strict();

const norm = (value: unknown) => String(value ?? "").trim().toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ");
const asSet = (value: string) => norm(value).split("+").map((part) => part.trim()).sort().join("+");
const asMap = (value: string) => new Map(norm(value).split(";").map((part) => part.split("=").map((x) => x.trim()) as [string, string]));

export function answerMatchesKey(key: Question["answerKey"], answer: string): boolean {
  switch (key.kind) {
    case "single_option": return norm(answer) === norm(key.optionId);
    case "multiple_options": return asSet(answer) === asSet(key.optionIds.join("+"));
    case "hotspot": return asSet(answer) === asSet(key.regionIds.join("+"));
    case "ordering": return norm(answer).split(">").map((x) => x.trim()).join(">") === norm(key.optionIds.join(">"));
    case "boolean": return norm(answer) === String(key.value);
    case "number": return Math.abs(Number(norm(answer).replace(/[$,%\s]/g, "").replace(/[a-z]+$/, "")) - key.value) <= (key.tolerance ?? 0) + 1e-9;
    case "text": return key.acceptableAnswers.some((accepted) => norm(accepted) === norm(answer));
    case "fill_blank": {
      const given = asMap(answer);
      return key.blanks.every((blank) => blank.acceptedAnswers.some((accepted) =>
        norm(accepted) === norm(given.get(norm(blank.id)) ?? (key.blanks.length === 1 ? answer : ""))));
    }
    case "dropdown": {
      const given = asMap(answer);
      return key.fields.every((field) => norm(given.get(norm(field.id)) ?? (key.fields.length === 1 ? answer : "")) === norm(field.correctOptionId));
    }
    case "matching": {
      const given = asMap(answer);
      return given.size === key.pairs.length && key.pairs.every((pair) => given.get(norm(pair.sourceId)) === norm(pair.targetId));
    }
    case "drag_drop": {
      const given = asMap(answer);
      return Object.entries(key.placements).every(([item, zone]) => given.get(norm(item)) === norm(zone));
    }
    default: return false;
  }
}

const file = process.argv[2];
if (!file) throw new Error("Give the evidence file.");
const evidence = evidenceSchema.parse(JSON.parse(readFileSync(file, "utf8")));
const bank = new Map(publishedExamBank.map((question) => [question.id, question]));
const human = getPublicationEligibility().approvals;
const refused: Record<string, string[]> = {};
const records: AutomatedApprovalRecord[] = [];

for (const item of evidence.items) {
  const question = bank.get(item.questionId);
  const reason = !question ? "not_in_bank"
    : human.has(item.questionId) ? "already_human_approved"
    : Object.hasOwn(CONTENT_HOLDS, item.questionId) || WITHDRAWN_QUESTION_IDS.has(item.questionId) ? "held_or_withdrawn"
    : question.answerKey.kind === "manual" ? "person_marked"
    : canonicalQuestionHash(question) !== item.contentHash ? "content_changed_since_solved"
    : item.answer !== null && !answerMatchesKey(question.answerKey, item.answer) ? "answer_disagrees_with_key"
    : item.blockers.length ? "concern_raised"
    : null;
  if (reason) { (refused[reason] ??= []).push(item.questionId); continue; }
  const source = await getSourceManifestForQuestion(question!);
  const record: AutomatedApprovalRecord = {
    questionId: item.questionId, revision: source.revision, contentHash: item.contentHash,
    sourceManifestHash: source.sourceManifestHash, generatorProvider: evidence.generatorProvider, passes: evidence.passes,
  };
  const shortfall = validationShortfall(record);
  if (shortfall) throw new Error(`${item.questionId}: ${shortfall}`);
  records.push(record);
}

const facts = {
  kind: "owner_authorised_automated_approval" as const, schemaVersion: 1 as const, batchId: evidence.batchId,
  authorisationId: evidence.authorisationId, humanReviewed: false as const, executedBy: evidence.executedBy,
  executedAt: evidence.executedAt, records: records.sort((a, b) => a.questionId.localeCompare(b.questionId)), prompts: [],
};
const batch = automatedApprovalBatchSchema.parse({ ...facts, fingerprint: automatedBatchFingerprint(facts) });
writeFileSync(`content/automated-approvals/${evidence.batchId}.json`, `${JSON.stringify(batch, null, 1)}\n`);
console.log(`${evidence.batchId}: ${records.length} approved of ${evidence.items.length}`);
for (const [reason, ids] of Object.entries(refused)) console.log(`  ${reason}: ${ids.length}`);
