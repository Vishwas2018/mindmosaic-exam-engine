import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { isAdminPreviewEnabled } from "@/features/admin/preview-mode";
import { getPreviewAdminData } from "@/features/admin/adapters/preview-adapter";
import { getAuthenticatedDevAdminData } from "@/server/admin-workspace-data";
import { AdminWorkspace } from "@/features/admin/components/AdminWorkspace";
import type { AdminView } from "@/features/admin/types";
import { requireAdminPage } from "@/server/admin-page-guard";

export const metadata: Metadata = { title: "Admin Workspace" };

interface AdminHomePageProps {
  searchParams?: Promise<{ view?: string }>;
}

/**
 * Admin Home Page.
 *
 * Implements the redesigned Admin Workspace shell (superseding legacy AdminShell),
 * providing persistent navigation out to specialized tools:
 * - Draft Review: href="/admin/review"
 * - Platform Analytics: href="/admin/analytics"
 * - Content Intelligence: href="/admin/intelligence"
 * - Operational Jobs: href="/admin/operations"
 *
 * In preview mode (ADMIN_WORKSPACE_PREVIEW=1 and loopback), renders the
 * full interactive Admin Workspace artboards with synthetic fixtures.
 *
 * In authenticated DEV mode, renders the redesigned Admin Workspace
 * connected to authentic DEV Supabase data and published manifests,
 * with honest unavailable states for unbuilt services.
 */
export default async function AdminHomePage({ searchParams }: AdminHomePageProps) {
  await requireAdminPage("/admin");
  const params = await searchParams;
  const initialView = (params?.view as AdminView) ?? "overview";

  if (await isAdminPreviewEnabled()) {
    const previewData = getPreviewAdminData();
    return <AdminWorkspace data={previewData} initialView={initialView} />;
  }

  /* The library is a real page with its own URL; the old in-page view only exists for the design preview. */
  const ROUTES: Partial<Record<AdminView, string>> = {
    library: "/admin/questions",
    paper: "/admin/papers",
    publication: "/admin/publication",
    writing: "/admin/writing",
    support: "/admin/support",
    activity: "/admin/activity",
  };
  const target = ROUTES[initialView];
  if (target) redirect(target);

  const devData = await getAuthenticatedDevAdminData();
  return <AdminWorkspace data={devData} initialView={initialView} />;
}
