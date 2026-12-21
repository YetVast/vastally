export type UnitStatus =
  | "PENDING_SETUP"
  | "PENDING"
  | "ACTIVE"
  | "SUSPENDED"
  | "REJECTED"
  | "ARCHIVED";

export type UnitAdminAssignmentStatus = "ACTIVE" | "SUSPENDED" | "REVOKED";

export type UnitDataStoreMode = "unit_scoped_firestore" | "dedicated_firebase_app";

export interface UnitDataStoreConfig {
  mode: UnitDataStoreMode;
  firebaseProjectId?: string;
  firebaseDatabaseId?: string;
  credentialsEnvKey?: string;
  storageBucket?: string;
  githubRepoName?: string;
  provisioningStatus: "READY" | "MANUAL_CONFIG" | "PROVISIONING_PENDING";
}

export interface UnitThemeConfig {
  primaryColor?: string;
  accentColor?: string;
  tagline?: string;
}

export interface UnitFeaturesConfig {
  publicFeedEnabled: boolean;
  seekerOnboardingEnabled: boolean;
  addProfileEnabled: boolean;
  documentSubmissionsEnabled: boolean;
  githubStorageEnabled: boolean;
}

export interface UnitContactConfig {
  phone?: string;
  email?: string;
}

export interface UnitBrandingConfig {
  brideSelectionImagePath?: string;
  brideSelectionImageUrl?: string;
  groomSelectionImagePath?: string;
  groomSelectionImageUrl?: string;
}

export type UnitSelectionImageAction = "KEEP" | "UPLOAD" | "REMOVE";

export type UnitProvisioningStage =
  | "RECORD_CREATED"
  | "ADMINS_SYNCED"
  | "STORAGE_INITIALIZED"
  | "CONFIG_SYNCED"
  | "COMPLETED"
  | "STORAGE_FAILED"
  | "CONFIG_SYNC_FAILED";

export interface UnitProvisioningState {
  stage: UnitProvisioningStage;
  attempts: number;
  updatedAt: string;
  lastError?: string;
  lastErrorCode?: string;
}

/**
 * Embedded UnitAdmin entry stored inside the unit's single `vmv_units/{unitId}` document.
 * Identity is anchored strictly to canonical Yet Vast Auth `yvUserId` once verified.
 */
export interface UnitAdminEntry {
  assignmentId: string;
  /** Canonical Yet Vast user ID; null when invited by email before first verified sign-in */
  yvUserId: string | null;
  email: string;
  displayName: string;
  status: UnitAdminAssignmentStatus;
  assignedAt: string;
  assignedByYvUserId: string;
  assignedByName?: string;
  updatedAt: string;
  updatedByYvUserId?: string;
  revokedAt?: string;
  revocationReason?: string;
}

export interface UnitRecord {
  unitId: string;
  slug: string;
  name: string;
  displayName: string;
  description?: string;
  /** Embedded UnitAdmin assignments persisted inside the same `vmv_units/{unitId}` document */
  unitAdmins?: UnitAdminEntry[];
  /** Derived array of normalized emails for ACTIVE UnitAdmin entries (supports array-contains queries & UI) */
  unitAdminEmails: string[];
  /** Derived array of canonical yvUserIds across UnitAdmin entries (supports array-contains queries) */
  unitAdminYvUserIds?: string[];
  /** Derived array of canonical yvUserIds for ACTIVE UnitAdmin entries */
  activeUnitAdminYvUserIds?: string[];
  /** Optional UnitAdmin contact phone number */
  unitAdminPhone?: string;
  /** Optional structured contact configuration inside the unit document */
  contact?: UnitContactConfig;
  /** Optional structured branding configuration inside the unit document */
  branding?: UnitBrandingConfig;
  /** Optional unit-folder central storage asset path & authenticated proxy URL for Bride image */
  brideSelectionImagePath?: string;
  brideSelectionImageUrl?: string;
  /** Optional unit-folder central storage asset path & authenticated proxy URL for Groom image */
  groomSelectionImagePath?: string;
  groomSelectionImageUrl?: string;
  /** Stable central storage folder paths under YVSApps_Data_VastMatchesVerse */
  githubFolderPath?: string;
  githubUnitDataPath?: string;
  githubBiodataFolderPath?: string;
  /** Explicit recoverable provisioning lifecycle metadata (technical state, separate from `status`) */
  provisioningState?: UnitProvisioningState;
  /** Optional legacy metadata preserved for backward compatibility */
  contactPhone?: string;
  /** Business lifecycle status of the unit (separate from `provisioningState`) */
  status: UnitStatus;
  theme: UnitThemeConfig;
  features: UnitFeaturesConfig;
  dataStoreConfig: UnitDataStoreConfig;
  idempotencyKey?: string;
  createdAt: string;
  updatedAt: string;
  createdByUserId: string;
  updatedByUserId?: string;
  createdByYvUserId?: string;
  updatedByYvUserId?: string;
  activatedAt?: string;
  isLegacyDefaultUnit?: boolean;
}

