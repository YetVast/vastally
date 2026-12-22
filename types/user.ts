export type CanonicalVastRole = "VMV_ADMIN" | "UNIT_ADMIN" | "SEEKER";
export type LegacyVastRole = "ADMIN" | "MATCH_SEEKER";
export type VastRole = CanonicalVastRole | LegacyVastRole;

export type UnitRole = "UNIT_ADMIN" | "SEEKER";

export interface VastSessionUser {
  yvUserId: string; // Canonical Yet Vast user ID (e.g. "yvnowyv")
  role: VastRole;   // Canonical: VMV_ADMIN | UNIT_ADMIN | SEEKER (legacy ADMIN | MATCH_SEEKER supported)
  displayName: string | null;
  email: string | null;
  /** Forwarded strictly from Yet Vast Auth's JWKS-verified identity assertion; undefined means unverified/unknown */
  emailVerified?: boolean;
  provider: "google";
  authenticatedAt: string;
  sessionId?: string;
  assertionJti?: string;
  authKind?: "persistent" | "ephemeral_github";
}

export interface VastSessionPayload extends VastSessionUser {
  iat: number;
  exp: number;
}

export interface SessionValidityInfo {
  sessionId: string;
  assertionJti?: string;
  authKind?: "persistent" | "ephemeral_github";
  issuedAt: string;
  expiresAt: string;
  isValid: boolean;
  revoked: boolean;
  revocationReason?: string;
}

export interface ServerAuthorizationContext {
  user: VastSessionUser;
  userId: string;
  platformRole: CanonicalVastRole;
  activeUnitId: string | null;
  unitSlug: string | null;
  unitRole: UnitRole | null;
  assignedUnitIds: string[];
  session: SessionValidityInfo;
}
