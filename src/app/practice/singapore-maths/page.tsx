import type { Metadata } from "next";

import { redirect } from "next/navigation";

import { AppHeader } from "@/components/shell/AppHeader";
import { getComingSoonProgramme } from "@/features/student/components/programmes/programme-catalog";
import { ProgrammeComingSoon } from "@/features/student/components/programmes/ProgrammeComingSoon";
import { openLessons } from "@/server/singapore-maths";

const programme = getComingSoonProgramme("singapore-maths")!;

export const metadata: Metadata = {
  title: programme.fullTitle,
  description: programme.about,
};

/** The lessons live in the student portal. Until they are approved, this page says they are still to come. */
export default function SingaporeMathsPage() {
  if (openLessons().length > 0) redirect("/student/singapore-maths");
  return (
    <div className="min-h-screen overflow-hidden bg-page">
      <AppHeader />
      <main id="main-content" className="site-width py-12 sm:py-16">
        <ProgrammeComingSoon programmeSlug="singapore-maths" />
      </main>
    </div>
  );
}
