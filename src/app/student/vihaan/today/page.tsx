import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { toCandidateQuestions } from "@/features/exam-engine/types";
import { VihaanDailySession } from "@/features/scholarship-prep/components/daily/VihaanDailySession";
import { buildDailyPlan } from "@/features/scholarship-prep/lib/daily-session";
import { isVihaanScholarshipPrepEnabledFor } from "@/features/scholarship-prep/lib/vihaan-scholarship-prep";
import { StudentPortalShell } from "@/features/student/components/StudentPortalShell";
import { fetchStudentPortalShellData } from "@/features/student/components/student-portal-shell-data";
import { requireStudent } from "@/features/student/require-student";
import { createClient } from "@/lib/supabase/server";
import { resolveVihaanToday } from "@/server/vihaan-daily";
import { getVihaanPracticePool, loadVihaanParentOutcomes } from "@/server/vihaan-practice";

export const metadata: Metadata = {
  title: "Today's Learning Session · Vihaan Scholarship Prep",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function VihaanTodayPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const student = await requireStudent();
  if (!isVihaanScholarshipPrepEnabledFor(student.userId)) {
    return redirect("/student");
  }
  const shellData = await fetchStudentPortalShellData(student);
  const resolvedParams = searchParams ? await searchParams : {};
  const includeSyntheticE2e = resolvedParams.e2e === "1";

  const bank = getVihaanPracticePool(student.userId);
  const supabase = await createClient();
  const outcomes = await loadVihaanParentOutcomes(supabase, student.userId, 200, { includeSyntheticE2e });
  const today = await resolveVihaanToday(supabase, student.userId, outcomes, { includeSyntheticE2e });
  const plan = buildDailyPlan({
    bank,
    outcomes,
    history: today.history,
    day: today.day,
    date: today.date,
    seed: student.userId,
  });

  return (
    <StudentPortalShell
      active="vihaan"
      breadcrumbLabel="Today's Learning Session"
      student={student}
      shellData={shellData}
    >
      <VihaanDailySession
        userId={student.userId}
        displayName={student.displayName}
        serverPlan={plan}
        // Answer-free: feedback and scoring come from the server, one answered question at a time.
        bank={toCandidateQuestions(bank)}
        stepsDoneToday={today.stepsDoneToday}
        historyNotice={today.historyNotice}
        weakestSubject={today.weakestSubject}
        isSyntheticE2e={includeSyntheticE2e}
      />
    </StudentPortalShell>
  );
}
