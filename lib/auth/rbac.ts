import {
  getConfiguredVmvAdminUserId,
  isVmvAdminUserId,
  resolveUserRole,
} from "@/lib/auth/admin-identity";
import {
  formatRoleLabel,
  isSeekerRole,
  isUnitAdminRole,
  isVmvAdminRole,
  normalizeRole,
} from "@/lib/auth/role-utils";
import type {
  CanonicalVastRole,
  ServerAuthorizationContext,
  VastSessionUser,
} from "@/types/user";
import type { UnitAdminAssignmentRecord, UnitRecord } from "@/types/vmv";

export {
  formatRoleLabel,
  getConfiguredVmvAdminUserId,
  isSeekerRole,
  isUnitAdminRole,
  isVmvAdminRole,
  isVmvAdminUserId,
  normalizeRole,
  resolveUserRole,
};

export interface PlatformRoleResolutionResult {
  platformRole: CanonicalVastRole;
  activeAssignments: UnitAdminAssignmentRecord[];
  assignedUnitIds: string[];
  hasStoredAssignments: boolean;
  roleLookupUnavailable?: boolean;
}

/**
 * Authoritative live platform role and active unit assignments resolver.
 *
 * Isolation & fail-closed invariants:
 * - Dynamically imports `@/lib/db` only when VMV control-plane persistence is actually needed,
 *   so importing auth modules never loads or initializes Firebase.
 * - Reads embedded UnitAdmin assignments strictly from `vmv_units`.
 * - If VMV Firestore is unconfigured or unavailable, NEVER corrupts the underlying Yet Vast Auth
 *   session and NEVER elevates privileges: grants `VMV_ADMIN` solely for an exact match on
 *   `YETVAST_VMV_ADMIN_USER_ID`, and `SEEKER` (`assignedUnitIds: []`) for everyone else.
 * - Atomically claims pending email-invited UnitAdmin assignments matching verified email.
 */
export async function resolvePlatformRoleAndUnits(
  yvUserId: string,
  email: string | null,
  displayName?: string | null
): Promise<PlatformRoleResolutionResult> {
  const resolveLeastPrivilege = (unavailable = false): PlatformRoleResolutionResult => ({
    platformRole: isVmvAdminUserId(yvUserId) ? "VMV_ADMIN" : "SEEKER",
    activeAssignments: [],
    assignedUnitIds: [],
    hasStoredAssignments: false,
    ...(unavailable ? { roleLookupUnavailable: true } : {}),
  });

  const { getVmvControlPlaneStore, isVmvControlPlanePersistenceConfigured } = await import(
    "@/lib/db"
  );

  if (!isVmvControlPlanePersistenceConfigured()) {
    return resolveLeastPrivilege(true);
  }

  let rawAssignments: UnitAdminAssignmentRecord[];
  const claimedAssignments: UnitAdminAssignmentRecord[] = [];
  try {
    const store = getVmvControlPlaneStore();
    rawAssignments = await store.listAssignmentsForUser(yvUserId, email);

    for (const item of rawAssignments) {
      let resolved = item;
      if (
        resolved.status === "ACTIVE" &&
        !resolved.yvUserId &&
        email &&
        resolved.email.trim().toLowerCase() === email.trim().toLowerCase()
      ) {
        const claimed = await store.claimUnitAdminInUnit(
          resolved.unitId,
          yvUserId,
          email.trim().toLowerCase(),
          displayName
        );
        if (claimed) resolved = claimed;
      }
      if (
        resolved.status === "ACTIVE" &&
        resolved.yvUserId &&
        resolved.yvUserId.trim().toLowerCase() === yvUserId.trim().toLowerCase()
      ) {
        claimedAssignments.push(resolved);
      }
    }
  } catch (err) {
    console.warn(
      "VMV control-plane persistence unavailable during role resolution; resolving least-privilege role without invalidating Yet Vast Auth session:",
      err instanceof Error ? err.message : String(err)
    );
    return resolveLeastPrivilege(true);
  }

  const assignedUnitIds = Array.from(new Set(claimedAssignments.map((a) => a.unitId)));

  if (isVmvAdminUserId(yvUserId)) {
    return {
      platformRole: "VMV_ADMIN",
      activeAssignments: claimedAssignments,
      assignedUnitIds,
      hasStoredAssignments: rawAssignments.length > 0,
    };
  }

  if (assignedUnitIds.length > 0) {
    return {
      platformRole: "UNIT_ADMIN",
      activeAssignments: claimedAssignments,
      assignedUnitIds,
      hasStoredAssignments: rawAssignments.length > 0,
    };
  }

  return {
    platformRole: "SEEKER",
    activeAssignments: [],
    assignedUnitIds: [],
    hasStoredAssignments: rawAssignments.length > 0,
  };
}

