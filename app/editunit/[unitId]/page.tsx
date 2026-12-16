import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AdminUnauthorizedCard } from "@/components/admin/AdminUnauthorizedCard";
import { UnitEditorForm } from "@/components/vmv/UnitEditorForm";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { vmvPlatformService } from "@/services/vmv-platform.service";
import styles from "@/components/vmv/VmvAdmin.module.css";

export const dynamic = "force-dynamic";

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
          routeLabel={`/editunit/${unitId}`}
          requiredRoleLabel="authorized UnitAdmins assigned to this unit"
          returnHref={ctx.platformRole === "UNIT_ADMIN" ? "/unitadmin" : "/"}
          returnLabel={
            ctx.platformRole === "UNIT_ADMIN" ? "← Return to UnitAdmin Dashboard" : "← Return Home"
          }
        />
      );
    }

    return (
      <div className={styles.pageContainer}>
        <section className={styles.card}>
          <div className={styles.alertError}>
            {err instanceof Error ? err.message : "Unable to load unit."}
          </div>
          <div>
            <Link
              href={ctx.platformRole === "VMV_ADMIN" ? "/vmv-admin" : "/unitadmin"}
              className={styles.secondaryBtn}
            >
              Back
            </Link>
          </div>
        </section>
      </div>
    );
  }

  const isVmvAdmin = ctx.platformRole === "VMV_ADMIN";

  return (
    <div className={styles.pageContainer}>
      <UnitEditorForm
        mode="edit"
        actorRole={isVmvAdmin ? "VMV_ADMIN" : "UNIT_ADMIN"}
        submitApiUrl={`/api/unitadmin/units/${encodeURIComponent(unit.unitId)}`}
        backHref={isVmvAdmin ? "/vmv-admin" : `/unitadmin?unit=${encodeURIComponent(unit.unitId)}`}
        backLabel={isVmvAdmin ? "Back to Units" : "Back to UnitAdmin Dashboard"}
        initialUnit={unit}
      />
    </div>
  );
}
