import { renderUnitAdminSettingsPage } from "@/lib/vmv/unit-pages";

export const dynamic = "force-dynamic";

export default async function UnitAdminSettingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ unitSlug: string }>;
  searchParams: Promise<{ github?: string; grant_id?: string; github_error?: string }>;
}) {
  const [{ unitSlug }, sp] = await Promise.all([params, searchParams]);
  return renderUnitAdminSettingsPage({
    unitSlug,
    github: sp.github,
    grantId: sp.grant_id,
    githubError: sp.github_error,
  });
}
