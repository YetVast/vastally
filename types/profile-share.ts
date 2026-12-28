export type ProfileShareScope =
  | "VIEW_PROFILE_AND_ADD_NOTES"
  | "VIEW_SELECTED_PROFILE"
  | "VIEW_SELECTED_PROFILE_AND_ADD_NOTES";

export type ProfileShareTokenStatus = "ACTIVE" | "REVOKED";

export type ShareSelectableSectionId =
  | "candidate"
  | "employment"
  | "education"
  | "family"
  | "contact"
  | "other";

export interface ShareSelectedDetailItem {
  /** Deterministic key scoped to the profile field (never an internal auth/DB secret) */
  key: string;
  section: ShareSelectableSectionId;
  label: string;
  value: string;
}

export interface ShareSelectedPhotoItem {
  fileId: string;
  originalFileName: string;
  mimeType: string;
}

/**
 * Frozen selection of explicitly shared profile details and photos bound to a token.
 * Changing or adding fields on the source profile later never grants access to unselected items.
 */
export interface ShareSelectedItems {
  details: ShareSelectedDetailItem[];
  photoFileIds: string[];
}

/**
 * Browser-reported and server-observed technical metadata captured when an anonymous
 * visitor submits a note through an authorized public-note share link.
 *
 * Privacy invariants:
 * - Never collects MAC addresses, IMEI, serial numbers, or hardware UUIDs.
 * - Never implements invasive browser fingerprinting or requests device permissions.
 * - Server-observed connection IP is stored ONLY for display in the author's Note Information
 *   modal and clearly labeled as an observed connection IP (not verified device identity).
 */
export interface AnonymousNoteDeviceMetadata {
  /** Server-observed ISO 8601 UTC submission timestamp */
  submittedAt: string;

  // Device information (User-Agent + optional non-invasive browser-reported hints)
  /** "Mobile" | "Tablet" | "Desktop" | "Not available" */
  deviceCategory: string;
  deviceManufacturer: string;
  deviceModel: string;
  deviceName: string;
  osNameVersion: string;
  screenDimensions: string;
  screenPixelRatio: string;
  orientation: string;
  touchSupport: string;
  pointerType: string;
  colorSchemePreference: string;

  // Browser information
  browserNameVersion: string;
  userAgent: string;
  viewportDimensions: string;
  language: string;
  languages: string;
  timeZone: string;
  platform: string;
  referrerDomain: string;

  // Network information (server-observed only via trusted proxy configuration)
  observedIpAddress: string;
  ipSource: "TRUSTED_PROXY" | "DIRECT_CONNECTION" | "UNAVAILABLE";

  /** Explicit flag indicating device/browser fields are self-reported and unverified */
  reportedByBrowser: true;
}

/**
 * Optional client-supplied metadata sent with an anonymous note submission.
 * Strictly validated and sanitized server-side before storage.
 */
export interface AnonymousNoteClientMetadata {
  deviceModel?: string;
  deviceName?: string;
  platform?: string;
  platformVersion?: string;
  screenDimensions?: string;
  screenPixelRatio?: number | string;
  viewportDimensions?: string;
  orientation?: string;
  language?: string;
  languages?: string[] | string;
  timeZone?: string;
  touchSupport?: boolean | string;
  pointerType?: string;
  colorSchemePreference?: string;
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
 *   without persisting raw IP addresses on the token record.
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
  /** Frozen explicit allowlist of author-selected details and photos for selective sharing */
  selectedItems?: ShareSelectedItems | null;
  /** Whether whoever made the link may see the full date of birth. Older links do not say. */
  showFullBirthDate?: boolean;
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
  scope: ProfileShareScope;
  status: ProfileShareTokenStatus;
  selectedItemCount: number;
  expiresAt: string | null;
  submissionCount: number;
  lastUsedAt: string | null;
  createdAt: string;
}
