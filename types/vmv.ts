export type UnitStatus = "PENDING_SETUP" | "ACTIVE" | "SUSPENDED" | "ARCHIVED";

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

export interface UnitRecord {
  unitId: string;
  slug: string;
  name: string;
  displayName: string;
  /** Authorized UnitAdmin email addresses persisted atomically with the unit */
  unitAdminEmails: string[];
  /** Optional UnitAdmin contact phone number */
  unitAdminPhone?: string;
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
  /** Explicit recoverable provisioning lifecycle metadata */
  provisioningState?: UnitProvisioningState;
  /** Optional legacy metadata preserved for backward compatibility */
  contactPhone?: string;
  status: UnitStatus;
  theme: UnitThemeConfig;
  features: UnitFeaturesConfig;
  dataStoreConfig: UnitDataStoreConfig;
  idempotencyKey?: string;
  createdAt: string;
  updatedAt: string;
  createdByUserId: string;
  updatedByUserId?: string;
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
 * Authorization assignment record persisted in `vmv_unit_admins` so verified
 * Yet Vast Auth Google identities resolve deterministically to their assigned Unit.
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

export interface SaveUnitInput {
  name: string;
  slug: string;
  unitAdminEmails: string[];
  unitAdminPhone?: string;
  brideImageAction?: UnitSelectionImageAction;
  brideSelectionImageBase64?: string;
  brideSelectionImageMimeType?: string;
  groomImageAction?: UnitSelectionImageAction;
  groomSelectionImageBase64?: string;
  groomSelectionImageMimeType?: string;
  idempotencyKey?: string;
}

export type CreateUnitInput = SaveUnitInput;
export type UpdateUnitInput = SaveUnitInput;
