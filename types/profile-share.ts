export type ProfileShareScope = "VIEW_PROFILE_AND_ADD_NOTES";

export type ProfileShareTokenStatus = "ACTIVE" | "REVOKED";

/**
 * Browser-reported, non-invasive technical metadata captured when an anonymous visitor
 * submits a note through a public-note share link.
 *
 * Privacy invariants:
 * - Never includes exact IP addresses or sensitive network identifiers.
 * - Never includes hardware IDs or invasive browser fingerprints.
 * - Never implies client-reported values are independently verified.
 */
export interface AnonymousNoteDeviceMetadata {
  /** Server-recorded ISO 8601 UTC submission timestamp */
  submittedAt: string;
  /** "Mobile" | "Tablet" | "Desktop" | "Not available" */
  deviceCategory: string;
  /** Parsed OS name and version when available, or "Not available" */
  osNameVersion: string;
  /** Parsed browser name and version when available, or "Not available" */
  browserNameVersion: string;
  /** Raw User-Agent string (sanitized/bounded), or "Not available" */
  userAgent: string;
  /** e.g. "390 x 844", or "Not available" */
  screenDimensions: string;
  /** e.g. "390 x 720", or "Not available" */
  viewportDimensions: string;
  /** e.g. "en-IN", or "Not available" */
  language: string;
  /** e.g. "Asia/Kolkata", or "Not available" */
  timeZone: string;
  /** "Supported" | "Not supported" | "Not available" */
  touchSupport: string;
  /** Hostname only (no path, query, or fragment), or "Not available" */
  referrerDomain: string;
  /** Always true — UI must clearly indicate values are browser-reported and unverified */
  reportedByBrowser: true;
}

/**
 * Optional client-supplied metadata sent with an anonymous note submission.
 * Strictly validated and sanitized server-side before storage.
 */
export interface AnonymousNoteClientMetadata {
  screenDimensions?: string;
  viewportDimensions?: string;
  language?: string;
  timeZone?: string;
  touchSupport?: boolean | string;
  referrerDomain?: string;
}

/**
 * Server-persisted capability token record stored in
 * `units/{unitId}/profileShareTokens/{tokenHash}` (or `profileShareTokens/{tokenHash}`
 * for the legacy default unit `vastalliance`).
 *
 * Security invariants:
 * - Raw tokens are NEVER stored server-side; only the SHA-256 `tokenHash` is persisted.
 * - Bound strictly to one `unitId`, one `profileId`, one `authorUserId`, and one `scope`.
 * - Tracks rolling server-side submission timestamps for multi-instance rate limiting
 *   without persisting raw IP addresses.
 */
export interface ProfileShareTokenRecord {
  /** SHA-256 hex digest of the raw share token (document primary key; never exposed to clients) */
  tokenHash: string;
  /** Opaque non-secret record ID safe for author UI display and revocation */
  shareId: string;
  unitId: string;
  profileId: string;
  /** Authenticated Yet Vast user who generated this link (private notes bucket owner) */
  authorUserId: string;
  /** Author's primary profile ID at creation time (when applicable for linked pair records) */
  authorProfileId: string | null;
  scope: ProfileShareScope;
  status: ProfileShareTokenStatus;
  expiresAt: string | null;
  submissionCount: number;
  /** ISO timestamps within the rolling rate-limit window (no IP addresses stored) */
  recentSubmissionTimestamps: string[];
  lastUsedAt: string | null;
  revokedAt: string | null;
  revokedByUserId: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * Safe summary returned to the authenticated link author (never exposes raw tokens or token hashes).
 */
export interface ProfileShareLinkSummaryDto {
  shareId: string;
  status: ProfileShareTokenStatus;
  expiresAt: string | null;
  submissionCount: number;
  lastUsedAt: string | null;
  createdAt: string;
}
