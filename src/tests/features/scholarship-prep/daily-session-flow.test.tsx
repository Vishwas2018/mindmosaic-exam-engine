import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buildExamResult, type SubmissionReason } from "@/features/exam-engine/scoring";
import { toCandidateQuestions, type ExamResponses } from "@/features/exam-engine/types";
import { VihaanDailySession } from "@/features/scholarship-prep/components/daily/VihaanDailySession";
import {
  getVerifiedVihaanAllPublishedQuestions,
  getVihaanSolutionsRecord,
} from "@/features/scholarship-prep/content/questions/vihaan-pilot-questions";
import { dailyProgressStorageKey } from "@/features/scholarship-prep/lib/daily-progress";
import { buildDailyPlan } from "@/features/scholarship-prep/lib/daily-session";
import { EMPTY_HISTORY_SIGNALS } from "@/features/scholarship-prep/lib/learning-history";

const USER = "daily-flow-student";
const bank = getVerifiedVihaanAllPublishedQuestions();
const byId = new Map(bank.map((q) => [q.id, q]));
const candidates = toCandidateQuestions(bank);
const plan = buildDailyPlan({
  bank,
  outcomes: [],
  history: { ...EMPTY_HISTORY_SIGNALS, lastCompletedDay: 3, daysAwaitingResults: [1, 2, 3] },
  day: 4,
  date: "2026-12-09",
  seed: USER,
});

interface AttemptBody {
  questionIds: string[];
  responses: ExamResponses;
  startedAt: number;
  submittedAt: number;
  submissionReason?: SubmissionReason;
  mode: string;
  daily?: { day: number; date: string; step: string };
}

/** A stand-in server: checks and scores with the real answer keys, never exposing them up front. */
function mockServer() {
  const attempts: AttemptBody[] = [];
  const checks: { questionId: string; answer: string }[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    const body = JSON.parse(String(init?.body));
    if (url.endsWith("/api/student/vihaan/check")) {
      checks.push(body);
      const q = byId.get(body.questionId)!;
      if (q.answerKey.kind !== "single_option") throw new Error("not mcq");
      return new Response(
        JSON.stringify({
          questionId: q.id,
          correct: body.answer === q.answerKey.optionId,
          correctOptionId: q.answerKey.optionId,
          explanation: q.explanation,
          workedSolution: getVihaanSolutionsRecord([q])[q.id]?.workedSolution ?? [],
        }),
      );
    }
    attempts.push(body as AttemptBody);
    const selected = (body as AttemptBody).questionIds.map((id) => byId.get(id)!);
    const result = buildExamResult(selected, body.responses, {
      startedAt: body.startedAt,
      submittedAt: body.submittedAt,
      submissionReason: body.submissionReason ?? "user_submitted",
    });
    return new Response(
      JSON.stringify({
        persisted: true,
        sessionId: "s",
        attemptId: "a",
        result,
        review: { questions: selected, solutionsById: getVihaanSolutionsRecord(selected) },
      }),
    );
  });
  return { attempts, checks };
}

function renderSession() {
  return render(
    <VihaanDailySession
      userId={USER}
      displayName="Vihaan Test"
      serverPlan={plan}
      bank={candidates}
      stepsDoneToday={[]}
      historyNotice="Days 1, 2, 3 were completed with your tutor before MindMosaic."
    />,
  );
}

async function answerAndCheck(user: ReturnType<typeof userEvent.setup>, last: boolean) {
  const block = screen.getByTestId(/daily-(revision|guided)-block/);
  const radios = await within(block).findAllByRole("radio");
  await user.click(radios[0]!);
  await user.click(screen.getByTestId("daily-check-answer"));
  await screen.findByTestId("daily-feedback");
  await user.click(screen.getByTestId(last ? "daily-finish-block" : "daily-next-question"));
}

