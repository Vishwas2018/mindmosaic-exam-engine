import { NextResponse } from "next/server";

/**
 * Liveness probe for container platforms (Cloud Run startup/liveness probes, uptime monitors).
 *
 * Deliberately shallow: it proves the Node process is serving requests and reports which build is running.
 * It does not call Supabase, Stripe or any other dependency, so a vendor outage cannot make the platform
 * restart-loop a healthy container. It returns no environment values, secrets or configuration.
 */
export const dynamic = "force-dynamic";

export function GET(): NextResponse {
  const commit = process.env.MM_GIT_SHA ?? process.env.VERCEL_GIT_COMMIT_SHA ?? "unknown";
  return NextResponse.json(
    { status: "ok", commit: commit.slice(0, 12) },
    { headers: { "Cache-Control": "no-store" } },
  );
}
