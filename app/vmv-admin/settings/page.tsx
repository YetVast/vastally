import { redirect } from "next/navigation";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { vmvPlatformService } from "@/services/vmv-platform.service";
import { VmvPlatformSettingsClient } from "@/components/vmv/VmvPlatformSettingsClient";
import { AdminUnauthorizedCard } from "@/components/admin/AdminUnauthorizedCard";

export const dynamic = "force-dynamic";

export default async function VmvAdminSettingsPage() {
  const resolved = await resolveServerAuthContext();
  if (!resolved.context) {
    redirect("/api/auth/signin?returnTo=/vmv-admin/settings");
  }
  if (resolved.context.platformRole !== "VMV_ADMIN") {
    return (
      <AdminUnauthorizedCard
        yvUserId={resolved.context.userId}
        routeLabel="/vmv-admin/settings"
      />
    );
  }

  const settings = await vmvPlatformService.getPlatformSettings();
  return <VmvPlatformSettingsClient initialSettings={settings} />;
}
