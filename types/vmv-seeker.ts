/**
 * - `PENDING_IDENTITY`: invited by the bureau, has not signed in yet.
 * - `PENDING_APPROVAL`: signed in and asked to join, waits for the bureau's approval.
 */
export const VMV_SEEKER_STATUSES = [
  "PENDING_IDENTITY",
  "PENDING_APPROVAL",
  "ACTIVE",
  "SUSPENDED",
] as const;
export type VmvSeekerStatus = (typeof VMV_SEEKER_STATUSES)[number];

export const VMV_SEEKER_REGISTRATION_SOURCES = ["SELF_REGISTERED", "UNIT_ADMIN_CREATED"] as const;
export type VmvSeekerRegistrationSource = (typeof VMV_SEEKER_REGISTRATION_SOURCES)[number];

/**
 * Authoritative VMV Seeker registration record persisted in the dedicated
 * `vmv_seekers` Firestore collection.
 *
 * Architectural invariants:
 * - Both self-registration (`SELF_REGISTERED`) and UnitAdmin-created registration
 *   (`UNIT_ADMIN_CREATED`) use this single collection and identical schema.
 * - Distinct from the per-unit `seekers` collection, which stores Candidate biodata
 *   records submitted via `/addprofile`.
 * - `role` is always `"SEEKER"`; `registrationSource` is internal administrative metadata
 *   only and never changes permissions or capabilities.
 */
export interface ShareProfilePreferences {
  /** Portable semantic field keys (`<section>:<normalizedLabel>`) applied across profiles when available */
  selectedFields: string[];
  /** Preferred photo file IDs (matched strictly when present on the profile being shared) */
  selectedPhotoIds: string[];
  /** ISO 8601 UTC timestamp of last preference save */
  updatedAt: string;
}

export interface VmvSeekerRecord {
  /** Matches the Firestore document ID inside `vmv_seekers` */
  seekerId: string;
  /** Canonical Yet Vast Auth user ID; null until verified identity is linked */
  yvUserId: string | null;
  /** Lowercased canonical Yet Vast Auth user ID for indexed queries; null while pending */
  yvUserIdNormalized: string | null;
  /** Immutable VMV unit ID referencing `vmv_units/{unitId}` */
  unitId: string;
  /** Unit slug snapshot recorded at creation/linking */
  unitSlug: string;
  /** Optional display name from Yet Vast Auth assertion or optional UnitAdmin input */
  displayName: string | null;
  /** Original trimmed email address */
  email: string;
  /** Normalized lowercase email used for uniqueness and verified identity linking */
  emailNormalized: string;
  /** Whether the sign-in service has verified the email; `null` when that is not known */
  emailVerified: boolean | null;
  /** Always "SEEKER" */
  role: "SEEKER";
  /** Lifecycle status */
  status: VmvSeekerStatus;
  /** Internal administrative metadata only */
  registrationSource: VmvSeekerRegistrationSource;
  /** ISO 8601 UTC timestamp of initial registration creation */
  createdAt: string;
  /** ISO 8601 UTC timestamp of last update */
  updatedAt: string;
  /** ISO 8601 UTC timestamp of most recent login/entry; null while pending */
  lastLoginAt: string | null;
  /** Verified canonical `yvUserId` of the UnitAdmin creator (or the user for self-registration) */
  createdByYvUserId: string;
  /** ISO 8601 UTC timestamp when identity was verified and linked; null while pending */
  linkedAt: string | null;
  approvedAt: string | null;
  approvedByYvUserId: string | null;
  suspendedAt: string | null;
  suspendedByYvUserId: string | null;
  suspensionReason: string | null;
  reactivatedAt: string | null;
  reactivatedByYvUserId: string | null;
  /** Previous pending document ID preserved solely for audit traceability after ID promotion */
  previousPendingSeekerId: string | null;
  /** Server-authoritative primary candidate profile ID (`seekerUniqueId`) for default matching context */
  primaryProfileId: string | null;
  /** ISO 8601 UTC timestamp when `primaryProfileId` was last updated */
  primaryProfileUpdatedAt: string | null;
  /** Default Share Profile selection preferences scoped to this authenticated account */
  shareProfilePreferences: ShareProfilePreferences | null;
}

/**
 * Validated unit-bound Seeker application context carried in VMV's signed
 * `vmv_seeker_context` cookie and verified server-side on every protected request.
 */
export interface VmvSeekerUnitContext {
  yvUserId: string;
  seekerId: string;
  unitId: string;
  unitSlug: string;
  role: "SEEKER";
}

/**
 * UnitAdmin-facing Seeker registration DTO. Never exposes secrets or raw Auth tokens.
 */
export type VmvSeekerAdminDto = Omit<
  VmvSeekerRecord,
  | "yvUserIdNormalized"
  | "previousPendingSeekerId"
  | "primaryProfileId"
  | "primaryProfileUpdatedAt"
  | "shareProfilePreferences"
> & { identityLinked: boolean };

/**
 * Seeker-facing registration DTO.
 * Intentionally excludes `registrationSource` and `createdByYvUserId` so internal
 * administrative metadata cannot leak into or differentiate Seeker workflows.
 */
export interface VmvSeekerSelfDto {
  seekerId: string;
  yvUserId: string;
  unitId: string;
  unitSlug: string;
  displayName: string | null;
  email: string;
  role: "SEEKER";
  status: "ACTIVE";
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
  linkedAt: string | null;
  primaryProfileId: string | null;
  shareProfilePreferences: ShareProfilePreferences | null;
}

export interface CreatePendingVmvSeekerInput {
  email: string;
  displayName?: string | null;
}

export interface UpdateVmvSeekerProfileInput {
  displayName?: string | null;
}

export type VmvSeekerErrorCode =
  | "UNIT_NOT_FOUND"
  | "UNIT_INACTIVE"
  | "INVALID_EMAIL"
  | "EMAIL_REQUIRED"
  | "EMAIL_VERIFICATION_REQUIRED"
  | "EMAIL_ALREADY_PENDING"
  | "EMAIL_ALREADY_REGISTERED"
  | "EMAIL_ALREADY_SUSPENDED"
  | "IDENTITY_ALREADY_REGISTERED"
  | "ALREADY_LINKED"
  | "PENDING_REGISTRATION_NOT_FOUND"
  | "SEEKER_NOT_FOUND"
  | "SEEKER_SUSPENDED"
  | "SEEKER_NOT_ACTIVE"
  | "SEEKER_PENDING_APPROVAL"
  | "SEEKER_REGISTRATION_REQUIRED"
  | "CROSS_UNIT_ACCESS_DENIED"
  | "INVALID_SEEKER_CONTEXT"
  | "ADMIN_ROLE_PRECEDENCE"
  | "INVALID_STATUS_TRANSITION";
