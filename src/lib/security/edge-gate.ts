import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Restricted access for a hosted DEV deployment that has no platform wall (Cloud Run is deployed publicly so Stripe
 * webhooks and Supabase auth redirects can reach it; Vercel's Deployment Protection has no equivalent here).
 *
 * MM_EDGE_GATE_SECRET set  -> every request must present the secret, as the `x-mm-edge-gate` header (automation), the
 *                             `mm_edge_gate` cookie (testers), or once via `?mm_gate=<secret>` which sets the cookie.
 * MM_EDGE_GATE_REQUIRED=1  -> a missing or short (<24 chars) secret answers 503 for everything but /api/health,
 *                             so a deployment can never fail open by losing its secret binding.
 * Neither set              -> gate is off (local runs, Vercel, CI): behaviour unchanged.
 *
 * Paths that must stay reachable by machines or by a link opened on another device are allow-listed. Each one is
 * protected by its own proof, not by this gate: the Stripe webhook verifies a signature over the raw body, and the
 * auth callbacks do nothing without a single-use Supabase token.
 */
export const EDGE_GATE_HEADER = "x-mm-edge-gate";
/** Alias so the hosted E2E suites, which already send this header on every request, run unmodified. */
export const EDGE_GATE_HEADER_COMPAT = "x-vercel-protection-bypass";
export const EDGE_GATE_COOKIE = "mm_edge_gate";
export const EDGE_GATE_QUERY = "mm_gate";
const MIN_SECRET_LENGTH = 24;

const ALLOWED_PATHS: readonly string[] = ["/api/health", "/api/stripe/webhook", "/auth/callback", "/auth/confirm"];

export type EdgeGateDecision =
  | { action: "allow" }
  | { action: "grant" }
  | { action: "deny" }
  | { action: "unavailable" };

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

/** The cookie carries a hash of the secret, never the secret itself. */
export function edgeGateCookieValue(secret: string): string {
  return createHash("sha256").update(`mm-edge-gate:${secret}`).digest("hex");
}

function matches(presented: string | null | undefined, secret: string): boolean {
  if (!presented) return false;
  return timingSafeEqual(digest(presented), digest(secret));
}

function matchesExact(presented: string | null | undefined, expected: string): boolean {
  return matches(presented, expected);
}

export function edgeGateEnabled(env: Readonly<Record<string, string | undefined>> = process.env): boolean {
  return Boolean(env.MM_EDGE_GATE_SECRET?.trim()) || env.MM_EDGE_GATE_REQUIRED === "1";
}

export function evaluateEdgeGate(input: {
  env: Readonly<Record<string, string | undefined>>;
  pathname: string;
  header?: string | null;
  cookie?: string | null;
  query?: string | null;
}): EdgeGateDecision {
  const { env, pathname } = input;
  if (!edgeGateEnabled(env)) return { action: "allow" };
  if (pathname === "/api/health") return { action: "allow" };
  const secret = env.MM_EDGE_GATE_SECRET?.trim() ?? "";
  if (secret.length < MIN_SECRET_LENGTH) return { action: "unavailable" };
  if (ALLOWED_PATHS.includes(pathname)) return { action: "allow" };
  if (matches(input.header, secret) || matchesExact(input.cookie, edgeGateCookieValue(secret))) return { action: "allow" };
  if (matches(input.query, secret)) return { action: "grant" };
  return { action: "deny" };
}
