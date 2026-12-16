import { redirect } from "next/navigation";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { vmvPlatformService } from "@/services/vmv-platform.service";
import { VmvUnitsClient } from "@/components/vmv/VmvUnitsClient";
import { AdminUnauthorizedCard } from "@/components/admin/AdminUnauthorizedCard";

export const dynamic = "force-dynamic";

export default async function VmvAdminUnitsPage() {
  const resolved = await resolveServerAuthContext();
  if (!resolved.context) {
    redirect("/api/auth/signin?returnTo=/vmv-admin/units");
  }
  if (resolved.context.platformRole !== "VMV_ADMIN") {
    return (
      <AdminUnauthorizedCard
        yvUserId={resolved.context.userId}
        routeLabel="/vmv-admin/units"
      />
    );
  }

  const units = await vmvPlatformService.listUnitsWithMetrics(resolved.context);
  return <VmvUnitsClient initialUnits={units} />;
}
