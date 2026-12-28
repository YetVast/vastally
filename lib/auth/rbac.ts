import { cache } from "react";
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
import { HttpError } from "@/lib/errors";
import { verifiedEmail } from "@/lib/seeker/ownership";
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
 * - Links UnitAdmin invitations to the account, but only by an email the sign-in service verified.
 */
export function resolvePlatformRoleAndUnits(
  user: Pick<VastSessionUser, "yvUserId" | "email" | "emailVerified" | "displayName">
): Promise<PlatformRoleResolutionResult> {
  return lookUpRoles(user.yvUserId, verifiedEmail(user), user.displayName);
}

/** The frame of a page and its content both ask, so the answer is kept while a page is made. */
const lookUpRoles = cache(async function (
  yvUserId: string,
  email: ReturnType<typeof verifiedEmail>,
  displayName: VastSessionUser["displayName"]
): Promise<PlatformRoleResolutionResult> {
  const isVmvAdmin = isVmvAdminUserId(yvUserId);
  const leastPrivilege: PlatformRoleResolutionResult = {
    platformRole: isVmvAdmin ? "VMV_ADMIN" : "SEEKER",
    activeAssignments: [],
    assignedUnitIds: [],
    hasStoredAssignments: false,
    roleLookupUnavailable: true,
  };

  const { getVmvControlPlaneStore, isVmvControlPlanePersistenceConfigured } = await import(
    "@/lib/db"
  );
  if (!isVmvControlPlanePersistenceConfigured()) return leastPrivilege;

  try {
    const store = getVmvControlPlaneStore();
    const stored = await store.listAssignmentsForUser(yvUserId, email);
    const activeAssignments: UnitAdminAssignmentRecord[] = [];
    for (const assignment of stored) {
      if (assignment.status !== "ACTIVE") continue;
      const own =
        assignment.yvUserId || !email
          ? assignment
          : await store.claimUnitAdminInUnit(assignment.unitId, yvUserId, email, displayName);
      if (own?.status === "ACTIVE" && own.yvUserId?.trim().toLowerCase() === yvUserId.trim().toLowerCase()) {
        activeAssignments.push(own);
      }
    }
    const assignedUnitIds = [...new Set(activeAssignments.map(({ unitId }) => unitId))];
    return {
      platformRole: isVmvAdmin ? "VMV_ADMIN" : assignedUnitIds.length > 0 ? "UNIT_ADMIN" : "SEEKER",
      activeAssignments,
      assignedUnitIds,
      hasStoredAssignments: stored.length > 0,
    };
  } catch (error) {
    console.warn("Could not look up UnitAdmin roles; continuing without them:", error);
    return leastPrivilege;
  }
});

type Actor = VastSessionUser | ServerAuthorizationContext | null;

function signInRequired(message = "Authentication required."): HttpError {
  return new HttpError(401, message);
}

function assertSessionValid(context: ServerAuthorizationContext): void {
  if (!context.session.isValid) throw signInRequired("Session has expired.");
}

export function assertAuthenticated(user: VastSessionUser | null): asserts user is VastSessionUser {
  if (!user?.yvUserId) throw signInRequired();
}

export function assertVmvAdmin(actor: Actor): void {
  if (!actor) throw signInRequired();
  let allowed: boolean;
  if ("platformRole" in actor) {
    assertSessionValid(actor);
    allowed = actor.platformRole === "VMV_ADMIN";
  } else {
    assertAuthenticated(actor);
    allowed = isVmvAdminUserId(actor.yvUserId);
  }
  if (!allowed) throw new HttpError(403, "Forbidden: VMVAdmin privileges required.");
}

/** Allows VMVAdmin, and UnitAdmins assigned to this unit while the unit is not closed. */
export function assertUnitAdminAccess(
  context: ServerAuthorizationContext,
  unit: Pick<UnitRecord, "unitId" | "slug" | "status">
): void {
  assertSessionValid(context);
  if (context.platformRole === "VMV_ADMIN") return;
  if (["SUSPENDED", "REJECTED", "ARCHIVED"].includes(unit.status)) {
    throw new HttpError(403, `Unit "${unit.slug}" is currently ${unit.status.toLowerCase()}.`);
  }
  if (context.platformRole !== "UNIT_ADMIN" || !context.assignedUnitIds.includes(unit.unitId)) {
    throw new HttpError(
      403,
      `Forbidden: UnitAdmin privileges for unit "${unit.slug}" are required.`
    );
  }
}

/** For services that work on one unit: the caller must already be acting as that unit's admin. */
export function assertAdmin(
  actor: Actor
): asserts actor is VastSessionUser & { role: "VMV_ADMIN" | "UNIT_ADMIN" | "ADMIN" } {
  if (!actor) throw signInRequired();
  let allowed: boolean;
  if ("platformRole" in actor) {
    assertSessionValid(actor);
    allowed = actor.platformRole === "VMV_ADMIN" || actor.unitRole === "UNIT_ADMIN";
  } else {
    assertAuthenticated(actor);
    allowed = isUnitAdminRole(actor.role);
  }
  if (!allowed) throw new HttpError(403, "Forbidden: UnitAdmin privileges required.");
}
