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
  | "PENDING_REVIEW"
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
  /** Optional server-validated idempotency key preventing duplicate creation on retry */
  idempotencyKey?: string;

  // Creator & audit metadata
  createdBy: string;
  createdByUserId: string;
  createdByEmail: string | null;
  createdByRole: import("./user").VastRole;
  creationSource: "ADMIN" | "UNIT_ADMIN" | "MATCH_SEEKER" | "SEEKER";
  createdAt: string; // ISO 8601 UTC
  updatedAt: string; // ISO 8601 UTC

  // Existing profile/biodata fields
  status: "PENDING" | "VERIFIED" | "IGNORED";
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
}

export interface UpdateSeekerBiodataInput {
  biodata: import("./biodata").StructuredBiodata;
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
