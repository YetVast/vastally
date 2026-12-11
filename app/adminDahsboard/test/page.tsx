import { notFound, redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth/session";
import { issueCsrfToken } from "@/lib/auth/csrf";
import { inspectTestDataEnvironment } from "@/lib/test-data/environment";
import {
  DASHBOARD_TEST_DATA_MODULES,
  TestDataModuleId,
} from "@/lib/test-data/modules";
import { testSeedService } from "@/services/test-seed.service";
import { AdminUnauthorizedCard } from "@/components/admin/AdminUnauthorizedCard";
import { TestEnvironmentBlockedCard } from "@/components/admin/TestEnvironmentBlockedCard";
import { ModuleTestDataWorkbench } from "@/components/admin/ModuleTestDataWorkbench";

export const dynamic = "force-dynamic";

function isDeploymentProduction(): boolean {
  return (
    process.env.NODE_ENV === "production" ||
    process.env.VERCEL_ENV === "production" ||
    process.env.APP_ENV === "production" ||
    process.env.VASTALLY_ENV === "production"
  );
}

export default async function AdminDashboardTestPage({
  searchParams,
}: {
  searchParams?: Promise<{ module?: string }>;
}) {
  if (isDeploymentProduction()) {
    notFound();
  }

  const user = await getSessionUser();
  if (!user) {
    redirect("/?auth_error=Please+sign+in+to+access+admin+test+data+tools.");
  }

  if (user.role !== "ADMIN") {
    return <AdminUnauthorizedCard yvUserId={user.yvUserId} routeLabel="/adminDahsboard/test" />;
  }

  const envStatus = inspectTestDataEnvironment();
  if (!envStatus.allowed) {
    return (
      <TestEnvironmentBlockedCard
        reason={
          envStatus.reason ||
          "Test-data actions are blocked because the configured database does not appear to be an isolated test database."
        }
        databaseLabel={envStatus.databaseLabel}
        backHref="/adminDahsboard"
      />
    );
  }

  const params = searchParams ? await searchParams : {};
  if (params.module === "settings") {
    redirect("/admin/settings/test");
  }

  const moduleId: TestDataModuleId = DASHBOARD_TEST_DATA_MODULES.includes(
    params.module as TestDataModuleId
  )
    ? (params.module as TestDataModuleId)
    : "profiles";

  const initialStatus = await testSeedService.getModuleStatus(moduleId, user);
  const csrfToken = issueCsrfToken(user, "admin-test-data");

  return (
    <ModuleTestDataWorkbench
      moduleId={moduleId}
      initialStatus={initialStatus}
      csrfToken={csrfToken}
      showDashboardModuleTabs={true}
    />
  );
}
