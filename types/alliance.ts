import type { EducationEntry, EmploymentEntry } from "@/types/biodata";
import type { AnonymousNoteDeviceMetadata } from "@/types/profile-share";
import type { SeekerProfileType } from "@/types/seeker";

export type AllianceInterestState = "NONE" | "SENT" | "ACCEPTED" | "CANCELLED";

export type AllianceEntryVisibility = "SHARED" | "PRIVATE";

export type AllianceEventType =
  | "INTEREST_SENT"
  | "INTEREST_ACCEPTED"
  | "INTEREST_CANCELLED"
  | "CONTACT_INITIATED"
  | "CONTACTED"
  | "PROFILE_SAVED"
  | "PROFILE_UNSAVED"
  | "PROFILE_HIDDEN"
  | "PROFILE_UNHIDDEN"
  | "PRIVATE_COMMENT"
  | "ANONYMOUS_PRIVATE_COMMENT";

export const ALLIANCE_ACTIONS = [
  "SEND_INTEREST",
  "ACCEPT_INTEREST",
  "CANCEL_INTEREST",
  "SAVE",
  "UNSAVE",
  "HIDE",
  "UNHIDE",
  "CONTACT",
] as const;

export type AllianceActionType = (typeof ALLIANCE_ACTIONS)[number];

export type MatchSectionTab =
  | "open"
  | "received"
  | "contacted"
  | "sent"
  | "saved"
  | "hidden";

export type MatchSortOption = "default" | "latest_private_note";

export interface AllianceParticipantState {
  /** Authenticated Yet Vast Auth account owner (`yvUserId`) */
  userId: string;
  /** Immutable candidate profile ID (`seekerUniqueId`) */
  profileId: string;
  /** Private save flag — never exposed to the opposite participant */
  saved: boolean;
  savedAt: string | null;
  /** Private hide flag — never exposed to the opposite participant */
  hidden: boolean;
  hiddenAt: string | null;
}

export interface AllianceTimelineEntry {
  entryId: string;
  /** Canonical authenticated Yet Vast account ID of the actor/author */
  authorId: string;
  /** Candidate profile ID of the actor/author where applicable */
  authorProfileId: string | null;
  /** Strict visibility class: enforced server-side before returning any DTO */
  visibility: AllianceEntryVisibility;
  eventType: AllianceEventType;
  /** Event description or author-private note text */
  message: string;
  /** Optional structured payload without leaking private state */
  metadata?: Record<string, string | number | boolean | null>;
  /** True strictly for notes submitted via an anonymous public-note share link */
  isAnonymous?: boolean;
  /** Display author label (e.g. "Someone") for anonymous share-link notes */
  contributorLabel?: string;
  /** Submission source distinguishing authenticated notes from public-share-link notes */
  source?: "AUTHENTICATED" | "PUBLIC_SHARE_LINK";
  /** Browser-reported, non-invasive technical metadata (only present on anonymous notes) */
  deviceMetadata?: AnonymousNoteDeviceMetadata;
  /** ISO 8601 UTC timestamp */
  createdAt: string;
}

/**
 * Authoritative persistent Alliance record for ONE candidate-profile pair inside a unit.
 * Stored in `units/{unitId}/alliances/{allianceId}` (or root `alliances/{allianceId}` for
 * the legacy default unit `vastalliance`). Never stored inside `vmv_units`.
 *
 * Identity invariants:
 * - `senderId` / `receiverId` are authenticated Yet Vast `yvUserId` account identities.
 * - `senderProfileId` / `receiverProfileId` are immutable candidate profile IDs (`seekerUniqueId`).
 * - Once `orientationInitialized` is `true` (when interest is first initiated), the
 *   initiating `sender` -> `receiver` orientation is preserved permanently.
 */
export type AllianceRecordKind =
  | "PAIR_ALLIANCE"
  | "PRIVATE_PROFILE"
  | "UNLINKED_TARGET_STATE";

export interface AllianceRecord {
  /** Deterministic collision-free ID scoped to unit + profile pair (or unit + author + private profile) */
  allianceId: string;
  /** Record discriminator: defaults to "PAIR_ALLIANCE" for all legacy/pair records */
  recordKind?: AllianceRecordKind;
  /** Owning VMV unit ID */
  unitId: string;
  /** Sorted canonical pair key (`${pMin}::${pMax}`) or `private::${profileId}` */
  pairKey: string;
  /** Sorted participant candidate profile IDs (2 for pair alliance; 1 for private profile) */
  participantProfileIds: string[];
  /** Deduplicated participant account `yvUserId` values (1 author only for private profile) */
  participantUserIds: string[];

  /** Whether the initiating sender/receiver orientation has been locked by interest initiation */
  orientationInitialized: boolean;

  /** Account owner of the initiating sender (or initial actor before orientation locks) */
  senderId: string;
  /** Account owner of the receiving participant */
  receiverId: string;
  /** Candidate profile ID of the initiating sender */
  senderProfileId: string;
  /** Candidate profile ID of the receiving participant */
  receiverProfileId: string;

  /** Relationship interest lifecycle */
  interestState: AllianceInterestState;
  /**
   * The contact details may be shown: interest was accepted, or, for a family without an account,
   * the bureau agreed to a contact request.
   */
  contactEnabled: boolean;
  contactEnabledAt: string | null;
  /** Somebody used the contact button. Until `contactEnabled` this is a request to the bureau. */
  contacted: boolean;
  contactedAt: string | null;
  contactedByUserId: string | null;
  contactedByProfileId: string | null;

