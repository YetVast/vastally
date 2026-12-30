import { notFound, redirect } from "next/navigation";
import { AdminUnauthorizedCard } from "@/components/admin/AdminUnauthorizedCard";
import { NoticeCard, NoticeLink } from "@/components/ui/NoticeCard";
import { UnitEditorForm } from "@/components/vmv/UnitEditorForm";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { errorMessage } from "@/lib/errors";
import { vmvPlatformService } from "@/services/vmv-platform.service";

export const dynamic = "force-dynamic";

export const metadata = { title: "Unit Settings" };

export default async function VmvAdminEditUnitPage({
  params,
  searchParams,
}: {
  params: Promise<{ unitId: string }>;
  searchParams: Promise<{ created?: string }>;
}) {
  const { unitId } = await params;
  const sp = await searchParams;
  const resolved = await resolveServerAuthContext();

  if (!resolved.context) {
    redirect(`/api/auth/signin?returnTo=${encodeURIComponent(`/vmv-admin/editunit/${unitId}`)}`);
  }
  if (resolved.context.platformRole !== "VMV_ADMIN") {
    return (
      <AdminUnauthorizedCard yvUserId={resolved.context.userId} requiredRoleLabel="VMVAdmins" />
    );
  }

  let unit;
  try {
    unit = await vmvPlatformService.getUnitForEditor(resolved.context, unitId, {
      requireVmvAdmin: true,
    });
  } catch (err) {
    const status = (err as { status?: number }).status;
    if (status === 404) {
      notFound();
    }
    return (
      <NoticeCard
        title="This Unit Could Not Be Opened"
        tone="danger"
        actions={<NoticeLink href="/vmv-admin">Back to Units</NoticeLink>}
      >
        <p>{errorMessage(err, "Unable to load the unit.")}</p>
      </NoticeCard>
    );
  }

  return (
    <UnitEditorForm
      mode="edit"
      actorRole="VMV_ADMIN"
      backHref="/vmv-admin"
      backLabel="Back to Units"
      submitApiUrl={`/api/vmv-admin/units/${encodeURIComponent(unit.unitId)}`}
      initialUnit={unit}
      createdSuccessBanner={
        sp.created === "1" &&
        unit.status === "ACTIVE" &&
        unit.dataStoreConfig?.provisioningStatus === "READY"
      }
    />
  );
}
