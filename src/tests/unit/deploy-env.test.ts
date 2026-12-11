import { describe, expect, it } from "vitest";

import { deployEnv, isDeployedBuild, isHostedRuntime } from "@/lib/security/deploy-env";
import { clientAddress, trustedProxyHops } from "@/lib/security/rate-limit";
import { guardRequired } from "@/lib/security/guard-store";
import { deployedGateFallback } from "@/server/exam-bank";
import { practiceTokenKey } from "@/server/practice-session-token";
import { uatAssistantAvailability } from "@/features/uat-assistant/flags";
import { isWritingPreviewAllowed } from "@/features/writing/preview-gate";

const CLOUD_RUN = { K_SERVICE: "mindmosaic-dev" } as unknown as NodeJS.ProcessEnv;
const env = (o: Record<string, string | undefined>) => o as unknown as NodeJS.ProcessEnv;

describe("platform-neutral deploy environment", () => {
  it("leaves local runs and CI undeclared", () => {
    expect(deployEnv({})).toBeUndefined();
    expect(isHostedRuntime({})).toBe(false);
    expect(isDeployedBuild({})).toBe(false);
  });

  it("keeps Vercel behaviour: VERCEL_ENV is honoured as before", () => {
    expect(deployEnv({ VERCEL: "1", VERCEL_ENV: "preview" })).toBe("preview");
    expect(deployEnv({ VERCEL: "1", VERCEL_ENV: "production" })).toBe("production");
    expect(isDeployedBuild({ VERCEL_ENV: "preview" })).toBe(true);
  });

  it("treats Cloud Run with nothing declared as production (fail closed)", () => {
    expect(isHostedRuntime(CLOUD_RUN)).toBe(true);
    expect(deployEnv(CLOUD_RUN)).toBe("production");
  });

  it("accepts MM_DEPLOY_ENV=preview on Cloud Run", () => {
    expect(deployEnv({ ...CLOUD_RUN, MM_DEPLOY_ENV: "preview" })).toBe("preview");
    expect(isDeployedBuild({ ...CLOUD_RUN, MM_DEPLOY_ENV: "preview" })).toBe(true);
  });

  it("never lets the neutral variable downgrade a production signal", () => {
    expect(deployEnv({ MM_DEPLOY_ENV: "preview", VERCEL_ENV: "production" })).toBe("production");
    expect(deployEnv({ MM_DEPLOY_ENV: "preview", VERCEL_TARGET_ENV: "production" })).toBe("production");
  });

  it("treats an unrecognised MM_DEPLOY_ENV as production", () => {
    expect(deployEnv({ MM_DEPLOY_ENV: "staging" })).toBe("production");
    expect(deployEnv({ MM_DEPLOY_ENV: "  " })).toBeUndefined();
  });

  it("closes every gate on an undeclared Cloud Run service", () => {
    expect(deployedGateFallback(CLOUD_RUN)).toBe("enforce");
    expect(practiceTokenKey(CLOUD_RUN)).toBeNull();
    expect(guardRequired(CLOUD_RUN)).toBe(true);
    expect(uatAssistantAvailability(CLOUD_RUN).allowed).toBe(false);
    expect(isWritingPreviewAllowed({ ...CLOUD_RUN, NODE_ENV: "production" })).toBe(false);
  });

  it("applies address rate limiting on Cloud Run", () => {
    const request = new Request("https://x.test/", { headers: { "x-forwarded-for": "203.0.113.9" } });
    expect(clientAddress(request, CLOUD_RUN)).toBe("203.0.113.9");
    expect(clientAddress(request, env({}))).toBeNull();
  });

  it("treats an unrecognised deployment context as deployed (gates fail closed)", () => {
    expect(isDeployedBuild({ VERCEL: "1", VERCEL_ENV: "Preview" })).toBe(true);
    expect(isDeployedBuild({ VERCEL: "1", VERCEL_ENV: "staging" })).toBe(true);
    expect(deployedGateFallback({ VERCEL: "1", VERCEL_ENV: "Preview" } as unknown as NodeJS.ProcessEnv)).toBe("enforce");
    expect(isDeployedBuild({ VERCEL_ENV: "development" })).toBe(false);
    expect(isDeployedBuild({})).toBe(false);
  });

  it("on Cloud Run trusts only the hop Google appended, never a client-supplied one", () => {
    const spoofed = new Request("https://x.test/", {
      headers: { "x-forwarded-for": "198.51.100.1, 203.0.113.9", "x-real-ip": "198.51.100.2" },
    });
    expect(clientAddress(spoofed, CLOUD_RUN)).toBe("203.0.113.9");
    const realIpOnly = new Request("https://x.test/", { headers: { "x-real-ip": "198.51.100.2" } });
    expect(clientAddress(realIpOnly, CLOUD_RUN)).toBeNull();
    // Vercel overwrites the header, so its first hop stays the client.
    expect(clientAddress(spoofed, env({ VERCEL: "1" }))).toBe("198.51.100.1");
  });

  it("behind N appending proxies (e.g. Cloudflare -> Traefik) trusts the hop the outermost one wrote", () => {
    const hosted = { MM_HOSTED: "1" };
    const chain = new Request("https://x.test/", {
      headers: { "x-forwarded-for": "198.51.100.1, 203.0.113.9, 172.70.1.1" },
    });
    expect(clientAddress(chain, env(hosted))).toBe("172.70.1.1");
    expect(clientAddress(chain, env({ ...hosted, MM_TRUSTED_PROXY_HOPS: "2" }))).toBe("203.0.113.9");
    // Fewer hops than proxies: the earliest hop is used rather than nothing.
    const short = new Request("https://x.test/", { headers: { "x-forwarded-for": "203.0.113.9" } });
    expect(clientAddress(short, env({ ...hosted, MM_TRUSTED_PROXY_HOPS: "2" }))).toBe("203.0.113.9");
  });

  it("falls back to one trusted hop for any invalid MM_TRUSTED_PROXY_HOPS", () => {
    for (const value of ["0", "6", "-1", "2.5", "two", " ", "99"]) {
      expect(trustedProxyHops(env({ MM_TRUSTED_PROXY_HOPS: value }))).toBe(1);
    }
    expect(trustedProxyHops(env({}))).toBe(1);
    expect(trustedProxyHops(env({ MM_TRUSTED_PROXY_HOPS: "3" }))).toBe(3);
  });

  it("lets a declared Cloud Run DEV preview run the DEV tooling", () => {
    const dev = env({ ...CLOUD_RUN, MM_DEPLOY_ENV: "preview", PRACTICE_SESSION_SECRET: "x".repeat(40) });
    expect(uatAssistantAvailability(dev).allowed).toBe(true);
    expect(practiceTokenKey(dev)).not.toBeNull();
  });
});
