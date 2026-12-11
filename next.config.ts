import type { NextConfig } from "next";
import { PHASE_PRODUCTION_BUILD } from "next/constants";

import { isUatAssistantEnvironmentAllowed } from "./src/features/uat-assistant/flags";
import { deployedBuildAuthConfigProblem } from "./src/lib/security/deploy-config-guard";

// Microphone access stays `microphone=()` in production and unflagged builds;
// same-origin `microphone=(self)` is enabled only when the DEV UAT Assistant
// is active so voice-to-text dictation can request permission cleanly.
const microphonePolicy = isUatAssistantEnvironmentAllowed(process.env)
  ? "microphone=(self)"
  : "microphone=()";

// CSP is handled per-request in src/proxy.ts (needs a per-request nonce);
// everything else that's static lives here.
const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: `camera=(), ${microphonePolicy}, geolocation=(), browsing-topics=(), interest-cohort=(), usb=(), payment=(self)`,
  },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Container hosts (Google Cloud Run, see deploy/cloudrun/) build a self-contained server. Unset on Vercel and in CI, so
  // those builds are unchanged.
  ...(process.env.NEXT_OUTPUT === "standalone" ? { output: "standalone" as const } : {}),
  // getExamBank reaches these private files through shared server modules used by
  // page and API routes. Keep the route-wide trace until every transitive route
  // has been verified in a standalone build; omitting one would silently drop
  // publication evidence from that route's deployment bundle.
  outputFileTracingIncludes: {
    "/admin/review": [
      "./content/scholarship-drafts/*-draft.json",
      "./docs/content-status/scholarship-review-2026-10-16/blind-review-*.json",
      "./docs/reviews/scholarship-2026-10-18/status.json",
      "./content/vihaan-scholarship/pilot-01/draft.json",
      "./content/vihaan-scholarship/expansion-500/bank.draft.json",
      "./content/vihaan-scholarship/expansion-500/batch-*.draft.json",
      "./content/vihaan-scholarship/expansion-500/quality-coverage-report.json",
    ],
    "/*": ["./content/question-factory/published-manifests/*.json", "./content/publication-approvals/*", "./content/automated-approvals/*.json", "./content/automated-approvals/singapore-maths/*.json", "./content/publication-approvals/writing-prompts/*.json"],
  },
  // Landing photographs are served as AVIF where supported, WebP otherwise. 85 is the Chapter 1 hero quality.
  images: { formats: ["image/avif", "image/webp"], qualities: [75, 85] },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
    ];
  },
  /*
   * Three owner-approved route moves (public-pages Step 4): the old page
   * either moved to a new path (methodology, contact) or was replaced by
   * a nav label pointing straight at an existing route (plans). All three
   * are `permanent` so search engines and bookmarks transfer.
   */
  async redirects() {
    return [
      { source: "/methodology", destination: "/how-it-works", permanent: true },
      { source: "/plans", destination: "/pricing", permanent: true },
      { source: "/contact", destination: "/help#contact", permanent: true },
      { source: "/prototype/:path*", destination: "/", permanent: false },
    ];
  },
};

/*
 * A deployed build without Supabase authentication would run in guest-only mode; refuse to build it at all. Checked
 * only in the build phase: `next start` also loads this file, and the guest E2E suite deliberately starts the local
 * build with VERCEL_ENV=production. The running server re-checks real hosting markers at start-up
 * (src/instrumentation.ts) in case a platform builds without declaring its target.
 */
export default function config(phase: string): NextConfig {
  if (phase === PHASE_PRODUCTION_BUILD) {
    const problem = deployedBuildAuthConfigProblem(process.env);
    if (problem) throw new Error(problem);
  }
  return nextConfig;
}
