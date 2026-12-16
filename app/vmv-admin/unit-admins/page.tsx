import { redirect } from "next/navigation";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { vmvPlatformService } from "@/services/vmv-platform.service";
import { VmvUnitAdminsClient } from "@/components/vmv/VmvUnitAdminsClient";
import { AdminUnauthorizedCard } from "@/components/admin/AdminUnauthorizedCard";

export const dynamic = "force-dynamic";

export default async function VmvAdminUnitAdminsPage() {
  const resolved = await resolveServerAuthContext();
  if (!resolved.context) {
    redirect("/api/auth/signin?returnTo=/vmv-admin/unit-admins");
  }
  if (resolved.context.platformRole !== "VMV_ADMIN") {
    return (
      <AdminUnauthorizedCard
        yvUserId={resolved.context.userId}
        routeLabel="/vmv-admin/unit-admins"
      />
    );
  }

  const [assignments, unitRows] = await Promise.all([
    vmvPlatformService.listUnitAdmins(resolved.context),
    vmvPlatformService.listUnitsWithMetrics(resolved.context),
  ]);

  return (
    <VmvUnitAdminsClient
      initialAssignments={assignments}
      units={unitRows.map((row) => row.unit)}
    />
  );
}
