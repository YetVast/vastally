/**
 * Seeker Onboarding & Biodata Submission Types
 * Phase 2 – VMV Seeker Onboarding
 */

/** The seeker's selection on the onboarding screen */
export type SeekerSelection = "LOOKING_FOR_BRIDE" | "LOOKING_FOR_GROOM";

/** Derived gender of the seeker based on selection */
export type SeekerGender = "MALE" | "FEMALE";

/** The candidate gender the seeker is looking for */
export type CandidateGender = "FEMALE" | "MALE";

/** Lifecycle status of a seeker biodata submission */
export type SeekerSubmissionStatus =
  | "DRAFT"
  | "UPLOADING"
  | "NOT_VERIFIED"
  | "APPROVED"
  | "REJECTED";

/** Metadata for a single uploaded file stored in GitHub */
export interface SeekerDocumentFile {
  /** Original filename as selected by the seeker */
  originalFileName: string;
  /** Stored filename in GitHub: {docId}-{n}.ext */
  storedFileName: string;
  /** Full path in GitHub: appData/{docId}/{storedFileName} */
  githubPath: string;
  /** MIME type */
  mimeType: string;
  /** File size in bytes */
  fileSize: number;
  /** Sequential index (1-based) */
  fileIndex: number;
  /** ISO 8601 UTC timestamp of upload */
  uploadedAt?: string;
}

/** GitHub repository information for the submission */
export interface GitHubRepositoryInfo {
  owner: string;
  repo: string;
  repoId?: number;
  branch: string;
  folderPath: string; // appData/{docId}
}

/** Full seeker submission record stored in Firestore */
export interface SeekerSubmissionRecord {
  /** Unique document ID – also the folder name in GitHub */
  submissionId: string;

  /** Authenticated user's YetVast user ID */
  uid: string;

  /** Display name from session */
  userDisplayName: string;

  /** Email from session */
  userEmail: string;

  /** Seeker's onboarding selection */
  selection: SeekerSelection;

  /** Seeker's gender (derived from selection) */
  seekerGender: SeekerGender;

  /** Seeker's role identity ("Groom" | "Bride") */
  seekerIdentity?: "Groom" | "Bride";

  /** Candidate gender they are looking for (alias for lookingFor) */
  candidateGender?: CandidateGender;

  /** Candidate's role identity ("Bride" | "Groom") */
  candidateIdentity?: "Bride" | "Groom";

  /** Candidate gender they are looking for */
  lookingFor: CandidateGender;

  /** Name of the requested bride or groom */
  candidateName: string;

  /** Whether this is a test submission (isolated from real data) */
  isTestSubmission: boolean;

  /** Current lifecycle status */
  profileStatus: SeekerSubmissionStatus;

  /** Uploaded file metadata (populated after GitHub upload) */
  documentPaths: SeekerDocumentFile[];

  /** Number of uploaded documents */
  documentCount: number;

  /** GitHub repository metadata */
  githubRepository?: GitHubRepositoryInfo;

  /** ISO 8601 UTC */
  createdAt: string;

  /** ISO 8601 UTC */
  updatedAt: string;

  /** ISO 8601 UTC – when an admin reviewed */
  reviewedAt?: string;

  /** yvUserId of the reviewing admin */
  reviewedBy?: string;

  /** Admin review remarks */
  reviewRemarks?: string;

  /** Associated public ProfileRecord ID (after approval) */
  profileId?: string;
}

/** Input for creating a seeker submission (pre-upload) */
export interface CreateSeekerSubmissionInput {
  selection: SeekerSelection;
  candidateName: string;
  isTestSubmission?: boolean;
}

/** Input for the GitHub upload step */
export interface UploadSeekerDocumentsInput {
  submissionId: string;
  files: Array<{
    name: string;
    mimeType: string;
    size: number;
    base64Content: string; // base64-encoded file content
  }>;
}

/** Admin review input */
export interface ReviewSeekerSubmissionInput {
  action: "APPROVE" | "REJECT";
  remarks?: string;
}

/** Admin-facing seeker submission list item */
export interface SeekerSubmissionListItem extends SeekerSubmissionRecord {
  pendingDocumentView?: boolean;
}

