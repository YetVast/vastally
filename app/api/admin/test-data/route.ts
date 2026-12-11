import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import { assertAdmin } from "@/lib/auth/rbac";
import { assertProtectedMutation } from "@/lib/auth/csrf";
import {
  assertSafeTestDataEnvironment,
  TestDataEnvironmentError,
} from "@/lib/test-data/environment";
import { isValidTestDataModuleId } from "@/lib/test-data/modules";
import { testSeedService } from "@/services/test-seed.service";

export const dynamic = "force-dynamic";

function isDeploymentProduction(): boolean {
  return (
    process.env.NODE_ENV === "production" ||
    process.env.VERCEL_ENV === "production" ||
    process.env.APP_ENV === "production" ||
    process.env.VASTALLY_ENV === "production"
  );
}

/**
 * GET /api/admin/test-data?module=<moduleId>
 * Read-only fixture status check for admins in approved dev/test environments.
 */
export async function GET(request: NextRequest) {
  if (isDeploymentProduction()) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  try {
    assertAdmin(user);
    assertSafeTestDataEnvironment();

    const moduleId = request.nextUrl.searchParams.get("module");
    if (!isValidTestDataModuleId(moduleId)) {
      return NextResponse.json(
        { error: "Valid module query parameter is required." },
        { status: 400 }
      );
    }

    const status = await testSeedService.getModuleStatus(moduleId, user);
    return NextResponse.json({ status }, { status: 200 });
  } catch (error) {
    const httpStatus = (error as { status?: number }).status || 500;
    return NextResponse.json({ error: (error as Error).message }, { status: httpStatus });
  }
}

/**
 * POST /api/admin/test-data
 * Protected mutation endpoint for seeding or cleaning up a module's isolated fixtures.
 * Enforces: non-production environment, safe test DB, admin RBAC, Same-Origin + CSRF token.
 */
export async function POST(request: NextRequest) {
  if (isDeploymentProduction()) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  try {
    assertAdmin(user);
    assertSafeTestDataEnvironment();

    const contentType = request.headers.get("content-type") || "";
    let moduleRaw: string | null = null;
    let actionRaw: string | null = null;
    let bodyToken: string | null = null;

    if (
      contentType.includes("application/x-www-form-urlencoded") ||
      contentType.includes("multipart/form-data")
    ) {
      const formData = await request.formData();
      moduleRaw = (formData.get("module") as string | null) ?? null;
      actionRaw = (formData.get("action") as string | null) ?? null;
      bodyToken = (formData.get("csrfToken") as string | null) ?? null;
    } else {
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
      if (!body || typeof body !== "object") {
        return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
      }
      moduleRaw = typeof body.module === "string" ? body.module : null;
      actionRaw = typeof body.action === "string" ? body.action : null;
      bodyToken = typeof body.csrfToken === "string" ? body.csrfToken : null;
    }

    assertProtectedMutation(request, user, "admin-test-data", bodyToken);

    if (!isValidTestDataModuleId(moduleRaw)) {
      return NextResponse.json({ error: "Unknown or missing test-data module." }, { status: 400 });
    }

    if (actionRaw !== "seed" && actionRaw !== "cleanup") {
      return NextResponse.json(
        { error: 'Unsupported action. Expected "seed" or "cleanup".' },
        { status: 400 }
      );
    }

    const result =
      actionRaw === "seed"
        ? await testSeedService.seedModuleAsAdmin(moduleRaw, user)
        : await testSeedService.cleanupModuleAsAdmin(moduleRaw, user);
    const status = await testSeedService.getModuleStatus(moduleRaw, user);

    return NextResponse.json({ result, status }, { status: 200 });
  } catch (error) {
    if (error instanceof TestDataEnvironmentError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    const httpStatus = (error as { status?: number }).status || 500;
    return NextResponse.json({ error: (error as Error).message }, { status: httpStatus });
  }
}
