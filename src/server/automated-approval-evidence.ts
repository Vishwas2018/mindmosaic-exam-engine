import "server-only";

import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { readAutomatedApprovals, type AutomatedApprovalReport } from "@/features/content-governance/owner-authorised-approval";
import { deployEnv } from "@/lib/security/deploy-env";

let cached: AutomatedApprovalReport | undefined;

/** Owner-authorised automated approvals (ADR-018). None in production, and none if the folder is absent. */
export function getAutomatedApprovals(): AutomatedApprovalReport {
  if (cached) return cached;
  const directory = path.join(process.cwd(), "content/automated-approvals");
  const records: unknown[] = [];
  const unreadable: string[] = [];
  if (deployEnv() !== "production" && existsSync(directory)) {
    for (const file of readdirSync(directory).filter((name) => name.endsWith(".json")).sort()) {
      try { records.push(JSON.parse(readFileSync(path.join(directory, file), "utf8"))); }
      catch { unreadable.push(`Unreadable automated approval batch: ${file}`); }
    }
  }
  const report = readAutomatedApprovals(records);
  cached = { ...report, problems: [...unreadable, ...report.problems] };
  return cached;
}
