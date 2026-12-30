import { renderUnitSettingsPage } from "@/lib/vmv/unit-pages/settings";

export const dynamic = "force-dynamic";

export const metadata = { title: "Settings" };

export default async function UnitSettingsPage({
  params,
}: {
  params: Promise<{ unitSlug: string }>;
}) {
  const { unitSlug } = await params;
  return renderUnitSettingsPage({ unitSlug });
}
