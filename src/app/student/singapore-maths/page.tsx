import type { Metadata } from "next";
import Link from "next/link";

import { StudentPortalShell } from "@/features/student/components/StudentPortalShell";
import { fetchStudentPortalShellData } from "@/features/student/components/student-portal-shell-data";
import { requireStudent } from "@/features/student/require-student";
import { createClient } from "@/lib/supabase/server";
import { loadAnswers, openLessons, progressOf } from "@/server/singapore-maths";

export const metadata: Metadata = { title: "Singapore Maths" };
export const dynamic = "force-dynamic";

/** Every open lesson, the student's own year first. */
export default async function SingaporeMathsPage() {
  const student = await requireStudent();
  const [shellData, answers] = await Promise.all([
    fetchStudentPortalShellData(student),
    createClient().then((supabase) => loadAnswers(supabase, student.userId)),
  ]);
  const lessons = openLessons();
  const years = [...new Set(lessons.map((lesson) => lesson.year))].sort((a, b) =>
    Number(b === student.yearLevel) - Number(a === student.yearLevel) || a - b);

  return (
    <StudentPortalShell active="singaporeMaths" breadcrumbLabel="Singapore Maths" student={student} shellData={shellData}>
      <header>
        <h1 className="text-2xl font-bold text-mm-ink sm:text-3xl">Singapore Maths</h1>
        <p className="mt-2 max-w-prose text-mm-ink-soft">
          Learn to draw a problem as bars, so you can see what to work out. Each lesson has an idea, a worked example, some
          practice and a short check.
        </p>
      </header>

      {lessons.length === 0 ? <p className="text-mm-ink">These lessons are not open yet.</p> : null}

      {years.map((year) => (
        <section key={year} aria-labelledby={`year-${year}`}>
          <h2 id={`year-${year}`} className="text-lg font-bold text-mm-ink">
            Year {year}{year === student.yearLevel ? " · your year" : ""}
          </h2>
          <ul className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {lessons.filter((lesson) => lesson.year === year).map((lesson) => {
              const progress = answers && progressOf(lesson, answers);
              const status = !progress ? "" :
                progress.checkFinished === progress.checkTotal ? `Check done: ${progress.checkCorrect} of ${progress.checkTotal}` :
                progress.guidedFinished + progress.checkFinished > 0 ? "Started" : "Not started";
              return (
                <li key={lesson.id}>
                  <Link
                    href={`/student/singapore-maths/${lesson.id}`}
                    className="block h-full rounded-2xl border border-royal/15 bg-white p-5 hover:border-royal/40 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-royal/20"
                  >
                    <span className="block text-lg font-bold text-mm-ink">{lesson.title}</span>
                    <span className="mt-1 block text-sm text-mm-ink-soft">{status}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </StudentPortalShell>
  );
}
