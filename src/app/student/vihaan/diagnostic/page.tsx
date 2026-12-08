import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { toCandidateQuestions } from "@/features/exam-engine/types";
import { VihaanDiagnosticExamRunner } from "@/features/scholarship-prep/components/DiagnosticExamRunner";
import { vihaanSnapshotStorageKey } from "@/features/scholarship-prep/lib/session-snapshot";
import { isVihaanScholarshipPrepEnabledFor } from "@/features/scholarship-prep/lib/vihaan-scholarship-prep";
import { StudentPortalShell } from "@/features/student/components/StudentPortalShell";
import { fetchStudentPortalShellData } from "@/features/student/components/student-portal-shell-data";
import { requireStudent } from "@/features/student/require-student";
import { getVihaanDiagnosticQuestions } from "@/server/vihaan-practice";

export const metadata: Metadata = {
  title: "Diagnostic Assessment — Vihaan Scholarship Prep",
  description: "Establish your baseline for Year 7 scholarship preparation.",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function DiagnosticPage({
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
  const isSyntheticE2e = resolvedParams.e2e === "1";

  // Answer-free questions only; the submit response carries the review material.
  const approvedQuestions = toCandidateQuestions(getVihaanDiagnosticQuestions(student.userId));

  return (
    <StudentPortalShell
      active="vihaan"
      breadcrumbLabel="Diagnostic Assessment"
      student={student}
      shellData={shellData}
    >
      <VihaanDiagnosticExamRunner
        questions={approvedQuestions}
        subject="mixed"
        attemptMode="diagnostic"
        sessionKey="vihaan-diagnostic"
        storageKey={vihaanSnapshotStorageKey(student.userId, "diagnostic")}
        isSyntheticE2e={isSyntheticE2e}
      />
    </StudentPortalShell>
  );
}
