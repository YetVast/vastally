import { getVmvControlPlaneStore, isVmvControlPlanePersistenceConfigured } from "@/lib/db";
import { isVmvAdminUserId } from "@/lib/auth/rbac";
import { validateActiveVmvAdminSession } from "@/lib/auth/vmv-admin-session";
import type { SessionValidityInfo, VastSessionUser } from "@/types/user";

function formatControlPlaneErrorSummary(err: unknown): string {
  const code =
    err && typeof err === "object" && "code" in err
      ? (err as { code?: unknown }).code
      : undefined;
  const message = err instanceof Error ? err.message : String(err);
  return code !== undefined ? `[code=${String(code)}] ${message}` : message;
}

export async function revokeSessionById(
  sessionId: string,
  reason = "user_sign_out",
  yvUserId?: string,
  expiresAt?: string
): Promise<void> {
  if (!sessionId) return;
  if (!isVmvControlPlanePersistenceConfigured()) {
    console.warn(
      "Skipping persistent session revocation write because VMV control-plane Firestore is not configured."
    );
    return;
  }
  const now = new Date().toISOString();
  try {
    await getVmvControlPlaneStore().saveSessionRevocation({
      key: `session:${sessionId}`,
      kind: "SESSION",
      sessionId,
      ...(yvUserId ? { yvUserId } : {}),
      revokedAt: now,
      ...(expiresAt ? { expiresAt } : {}),
      reason,
    });
  } catch (err) {
    console.warn(
      "VMV control-plane persistence unavailable while recording session revocation:",
      formatControlPlaneErrorSummary(err)
    );
  }
}

export async function revokeAllUserSessionsBefore(
  yvUserId: string,
  reason = "admin_revocation"
): Promise<void> {
  if (!yvUserId) return;
  if (!isVmvControlPlanePersistenceConfigured()) {
    console.warn(
      "Skipping persistent user revocation write because VMV control-plane Firestore is not configured."
    );
    return;
  }
  const now = new Date().toISOString();
  try {
    await getVmvControlPlaneStore().saveSessionRevocation({
      key: `user:${yvUserId.toLowerCase()}`,
      kind: "USER_BEFORE",
      yvUserId,
      revokedAt: now,
      revokedBefore: now,
      reason,
    });
  } catch (err) {
    console.warn(
      "VMV control-plane persistence unavailable while recording user session revocation:",
      formatControlPlaneErrorSummary(err)
    );
  }
}

export async function evaluateSessionValidity(
  user: VastSessionUser & { iat?: number; exp?: number }
): Promise<SessionValidityInfo> {
  const sessionId = user.sessionId || user.assertionJti || "legacy-session";
  const issuedAtMs = typeof user.iat === "number" ? user.iat * 1000 : Date.parse(user.authenticatedAt) || Date.now();
  const expiresAtMs = typeof user.exp === "number" ? user.exp * 1000 : issuedAtMs + 7 * 24 * 60 * 60 * 1000;
  const issuedAt = new Date(issuedAtMs).toISOString();
  const expiresAt = new Date(expiresAtMs).toISOString();

  if (typeof user.exp === "number" && expiresAtMs <= Date.now()) {
    return {
      sessionId,
      assertionJti: user.assertionJti,
      authKind: user.authKind,
      issuedAt,
      expiresAt,
      isValid: false,
      revoked: true,
      revocationReason: "session_expired",
    };
  }

  // Exclusive VMV Admin single-session validation is coordinated strictly through
  // central Yet Vast Auth — never through VMV's own Firebase/Firestore.
  if (isVmvAdminUserId(user.yvUserId)) {
    const activeCheck = await validateActiveVmvAdminSession({
      yvUserId: user.yvUserId,
      sessionId: user.sessionId,
    });
    if (!activeCheck.valid) {
      return {
        sessionId,
        assertionJti: user.assertionJti,
        authKind: user.authKind,
        issuedAt,
        expiresAt,
        isValid: false,
        revoked: true,
        revocationReason: activeCheck.reason,
      };
    }
  }

  // Do not let absent VMV Firestore credentials invalidate an already-verified
  // Yet Vast Auth session cookie. When VMV control-plane persistence IS configured,
  // persistent session and user revocations are enforced strictly below.
  if (!isVmvControlPlanePersistenceConfigured()) {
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

  let sessionRec;
  let userRec;
  try {
    const store = getVmvControlPlaneStore();
    sessionRec = user.sessionId
      ? await store.getSessionRevocation(`session:${user.sessionId}`)
      : null;
    userRec = await store.getSessionRevocation(`user:${user.yvUserId.toLowerCase()}`);
  } catch (err) {
    console.warn(
      "VMV control-plane persistence unavailable during session revocation check; accepting verified signed session cookie:",
      formatControlPlaneErrorSummary(err)
    );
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
