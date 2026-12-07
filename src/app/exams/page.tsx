import type { Metadata } from "next";
import Link from "next/link";

import { AppFooter } from "@/components/shell/AppFooter";
import { AppHeader } from "@/components/shell/AppHeader";
import { EYEBROW_CLASSES } from "@/features/catalogue/components/controls";
import { ActiveSessionBanner } from "@/features/exam-engine/components/ActiveSessionBanner";
import { groupExamPatterns, listPatternsForPicker } from "@/features/exam-engine/exam-patterns";
import { ExamPatternCard } from "@/features/exam-engine/exam-patterns/components/ExamPatternCard";
import { EXAM_STYLE_NAMES } from "@/features/exam-engine/exam-patterns/pattern-presentation";
import {
  getPatternReadinessFor,
  getViewerIdForSamplePreview,
  isScholarshipSampleAllowedFor,
  SCHOLARSHIP_SAMPLE_NOTICE,
  visibleExamPatterns,
} from "@/server/scholarship-sample-preview";

import { countLabel } from "@/lib/format-count";
export const metadata: Metadata = {
  title: "Full-length practice papers",
  description:
    "Sit a practice paper or a shorter practice module for Year 3 or Year 5. Each one says how many questions it has and how it differs from the real assessment. Practice only, not official papers.",
};

/**
 * The full-length practice paper picker.
 *
 * Grouped year level → assessment → subject, which is the order a parent or
 * child narrows down: "she's in Year 5", "she's sitting ICAS", "maths". A flat
 * list of twenty papers would make them read every heading to find one.
 *
 * Readiness is computed server-side from the gated bank, by running the real
 * selection (see pattern-readiness.ts) — so a card that says "Ready to sit"
 * has had its sub-quotas and stimulus groups actually satisfied, not just its
 * totals counted. Counts only reach the client; no question content and no
 * answer key is in this page's payload.
 *
 * Nothing on this page calls a paper official, real, or a simulation. The
 * standing wording is "full-length practice", the disclaimer is linked from
 * the top of the page, and every paper carries its own adaptations note one
 * click away on its own route.
 */
export default async function ExamPatternPickerPage() {
  /* Both are no-ops (and read no cookies) unless the gated Scholarship sample preview is active. */
  const viewerId = await getViewerIdForSamplePreview();
  const readiness = await getPatternReadinessFor(viewerId);
  const listing = listPatternsForPicker(visibleExamPatterns(viewerId), readiness);
  const groups = groupExamPatterns(listing.shown);
  const withheldFor = (yearLevel: number, examStyle: string) =>
    listing.withheldFull.filter(
      (paper) => paper.pattern.yearLevel === yearLevel && paper.pattern.examStyle === examStyle,
    );

  return (
    <div className="mm-root flex min-h-screen flex-col bg-mm-page">
      <AppHeader />

      <main id="main-content" className="flex-1">
        <section className="border-b border-mm-line bg-white">
          <div className="mm-container-standard py-[clamp(28px,3.2vw,44px)]">
            <p className={EYEBROW_CLASSES}>
              <span
                aria-hidden="true"
                className="h-[3px] w-[26px] shrink-0 rounded-sm bg-mm-coral"
              />
              Full-length practice
            </p>
            <h1 className="mt-5 max-w-[18ch] text-[clamp(30px,3.4vw,44px)] font-bold leading-[1.08] tracking-[-0.035em] text-mm-ink">
              Sit a whole paper, start to finish
            </h1>
            <p className="mt-4 max-w-[62ch] text-pretty text-[clamp(16px,1.3vw,17.5px)] leading-[1.6] text-mm-muted">
              Each paper has the same number of questions and the same time limit as
              the real assessment it is modelled on. Every question is written by
              MindMosaic — these are practice papers, not real NAPLAN or ICAS papers,
              and each one says exactly how it differs. Where we do not have enough reviewed questions for a full paper yet, you will see a clearly labelled practice module instead.{" "}
              <Link
                href="/assessment-disclaimer"
                className="font-bold text-mm-brand underline underline-offset-2 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-mm-brand"
              >
                Read the assessment disclaimer
              </Link>
              .
            </p>
          </div>
        </section>

        {isScholarshipSampleAllowedFor(viewerId) && (
          <div className="mm-container-standard pt-6">
            <p
              role="note"
              data-testid="scholarship-sample-notice"
              className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-bold text-amber-900"
            >
              {SCHOLARSHIP_SAMPLE_NOTICE}: the Year 6 Scholarship comprehensive sample is shown to this account only.
            </p>
          </div>
        )}

        <div className="mm-container-standard pt-6">
          <ActiveSessionBanner />
        </div>

        {groups.map((yearGroup) => (
          <section
            key={yearGroup.yearLevel}
            aria-labelledby={`year-${yearGroup.yearLevel}-heading`}
            className="mm-container-standard py-8 sm:py-10"
          >
            <h2
              id={`year-${yearGroup.yearLevel}-heading`}
              className="text-[clamp(22px,2.4vw,30px)] font-bold leading-[1.2] text-mm-ink"
            >
              Year {yearGroup.yearLevel}
            </h2>

            {yearGroup.styles.map((styleGroup) => (
              <div key={styleGroup.examStyle} className="mt-6">
                <h3
                  id={`year-${yearGroup.yearLevel}-${styleGroup.examStyle}-heading`}
                  className="text-[17px] font-bold leading-[1.2] text-mm-ink-soft"
                >
                  {EXAM_STYLE_NAMES[styleGroup.examStyle]}
                </h3>
                <ul
                  aria-labelledby={`year-${yearGroup.yearLevel}-${styleGroup.examStyle}-heading`}
                  className="mt-4 grid list-none grid-cols-1 gap-4 p-0 sm:grid-cols-2 lg:grid-cols-3"
                >
                  {styleGroup.patterns.map((pattern) => (
                    <li key={pattern.id}>
                      <ExamPatternCard
                        pattern={pattern}
                        readiness={readiness[pattern.id]!}
                      />
                    </li>
                  ))}
                </ul>
                {withheldFor(yearGroup.yearLevel, styleGroup.examStyle).map((paper) => (
                  <p
                    key={paper.pattern.id}
                    data-testid={`pattern-full-withheld-${paper.pattern.id}`}
                    className="mt-3 text-[14px] leading-[1.55] text-mm-muted"
                  >
                    The full-length paper ({countLabel(paper.requestedCount, "question")}) is not open yet: {paper.availableCount} of{" "}
                    {countLabel(paper.requestedCount, "question")} have been reviewed. Use the practice module above in the meantime.
                  </p>
                ))}
              </div>
            ))}
          </section>
        ))}

        <div className="mm-container-standard pb-16 sm:pb-20">
          <p className="rounded-[20px] border border-dashed border-mm-line-quiet bg-white/60 p-[clamp(20px,2.4vw,32px)] text-[14.5px] leading-[1.6] text-mm-muted">
            Want to choose the subject and length yourself instead?{" "}
            <Link
              href="/practice"
              className="font-bold text-mm-brand underline underline-offset-2 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-mm-brand"
            >
              Browse the practice programs
            </Link>
            .
          </p>
        </div>
      </main>

      <AppFooter />
    </div>
  );
}
