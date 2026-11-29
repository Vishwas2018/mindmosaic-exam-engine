import { describe, expect, it } from "vitest";

import {
  EDGE_GATE_COOKIE_TTL_SECONDS,
  EDGE_GATE_HEADER_COMPAT,
  EDGE_GATE_LOGIN_PATH,
  edgeGateCookieValid,
  edgeGateCookieValue,
  edgeGatePage,
  edgeGateSecretMatches,
  evaluateEdgeGate,
  safeNextPath,
} from "@/lib/security/edge-gate";

const SECRET = "s".repeat(32);
const env = { MM_EDGE_GATE_SECRET: SECRET };
const NOW = Date.UTC(2026, 10, 29, 12, 0, 0);

describe("edge gate", () => {
  it("is off when unconfigured", () => {
    expect(evaluateEdgeGate({ env: {}, pathname: "/" }).action).toBe("allow");
  });

  it("denies a request with no proof", () => {
    expect(evaluateEdgeGate({ env, pathname: "/" }).action).toBe("deny");
    expect(evaluateEdgeGate({ env, pathname: "/api/exam/session", header: "wrong" }).action).toBe("deny");
  });

  it("allows the header and a valid session cookie, never the raw secret as a cookie", () => {
    expect(evaluateEdgeGate({ env, pathname: "/", header: SECRET }).action).toBe("allow");
    const cookie = edgeGateCookieValue(SECRET, NOW);
    expect(evaluateEdgeGate({ env, pathname: "/", cookie, nowMs: NOW }).action).toBe("allow");
    expect(evaluateEdgeGate({ env, pathname: "/", cookie: SECRET, nowMs: NOW }).action).toBe("deny");
    expect(cookie).not.toContain(SECRET);
  });

  it("expires the cookie server-side and rejects tampered or foreign cookies", () => {
    const cookie = edgeGateCookieValue(SECRET, NOW);
    expect(edgeGateCookieValid(cookie, SECRET, NOW + (EDGE_GATE_COOKIE_TTL_SECONDS - 1) * 1000)).toBe(true);
    expect(edgeGateCookieValid(cookie, SECRET, NOW + EDGE_GATE_COOKIE_TTL_SECONDS * 1000)).toBe(false);
    const [exp, sig] = cookie.split(".");
    expect(edgeGateCookieValid(`${Number(exp) + 3600}.${sig}`, SECRET, NOW)).toBe(false);
    expect(edgeGateCookieValid(cookie, "t".repeat(32), NOW)).toBe(false); // rotated secret revokes every cookie
  });

  it("never accepts the secret from the URL: there is no query grant", () => {
    const decision = evaluateEdgeGate({ env, pathname: "/", query: SECRET } as Parameters<typeof evaluateEdgeGate>[0]);
    expect(decision.action).toBe("deny");
  });

  it("routes the login path to the form handler only when the gate is configured", () => {
    expect(evaluateEdgeGate({ env, pathname: EDGE_GATE_LOGIN_PATH }).action).toBe("login");
    expect(evaluateEdgeGate({ env: {}, pathname: EDGE_GATE_LOGIN_PATH }).action).toBe("allow");
    expect(evaluateEdgeGate({ env: { MM_EDGE_GATE_REQUIRED: "1" }, pathname: EDGE_GATE_LOGIN_PATH }).action).toBe("unavailable");
  });

  it("checks the posted key in constant time against a long-enough secret", () => {
    expect(edgeGateSecretMatches(SECRET, env)).toBe(true);
    expect(edgeGateSecretMatches(` ${SECRET} `, env)).toBe(true);
    expect(edgeGateSecretMatches("nope", env)).toBe(false);
    expect(edgeGateSecretMatches("short", { MM_EDGE_GATE_SECRET: "short" })).toBe(false);
  });

  it("keeps health, Stripe webhook and auth callbacks reachable without proof", () => {
    for (const pathname of ["/api/health", "/api/stripe/webhook", "/auth/callback", "/auth/confirm"]) {
      expect(evaluateEdgeGate({ env, pathname }).action).toBe("allow");
    }
    expect(evaluateEdgeGate({ env, pathname: "/api/stripe/webhook/extra" }).action).toBe("deny");
  });

  it("fails closed when required but the secret is missing or short", () => {
    expect(evaluateEdgeGate({ env: { MM_EDGE_GATE_REQUIRED: "1" }, pathname: "/" }).action).toBe("unavailable");
    expect(evaluateEdgeGate({ env: { MM_EDGE_GATE_REQUIRED: "1", MM_EDGE_GATE_SECRET: "short" }, pathname: "/" }).action).toBe("unavailable");
    expect(evaluateEdgeGate({ env: { MM_EDGE_GATE_REQUIRED: "1" }, pathname: "/api/health" }).action).toBe("allow");
  });

  it("only redirects to a same-origin path after login", () => {
    expect(safeNextPath("/parent?tab=1")).toBe("/parent?tab=1");
    for (const bad of ["https://evil.test/", "//evil.test", "/\\evil.test", "", null, `${EDGE_GATE_LOGIN_PATH}?x`]) {
      expect(safeNextPath(bad)).toBe("/");
    }
  });

  it("renders a script-free gate page that escapes the destination", () => {
    const html = edgeGatePage('/x"><script>alert(1)</script>');
    expect(html).not.toContain("<script>");
    expect(html).toContain(`action="${EDGE_GATE_LOGIN_PATH}"`);
    expect(html).toContain('method="post"');
  });
});

describe("edge gate header alias", () => {
  it("names the Vercel bypass header the hosted suites already send", () => {
    expect(EDGE_GATE_HEADER_COMPAT).toBe("x-vercel-protection-bypass");
  });
});
