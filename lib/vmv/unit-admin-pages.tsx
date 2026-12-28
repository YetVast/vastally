import type { ReactNode } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AdminDashboard } from "@/components/admin/AdminDashboard";
import { AdminUnauthorizedCard } from "@/components/admin/AdminUnauthorizedCard";
import { ErrorBanner } from "@/components/ui/NoticeCard";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { errorMessage } from "@/lib/errors";
import { isTestDataEnvironmentAllowed } from "@/lib/test-data/environment";
import { signInHref } from "@/lib/vmv/unit-paths";
import { DEFAULT_LEGACY_UNIT_ID } from "@/lib/vmv/slug";
import { adminProfilesService } from "@/services/admin-profiles.service";
import { allianceService } from "@/services/alliance.service";
import { vmvPlatformService } from "@/services/vmv-platform.service";
import { vmvSeekerService } from "@/services/vmv-seeker.service";
import type { ServerAuthorizationContext } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";
import styles from "@/components/unit/UnitPages.module.css";

/**
 * Picks the unit an admin wants to work on (`?unit=<unitId>`, else their first unit) and checks
 * they administer it. Shared by `/unitadmin` and `/unitadmin/test`.
 */
export async function openUnitAdminPage(options: {
  routeLabel: string;
  requestedUnitId?: string;
}): Promise<
  { ok: true; ctx: ServerAuthorizationContext; unit: UnitRecord } | { ok: false; node: ReactNode }
> {
  const { context: ctx } = await resolveServerAuthContext();
  if (!ctx) redirect(signInHref("/unitadmin"));

  const isVmvAdmin = ctx.platformRole === "VMV_ADMIN";
  const refuse = (requiredRoleLabel: string, returnHref = "/", returnLabel = "← Return Home") => ({
    ok: false as const,
    node: (
      <AdminUnauthorizedCard
        yvUserId={ctx.userId}
        routeLabel={options.routeLabel}
        requiredRoleLabel={requiredRoleLabel}
        returnHref={returnHref}
        returnLabel={returnLabel}
      />
    ),
  });

  if (!isVmvAdmin && ctx.platformRole !== "UNIT_ADMIN") {
    return refuse("authorized UnitAdmins");
  }
  const requestedUnitId = options.requestedUnitId?.trim();
  if (requestedUnitId && !isVmvAdmin && !ctx.assignedUnitIds.includes(requestedUnitId)) {
    return refuse(
      "authorized UnitAdmins assigned to the requested unit",
      "/unitadmin",
      "← Return to Assigned Unit"
    );
  }

  try {
    const unitId =
      requestedUnitId ||
      ctx.assignedUnitIds[0] ||
      (await vmvPlatformService.listUnitsForVmvAdmin(ctx))[0]?.unitId ||
      DEFAULT_LEGACY_UNIT_ID;
    const unit = await vmvPlatformService.getUnitForEditor(ctx, unitId);
    const scoped = await resolveServerAuthContext({ unit });
    if (!scoped.context) redirect(signInHref("/unitadmin"));
    return { ok: true, ctx: scoped.context, unit };
  } catch (error) {
    if (isNextNavigation(error)) throw error;
    const reason = errorMessage(error, "authorized UnitAdmins assigned to this unit");
    return isVmvAdmin
      ? refuse(reason, "/vmv-admin", "← Return to VMVAdmin Units")
      : refuse(reason);
  }
}

/** `redirect()` and `notFound()` work by throwing; those must not be treated as failures. */
function isNextNavigation(error: unknown): boolean {
  const digest = (error as { digest?: unknown } | null)?.digest;
  return typeof digest === "string" && digest.startsWith("NEXT_");
}

async function listSwitchableUnits(ctx: ServerAuthorizationContext): Promise<UnitRecord[]> {
  if (ctx.platformRole === "VMV_ADMIN") {
    return vmvPlatformService.listUnitsForVmvAdmin(ctx).catch(() => []);
  }
  if (ctx.assignedUnitIds.length < 2) return [];
  const units = await Promise.all(
    // Suspended or unavailable units are left out of the switcher.
    ctx.assignedUnitIds.map((id) => vmvPlatformService.getUnitForEditor(ctx, id).catch(() => null))
  );
  return units.filter((unit) => unit !== null);
}

/** The UnitAdmin dashboard, with a switcher when the admin looks after several units. */
export async function renderUnitAdminDashboard(options: {
  ctx: ServerAuthorizationContext;
  unit: UnitRecord;
  authError?: string;
  switcherHref: (unit: UnitRecord) => string;
}) {
  const { ctx, unit } = options;
  const [firstPage, waitingMembers, contactRequests, switchableUnits] = await Promise.all([
    adminProfilesService.listUnifiedProfiles(ctx.user, unit),
    vmvSeekerService.listSeekersForUnitAdmin(ctx, unit, { status: "PENDING_APPROVAL" }),
    allianceService.listContactRequests(unit),
    listSwitchableUnits(ctx),
  ]);

  return (
    <div className={styles.stack}>
      <ErrorBanner message={options.authError} />
      {switchableUnits.length > 1 && (
        <nav className={styles.unitSwitcher} aria-label="Assigned units">
          <span className={styles.unitSwitcherLabel}>Assigned Units:</span>
          {switchableUnits.map((item) => (
            <Link
              key={item.unitId}
              href={options.switcherHref(item)}
              className={
                item.unitId === unit.unitId ? styles.unitSwitcherActive : styles.unitSwitcherLink
              }
            >
              {item.displayName} (/{item.slug})
            </Link>
          ))}
        </nav>
      )}
      <AdminDashboard
        initialStats={firstPage.counts}
        initialProfiles={firstPage.profiles}
        initialWaiting={{ members: waitingMembers.length, contacts: contactRequests.length }}
        testDataEnabled={isTestDataEnvironmentAllowed()}
        unitId={unit.unitId}
        unitSlug={unit.slug}
        unitDisplayName={unit.displayName}
      />
    </div>
  );
}
