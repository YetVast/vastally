import { NextRequest, NextResponse } from "next/server";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { assertProtectedMutation } from "@/lib/auth/csrf";
import {
  clearSeekerContextCookie,
  setSeekerContextCookie,
  signSeekerContextToken,
} from "@/lib/auth/seeker-context";
import { normalizeUnitSlug } from "@/lib/vmv/slug";
import {
  hasAdminPrecedenceForUnit,
  vmvSeekerService,
  VmvSeekerError,
} from "@/services/vmv-seeker.service";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" } as const;

/**
 * Explicit, CSRF-protected unit-switch endpoint for multi-unit Seekers.
 * Preserves the Yet Vast Auth session cookie untouched and only replaces
 * `vmv_seeker_context` after the target unit and Seeker registration succeed.
 */
export async function POST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON payload." },
      { status: 400, headers: NO_STORE }
    );
  }

  const rawSlug = typeof body?.targetUnitSlug === "string" ? body.targetUnitSlug : "";
  const targetSlug = normalizeUnitSlug(rawSlug);
  if (!targetSlug) {
    return NextResponse.json(
      { error: "targetUnitSlug is required." },
      { status: 400, headers: NO_STORE }
    );
  }

  let resolved;
  try {
    resolved = await resolveServerAuthContext({ unitSlug: targetSlug });
  } catch (error) {
    const err = error as Error & { status?: number; code?: string };
    return NextResponse.json(
      { error: err.message, ...(err.code ? { code: err.code } : {}) },
      { status: err.status || 503, headers: NO_STORE }
    );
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

  try {
    assertProtectedMutation(
      request,
      resolved.context.user,
      "seeker-switch-unit",
      typeof body.csrfToken === "string" ? body.csrfToken : null
    );
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: 403, headers: NO_STORE }
    );
  }

  if (resolved.unitNotFound || !resolved.unit) {
    return NextResponse.json({ error: "Target unit not found." }, { status: 404, headers: NO_STORE });
  }

  const targetUnit = resolved.unit;
  if (targetUnit.status !== "ACTIVE") {
    return NextResponse.json(
      {
        error: `Unit "${targetUnit.slug}" is currently ${targetUnit.status.toLowerCase()}.`,
        code: "UNIT_INACTIVE",
      },
      { status: 403, headers: NO_STORE }
    );
  }

  // Administrators switching to an administered unit clear any prior Seeker context.
  if (hasAdminPrecedenceForUnit(resolved.context, targetUnit)) {
    const response = NextResponse.json(
      {
        switched: true,
        role: resolved.context.platformRole,
        unitContext: null,
        redirectTo: `/${targetUnit.slug}`,
      },
      { status: 200, headers: NO_STORE }
    );
    clearSeekerContextCookie(response);
    return response;
  }

  try {
    const result = await vmvSeekerService.resolveOrRegisterSeekerForUnit(
      resolved.context,
      targetUnit
    );
    const { token, maxAgeSeconds } = signSeekerContextToken({
      seeker: result.seeker,
      sessionUser: resolved.context.user,
    });

    const response = NextResponse.json(
      {
        switched: true,
        seeker: result.selfDto,
        unitContext: result.unitContext,
        created: result.created,
        linked: result.linked,
        redirectTo: `/${targetUnit.slug}`,
      },
      { status: 200, headers: NO_STORE }
    );
    setSeekerContextCookie(response, token, maxAgeSeconds);
    return response;
  } catch (error) {
    // Do NOT clear or alter existing unit context cookie on failure.
    if (error instanceof VmvSeekerError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status, headers: NO_STORE }
      );
    }
    const err = error as Error & { status?: number; code?: string };
    return NextResponse.json(
      { error: err.message || "Failed to switch unit.", ...(err.code ? { code: err.code } : {}) },
      { status: err.status || 500, headers: NO_STORE }
    );
  }
}
