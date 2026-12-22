export type UnitStatus =
  | "PENDING_SETUP"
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

export interface UnitStorageConfig extends UnitDataStoreConfig {
  githubFolderPath?: string;
  githubUnitDataPath?: string;
  githubBiodataFolderPath?: string;
}

export interface UnitContactInfo {
  phone?: string;
  email?: string;
}

export interface UnitBrandingConfig {
  brideSelectionImagePath?: string;
  brideSelectionImageUrl?: string;
  groomSelectionImagePath?: string;
  groomSelectionImageUrl?: string;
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

/**
 * Embedded UnitAdmin entry stored inside the unit's own `vmv_units/{unitId}` document.
 * No separate UnitAdmin or UnitAdmin assignment collection exists.
 */
export interface EmbeddedUnitAdminRecord {
  /** Canonical Yet Vast Auth user ID; null only for pending email invites before first sign-in */
  yvUserId: string | null;
  email: string;
  displayName: string;
  status: UnitAdminAssignmentStatus;
  assignedAt: string;
  assignedByYvUserId: string;
  assignedByName?: string;
  updatedAt: string;
  revokedAt?: string;
  revocationReason?: string;
}

export interface UnitRecord {
  /** Matches the Firestore document ID inside `vmv_units` */
  unitId: string;
  slug: string;
  name: string;
  displayName: string;
  description?: string;
  contact?: UnitContactInfo;
  branding?: UnitBrandingConfig;
  /** Embedded authoritative UnitAdmin assignments stored in the same unit document */
  unitAdmins: EmbeddedUnitAdminRecord[];
  /** Active normalized UnitAdmin email list kept synchronized with `unitAdmins` */
  unitAdminEmails: string[];
  /**
   * Normalized query-index arrays derived strictly from `unitAdmins` on every write
   * so single-collection `vmv_units` Firestore lookups stay indexed without extra collections.
   */
  activeUnitAdminUserIds?: string[];
  pendingUnitAdminEmails?: string[];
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
  /** Explicit recoverable provisioning lifecycle metadata (independent of `status`) */
  provisioningState?: UnitProvisioningState;
  /** Optional legacy metadata preserved for backward compatibility */
  contactPhone?: string;
  /** Business lifecycle status (`PENDING_SETUP` | `ACTIVE` | `SUSPENDED` | `REJECTED` | `ARCHIVED`) */
  status: UnitStatus;
  theme: UnitThemeConfig;
  features: UnitFeaturesConfig;
  storageConfig?: UnitStorageConfig;
  dataStoreConfig: UnitDataStoreConfig;
  idempotencyKey?: string;
  createdAt: string;
  updatedAt: string;
  createdByYvUserId: string;
  updatedByYvUserId?: string;
  /** Backward-compatible aliases synchronized with `createdByYvUserId` / `updatedByYvUserId` */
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
  description?: string;
  status: UnitStatus;
  theme: UnitThemeConfig;
  features: UnitFeaturesConfig;
}

/**
 * Projected view of an embedded UnitAdmin assignment for service/RBAC callers.
 * Persisted strictly inside `vmv_units/{unitId}.unitAdmins` — never in a separate collection.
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
  assignedByYvUserId: string;
  assignedByUserId: string;
  assignedByName: string;
  assignedAt: string;
  updatedAt: string;
  revokedAt?: string;
  revocationReason?: string;
}

export interface SaveUnitInput {
  name: string;
  slug: string;
  description?: string;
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

export interface AddUnitAdminInput {
  yvUserId?: string | null;
  email: string;
  displayName?: string;
}

export interface UpdateUnitAdminInput {
  targetYvUserId?: string | null;
  targetEmail?: string | null;
  email?: string;
  displayName?: string;
  status?: UnitAdminAssignmentStatus;
  revocationReason?: string;
}

export type CreateUnitInput = SaveUnitInput;
export type UpdateUnitInput = SaveUnitInput;
