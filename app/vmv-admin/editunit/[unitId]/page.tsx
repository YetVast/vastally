import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AdminUnauthorizedCard } from "@/components/admin/AdminUnauthorizedCard";
import { UnitEditorForm } from "@/components/vmv/UnitEditorForm";
import { UnitLifecycleAndAdminsPanel } from "@/components/vmv/UnitLifecycleAndAdminsPanel";
import { VmvSessionEndedCard } from "@/components/vmv/VmvSessionEndedCard";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { vmvPlatformService } from "@/services/vmv-platform.service";
import styles from "@/components/vmv/VmvAdmin.module.css";

export const dynamic = "force-dynamic";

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
    const returnTo = `/vmv-admin/editunit/${unitId}`;
    if (resolved.sessionRevoked) {
      return (
        <VmvSessionEndedCard
          reason={resolved.revocationReason}
          returnTo={returnTo}
        />
      );
    }
    redirect(
      `/api/auth/signin?returnTo=${encodeURIComponent(returnTo)}`
    );
  }
  if (resolved.context.platformRole !== "VMV_ADMIN") {
    return (
      <AdminUnauthorizedCard
        yvUserId={resolved.context.userId}
        routeLabel={`/vmv-admin/editunit/${unitId}`}
        requiredRoleLabel="configured VMVAdmin accounts"
      />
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
      <section className={styles.card}>
        <div className={styles.alertError}>
          {err instanceof Error ? err.message : "Unable to load unit."}
        </div>
        <div>
          <Link href="/vmv-admin" className={styles.secondaryBtn}>
            Back to Units
          </Link>
        </div>
      </section>
    );
  }

  return (
    <>
      <UnitEditorForm
        mode="edit"
        actorRole="VMV_ADMIN"
        submitApiUrl={`/api/vmv-admin/units/${encodeURIComponent(unit.unitId)}`}
        initialUnit={unit}
        createdSuccessBanner={
          sp.created === "1" &&
          unit.status === "ACTIVE" &&
          unit.dataStoreConfig?.provisioningStatus === "READY"
        }
      />
      <UnitLifecycleAndAdminsPanel initialUnit={unit} />
    </>
  );
}
