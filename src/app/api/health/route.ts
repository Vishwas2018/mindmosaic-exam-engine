import { NextResponse } from "next/server";

import { resolveBuildCommitSha, resolveDeploymentEnvironment } from "@/lib/security/build-info";
import { isHostedRuntime } from "@/lib/security/deploy-env";

/**
 * Liveness probe for container platforms (Cloud Run startup/liveness probes, uptime monitors).
 *
 * Deliberately shallow: it proves the Node process is serving requests and reports which build is running and how
 * the safety gates classify the deployment. It does not call Supabase, Stripe or any other dependency, so a vendor
 * outage cannot make the platform restart-loop a healthy container. It returns no environment values, URLs,
 * project identifiers, secrets or configuration: only the short commit and the resolved context name.
 */
export const dynamic = "force-dynamic";

export function GET(): NextResponse {
  return NextResponse.json(
    {
      status: "ok",
      commit: resolveBuildCommitSha(),
      environment: resolveDeploymentEnvironment(),
      hosted: isHostedRuntime(),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
