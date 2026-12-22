import { renderUnitSettingsPage } from "@/lib/vmv/unit-pages";

export const dynamic = "force-dynamic";

export default async function UnitSettingsPage({
  params,
}: {
  params: Promise<{ unitSlug: string }>;
}) {
  const { unitSlug } = await params;
  return renderUnitSettingsPage({ unitSlug });
}
