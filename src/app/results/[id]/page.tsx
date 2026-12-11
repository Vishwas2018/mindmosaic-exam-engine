import Link from "next/link";
import { redirect } from "next/navigation";

import { AppHeader } from "@/components/shell/AppHeader";
import { buttonClasses } from "@/components/ui";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import { loadSittingReview } from "@/server/assessment/sitting-review";

import { SittingReviewList } from "./SittingReviewList";

export const dynamic = "force-dynamic";

/** A finished sitting the student can come back to: their answer, the right answer and the explanation. */
export default async function SittingReviewPage({ params }: { params: Promise<{ id: string }> }) {
  if (!isSupabaseConfigured) redirect("/results");
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/sign-in");

  const review = await loadSittingReview(supabase, id);
  if (!review || review.studentId !== user.id) redirect("/results");

  return (
    <div className="min-h-screen bg-mm-tint-soft">
      <AppHeader />
      <main id="main-content" className="site-width py-10 sm:py-16">
        <div className="mx-auto max-w-3xl">
          <h1 className="font-[family-name:var(--font-display)] tracking-[-0.02em] text-2xl font-semibold text-plum-dark sm:text-3xl">
            Your answers, explained
          </h1>
          <SittingReviewList items={review.items} />
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
            <Link href="/results" className={buttonClasses({ variant: "secondary", size: "lg" })}>All finished sessions</Link>
            <Link href="/practice" className={buttonClasses({ variant: "primary", size: "lg" })}>Start another session</Link>
          </div>
        </div>
      </main>
    </div>
  );
}
