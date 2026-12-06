import { deployEnv, isDeployedBuild, isHostedRuntime } from "./deploy-env";

type EnvMap = Readonly<Record<string, string | undefined>>;

/**
 * A deployed or hosted MindMosaic must have its authentication configured. Without the Supabase URL and anon key the
 * app runs in "guest only" mode, which is right on a developer laptop or in the guest-only CI job, and wrong
 * anywhere real users or crawlers can reach it: every sign-in fails, and any route that trusts "no Supabase = local"
 * behaves as if it were on a laptop. (The 2026-12-07 admin audit found the Admin workspace open in exactly that state.)
 *
 * Two checkpoints, each keyed on what is trustworthy at that moment:
 * - "build": a declared deployment target (VERCEL_ENV / MM_DEPLOY_ENV) or a hosted platform marker. Vercel and the
 *   Cloud Run Dockerfile both declare the target while building.
 * - "runtime": a hosted platform marker only (VERCEL=1, K_SERVICE, MM_HOSTED=1). A declared target alone is not
 *   enough here, because the guest E2E suite deliberately starts the local guest build with VERCEL_ENV=production
 *   to prove production-only 404 gates; that is a loopback test, not a deployment.
 *
 * `supabaseConfigured` is passed in because NEXT_PUBLIC_* values are inlined into the server bundle at build time;
 * at runtime the inlined value (src/lib/supabase/config.ts) is the truth, not process.env.
 *
 * Returns the problem as text, or null when the configuration is acceptable. Pure: the caller decides whether to throw.
 */
export function deployedAuthConfigProblem(
  env: EnvMap,
  supabaseConfigured: boolean,
  checkpoint: "build" | "runtime",
): string | null {
  if (supabaseConfigured) return null;
  const deployed = checkpoint === "build" ? isDeployedBuild(env) || isHostedRuntime(env) : isHostedRuntime(env);
  if (!deployed) return null;
  const target = deployEnv(env) ?? "hosted";
  return (
    `Refusing to ${checkpoint === "build" ? "build" : "start"} a ${target} MindMosaic deployment without ` +
    "NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY. A deployed build must have authentication " +
    "configured: set both variables for this environment and rebuild."
  );
}

/** Build-time form, for next.config.ts: reads the NEXT_PUBLIC_* variables straight from the build environment. */
export function deployedBuildAuthConfigProblem(env: EnvMap): string | null {
  const configured =
    (env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim().length > 0 &&
    (env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "").trim().length > 0;
  return deployedAuthConfigProblem(env, configured, "build");
}