describe("Vihaan daily learning session: the whole hour, step by step", () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("guides through every step with feedback, a timed check, writing and tomorrow's plan, saving each part", async () => {
    const user = userEvent.setup();
    const server = mockServer();
    renderSession();

    // Welcome: personalised objectives, exam target and the history notice.
    const welcome = await screen.findByTestId("daily-welcome");
    expect(welcome).toHaveTextContent("Hi Vihaan! This is Day 4");
    expect(welcome).toHaveTextContent("66 days to go");
    expect(within(screen.getByTestId("daily-objectives")).getAllByRole("listitem").length).toBeGreaterThanOrEqual(4);
    expect(welcome).toHaveTextContent("Days 1, 2, 3 were completed with your tutor");
    await user.click(screen.getByTestId("daily-continue"));

    // Revision warm-up: one at a time, immediate feedback with explanation, then saved.
    await screen.findByTestId("daily-step-revision");
    for (let i = 0; i < plan.revision.questionIds.length; i += 1) {
      await answerAndCheck(user, i === plan.revision.questionIds.length - 1);
    }
    await screen.findByTestId("daily-revision-saved");
    expect(server.checks).toHaveLength(plan.revision.questionIds.length);
    await user.click(screen.getByTestId("daily-continue"));

    // Lesson: the worked example is revealed step by step before moving on.
    await screen.findByTestId("daily-lesson");
    expect(screen.getByTestId("daily-continue")).toBeDisabled();
    while (screen.queryByTestId("daily-lesson-next-step")) {
      await user.click(screen.getByTestId("daily-lesson-next-step"));
    }
    await user.click(screen.getByTestId("daily-continue"));

    // Guided practice: a hint is available before answering, then adaptive questions with feedback.
    await screen.findByTestId("daily-step-guided");
    await user.click(await screen.findByTestId("daily-hint"));
    expect(screen.getByTestId("daily-hint-text")).toBeInTheDocument();
    for (let i = 0; i < plan.guided.count; i += 1) {
      await answerAndCheck(user, i === plan.guided.count - 1);
    }
    await screen.findByTestId("daily-guided-saved");
    await user.click(screen.getByTestId("daily-continue"));

    // Timed check: independent, no hints, feedback only after submitting.
    await screen.findByTestId("daily-timed-intro");
    await user.click(screen.getByTestId("daily-start-timed"));
    expect(screen.queryByTestId("daily-hint")).toBeNull();
    expect(screen.getByTestId("vihaan-exam-timer")).toBeInTheDocument();
    for (let i = 0; i < plan.timed.count; i += 1) {
      const radios = await screen.findAllByRole("radio");
      await user.click(radios[0]!);
      if (i < plan.timed.count - 1) await user.click(screen.getByRole("button", { name: "Next" }));
    }
    expect(screen.queryByTestId("daily-feedback")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Submit Exam" }));
    await screen.findByText("Timed check results");
    await user.click(screen.getByTestId("vihaan-results-continue"));

    // Writing lesson, then plan and timed writing.
    await screen.findByTestId("daily-step-writing_lesson");
    while (screen.queryByTestId("daily-lesson-next-step")) {
      await user.click(screen.getByTestId("daily-lesson-next-step"));
    }
    await user.click(screen.getByTestId("daily-continue"));
    await screen.findByTestId("daily-writing-plan");
    expect(screen.getByTestId("daily-plan-timer")).toBeInTheDocument();
    await user.type(screen.getByTestId("daily-plan-character"), "Mira, wants to catch the bus");
    await user.click(screen.getByTestId("daily-start-writing"));
    await screen.findByTestId("daily-writing-write");
    expect(screen.getByText(/Mira, wants to catch the bus/)).toBeInTheDocument();
    await user.type(
      screen.getByRole("textbox"),
      'mira stood at the gate. "Not today," she said.{enter}{enter}It was very very very cold.',
    );
    await user.click(screen.getByRole("button", { name: "Submit Exam" }));
    await screen.findByText("Your writing is saved");
    await user.click(screen.getByTestId("vihaan-results-continue"));

    // Feedback: automatic editing checks plus a self-check on the marking rubric.
    const checks = await screen.findByTestId("daily-writing-checks");
    expect(checks).toHaveTextContent(/Aim for about 250/);
    expect(screen.getByTestId("daily-continue")).toBeDisabled();
    for (const criterion of ["punctuation", "creativity", "construction", "grammar", "spelling", "relevance"]) {
      await user.click(screen.getByTestId(`daily-self-${criterion}-3`));
    }
    await user.click(screen.getByTestId("daily-continue"));

    // Summary: results, strengths, what to work on and tomorrow's plan.
    const summary = await screen.findByTestId("daily-summary");
    expect(summary).toHaveTextContent("Timed check");
    expect(summary).toHaveTextContent(/Writing\s*\d+ words, saved for marking/);
    expect(screen.getByTestId("daily-tomorrow")).toHaveTextContent("Tomorrow: Day 5, Mathematics");

    // Every part was saved to progress with its day and step.
    expect(server.attempts.map((a) => [a.mode, a.daily?.step, a.daily?.day, a.daily?.date])).toEqual([
      ["practice", "revision", 4, "2026-12-09"],
      ["practice", "guided", 4, "2026-12-09"],
      ["sectional", "timed", 4, "2026-12-09"],
      ["writing", "writing", 4, "2026-12-09"],
    ]);
    // Questions answered in guided practice went to the server only as the student's own answers.
    for (const attempt of server.attempts) {
      expect(JSON.stringify(attempt)).not.toMatch(/answerKey|workedSolution|explanation/);
    }
  }, 60_000);

  it("never puts answers or explanations in the page before they are checked", () => {
    const html = JSON.stringify(candidates);
    expect(html).not.toMatch(/answerKey|workedSolution|optionId/);
  });

  it("resumes at the same step with the same answers after a reload", async () => {
    const user = userEvent.setup();
    mockServer();
    const first = renderSession();
    await user.click(await screen.findByTestId("daily-continue"));
    await screen.findByTestId("daily-step-revision");
    await answerAndCheck(user, false);
    const firstId = plan.revision.questionIds[0]!;
    first.unmount();

    renderSession();
    await screen.findByTestId("daily-step-revision");
    // The checked question is kept; the next unanswered one is shown.
    const saved = JSON.parse(window.localStorage.getItem(dailyProgressStorageKey(USER))!);
    expect(saved.revision.feedback[firstId]).toBeDefined();
    expect(screen.getByText(`Question 2 of ${plan.revision.questionIds.length}`)).toBeInTheDocument();
  });

  it("keeps the answer and says so when checking fails", async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));
    renderSession();
    await user.click(await screen.findByTestId("daily-continue"));
    const radios = await within(await screen.findByTestId("daily-revision-block")).findAllByRole("radio");
    await user.click(radios[0]!);
    await user.click(screen.getByTestId("daily-check-answer"));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/your answer is kept/));
    expect(radios[0]).toBeChecked();
  });
});
