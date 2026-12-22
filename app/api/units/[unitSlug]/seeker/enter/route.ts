import { NextRequest, NextResponse } from "next/server";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { resolveTrustedAppOrigin, sanitizeRelativeReturnTo } from "@/lib/auth/oauth";
import {
  readSeekerContextCookie,
  setSeekerContextCookie,
  signSeekerContextToken,
} from "@/lib/auth/seeker-context";
import {
  hasAdminPrecedenceForUnit,
  vmvSeekerService,
  VmvSeekerError,
} from "@/services/vmv-seeker.service";

export const dynamic = "force-dynamic";

function sanitizeUnitTargetPath(raw: string | null, unitSlug: string): string {
  const unitBase = `/${encodeURIComponent(unitSlug)}`;
  const cleaned = sanitizeRelativeReturnTo(raw);
  if (!cleaned) return unitBase;
  if (cleaned === unitBase || cleaned.startsWith(`${unitBase}/`) || cleaned.startsWith(`${unitBase}?`)) {
    return cleaned;
  }
  return unitBase;
}

/**
 * Browser entrypoint after Yet Vast Auth sign-in for a specific VMV unit.
 * - Preserves VMV_ADMIN and assigned UNIT_ADMIN role precedence (never auto-converts to Seeker).
 * - Blocks silent cross-unit switching if an active `vmv_seeker_context` cookie is bound to another unit.
 * - Executes Method 1 (self-registration), Method 2 (verified-email identity linking),
 *   or repeat-login retrieval atomically in `vmv_seekers`.
 * - Sets host-bound `vmv_seeker_context` cookie strictly for ACTIVE identity-linked registrations.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string }> }
) {
  const { unitSlug } = await params;

  let origin: string;
  try {
    origin = await resolveTrustedAppOrigin(request.nextUrl.origin);
  } catch {
    origin = request.nextUrl.origin;
  }

  let resolved;
  try {
    resolved = await resolveServerAuthContext({ unitSlug });
  } catch (error) {
    const err = error as Error & { code?: string };
    const code = err.code || "FIRESTORE_UNAVAILABLE";
    return NextResponse.redirect(
      new URL(`/${encodeURIComponent(unitSlug)}?seeker_error=${encodeURIComponent(code)}`, origin)
    );
  }

  if (resolved.unitNotFound || !resolved.unit) {
    return NextResponse.json({ error: "Unit not found." }, { status: 404 });
  }

  const unit = resolved.unit;
  const safeNext = sanitizeUnitTargetPath(request.nextUrl.searchParams.get("next"), unit.slug);

  if (!resolved.context) {
    const returnTo = `/api/units/${encodeURIComponent(unit.slug)}/seeker/enter${
      safeNext !== `/${encodeURIComponent(unit.slug)}`
        ? `?next=${encodeURIComponent(safeNext)}`
        : ""
    }`;
    return NextResponse.redirect(
      new URL(`/api/auth/signin?returnTo=${encodeURIComponent(returnTo)}`, origin)
    );
  }

  if (unit.status !== "ACTIVE") {
    return NextResponse.redirect(
      new URL(`/${encodeURIComponent(unit.slug)}?seeker_error=UNIT_INACTIVE`, origin)
    );
  }

  // Role precedence: never auto-convert VMV_ADMIN or assigned UNIT_ADMIN into Seekers.
  if (hasAdminPrecedenceForUnit(resolved.context, unit)) {
    return NextResponse.redirect(new URL(safeNext, origin));
  }

  // Strict UnitAdmin isolation: unassigned UnitAdmin cannot enter another unit as a Seeker.
  if (
    resolved.context.platformRole === "UNIT_ADMIN" &&
    !resolved.context.assignedUnitIds.includes(unit.unitId)
  ) {
    return NextResponse.redirect(
      new URL(`/${encodeURIComponent(unit.slug)}?seeker_error=CROSS_UNIT_ACCESS_DENIED`, origin)
    );
  }

  // Strict multi-unit guard: never silently switch an active unit-bound Seeker context.
  const existingCookie = await readSeekerContextCookie(resolved.context.user);
  if (
    existingCookie.present &&
    existingCookie.payload &&
    existingCookie.payload.unitId !== unit.unitId
  ) {
    return NextResponse.redirect(
      new URL(
        `/${encodeURIComponent(unit.slug)}?unit_error=active_unit_bound&activeUnit=${encodeURIComponent(
          existingCookie.payload.unitSlug
        )}`,
        origin
      )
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

    const response = NextResponse.redirect(new URL(safeNext, origin));
    setSeekerContextCookie(response, token, maxAgeSeconds);
    return response;
  } catch (error) {
    const code =
      error instanceof VmvSeekerError
        ? error.code
        : (error as { code?: string }).code || "SEEKER_REGISTRATION_FAILED";
    return NextResponse.redirect(
      new URL(`/${encodeURIComponent(unit.slug)}?seeker_error=${encodeURIComponent(code)}`, origin)
    );
  }
}
