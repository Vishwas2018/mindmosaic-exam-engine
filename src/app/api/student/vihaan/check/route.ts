import { NextResponse } from "next/server";
import { z } from "zod";

import { checkOrigin } from "@/features/auth/require-origin";
import { getVihaanSolutionsRecord } from "@/features/scholarship-prep/content/questions/vihaan-pilot-questions";
import { isReservedMockExamQuestion } from "@/features/scholarship-prep/lib/practice";
import { isVihaanScholarshipPrepEnabledFor } from "@/features/scholarship-prep/lib/vihaan-scholarship-prep";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import { getVihaanApprovedBank } from "@/server/vihaan-practice";

export const dynamic = "force-dynamic";

const checkRequestSchema = z.object({
  questionId: z.string().min(1).max(120),
  answer: z.string().min(1).max(120),
});

export interface VihaanCheckResponse {
  readonly questionId: string;
  readonly correct: boolean;
  readonly correctOptionId: string;
  readonly explanation: string;
  readonly workedSolution: readonly string[];
}

/**
 * Guided-practice feedback for ONE answered question in the daily learning session: whether the chosen
 * option is right, the right option, the explanation and the worked solution. Only after the student has
 * committed an answer (the client locks it before calling), only multiple-choice items from the practice
 * bank, never reserved mock items, and only for the allowlisted student. Nothing is saved here: the
 * guided block is saved as one attempt through /api/student/vihaan/attempt when it ends.
 */
export async function POST(request: Request): Promise<NextResponse> {
  if (!isSupabaseConfigured) {
    return NextResponse.json({ error: "not_configured" }, { status: 503 });
  }
  const originCheck = checkOrigin(request);
  if (!originCheck.ok) return originCheck.response;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  if (!isVihaanScholarshipPrepEnabledFor(user.id)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (profile?.role !== "student") {
    return NextResponse.json({ error: "students_only" }, { status: 403 });
  }

  const parsed = checkRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_request" }, { status: 400 });

  const question = getVihaanApprovedBank(user.id).find((q) => q.id === parsed.data.questionId);
  if (!question || isReservedMockExamQuestion(question.id) || question.answerKey.kind !== "single_option") {
    return NextResponse.json({ error: "invalid_question_id" }, { status: 400 });
  }
  if (!question.options?.some((o) => o.id === parsed.data.answer)) {
    return NextResponse.json({ error: "invalid_answer" }, { status: 400 });
  }

  const solution = getVihaanSolutionsRecord([question])[question.id];
  const body: VihaanCheckResponse = {
    questionId: question.id,
    correct: parsed.data.answer === question.answerKey.optionId,
    correctOptionId: question.answerKey.optionId,
    explanation: question.explanation ?? "",
    workedSolution: solution?.workedSolution ?? [],
  };
  return NextResponse.json(body);
}
