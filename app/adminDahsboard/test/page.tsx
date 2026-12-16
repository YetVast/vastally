import { renderUnitAdminTestPage } from "@/lib/vmv/unit-pages";

export const dynamic = "force-dynamic";

export default async function AdminDashboardTestPage({
  searchParams,
}: {
  searchParams?: Promise<{ module?: string }>;
}) {
  const sp = searchParams ? await searchParams : {};
  return renderUnitAdminTestPage({ unitSlug: null, moduleParam: sp.module });
}
