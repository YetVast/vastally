import { getVmvControlPlaneStore, isVmvControlPlanePersistenceConfigured } from "@/lib/db";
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
  isSeekerRole,
  isUnitAdminRole,
  isVmvAdminRole,
  normalizeRole,
};

/**
 * Returns the single designated canonical Yet Vast user ID that holds VMV_ADMIN privileges.
 * Strictly reads ONLY `YETVAST_VMV_ADMIN_USER_ID` and fails closed (returns null) if missing,
 * blank, or formatted as a comma-separated list / array / multi-ID string.
 */
export function getConfiguredVmvAdminUserId(): string | null {
  const raw = process.env.YETVAST_VMV_ADMIN_USER_ID;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/[,[\]\s]/.test(trimmed)) {
    return null;
  }
  return trimmed.toLowerCase();
}

export function isVmvAdminUserId(yvUserId: string | null | undefined): boolean {
  if (!yvUserId || typeof yvUserId !== "string") return false;
  const configured = getConfiguredVmvAdminUserId();
  if (!configured) return false;
  return yvUserId.trim().toLowerCase() === configured;
}

/**
 * Synchronous role resolution from VMVAdmin allowlist.
 * For full live DB UnitAdmin assignment resolution, use resolvePlatformRoleAndUnits().
 */
export function resolveUserRole(yvUserId: string): CanonicalVastRole {
  if (!yvUserId) return "SEEKER";
  return isVmvAdminUserId(yvUserId) ? "VMV_ADMIN" : "SEEKER";
}

function formatControlPlaneErrorSummary(err: unknown): string {
  const code =
    err && typeof err === "object" && "code" in err
      ? (err as { code?: unknown }).code
      : undefined;
  const message = err instanceof Error ? err.message : String(err);
  return code !== undefined ? `[code=${String(code)}] ${message}` : message;
}

/**
 * Authoritative live platform role and active unit assignments resolver.
 * Atomically claims pending email-invited UnitAdmin assignments matching verified email.
 *
 * Isolation invariant:
 * VMV Firebase initialization errors and Firestore runtime errors (e.g. gRPC `5 NOT_FOUND`,
 * `PERMISSION_DENIED`, `UNAVAILABLE`, or missing credentials) MUST NEVER propagate into the
 * Yet Vast Auth authentication lifecycle or invalidate an established session. On failure,
 * resolution fails closed to least-privilege: `VMV_ADMIN` strictly for the configured
 * `YETVAST_VMV_ADMIN_USER_ID`, otherwise `SEEKER` (never `UNIT_ADMIN`).
 */
