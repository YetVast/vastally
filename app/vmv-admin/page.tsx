import { redirect } from "next/navigation";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { vmvPlatformService } from "@/services/vmv-platform.service";
import { VmvOverviewClient } from "@/components/vmv/VmvOverviewClient";
import { AdminUnauthorizedCard } from "@/components/admin/AdminUnauthorizedCard";

export const dynamic = "force-dynamic";

export default async function VmvAdminPage() {
  const resolved = await resolveServerAuthContext();
  if (!resolved.context) {
    redirect("/api/auth/signin?returnTo=/vmv-admin");
  }
  if (resolved.context.platformRole !== "VMV_ADMIN") {
    return (
      <AdminUnauthorizedCard
        yvUserId={resolved.context.userId}
        routeLabel="/vmv-admin"
      />
    );
  }

  const overview = await vmvPlatformService.getDashboardOverview(resolved.context);
  return <VmvOverviewClient overview={overview} />;
}
