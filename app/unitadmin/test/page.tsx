import { notFound, redirect } from "next/navigation";
import { AdminUnauthorizedCard } from "@/components/admin/AdminUnauthorizedCard";
import { ModuleTestDataWorkbench } from "@/components/admin/ModuleTestDataWorkbench";
import { TestEnvironmentBlockedCard } from "@/components/admin/TestEnvironmentBlockedCard";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { issueCsrfToken } from "@/lib/auth/csrf";
import { assertUnitAdminAccess } from "@/lib/auth/rbac";
import {
  inspectTestDataEnvironment,
  isTestDataEnvironmentAllowed,
} from "@/lib/test-data/environment";
import {
  DASHBOARD_TEST_DATA_MODULES,
  TestDataModuleId,
} from "@/lib/test-data/modules";
import { resolveDefaultLegacyUnit } from "@/lib/vmv/unit-resolver";
import { testSeedService } from "@/services/test-seed.service";
import { vmvPlatformService } from "@/services/vmv-platform.service";
import type { UnitRecord } from "@/types/vmv";

export const dynamic = "force-dynamic";

function isDeploymentProduction(): boolean {
  return (
    process.env.NODE_ENV === "production" ||
    process.env.VERCEL_ENV === "production" ||
    process.env.APP_ENV === "production" ||
    process.env.VASTALLY_ENV === "production"
  );
}

export default async function UnitAdminTestDataPage({
  searchParams,
}: {
  searchParams: Promise<{ module?: string; unit?: string }>;
}) {
  if (isDeploymentProduction() || !isTestDataEnvironmentAllowed()) {
    const resolved = await resolveServerAuthContext();
    if (!resolved.context) {
      redirect("/api/auth/signin?returnTo=/unitadmin");
    }
    if (isDeploymentProduction()) {
      notFound();
    }
    const envStatus = inspectTestDataEnvironment();
    return (
      <TestEnvironmentBlockedCard
        reason={
          envStatus.reason ||
          "Test-data actions are blocked because the configured database does not appear to be an isolated test database."
        }
        databaseLabel={envStatus.databaseLabel}
        backHref="/unitadmin"
      />
    );
  }

  const sp = await searchParams;
  const resolved = await resolveServerAuthContext();
  if (!resolved.context) {
    redirect("/api/auth/signin?returnTo=/unitadmin");
  }

  const ctx = resolved.context;
  if (ctx.platformRole !== "UNIT_ADMIN" && ctx.platformRole !== "VMV_ADMIN") {
    return (
      <AdminUnauthorizedCard
        yvUserId={ctx.userId}
        routeLabel="/unitadmin/test"
        requiredRoleLabel="authorized UnitAdmins"
      />
    );
  }

  let targetUnitId = sp.unit?.trim() || "";
  if (targetUnitId) {
    if (ctx.platformRole !== "VMV_ADMIN" && !ctx.assignedUnitIds.includes(targetUnitId)) {
      return (
        <AdminUnauthorizedCard
          yvUserId={ctx.userId}
          routeLabel="/unitadmin/test"
          requiredRoleLabel="authorized UnitAdmins assigned to this unit"
          returnHref="/unitadmin"
          returnLabel="← Return to Assigned Unit"
        />
      );
    }
  } else if (ctx.assignedUnitIds.length > 0) {
    targetUnitId = ctx.assignedUnitIds[0];
  } else if (ctx.platformRole === "VMV_ADMIN") {
    const allUnits = await vmvPlatformService.listUnitsForVmvAdmin(ctx);
    targetUnitId = allUnits[0]?.unitId || (await resolveDefaultLegacyUnit()).unitId;
  } else {
    return (
      <AdminUnauthorizedCard
        yvUserId={ctx.userId}
        routeLabel="/unitadmin/test"
        requiredRoleLabel="authorized UnitAdmins assigned to an active unit"
      />
    );
  }

  let unit: UnitRecord;
  try {
    unit = await vmvPlatformService.getUnitForEditor(ctx, targetUnitId);
  } catch {
    return (
      <AdminUnauthorizedCard
        yvUserId={ctx.userId}
        routeLabel="/unitadmin/test"
        requiredRoleLabel="authorized UnitAdmins assigned to this unit"
        returnHref="/unitadmin"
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
        routeLabel="/unitadmin/test"
        requiredRoleLabel={`authorized UnitAdmins assigned to ${unit.displayName}`}
        returnHref="/"
      />
    );
  }

  const validModules: TestDataModuleId[] = [...DASHBOARD_TEST_DATA_MODULES, "settings"];
  const moduleId: TestDataModuleId = validModules.includes(sp.module as TestDataModuleId)
    ? (sp.module as TestDataModuleId)
    : "profiles";

  const initialStatus = await testSeedService.getModuleStatus(moduleId, scoped.context.user, unit);
  const csrfToken = issueCsrfToken(scoped.context.user, "admin-test-data");

  return (
    <ModuleTestDataWorkbench
      moduleId={moduleId}
      initialStatus={initialStatus}
      csrfToken={csrfToken}
      showDashboardModuleTabs={moduleId !== "settings"}
      unitId={unit.unitId}
      unitSlug={unit.isLegacyDefaultUnit ? undefined : unit.slug}
      unitDisplayName={unit.displayName}
      apiBasePath={unit.isLegacyDefaultUnit ? "/api" : `/api/units/${encodeURIComponent(unit.slug)}`}
    />
  );
}
