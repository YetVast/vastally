import { buildInitialSeekerBiodata, buildNormalizedSeekerNameKey } from "@/lib/seeker/profile";
import { buildNewSeekerRecord } from "@/lib/seeker/new-record";
import type { AllianceViewerDto, CandidateProfileCardDto } from "@/types/alliance";
import type { ProfileRecord } from "@/types/profile";
import type { SeekerRecord, SeekerUploadedFile } from "@/types/seeker";
import type { VastSessionUser } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";

const CREATED_AT = "2026-12-01T00:00:00.000Z";

export function makeUser(
  yvUserId: string,
  overrides: Partial<VastSessionUser> = {}
): VastSessionUser {
  return {
    yvUserId,
    role: "SEEKER",
    displayName: yvUserId,
    email: `${yvUserId}@example.com`,
    emailVerified: true,
    provider: "google",
    authenticatedAt: CREATED_AT,
    ...overrides,
  };
}

export function makeUnit(slug: string, overrides: Partial<UnitRecord> = {}): UnitRecord {
  return {
    unitId: `unit_${slug}`,
    slug,
    name: slug,
    displayName: slug,
    unitAdmins: [],
    unitAdminEmails: [],
    activeUnitAdminUserIds: [],
    pendingUnitAdminEmails: [],
    status: "ACTIVE",
    theme: {},
    features: { publicFeedEnabled: true, addProfileEnabled: true },
    dataStoreConfig: { provisioningStatus: "READY" },
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    createdByYvUserId: "vmv_admin",
    ...overrides,
  };
}

/** The bureau whose data existed before there were several. */
export const LEGACY_UNIT = makeUnit("vastalliance", {
  unitId: "vastalliance",
  name: "VastAlliance",
  displayName: "VastAlliance",
  isLegacyDefaultUnit: true,
});

/** A record of the older `profiles` directory. */
export function makeDirectoryProfile(
  profileId: string,
  owner: VastSessionUser,
  overrides: Partial<ProfileRecord> = {}
): ProfileRecord {
  return {
    profileId,
    name: profileId,
    details: [],
    createdBy: owner.displayName ?? owner.yvUserId,
    createdByUserId: owner.yvUserId,
    creationSource: "MATCH_SEEKER",
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    status: "NOT_VERIFIED",
    tags: [],
    moderationHistory: [],
    isDeleted: false,
    ...overrides,
  };
}

/** A candidate added by `user`, ready to be saved in `unit`. */
export function makeCandidate(
  user: VastSessionUser,
  unit: UnitRecord,
  overrides: Partial<SeekerRecord> & { isPrivate?: boolean } = {}
): SeekerRecord {
  const { isPrivate = false, ...changes } = overrides;
  const person = {
    profileType: changes.profileType ?? "BRIDE",
    dateOfBirth: changes.dateOfBirth ?? "1995-06-15",
    timeOfBirth: changes.timeOfBirth ?? "08:30",
  };
  const name = buildNormalizedSeekerNameKey(
    changes.firstName ?? "Asha",
    changes.surname ?? "Rao"
  );
  return {
    ...buildNewSeekerRecord({
      ...person,
      user,
      unit,
      isPrivate,
      name,
      biodata: buildInitialSeekerBiodata({ ...person, fullName: name.fullName }),
      nowIso: CREATED_AT,
    }),
    ...changes,
  };
}

/** The unit's assigned administrator, as stored in the unit record. */
export function assignedAdmin(admin: VastSessionUser): Partial<UnitRecord> {
  return {
    unitAdminEmails: [admin.email!],
    unitAdmins: [
      {
        yvUserId: admin.yvUserId,
        email: admin.email!,
        displayName: admin.displayName ?? admin.yvUserId,
        status: "ACTIVE",
        assignedAt: CREATED_AT,
        assignedByYvUserId: "vmv_admin",
        updatedAt: CREATED_AT,
      },
    ],
  };
}

/** A file of a candidate that is already in central storage. */
export function makeUploadedFile(
  candidate: SeekerRecord,
  unit: UnitRecord,
  fileId: string,
  fileIndex: number,
  mimeType = "image/jpeg"
): SeekerUploadedFile {
  const seekerId = candidate.storageSeekerId ?? `store_${candidate.seekerUniqueId}`;
  const storedFileName = `${fileIndex}.${mimeType === "application/pdf" ? "pdf" : "jpg"}`;
  return {
    fileId,
    seekerId,
    unitId: unit.unitId,
    candidateProfileId: candidate.seekerUniqueId,
    fileIndex,
    originalFileName: `original-${storedFileName}`,
    storedFileName,
    githubPath: `appData/units/${unit.unitId}/seekers/${seekerId}/${storedFileName}`,
    githubSha: `sha_${fileId}`,
    mimeType,
    fileSize: 1024,
    contentSha256: `hash_${fileId}`,
    uploadedAt: CREATED_AT,
    uploadTimestamp: "2026Dec01000000",
    uploadedByYvUserId: candidate.ownerUserId ?? "somebody",
  };
}

/** A candidate the way the screens receive it. */
export function makeCard(
  overrides: Partial<CandidateProfileCardDto> = {}
): CandidateProfileCardDto {
  return {
    profileId: "p_sample",
    profileType: "GROOM",
    candidateIdentity: "Groom",
    fullName: "Arjun Rao",
    dateOfBirth: "1992-04",
    birthYearMonthDisplay: "1992-Apr",
    birthYearMonthKey: "1992-04",
    status: "NOT_VERIFIED",
    visibility: "PUBLIC",
    photos: [],
    candidateDetails: [],
    employment: [],
    education: [],
    familyDetails: [],
    contactDetails: [],
    contactDetailsVisible: false,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

/** What a member sees of the connection between two candidates. */
export function makeAllianceView(overrides: Partial<AllianceViewerDto> = {}): AllianceViewerDto {
  return {
    allianceId: "alliance_sample",
    unitId: "unit_alpha",
    orientationInitialized: true,
    role: "sender",
    interestState: "NONE",
    contactEnabled: false,
    contactEnabledAt: null,
    contacted: false,
    contactedAt: null,
    interestSentAt: null,
    interestAcceptedAt: null,
    interestCancelledAt: null,
    mySaved: false,
    mySavedAt: null,
    myHidden: false,
    myHiddenAt: null,
    sharedEvents: [],
    myPrivateEntries: [],
    updatedAt: CREATED_AT,
    ...overrides,
  };
}
