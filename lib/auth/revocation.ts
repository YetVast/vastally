import type { SessionValidityInfo, VastSessionUser } from "@/types/user";

/**
 * Pure, stateless Yet Vast Auth session claim evaluator.
 *
 * Architectural invariant:
 * - VMV does NOT maintain a Firestore session-revocation or VMV Admin session collection.
 * - Yet Vast Auth owns session issuance, expiry, logout, and multi-session/account-switching.
 * - Zero database, Firestore, or Firebase Admin SDK imports.
 */
export async function evaluateSessionValidity(
  user: VastSessionUser & { iat?: number; exp?: number }
): Promise<SessionValidityInfo> {
  const sessionId = user.sessionId || user.assertionJti || "legacy-session";
  const nowMs = Date.now();
  const issuedAtMs =
    typeof user.iat === "number"
      ? user.iat * 1000
      : Date.parse(user.authenticatedAt) || nowMs;
  const expiresAtMs =
    typeof user.exp === "number"
      ? user.exp * 1000
      : issuedAtMs + 7 * 24 * 60 * 60 * 1000;
  const issuedAt = new Date(issuedAtMs).toISOString();
  const expiresAt = new Date(expiresAtMs).toISOString();
  // Real signed session cookies always carry `exp` (also enforced in verifySessionToken).
  // Only mark expired when an explicit numeric `exp` claim is present and elapsed.
  const isExpired = typeof user.exp === "number" && user.exp * 1000 <= nowMs;

  return {
    sessionId,
    assertionJti: user.assertionJti,
    authKind: user.authKind,
    issuedAt,
    expiresAt,
    isValid: !isExpired,
    revoked: false,
    ...(isExpired ? { revocationReason: "session_expired" } : {}),
  };
}
