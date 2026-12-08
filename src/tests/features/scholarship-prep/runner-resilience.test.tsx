import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buildExamResult, type SubmissionReason } from "@/features/exam-engine/scoring";
import { toCandidateQuestions, type ExamResponses } from "@/features/exam-engine/types";
import { VihaanDiagnosticExamRunner } from "@/features/scholarship-prep/components/DiagnosticExamRunner";
import { VihaanDashboard } from "@/features/scholarship-prep/components/VihaanDashboard";
import {
  getVihaanSolutionsRecord,
  MATH_QUESTIONS,
} from "@/features/scholarship-prep/content/questions/vihaan-pilot-questions";
import {
  readVihaanSnapshot,
  vihaanSnapshotStorageKey,
  VIHAAN_SNAPSHOT_VERSION,
  writeVihaanSnapshot,
} from "@/features/scholarship-prep/lib/session-snapshot";
import type { Question } from "@/schemas/question.schema";

const STUDENT_ID = "vihaan-resilience-student";
const fixture: Question[] = [MATH_QUESTIONS[0]!, MATH_QUESTIONS[1]!].map((q) => ({
  ...q,
  status: "published" as const,
}));
const candidates = toCandidateQuestions(fixture);
const ids = fixture.map((q) => q.id);
const storageKey = vihaanSnapshotStorageKey(STUDENT_ID, "dashboard");

type MockReply = { kind: "scored"; persisted: boolean } | { kind: "network_error" } | { kind: "rejected" };

function mockAttemptServer(replies: MockReply[]) {
  const bodies: Record<string, unknown>[] = [];
  const byId = new Map(fixture.map((q) => [q.id, q]));
  const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
    const body = JSON.parse(String(init?.body)) as {
      questionIds: string[];
      responses: ExamResponses;
      startedAt: number;
      submittedAt: number;
      submissionReason?: SubmissionReason;
    };
    bodies.push(body as unknown as Record<string, unknown>);
    const reply = replies[Math.min(bodies.length - 1, replies.length - 1)]!;
    if (reply.kind === "network_error") throw new TypeError("Failed to fetch");
    if (reply.kind === "rejected") {
      return new Response(JSON.stringify({ error: "forbidden" }), { status: 403 });
    }
    const selected = body.questionIds.map((id) => byId.get(id)!);
    const result = buildExamResult(selected, body.responses, {
      startedAt: body.startedAt,
      submittedAt: body.submittedAt,
      submissionReason: body.submissionReason ?? "user_submitted",
    });
    return new Response(
      JSON.stringify({
        persisted: reply.persisted,
        result,
        review: { questions: selected, solutionsById: getVihaanSolutionsRecord(selected) },
      }),
      { status: reply.persisted ? 200 : 500 },
    );
  });
  return { spy, bodies };
}

async function answerFirstAndAdvance(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByText(/club has 84 badges/i);
  await user.click(screen.getByRole("radio", { name: /^45$/ }));
  await user.click(screen.getByRole("button", { name: "Next" }));
  await screen.findByText(/Red and blue tiles are in the ratio 3:5/i);
}

