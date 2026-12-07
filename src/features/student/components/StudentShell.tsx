import type { ReactNode } from "react";
import Link from "next/link";
import { Home } from "lucide-react";

import { LayoutShell } from "@/components/layout/LayoutShell";
import { MindMosaicLogo } from "@/components/branding";
import { AuthNav } from "@/features/auth";

import { StudentMobileNav } from "./StudentMobileNav";
import { BACK_TO_SITE, STUDENT_NAV_ITEMS, type StudentNavKey } from "./student-nav";

export type { StudentNavKey };

/**
 * Shared app shell for every signed-in student screen: sticky header with
 * the student nav and the existing AuthNav sign-out control. The logo links
 * to the marketing home ("/"), matching the parent, teacher and admin
 * shells rather than the student-only convention the discarded
 * StudentPortalShell broke from.
 */
export function StudentShell({
  active,
  children,
}: {
  active: StudentNavKey;
  children: ReactNode;
}) {
  return (
    <div className="min-h-screen bg-mm-tint-soft">
      <header className="sticky top-0 z-40 border-b border-mm-brand/8 bg-white/85 backdrop-blur-xl">
        <div className="mm-header relative flex min-h-20 items-center justify-between gap-4 py-3">
          <div className="flex items-center gap-8">
            <Link
              href="/"
              aria-label="MindMosaic home"
              className="rounded-2xl focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-mm-brand/20"
            >
              <MindMosaicLogo size="md" />
            </Link>
            {/*
              `xl`, not `lg`: measured at 1024px (the a11y suite's "desktop"
              viewport) with a real seeded account name, the logo + 6 links +
              "Back to site" + AuthNav overflows the header by ~53px —
              `lg` (1024px) is exactly where this nav turns on, leaving no
              margin. StudentMobileNav below matches this breakpoint so
              there's no width range where neither nav renders.
            */}
            <nav aria-label="Student navigation" className="hidden items-center gap-1 xl:flex">
              {STUDENT_NAV_ITEMS.map((item) => {
                const isActive = item.key === active;
                return (
                  <Link
                    key={item.key}
                    href={item.href}
                    aria-current={isActive ? "page" : undefined}
                    className={`inline-flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-mm-brand/20 ${
                      isActive
                        ? "bg-mm-brand/8 text-mm-brand"
                        : "text-mm-ink-soft hover:bg-mm-brand/5 hover:text-mm-brand"
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
              <Link
                href={BACK_TO_SITE.href}
                className="ml-1 inline-flex min-h-11 items-center gap-1.5 rounded-xl border-l border-mm-brand/10 px-3 text-sm font-semibold text-mm-ink-soft transition hover:bg-mm-brand/5 hover:text-mm-brand focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-mm-brand/20"
              >
                <Home aria-hidden="true" className="h-4 w-4" />
                {BACK_TO_SITE.label}
              </Link>
            </nav>
          </div>
          <div className="flex items-center gap-2">
            <StudentMobileNav active={active} />
            {/* The student nav above already links /student ("Dashboard"). */}
            <AuthNav showRoleHome={false} />
          </div>
        </div>
      </header>
      <LayoutShell variant="standard" className="pb-20 pt-8 sm:pt-10">
        {children}
      </LayoutShell>
    </div>
  );
}
