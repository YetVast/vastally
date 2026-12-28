import { openUnitAdminPage, renderUnitAdminDashboard } from "@/lib/vmv/unit-admin-pages";

export const dynamic = "force-dynamic";

export default async function UnitAdminDashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ unit?: string }>;
}) {
  const page = await openUnitAdminPage({
    routeLabel: "/unitadmin",
    requestedUnitId: (await searchParams).unit,
  });
  if (!page.ok) return page.node;

  return renderUnitAdminDashboard({
    ctx: page.ctx,
    unit: page.unit,
    switcherHref: (unit) => `/unitadmin?unit=${encodeURIComponent(unit.unitId)}`,
  });
}
