import { renderUnitAdminDashboardPage } from "@/lib/vmv/unit-pages";

export const dynamic = "force-dynamic";

export default async function UnitAdminDashboardPage({
  params,
}: {
  params: Promise<{ unitSlug: string }>;
}) {
  const { unitSlug } = await params;
  return renderUnitAdminDashboardPage({ unitSlug });
}
