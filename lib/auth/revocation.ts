import { getVmvControlPlaneStore } from "@/lib/db";
import type { SessionValidityInfo, VastSessionUser } from "@/types/user";

export async function revokeSessionById(
  sessionId: string,
  reason = "user_sign_out",
  yvUserId?: string,
  expiresAt?: string
): Promise<void> {
  if (!sessionId) return;
  const now = new Date().toISOString();
  await getVmvControlPlaneStore().saveSessionRevocation({
    key: `session:${sessionId}`,
    kind: "SESSION",
    sessionId,
    ...(yvUserId ? { yvUserId } : {}),
    revokedAt: now,
    ...(expiresAt ? { expiresAt } : {}),
    reason,
  });
}

export async function revokeAllUserSessionsBefore(
  yvUserId: string,
  reason = "admin_revocation"
): Promise<void> {
  if (!yvUserId) return;
  const now = new Date().toISOString();
  await getVmvControlPlaneStore().saveSessionRevocation({
    key: `user:${yvUserId.toLowerCase()}`,
    kind: "USER_BEFORE",
    yvUserId,
    revokedAt: now,
    revokedBefore: now,
    reason,
  });
}

export async function evaluateSessionValidity(
  user: VastSessionUser & { iat?: number; exp?: number }
): Promise<SessionValidityInfo> {
  const sessionId = user.sessionId || user.assertionJti || "legacy-session";
  const issuedAtMs = typeof user.iat === "number" ? user.iat * 1000 : Date.parse(user.authenticatedAt) || Date.now();
  const expiresAtMs = typeof user.exp === "number" ? user.exp * 1000 : issuedAtMs + 7 * 24 * 60 * 60 * 1000;
  const issuedAt = new Date(issuedAtMs).toISOString();
  const expiresAt = new Date(expiresAtMs).toISOString();

  const store = getVmvControlPlaneStore();

  if (user.sessionId) {
    const sessionRec = await store.getSessionRevocation(`session:${user.sessionId}`);
    if (sessionRec) {
      return {
        sessionId,
        assertionJti: user.assertionJti,
        authKind: user.authKind,
        issuedAt,
        expiresAt,
        isValid: false,
        revoked: true,
        revocationReason: sessionRec.reason || "session_revoked",
      };
    }
  }

  const userRec = await store.getSessionRevocation(`user:${user.yvUserId.toLowerCase()}`);
  if (userRec?.revokedBefore) {
    const revokedBeforeMs = Date.parse(userRec.revokedBefore);
    const authTimeMs = Date.parse(user.authenticatedAt) || issuedAtMs;
    if (!Number.isNaN(revokedBeforeMs) && authTimeMs <= revokedBeforeMs) {
      return {
        sessionId,
        assertionJti: user.assertionJti,
        authKind: user.authKind,
        issuedAt,
        expiresAt,
        isValid: false,
        revoked: true,
        revocationReason: userRec.reason || "user_access_revoked",
      };
    }
  }

  return {
    sessionId,
    assertionJti: user.assertionJti,
    authKind: user.authKind,
    issuedAt,
    expiresAt,
    isValid: true,
    revoked: false,
  };
}
