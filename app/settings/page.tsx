import { renderUnitSettingsPage } from "@/lib/vmv/unit-pages";

export const dynamic = "force-dynamic";

export default async function LegacySettingsPage() {
  return renderUnitSettingsPage({ unitSlug: null });
}
