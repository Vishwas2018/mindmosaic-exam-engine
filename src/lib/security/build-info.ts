import "server-only";

import { execFileSync } from "node:child_process";

import { deployEnv, isHostedRuntime } from "./deploy-env";

type EnvMap = Readonly<Record<string, string | undefined>>;

let cachedLocalGitSha: string | null = null;

function readLocalGitShaOnce(): string {
  if (cachedLocalGitSha !== null) return cachedLocalGitSha;
  try {
    const out = execFileSync("git", ["rev-parse", "--short=12", "HEAD"], {
      encoding: "utf8",
      timeout: 1500,
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    cachedLocalGitSha = /^[0-9a-f]{7,40}$/i.test(out) ? out.slice(0, 12) : "unknown";
  } catch {
    cachedLocalGitSha = "unknown";
  }
  return cachedLocalGitSha;
}

/**
 * Resolves the short (<=12 char) commit SHA serving the current process.
 * Prefers explicit deployment env vars (`MM_GIT_SHA`, `VERCEL_GIT_COMMIT_SHA`);
 * falls back to a one-time cached `git rev-parse` on local/off-host runtimes.
 */
export function resolveBuildCommitSha(env: EnvMap = process.env): string {
  const explicit = env.MM_GIT_SHA?.trim() || env.VERCEL_GIT_COMMIT_SHA?.trim();
  if (explicit) return explicit.slice(0, 12);
  if (env === process.env && !isHostedRuntime(env)) {
    return readLocalGitShaOnce();
  }
  return "unknown";
}

/**
 * Human-readable, non-secret deployment environment label (`preview`, `development`, `production`, or `local`).
 */
export function resolveDeploymentEnvironment(env: EnvMap = process.env): string {
  const target = deployEnv(env);
  if (target) return target;
  if (env.NODE_ENV?.trim().toLowerCase() === "development") return "development";
  return "local";
}