describe("Vihaan runner: autosave, resume and failure handling", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
    window.localStorage.clear();
  });

  it("autosaves answers and restores them, with position, after the runner is torn down (refresh)", async () => {
    const user = userEvent.setup();
    const first = render(
      <VihaanDiagnosticExamRunner questions={candidates} subject="numeracy" storageKey={storageKey} />,
    );
    await answerFirstAndAdvance(user);

    const saved = readVihaanSnapshot(storageKey);
    expect(saved?.questionIds).toEqual(ids);
    expect(saved?.currentIndex).toBe(1);
    expect(Object.keys(saved?.responses ?? {})).toEqual([ids[0]]);
    expect(window.localStorage.getItem(storageKey)).not.toMatch(/answerKey|explanation|optionId/);

    first.unmount();
    render(<VihaanDiagnosticExamRunner questions={candidates} subject="numeracy" storageKey={storageKey} />);

    expect(await screen.findByTestId("vihaan-session-resumed")).toBeInTheDocument();
    expect(screen.getByText(/Red and blue tiles are in the ratio 3:5/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Previous" }));
    expect(screen.getByRole("radio", { name: /^45$/ })).toBeChecked();
  });

  it("does not restore a snapshot that belongs to a different question set", async () => {
    writeVihaanSnapshot(storageKey, {
      version: VIHAAN_SNAPSHOT_VERSION,
      sessionKey: "other",
      title: "Other",
      subject: "numeracy",
      attemptMode: "practice",
      questionIds: ["vihaan-p01-m03"],
      responses: { "vihaan-p01-m03": "a" },
      currentIndex: 0,
      startedAt: Date.now() - 1000,
      savedAt: Date.now(),
    });
    render(<VihaanDiagnosticExamRunner questions={candidates} subject="numeracy" storageKey={storageKey} />);
    await screen.findByText(/club has 84 badges/i);
    expect(screen.queryByTestId("vihaan-session-resumed")).not.toBeInTheDocument();
    // Starting this session replaces the other snapshot.
    expect(readVihaanSnapshot(storageKey)?.questionIds).toEqual(ids);
  });

  it("keeps the session open with every answer when the submission fails, then submits on retry", async () => {
    const user = userEvent.setup();
    const server = mockAttemptServer([{ kind: "network_error" }, { kind: "scored", persisted: true }]);
    render(<VihaanDiagnosticExamRunner questions={candidates} subject="numeracy" storageKey={storageKey} />);
    await answerFirstAndAdvance(user);
    await user.click(screen.getByRole("radio", { name: /^64$/ }));
    await user.click(screen.getByRole("button", { name: "Submit Exam" }));

    expect(await screen.findByTestId("vihaan-submit-error")).toHaveTextContent(/answers are still here/i);
    expect(screen.queryByTestId("diagnostic-results")).not.toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /^64$/ })).toBeChecked();
    expect(readVihaanSnapshot(storageKey)).not.toBeNull();

    await user.click(screen.getByRole("button", { name: "Submit Exam" }));
    const results = await screen.findByTestId("diagnostic-results");
    expect(within(results).getByText("50% accuracy")).toBeInTheDocument();
    expect(within(results).getByTestId("vihaan-attempt-persisted")).toBeInTheDocument();
    expect(server.bodies).toHaveLength(2);
    expect(server.bodies[1]).toMatchObject({ responses: { [ids[0]!]: "b", [ids[1]!]: "a" } });
    // A scored submission ends the autosaved session.
    expect(readVihaanSnapshot(storageKey)).toBeNull();
  });

  it("treats a refused (unscored) submission like a failed one: the answers stay", async () => {
    const user = userEvent.setup();
    mockAttemptServer([{ kind: "rejected" }]);
    render(<VihaanDiagnosticExamRunner questions={candidates} subject="numeracy" />);
    await answerFirstAndAdvance(user);
    await user.click(screen.getByRole("button", { name: "Submit Exam" }));
    expect(await screen.findByTestId("vihaan-submit-error")).toHaveTextContent(/forbidden/);
    expect(screen.queryByTestId("diagnostic-results")).not.toBeInTheDocument();
  });

  it("shows results when the attempt was scored but not saved, and lets the student retry the save", async () => {
    const user = userEvent.setup();
    const server = mockAttemptServer([
      { kind: "scored", persisted: false },
      { kind: "scored", persisted: true },
    ]);
    render(<VihaanDiagnosticExamRunner questions={candidates} subject="numeracy" />);
    await answerFirstAndAdvance(user);
    await user.click(screen.getByRole("button", { name: "Submit Exam" }));

    const results = await screen.findByTestId("diagnostic-results");
    expect(within(results).getByTestId("vihaan-attempt-save-error")).toHaveTextContent("Could not sync to server");
    expect(within(results).getByTestId(`vihaan-worked-solution-${ids[0]}`)).toBeInTheDocument();

    await user.click(within(results).getByTestId("vihaan-attempt-retry-save"));
    expect(await within(results).findByTestId("vihaan-attempt-persisted")).toBeInTheDocument();
    expect(server.bodies[1]).toEqual(server.bodies[0]);
  });

  it("on resume after the timer ran out, submits the saved answers as timer_expired", async () => {
    const server = mockAttemptServer([{ kind: "scored", persisted: true }]);
    const now = Date.now();
    writeVihaanSnapshot(storageKey, {
      version: VIHAAN_SNAPSHOT_VERSION,
      sessionKey: "sectional-numeracy-1",
      title: "Timed drill",
      subject: "numeracy",
      attemptMode: "sectional",
      durationMinutes: 15,
      questionIds: ids,
      responses: { [ids[0]!]: "b" },
      currentIndex: 1,
      startedAt: now - 20 * 60_000,
      savedAt: now - 10 * 60_000,
    });
    render(
      <VihaanDiagnosticExamRunner
        questions={candidates}
        subject="numeracy"
        attemptMode="sectional"
        durationMinutes={15}
        storageKey={storageKey}
      />,
    );
    const results = await screen.findByTestId("diagnostic-results");
    expect(within(results).getByText("50% accuracy")).toBeInTheDocument();
    expect(server.bodies).toHaveLength(1);
    expect(server.bodies[0]).toMatchObject({
      submissionReason: "timer_expired",
      responses: { [ids[0]!]: "b" },
      submittedAt: now - 20 * 60_000 + 15 * 60_000,
    });
  });

  it("dashboard offers an unfinished session for resume, and Discard clears it", async () => {
    const user = userEvent.setup();
    const student = {
      userId: STUDENT_ID,
      displayName: "Vihaan",
      yearLevel: 6,
      onboardingCompleted: true,
      diagnosticCompleted: true,
      interests: [],
      weeklyGoalMinutes: 360,
    };
    writeVihaanSnapshot(storageKey, {
      version: VIHAAN_SNAPSHOT_VERSION,
      sessionKey: "practice-numeracy-1",
      title: "Mathematics",
      subject: "numeracy",
      attemptMode: "practice",
      questionIds: ids,
      responses: { [ids[0]!]: "b" },
      currentIndex: 1,
      startedAt: Date.now() - 60_000,
      savedAt: Date.now(),
    });

    const view = render(<VihaanDashboard student={student} questions={candidates} outcomes={[]} />);
    const banner = await screen.findByTestId("vihaan-resume-banner");
    expect(banner).toHaveTextContent("Unfinished session: Mathematics");
    expect(banner).toHaveTextContent("1 of 2 answered");

    await user.click(within(banner).getByTestId("vihaan-resume-session"));
    expect(await screen.findByTestId("vihaan-session-resumed")).toBeInTheDocument();
    expect(screen.getByText(/Red and blue tiles are in the ratio 3:5/i)).toBeInTheDocument();

    // "Save & exit" keeps the work and the banner comes back.
    await user.click(screen.getByRole("button", { name: "Save & exit" }));
    const again = await screen.findByTestId("vihaan-resume-banner");
    await user.click(within(again).getByTestId("vihaan-discard-session"));
    expect(screen.queryByTestId("vihaan-resume-banner")).not.toBeInTheDocument();
    expect(readVihaanSnapshot(storageKey)).toBeNull();
    view.unmount();
  }, 20_000);

  it("dashboard ignores a snapshot whose questions are no longer served", async () => {
    writeVihaanSnapshot(storageKey, {
      version: VIHAAN_SNAPSHOT_VERSION,
      sessionKey: "gone",
      title: "Gone",
      subject: "numeracy",
      attemptMode: "practice",
      questionIds: ["vihaan-e500-m069"],
      responses: {},
      currentIndex: 0,
      startedAt: Date.now() - 60_000,
      savedAt: Date.now(),
    });
    await act(async () => {
      render(
        <VihaanDashboard
          student={{
            userId: STUDENT_ID,
            displayName: "Vihaan",
            yearLevel: 6,
            onboardingCompleted: true,
            diagnosticCompleted: true,
            interests: [],
            weeklyGoalMinutes: 360,
          }}
          questions={candidates}
          outcomes={[]}
        />,
      );
    });
    expect(screen.queryByTestId("vihaan-resume-banner")).not.toBeInTheDocument();
    expect(readVihaanSnapshot(storageKey)).toBeNull();
  });
});