export interface PublicUnitSummary {
  unitId: string;
  slug: string;
  name: string;
  displayName: string;
  status: UnitStatus;
  theme: UnitThemeConfig;
  features: UnitFeaturesConfig;
}

/**
 * Projected UnitAdmin assignment DTO returned by service APIs.
 * Persisted strictly as an embedded entry in `vmv_units/{unitId}.unitAdmins` —
 * never in a separate Firestore collection.
 */
export interface UnitAdminAssignmentRecord {
  assignmentId: string;
  unitId: string;
  unitSlug: string;
  /** Canonical Yet Vast user ID; null when invited by email before first sign-in */
  yvUserId: string | null;
  email: string;
  displayName: string;
  status: UnitAdminAssignmentStatus;
  assignedByUserId: string;
  assignedByName: string;
  assignedAt: string;
  updatedAt: string;
  revokedAt?: string;
  revocationReason?: string;
}

export interface SessionRevocationRecord {
  key: string; // "session:<sessionId>" or "user:<yvUserId>"
  kind: "SESSION" | "USER_BEFORE";
  yvUserId?: string;
  sessionId?: string;
  revokedAt: string;
  revokedBefore?: string;
  expiresAt?: string;
  reason?: string;
}

/**
 * Single server-side state record enforcing at most one active VMV Admin session
 * across all browser tabs, devices, and server instances.
 * Persisted at `vmv_runtime_state/admin_session` (never inside `vmv_units`).
 */
export interface VmvAdminActiveSessionRecord {
  /** SHA-256 hex digest of the active sessionId (never stores raw sessionId or token) */
  activeSessionIdHash: string;
  /** Canonical Yet Vast user ID of the single authorized VMV Admin */
  yvUserId: string;
  /** ISO UTC timestamp when this session became active */
  issuedAt: string;
  /** ISO UTC timestamp when this session expires */
  expiresAt: string;
  /** ISO UTC timestamp of the last atomic transition */
  updatedAt: string;
  /** Monotonic generation incremented on every atomic replacement */
  generation: number;
}

export interface SaveUnitInput {
  name: string;
  slug: string;
  description?: string;
  unitAdminEmails: string[];
  unitAdminPhone?: string;
  theme?: UnitThemeConfig;
  features?: Partial<UnitFeaturesConfig>;
  brideImageAction?: UnitSelectionImageAction;
  brideSelectionImageBase64?: string;
  brideSelectionImageMimeType?: string;
  groomImageAction?: UnitSelectionImageAction;
  groomSelectionImageBase64?: string;
  groomSelectionImageMimeType?: string;
  idempotencyKey?: string;
}

export interface ManageUnitAdminInput {
  assignmentId?: string;
  yvUserId?: string | null;
  email?: string;
  displayName?: string;
  status?: UnitAdminAssignmentStatus;
  reason?: string;
}

export interface UpdateUnitStatusInput {
  status: UnitStatus;
  reason?: string;
}

export type CreateUnitInput = SaveUnitInput;
export type UpdateUnitInput = SaveUnitInput;
