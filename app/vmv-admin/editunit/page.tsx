import { redirect } from "next/navigation";
import { AdminUnauthorizedCard } from "@/components/admin/AdminUnauthorizedCard";
import { UnitEditorForm } from "@/components/vmv/UnitEditorForm";
import { resolveServerAuthContext } from "@/lib/auth/context";

export const dynamic = "force-dynamic";

export const metadata = { title: "Add Unit" };

export default async function VmvAdminCreateUnitPage() {
  const resolved = await resolveServerAuthContext();
  if (!resolved.context) {
    redirect("/api/auth/signin?returnTo=/vmv-admin/editunit");
  }
  if (resolved.context.platformRole !== "VMV_ADMIN") {
    return (
      <AdminUnauthorizedCard
        yvUserId={resolved.context.userId}
        requiredRoleLabel="VMVAdmins"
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
