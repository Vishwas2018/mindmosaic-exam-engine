import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { VisualRenderer } from "@/features/exam-engine/visual-renderers";
import { QuestionSet } from "@/features/singapore-maths/QuestionSet";
import { asVisual } from "@/features/singapore-maths/types";
import { StudentPortalShell } from "@/features/student/components/StudentPortalShell";
import { fetchStudentPortalShellData } from "@/features/student/components/student-portal-shell-data";
import { requireStudent } from "@/features/student/require-student";
import { createClient } from "@/lib/supabase/server";
import { findOpenLesson, itemsOf, loadAnswers, viewOf } from "@/server/singapore-maths";

export const metadata: Metadata = { title: "Singapore Maths lesson" };
export const dynamic = "force-dynamic";

function Card({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="min-w-0 rounded-2xl border border-royal/15 bg-white p-5 sm:p-6">
      <h2 id={id} className="text-xl font-bold text-mm-ink">{title}</h2>
      <div className="mt-3 space-y-3 text-mm-ink">{children}</div>
    </section>
  );
}

export default async function SingaporeMathsLessonPage({ params }: { params: Promise<{ lesson: string }> }) {
  const student = await requireStudent();
  const lesson = findOpenLesson((await params).lesson);
  if (!lesson) redirect("/student/singapore-maths");

  const [shellData, answers] = await Promise.all([
    fetchStudentPortalShellData(student),
    createClient().then((supabase) => loadAnswers(supabase, student.userId)),
  ]);
  const items = itemsOf(lesson);
  const example = items.find((item) => item.phase === "example")!;
  const questions = (phase: "guided" | "check") => items.filter((item) => item.phase === phase).map((item) => viewOf(item, answers ?? []));

  return (
    <StudentPortalShell active="singaporeMaths" breadcrumbLabel="Singapore Maths" student={student} shellData={shellData}>
      <header>
        <Link href="/student/singapore-maths" className="text-sm font-bold text-royal underline">All Singapore Maths lessons</Link>
        <h1 className="mt-2 text-2xl font-bold text-mm-ink sm:text-3xl">{lesson.title}</h1>
        <p className="mt-1 text-mm-ink-soft">Year {lesson.year}</p>
      </header>

      <Card id="idea" title="The idea">
        {lesson.idea.map((paragraph) => <p key={paragraph} className="max-w-prose text-lg">{paragraph}</p>)}
      </Card>

      <Card id="example" title="Worked example">
        <p className="max-w-prose text-lg">{example.prompt}</p>
        <VisualRenderer visual={asVisual(example.visual)} />
        <ol className="max-w-prose list-decimal space-y-1 pl-5">
          {example.steps.map((step) => <li key={step}>{step}</li>)}
        </ol>
        <p className="font-bold">Answer: {example.answer} {example.unit}</p>
      </Card>

      {answers === null ? (
        <Card id="unavailable" title="Practice">
          <p>We can&apos;t load your saved answers right now. Please try again later.</p>
        </Card>
      ) : (
        <>
          <Card id="practice" title="Your turn">
            <p className="text-mm-ink-soft">You get three tries at each question, with a hint to help.</p>
            <QuestionSet phase="guided" questions={questions("guided")} />
          </Card>
          <Card id="check" title="Check what you know">
            <p className="text-mm-ink-soft">One try at each question. You see how to work it out after you answer.</p>
            <QuestionSet phase="check" questions={questions("check")} />
          </Card>
        </>
      )}
    </StudentPortalShell>
  );
}
