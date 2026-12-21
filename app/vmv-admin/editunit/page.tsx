import { redirect } from "next/navigation";
import { AdminUnauthorizedCard } from "@/components/admin/AdminUnauthorizedCard";
import { UnitEditorForm } from "@/components/vmv/UnitEditorForm";
import { VmvSessionEndedCard } from "@/components/vmv/VmvSessionEndedCard";
import { resolveServerAuthContext } from "@/lib/auth/context";

export const dynamic = "force-dynamic";

export default async function VmvAdminCreateUnitPage() {
  const resolved = await resolveServerAuthContext();
  if (!resolved.context) {
    if (resolved.sessionRevoked) {
      return (
        <VmvSessionEndedCard
          reason={resolved.revocationReason}
          returnTo="/vmv-admin/editunit"
        />
      );
    }
    redirect("/api/auth/signin?returnTo=/vmv-admin/editunit");
  }
  if (resolved.context.platformRole !== "VMV_ADMIN") {
    return (
      <AdminUnauthorizedCard
        yvUserId={resolved.context.userId}
        routeLabel="/vmv-admin/editunit"
        requiredRoleLabel="configured VMVAdmin accounts"
      />
    );
  }

  return (
    <UnitEditorForm
      mode="create"
      actorRole="VMV_ADMIN"
      submitApiUrl="/api/vmv-admin/units"
    />
  );
}
