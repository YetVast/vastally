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
  /**
   * When false, validates strictly the Yet Vast Auth session cookie and env-configured
   * VMV Admin identity without touching VMV Firestore.
   */
  resolveUnitRoles?: boolean;
}

export interface ResolvedServerAuthResult {
  context: ServerAuthorizationContext | null;
  unit: UnitRecord | null;
  unitNotFound: boolean;
  sessionRevoked: boolean;
  roleLookupUnavailable?: boolean;
}

/**
 * Authoritative server-side identity, role, session-validity, and unit-context resolver.
 *
 * Security & isolation invariants:
 * - Never trusts client-supplied unitId or role claims without validating against server state.
 * - Validates the signed Yet Vast Auth session cookie first with zero database access.
 * - Evaluates live UnitAdmin assignments from `vmv_units` only when requested and available;
 *   a VMV Firestore outage never invalidates the underlying Yet Vast Auth session.
 */
export async function resolveServerAuthContext(
  options?: ResolveAuthContextOptions
): Promise<ResolvedServerAuthResult> {
  const rawUser = (await getSessionUser()) as
    | (VastSessionUser & { iat?: number; exp?: number })
    | null;

  let unit: UnitRecord | null = options?.unit ?? null;
  let unitNotFound = false;

  if (!unit && options?.unitSlug) {
    unit = await resolveUnitBySlug(options.unitSlug);
    if (!unit) {
      unitNotFound = true;
    }
  } else if (!unit && options?.defaultToLegacyUnit) {
    unit = await resolveDefaultLegacyUnit();
  }

  if (!rawUser || !rawUser.yvUserId) {
    return {
      context: null,
      unit,
      unitNotFound,
      sessionRevoked: false,
    };
  }

  const sessionValidity = await evaluateSessionValidity(rawUser);
  if (!sessionValidity.isValid) {
    return {
      context: null,
      unit,
      unitNotFound,
      sessionRevoked: true,
    };
  }

  const shouldResolveUnitRoles = options?.resolveUnitRoles !== false;
  const live = shouldResolveUnitRoles
    ? await resolvePlatformRoleAndUnits(rawUser.yvUserId, rawUser.email, rawUser.displayName)
    : {
        platformRole: isVmvAdminUserId(rawUser.yvUserId)
          ? ("VMV_ADMIN" as CanonicalVastRole)
          : ("SEEKER" as CanonicalVastRole),
        activeAssignments: [],
        assignedUnitIds: [] as string[],
        hasStoredAssignments: false,
        roleLookupUnavailable: false,
      };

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
    ...(typeof rawUser.emailVerified === "boolean"
      ? { emailVerified: rawUser.emailVerified }
      : {}),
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
    sessionRevoked: false,
    ...(live.roleLookupUnavailable ? { roleLookupUnavailable: true } : {}),
  };
}
