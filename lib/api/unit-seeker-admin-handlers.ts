import { NextRequest, NextResponse } from "next/server";
import { resolveUnitAdminApi } from "@/lib/api/unit-auth";
import { assertSameOriginMutation } from "@/lib/auth/csrf";
import { vmvSeekerService, VmvSeekerError } from "@/services/vmv-seeker.service";
import type { VmvSeekerRegistrationSource, VmvSeekerStatus } from "@/types/vmv-seeker";

const NO_STORE = { "Cache-Control": "no-store" } as const;
const VALID_STATUSES = new Set<VmvSeekerStatus>([
  "PENDING_IDENTITY",
  "ACTIVE",
  "SUSPENDED",
]);
const VALID_SOURCES = new Set<VmvSeekerRegistrationSource>([
  "SELF_REGISTERED",
  "UNIT_ADMIN_CREATED",
]);

function errorResponse(error: unknown) {
  if (error instanceof VmvSeekerError) {
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: error.status, headers: NO_STORE }
    );
  }
  const err = error as Error & { status?: number; code?: string };
  return NextResponse.json(
    { error: err.message || "Operation failed.", ...(err.code ? { code: err.code } : {}) },
    { status: err.status || 500, headers: NO_STORE }
  );
}

export async function handleAdminSeekerRegistrationsGet(
  request: NextRequest,
  unitSlug: string | null
) {
  const resolved = await resolveUnitAdminApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  const sp = request.nextUrl.searchParams;
  const search = sp.get("search")?.trim() || undefined;
  const rawStatus = sp.get("status")?.trim() || "";
  const rawSource = sp.get("source")?.trim() || "";

  if (rawStatus && !VALID_STATUSES.has(rawStatus as VmvSeekerStatus)) {
    return NextResponse.json(
      { error: "Invalid status filter." },
      { status: 400, headers: NO_STORE }
    );
  }
  if (rawSource && !VALID_SOURCES.has(rawSource as VmvSeekerRegistrationSource)) {
    return NextResponse.json(
      { error: "Invalid registrationSource filter." },
      { status: 400, headers: NO_STORE }
    );
  }

  try {
    const seekers = await vmvSeekerService.listSeekersForUnitAdmin(
      resolved.ctx,
      resolved.unit,
      {
        search,
        ...(rawStatus ? { status: rawStatus as VmvSeekerStatus } : {}),
        ...(rawSource
          ? { registrationSource: rawSource as VmvSeekerRegistrationSource }
          : {}),
      }
    );
    return NextResponse.json(
      { unitId: resolved.unit.unitId, unitSlug: resolved.unit.slug, seekers },
      { status: 200, headers: NO_STORE }
    );
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handleAdminSeekerRegistrationsPost(
  request: NextRequest,
  unitSlug: string | null
) {
  const resolved = await resolveUnitAdminApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    assertSameOriginMutation(request);
  } catch (error) {
    return errorResponse(error);
  }

  let rawBody: Record<string, unknown>;
  try {
    rawBody = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON payload." },
      { status: 400, headers: NO_STORE }
    );
  }

  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    return NextResponse.json(
      { error: "Invalid request payload." },
      { status: 400, headers: NO_STORE }
    );
  }

  // Strictly extract ONLY permitted fields; ignore any browser-submitted yvUserId,
  // role, unitId, unitSlug, status, registrationSource, createdByYvUserId, seekerId, or timestamps.
  const email = typeof rawBody.email === "string" ? rawBody.email : "";
  const displayName =
    typeof rawBody.displayName === "string" ? rawBody.displayName : undefined;

  try {
    const seeker = await vmvSeekerService.createPendingSeekerByUnitAdmin(
      resolved.ctx,
      resolved.unit,
      { email, displayName }
    );
    return NextResponse.json({ seeker }, { status: 201, headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handleAdminSeekerRegistrationByIdGet(
  unitSlug: string | null,
  seekerId: string
) {
  const resolved = await resolveUnitAdminApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    const seeker = await vmvSeekerService.getSeekerDetailForUnitAdmin(
      resolved.ctx,
      resolved.unit,
      decodeURIComponent(seekerId)
    );
    return NextResponse.json({ seeker }, { status: 200, headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handleAdminSeekerRegistrationByIdPatch(
  request: NextRequest,
  unitSlug: string | null,
  seekerId: string
) {
  const resolved = await resolveUnitAdminApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    assertSameOriginMutation(request);
  } catch (error) {
    return errorResponse(error);
  }

  let rawBody: Record<string, unknown>;
  try {
    rawBody = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON payload." },
      { status: 400, headers: NO_STORE }
    );
  }

  const action = rawBody?.action;
  if (action !== "SUSPEND" && action !== "REACTIVATE") {
    return NextResponse.json(
      { error: 'Action must be "SUSPEND" or "REACTIVATE".' },
      { status: 400, headers: NO_STORE }
    );
  }

  const reason = typeof rawBody.reason === "string" ? rawBody.reason : undefined;

  try {
    const seeker = await vmvSeekerService.updateSeekerStatusByUnitAdmin(
      resolved.ctx,
      resolved.unit,
      decodeURIComponent(seekerId),
      action,
      reason
    );
    return NextResponse.json({ seeker }, { status: 200, headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}