/** Unit admin configuration */
export interface UnitConfig {
  id: "vastalliance_config"; // legacy singleton document ID preserved for DB compatibility
  brideSelectionImagePath?: string; // GitHub path
  groomSelectionImagePath?: string; // GitHub path
  brideSelectionImageStoragePath?: string; // Firebase/local storage key fallback
  groomSelectionImageStoragePath?: string; // Firebase/local storage key fallback
  brideSelectionImageUrl?: string; // Served URL
  groomSelectionImageUrl?: string; // Served URL
  adminContactPhone?: string; // Admin contact phone displayed on duplicate seeker notice
  displayName: string; // Unit display name
  updatedAt: string;
  updatedBy?: string;
}

/** Input for updating admin configuration */
export interface UpdateUnitConfigInput {
  brideSelectionImageBase64?: string;
  brideSelectionImageMimeType?: string;
  groomSelectionImageBase64?: string;
  groomSelectionImageMimeType?: string;
  removeBrideSelectionImage?: boolean;
  removeGroomSelectionImage?: boolean;
  adminContactPhone?: string;
  /** Rejected on server if supplied; displayName is locked in this phase */
  displayName?: string;
}

/** Public-safe unit configuration */
export interface PublicUnitConfig {
  brideSelectionImageUrl: string | null;
  groomSelectionImageUrl: string | null;
  adminContactPhone: string | null;
  displayName: string;
}

/** Profile type selected in /addprofile */
export type SeekerProfileType = "BRIDE" | "GROOM";

/** Visibility of a Seeker candidate profile (`PRIVATE` is author-only, excluded from matching & UnitAdmin) */
export type SeekerVisibility = "PUBLIC" | "PRIVATE";

/**
 * Authoritative status for a Seeker candidate profile.
 * - `DRAFT`: Newly imported profile awaiting user review & save in `editBioData`.
 * - `PRIVATE`: Private profile created by a user (never carries a moderation status).
 * - `NOT_VERIFIED` / `VERIFIED` / `IGNORED`: Standard moderation statuses.
 */
export type SeekerProfileStatus =
  | "NOT_VERIFIED"
  | "VERIFIED"
  | "IGNORED"
  | "PRIVATE"
  | "DRAFT";

/** Source workflow that initially created a candidate profile */
export type ImportSourceKind =
  | "MANUAL"
  | "PASTE_TEXT"
  | "SINGLE_FILE"
  | "BULK_IMPORT";

/** Extraction completeness classification recorded during single/bulk ingestion */
export type ImportExtractionStatus = "SUCCESS" | "PARTIAL" | "FAILED";

/** Transient per-item UI processing state during sequential bulk import */
export type BulkProcessingState =
  | "QUEUED"
  | "EXTRACTING"
  | "PARSING"
  | "CREATING_PROFILE"
  | "DRAFT_CREATED"
  | "FAILED";

/** Persisted ingestion provenance metadata stored on imported SeekerRecord documents */
export interface SeekerImportMetadata {
  sourceKind: ImportSourceKind;
  originalFileName?: string;
  mimeType?: string;
  extractionMethod?: string;
  extractionStatus: ImportExtractionStatus;
  extractedAt: string;
  batchId?: string;
  recordIndex?: number;
  profileTypeDetected: boolean;
  hasTemporaryId: boolean;
  missingFields: string[];
  warnings?: string[];
  /** Private server-only storage key (stripped before returning DTOs to clients) */
  sourceStoragePath?: string;
  draftReviewedAt?: string;
  draftReviewedByUserId?: string;
}

/** Per-candidate result item returned from bulk-import endpoints */
export interface BulkImportCandidateOutcome {
  recordIndex: number;
  processingState: "DRAFT_CREATED" | "FAILED";
  extractionStatus: ImportExtractionStatus;
  sourceFileName: string;
  profileId?: string;
  profileName?: string;
  profileTypeLabel: "Bride" | "Groom" | "Unknown";
  dateOfBirth?: string;
  status?: "DRAFT";
  hasTemporaryId?: boolean;
  deduplicated?: boolean;
  missingFields?: string[];
  warnings?: string[];
  error?: string;
}

/** Per-file response returned from bulk-import item processing */
export interface BulkImportFileOutcome {
  fileName: string;
  mimeType: string;
  fileSize: number;
  processingState: "DRAFT_CREATED" | "FAILED";
  needsClientOcr?: boolean;
  extractionMethod?: string;
  candidates: BulkImportCandidateOutcome[];
  createdCount: number;
  failedCount: number;
  skippedEmptyRows?: number;
  warnings?: string[];
  error?: string;
}

