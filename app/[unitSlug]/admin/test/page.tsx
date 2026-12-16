import { renderUnitAdminTestPage } from "@/lib/vmv/unit-pages";

export const dynamic = "force-dynamic";

export default async function UnitAdminDashboardTestPage({
  params,
  searchParams,
}: {
  params: Promise<{ unitSlug: string }>;
  searchParams?: Promise<{ module?: string }>;
}) {
  const [{ unitSlug }, sp] = await Promise.all([
    params,
    searchParams ? searchParams : Promise.resolve({} as { module?: string }),
  ]);
  return renderUnitAdminTestPage({ unitSlug, moduleParam: sp.module });
}
