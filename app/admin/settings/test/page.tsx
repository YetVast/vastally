import { renderUnitAdminTestPage } from "@/lib/vmv/unit-pages";

export const dynamic = "force-dynamic";

export default async function AdminSettingsTestPage() {
  return renderUnitAdminTestPage({ unitSlug: null, fixedSettingsModule: true });
}
