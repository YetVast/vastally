import { NextRequest, NextResponse } from "next/server";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { assertSameOriginMutation } from "@/lib/auth/csrf";
import {
  readSeekerContextCookie,
  setSeekerContextCookie,
  signSeekerContextToken,
} from "@/lib/auth/seeker-context";
import { toPublicUnitSummary } from "@/lib/vmv/unit-resolver";
import {
  hasAdminPrecedenceForUnit,
  vmvSeekerService,
  VmvSeekerError,
} from "@/services/vmv-seeker.service";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" } as const;

/**
 * Programmatic endpoint to self-register, link a verified-email pending registration,
 * or retrieve an existing active Seeker registration in the target unit, binding the
 * host-bound `vmv_seeker_context` cookie.
 *
 * Ignores any browser-submitted yvUserId, email, unitId, role, or timestamps.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string }> }
) {
  const { unitSlug } = await params;

  try {
    assertSameOriginMutation(request);
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: 403, headers: NO_STORE }
    );
  }

  let resolved;
  try {
    resolved = await resolveServerAuthContext({ unitSlug });
  } catch (error) {
    const err = error as Error & { status?: number; code?: string };
    return NextResponse.json(
      { error: err.message, ...(err.code ? { code: err.code } : {}) },
      { status: err.status || 503, headers: NO_STORE }
    );
  }

  if (resolved.unitNotFound || !resolved.unit) {
    return NextResponse.json({ error: "Unit not found." }, { status: 404, headers: NO_STORE });
  }

  if (!resolved.context) {
    return NextResponse.json(
      {
        error: resolved.sessionRevoked
          ? "Session expired. Please sign in again."
          : "Authentication required",
      },
      { status: 401, headers: NO_STORE }
    );
  }

  const unit = resolved.unit;
  if (unit.status !== "ACTIVE") {
    return NextResponse.json(
      {
        error: `Unit "${unit.slug}" is currently ${unit.status.toLowerCase()}.`,
        code: "UNIT_INACTIVE",
      },
      { status: 403, headers: NO_STORE }
    );
  }

  if (hasAdminPrecedenceForUnit(resolved.context, unit)) {
    return NextResponse.json(
      {
        error:
          "Administrators are not automatically registered as Seekers in units they administer.",
        code: "ADMIN_ROLE_PRECEDENCE",
      },
      { status: 409, headers: NO_STORE }
    );
  }

  if (
    resolved.context.platformRole === "UNIT_ADMIN" &&
    !resolved.context.assignedUnitIds.includes(unit.unitId)
  ) {
    return NextResponse.json(
      {
        error: `Forbidden: You are not assigned as UnitAdmin for unit "${unit.slug}".`,
        code: "CROSS_UNIT_ACCESS_DENIED",
      },
      { status: 403, headers: NO_STORE }
    );
  }

  const existingCookie = await readSeekerContextCookie(resolved.context.user);
  if (
    existingCookie.present &&
    existingCookie.payload &&
    existingCookie.payload.unitId !== unit.unitId
  ) {
    return NextResponse.json(
      {
        error: `Your active Seeker session is bound to unit "${existingCookie.payload.unitSlug}". Use /api/seeker/switch-unit to switch explicitly.`,
        code: "CROSS_UNIT_ACCESS_DENIED",
        activeUnitSlug: existingCookie.payload.unitSlug,
      },
      { status: 403, headers: NO_STORE }
    );
  }

  try {
    const result = await vmvSeekerService.resolveOrRegisterSeekerForUnit(
      resolved.context,
      unit
    );
    const { token, maxAgeSeconds } = signSeekerContextToken({
      seeker: result.seeker,
      sessionUser: resolved.context.user,
    });

    const response = NextResponse.json(
      {
        seeker: result.selfDto,
        unitContext: result.unitContext,
        unit: toPublicUnitSummary(unit),
        created: result.created,
        linked: result.linked,
        redirectTo: `/${unit.slug}`,
      },
      { status: result.created ? 201 : 200, headers: NO_STORE }
    );
    setSeekerContextCookie(response, token, maxAgeSeconds);
    return response;
  } catch (error) {
    if (error instanceof VmvSeekerError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status, headers: NO_STORE }
      );
    }
    const err = error as Error & { status?: number; code?: string };
    return NextResponse.json(
      { error: err.message || "Registration failed.", ...(err.code ? { code: err.code } : {}) },
      { status: err.status || 500, headers: NO_STORE }
    );
  }
}
