import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AdminUnauthorizedCard } from "@/components/admin/AdminUnauthorizedCard";
import { VmvSessionEndedCard } from "@/components/vmv/VmvSessionEndedCard";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { checkGitHubConnectionStatus } from "@/lib/github/github-storage-auth";
import { vmvPlatformService } from "@/services/vmv-platform.service";
import { VmvUnitsListClient } from "@/components/vmv/VmvUnitsListClient";
import type { UnitRecord } from "@/types/vmv";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function VmvAdminUnitsPage() {
  const resolved = await resolveServerAuthContext();
  if (!resolved.context) {
    if (resolved.sessionRevoked) {
      return (
        <VmvSessionEndedCard
          reason={resolved.revocationReason}
          returnTo="/vmv-admin"
        />
      );
    }
    redirect("/api/auth/signin?returnTo=/vmv-admin");
  }
  if (resolved.context.platformRole !== "VMV_ADMIN") {
    return (
      <AdminUnauthorizedCard
        yvUserId={resolved.context.userId}
        routeLabel="/vmv-admin"
        requiredRoleLabel="configured VMVAdmin accounts"
      />
    );
  }

  let requestOrigin: string | undefined;
  try {
    const hdrs = await headers();
    const host = hdrs.get("x-forwarded-host")?.split(",")[0]?.trim() || hdrs.get("host")?.trim();
    const proto = hdrs.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https";
    if (host) {
      requestOrigin = `${proto}://${host}`;
    }
  } catch {
    requestOrigin = undefined;
  }

  let initialUnits: UnitRecord[] = [];
  let initialUnitsError = "";

  const [unitsResult, storageStatus] = await Promise.all([
    vmvPlatformService
      .listUnitsForVmvAdmin(resolved.context)
      .then((units) => ({ ok: true as const, units }))
      .catch((err) => ({
        ok: false as const,
        error:
          err instanceof Error
            ? err.message
            : "Unable to load units from the authoritative database.",
      })),
    checkGitHubConnectionStatus(requestOrigin, undefined, resolved.context.userId),
  ]);

  if (unitsResult.ok) {
    initialUnits = unitsResult.units;
  } else {
    initialUnitsError = unitsResult.error;
  }

  return (
    <VmvUnitsListClient
      initialUnits={initialUnits}
      initialUnitsError={initialUnitsError}
      initialGitHubStatus={storageStatus}
    />
  );
}
