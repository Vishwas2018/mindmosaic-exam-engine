import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * Restricted access for a hosted DEV deployment that has no platform wall (Cloud Run is deployed publicly so Stripe
 * webhooks and Supabase auth redirects can reach it; Vercel's Deployment Protection has no equivalent here).
 *
 * MM_EDGE_GATE_SECRET set  -> every request must present the secret: the `x-mm-edge-gate` header (automation), or the
 *                             `mm_edge_gate` session cookie (testers). Testers get the cookie by typing the secret into
 *                             the gate page, which POSTs it to /__edge-gate in the request BODY. The secret is never
 *                             accepted from a URL, so it cannot land in request logs, browser history or Referer.
 * MM_EDGE_GATE_REQUIRED=1  -> a missing or short (<24 chars) secret answers 503 for everything but /api/health,
 *                             so a deployment can never fail open by losing its secret binding.
 * Neither set              -> gate is off (local runs, Vercel, CI): behaviour unchanged.
 *
 * The cookie is an HMAC (keyed by the secret) over its own expiry time, so it expires server-side after 12 hours,
 * never contains the secret, and every outstanding cookie is revoked by rotating the secret.
 *
 * Paths that must stay reachable by machines or by a link opened on another device are allow-listed. Each one is
 * protected by its own proof, not by this gate: the Stripe webhook verifies a signature over the raw body, and the
 * auth callbacks do nothing without a single-use Supabase token.
 */
export const EDGE_GATE_HEADER = "x-mm-edge-gate";
/** Alias so the hosted E2E suites, which already send this header on every request, run unmodified. */
export const EDGE_GATE_HEADER_COMPAT = "x-vercel-protection-bypass";
export const EDGE_GATE_COOKIE = "mm_edge_gate";
export const EDGE_GATE_LOGIN_PATH = "/__edge-gate";
export const EDGE_GATE_COOKIE_TTL_SECONDS = 60 * 60 * 12;
const MIN_SECRET_LENGTH = 24;

const ALLOWED_PATHS: readonly string[] = ["/api/health", "/api/stripe/webhook", "/auth/callback", "/auth/confirm"];

export type EdgeGateDecision =
  | { action: "allow" }
  | { action: "login" }
  | { action: "deny" }
  | { action: "unavailable" };

type Env = Readonly<Record<string, string | undefined>>;

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

function equal(a: string, b: string): boolean {
  return timingSafeEqual(digest(a), digest(b));
}

function signature(secret: string, expiresAt: number): string {
  return createHmac("sha256", secret).update(`mm-edge-gate:v2:${expiresAt}`).digest("hex");
}

/** A session cookie value: `<expiry seconds>.<hmac>`. */
export function edgeGateCookieValue(secret: string, nowMs: number = Date.now()): string {
  const expiresAt = Math.floor(nowMs / 1000) + EDGE_GATE_COOKIE_TTL_SECONDS;
  return `${expiresAt}.${signature(secret, expiresAt)}`;
}

export function edgeGateCookieValid(cookie: string | null | undefined, secret: string, nowMs: number = Date.now()): boolean {
  if (!cookie) return false;
  const match = /^(\d{10})\.([0-9a-f]{64})$/.exec(cookie);
  if (!match) return false;
  const expiresAt = Number(match[1]);
  if (expiresAt <= Math.floor(nowMs / 1000)) return false;
  if (expiresAt > Math.floor(nowMs / 1000) + EDGE_GATE_COOKIE_TTL_SECONDS) return false;
  return equal(match[2]!, signature(secret, expiresAt));
}

export function edgeGateSecret(env: Env = process.env): string {
  return env.MM_EDGE_GATE_SECRET?.trim() ?? "";
}

/** Constant-time check of a secret presented in a header or the login form body. */
export function edgeGateSecretMatches(presented: string | null | undefined, env: Env = process.env): boolean {
  const secret = edgeGateSecret(env);
  if (!presented || secret.length < MIN_SECRET_LENGTH) return false;
  return equal(presented.trim(), secret);
}

export function edgeGateEnabled(env: Env = process.env): boolean {
  return Boolean(env.MM_EDGE_GATE_SECRET?.trim()) || env.MM_EDGE_GATE_REQUIRED === "1";
}

/** Only a same-origin absolute path may be the post-login destination. */
export function safeNextPath(value: string | null | undefined): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return "/";
  if (value.startsWith(EDGE_GATE_LOGIN_PATH)) return "/";
  return value.slice(0, 2048);
}

export function evaluateEdgeGate(input: {
  env: Env;
  pathname: string;
  header?: string | null;
  cookie?: string | null;
  nowMs?: number;
}): EdgeGateDecision {
  const { env, pathname } = input;
  if (!edgeGateEnabled(env)) return { action: "allow" };
  if (pathname === "/api/health") return { action: "allow" };
  const secret = edgeGateSecret(env);
  if (secret.length < MIN_SECRET_LENGTH) return { action: "unavailable" };
  if (pathname === EDGE_GATE_LOGIN_PATH) return { action: "login" };
  if (ALLOWED_PATHS.includes(pathname)) return { action: "allow" };
  if (input.header && equal(input.header, secret)) return { action: "allow" };
  if (edgeGateCookieValid(input.cookie, secret, input.nowMs)) return { action: "allow" };
  return { action: "deny" };
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** Minimal, script-free gate page. It names no environment, project or credential. */
export function edgeGatePage(nextPath: string, failed = false): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Restricted</title>
<style>body{font-family:system-ui,sans-serif;max-width:26rem;margin:15vh auto;padding:0 1.25rem;color:#1f2937}h1{font-size:1.25rem}label{display:block;margin:1rem 0 .4rem}input{width:100%;box-sizing:border-box;padding:.7rem;font-size:1rem;border:1px solid #9ca3af;border-radius:.4rem}button{margin-top:1rem;min-height:44px;padding:.6rem 1.2rem;font-size:1rem;border:0;border-radius:.4rem;background:#1f2937;color:#fff;cursor:pointer}p.err{color:#b91c1c}</style></head>
<body><main><h1>Restricted test environment</h1><p>Enter the access key you were given.</p>${failed ? '<p class="err" role="alert">That key was not accepted.</p>' : ""}
<form method="post" action="${EDGE_GATE_LOGIN_PATH}"><input type="hidden" name="next" value="${escapeHtml(nextPath)}"><label for="k">Access key</label><input id="k" name="key" type="password" autocomplete="current-password" required autofocus><button type="submit">Continue</button></form></main></body></html>`;
}
