import "server-only";

import { createClient as createAdminClient } from "@supabase/supabase-js";

import { hashJson } from "@/features/question-factory/provenance/content-hash";
import { LESSONS, type Lesson } from "@/features/singapore-maths/lessons";
import { answerOf, hintOf, stepsOf, visualOf } from "@/features/singapore-maths/models";
import type { LessonPhase, QuestionState, QuestionView } from "@/features/singapore-maths/types";
import { SUPABASE_URL } from "@/lib/supabase/config";
import type { createClient } from "@/lib/supabase/server";

import { loadAutomatedApprovals } from "./automated-approval-evidence";

/** Guided practice allows three tries before the steps appear. A check question is answered once. */
const MAX_ATTEMPTS: Record<LessonPhase, number> = { guided: 3, check: 1 };

export interface SingaporeItem {
  readonly id: string;
  readonly lessonId: string;
  readonly phase: "example" | LessonPhase;
  readonly prompt: string;
  readonly unit: string;
  readonly answer: number;
  readonly steps: readonly string[];
  readonly hint: string;
  readonly visual: ReturnType<typeof visualOf>;
  /** The concept text, carried by the worked example so approving it covers the teaching too. */
  readonly idea?: readonly string[];
}

export function itemsOf(lesson: Lesson): SingaporeItem[] {
  const build = (phase: SingaporeItem["phase"], [prompt, unit, model]: Lesson["example"], index: number): SingaporeItem => {
    const id = `sg-${lesson.id}-${phase === "example" ? "e" : `${phase[0]}${index + 1}`}`;
    return {
      id, lessonId: lesson.id, phase, prompt, unit, answer: answerOf(model), steps: stepsOf(model), hint: hintOf(model),
      visual: visualOf(model, id, lesson.title), ...(phase === "example" ? { idea: lesson.idea } : {}),
    };
  };
  return [
    build("example", lesson.example, 0),
    ...lesson.guided.map((question, index) => build("guided", question, index)),
    ...lesson.check.map((question, index) => build("check", question, index)),
  ];
}

export const itemHash = (item: SingaporeItem): string => hashJson(item);

let open: readonly Lesson[] | undefined;

/** Lessons a student may see: every item, the teaching included, is approved exactly as it stands (ADR-018). */
export function openLessons(): readonly Lesson[] {
  if (open) return open;
  const { approvals, problems } = loadAutomatedApprovals("content/automated-approvals/singapore-maths");
  open = problems.length
    ? []
    : LESSONS.filter((lesson) => itemsOf(lesson).every((item) => approvals.get(item.id)?.contentHash === itemHash(item)));
  return open;
}

export const findOpenLesson = (id: string): Lesson | undefined => openLessons().find((lesson) => lesson.id === id);

type Supabase = Awaited<ReturnType<typeof createClient>>;

export interface AnswerRow {
  readonly question_id: string;
  readonly attempt: number;
  readonly answer: number;
  readonly correct: boolean;
}

/** One student's answers, oldest attempt first. RLS limits it to the student and their linked parent. Null = unavailable. */
export async function loadAnswers(supabase: Supabase, studentId: string): Promise<AnswerRow[] | null> {
  const { data, error } = await supabase
    .from("singapore_maths_answers")
    .select("question_id, attempt, answer, correct")
    .eq("student_id", studentId)
    .order("attempt");
  return error ? null : (data as AnswerRow[]);
}

export function stateOf(item: SingaporeItem, rows: readonly AnswerRow[]): QuestionState {
  const mine = rows.filter((row) => row.question_id === item.id);
  const last = mine.at(-1);
  const correct = last?.correct ?? false;
  const finished = correct || mine.length >= MAX_ATTEMPTS[item.phase as LessonPhase];
  return {
    answer: last?.answer ?? null,
    correct,
    finished,
    ...(finished ? { steps: item.steps, correctAnswer: item.answer } : last ? { hint: item.hint } : {}),
  };
}

/** What the browser may hold. The answer and steps travel only inside a finished question's state. */
export function viewOf(item: SingaporeItem, rows: readonly AnswerRow[]): QuestionView {
  return { id: item.id, prompt: item.prompt, unit: item.unit, visual: item.visual, state: stateOf(item, rows) };
}

export interface LessonProgress {
  readonly guidedFinished: number;
  readonly checkFinished: number;
  readonly checkCorrect: number;
  readonly guidedTotal: number;
  readonly checkTotal: number;
}

export function progressOf(lesson: Lesson, rows: readonly AnswerRow[]): LessonProgress {
  const items = itemsOf(lesson);
  const states = (phase: LessonPhase) => items.filter((item) => item.phase === phase).map((item) => stateOf(item, rows));
  const guided = states("guided");
  const check = states("check");
  return {
    guidedFinished: guided.filter((state) => state.finished).length,
    checkFinished: check.filter((state) => state.finished).length,
    checkCorrect: check.filter((state) => state.correct).length,
    guidedTotal: guided.length,
    checkTotal: check.length,
  };
}

/**
 * Records one answer and returns where the question now stands. The table's primary key decides a race: if two requests
 * try the same attempt, the loser simply reads what the winner recorded. Null = could not be saved.
 */
export async function recordAnswer(supabase: Supabase, studentId: string, item: SingaporeItem, answer: number): Promise<QuestionState | null> {
  const before = await loadAnswers(supabase, studentId);
  if (!before) return null;
  if (stateOf(item, before).finished) return stateOf(item, before);

  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!key || !SUPABASE_URL) return null;
  const admin = createAdminClient(SUPABASE_URL, key, { auth: { autoRefreshToken: false, persistSession: false } });
  const { error } = await admin.from("singapore_maths_answers").insert({
    student_id: studentId,
    question_id: item.id,
    attempt: before.filter((row) => row.question_id === item.id).length + 1,
    answer,
    correct: answer === item.answer,
  });
  if (error && error.code !== "23505") return null;
  const after = await loadAnswers(supabase, studentId);
  return after && stateOf(item, after);
}
