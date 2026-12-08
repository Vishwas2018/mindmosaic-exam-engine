import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { toCandidateQuestions } from "@/features/exam-engine/types";
import { VihaanDashboard } from "@/features/scholarship-prep/components/VihaanDashboard";
import { isVihaanScholarshipPrepEnabledFor } from "@/features/scholarship-prep/lib/vihaan-scholarship-prep";
import { StudentPortalShell } from "@/features/student/components/StudentPortalShell";
import { fetchStudentPortalShellData } from "@/features/student/components/student-portal-shell-data";
import { requireStudent } from "@/features/student/require-student";
import { createClient } from "@/lib/supabase/server";
import {
  getVihaanMockPool,
  getVihaanPracticePool,
  loadVihaanParentOutcomes,
} from "@/server/vihaan-practice";
import { SUBJECT_LABELS } from "@/features/scholarship-prep/lib/daily-session";
import { resolveVihaanToday } from "@/server/vihaan-daily";
import { loadWritingHistory } from "@/server/writing/queries";

export const metadata: Metadata = {
  title: "Vihaan Scholarship Prep",
  description: "Year 7 Academic Scholarship preparation — Edutest-style practice for Huntingtower 2028.",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function VihaanScholarshipPrepPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const student = await requireStudent();
  const shellData = await fetchStudentPortalShellData(student);

  if (!isVihaanScholarshipPrepEnabledFor(student.userId)) {
    return redirect("/student");
  }

  const resolvedParams = searchParams ? await searchParams : {};
  const includeSyntheticE2e = resolvedParams.e2e === "1";

  // Answer-free questions only: answer keys, explanations and worked solutions reach the browser
  // solely in the submit response, for the questions actually attempted.
  const practiceQuestions = toCandidateQuestions(getVihaanPracticePool(student.userId));
  const mockQuestions = toCandidateQuestions(getVihaanMockPool(student.userId));
  const supabase = await createClient();
  const outcomes = await loadVihaanParentOutcomes(supabase, student.userId, 200, {
    includeSyntheticE2e,
  });
  const today = await resolveVihaanToday(supabase, student.userId, getVihaanPracticePool(student.userId), outcomes, { includeSyntheticE2e });
  const rawWritingHistory = await loadWritingHistory(supabase, {
    studentIds: [student.userId],
    submittedOnly: true,
  });
  const writingHistory = rawWritingHistory.filter((item) => {
    const isSyntheticTask = item.attempt.taskId.startsWith("e2e-");
    return includeSyntheticE2e ? true : !isSyntheticTask;
  });

  return (
    <StudentPortalShell
      active="vihaan"
      breadcrumbLabel="Vihaan Scholarship Prep"
      student={student}
      shellData={shellData}
    >
      <VihaanDashboard
        student={student}
        shellData={shellData}
        questions={practiceQuestions}
        mockQuestions={mockQuestions}
        outcomes={outcomes}
        today={{ day: today.day, focusLabel: SUBJECT_LABELS[today.focusSubject], continuing: today.continuing }}
        writingHistory={writingHistory}
        isSyntheticE2e={includeSyntheticE2e}
      />
    </StudentPortalShell>
  );
}
