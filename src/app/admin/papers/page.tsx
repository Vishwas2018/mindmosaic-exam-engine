import type { Metadata } from "next";

import { AdminPaperListView } from "@/features/admin/components/AdminGovernanceViews";
import { AdminShellPage } from "@/features/admin/components/AdminShellPage";
import { getAdminPapers } from "@/server/admin-governance-data";
import { requireAdminPage } from "@/server/admin-page-guard";

export const metadata: Metadata = { title: "Paper review" };
export const dynamic = "force-dynamic";

export default async function AdminPapersPage() {
  await requireAdminPage("/admin/papers");
  return <AdminShellPage active="paper" content={<AdminPaperListView papers={getAdminPapers()} />} />;
}
