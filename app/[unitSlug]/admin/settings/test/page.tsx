import { renderUnitAdminTestPage } from "@/lib/vmv/unit-pages";

export const dynamic = "force-dynamic";

export default async function UnitAdminSettingsTestPage({
  params,
}: {
  params: Promise<{ unitSlug: string }>;
}) {
  const { unitSlug } = await params;
  return renderUnitAdminTestPage({ unitSlug, fixedSettingsModule: true });
}
