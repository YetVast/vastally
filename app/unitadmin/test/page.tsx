import { notFound, redirect } from "next/navigation";
import { ModuleTestDataWorkbench } from "@/components/admin/ModuleTestDataWorkbench";
import { TestEnvironmentBlockedCard } from "@/components/admin/TestEnvironmentBlockedCard";
import { resolveServerAuthContext } from "@/lib/auth/context";
import {
  inspectTestDataEnvironment,
  isProductionDeployment,
  isTestDataEnvironmentAllowed,
} from "@/lib/test-data/environment";
import { TEST_DATA_MODULES, type TestDataModuleId } from "@/lib/test-data/modules";
import { openUnitAdminPage } from "@/lib/vmv/unit-admin-pages";
import { signInHref } from "@/lib/vmv/unit-paths";
import { testSeedService } from "@/services/test-seed.service";

export const dynamic = "force-dynamic";

export const metadata = { title: "Test Data" };

export default async function UnitAdminTestDataPage({
  searchParams,
}: {
  searchParams: Promise<{ module?: string; unit?: string }>;
}) {
  if (isProductionDeployment() || !isTestDataEnvironmentAllowed()) {
    const { context } = await resolveServerAuthContext();
    if (!context) redirect(signInHref("/unitadmin"));
    if (isProductionDeployment()) notFound();

    const environment = inspectTestDataEnvironment();
    return (
      <TestEnvironmentBlockedCard
        reason={
          environment.reason ||
          "Test-data actions are blocked because the configured database does not appear to be an isolated test database."
        }
        databaseLabel={environment.databaseLabel}
        backHref="/unitadmin"
      />
    );
  }

  const sp = await searchParams;
  const page = await openUnitAdminPage({
    requestedUnitId: sp.unit,
  });
  if (!page.ok) return page.node;

  const moduleId = (
    sp.module && sp.module in TEST_DATA_MODULES ? sp.module : "profiles"
  ) as TestDataModuleId;
  return (
    <ModuleTestDataWorkbench
      moduleId={moduleId}
      initialStatus={await testSeedService.getModuleStatus(moduleId, page.ctx.user, page.unit)}
      showDashboardModuleTabs={moduleId !== "settings"}
      unitId={page.unit.unitId}
      unitSlug={page.unit.slug}
      unitDisplayName={page.unit.displayName}
    />
  );
}
