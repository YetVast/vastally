/**
 * Seeker Onboarding & Biodata Submission Types
 * Phase 2 – VastAlliance Seeker Onboarding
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

/** VastAlliance admin configuration */
export interface VastAllianceConfig {
  id: "vastalliance_config"; // singleton document ID
  brideSelectionImagePath?: string; // GitHub path
  groomSelectionImagePath?: string; // GitHub path
  brideSelectionImageUrl?: string; // Served URL
  groomSelectionImageUrl?: string; // Served URL
  displayName: string; // "VastAlliance" (read-only for now)
  updatedAt: string;
  updatedBy?: string;
}

/** Input for updating admin configuration */
export interface UpdateVastAllianceConfigInput {
  brideSelectionImageBase64?: string;
  brideSelectionImageMimeType?: string;
  groomSelectionImageBase64?: string;
  groomSelectionImageMimeType?: string;
  /** Rejected on server if supplied; displayName is locked in this phase */
  displayName?: string;
}

/** Public-safe VastAlliance configuration */
export interface PublicVastAllianceConfig {
  brideSelectionImageUrl: string | null;
  groomSelectionImageUrl: string | null;
  displayName: string;
}

/** Non-secret server-persisted reference to the central Yet Vast Auth GitHub storage grant */
export interface GitHubConnectionRecord {
  id: "github_storage";
  grantId: string;
  githubLogin: string;
  githubUserId: string | number;
  githubName?: string;
  repoName: string; // Always "YVSApps_Data_VastAlliance"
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

/** Safe client-facing GitHub repository connection status (never exposes token) */
export interface GitHubConnectionStatusDto {
  connected: boolean;
  grantId?: string;
  authSource?: "yetvast_central_github_app" | "yetvast_central_oauth" | "oauth";
  githubLogin?: string;
  githubUserId?: string | number;
  repoName: string;
  repoId?: number;
  repoFullName?: string;
  repoExists: boolean;
  repoPrivate: boolean;
  repoOwnerMatch: boolean;
  defaultBranch?: string;
  connectionStatus: "READY" | "NOT_CONNECTED" | "REPO_MISSING" | "REPO_PUBLIC" | "EXPIRED" | "REVOKED" | "ERROR";
  connectedAt?: string;
  error?: string;
}
