export type UnitStatus = "PENDING_SETUP" | "ACTIVE" | "SUSPENDED" | "ARCHIVED";

export type UnitApplicationStatus =
  | "SUBMITTED"
  | "UNDER_REVIEW"
  | "APPROVED"
  | "REJECTED"
  | "ACTIVE";

export type UnitAdminAssignmentStatus = "ACTIVE" | "SUSPENDED" | "REVOKED";

export type UnitDataStoreMode = "unit_scoped_firestore" | "dedicated_firebase_app";

export interface UnitDataStoreConfig {
  mode: UnitDataStoreMode;
  /** Optional dedicated Firebase project ID for isolated unit databases */
  firebaseProjectId?: string;
  /** Optional named Firestore database ID */
  firebaseDatabaseId?: string;
  /** Optional server-side env var name containing service account JSON credentials */
  credentialsEnvKey?: string;
  /** Optional dedicated Firebase Storage bucket */
  storageBucket?: string;
  /** Optional GitHub storage repository name */
  githubRepoName?: string;
  /** Provisioning readiness state so automated Firebase provisioning can plug in later */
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

export interface UnitRecord {
  unitId: string;
  slug: string;
  name: string;
  displayName: string;
  logoUrl?: string;
  contactEmail?: string;
  contactPhone?: string;
  location?: string;
  description?: string;
  status: UnitStatus;
  theme: UnitThemeConfig;
  features: UnitFeaturesConfig;
  dataStoreConfig: UnitDataStoreConfig;
  applicationId?: string;
  createdAt: string;
  updatedAt: string;
  createdByUserId: string;
  activatedAt?: string;
  suspendedAt?: string;
  suspensionReason?: string;
  /** True only for the backward-compatible legacy VastAlly root unit */
  isLegacyDefaultUnit?: boolean;
}

export interface PublicUnitSummary {
  unitId: string;
  slug: string;
  name: string;
  displayName: string;
  logoUrl?: string;
  location?: string;
  description?: string;
  status: UnitStatus;
  theme: UnitThemeConfig;
  features: UnitFeaturesConfig;
}

export interface UnitApplicationRecord {
  applicationId: string;
  proposedName: string;
  proposedDisplayName: string;
  proposedSlug: string;
  applicantUserId: string;
  applicantName: string;
  applicantEmail: string;
  contactPhone: string;
  organizationName?: string;
  communityOrRegion?: string;
  notes?: string;
  status: UnitApplicationStatus;
  allocatedUnitId?: string;
  allocatedSlug?: string;
  assignedUnitAdminEmail?: string;
  assignedUnitAdminUserId?: string;
  reviewedByUserId?: string;
  reviewedByName?: string;
  reviewNotes?: string;
  rejectionReason?: string;
  submittedAt: string;
  reviewedAt?: string;
  activatedAt?: string;
  updatedAt: string;
}

export interface UnitAdminAssignmentRecord {
  assignmentId: string;
  unitId: string;
  unitSlug: string;
  /** Canonical Yet Vast user ID; null when invited by verified email before first sign-in */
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

export interface VmvAuditLogRecord {
  id: string;
  action: string;
  actorUserId: string;
  actorName: string;
  targetType: "UNIT" | "APPLICATION" | "UNIT_ADMIN" | "PLATFORM_SETTINGS";
  targetId: string;
  unitId?: string;
  unitSlug?: string;
  summary: string;
  createdAt: string;
}

export interface VmvPlatformSettingsRecord {
  id: "vmv_platform_settings";
  platformName: string;
  supportEmail?: string;
  supportPhone?: string;
  applicationsOpen: boolean;
  defaultFeatures: UnitFeaturesConfig;
  updatedAt: string;
  updatedBy?: string;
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

export interface UnitOperationalMetrics {
  unitId: string;
  slug: string;
  totalProfiles: number;
  verifiedProfiles: number;
  pendingProfiles: number;
  totalSeekers: number;
  pendingSeekerSubmissions: number;
  activeUnitAdminCount: number;
}

export interface VmvDashboardOverview {
  totalUnits: number;
  activeUnits: number;
  pendingSetupUnits: number;
  suspendedUnits: number;
  archivedUnits: number;
  totalApplications: number;
  pendingApplications: number;
  totalUnitAdmins: number;
  activeUnitAdmins: number;
  totalSeekersAcrossUnits: number;
  totalProfilesAcrossUnits: number;
  pendingAdminActions: Array<{
    type: "UNIT_APPLICATION" | "UNIT_PENDING_ACTIVATION";
    id: string;
    title: string;
    subtitle: string;
    status: string;
    createdAt: string;
    href: string;
  }>;
  recentActivity: VmvAuditLogRecord[];
}

export interface SubmitUnitApplicationInput {
  proposedName: string;
  proposedDisplayName?: string;
  proposedSlug: string;
  contactPhone: string;
  organizationName?: string;
  communityOrRegion?: string;
  notes?: string;
}

export interface CreateUnitInput {
  name: string;
  displayName?: string;
  slug: string;
  logoUrl?: string;
  contactEmail?: string;
  contactPhone?: string;
  location?: string;
  description?: string;
  theme?: UnitThemeConfig;
  features?: Partial<UnitFeaturesConfig>;
  dataStoreConfig?: Partial<UnitDataStoreConfig>;
  initialUnitAdminEmail?: string;
  initialUnitAdminUserId?: string;
  initialUnitAdminName?: string;
  activateImmediately?: boolean;
}

export interface UpdateUnitConfigInput {
  name?: string;
  displayName?: string;
  slug?: string;
  logoUrl?: string;
  contactEmail?: string;
  contactPhone?: string;
  location?: string;
  description?: string;
  status?: UnitStatus;
  suspensionReason?: string;
  theme?: UnitThemeConfig;
  features?: Partial<UnitFeaturesConfig>;
  dataStoreConfig?: Partial<UnitDataStoreConfig>;
}
