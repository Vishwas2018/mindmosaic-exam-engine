import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * 2026-12-07 admin audit, finding P0-1: a build without Supabase configuration served every Admin page, answer keys
 * included, to anonymous visitors, because requireRole() passes through when there are no accounts to check.
 */

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/config", () => ({ isSupabaseConfigured: false }));
const preview = vi.hoisted(() => ({ enabled: false }));
vi.mock("@/features/admin/preview-mode", () => ({ isAdminPreviewEnabled: vi.fn(async () => preview.enabled) }));
const nav = vi.hoisted(() => ({
  notFound: vi.fn(() => {
    throw Object.assign(new Error("NEXT_HTTP_ERROR_FALLBACK;404"), { digest: "NEXT_HTTP_ERROR_FALLBACK;404" });
  }),
  redirect: vi.fn(),
}));
vi.mock("next/navigation", () => nav);
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => {
    throw new Error("must not be reached without Supabase");
  }),
}));

import { requireRole } from "@/features/auth/require-role";

describe("requireRole without Supabase configuration", () => {
  beforeEach(() => {
    preview.enabled = false;
    nav.notFound.mockClear();
  });

  it("refuses the Admin workspace outright (404), so no admin data is ever read", async () => {
    await expect(requireRole("admin", "/admin/questions")).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
    expect(nav.notFound).toHaveBeenCalledTimes(1);
  });

  it("still allows the loopback-only synthetic preview", async () => {
    preview.enabled = true;
    await expect(requireRole("admin", "/admin")).resolves.toEqual({ configured: false });
  });

  it.each(["student", "parent", "teacher"] as const)(
    "keeps the honest not-configured pass-through for %s (those pages hold no secrets)",
    async (role) => {
      await expect(requireRole(role, `/${role}`)).resolves.toEqual({ configured: false });
      expect(nav.notFound).not.toHaveBeenCalled();
    },
  );
});

function pagesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return pagesUnder(full);
    return name === "page.tsx" ? [full] : [];
  });
}

describe("every Admin page checks the role itself", () => {
  const pages = pagesUnder(path.join(process.cwd(), "src/app/admin"));

  it("finds the admin pages", () => {
    expect(pages.length).toBeGreaterThanOrEqual(14);
  });

  /*
   * The layout gate is skipped on a client-side (RSC) navigation that shares the /admin layout, which the audit
   * reproduced against a production build. So each page must call requireAdminPage() as its first statement,
   * before it reads any data.
   */
  it.each(pages.map((p) => [path.relative(process.cwd(), p).replace(/\\/g, "/"), p]))(
    "%s calls requireAdminPage before anything else",
    (_label, file) => {
      const source = readFileSync(file, "utf8");
      expect(source).toMatch(/import \{ requireAdminPage \} from "@\/server\/admin-page-guard";/);
      const body = /export default async function \w+\([\s\S]*?\) \{\n([\s\S]*)$/.exec(source)?.[1] ?? "";
      const firstStatement = body.split("\n").find((line) => line.trim() && !line.trim().startsWith("//") && !line.trim().startsWith("/*") && !line.trim().startsWith("*"));
      expect(firstStatement?.trim()).toMatch(/^await requireAdminPage\("\/admin[^"]*"\);$/);
    },
  );
});
