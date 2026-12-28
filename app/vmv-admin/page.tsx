import { redirect } from "next/navigation";
import { AdminUnauthorizedCard } from "@/components/admin/AdminUnauthorizedCard";
import { VmvUnitsListClient } from "@/components/vmv/VmvUnitsListClient";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { getRequestOrigin } from "@/lib/auth/request-origin";
import { errorMessage } from "@/lib/errors";
import { checkGitHubConnectionStatus } from "@/lib/github/github-storage-auth";
import { vmvPlatformService } from "@/services/vmv-platform.service";

export const dynamic = "force-dynamic";

export default async function VmvAdminUnitsPage() {
  const { context } = await resolveServerAuthContext();
  if (!context) redirect("/api/auth/signin?returnTo=/vmv-admin");
  if (context.platformRole !== "VMV_ADMIN") {
    return (
      <AdminUnauthorizedCard
        yvUserId={context.userId}
        routeLabel="/vmv-admin"
        requiredRoleLabel="configured VMVAdmin accounts"
      />
    );
  }

  const [units, storageStatus] = await Promise.all([
    vmvPlatformService.listUnitsForVmvAdmin(context).then(
      (list) => ({ list, error: "" }),
      (error) => ({ list: [], error: errorMessage(error, "Unable to load the list of units.") })
    ),
    checkGitHubConnectionStatus(await getRequestOrigin()),
  ]);
  return (
    <VmvUnitsListClient
      initialUnits={units.list}
      initialUnitsError={units.error}
      initialGitHubStatus={storageStatus}
    />
  );
}
