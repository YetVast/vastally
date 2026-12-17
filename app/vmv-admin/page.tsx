import { redirect } from "next/navigation";
import { AdminUnauthorizedCard } from "@/components/admin/AdminUnauthorizedCard";
import { resolveServerAuthContext } from "@/lib/auth/context";
import {
  checkGitHubConnectionStatus,
  provisionVastAllianceRepository,
  syncConnectedGitHubGrant,
} from "@/lib/github/github-storage-auth";
import { vmvPlatformService } from "@/services/vmv-platform.service";
import { VmvUnitsListClient } from "@/components/vmv/VmvUnitsListClient";

export const dynamic = "force-dynamic";

interface VmvAdminUnitsPageProps {
  searchParams: Promise<{
    github?: string;
    grant_id?: string;
    github_error?: string;
  }>;
}

export default async function VmvAdminUnitsPage({
  searchParams,
}: VmvAdminUnitsPageProps) {
  const resolved = await resolveServerAuthContext();
  if (!resolved.context) {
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

  const sp = await searchParams;
  let githubOauthSuccess = false;
  let githubOauthError = sp.github_error || "";

  if (sp.github === "connected") {
    try {
      await syncConnectedGitHubGrant({
        grantId: sp.grant_id,
        adminYvUserId: resolved.context.userId,
      });
      await provisionVastAllianceRepository();
      githubOauthSuccess = true;
    } catch (err) {
      githubOauthError =
        err instanceof Error ? err.message : "Failed to verify central GitHub storage grant.";
    }
  }

  const [units, githubStatus] = await Promise.all([
    vmvPlatformService.listUnitsForVmvAdmin(resolved.context),
    checkGitHubConnectionStatus(undefined, undefined, resolved.context.userId),
  ]);

  return (
    <VmvUnitsListClient
      initialUnits={units}
      initialGitHubStatus={githubStatus}
      githubOauthSuccess={githubOauthSuccess}
      githubOauthError={githubOauthError}
    />
  );
}
