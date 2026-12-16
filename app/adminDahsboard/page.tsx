import { renderUnitAdminDashboardPage } from "@/lib/vmv/unit-pages";

export const dynamic = "force-dynamic";

export default async function AdminDashboardPage() {
  return renderUnitAdminDashboardPage({ unitSlug: null });
}
