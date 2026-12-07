import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";

import { Badge, Card } from "@/components/ui";
import {
  getProgramBySlug,
  isLiveProgram,
  type Program,
} from "@/features/catalogue/catalogue";
import { resolveProgramStatuses } from "@/features/taxonomy/coverage";
import { AppHeader } from "@/components/shell/AppHeader";
import { ExamConfigurator } from "@/features/exam-engine/components/ExamConfigurator";
import { findPaperForCell } from "@/features/exam-engine/exam-patterns";
import { describePaperShape } from "@/features/exam-engine/exam-patterns/pattern-session";
import { EXAM_STYLE_NAMES } from "@/features/exam-engine/exam-patterns/pattern-presentation";
import { getBankEligibility } from "@/server/exam-bank";

/**
 * Returns the program only when there is actually something to render for
 * it. A coming_soon program is a real catalogue entry but has no route —
 * from this route's perspective it doesn't exist, same as an unknown slug.
 */
function resolveLiveProgram(slug: string): Program | undefined {
  const program = getProgramBySlug(slug);
  if (!program) return undefined;
  /* Expansion cells (Years 1-12) ship as coming_soon and are promoted
     server-side once their gated pool clears the threshold — see
     coverage.resolveProgramStatuses. Without this the route would 404 a
     cell the catalogue page is already showing as live. */
  const [resolved] = resolveProgramStatuses([program]);
  return resolved && isLiveProgram(resolved) ? resolved : undefined;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ program: string }>;
}): Promise<Metadata> {
  const { program: slug } = await params;
  const program = resolveLiveProgram(slug);
  if (!program) {
    return { title: "Practice" };
  }
  return {
    title: program.name,
    description: `${program.blurb} No sign-in required.`,
  };
}

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function ProgramPracticePage({
  params,
  searchParams,
}: {
  params: Promise<{ program: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { program: slug } = await params;
  const query = await searchParams;
  const program = resolveLiveProgram(slug);
  if (!program) notFound();
  /* Scholarship-style content is sat only as a whole named paper, so its program page points at that paper rather
     than offering a custom-length builder it cannot honour. */
  const paper = program.scope ? findPaperForCell(program.scope) : undefined;

  return (
    <div className="min-h-screen overflow-hidden bg-page">
      {/*
        The same header the catalogue this page was opened from uses.

        It previously built its own — a logo linking to the marketing site
        plus a bare AuthNav — so stepping from /practice into a program
        silently dropped the Practice / Learn / Results / Help nav one click
        after gaining it, and the only header control that went anywhere was
        a logo pointing at the landing page. The "All practice programs"
        link below is the step back up; this is everything else.
      */}
      <AppHeader />

      <main id="main-content" className="mm-container-standard py-12 sm:py-16">
        <Link
          href="/practice"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl text-sm font-bold text-royal transition hover:gap-2.5 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-royal/20"
        >
          <ChevronLeft aria-hidden="true" className="h-4 w-4" />
          All practice programs
        </Link>

        <div className="mt-5 max-w-2xl">
          {program.scope && (
            <Badge variant="purple" className="mb-4">
              {EXAM_STYLE_NAMES[program.scope.examStyle] ?? "Practice"}
            </Badge>
          )}
          <h1 className="text-[clamp(2.25rem,4.5vw,3.25rem)] font-black leading-[1.02] tracking-[-0.045em] text-ink">
            {program.name}
          </h1>
          <p className="mt-4 text-lg leading-8 text-muted">{program.blurb}</p>
        </div>

        {paper ? (
          <div className="mt-9">
            <Card className="p-8" variant="default">
              <p className="text-base font-bold text-ink" data-testid="program-paper-shape">
                {describePaperShape(paper.questionCount, paper.timeMinutes)}
              </p>
              <p className="mt-2 text-sm leading-6 text-muted">
                This is sat as one whole paper, signed in, with the time allowed set in advance.
              </p>
              <Link
                href={`/exams/${paper.id}`}
                data-testid="program-paper-link"
                className="mt-5 inline-flex min-h-12 items-center rounded-xl bg-royal px-5 text-sm font-bold text-white focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-royal/30"
              >
                See the paper
              </Link>
            </Card>
          </div>
        ) : (
        <div className="mt-9">
          {/* No Suspense boundary: the query is read here on the server, so nothing in the configurator suspends,
              and a streamed boundary is what let the start button appear twice for a signed-in student (D-018). */}
          <ExamConfigurator
            bankEligibility={getBankEligibility()}
            initialScope={program.scope}
            lockScope={program.scope !== undefined}
            initialBankId={program.scope?.initialBankId}
            seed={firstParam(query.seed)}
            confidenceMode={firstParam(query.confidenceMode) === "true"}
          />
        </div>
        )}
      </main>
    </div>
  );
}