export async function resolvePlatformRoleAndUnits(
  yvUserId: string,
  email: string | null
): Promise<{
  platformRole: CanonicalVastRole;
  activeAssignments: UnitAdminAssignmentRecord[];
  assignedUnitIds: string[];
  hasStoredAssignments: boolean;
  controlPlaneUnavailable?: boolean;
}> {
  const resolveWithoutControlPlane = (
    controlPlaneUnavailable: boolean
  ): {
    platformRole: CanonicalVastRole;
    activeAssignments: UnitAdminAssignmentRecord[];
    assignedUnitIds: string[];
    hasStoredAssignments: boolean;
    controlPlaneUnavailable?: boolean;
  } => ({
    // Fail-closed: without VMV's control-plane assignment store, only the exact
    // configured single canonical VMVAdmin ID receives VMV_ADMIN; all other
    // authenticated Yet Vast Auth users resolve as SEEKER (never UNIT_ADMIN).
    platformRole: isVmvAdminUserId(yvUserId) ? "VMV_ADMIN" : "SEEKER",
    activeAssignments: [],
    assignedUnitIds: [],
    hasStoredAssignments: false,
    ...(controlPlaneUnavailable ? { controlPlaneUnavailable: true } : {}),
  });

  if (!isVmvControlPlanePersistenceConfigured()) {
    return resolveWithoutControlPlane(true);
  }

  let store;
  let rawAssignments: UnitAdminAssignmentRecord[];
  try {
    store = getVmvControlPlaneStore();
    rawAssignments = await store.listAssignmentsForUser(yvUserId, email);
  } catch (err) {
    console.warn(
      "VMV control-plane persistence unavailable during role resolution; resolving least-privilege role from Yet Vast Auth identity:",
      formatControlPlaneErrorSummary(err)
    );
    return resolveWithoutControlPlane(true);
  }

  const claimedAssignments: UnitAdminAssignmentRecord[] = [];
  let controlPlaneUnavailable = false;

  for (const item of rawAssignments) {
    let resolved = item;
    let claimFailed = false;
    if (
      !resolved.yvUserId &&
      email &&
      resolved.email.trim().toLowerCase() === email.trim().toLowerCase()
    ) {
      try {
        const claimed = await store.claimUnitAdminAssignment(
          resolved.assignmentId,
          yvUserId,
          email.trim().toLowerCase(),
          resolved.unitId
        );
        if (claimed) resolved = claimed;
      } catch (err) {
        claimFailed = true;
        controlPlaneUnavailable = true;
        console.warn(
          "VMV control-plane persistence unavailable while claiming UnitAdmin assignment; skipping unclaimed assignment:",
          formatControlPlaneErrorSummary(err)
        );
      }
    }
    if (!claimFailed && resolved.status === "ACTIVE") {
      claimedAssignments.push(resolved);
    }
  }

  const assignedUnitIds = Array.from(new Set(claimedAssignments.map((a) => a.unitId)));

  if (isVmvAdminUserId(yvUserId)) {
    return {
      platformRole: "VMV_ADMIN",
      activeAssignments: claimedAssignments,
      assignedUnitIds,
      hasStoredAssignments: rawAssignments.length > 0,
      ...(controlPlaneUnavailable ? { controlPlaneUnavailable: true } : {}),
    };
  }

  if (assignedUnitIds.length > 0) {
    return {
      platformRole: "UNIT_ADMIN",
      activeAssignments: claimedAssignments,
      assignedUnitIds,
      hasStoredAssignments: rawAssignments.length > 0,
      ...(controlPlaneUnavailable ? { controlPlaneUnavailable: true } : {}),
    };
  }

  return {
    platformRole: "SEEKER",
    activeAssignments: [],
    assignedUnitIds: [],
    hasStoredAssignments: rawAssignments.length > 0,
    ...(controlPlaneUnavailable ? { controlPlaneUnavailable: true } : {}),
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
      const error = new Error("Session has been revoked or expired.");
      (error as unknown as { status: number }).status = 401;
      throw error;
    }
    if (
      userOrContext.platformRole !== "VMV_ADMIN" ||
      !isVmvAdminUserId(userOrContext.userId)
    ) {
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
 * Strictly blocks Seekers and UnitAdmins assigned only to other units.
 */
export function assertUnitAdminAccess(
  context: ServerAuthorizationContext,
  unit: Pick<UnitRecord, "unitId" | "slug" | "status" | "isLegacyDefaultUnit">
): void {
  if (!context.session.isValid) {
    const error = new Error("Session has been revoked or expired.");
    (error as unknown as { status: number }).status = 401;
    throw error;
  }

  if (context.platformRole === "VMV_ADMIN") {
    return;
  }

  if (
    unit.status === "SUSPENDED" ||
    unit.status === "ARCHIVED" ||
    unit.status === "REJECTED"
  ) {
    const error = new Error(`Unit "${unit.slug}" is currently ${unit.status.toLowerCase()}.`);
    (error as unknown as { status?: number }).status = 403;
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
): asserts userOrContext is (VastSessionUser & { role: "VMV_ADMIN" | "UNIT_ADMIN" | "ADMIN" }) {
  if (!userOrContext) {
    const error = new Error("Authentication required.");
    (error as unknown as { status: number }).status = 401;
    throw error;
  }

  if ("platformRole" in userOrContext) {
    if (!userOrContext.session.isValid) {
      const error = new Error("Session has been revoked or expired.");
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
