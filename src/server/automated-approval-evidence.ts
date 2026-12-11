import "server-only";

import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { readAutomatedApprovals, type AutomatedApprovalReport } from "@/features/content-governance/owner-authorised-approval";
import { deployEnv } from "@/lib/security/deploy-env";

/** Reads every batch in one folder. Nothing in production, and nothing if the folder is absent. */
export function loadAutomatedApprovals(folder: string): AutomatedApprovalReport {
  const directory = path.join(process.cwd(), folder);
  const records: unknown[] = [];
  const unreadable: string[] = [];
  if (deployEnv() !== "production" && existsSync(directory)) {
    for (const file of readdirSync(directory).filter((name) => name.endsWith(".json")).sort()) {
      try { records.push(JSON.parse(readFileSync(path.join(directory, file), "utf8"))); }
      catch { unreadable.push(`Unreadable automated approval batch: ${file}`); }
    }
  }
  const report = readAutomatedApprovals(records);
  return { ...report, problems: [...unreadable, ...report.problems] };
}

let cached: AutomatedApprovalReport | undefined;

/** Owner-authorised automated approvals of bank questions and writing prompts (ADR-018). */
export function getAutomatedApprovals(): AutomatedApprovalReport {
  return (cached ??= loadAutomatedApprovals("content/automated-approvals"));
}
