import { getSessionUser } from "@/lib/auth/session";
import { evaluateSessionValidity } from "@/lib/auth/revocation";
import {
  isUnitAdminRole,
  isVmvAdminUserId,
  resolvePlatformRoleAndUnits,
} from "@/lib/auth/rbac";
import {
  resolveDefaultLegacyUnit,
  resolveUnitBySlug,
} from "@/lib/vmv/unit-resolver";
import { DEFAULT_LEGACY_UNIT_ID } from "@/lib/vmv/slug";
import type {
  CanonicalVastRole,
  ServerAuthorizationContext,
  UnitRole,
  VastSessionUser,
} from "@/types/user";
import type { UnitRecord } from "@/types/vmv";

export interface ResolveAuthContextOptions {
  unitSlug?: string | null;
  unit?: UnitRecord | null;
  defaultToLegacyUnit?: boolean;
}

export interface ResolvedServerAuthResult {
  context: ServerAuthorizationContext | null;
  unit: UnitRecord | null;
  unitNotFound: boolean;
  unitLookupUnavailable?: boolean;
  unitLookupErrorMessage?: string;
  sessionRevoked: boolean;
  revocationReason?: string;
}

/**
 * Authoritative server-side identity, role, session-validity, and unit-context resolver.
 *
 * Security invariants:
 * - Never trusts client-supplied unitId or role claims without validating against server state.
 * - Evaluates live session revocation and live UnitAdmin assignments from the central VMV DB.
 * - Derives unit-specific role strictly for the resolved active unit.
 * - Never allows VMV Firebase/Firestore unavailability to invalidate an authenticated
 *   Yet Vast Auth session or masquerade as `unitNotFound`.
 */
export async function resolveServerAuthContext(
  options?: ResolveAuthContextOptions
): Promise<ResolvedServerAuthResult> {
  let unit: UnitRecord | null = options?.unit ?? null;
  let unitNotFound = false;
  let unitLookupUnavailable = false;
  let unitLookupErrorMessage: string | undefined;

  if (!unit && options?.unitSlug) {
    try {
      unit = await resolveUnitBySlug(options.unitSlug);
      if (!unit) {
        unitNotFound = true;
      }
    } catch (err) {
      unitLookupUnavailable = true;
      unitLookupErrorMessage = err instanceof Error ? err.message : String(err);
      console.warn(
        `VMV control-plane persistence unavailable while resolving unit slug "${options.unitSlug}":`,
        unitLookupErrorMessage
      );
    }
  } else if (!unit && options?.defaultToLegacyUnit) {
    try {
      unit = await resolveDefaultLegacyUnit();
    } catch (err) {
      unitLookupUnavailable = true;
      unitLookupErrorMessage = err instanceof Error ? err.message : String(err);
      console.warn(
        "VMV control-plane persistence unavailable while resolving default legacy unit:",
        unitLookupErrorMessage
      );
    }
  }

  const rawUser = (await getSessionUser()) as
    | (VastSessionUser & { iat?: number; exp?: number })
    | null;

  if (!rawUser || !rawUser.yvUserId) {
    return {
      context: null,
      unit,
      unitNotFound,
      ...(unitLookupUnavailable
        ? { unitLookupUnavailable: true, unitLookupErrorMessage }
        : {}),
      sessionRevoked: false,
    };
  }

  const sessionValidity = await evaluateSessionValidity(rawUser);
  if (!sessionValidity.isValid) {
    return {
      context: null,
      unit,
      unitNotFound,
      ...(unitLookupUnavailable
        ? { unitLookupUnavailable: true, unitLookupErrorMessage }
        : {}),
      sessionRevoked: true,
      ...(sessionValidity.revocationReason
        ? { revocationReason: sessionValidity.revocationReason }
        : {}),
    };
  }

  const live = await resolvePlatformRoleAndUnits(rawUser.yvUserId, rawUser.email);

  let platformRole: CanonicalVastRole = live.platformRole;
  let assignedUnitIds = [...live.assignedUnitIds];

  // In unit-test mocks only (NODE_ENV=test, no issued sessionId, and no DB assignment history),
  // allow legacy test fixtures that mock getSessionUser() with role="ADMIN"|"UNIT_ADMIN" on the default unit.
  // VMV_ADMIN NEVER grants via mock role fallback; it always requires YETVAST_VMV_ADMIN_USER_ID.
  if (
    process.env.NODE_ENV === "test" &&
    !rawUser.sessionId &&
    !live.hasStoredAssignments &&
    platformRole === "SEEKER" &&
    isUnitAdminRole(rawUser.role) &&
    (!unit || unit.unitId === DEFAULT_LEGACY_UNIT_ID || unit.isLegacyDefaultUnit)
  ) {
    if (isVmvAdminUserId(rawUser.yvUserId)) {
      platformRole = "VMV_ADMIN";
    } else if (rawUser.role === "ADMIN" || rawUser.role === "UNIT_ADMIN") {
      platformRole = "UNIT_ADMIN";
      if (!assignedUnitIds.includes(DEFAULT_LEGACY_UNIT_ID)) {
        assignedUnitIds.push(DEFAULT_LEGACY_UNIT_ID);
      }
    }
  }

  let unitRole: UnitRole | null = null;
  if (unit) {
    if (
      platformRole === "VMV_ADMIN" ||
      (platformRole === "UNIT_ADMIN" && assignedUnitIds.includes(unit.unitId))
    ) {
      unitRole = "UNIT_ADMIN";
    } else {
      unitRole = "SEEKER";
    }
  }

  const effectiveRole: CanonicalVastRole =
    unit && unitRole === "SEEKER" && platformRole !== "VMV_ADMIN"
      ? "SEEKER"
      : platformRole;

  const effectiveUser: VastSessionUser = {
    yvUserId: rawUser.yvUserId,
    role: unit ? unitRole || effectiveRole : platformRole,
    displayName: rawUser.displayName,
    email: rawUser.email,
    provider: rawUser.provider,
    authenticatedAt: rawUser.authenticatedAt,
    ...(rawUser.sessionId ? { sessionId: rawUser.sessionId } : {}),
    ...(rawUser.assertionJti ? { assertionJti: rawUser.assertionJti } : {}),
    ...(rawUser.authKind ? { authKind: rawUser.authKind } : {}),
  };

  return {
    context: {
      user: effectiveUser,
      userId: rawUser.yvUserId,
      platformRole,
      activeUnitId: unit?.unitId ?? null,
      unitSlug: unit?.slug ?? null,
      unitRole,
      assignedUnitIds,
      session: sessionValidity,
    },
    unit,
    unitNotFound,
    ...(unitLookupUnavailable
      ? { unitLookupUnavailable: true, unitLookupErrorMessage }
      : {}),
    sessionRevoked: false,
  };
}
