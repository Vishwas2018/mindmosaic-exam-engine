import { NextResponse } from "next/server";
import { z } from "zod";

import { checkOrigin } from "@/features/auth/require-origin";
import { createClient } from "@/lib/supabase/server";
import { itemsOf, openLessons, recordAnswer } from "@/server/singapore-maths";

const bodySchema = z.object({ questionId: z.string().max(64), answer: z.number().int().min(0).max(10_000_000) }).strict();

/** Marks and records one Singapore Maths answer for the signed-in student. */
export async function POST(request: Request): Promise<NextResponse> {
  const origin = checkOrigin(request);
  if (!origin.ok) return origin.response;

  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "invalid_request" }, { status: 400 });

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (profile?.role !== "student") return NextResponse.json({ error: "students_only" }, { status: 403 });

  const item = openLessons().flatMap(itemsOf).find(({ id, phase }) => id === body.data.questionId && phase !== "example");
  if (!item) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const state = await recordAnswer(supabase, user.id, item, body.data.answer);
  return state ? NextResponse.json(state) : NextResponse.json({ error: "not_saved" }, { status: 503 });
}
