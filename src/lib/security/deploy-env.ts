/**
 * Platform-neutral deployment identity for every safety gate.
 *
 * Gates used to read VERCEL / VERCEL_ENV directly, so on any other host they silently behaved like a developer
 * laptop (unapproved content served, no address rate limiting, no Secure cookie flag). This module is the single
 * place that decides, and it fails CLOSED:
 *
 * - `isHostedRuntime`  true when the process runs on a deployment platform: MM_HOSTED=1, Vercel (VERCEL=1) or
 *                      Google Cloud Run (K_SERVICE is injected by the platform and cannot be unset by app config).
 * - `deployEnv`        "production" | "preview" | "development" | undefined (undefined = a local or CI run).
 *
 * Resolution: MM_DEPLOY_ENV, VERCEL_ENV and VERCEL_TARGET_ENV are all consulted. If ANY says "production", or
 * MM_DEPLOY_ENV holds an unrecognised value, the answer is "production". A neutral variable can therefore never
 * downgrade a Vercel production deployment. A hosted runtime that declares nothing is treated as "production".
 * Vercel behaviour is unchanged: it always sets VERCEL_ENV, which is honoured exactly as before.
 */
type EnvMap = Readonly<Record<string, string | undefined>>;

const KNOWN: ReadonlySet<string> = new Set(["production", "preview", "development"]);

function norm(value: string | undefined): string | undefined {
  const trimmed = value?.trim().toLowerCase();
  return trimmed ? trimmed : undefined;
}

export function isHostedRuntime(env: EnvMap = process.env): boolean {
  return env.MM_HOSTED === "1" || env.VERCEL === "1" || Boolean(norm(env.K_SERVICE));
}

export function deployEnv(env: EnvMap = process.env): string | undefined {
  const neutral = norm(env.MM_DEPLOY_ENV);
  const vercel = norm(env.VERCEL_ENV);
  const target = norm(env.VERCEL_TARGET_ENV);
  if (neutral === "production" || vercel === "production" || target === "production") return "production";
  if (neutral !== undefined && !KNOWN.has(neutral)) return "production";
  // An unrecognised VERCEL_ENV is passed through UNCHANGED (not case-folded): callers refuse unknown contexts, so
  // "Preview" must stay unknown rather than become "preview". Only the production check above is case-insensitive.
  const declared = neutral ?? (env.VERCEL_ENV?.trim() || undefined);
  if (declared !== undefined) return declared;
  return isHostedRuntime(env) ? "production" : undefined;
}

/**
 * True for a deployed build; false only for local runs and CI (nothing declared) and Vercel "development".
 * An unrecognised context (e.g. "Preview", "staging") counts as deployed, so gates keyed on it fail closed.
 */
export function isDeployedBuild(env: EnvMap = process.env): boolean {
  const resolved = deployEnv(env);
  return resolved !== undefined && resolved !== "development";
}
