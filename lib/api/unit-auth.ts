import { NextResponse } from "next/server";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { assertUnitAdminAccess } from "@/lib/auth/rbac";
import { readSeekerContextCookie } from "@/lib/auth/seeker-context";
import {
  assertUnitActiveForSeeker,
  resolveDefaultLegacyUnit,
  resolveUnitBySlug,
} from "@/lib/vmv/unit-resolver";
import {
  hasAdminPrecedenceForUnit,
  vmvSeekerService,
  VmvSeekerError,
} from "@/services/vmv-seeker.service";
import type { ServerAuthorizationContext } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";
import type { VmvSeekerRecord, VmvSeekerUnitContext } from "@/types/vmv-seeker";

export type UnitPublicResolution =
  | { ok: true; unit: UnitRecord }
  | { ok: false; response: NextResponse };

export type UnitAuthResolution =
  | {
      ok: true;
      ctx: ServerAuthorizationContext;
      unit: UnitRecord;
      seeker?: VmvSeekerRecord;
      unitContext?: VmvSeekerUnitContext;
    }
  | { ok: false; response: NextResponse };

function authErrorStatus(resolved: {
  sessionRevoked: boolean;
  unitNotFound: boolean;
}): { error: string; status: number } {
  if (resolved.unitNotFound) {
    return { error: "Unit not found.", status: 404 };
  }
  return {
    error: resolved.sessionRevoked
      ? "Session expired or revoked. Please sign in again."
      : "Authentication required",
    status: 401,
  };
}

/**
 * Resolves a public-facing Unit by slug (or the default legacy unit when unitSlug is null),
 * rejecting unknown slugs (404), suspended/archived units (403), and cross-unit access when
 * an authenticated Seeker holds an active unit-bound context cookie for another unit.
 */
export async function resolveUnitForPublicApi(
  unitSlug: string | null
): Promise<UnitPublicResolution> {
  try {
    const unit = unitSlug
      ? await resolveUnitBySlug(unitSlug)
      : await resolveDefaultLegacyUnit();
    if (!unit) {
      return {
        ok: false,
        response: NextResponse.json({ error: "Unit not found." }, { status: 404 }),
      };
    }
    assertUnitActiveForSeeker(unit);

    // Enforce UnitAdmin isolation on unit-scoped public APIs as well (reject unassigned unit access).
    const cookieState = await readSeekerContextCookie();
    const resolvedAuth = await resolveServerAuthContext({ unit });
    if (
      resolvedAuth.context &&
      resolvedAuth.context.platformRole === "UNIT_ADMIN" &&
      !resolvedAuth.context.assignedUnitIds.includes(unit.unitId)
    ) {
      return {
        ok: false,
        response: NextResponse.json(
          {
            error: `Forbidden: You are not assigned as UnitAdmin for unit "${unit.slug}".`,
            code: "CROSS_UNIT_ACCESS_DENIED",
          },
          { status: 403 }
        ),
      };
    }

    if (cookieState.present && cookieState.payload && cookieState.payload.unitId !== unit.unitId) {
      if (
        resolvedAuth.context &&
        !hasAdminPrecedenceForUnit(resolvedAuth.context, unit) &&
        cookieState.payload.yvUserId.toLowerCase() === resolvedAuth.context.userId.toLowerCase() &&
        (!resolvedAuth.context.session.sessionId ||
          cookieState.payload.sessionId === resolvedAuth.context.session.sessionId)
      ) {
        return {
          ok: false,
          response: NextResponse.json(
            {
              error: `Forbidden: Your active Seeker session is bound to unit "${cookieState.payload.unitSlug}". Switch units explicitly to access "${unit.slug}".`,
              code: "CROSS_UNIT_ACCESS_DENIED",
              activeUnitSlug: cookieState.payload.unitSlug,
            },
            { status: 403 }
          ),
        };
      }
    }

    return { ok: true, unit };
  } catch (error) {
    const status = (error as { status?: number }).status || 500;
    return {
      ok: false,
      response: NextResponse.json({ error: (error as Error).message }, { status }),
    };
  }
}

/**
 * Resolves an authenticated Seeker/Unit-scoped API request against the target Unit.
 *
 * Strict enforcement order:
 * 1. Valid Yet Vast Auth session & verified canonical `yvUserId`.
 * 2. Target unit exists and is `ACTIVE` (or explicit VMVAdmin override).
 * 3. Role precedence: `VMV_ADMIN` and assigned `UNIT_ADMIN` bypass Seeker registration checks.
 * 4. For Seekers: requires a valid signed `vmv_seeker_context` cookie bound to this exact
 *    `(yvUserId, sessionId, seekerId, unitId)` AND verified server-side against an `ACTIVE`
 *    document in `vmv_seekers` owned by `yvUserId` for `unitId`.
 */
