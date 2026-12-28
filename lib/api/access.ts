import { resolveServerAuthContext } from "@/lib/auth/context";
import { assertUnitAdminAccess, assertVmvAdmin } from "@/lib/auth/rbac";
import { readSeekerContextCookie } from "@/lib/auth/seeker-context";
import { HttpError } from "@/lib/errors";
import { assertUnitActiveForSeeker } from "@/lib/vmv/unit-resolver";
import { hasAdminPrecedenceForUnit, vmvSeekerService } from "@/services/vmv-seeker.service";
import type { ServerAuthorizationContext } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";
import type { VmvSeekerRecord, VmvSeekerUnitContext } from "@/types/vmv-seeker";

export interface SignedInAccess {
  ctx: ServerAuthorizationContext;
}

export interface UnitAdminAccess extends SignedInAccess {
  unit: UnitRecord;
}

export interface UnitMemberAccess extends UnitAdminAccess {
  /** True for this unit's UnitAdmins and for VMVAdmin, who have no member registration. */
  isAdmin: boolean;
  seeker?: VmvSeekerRecord;
  unitContext?: VmvSeekerUnitContext;
}

function assertSignedIn(resolved: {
  context: ServerAuthorizationContext | null;
  sessionRevoked: boolean;
}): ServerAuthorizationContext {
  if (resolved.context) return resolved.context;
  throw new HttpError(
    401,
    resolved.sessionRevoked
      ? "Session expired or revoked. Please sign in again."
      : "Authentication required"
  );
}

async function resolveUnitAccess(unitSlug: string) {
  const resolved = await resolveServerAuthContext({ unitSlug });
  if (!resolved.unit) throw new HttpError(404, "Unit not found.");
  return { ...resolved, unit: resolved.unit };
}

/** Keeps UnitAdmins of other units, and members bound to another unit, out of this one. */
async function assertUnitBoundary(ctx: ServerAuthorizationContext, unit: UnitRecord) {
  if (hasAdminPrecedenceForUnit(ctx, unit)) return;
  if (ctx.platformRole === "UNIT_ADMIN") {
    throw new HttpError(
      403,
      `Forbidden: You are not assigned as UnitAdmin for unit "${unit.slug}".`,
      "CROSS_UNIT_ACCESS_DENIED"
    );
  }
  const { payload } = await readSeekerContextCookie(ctx.user);
  if (payload && payload.unitId !== unit.unitId) {
    throw new HttpError(
      403,
      `Forbidden: Your active Seeker session is bound to unit "${payload.unitSlug}". Switch units explicitly to access "${unit.slug}".`,
      "CROSS_UNIT_ACCESS_DENIED",
      { activeUnitSlug: payload.unitSlug }
    );
  }
}

export async function requireSignedIn(): Promise<SignedInAccess> {
  return { ctx: assertSignedIn(await resolveServerAuthContext()) };
}

export async function requireVmvAdmin(): Promise<SignedInAccess> {
  const access = await requireSignedIn();
  assertVmvAdmin(access.ctx);
  return access;
}

/** An active unit's public information; sign-in is not needed, but unit boundaries still apply. */
export async function requirePublicUnit(unitSlug: string): Promise<UnitRecord> {
  const { unit, context } = await resolveUnitAccess(unitSlug);
  assertUnitActiveForSeeker(unit);
  if (context) await assertUnitBoundary(context, unit);
  return unit;
}

export async function requireUnitAdmin(unitSlug: string): Promise<UnitAdminAccess> {
  const resolved = await resolveUnitAccess(unitSlug);
  const ctx = assertSignedIn(resolved);
  assertUnitAdminAccess(ctx, resolved.unit);
  return { ctx, unit: resolved.unit };
}

/**
 * A unit's admin, or a member whose signed unit cookie matches an ACTIVE registration in
 * `vmv_seekers`. The registration is re-read on every request, so suspending someone works at once.
 */
export async function requireUnitMember(
  unitSlug: string,
  options: { allowInactiveUnitForVmvAdmin?: boolean } = {}
): Promise<UnitMemberAccess> {
  const resolved = await resolveUnitAccess(unitSlug);
  const ctx = assertSignedIn(resolved);
  const { unit } = resolved;

  if (
    unit.status !== "ACTIVE" &&
    !(options.allowInactiveUnitForVmvAdmin && ctx.platformRole === "VMV_ADMIN")
  ) {
    throw new HttpError(
      403,
      `Unit "${unit.slug}" is currently ${unit.status.toLowerCase()}.`,
      "UNIT_INACTIVE"
    );
  }
  if (hasAdminPrecedenceForUnit(ctx, unit)) return { ctx, unit, isAdmin: true };
  await assertUnitBoundary(ctx, unit);

  const cookie = await readSeekerContextCookie(ctx.user);
  if (cookie.payload) {
    const { seeker, unitContext } = await vmvSeekerService.validateActiveSeekerContext(
      ctx,
      unit,
      cookie.payload
    );
    return { ctx, unit, isAdmin: false, seeker, unitContext };
  }
  if (cookie.present) {
    throw new HttpError(
      403,
      "Invalid, expired, or mismatched Seeker unit context. Please re-enter your unit.",
      "INVALID_SEEKER_CONTEXT"
    );
  }

  const registration = await vmvSeekerService.getSeekerForUserInUnit(ctx.userId, unit.unitId);
  if (registration) vmvSeekerService.assertUsableRegistration(registration);
  throw new HttpError(
    403,
    `An active unit-bound Seeker session for "${unit.slug}" is required. Enter the unit to register or establish your session.`,
    "SEEKER_REGISTRATION_REQUIRED"
  );
}
