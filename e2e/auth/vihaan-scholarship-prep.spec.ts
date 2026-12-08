/**
 * Vihaan Scholarship Prep: the pilot student's real journey through a production build against the
 * local Supabase stack. It covers the gate (anonymous and non-allowlisted refused) and the dashboard
 * payload (no answer keys or solutions before submit). The student starts a timed drill, answers,
 * reloads, resumes with answers restored, submits, and the attempt is saved with worked solutions.
 * The linked parent then sees the activity.
 *
 * The fixed-id fixture accounts (e2e/fixtures/vihaan-identities.ts) are allowlisted in
 * playwright.auth.config.ts. `?e2e=1` keeps the synthetic attempts this spec writes visible here and out
 * of every default progress view.
 */
import type { BrowserContext, Page } from "@playwright/test";

import { expect, test } from "../fixtures/auth.fixture";
import { e2eEnv } from "../fixtures/env";
import { buildAuthCookies, signInWithPassword } from "../fixtures/session-cookie";
import { ensureVihaanFixture } from "../fixtures/vihaan-seed";
import { VIHAAN_E2E_PARENT, VIHAAN_E2E_STUDENT } from "../fixtures/vihaan-identities";
import { AUTH_APP_ORIGIN } from "../../playwright.auth.config";

const ORIGIN_HEADERS = { origin: AUTH_APP_ORIGIN };

async function signedInContext(
  browser: import("@playwright/test").Browser,
  email: string,
  credential: string,
): Promise<BrowserContext> {
  const context = await browser.newContext();
  const session = await signInWithPassword(email, credential);
  await context.addCookies(buildAuthCookies(AUTH_APP_ORIGIN, e2eEnv.supabaseUrl, session));
  return context;
}

/** Answers the current question whatever its renderer: the first option, else a short typed answer. */
async function answerCurrentQuestion(page: Page): Promise<void> {
  const runner = page.getByTestId("vihaan-practice-runner");
  const radios = runner.getByRole("radio");
  if ((await radios.count()) > 0) {
    await radios.first().check();
    await expect(radios.first()).toBeChecked();
    return;
  }
  const textbox = runner.getByRole("textbox").first();
  await textbox.fill("12");
  await expect(textbox).toHaveValue("12");
}

test.describe("Vihaan Scholarship Prep — pilot journey", () => {
  // The parent check reads the attempt the student test saves, so the order is part of the journey.
  test.describe.configure({ mode: "serial" });

  test.beforeAll(async () => {
    await ensureVihaanFixture();
  });

  test("anonymous visitors are sent to sign-in", async ({ contextAs }) => {
    const page = await (await contextAs("unauthenticated")).newPage();
    await page.goto("/student/vihaan");
    await expect(page).toHaveURL(/\/sign-in/);
  });

  test("a signed-in student who is not allowlisted is refused, in the page and the API", async ({
    contextAs,
  }) => {
    const context = await contextAs("student-no-attempts");
    const page = await context.newPage();
    await page.goto("/student/vihaan");
    await expect(page).not.toHaveURL(/\/student\/vihaan/);

    const api = await context.request.post("/api/student/vihaan/attempt", {
      headers: ORIGIN_HEADERS,
      data: { questionIds: ["vihaan-anything"], responses: {} },
    });
    expect(api.status()).toBe(403);
    expect(await api.text()).not.toMatch(/answerKey|review/);
  });

  test("the allowlisted student practises, resumes after a reload, submits and sees the saved result", async ({
    browser,
  }) => {
    const context = await signedInContext(browser, VIHAAN_E2E_STUDENT.email, e2eEnv.fixturePin);
    const page = await context.newPage();

    const dashboard = await page.goto("/student/vihaan?e2e=1");
    expect(dashboard?.ok()).toBe(true);
    await expect(page.getByRole("heading", { level: 1, name: "Vihaan Scholarship Prep" })).toBeVisible();

    // Before submit the browser holds answer-free questions only.
    const html = await page.content();
    expect(html).not.toMatch(/answerKey|workedSolution|correctOptionId/);

    // Start a Mathematics drill and answer the first question.
    await page.getByTestId("vihaan-practice-numeracy").click();
    const runner = page.getByTestId("vihaan-practice-runner");
    await expect(runner).toBeVisible();
    await answerCurrentQuestion(page);

    // A reload loses nothing: the dashboard offers the unfinished session and Resume restores it.
    await page.reload();
    const banner = page.getByTestId("vihaan-resume-banner");
    await expect(banner).toBeVisible();
    await expect(banner).toContainText("1 of");
    await page.getByTestId("vihaan-resume-session").click();
    await expect(page.getByTestId("vihaan-session-resumed")).toBeVisible();
    const radios = runner.getByRole("radio");
    if ((await radios.count()) > 0) {
      await expect(radios.first()).toBeChecked();
    } else {
      await expect(runner.getByRole("textbox").first()).toHaveValue("12");
    }

    // Walk to the end and submit.
    const next = runner.getByRole("button", { name: "Next", exact: true });
    while (await next.isVisible()) {
      await next.click();
    }
    const submitted = page.waitForResponse(
      (response) =>
        response.url().includes("/api/student/vihaan/attempt") && response.request().method() === "POST",
    );
    await runner.getByRole("button", { name: "Submit Exam" }).click();
    const submitResponse = await submitted;
    expect(submitResponse.status()).toBe(200);

    await expect(page.getByTestId("diagnostic-results")).toBeVisible();
    await expect(page.getByTestId("vihaan-attempt-persisted")).toHaveText("Saved to progress");
    await expect(page.locator("[data-testid^='vihaan-worked-solution-']").first()).toBeVisible();

    // The finished session is no longer offered for resume, and the saved attempt counts as progress.
    await page.goto("/student/vihaan?e2e=1");
    await expect(page.getByTestId("vihaan-resume-banner")).toHaveCount(0);
    await context.close();
  });

  test("the attempt API rejects question ids outside the approved bank", async ({ browser }) => {
    const context = await signedInContext(browser, VIHAAN_E2E_STUDENT.email, e2eEnv.fixturePin);
    const response = await context.request.post("/api/student/vihaan/attempt", {
      headers: ORIGIN_HEADERS,
      data: { questionIds: ["not-a-real-id"], responses: {}, isSyntheticE2e: true },
    });
    expect(response.status()).toBe(400);
    await context.close();
  });

  test("the linked parent sees the student's practice", async ({ browser }) => {
    const context = await signedInContext(browser, VIHAAN_E2E_PARENT.email, e2eEnv.fixturePassword);
    const page = await context.newPage();
    await page.goto("/parent/vihaan?e2e=1");
    await expect(page.getByTestId("vihaan-parent-dashboard")).toBeVisible();
    await expect(page.getByTestId("parent-activities-count")).not.toHaveText("0");
    await context.close();
  });
});
