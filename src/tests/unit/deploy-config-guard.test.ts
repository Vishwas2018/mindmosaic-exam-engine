import { describe, expect, it } from "vitest";

import { deployedAuthConfigProblem, deployedBuildAuthConfigProblem } from "@/lib/security/deploy-config-guard";

const SUPABASE = { NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co", NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon" };

describe("deployed builds must have authentication configured", () => {
  describe("build checkpoint (next.config.ts)", () => {
    it.each([
      ["Vercel production", { VERCEL: "1", VERCEL_ENV: "production" }],
      ["Vercel preview", { VERCEL: "1", VERCEL_ENV: "preview" }],
      ["Cloud Run image build (declares MM_DEPLOY_ENV)", { MM_DEPLOY_ENV: "preview" }],
      ["unknown declared target", { MM_DEPLOY_ENV: "staging" }],
    ])("refuses %s without Supabase", (_label, env) => {
      expect(deployedBuildAuthConfigProblem(env)).toMatch(/Refusing to build/);
    });

    it("treats a blank value as missing", () => {
      expect(
        deployedBuildAuthConfigProblem({ VERCEL_ENV: "production", NEXT_PUBLIC_SUPABASE_URL: " ", NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon" }),
      ).not.toBeNull();
    });

    it("allows a deployed build that has Supabase configured", () => {
      expect(deployedBuildAuthConfigProblem({ VERCEL: "1", VERCEL_ENV: "production", ...SUPABASE })).toBeNull();
    });

    it.each([
      ["local build", {}],
      ["CI guest-only build", { CI: "true" }],
      ["Vercel development", { VERCEL_ENV: "development" }],
    ])("leaves a %s alone", (_label, env) => {
      expect(deployedBuildAuthConfigProblem(env)).toBeNull();
    });
  });

  describe("runtime checkpoint (instrumentation.ts)", () => {
    it.each([
      ["Vercel", { VERCEL: "1", VERCEL_ENV: "production" }],
      ["Cloud Run", { K_SERVICE: "mindmosaic-dev", MM_DEPLOY_ENV: "preview" }],
      ["any container from the image", { MM_HOSTED: "1" }],
    ])("refuses to start on %s without Supabase", (_label, env) => {
      expect(deployedAuthConfigProblem(env, false, "runtime")).toMatch(/Refusing to start/);
    });

    it("starts on a hosted platform when Supabase is configured", () => {
      expect(deployedAuthConfigProblem({ VERCEL: "1", VERCEL_ENV: "production" }, true, "runtime")).toBeNull();
    });

    it("does not stop the guest E2E suite, which starts the local build with only VERCEL_ENV=production", () => {
      expect(deployedAuthConfigProblem({ VERCEL_ENV: "production" }, false, "runtime")).toBeNull();
    });
  });
});