/** Draft/imported profile summary row displayed in the Bulk Import results table */
export interface BulkImportDraftRowDto {
  profileId: string;
  profileName: string;
  hasActualName: boolean;
  profileTypeLabel: "Bride" | "Groom" | "Unknown";
  dateOfBirth: string;
  sourceFileName: string;
  sourceKind: ImportSourceKind;
  extractionStatus: ImportExtractionStatus;
  status: SeekerProfileStatus;
  hasTemporaryId: boolean;
  missingFields: string[];
  warnings: string[];
  createdAt: string;
  updatedAt: string;
}

/** Metadata for a single uploaded photo/bio-data file stored in central GitHub storage */
export interface SeekerUploadedFile {
  /** Stable unique identifier for this uploaded file */
  fileId: string;
  /** Associated VMV Seeker registration ID (vmv_seekers doc ID or stable pending ID) */
  seekerId: string;
  /** Associated VMV unit ID */
  unitId: string;
  /** Associated Candidate biodata profile ID (seekerUniqueId) */
  candidateProfileId: string;
  /** Unique monotonically assigned file index (never reused after deletion) */
  fileIndex: number;
  /** Sanitized original filename selected by the user */
  originalFileName: string;
  /** Stored filename in central GitHub repo: NN_YYYYmmmDDHHmmss_slug.ext */
  storedFileName: string;
  /** Full relative path in central GitHub repository */
  githubPath: string;
  /** GitHub blob SHA returned by central storage */
  githubSha: string;
  /** Validated MIME type */
  mimeType: string;
  /** File size in bytes */
  fileSize: number;
  /** SHA-256 hex digest of raw bytes for duplicate detection */
  contentSha256: string;
  /** ISO 8601 UTC upload timestamp */
  uploadedAt: string;
  /** Upload timestamp token used in folder/filename (YYYYmmmDDHHmmss) */
  uploadTimestamp: string;
  /** Verified canonical yvUserId of the uploader */
  uploadedByYvUserId: string;
}

/** Safe client-facing DTO for an uploaded file (never exposes GitHub credentials or URLs) */
export interface SeekerUploadedFileDto {
  fileId: string;
  seekerId: string;
  unitId: string;
  candidateProfileId: string;
  fileIndex: number;
  originalFileName: string;
  storedFileName: string;
  mimeType: string;
  fileSize: number;
  uploadedAt: string;
  uploadTimestamp: string;
  /** Authorized internal proxy endpoint for inline preview */
  previewUrl: string;
}

/** Temporary server-side reservation enforcing the 7-file cap under concurrent uploads */
export interface PendingUploadReservation {
  reservationId: string;
  seekerId: string;
  unitId: string;
  candidateProfileId: string;
  reservedFileCount: number;
  reservedTotalBytes: number;
  allocatedIndexes: number[];
  createdAt: string;
  expiresAt: string;
}

/**
 * Authoritative seeker identity + bio-data record persisted in Firestore `seekers/{seekerUniqueId}`.
 * Reuses StructuredBiodata + ProfileDetailItem[] conventions so /editBioData/{seekerUniqueId}
 * operates directly on the established bio-data format.
 */
export interface SeekerRecord {
  seekerUniqueId: string; // Firestore document ID & URL route ID
  profileId: string; // Alias equal to seekerUniqueId for schema compatibility
  profileType: SeekerProfileType;
  candidateIdentity: "Bride" | "Groom";
  candidateGender: CandidateGender;
  firstName: string;
  surname: string;
  fullName: string;
  name: string;
  normalizedFirstName: string;
  normalizedSurname: string;
  normalizedFullName: string;
  dateOfBirth: string; // YYYY-MM-DD (no UTC shift)
  timeOfBirth: string; // 24h HH:MM (no UTC shift)
  birthTime12h: string; // e.g. "7:47 AM"

  // Primary ownership identity (separate from admin creator when admin-created)
  ownerUserId: string | null; // Canonical YetVast UID when known/linked
  ownerEmail: string | null; // Normalized lowercase email

  /** Authoritative VMV unit ownership metadata (optional for legacy pre-multi-unit docs) */
  unitId?: string;
  unitSlug?: string;
  /** Immutable VMV Seeker registration ID governing central GitHub folder ownership */
  storageSeekerId?: string;
  /** Persisted metadata index of uploaded photos/bio-data files stored in central GitHub */
  uploadedFiles?: SeekerUploadedFile[];
  /** Monotonic next file index counter (never decremented on deletion) */
  nextUploadedFileIndex?: number;
  /** In-flight upload reservations enforcing the 7-file limit under concurrency */
  pendingUploadReservations?: PendingUploadReservation[];
  /** Optional server-validated idempotency key preventing duplicate creation on retry */
  idempotencyKey?: string;