export async function resolveUnitSeekerApi(
  unitSlug: string | null,
  options?: { allowSuspendedForVmvAdmin?: boolean }
): Promise<UnitAuthResolution> {
  let resolved;
  try {
    resolved = await resolveServerAuthContext(
      unitSlug ? { unitSlug } : { defaultToLegacyUnit: true }
    );
  } catch (error) {
    const err = error as Error & { status?: number; code?: string };
    return {
      ok: false,
      response: NextResponse.json(
        { error: err.message, ...(err.code ? { code: err.code } : {}) },
        { status: err.status || 500 }
      ),
    };
  }

  if (resolved.unitNotFound || !resolved.unit) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Unit not found." }, { status: 404 }),
    };
  }

  if (!resolved.context) {
    const { error, status } = authErrorStatus(resolved);
    return {
      ok: false,
      response: NextResponse.json({ error }, { status }),
    };
  }

  if (resolved.unit.status !== "ACTIVE") {
    const vmvOverride =
      Boolean(options?.allowSuspendedForVmvAdmin) &&
      resolved.context.platformRole === "VMV_ADMIN";
    if (!vmvOverride) {
      return {
        ok: false,
        response: NextResponse.json(
          {
            error: `Unit "${resolved.unit.slug}" is currently ${resolved.unit.status.toLowerCase()}.`,
            code: "UNIT_INACTIVE",
          },
          { status: 403 }
        ),
      };
    }
  }

  if (hasAdminPrecedenceForUnit(resolved.context, resolved.unit)) {
    return { ok: true, ctx: resolved.context, unit: resolved.unit };
  }

  // Strict UnitAdmin isolation: an assigned UnitAdmin of another unit cannot access
  // an unassigned unit's protected APIs by changing the URL slug.
  if (
    resolved.context.platformRole === "UNIT_ADMIN" &&
    !resolved.context.assignedUnitIds.includes(resolved.unit.unitId)
  ) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: `Forbidden: You are not assigned as UnitAdmin for unit "${resolved.unit.slug}".`,
          code: "CROSS_UNIT_ACCESS_DENIED",
        },
        { status: 403 }
      ),
    };
  }

  const cookieState = await readSeekerContextCookie(resolved.context.user);
  if (!cookieState.present) {
    try {
      const existing = await vmvSeekerService.getSeekerForUserInUnit(
        resolved.context.userId,
        resolved.unit.unitId
      );
      if (existing?.status === "SUSPENDED") {
        return {
          ok: false,
          response: NextResponse.json(
            {
              error: "Your Seeker registration in this unit is suspended.",
              code: "SEEKER_SUSPENDED",
            },
            { status: 403 }
          ),
        };
      }
    } catch (error) {
      const err = error as Error & { status?: number; code?: string };
      return {
        ok: false,
        response: NextResponse.json(
          { error: err.message, ...(err.code ? { code: err.code } : {}) },
          { status: err.status || 503 }
        ),
      };
    }

    return {
      ok: false,
      response: NextResponse.json(
        {
          error: `An active unit-bound Seeker session for "${resolved.unit.slug}" is required. Enter the unit to register or establish your session.`,
          code: "SEEKER_REGISTRATION_REQUIRED",
        },
        { status: 403 }
      ),
    };
  }

  if (!cookieState.payload) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: "Invalid, expired, or mismatched Seeker unit context. Please re-enter your unit.",
          code: "INVALID_SEEKER_CONTEXT",
        },
        { status: 403 }
      ),
    };
  }

  try {
    const validated = await vmvSeekerService.validateActiveSeekerContext(
      resolved.context,
      resolved.unit,
      cookieState.payload
    );
    return {
      ok: true,
      ctx: resolved.context,
      unit: resolved.unit,
      seeker: validated.seeker,
      unitContext: validated.unitContext,
    };
  } catch (error) {
    if (error instanceof VmvSeekerError) {
      return {
        ok: false,
        response: NextResponse.json(
          {
            error: error.message,
            code: error.code,
            ...(error.code === "CROSS_UNIT_ACCESS_DENIED"
              ? { activeUnitSlug: cookieState.payload.unitSlug }
              : {}),
          },
          { status: error.status }
        ),
      };
    }
    const err = error as Error & { status?: number; code?: string };
    return {
      ok: false,
      response: NextResponse.json(
        { error: err.message, ...(err.code ? { code: err.code } : {}) },
        { status: err.status || 500 }
      ),
    };
  }
}

/**
 * Resolves and authorizes a UnitAdmin-only API request for the target Unit.
 * Cross-unit UnitAdmins, suspended non-VMV units, and Seekers receive 403.
 */
export async function resolveUnitAdminApi(
  unitSlug: string | null
): Promise<UnitAuthResolution> {
  let resolved;
  try {
    resolved = await resolveServerAuthContext(
      unitSlug ? { unitSlug } : { defaultToLegacyUnit: true }
    );
  } catch (error) {
    const err = error as Error & { status?: number; code?: string };
    return {
      ok: false,
      response: NextResponse.json(
        { error: err.message, ...(err.code ? { code: err.code } : {}) },
        { status: err.status || 500 }
      ),
    };
  }

  if (resolved.unitNotFound || !resolved.unit) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Unit not found." }, { status: 404 }),
    };
  }

  if (!resolved.context) {
    const { error, status } = authErrorStatus(resolved);
    return {
      ok: false,
      response: NextResponse.json({ error }, { status }),
    };
  }

  try {
    assertUnitAdminAccess(resolved.context, resolved.unit);
    return { ok: true, ctx: resolved.context, unit: resolved.unit };
  } catch (error) {
    const status = (error as { status?: number }).status || 403;
    return {
      ok: false,
      response: NextResponse.json({ error: (error as Error).message }, { status }),
    };
  }
}
