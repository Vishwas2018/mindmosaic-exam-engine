import { NextResponse, type NextRequest } from "next/server";

import { buildContentSecurityPolicy } from "@/lib/security/csp";
import { EDGE_GATE_COOKIE, EDGE_GATE_HEADER, EDGE_GATE_HEADER_COMPAT, EDGE_GATE_QUERY, edgeGateCookieValue, evaluateEdgeGate } from "@/lib/security/edge-gate";
import { updateSession } from "@/lib/supabase/middleware";
import { deployEnv } from "@/lib/security/deploy-env";

// These auth pages already render per request, so Next can nonce their scripts.
const dynamicAuthRoutes = new Set(["/sign-in", "/auth/confirm", "/auth/forgot", "/auth/reset", "/staff/sign-in", "/staff/mfa"]);

function isNonProductionTarget(request: NextRequest): boolean {
  const { hostname } = request.nextUrl;
  const target = deployEnv();
  const loopback = !target && (hostname === "localhost" || hostname === "127.0.0.1");
  return target === "preview" || loopback;
}

function shouldEnforceAuthCsp(request: NextRequest): boolean {
  if (process.env.MM_DEV_AUTH_CSP_ENFORCE !== "1") return false;
  return isNonProductionTarget(request) && dynamicAuthRoutes.has(request.nextUrl.pathname);
}

// Every /admin page renders per request (src/app/admin/layout.tsx is force-dynamic), so Next nonces its
// scripts and the policy can be enforced. DEV (Preview) and loopback only; production stays report-only until
// the owner approves. MM_ADMIN_CSP_ENFORCE=0 is the kill switch if a regression ever needs a quick rollback.
function shouldEnforceAdminCsp(request: NextRequest): boolean {
  if (process.env.MM_ADMIN_CSP_ENFORCE === "0") return false;
  const { pathname } = request.nextUrl;
  if (pathname !== "/admin" && !pathname.startsWith("/admin/")) return false;
  return isNonProductionTarget(request);
}

// Local e2e/dev talks to a Supabase on loopback (e.g. 127.0.0.1:56321). Allow exactly that origin, and only when
// the app itself is on loopback with no Vercel target. Hosted policy keeps just *.supabase.co.
function localSupabaseConnectSrc(request: NextRequest): string[] {
  const { hostname } = request.nextUrl;
  if (deployEnv() || (hostname !== "localhost" && hostname !== "127.0.0.1")) return [];
  try {
    const url = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "");
    if (url.hostname !== "localhost" && url.hostname !== "127.0.0.1") return [];
    return [url.origin, `${url.protocol === "https:" ? "wss" : "ws"}://${url.host}`];
  } catch {
    return [];
  }
}

export async function proxy(request: NextRequest) {
  const gate = evaluateEdgeGate({
    env: process.env,
    pathname: request.nextUrl.pathname,
    header: request.headers.get(EDGE_GATE_HEADER) ?? request.headers.get(EDGE_GATE_HEADER_COMPAT),
    cookie: request.cookies.get(EDGE_GATE_COOKIE)?.value,
    query: request.nextUrl.searchParams.get(EDGE_GATE_QUERY),
  });
  if (gate.action === "unavailable") return new NextResponse("Service unavailable", { status: 503, headers: { "Cache-Control": "no-store" } });
  if (gate.action === "deny") return new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  if (gate.action === "grant") {
    const clean = new URLSearchParams(request.nextUrl.searchParams);
    clean.delete(EDGE_GATE_QUERY);
    const query = clean.toString();
    // Next requires an absolute Location. Behind a TLS-terminating proxy nextUrl's origin is not the public one, so
    // rebuild it from the forwarded protocol and the Host header. Only reached after the caller proved the secret.
    const proto = request.headers.get("x-forwarded-proto") === "http" ? "http" : "https";
    const host = request.headers.get("host") ?? request.nextUrl.host;
    const location = new URL(`${request.nextUrl.pathname}${query ? `?${query}` : ""}`, `${proto}://${host}`);
    const redirect = NextResponse.redirect(location, 307);
    redirect.cookies.set(EDGE_GATE_COOKIE, edgeGateCookieValue(process.env.MM_EDGE_GATE_SECRET!.trim()), {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 12,
    });
    redirect.headers.set("Cache-Control", "no-store");
    redirect.headers.set("Referrer-Policy", "no-referrer");
    return redirect;
  }
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const csp = buildContentSecurityPolicy(nonce, localSupabaseConnectSrc(request));
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  // The admin layout cannot see the URL; this lets its step-up/sign-in redirects return to the deep link the reviewer
  // asked for. Always overwritten here (a client-sent value is discarded) and re-validated by safeNextPath on use.
  requestHeaders.delete("x-mm-requested-path");
  const { pathname, search } = request.nextUrl;
  if (pathname === "/admin" || pathname.startsWith("/admin/")) {
    requestHeaders.set("x-mm-requested-path", `${pathname}${search}`);
  }

  const enforce = shouldEnforceAuthCsp(request) || shouldEnforceAdminCsp(request);
  // Next reads the request policy during dynamic rendering to nonce its scripts.
  requestHeaders.delete("Content-Security-Policy");
  if (enforce) requestHeaders.set("Content-Security-Policy", csp);

  const response = await updateSession(request, requestHeaders);
  response.headers.set(enforce ? "Content-Security-Policy" : "Content-Security-Policy-Report-Only", csp);
  return response;
}

export const config = {
  /*
   * Run on every path except Next internals and static asset files, so the
   * auth session cookie stays fresh across navigations without touching image
   * or font requests.
   */
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
