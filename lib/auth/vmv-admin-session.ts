import crypto from "crypto";
import { getVmvControlPlaneStore, isVmvControlPlanePersistenceConfigured } from "@/lib/db";
import type { VmvAdminActiveSessionRecord } from "@/types/vmv";

export const VMV_ADMIN_SESSION_REPLACED = "session_replaced" as const;
export const VMV_ADMIN_SESSION_EXPIRED = "session_expired" as const;
export const VMV_ADMIN_SESSION_REVOKED = "session_revoked" as const;

export function hashVmvAdminSessionId(sessionId: string): string {
  return crypto.createHash("sha256").update(sessionId).digest("hex");
}

function hashesEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Atomically registers a new active VMV Admin session at `vmv_runtime_state/admin_session`,
 * immediately invalidating any prior active session across all tabs, devices, and instances.
 *
 * Never stores raw session IDs or bearer tokens.
 */
export async function registerActiveVmvAdminSession(params: {
  sessionId: string;
  yvUserId: string;
  issuedAt: string;
  expiresAt: string;
}): Promise<VmvAdminActiveSessionRecord | null> {
  if (!params.sessionId || !params.yvUserId) {
    throw new Error("sessionId and yvUserId are required to register the active VMV Admin session.");
  }
  if (!isVmvControlPlanePersistenceConfigured()) {
    console.warn(
      "Skipping persistent VMV Admin active session registration because VMV control-plane Firestore is not configured."
    );
    return null;
  }

  const sessionIdHash = hashVmvAdminSessionId(params.sessionId);
  return getVmvControlPlaneStore().replaceActiveVmvAdminSession({
    sessionIdHash,
    yvUserId: params.yvUserId,
    issuedAt: params.issuedAt,
    expiresAt: params.expiresAt,
  });
}

/**
 * Atomically clears the active VMV Admin session ONLY if it matches the provided `sessionId`,
 * preventing sign-out from an already-replaced tab from invalidating a newer active session.
 */
export async function clearActiveVmvAdminSessionIfMatches(
  sessionId: string,
  reason = "user_sign_out"
): Promise<boolean> {
  if (!sessionId || !isVmvControlPlanePersistenceConfigured()) {
    return false;
  }
  const sessionIdHash = hashVmvAdminSessionId(sessionId);
  return getVmvControlPlaneStore().clearActiveVmvAdminSessionIfMatches(sessionIdHash, reason);
}

/**
 * Validates that the given VMV Admin session matches the sole currently active session
 * persisted at `vmv_runtime_state/admin_session` and has not expired.
 */
export async function validateActiveVmvAdminSession(params: {
  yvUserId: string;
  sessionId?: string;
}): Promise<
  | { valid: true }
  | {
      valid: false;
      reason:
        | typeof VMV_ADMIN_SESSION_REPLACED
        | typeof VMV_ADMIN_SESSION_EXPIRED
        | typeof VMV_ADMIN_SESSION_REVOKED;
    }
> {
  if (!isVmvControlPlanePersistenceConfigured()) {
    return { valid: true };
  }

  if (!params.sessionId) {
    return { valid: false, reason: VMV_ADMIN_SESSION_REVOKED };
  }

  const active = await getVmvControlPlaneStore().getActiveVmvAdminSession();
  if (!active || !active.activeSessionIdHash) {
    return { valid: false, reason: VMV_ADMIN_SESSION_REVOKED };
  }

  const expiresAtMs = Date.parse(active.expiresAt);
  if (Number.isNaN(expiresAtMs) || expiresAtMs <= Date.now()) {
    return { valid: false, reason: VMV_ADMIN_SESSION_EXPIRED };
  }

  if (active.yvUserId.toLowerCase() !== params.yvUserId.toLowerCase()) {
    return { valid: false, reason: VMV_ADMIN_SESSION_REPLACED };
  }

  const candidateHash = hashVmvAdminSessionId(params.sessionId);
  if (!hashesEqual(candidateHash, active.activeSessionIdHash)) {
    return { valid: false, reason: VMV_ADMIN_SESSION_REPLACED };
  }

  return { valid: true };
}

/**
 * Returns a user-safe message for a revoked/replaced/expired VMV Admin session
 * without exposing internal session IDs, tokens, or security implementation details.
 */
export function getSafeSessionRevokedMessage(reason?: string): string {
  if (reason === VMV_ADMIN_SESSION_REPLACED) {
    return "Your VMV Admin session has ended because another sign-in became active. Please sign in again.";
  }
  if (reason === VMV_ADMIN_SESSION_EXPIRED) {
    return "Your VMV Admin session has expired. Please sign in again.";
  }
  return "Your session has expired or been signed out. Please sign in again.";
}
