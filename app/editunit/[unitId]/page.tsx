import { notFound, redirect } from "next/navigation";
import { AdminUnauthorizedCard } from "@/components/admin/AdminUnauthorizedCard";
import { NoticeCard, NoticeLink } from "@/components/ui/NoticeCard";
import { UnitEditorForm } from "@/components/vmv/UnitEditorForm";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { errorMessage } from "@/lib/errors";
import { vmvPlatformService } from "@/services/vmv-platform.service";

export const dynamic = "force-dynamic";

export const metadata = { title: "Unit Settings" };

export default async function EditAssignedUnitPage({
  params,
}: {
  params: Promise<{ unitId: string }>;
}) {
  const { unitId } = await params;
  const resolved = await resolveServerAuthContext();

  if (!resolved.context) {
    redirect(`/api/auth/signin?returnTo=${encodeURIComponent(`/editunit/${unitId}`)}`);
  }

  const ctx = resolved.context;

  let unit;
  try {
    unit = await vmvPlatformService.getUnitForEditor(ctx, unitId);
  } catch (err) {
    const status = (err as { status?: number }).status;
    if (status === 404) {
      notFound();
    }
    if (status === 403 || status === 401) {
      return (
        <AdminUnauthorizedCard
          yvUserId={ctx.userId}
          requiredRoleLabel="the UnitAdmins of this unit"
          returnHref={ctx.platformRole === "UNIT_ADMIN" ? "/unitadmin" : "/"}
          returnLabel={
            ctx.platformRole === "UNIT_ADMIN" ? "← Return to UnitAdmin Dashboard" : "← Return Home"
          }
        />
      );
    }

    return (
      <NoticeCard
        title="This Unit Could Not Be Opened"
        tone="danger"
        actions={
          <NoticeLink href={ctx.platformRole === "VMV_ADMIN" ? "/vmv-admin" : "/unitadmin"}>
            Go Back
          </NoticeLink>
        }
      >
        <p>{errorMessage(err, "Unable to load the unit.")}</p>
      </NoticeCard>
    );
  }

  const isVmvAdmin = ctx.platformRole === "VMV_ADMIN";

  return (
    <UnitEditorForm
      mode="edit"
      actorRole={isVmvAdmin ? "VMV_ADMIN" : "UNIT_ADMIN"}
      submitApiUrl={`/api/unitadmin/units/${encodeURIComponent(unit.unitId)}`}
      backHref={isVmvAdmin ? "/vmv-admin" : `/unitadmin?unit=${encodeURIComponent(unit.unitId)}`}
      backLabel={isVmvAdmin ? "Back to Units" : "Back to Unit Dashboard"}
      initialUnit={unit}
    />
  );
}
