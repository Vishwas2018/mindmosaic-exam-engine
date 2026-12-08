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
import { ensureVihaanFixture, resetVihaanDailySessions } from "../fixtures/vihaan-seed";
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

/**
 * Waits until streamed server content has been swapped into place. Until then React keeps the incoming
 * markup in a hidden `S:n` container, so a test id briefly matches twice.
 */
async function settled(page: Page): Promise<void> {
  await expect(page.locator('div[hidden][id^="S:"]')).toHaveCount(0);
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
    await settled(page);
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
    await settled(page);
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
    await settled(page);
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
    await settled(page);
    await expect(page.getByTestId("vihaan-parent-dashboard")).toBeVisible();
    await expect(page.getByTestId("parent-activities-count")).not.toHaveText("0");
    await context.close();
  });

  test("the student starts Today's Learning Session and is guided through the whole hour on his own", async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    await resetVihaanDailySessions();
    const context = await signedInContext(browser, VIHAAN_E2E_STUDENT.email, e2eEnv.fixturePin);
    const page = await context.newPage();
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    // One clear starting point on the dashboard. Days 1–3 came from earlier tutoring, so this is Day 4.
    await page.goto("/student/vihaan?e2e=1");
    await settled(page);
    // Next.js can hold a hidden streamed copy of the markup for a moment; assert on the visible card.
    const card = page.getByTestId("vihaan-today-card").filter({ visible: true });
    await expect(card).toContainText("Day 4");
    // Weakness-driven, not the fixed rotation: Day 1 and Day 3 reported logical deduction as hard.
    await expect(card).toContainText("Verbal Reasoning");
    await card.getByTestId("vihaan-start-today").click();
    await page.waitForURL(/\/student\/vihaan\/today/);

    // The page carries no answers, explanations or worked solutions.
    expect(await page.content()).not.toMatch(/answerKey|workedSolution|correctOptionId/);

    const welcome = page.getByTestId("daily-welcome");
    await expect(welcome).toContainText("This is Day 4");
    await expect(welcome).toContainText("Huntingtower");
    await expect(welcome).toContainText("still to be added");
    await expect(page.getByTestId("daily-focus-reason")).toContainText("logical deduction");
    await expect(page.getByTestId("daily-last-marks")).toContainText("14/25");
    await page.getByTestId("daily-continue").click();

    const answerAndCheck = async () => {
      const block = page.locator("[data-testid$='-block']");
      await block.getByRole("radio").first().check();
      const checked = page.waitForResponse((r) => r.url().includes("/api/student/vihaan/check"));
      await page.getByTestId("daily-check-answer").click();
      expect((await checked).status()).toBe(200);
      await expect(page.getByTestId("daily-feedback")).toBeVisible();
      await expect(page.getByTestId("daily-feedback")).toContainText(/Correct!|Not quite/);
    };
    const finishPracticeBlock = async (prefix: string) => {
      for (;;) {
        await answerAndCheck();
        const finish = page.getByTestId("daily-finish-block");
        if (await finish.isVisible()) {
          await finish.click();
          break;
        }
        await page.getByTestId("daily-next-question").click();
      }
      await expect(page.getByTestId(`${prefix}-saved`)).toBeVisible();
      await page.getByTestId("daily-continue").click();
    };

    // Revision warm-up with immediate feedback, saved to progress.
    await expect(page.getByTestId("daily-step-revision")).toBeVisible();
    await finishPracticeBlock("daily-revision");

    // Saving one step must not advance the day: the dashboard still says Day 4 and offers to continue.
    await page.goto("/student/vihaan?e2e=1");
    await settled(page);
    const midCard = page.getByTestId("vihaan-today-card").filter({ visible: true });
    await expect(midCard).toContainText("Day 4");
    await page.goto("/student/vihaan/today?e2e=1");
    await settled(page);
    await expect(page.getByTestId("daily-step-lesson")).toBeVisible();

    // Concept lesson, revealed step by step.
    await expect(page.getByTestId("daily-lesson")).toBeVisible();
    while (await page.getByTestId("daily-lesson-next-step").isVisible()) {
      await page.getByTestId("daily-lesson-next-step").click();
    }
    await page.getByTestId("daily-continue").click();

    // A reload in the middle of the hour resumes at the same step.
    await expect(page.getByTestId("daily-step-guided")).toBeVisible();
    await page.reload();
    await settled(page);
    await expect(page.getByTestId("daily-step-guided")).toBeVisible();

    // Guided practice with adaptive levels and feedback.
    await expect(page.getByTestId("daily-level")).toBeVisible();
    await finishPracticeBlock("daily-guided");

    // Independent timed check: no hints, no feedback until it is submitted.
    await page.getByTestId("daily-start-timed").click();
    await expect(page.getByTestId("vihaan-exam-timer")).toBeVisible();
    await expect(page.getByTestId("daily-hint")).toHaveCount(0);
    const next = page.getByRole("button", { name: "Next", exact: true });
    for (;;) {
      await page.getByRole("radio").first().check();
      if (!(await next.isVisible())) break;
      await next.click();
    }
    const timedSaved = page.waitForResponse((r) => r.url().includes("/api/student/vihaan/attempt"));
    await page.getByRole("button", { name: "Submit Exam" }).click();
    expect((await timedSaved).status()).toBe(200);
    await expect(page.getByTestId("vihaan-attempt-persisted")).toBeVisible();
    await page.getByTestId("vihaan-results-continue").click();

    // Writing: a mini-lesson, a planner, timed writing, then feedback and a rubric self-check.
    while (await page.getByTestId("daily-lesson-next-step").isVisible()) {
      await page.getByTestId("daily-lesson-next-step").click();
    }
    await page.getByTestId("daily-continue").click();
    await page.getByTestId("daily-plan-position").fill("Schools should start later in the morning");
    await page.getByTestId("daily-start-writing").click();
    await page
      .getByTestId("daily-writing-write")
      .getByRole("textbox")
      .fill(
        "Schools should start later in the morning. Tired students struggle to concentrate, because sleep matters for learning.\n\nSome people argue that sport would suffer. However, practice could move to lunchtime.",
      );
    const writingSaved = page.waitForResponse((r) => r.url().includes("/api/student/vihaan/attempt"));
    await page.getByRole("button", { name: "Submit Exam" }).click();
    expect((await writingSaved).status()).toBe(200);
    await page.getByTestId("vihaan-results-continue").click();
    await expect(page.getByTestId("daily-writing-checks")).toBeVisible();
    for (const criterion of ["punctuation", "creativity", "construction", "grammar", "spelling", "relevance"]) {
      await page.getByTestId(`daily-self-${criterion}-3`).check();
    }
    await page.getByTestId("daily-continue").click();

    // Summary with tomorrow's plan.
    await expect(page.getByTestId("daily-summary")).toBeVisible();
    await expect(page.getByTestId("daily-tomorrow")).toContainText("Tomorrow: Day 5");

    // Back on the dashboard the day is recorded as started today.
    await page.getByTestId("daily-finish").click();
    await page.waitForURL(/\/student\/vihaan(\?|$)/);
    // Every planned step is saved, so reopening today shows the finished state rather than restarting.
    await page.goto("/student/vihaan/today?e2e=1");
    await settled(page);
    await expect(page.getByTestId("daily-complete")).toContainText("Day 4 is done");
    expect(pageErrors).toEqual([]);
    await context.close();
  });
});
