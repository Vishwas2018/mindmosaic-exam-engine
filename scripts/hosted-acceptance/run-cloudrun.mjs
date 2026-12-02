#!/usr/bin/env node
/**
 * Launches the hosted DEV acceptance suite against the Google Cloud Run DEV service. Cloud Run counterpart of run.mjs.
 *
 *   MM_EDGE_GATE_SECRET=<gate secret> node scripts/hosted-acceptance/run-cloudrun.mjs <https://mindmosaic-dev-....run.app> \
 *       [--env <path to .env.local>] [-- <playwright args>]
 *
 * - Refuses anything but a run.app service named mindmosaic-dev* and any Supabase other than the DEV project.
 * - There is no Vercel Deployment Protection here. The app's edge gate (src/lib/security/edge-gate.ts) takes its place:
 *   the gate secret is passed to the specs through VERCEL_AUTOMATION_BYPASS_SECRET, which they already send as the
 *   x-vercel-protection-bypass header; the gate accepts that header as an alias, so the specs run unmodified.
 *   The secret is read from the environment only, never from argv, and never written to the evidence folder.
 * - Records the deployed commit from /api/health and the run's wall-clock next to the report.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const DEV_REF = "mfglzabnayacssgertat";
const args = process.argv.slice(2);
const sep = args.indexOf("--");
const own = sep === -1 ? args : args.slice(0, sep);
const pwArgs = sep === -1 ? [] : args.slice(sep + 1);
const url = own[0];
const envIdx = own.indexOf("--env");
const envFile = envIdx === -1 ? path.resolve(".env.local") : own[envIdx + 1];

if (!/^https:\/\/mindmosaic-dev-[a-z0-9-]+\.(?:[a-z0-9-]+\.)?run\.app$/.test(url || "")) {
  console.error("ABORT: first argument must be the Cloud Run DEV service URL (mindmosaic-dev-*.run.app)");
  process.exit(2);
}
const gateSecret = process.env.MM_EDGE_GATE_SECRET;
if (!gateSecret || gateSecret.length < 24) {
  console.error("ABORT: set MM_EDGE_GATE_SECRET (at least 24 characters) in the environment");
  process.exit(2);
}

const env = {};
for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
  const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
if (env.NEXT_PUBLIC_SUPABASE_URL !== `https://${DEV_REF}.supabase.co` || !env.SUPABASE_SERVICE_ROLE_KEY) {
  console.error("ABORT: env file is not bound to DEV Supabase or lacks the service role key");
  process.exit(2);
}

const health = await fetch(`${url}/api/health`, { redirect: "manual" });
if (health.status !== 200) {
  console.error(`ABORT: ${url}/api/health answered ${health.status}`);
  process.exit(3);
}
const { commit } = await health.json();
const unauth = await fetch(`${url}/`, { redirect: "manual" });
if (unauth.status === 200) {
  console.error("ABORT: edge gate is not closing the service (unauthenticated / answered 200). Refusing to test an open DEV.");
  process.exit(4);
}
const runId = `cr${Date.now().toString(36)}`;
const outDir = path.resolve("test-results", "hosted", runId);
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(
  path.join(outDir, "deployment.json"),
  JSON.stringify({ runId, platform: "cloudrun", url, commit, supabase: DEV_REF, startedAt: new Date().toISOString() }, null, 2),
);
console.log(`cloud run hosted acceptance ${runId}: ${commit}`);
const res = spawnSync(
  process.platform === "win32" ? "npx.cmd" : "npx",
  ["playwright", "test", "-c", process.env.HOSTED_CONFIG ?? "playwright.hosted.config.ts", ...pwArgs],
  {
    stdio: "inherit",
    shell: process.platform === "win32",
    env: {
      ...process.env,
      HOSTED_PLATFORM: "cloudrun",
      HOSTED_URL: url,
      HOSTED_RUN_ID: runId,
      HOSTED_OUTPUT: outDir,
      HOSTED_REPORT: path.join(outDir, "report.json"),
      NEXT_PUBLIC_SUPABASE_URL: env.NEXT_PUBLIC_SUPABASE_URL,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      SUPABASE_SERVICE_ROLE_KEY: env.SUPABASE_SERVICE_ROLE_KEY,
      VERCEL_AUTOMATION_BYPASS_SECRET: gateSecret,
      HOSTED_MAIL_BASE: process.env.HOSTED_MAIL_BASE || "",
      HOSTED_CONFIRM: process.env.HOSTED_CONFIRM || "",
    },
  },
);
process.exit(res.status ?? 1);