  // Creator & audit metadata
  createdBy: string;
  createdByUserId: string;
  createdByEmail: string | null;
  createdByRole: import("./user").VastRole;
  creationSource: "ADMIN" | "UNIT_ADMIN" | "MATCH_SEEKER" | "SEEKER" | "PRIVATE_PROFILE_BY_USER";
  /** Profile visibility (`PRIVATE` profiles are strictly isolated to their author) */
  visibility?: SeekerVisibility;
  /** True when bulk import could not determine Bride vs Groom; cleared upon editBioData review */
  profileTypeUnknown?: boolean;
  /** Provenance metadata recorded for Paste Text, Single File, and Bulk Import profiles */
  importMetadata?: SeekerImportMetadata;
  createdAt: string; // ISO 8601 UTC
  updatedAt: string; // ISO 8601 UTC

  // Existing profile/biodata fields
  status: SeekerProfileStatus;
  tags: string[];
  moderationHistory: import("./profile").ModerationAuditEntry[];
  details: import("./profile").ProfileDetailItem[];
  biodata: import("./biodata").StructuredBiodata;
  isDeleted: boolean;
  deletedAt?: string;
  deletedBy?: string;
}

export interface CreateSeekerRecordInput {
  profileType: SeekerProfileType;
  firstName: string;
  surname: string;
  dateOfBirth: string;
  timeOfBirth: string;
  seekerEmail?: string;
  idempotencyKey?: string;
  visibility?: SeekerVisibility;
}

export interface UpdateSeekerBiodataInput {
  biodata: import("./biodata").StructuredBiodata;
  profileType?: SeekerProfileType;
}

export interface SeekerDuplicateConflict {
  code: "DUPLICATE_SEEKER_NAME";
  error: string;
  existingSeekerId?: string; // Only supplied to ADMIN users
  adminContactPhone?: string | null; // Supplied to MATCH_SEEKER users
}

/** Non-secret server-persisted reference to the central Yet Vast Auth GitHub storage grant */
export interface GitHubConnectionRecord {
  id: "github_storage";
  grantId: string;
  applicationId?: string;
  githubLogin: string;
  githubUserId: string | number;
  githubName?: string;
  repoName: string; // Always "YVSApps_Data_VastMatchesVerse"
  repoId?: number;
  repoFullName?: string;
  isPrivate?: boolean;
  defaultBranch?: string;
  connectedByYvUserId: string;
  connectedAt: string;
  updatedAt: string;
  status: "CONNECTED" | "EXPIRED" | "REVOKED" | "DISCONNECTED";
  statusReason?: string;
}

export interface GitHubStoragePolicySummaryDto {
  enabled: boolean;
  tenancyMode: "user" | "app_delegated" | "yetvast_owned";
  repoPatternAllowed: boolean;
  allowedRepoPatterns?: string[];
  requiredCapabilities: {
    repositoryRead: boolean;
    repositoryWrite: boolean;
    repositoryCreate: boolean;
    repositoryUpdate?: boolean;
    repositoryDelete?: boolean;
  };
}

/** Safe client-facing central storage status (never exposes tokens, PATs, GitHub logins, or repo URLs) */
export interface GitHubConnectionStatusDto {
  connected: boolean;
  storageMode?: "yetvast_owned" | "user_owned";
  centralStatusLabel?: "Central Storage: Connected" | "Central Storage: Configuration Required";
  grantId?: string;
  authSource?:
    | "yetvast_central_pat"
    | "yetvast_central_github_app"
    | "yetvast_central_oauth"
    | "oauth";
  githubLogin?: string;
  githubUserId?: string | number;
  repoName: string;
  repoId?: number;
  repoFullName?: string;
  repoExists: boolean;
  repoPrivate: boolean;
  repoOwnerMatch: boolean;
  defaultBranch?: string;
  connectionStatus:
    | "READY"
    | "NOT_CONNECTED"
    | "APP_NOT_AUTHORIZED"
    | "ADMIN_NOT_AUTHORIZED"
    | "CONFIG_ERROR"
    | "REPO_MISSING"
    | "REPO_PUBLIC"
    | "EXPIRED"
    | "REVOKED"
    | "ERROR";
  connectedAt?: string;
  error?: string;
  errorCode?: string;
  errorCategory?: string;
  remediation?: string;
  applicationId?: string;
  authenticatedYvUserId?: string;
  adminAuthorized?: boolean;
  policy?: GitHubStoragePolicySummaryDto;
  reauthorizationRequired?: boolean;
}
