import { renderUnitAdminSettingsPage } from "@/lib/vmv/unit-pages";

export const dynamic = "force-dynamic";

export default async function AdminSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ github?: string; grant_id?: string; github_error?: string }>;
}) {
  const sp = await searchParams;
  return renderUnitAdminSettingsPage({
    unitSlug: null,
    github: sp.github,
    grantId: sp.grant_id,
    githubError: sp.github_error,
  });
}
