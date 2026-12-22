import { NextResponse } from "next/server";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { assertUnitAdminAccess } from "@/lib/auth/rbac";
import {
  assertUnitActiveForSeeker,
  resolveDefaultLegacyUnit,
  resolveUnitBySlug,
} from "@/lib/vmv/unit-resolver";
import type { ServerAuthorizationContext } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";

export type UnitPublicResolution =
  | { ok: true; unit: UnitRecord }
  | { ok: false; response: NextResponse };

export type UnitAuthResolution =
  | { ok: true; ctx: ServerAuthorizationContext; unit: UnitRecord }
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
 * rejecting unknown slugs (404) and suspended/archived units (403).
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
 * Ensures valid un-revoked session, existing unit, and active status (or VMVAdmin override).
 */
export async function resolveUnitSeekerApi(
  unitSlug: string | null,
  options?: { allowSuspendedForVmvAdmin?: boolean }
): Promise<UnitAuthResolution> {
  const resolved = await resolveServerAuthContext(
    unitSlug ? { unitSlug } : { defaultToLegacyUnit: true }
  );

  if (resolved.unitLookupUnavailable) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error:
            resolved.unitLookupErrorMessage ||
            "Unit persistence is temporarily unavailable.",
          code: "FIRESTORE_UNAVAILABLE",
        },
        { status: 503 }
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
          },
          { status: 403 }
        ),
      };
    }
  }

  return { ok: true, ctx: resolved.context, unit: resolved.unit };
}

/**
 * Resolves and authorizes a UnitAdmin-only API request for the target Unit.
 * Cross-unit UnitAdmins, suspended non-VMV units, and Seekers receive 403.
 */
export async function resolveUnitAdminApi(
  unitSlug: string | null
): Promise<UnitAuthResolution> {
  const resolved = await resolveServerAuthContext(
    unitSlug ? { unitSlug } : { defaultToLegacyUnit: true }
  );

  if (resolved.unitLookupUnavailable) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error:
            resolved.unitLookupErrorMessage ||
            "Unit persistence is temporarily unavailable.",
          code: "FIRESTORE_UNAVAILABLE",
        },
        { status: 503 }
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
