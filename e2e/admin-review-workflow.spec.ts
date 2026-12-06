import { expect, test } from "@playwright/test";

/*
 * Guest suite: this build has no Supabase configuration, so there are no accounts and the Admin workspace must not
 * exist at all. The 2026-12-07 admin audit found every admin page except /admin/review open to anonymous visitors in
 * this state, answer keys included (finding P0-1). Every route is now a 404 with nothing from the question banks in
 * the response. Authenticated mobile reflow of /admin/review is covered by e2e/auth/admin-draft-review.spec.ts.
 */
const ADMIN_ROUTES = [
  "/admin",
  "/admin?view=overview",
  "/admin/questions",
  "/admin/questions/g3-nap-num-data-001",
  "/admin/questions/g3-nap-num-data-001/approval",
  "/admin/publication",
  "/admin/publication?check=g3-nap-num-data-001",
  "/admin/papers",
  "/admin/papers/naplan-y3-numeracy-full",
  "/admin/activity",
  "/admin/writing",
  "/admin/support",
  "/admin/review",
  "/admin/review?bank=vihaan-scholarship-500",
  "/admin/review?bank=../../etc/passwd",
  "/admin/operations",
  "/admin/analytics",
  "/admin/intelligence",
];

/* Text that only appears when admin data was rendered: a known authored stem, its answer section, admin chrome. */
const LEAK_MARKERS = [
  "Which fruit did exactly 9 students choose",
  "Answer key and explanation",
  "Authorized Admin",
  "SOLAR is to SUN",
  "vihaan-e500-m001",
  "vihaan-p01-m01",
  '"optionId"',
  "answerKey",
];

test.describe("Admin workspace fails closed when Supabase auth is unconfigured", () => {
  for (const url of ADMIN_ROUTES) {
    test(`${url} is a 404 with no admin data`, async ({ page, request }) => {
      const html = await request.get(url, { headers: { accept: "text/html" }, maxRedirects: 0 });
      expect(html.status()).toBe(404);
      const body = await html.text();
      for (const marker of LEAK_MARKERS) expect(body).not.toContain(marker);

      // The client-side (RSC) navigation request must not leak anything either.
      const rsc = await request.get(url, { headers: { RSC: "1" }, maxRedirects: 3 });
      const flight = await rsc.text();
      for (const marker of LEAK_MARKERS) expect(flight).not.toContain(marker);

      const response = await page.goto(url);
      expect(response?.status()).toBe(404);
      for (const marker of LEAK_MARKERS.slice(0, 5)) await expect(page.getByText(marker)).toHaveCount(0);
    });
  }
});
