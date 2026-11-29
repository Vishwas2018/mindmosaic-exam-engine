#!/usr/bin/env node
/**
 * Launches the hosted DEV acceptance suite against a Railway DEV service. Railway counterpart of run.mjs.
 *
 *   node scripts/hosted-acceptance/run-railway.mjs <https://....up.railway.app> [--env <path to .env.local>] [-- <playwright args>]
 *
 * - Refuses anything but a Railway-generated domain and the DEV Supabase project.
 * - Railway has no Deployment Protection, so there is no bypass secret to fetch. The specs still call
 *   requireEnv("VERCEL_AUTOMATION_BYPASS_SECRET"); it is set to an inert marker, and the resulting
 *   x-vercel-protection-bypass header is ignored by the app. If an edge gate is adopted (docs/railway/
 *   FEASIBILITY-AND-PLAN.md, decision D4), HOSTED_EDGE_SECRET replaces the marker.
 * - Reads Supabase settings from the env file without printing them.
 * - Records the deployed commit from /api/health next to the report so evidence is tied to a build.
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

if (!/^https:\/\/(?=[a-z0-9-]*mindmosaic)(?=[a-z0-9-]*dev)[a-z0-9-]+\.up\.railway\.app$/.test(url || "")) {
  console.error("ABORT: first argument must be the Railway DEV service URL (*.up.railway.app)");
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

const edgeSecret = process.env.HOSTED_EDGE_SECRET || "no-edge-protection";
const health = await fetch(`${url}/api/health`, { redirect: "manual", headers: { "x-vercel-protection-bypass": edgeSecret } });
if (health.status !== 200) {
  console.error(`ABORT: ${url}/api/health answered ${health.status}`);
  process.exit(3);
}
const { commit } = await health.json();
const runId = `rw${Date.now().toString(36)}`;
const outDir = path.resolve("test-results", "hosted", runId);
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(
  path.join(outDir, "deployment.json"),
  JSON.stringify({ runId, platform: "railway", url, commit, supabase: DEV_REF, startedAt: new Date().toISOString() }, null, 2),
);
console.log(`railway hosted acceptance ${runId}: ${commit}`);
const res = spawnSync(
  process.platform === "win32" ? "npx.cmd" : "npx",
  ["playwright", "test", "-c", process.env.HOSTED_CONFIG ?? "playwright.hosted.config.ts", ...pwArgs],
  {
    stdio: "inherit",
    shell: process.platform === "win32",
    env: {
      ...process.env,
      HOSTED_PLATFORM: "railway",
      HOSTED_URL: url,
      HOSTED_RUN_ID: runId,
      HOSTED_OUTPUT: outDir,
      HOSTED_REPORT: path.join(outDir, "report.json"),
      NEXT_PUBLIC_SUPABASE_URL: env.NEXT_PUBLIC_SUPABASE_URL,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      SUPABASE_SERVICE_ROLE_KEY: env.SUPABASE_SERVICE_ROLE_KEY,
      VERCEL_AUTOMATION_BYPASS_SECRET: edgeSecret,
      HOSTED_MAIL_BASE: process.env.HOSTED_MAIL_BASE || "",
      HOSTED_CONFIRM: process.env.HOSTED_CONFIRM || "",
    },
  },
);
process.exit(res.status ?? 1);