/**
 * Asserts that the user is authenticated. Throws 401 if not.
 */
export function assertAuthenticated(
  user: VastSessionUser | null
): asserts user is VastSessionUser {
  if (!user || !user.yvUserId) {
    const error = new Error("Authentication required.");
    (error as unknown as { status: number }).status = 401;
    throw error;
  }
}

/**
 * Asserts that the user or authorization context has VMVAdmin privileges.
 */
export function assertVmvAdmin(
  userOrContext: VastSessionUser | ServerAuthorizationContext | null
): void {
  if (!userOrContext) {
    const error = new Error("Authentication required.");
    (error as unknown as { status: number }).status = 401;
    throw error;
  }

  if ("platformRole" in userOrContext) {
    if (!userOrContext.session.isValid) {
      const error = new Error("Session has expired.");
      (error as unknown as { status: number }).status = 401;
      throw error;
    }
    if (userOrContext.platformRole !== "VMV_ADMIN") {
      const error = new Error("Forbidden: VMVAdmin privileges required.");
      (error as unknown as { status: number }).status = 403;
      throw error;
    }
    return;
  }

  assertAuthenticated(userOrContext);
  if (!isVmvAdminUserId(userOrContext.yvUserId)) {
    const error = new Error("Forbidden: VMVAdmin privileges required.");
    (error as unknown as { status: number }).status = 403;
    throw error;
  }
}

/**
 * Asserts UnitAdmin (or VMVAdmin) access to a specific Unit.
 * Strictly blocks Seekers, suspended/rejected/archived units, and cross-unit UnitAdmins.
 */
export function assertUnitAdminAccess(
  context: ServerAuthorizationContext,
  unit: Pick<UnitRecord, "unitId" | "slug" | "status" | "isLegacyDefaultUnit">
): void {
  if (!context.session.isValid) {
    const error = new Error("Session has expired.");
    (error as unknown as { status: number }).status = 401;
    throw error;
  }

  if (context.platformRole === "VMV_ADMIN") {
    return;
  }

  if (
    unit.status === "SUSPENDED" ||
    unit.status === "REJECTED" ||
    unit.status === "ARCHIVED"
  ) {
    const error = new Error(`Unit "${unit.slug}" is currently ${unit.status.toLowerCase()}.`);
    (error as unknown as { status: number }).status = 403;
    throw error;
  }

  if (
    context.platformRole === "UNIT_ADMIN" &&
    context.assignedUnitIds.includes(unit.unitId)
  ) {
    return;
  }

  const error = new Error(
    `Forbidden: UnitAdmin privileges for unit "${unit.slug}" are required.`
  );
  (error as unknown as { status: number }).status = 403;
  throw error;
}

/**
 * Asserts unit administration access on unit-scoped or legacy unit operations.
 * Accepts either a resolved ServerAuthorizationContext or a VastSessionUser (used by single-unit services).
 */
export function assertAdmin(
  userOrContext: VastSessionUser | ServerAuthorizationContext | null
): asserts userOrContext is VastSessionUser & { role: "VMV_ADMIN" | "UNIT_ADMIN" | "ADMIN" } {
  if (!userOrContext) {
    const error = new Error("Authentication required.");
    (error as unknown as { status: number }).status = 401;
    throw error;
  }

  if ("platformRole" in userOrContext) {
    if (!userOrContext.session.isValid) {
      const error = new Error("Session has expired.");
      (error as unknown as { status: number }).status = 401;
      throw error;
    }
    if (
      userOrContext.platformRole !== "VMV_ADMIN" &&
      userOrContext.unitRole !== "UNIT_ADMIN"
    ) {
      const error = new Error("Forbidden: UnitAdmin privileges required.");
      (error as unknown as { status: number }).status = 403;
      throw error;
    }
    return;
  }

  assertAuthenticated(userOrContext);
  if (!isUnitAdminRole(userOrContext.role)) {
    const error = new Error("Forbidden: UnitAdmin privileges required.");
    (error as unknown as { status: number }).status = 403;
    throw error;
  }
}
