import { describe, expect, it } from "vitest";

import { EDGE_GATE_HEADER_COMPAT, edgeGateCookieValue, evaluateEdgeGate } from "@/lib/security/edge-gate";

const SECRET = "s".repeat(32);
const env = { MM_EDGE_GATE_SECRET: SECRET };

describe("edge gate", () => {
  it("is off when unconfigured", () => {
    expect(evaluateEdgeGate({ env: {}, pathname: "/" }).action).toBe("allow");
  });

  it("denies a request with no proof", () => {
    expect(evaluateEdgeGate({ env, pathname: "/" }).action).toBe("deny");
    expect(evaluateEdgeGate({ env, pathname: "/api/exam/session", header: "wrong" }).action).toBe("deny");
  });

  it("allows the header, the hashed cookie, and grants on the query secret", () => {
    expect(evaluateEdgeGate({ env, pathname: "/", header: SECRET }).action).toBe("allow");
    expect(evaluateEdgeGate({ env, pathname: "/", cookie: edgeGateCookieValue(SECRET) }).action).toBe("allow");
    expect(evaluateEdgeGate({ env, pathname: "/", cookie: SECRET }).action).toBe("deny");
    expect(evaluateEdgeGate({ env, pathname: "/", query: SECRET }).action).toBe("grant");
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
});

describe("edge gate header alias", () => {
  it("names the Vercel bypass header the hosted suites already send", () => {
    expect(EDGE_GATE_HEADER_COMPAT).toBe("x-vercel-protection-bypass");
  });
});