  interestSentAt: string | null;
  interestAcceptedAt: string | null;
  interestCancelledAt: string | null;

  /** Independent private state for sender participant */
  senderState: AllianceParticipantState;
  /** Independent private state for receiver participant */
  receiverState: AllianceParticipantState;

  /** Shared system events generated strictly by the backend (visible to both participants) */
  sharedEvents: AllianceTimelineEntry[];
  /** Private user entries (filtered strictly server-side by `authorId === viewerUserId`) */
  privateEntries: AllianceTimelineEntry[];

  createdAt: string;
  updatedAt: string;
}

/**
 * Privacy-safe Alliance projection returned to ONE authenticated participant.
 * Never includes the opposite participant's private `saved`, `hidden`, or `privateEntries`.
 */
export interface AllianceViewerDto {
  allianceId: string;
  recordKind?: AllianceRecordKind;
  unitId: string;
  orientationInitialized: boolean;
  role: "sender" | "receiver";
  interestState: AllianceInterestState;
  contactEnabled: boolean;
  contactEnabledAt: string | null;
  contacted: boolean;
  contactedAt: string | null;
  interestSentAt: string | null;
  interestAcceptedAt: string | null;
  interestCancelledAt: string | null;
  /** Strictly the viewing participant's own private state */
  mySaved: boolean;
  mySavedAt: string | null;
  myHidden: boolean;
  myHiddenAt: string | null;
  /** Shared system events visible to both participants */
  sharedEvents: AllianceTimelineEntry[];
  /** Strictly entries authored by the viewing account (`authorId === viewerUserId`) */
  myPrivateEntries: AllianceTimelineEntry[];
  updatedAt: string;
}

export interface MatchPhotoDto {
  fileId: string;
  originalFileName: string;
  mimeType: string;
  previewUrl: string;
}

export interface ProfileDetailRowDto {
  id: string;
  label: string;
  value: string;
}

/**
 * Shared Profile View DTO used across My Profile and all five Matches sections.
 * Never exposes GitHub storage paths, internal reservations, or unauthorized contact details.
 */
export interface CandidateProfileCardDto {
  profileId: string;
  profileType: SeekerProfileType;
  candidateIdentity: "Bride" | "Groom";
  fullName: string;
  /** ISO YYYY-MM-DD (used strictly for owner editing/filter display) */
  dateOfBirth: string;
  /** 24h HH:MM (omitted for external matches) */
  timeOfBirth?: string;
  /** Formatted YYYY-mmm-DD HH:MM AM/PM (included for owner My Profile view) */
  formattedBirthDateTime?: string;
  /** Formatted YYYY-Mmm (Row 1 right column, e.g. "1991-Jan") */
  birthYearMonthDisplay: string;
  /** Formatted YYYY-Mmm-DD (full date without time, used strictly for Share Profile previews) */
  shareDateOfBirth?: string;
  /** Normalized YYYY-MM key (used for filter matching without day/time comparison) */
  birthYearMonthKey: string;
  status: "NOT_VERIFIED" | "VERIFIED" | "IGNORED" | "PRIVATE";
  isPrimary?: boolean;
  isPrivateProfile?: boolean;
  visibility?: "PUBLIC" | "PRIVATE";
  /** Authorized image-only photo previews (PDFs & private docs excluded for external matches) */
  photos: MatchPhotoDto[];
  /** Populated Row 3 expandable details */
  candidateDetails: ProfileDetailRowDto[];
  employment: EmploymentEntry[];
  education: EducationEntry[];
  familyDetails: ProfileDetailRowDto[];
  /** Included ONLY for the profile owner or accepted/contacted Alliance participants */
  contactDetails: ProfileDetailRowDto[];
  contactDetailsVisible: boolean;
  /** True ONLY when server verifies target candidate belongs to an active linked Yet Vast Auth account & active VMV Seeker registration in this unit */
  hasLinkedAccount?: boolean;
  /** True when the candidate profile has usable contact details available (phone, WhatsApp, or email) */
  hasAvailableContactInfo?: boolean;
  createdAt: string;
  updatedAt: string;
}

export type BirthFilterMode = "default" | "cutoff" | "range" | "all";
export type CutoffDirection = "before" | "after";

export interface BirthYearMonthFilter {
  mode: BirthFilterMode;
  direction?: CutoffDirection;
  /** YYYY-MM */
  cutoffYearMonth?: string;
  /** YYYY-MM inclusive lower bound for custom range */
  startYearMonth?: string;
  /** YYYY-MM inclusive upper bound for custom range */
  endYearMonth?: string;
}

export interface MatchListItemDto {
  profile: CandidateProfileCardDto;
  /** Null when no viewer-visible Alliance exists (private-only records of the other party return null!) */
  alliance: AllianceViewerDto | null;
  /** True when this Saved Profiles item is a user-authored private profile */
  isPrivateProfile?: boolean;
}

export interface MatchTabCountsDto {
  open: number;
  received: number;
  contacted: number;
  sent: number;
  saved: number;
  hidden: number;
}

export interface MatchesResponseDto {
  tab: MatchSectionTab;
  primaryProfile: CandidateProfileCardDto | null;
  allOwnProfilesCount: number;
  defaultFilter: BirthYearMonthFilter | null;
  appliedFilter: BirthYearMonthFilter;
  appliedSort?: MatchSortOption;
  items: MatchListItemDto[];
  /** All results of this section; `items` may hold only the first of them. */
  totalItems: number;
  counts: MatchTabCountsDto;
  filterError?: string;
}
