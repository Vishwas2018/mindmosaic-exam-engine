import type { ReactNode } from "react";

import { LayoutShell } from "@/components/layout/LayoutShell";
import { isSingaporeMathsSampleAllowedFor } from "@/features/flags/singapore-maths-sample";
import { isVihaanScholarshipPrepEnabledFor } from "@/features/scholarship-prep/lib/vihaan-scholarship-prep";
import type { StudentContext } from "@/features/student/require-student";

import { StudentBottomNav } from "./StudentBottomNav";
import { StudentSidebar, type StudentSidebarKey } from "./StudentSidebar";
import { StudentTopBar } from "./StudentTopBar";
import type { StudentPortalShellData } from "./student-portal-shell-data";

/**
 * Shared chrome for every Stitch-ported student portal screen (Dashboard,
 * Learning Hub, Exam Centre, My Progress): the sidebar + sticky top bar,
 * both real-data-wired per the dashboard audit fixes. Deliberately separate
 * from StudentShell/student-nav.ts (the older top-nav shell used by
 * assignments and other pages) — same reasoning as the dashboard's own
 * comment: changing the shared shell would change every StudentShell page's
 * header in one move, which is out of scope here.
 */
export function StudentPortalShell({
  active,
  breadcrumbLabel,
  student,
  shellData,
  children,
}: {
  active: StudentSidebarKey;
  breadcrumbLabel: string;
  student: StudentContext;
  shellData: StudentPortalShellData;
  children: ReactNode;
}) {
  const showVihaan = isVihaanScholarshipPrepEnabledFor(student.userId);
  const showSingapore = isSingaporeMathsSampleAllowedFor(student.userId);
  return (
    <div className="mm-root min-h-screen bg-mm-tint-soft text-mm-ink">
      <div className="lg:flex">
        <StudentSidebar
          active={active}
          displayName={student.displayName}
          yearLevel={student.yearLevel}
          mathematicsPathways={shellData.mathematicsPathways}
          weekDots={shellData.weekDots}
          currentStreak={shellData.currentStreak}
          sessionsThisWeek={shellData.sessionsThisWeek}
          weeklyTarget={shellData.weeklyTarget}
          showVihaan={showVihaan}
          showSingapore={showSingapore}
        />

        <div className="min-w-0 flex-1">
          <StudentTopBar breadcrumbLabel={breadcrumbLabel} hasActiveSession={shellData.hasActiveSession} showVihaan={showVihaan}
          showSingapore={showSingapore} />

          <LayoutShell variant="standard" className="space-y-7 pt-6 pb-24 sm:pt-8 lg:pb-16">
            {children}
          </LayoutShell>
        </div>
      </div>
      <StudentBottomNav active={active} showVihaan={showVihaan}
          showSingapore={showSingapore} />
    </div>
  );
}
