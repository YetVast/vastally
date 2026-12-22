import Link from "next/link";
import { redirect } from "next/navigation";
import { AdminDashboard } from "@/components/admin/AdminDashboard";
import { AdminUnauthorizedCard } from "@/components/admin/AdminUnauthorizedCard";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { assertUnitAdminAccess } from "@/lib/auth/rbac";
import { isTestDataEnvironmentAllowed } from "@/lib/test-data/environment";
import { resolveDefaultLegacyUnit } from "@/lib/vmv/unit-resolver";
import { profileService } from "@/services/profile.service";
import { vmvPlatformService } from "@/services/vmv-platform.service";
import type { UnitRecord } from "@/types/vmv";

export const dynamic = "force-dynamic";

interface UnitAdminPageProps {
  searchParams: Promise<{ unit?: string }>;
}

export default async function UnitAdminDashboardPage({ searchParams }: UnitAdminPageProps) {
  const resolved = await resolveServerAuthContext();
  if (!resolved.context) {
    redirect("/api/auth/signin?returnTo=/unitadmin");
  }

  const ctx = resolved.context;
  if (ctx.platformRole !== "UNIT_ADMIN" && ctx.platformRole !== "VMV_ADMIN") {
    return (
      <AdminUnauthorizedCard
        yvUserId={ctx.userId}
        routeLabel="/unitadmin"
        requiredRoleLabel="authorized UnitAdmins"
      />
    );
  }

  const sp = await searchParams;
  let targetUnitId = sp.unit?.trim() || "";

  if (targetUnitId) {
    if (ctx.platformRole !== "VMV_ADMIN" && !ctx.assignedUnitIds.includes(targetUnitId)) {
      return (
        <AdminUnauthorizedCard
          yvUserId={ctx.userId}
          routeLabel="/unitadmin"
          requiredRoleLabel="authorized UnitAdmins assigned to the requested unit"
          returnHref="/unitadmin"
          returnLabel="← Return to Assigned Unit"
        />
      );
    }
  } else if (ctx.assignedUnitIds.length > 0) {
    targetUnitId = ctx.assignedUnitIds[0];
  } else if (ctx.platformRole === "VMV_ADMIN") {
    try {
      const allUnits = await vmvPlatformService.listUnitsForVmvAdmin(ctx);
      targetUnitId = allUnits[0]?.unitId || (await resolveDefaultLegacyUnit()).unitId;
    } catch (err) {
      return (
        <AdminUnauthorizedCard
          yvUserId={ctx.userId}
          routeLabel="/unitadmin"
          requiredRoleLabel={
            err instanceof Error
              ? err.message
              : "VMV Firestore persistence is currently unavailable."
          }
          returnHref="/vmv-admin"
          returnLabel="← Return to VMVAdmin Units"
        />
      );
    }
  } else {
    return (
      <AdminUnauthorizedCard
        yvUserId={ctx.userId}
        routeLabel="/unitadmin"
        requiredRoleLabel="authorized UnitAdmins assigned to an active unit"
      />
    );
  }

  let unit: UnitRecord;
  try {
    unit = await vmvPlatformService.getUnitForEditor(ctx, targetUnitId);
  } catch (err) {
    return (
      <AdminUnauthorizedCard
        yvUserId={ctx.userId}
        routeLabel="/unitadmin"
        requiredRoleLabel={
          err instanceof Error
            ? err.message
            : "authorized UnitAdmins assigned to this unit"
        }
        returnHref={ctx.platformRole === "VMV_ADMIN" ? "/vmv-admin" : "/"}
        returnLabel={ctx.platformRole === "VMV_ADMIN" ? "← Return to VMVAdmin Units" : "← Return Home"}
      />
    );
  }

  const scoped = await resolveServerAuthContext({ unit });
  if (!scoped.context) {
    redirect("/api/auth/signin?returnTo=/unitadmin");
  }

  try {
    assertUnitAdminAccess(scoped.context, unit);
  } catch {
    return (
      <AdminUnauthorizedCard
        yvUserId={ctx.userId}
        routeLabel="/unitadmin"
        requiredRoleLabel={`authorized UnitAdmins assigned to ${unit.displayName}`}
        returnHref="/"
        returnLabel="← Return Home"
      />
    );
  }

  const assignedUnitSummaries: Array<{ unitId: string; displayName: string; slug: string }> = [];
  if (ctx.platformRole === "UNIT_ADMIN" && ctx.assignedUnitIds.length > 1) {
    for (const id of ctx.assignedUnitIds) {
      try {
        const candidate = await vmvPlatformService.getUnitForEditor(ctx, id);
        assignedUnitSummaries.push({
          unitId: candidate.unitId,
          displayName: candidate.displayName,
          slug: candidate.slug,
        });
      } catch {
        // Ignore unavailable/suspended unit options in switcher
      }
    }
  } else if (ctx.platformRole === "VMV_ADMIN") {
    const allUnits = await vmvPlatformService.listUnitsForVmvAdmin(ctx);
    for (const candidate of allUnits) {
      assignedUnitSummaries.push({
        unitId: candidate.unitId,
        displayName: candidate.displayName,
        slug: candidate.slug,
      });
    }
  }

  const stats = await profileService.getAdminStats(scoped.context.user, false, unit);
  const testDataEnabled = isTestDataEnvironmentAllowed();

  const apiBasePath = unit.isLegacyDefaultUnit
    ? "/api"
    : `/api/units/${encodeURIComponent(unit.slug)}`;
  const unitBasePath = unit.isLegacyDefaultUnit
    ? ""
    : `/${encodeURIComponent(unit.slug)}`;
  const addProfileHref = unit.isLegacyDefaultUnit
    ? "/addprofile"
    : `/${encodeURIComponent(unit.slug)}/addprofile`;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
      {assignedUnitSummaries.length > 1 && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.5rem",
            flexWrap: "wrap",
            padding: "0.75rem 1rem",
            backgroundColor: "var(--card)",
            border: "1px solid var(--border)",
            borderRadius: "var(--radius-md)",
            fontSize: "0.85rem",
          }}
        >
          <span style={{ fontWeight: 600, color: "var(--muted-foreground)" }}>
            Assigned Units:
          </span>
          {assignedUnitSummaries.map((item) => {
            const active = item.unitId === unit.unitId;
            return (
              <Link
                key={item.unitId}
                href={`/unitadmin?unit=${encodeURIComponent(item.unitId)}`}
                style={{
                  padding: "0.3rem 0.7rem",
                  borderRadius: "var(--radius-sm)",
                  textDecoration: "none",
                  fontWeight: 600,
                  backgroundColor: active ? "var(--primary)" : "var(--secondary)",
                  color: active ? "var(--primary-foreground)" : "var(--foreground)",
                  border: "1px solid var(--border)",
                }}
              >
                {item.displayName} (/{item.slug})
              </Link>
            );
          })}
        </div>
      )}

      <AdminDashboard
        currentUser={scoped.context.user}
        initialStats={stats}
        testDataEnabled={testDataEnabled}
        unitSlug={unit.isLegacyDefaultUnit ? undefined : unit.slug}
        unitDisplayName={unit.displayName}
        apiBasePath={apiBasePath}
        unitBasePath={unitBasePath}
        settingsHref={
          unit.isLegacyDefaultUnit
            ? `/editunit/${encodeURIComponent(unit.unitId)}`
            : `/${encodeURIComponent(unit.slug)}/settings`
        }
        addProfileHref={addProfileHref}
        testHrefBase={`/unitadmin/test?unit=${encodeURIComponent(unit.unitId)}`}
      />
    </div>
  );
}
