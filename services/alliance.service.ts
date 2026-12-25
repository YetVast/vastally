import { getUnitDataPlane, getVmvSeekerStore, isVmvSeekerPersistenceConfigured } from "@/lib/db";
import {
  buildAlliancePairKey,
  buildDeterministicAllianceId,
  buildPrivateProfileAllianceId,
  buildUnlinkedTargetAllianceId,
  canonicalizeProfilePair,
  isPrivateProfileAlliance,
  isUnlinkedTargetAlliance,
  isUserParticipantInAlliance,
  projectPrivateEntriesForAuthor,
  projectSharedEvents,
  toAllianceViewerDto,
} from "@/lib/db/alliance-helpers";
import {
  extractFamilyDetailLabel,
  extractFamilyDetailValue,
  normalizeBiodataSections,
} from "@/lib/document-processing/mapping/biodataOrdering";
import {
  fetchGitHubFileContent,
  isPathWithinSeekerFolder,
  isPathWithinUnitBoundary,
} from "@/lib/github/github-storage";
import { isImageUpload } from "@/lib/seeker/file-validation";
import {
  deriveDefaultBirthFilter,
  formatBirthDateTimeDisplay,
  formatBirthYearMonth,
  formatFullBirthDate,
  matchesBirthYearMonthFilter,
  parseBirthYearMonth,
  validateBirthYearMonthFilter,
} from "@/lib/seeker/match-filters";
import { isEligiblePrimaryProfile, resolveEffectivePrimaryProfileId } from "@/lib/seeker/primary-profile";
import { isDraftSeekerProfile, isPrivateSeekerProfile } from "@/lib/seeker/profile";
import { normalizeProfileStatus } from "@/lib/seeker/status";
import { isGenderEntry, isProfileTypeEntry } from "@/lib/seeker/terminology";
import { generatePrefixedId } from "@/lib/utils/uuid";
import { DEFAULT_LEGACY_UNIT_ID } from "@/lib/vmv/slug";
import type {
  AllianceActionType,
  AllianceEventType,
  AllianceRecord,
  AllianceTimelineEntry,
  AllianceViewerDto,
  BirthYearMonthFilter,
  CandidateProfileCardDto,
  MatchesResponseDto,
  MatchListItemDto,
  MatchPhotoDto,
  MatchSectionTab,
  MatchSortOption,
  MatchTabCountsDto,
} from "@/types/alliance";
import type { SeekerRecord, SeekerUploadedFile } from "@/types/seeker";
import type { ServerAuthorizationContext } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";
import type { VmvSeekerRecord } from "@/types/vmv-seeker";

const MAX_PRIVATE_COMMENT_LENGTH = 1000;

function createHttpError(message: string, status: number, code?: string): Error {
  const err = new Error(message) as Error & { status?: number; code?: string };
  err.status = status;
  if (code) err.code = code;
  return err;
}

function buildApiBasePath(unit: Pick<UnitRecord, "unitId" | "slug" | "isLegacyDefaultUnit">): string {
  if (unit.unitId === DEFAULT_LEGACY_UNIT_ID || unit.isLegacyDefaultUnit) {
    return "/api";
  }
  return `/api/units/${encodeURIComponent(unit.slug)}`;
}

function isOwnedByAccount(
  record: SeekerRecord,
  userId: string,
  email: string | null
): boolean {
  if (record.ownerUserId) {
    return record.ownerUserId === userId;
  }
  if (record.ownerEmail && email) {
    return record.ownerEmail.trim().toLowerCase() === email.trim().toLowerCase();
  }
  return false;
}

function isInUnit(record: SeekerRecord, unitId: string): boolean {
  if (record.unitId && record.unitId !== unitId) return false;
  return true;
}

function projectPhotos(
  record: SeekerRecord,
  unit: Pick<UnitRecord, "unitId" | "slug" | "isLegacyDefaultUnit">,
  audience: "owner" | "match"
): MatchPhotoDto[] {
  const apiBase = buildApiBasePath(unit);
  return [...(record.uploadedFiles || [])]
    // STRICT: Only validated images appear in Row 2 Photos. PDFs / source docs stay private!
    .filter((f) => isImageUpload(f.mimeType))
    .sort((a, b) => a.fileIndex - b.fileIndex)
    .map((f: SeekerUploadedFile) => ({
      fileId: f.fileId,
      originalFileName: f.originalFileName,
      mimeType: f.mimeType,
      previewUrl:
        audience === "owner"
          ? `${apiBase}/seekers/${encodeURIComponent(record.seekerUniqueId)}/files/${encodeURIComponent(f.fileId)}`
          : `${apiBase}/matches/photos/${encodeURIComponent(record.seekerUniqueId)}/${encodeURIComponent(f.fileId)}`,
    }));
}

function isHiddenBirthRowLabel(label: string): boolean {
  const norm = label.trim().toLowerCase();
  return (
    norm === "date of birth" ||
    norm === "birth time" ||
    norm === "date & time of birth" ||
    norm === "date and time of birth"
  );
}

function hasUsableContactDetails(record: SeekerRecord): boolean {
  const sections = normalizeBiodataSections(record.biodata);
  return sections.contactDetails.some(
    (c) => c.label.trim().length > 0 && c.value.trim().length > 0
  );
}

/**
 * Shared Profile View DTO projection for My Profile and all six Matches/Seeker sections.
 * Never exposes GitHub storage paths, internal upload reservations, or unauthorized contact details.
 */
export function toCandidateProfileCardDto(
  record: SeekerRecord,
  unit: Pick<UnitRecord, "unitId" | "slug" | "isLegacyDefaultUnit">,
  options: {
    audience: "owner" | "match";
    isPrimary?: boolean;
    contactDetailsVisible: boolean;
    hasLinkedAccount?: boolean;
    hasAvailableContactInfo?: boolean;
  }
): CandidateProfileCardDto {
  const sections = normalizeBiodataSections(record.biodata);
  const parsedYm = parseBirthYearMonth(record.dateOfBirth);

  const candidateDetails = sections.candidateDetails
    .filter(
      (d) =>
        d.label.trim() &&
        d.value.trim() &&
        !isProfileTypeEntry(d) &&
        !isGenderEntry(d) &&
        !isHiddenBirthRowLabel(d.label)
    )
    .map((d) => ({ id: d.id, label: d.label.trim(), value: d.value.trim() }));

  const familyDetails = sections.familyDetails
    .map((f, idx) => ({
      id: (f.id || "").trim() || `fam-${idx + 1}`,
      label: extractFamilyDetailLabel(f),
      value: extractFamilyDetailValue(f),
    }))
    .filter((f) => f.label && f.value);

  const contactDetails = options.contactDetailsVisible
    ? sections.contactDetails
        .filter((c) => c.label.trim() && c.value.trim())
        .map((c) => ({ id: c.id, label: c.label.trim(), value: c.value.trim() }))
    : [];

  const normalizedStatus = normalizeProfileStatus(record.status, {
    isPrivate: isPrivateSeekerProfile(record),
  });
  const cardStatus: CandidateProfileCardDto["status"] =
    normalizedStatus === "DRAFT" ? "NOT_VERIFIED" : normalizedStatus;

  return {
    profileId: record.seekerUniqueId,
    profileType: record.profileType,
    candidateIdentity: record.candidateIdentity,
    fullName: record.fullName,
    dateOfBirth: options.audience === "owner" ? record.dateOfBirth : parsedYm?.isoKey || "",
    ...(options.audience === "owner" ? { timeOfBirth: record.timeOfBirth } : {}),
    ...(options.audience === "owner"
      ? {
          formattedBirthDateTime: formatBirthDateTimeDisplay(
            record.dateOfBirth,
            record.timeOfBirth
          ),
        }
      : {}),
    birthYearMonthDisplay: formatBirthYearMonth(record.dateOfBirth),
    ...(formatFullBirthDate(record.dateOfBirth)
      ? { shareDateOfBirth: formatFullBirthDate(record.dateOfBirth) }
      : {}),
    birthYearMonthKey: parsedYm?.isoKey || "",
    status: cardStatus,
    ...(typeof options.isPrimary === "boolean" ? { isPrimary: options.isPrimary } : {}),
    ...(isPrivateSeekerProfile(record)
      ? { isPrivateProfile: true, visibility: "PRIVATE" as const }
      : { visibility: "PUBLIC" as const }),
    photos: projectPhotos(record, unit, options.audience),
    candidateDetails,
    employment: sections.employment.filter(
      (e) =>
        e.designation.trim() ||
        e.employer?.trim() ||
        e.location?.trim() ||
        e.duration?.trim()
    ),
    education: sections.education.filter(
      (e) =>
        e.qualification.trim() ||
        e.specialization?.trim() ||
        e.institution?.trim() ||
        e.graduationYear?.trim()
    ),
    familyDetails,
    contactDetails,
    contactDetailsVisible: options.contactDetailsVisible,
    ...(typeof options.hasLinkedAccount === "boolean"
      ? { hasLinkedAccount: options.hasLinkedAccount }
      : {}),
    ...(typeof options.hasAvailableContactInfo === "boolean"
      ? { hasAvailableContactInfo: options.hasAvailableContactInfo }
      : {}),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function makeTimelineEntry(params: {
  authorId: string;
  authorProfileId: string | null;
  visibility: "SHARED" | "PRIVATE";
  eventType: AllianceEventType;
  message: string;
  nowIso: string;
  metadata?: Record<string, string | number | boolean | null>;
}): AllianceTimelineEntry {
  return {
    entryId: generatePrefixedId(params.visibility === "SHARED" ? "evt" : "note"),
    authorId: params.authorId,
    authorProfileId: params.authorProfileId,
    visibility: params.visibility,
    eventType: params.eventType,
    message: params.message,
    ...(params.metadata ? { metadata: params.metadata } : {}),
    createdAt: params.nowIso,
  };
}

function createInitialAlliance(params: {
  allianceId: string;
  unitId: string;
  senderId: string;
  senderProfileId: string;
  receiverId: string;
  receiverProfileId: string;
  orientationInitialized: boolean;
  nowIso: string;
}): AllianceRecord {
  const pair = canonicalizeProfilePair(params.senderProfileId, params.receiverProfileId);
  return {
    allianceId: params.allianceId,
    unitId: params.unitId,
    pairKey: buildAlliancePairKey(pair[0], pair[1]),
    participantProfileIds: pair,
    participantUserIds: Array.from(new Set([params.senderId, params.receiverId])),
    orientationInitialized: params.orientationInitialized,
    senderId: params.senderId,
    receiverId: params.receiverId,
    senderProfileId: params.senderProfileId,
    receiverProfileId: params.receiverProfileId,
    interestState: "NONE",
    contactEnabled: false,
    contactEnabledAt: null,
    contacted: false,
    contactedAt: null,
    contactedByUserId: null,
    contactedByProfileId: null,
    interestSentAt: null,
    interestAcceptedAt: null,
    interestCancelledAt: null,
    senderState: {
      userId: params.senderId,
      profileId: params.senderProfileId,
      saved: false,
      savedAt: null,
      hidden: false,
      hiddenAt: null,
    },
    receiverState: {
      userId: params.receiverId,
      profileId: params.receiverProfileId,
      saved: false,
      savedAt: null,
      hidden: false,
      hiddenAt: null,
    },
    sharedEvents: [],
    privateEntries: [],
    createdAt: params.nowIso,
    updatedAt: params.nowIso,
  };
}

function createInitialUnlinkedStateRecord(params: {
  allianceId: string;
  unitId: string;
  viewerUserId: string;
  actorProfileId: string;
  targetProfileId: string;
  nowIso: string;
}): AllianceRecord {
  return {
    allianceId: params.allianceId,
    recordKind: "UNLINKED_TARGET_STATE",
    unitId: params.unitId,
    pairKey: `unlinked::${params.viewerUserId}::${params.targetProfileId}`,
    participantProfileIds: [params.actorProfileId, params.targetProfileId],
    participantUserIds: [params.viewerUserId],
    orientationInitialized: false,
    senderId: params.viewerUserId,
    receiverId: "",
    senderProfileId: params.actorProfileId,
    receiverProfileId: params.targetProfileId,
    interestState: "NONE",
    contactEnabled: false,
    contactEnabledAt: null,
    contacted: false,
    contactedAt: null,
    contactedByUserId: null,
    contactedByProfileId: null,
    interestSentAt: null,
    interestAcceptedAt: null,
    interestCancelledAt: null,
    senderState: {
      userId: params.viewerUserId,
      profileId: params.actorProfileId,
      saved: false,
      savedAt: null,
      hidden: false,
      hiddenAt: null,
    },
    receiverState: {
      userId: "",
      profileId: params.targetProfileId,
      saved: false,
      savedAt: null,
      hidden: false,
      hiddenAt: null,
    },
    sharedEvents: [],
    privateEntries: [],
    createdAt: params.nowIso,
    updatedAt: params.nowIso,
  };
}

function resolveParticipantRoleOrSwapIfUninitialized(
  existing: AllianceRecord,
  actorUserId: string,
  actorProfileId: string,
  swapForInterestInit: boolean
): { record: AllianceRecord; role: "sender" | "receiver" } {
  if (existing.senderId === actorUserId && existing.senderProfileId === actorProfileId) {
    return { record: existing, role: "sender" };
  }
  if (existing.receiverId === actorUserId && existing.receiverProfileId === actorProfileId) {
    if (swapForInterestInit && !existing.orientationInitialized) {
      // Lock the original initiating interest sender orientation while preserving
      // each participant's prior private save/hide state with that participant!
      const swapped: AllianceRecord = {
        ...existing,
        orientationInitialized: true,
        senderId: existing.receiverId,
        receiverId: existing.senderId,
        senderProfileId: existing.receiverProfileId,
        receiverProfileId: existing.senderProfileId,
        senderState: { ...existing.receiverState },
        receiverState: { ...existing.senderState },
      };
      return { record: swapped, role: "sender" };
    }
    return { record: existing, role: "receiver" };
  }

  throw createHttpError(
    "Forbidden: You do not participate in this Alliance with the specified profile.",
    403,
    "ALLIANCE_PARTICIPANT_MISMATCH"
  );
}

function matchesSearchQuery(
  profile: CandidateProfileCardDto,
  rawQuery: string
): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  if (profile.fullName.toLowerCase().includes(q)) return true;
  if (profile.profileId.toLowerCase().includes(q)) return true;
  if (profile.candidateIdentity.toLowerCase().includes(q)) return true;
  if ((profile.birthYearMonthDisplay || "").toLowerCase().includes(q)) return true;
  if (
    profile.candidateDetails.some(
      (d) => d.label.toLowerCase().includes(q) || d.value.toLowerCase().includes(q)
    )
  ) {
    return true;
  }
  if (
    profile.employment.some(
      (e) =>
        (e.designation || "").toLowerCase().includes(q) ||
        (e.employer || "").toLowerCase().includes(q) ||
        (e.location || "").toLowerCase().includes(q) ||
        (e.duration || "").toLowerCase().includes(q) ||
        (e.experienceYears || "").toLowerCase().includes(q)
    )
  ) {
    return true;
  }
  if (
    profile.familyDetails.some(
      (f) => f.label.toLowerCase().includes(q) || f.value.toLowerCase().includes(q)
    )
  ) {
    return true;
  }
  if (
    profile.education.some(
      (ed) =>
        (ed.qualification || "").toLowerCase().includes(q) ||
        (ed.specialization || "").toLowerCase().includes(q) ||
        (ed.institution || "").toLowerCase().includes(q) ||
        (ed.graduationYear || "").toLowerCase().includes(q)
    )
  ) {
    return true;
  }
  // Security invariant: only search contact details when authorized for this viewer
  if (
    profile.contactDetailsVisible &&
    profile.contactDetails.some(
      (c) => c.label.toLowerCase().includes(q) || c.value.toLowerCase().includes(q)
    )
  ) {
    return true;
  }
  return false;
}

export class AllianceService {
  private async resolveRegistrationForAccount(userId: string, unitId: string) {
    if (!isVmvSeekerPersistenceConfigured()) return null;
    try {
      return await getVmvSeekerStore().getSeekerByUserAndUnit(userId, unitId);
    } catch {
      return null;
    }
  }

  /**
   * Resolves all candidate profiles owned by the authenticated account in the unit,
   * guarantees a valid `primaryProfileId` whenever >= 1 eligible profile exists (persisting
   * safe replacements server-side via atomic CAS), and projects owner DTOs.
   */
  async getOwnProfilesWithPrimary(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord
  ): Promise<{
    profiles: CandidateProfileCardDto[];
    rawProfiles: SeekerRecord[];
    primaryProfileId: string | null;
    primaryProfile: CandidateProfileCardDto | null;
    defaultFilter: BirthYearMonthFilter | null;
  }> {
    if (!ctx.session.isValid || !ctx.userId) {
      throw createHttpError("Authentication required.", 401);
    }

    const seekerStore = getUnitDataPlane(unit).seekers;
    const rawList = await seekerStore.listSeekersByOwner(ctx.userId, ctx.user.email);
    // Exclude private user-only profiles and unreviewed Draft profiles from My Profile / primary matching context
    const ownedInUnit = rawList.filter(
      (r) =>
        isInUnit(r, unit.unitId) &&
        !r.isDeleted &&
        !isPrivateSeekerProfile(r) &&
        !isDraftSeekerProfile(r)
    );

    const registration = await this.resolveRegistrationForAccount(ctx.userId, unit.unitId);
    const storedPrimary = registration?.primaryProfileId ?? null;
    const { primaryProfileId, needsPersistenceSync } = resolveEffectivePrimaryProfileId(
      ownedInUnit,
      storedPrimary
    );

    if (
      needsPersistenceSync &&
      registration &&
      registration.status === "ACTIVE" &&
      isVmvSeekerPersistenceConfigured()
    ) {
      await getVmvSeekerStore()
        .setPrimaryProfileInUnitAtomic({
          seekerId: registration.seekerId,
          unitId: unit.unitId,
          yvUserId: ctx.userId,
          primaryProfileId,
          onlyIfCurrentMatches: storedPrimary,
          now: new Date(),
        })
        .catch(() => {});
    }

    const profiles = ownedInUnit.map((rec) =>
      toCandidateProfileCardDto(rec, unit, {
        audience: "owner",
        isPrimary: rec.seekerUniqueId === primaryProfileId,
        contactDetailsVisible: true,
      })
    );
    const primaryProfile =
      profiles.find((p) => p.profileId === primaryProfileId) ?? null;

    return {
      profiles,
      rawProfiles: ownedInUnit,
      primaryProfileId,
      primaryProfile,
      defaultFilter: deriveDefaultBirthFilter(primaryProfile),
    };
  }

  /**
   * Atomically designates one owned active candidate profile as the account's primary profile.
   * Never mutates any Alliance records or their candidate profile IDs.
   */
  async setPrimaryProfile(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    profileId: string,
    now: Date = new Date()
  ): Promise<{
    primaryProfileId: string;
    primaryProfile: CandidateProfileCardDto;
    defaultFilter: BirthYearMonthFilter | null;
  }> {
    if (!ctx.session.isValid || !ctx.userId) {
      throw createHttpError("Authentication required.", 401);
    }
    const cleanProfileId = (profileId || "").trim();
    if (!cleanProfileId) {
      throw createHttpError("profileId is required.", 400, "INVALID_PROFILE_ID");
    }

    const seekerStore = getUnitDataPlane(unit).seekers;
    const target = await seekerStore.getSeekerById(cleanProfileId);
    if (!target || !isInUnit(target, unit.unitId) || target.isDeleted || isPrivateSeekerProfile(target)) {
      throw createHttpError("Candidate profile not found.", 404, "PROFILE_NOT_FOUND");
    }

    if (!isOwnedByAccount(target, ctx.userId, ctx.user.email)) {
      throw createHttpError(
        "Forbidden: You can only designate a profile owned by your account as primary.",
        403,
        "PROFILE_OWNERSHIP_REQUIRED"
      );
    }

    if (!isEligiblePrimaryProfile(target)) {
      throw createHttpError(
        "Deleted or deactivated profiles cannot be designated as primary.",
        409,
        "PROFILE_NOT_ELIGIBLE_PRIMARY"
      );
    }

    // Bind ownerUserId if pre-created by admin for this verified email
    if (!target.ownerUserId && target.ownerEmail && ctx.user.email) {
      await seekerStore.claimOwnerUserId(
        target.seekerUniqueId,
        ctx.userId,
        ctx.user.email.trim().toLowerCase()
      );
    }

    const registration = await this.resolveRegistrationForAccount(ctx.userId, unit.unitId);
    if (!registration) {
      throw createHttpError(
        "Active Seeker registration required to persist primary profile designation.",
        403,
        "SEEKER_REGISTRATION_REQUIRED"
      );
    }

    const updateRes = await getVmvSeekerStore().setPrimaryProfileInUnitAtomic({
      seekerId: registration.seekerId,
      unitId: unit.unitId,
      yvUserId: ctx.userId,
      primaryProfileId: target.seekerUniqueId,
      now,
    });

    if (!updateRes.ok) {
      throw createHttpError(updateRes.message, updateRes.status, updateRes.code);
    }

    const primaryProfile = toCandidateProfileCardDto(target, unit, {
      audience: "owner",
      isPrimary: true,
      contactDetailsVisible: true,
    });

    return {
      primaryProfileId: target.seekerUniqueId,
      primaryProfile,
      defaultFilter: deriveDefaultBirthFilter(primaryProfile),
    };
  }

  /**
   * Lists candidate-profile matches for ONE of the five Matches sections using the
   * account's designated primary profile as the matching context.
   */
  async listMatches(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    options: {
      tab: MatchSectionTab;
      filter?: Partial<BirthYearMonthFilter> | null;
      search?: string;
      entryType?: "all" | "private" | "matches";
      linkage?: "all" | "linked" | "unlinked";
      sort?: MatchSortOption;
    }
  ): Promise<MatchesResponseDto> {
    if (!ctx.session.isValid || !ctx.userId) {
      throw createHttpError("Authentication required.", 401);
    }

    const appliedSort: MatchSortOption =
      options.sort === "latest_private_note" ? "latest_private_note" : "default";

    const getLatestPrivateNoteTs = (item: MatchListItemDto): number => {
      const entries = item.alliance?.myPrivateEntries || [];
      let latest = 0;
      for (const entry of entries) {
        if (
          entry.visibility !== "PRIVATE" ||
          (entry.eventType !== "PRIVATE_COMMENT" &&
            entry.eventType !== "ANONYMOUS_PRIVATE_COMMENT")
        ) {
          continue;
        }
        const createdMs = Date.parse(entry.createdAt) || 0;
        const editedRaw = entry.metadata?.editedAt;
        const editedMs = typeof editedRaw === "string" ? Date.parse(editedRaw) || 0 : 0;
        const ts = Math.max(createdMs, editedMs);
        if (ts > latest) latest = ts;
      }
      return latest;
    };

    const applySort = (sourceItems: MatchListItemDto[]): MatchListItemDto[] => {
      if (appliedSort !== "latest_private_note") return sourceItems;
      const indexed = sourceItems.map((item, idx) => ({
        item,
        idx,
        noteTs: getLatestPrivateNoteTs(item),
      }));
      if (!indexed.some((x) => x.noteTs > 0)) {
        return sourceItems;
      }
      indexed.sort((a, b) => {
        if (a.noteTs > 0 && b.noteTs > 0) {
          return b.noteTs - a.noteTs || a.idx - b.idx;
        }
        if (a.noteTs > 0) return -1;
        if (b.noteTs > 0) return 1;
        return a.idx - b.idx;
      });
      return indexed.map((x) => x.item);
    };

    const own = await this.getOwnProfilesWithPrimary(ctx, unit);
    const defaultFilter = own.defaultFilter;
    const filterValidation = validateBirthYearMonthFilter(options.filter, defaultFilter);
    const appliedFilter = filterValidation.normalized;

    const emptyCounts: MatchTabCountsDto = {
      open: 0,
      received: 0,
      contacted: 0,
      sent: 0,
      saved: 0,
      hidden: 0,
    };

    const dataPlane = getUnitDataPlane(unit);

    // Load the authenticated author's strictly PRIVATE_PROFILE_BY_USER records so they
    // appear inside Saved Profiles (and ONLY inside the author's Saved Profiles tab)
    // even if the user has not yet created a public primary profile!
    const allOwnIncludingPrivate = await dataPlane.seekers.listSeekersByOwner(
      ctx.userId,
      ctx.user.email
    );
    const authorPrivateRecords = allOwnIncludingPrivate.filter(
      (r) =>
        isInUnit(r, unit.unitId) &&
        !r.isDeleted &&
        isPrivateSeekerProfile(r) &&
        r.ownerUserId === ctx.userId
    );
    const authorPrivateItems: MatchListItemDto[] = [];
    const authorHiddenPrivateItems: MatchListItemDto[] = [];
    for (const priv of authorPrivateRecords) {
      if (!matchesBirthYearMonthFilter(priv.dateOfBirth, appliedFilter)) continue;
      const privAllianceId = buildPrivateProfileAllianceId(
        unit.unitId,
        ctx.userId,
        priv.seekerUniqueId
      );
      const privAllianceRaw = await dataPlane.alliances.getAllianceById(privAllianceId);
      const privAllianceDto = privAllianceRaw
        ? toAllianceViewerDto(privAllianceRaw, ctx.userId, priv.seekerUniqueId)
        : null;
      const privDto = toCandidateProfileCardDto(priv, unit, {
        audience: "owner",
        isPrimary: false,
        contactDetailsVisible: true,
      });

      // Hidden private profiles appear strictly in the owner's Hidden Profiles section
      if (privAllianceRaw?.senderState?.hidden) {
        authorHiddenPrivateItems.push({
          profile: privDto,
          alliance: privAllianceDto,
          isPrivateProfile: true,
        });
        continue;
      }

      // If the owner explicitly removed this private profile from Saved Profiles,
      // omit it from Saved while preserving the underlying candidate record, biodata, photos, and docs.
      if (privAllianceRaw && !privAllianceRaw.senderState.saved) {
        continue;
      }

      authorPrivateItems.push({
        profile: privDto,
        alliance: privAllianceDto,
        isPrivateProfile: true,
      });
    }
    const sortByUpdatedDesc = (a: MatchListItemDto, b: MatchListItemDto) =>
      (Date.parse(b.alliance?.updatedAt || b.profile.updatedAt) || 0) -
      (Date.parse(a.alliance?.updatedAt || a.profile.updatedAt) || 0);
    authorPrivateItems.sort(sortByUpdatedDesc);
    authorHiddenPrivateItems.sort(sortByUpdatedDesc);

    const searchQuery = (options.search || "").trim();
    const entryType = options.entryType || "all";
    const linkage = options.linkage || "all";

    const filterTabItems = (sourceItems: MatchListItemDto[]): MatchListItemDto[] => {
      return sourceItems.filter((item) => {
        if (options.tab === "hidden" && options.filter?.mode === "range") {
          if (!matchesBirthYearMonthFilter(item.profile.dateOfBirth, appliedFilter)) {
            return false;
          }
        }
        if (
          (options.tab === "saved" || options.tab === "hidden") &&
          entryType === "private" &&
          !item.isPrivateProfile
        ) {
          return false;
        }
        if (
          (options.tab === "saved" || options.tab === "hidden") &&
          entryType === "matches" &&
          item.isPrivateProfile
        ) {
          return false;
        }
        if (options.tab === "contacted" && linkage === "linked" && !item.profile.hasLinkedAccount) {
          return false;
        }
        if (options.tab === "contacted" && linkage === "unlinked" && item.profile.hasLinkedAccount) {
          return false;
        }
        if (searchQuery && !matchesSearchQuery(item.profile, searchQuery)) {
          return false;
        }
        return true;
      });
    };

    if (!own.primaryProfile || !own.primaryProfileId) {
      const baseItems =
        options.tab === "saved"
          ? authorPrivateItems
          : options.tab === "hidden"
            ? authorHiddenPrivateItems
            : [];
      return {
        tab: options.tab,
        primaryProfile: null,
        allOwnProfilesCount: own.profiles.length,
        defaultFilter: null,
        appliedFilter,
        appliedSort,
        items: applySort(filterTabItems(baseItems)),
        counts: {
          ...emptyCounts,
          saved: authorPrivateItems.length,
          hidden: authorHiddenPrivateItems.length,
        },
        ...(!filterValidation.valid && filterValidation.error
          ? { filterError: filterValidation.error }
          : {}),
      };
    }

    const primaryProfileId = own.primaryProfileId;
    const primaryType = own.primaryProfile.profileType;
    const oppositeType = primaryType === "BRIDE" ? "GROOM" : "BRIDE";
    const ownProfileIdSet = new Set(own.rawProfiles.map((r) => r.seekerUniqueId));

    const [allCandidatesRaw, alliancesForPrimary, alliancesForUser, activeSeekersInUnit] =
      await Promise.all([
        dataPlane.seekers.listSeekers(),
        dataPlane.alliances.listAlliancesForProfile(primaryProfileId),
        dataPlane.alliances.listAlliancesForUser(ctx.userId),
        isVmvSeekerPersistenceConfigured()
          ? getVmvSeekerStore()
              .listSeekersByUnit(unit.unitId, { status: "ACTIVE" })
              .catch(() => [] as VmvSeekerRecord[])
          : Promise.resolve([] as VmvSeekerRecord[]),
      ]);

    const activeRegByUserId = new Map<string, VmvSeekerRecord>();
    for (const reg of activeSeekersInUnit) {
      if (reg.unitId === unit.unitId && reg.status === "ACTIVE" && reg.yvUserId) {
        activeRegByUserId.set(reg.yvUserId.trim().toLowerCase(), reg);
      }
    }

    const candidateById = new Map<string, SeekerRecord>();
    for (const rec of allCandidatesRaw) {
      if (
        !isInUnit(rec, unit.unitId) ||
        rec.isDeleted ||
        rec.status === "IGNORED" ||
        isDraftSeekerProfile(rec) ||
        isPrivateSeekerProfile(rec)
      ) {
        continue;
      }
      candidateById.set(rec.seekerUniqueId, rec);
    }

    const allianceByOtherProfileId = new Map<string, AllianceRecord>();
    for (const al of alliancesForPrimary) {
      if (al.unitId !== unit.unitId) continue;
      if (isPrivateProfileAlliance(al) || isUnlinkedTargetAlliance(al)) continue;
      if (!isUserParticipantInAlliance(al, ctx.userId)) continue;
      const otherProfileId =
        al.senderProfileId === primaryProfileId
          ? al.receiverProfileId
          : al.senderProfileId;
      allianceByOtherProfileId.set(otherProfileId, al);
    }
    // Include viewer-private UNLINKED_TARGET_STATE records (survives primary-profile switches!)
    for (const al of alliancesForUser) {
      if (al.unitId !== unit.unitId) continue;
      if (!isUnlinkedTargetAlliance(al)) continue;
      if (al.senderId !== ctx.userId) continue;
      const targetId = al.receiverProfileId;
      if (targetId && !allianceByOtherProfileId.has(targetId)) {
        allianceByOtherProfileId.set(targetId, al);
      }
    }

    const openItems: MatchListItemDto[] = [];
    const receivedItems: MatchListItemDto[] = [];
    const contactedItems: MatchListItemDto[] = [];
    const sentItems: MatchListItemDto[] = [];
    const savedItems: MatchListItemDto[] = [];
    const hiddenItems: MatchListItemDto[] = [];

    for (const candidate of candidateById.values()) {
      // Never show the account's own candidate profiles as external matches!
      if (ownProfileIdSet.has(candidate.seekerUniqueId)) continue;
      if (isOwnedByAccount(candidate, ctx.userId, ctx.user.email)) continue;

      // Strictly verify account linkage from server-side identity & active vmv_seekers record.
      // Email alone is NEVER proof of account linkage.
      const ownerUid = candidate.ownerUserId?.trim();
      const hasLinkedAccount = Boolean(
        ownerUid && activeRegByUserId.has(ownerUid.toLowerCase())
      );
      const hasAvailableContactInfo = hasUsableContactDetails(candidate);

      const rawAlliance = allianceByOtherProfileId.get(candidate.seekerUniqueId) ?? null;
      const viewerAlliance: AllianceViewerDto | null = rawAlliance
        ? toAllianceViewerDto(rawAlliance, ctx.userId, primaryProfileId)
        : null;

      // Contact visibility:
      // - Linked candidate: strictly gated until interest ACCEPTED (contactEnabled) or contacted.
      // - Unlinked candidate: revealed only once the viewer initiates Contact (no premature leak).
      const contactVisible = hasLinkedAccount
        ? Boolean(
            viewerAlliance &&
              (viewerAlliance.contactEnabled || viewerAlliance.contacted)
          )
        : Boolean(viewerAlliance && viewerAlliance.contacted);

      const profileDto = toCandidateProfileCardDto(candidate, unit, {
        audience: "match",
        contactDetailsVisible: contactVisible,
        hasLinkedAccount,
        hasAvailableContactInfo,
      });

      // Private Hide unilaterally suppresses this candidate from ALL other lists,
      // and surfaces it in the viewer's dedicated Hidden Profiles section regardless
      // of the active birth filter so the user can always locate & Unhide it.
      if (viewerAlliance?.myHidden) {
        hiddenItems.push({ profile: profileDto, alliance: viewerAlliance });
        continue;
      }

      // Apply birth year/month filter uniformly across Open, Received, Sent, Contacted, and Saved
      if (!matchesBirthYearMonthFilter(candidate.dateOfBirth, appliedFilter)) {
        continue;
      }

      // Saved Matches (private to the acting participant)
      if (viewerAlliance?.mySaved) {
        savedItems.push({ profile: profileDto, alliance: viewerAlliance });
      }

      // Contacted
      if (viewerAlliance?.contacted) {
        contactedItems.push({ profile: profileDto, alliance: viewerAlliance });
        continue;
      }

      // Received Interest (linked incoming interest SENT or ACCEPTED awaiting contact)
      if (
        hasLinkedAccount &&
        viewerAlliance &&
        !isUnlinkedTargetAlliance(rawAlliance) &&
        viewerAlliance.role === "receiver" &&
        (viewerAlliance.interestState === "SENT" ||
          viewerAlliance.interestState === "ACCEPTED")
      ) {
        receivedItems.push({ profile: profileDto, alliance: viewerAlliance });
        continue;
      }

      // Sent Interest (linked outgoing interest SENT or ACCEPTED awaiting contact)
      if (
        hasLinkedAccount &&
        viewerAlliance &&
        !isUnlinkedTargetAlliance(rawAlliance) &&
        viewerAlliance.role === "sender" &&
        (viewerAlliance.interestState === "SENT" ||
          viewerAlliance.interestState === "ACCEPTED")
      ) {
        sentItems.push({ profile: profileDto, alliance: viewerAlliance });
        continue;
      }

      // Open Profiles: eligible opposite-profile-type candidates without active interest
      if (candidate.profileType === oppositeType) {
        openItems.push({ profile: profileDto, alliance: viewerAlliance });
      }
    }

    const byName = (a: MatchListItemDto, b: MatchListItemDto) =>
      a.profile.fullName.localeCompare(b.profile.fullName);
    const byUpdatedDesc = (a: MatchListItemDto, b: MatchListItemDto) =>
      (Date.parse(b.alliance?.updatedAt || b.profile.updatedAt) || 0) -
      (Date.parse(a.alliance?.updatedAt || a.profile.updatedAt) || 0);

    openItems.sort(byName);
    receivedItems.sort(byUpdatedDesc);
    sentItems.sort(byUpdatedDesc);
    savedItems.sort(byUpdatedDesc);
    contactedItems.sort(byUpdatedDesc);
    hiddenItems.sort(byUpdatedDesc);

    const combinedSavedItems = [...authorPrivateItems, ...savedItems];
    const combinedHiddenItems = [...authorHiddenPrivateItems, ...hiddenItems];

    const bucketMap: Record<MatchSectionTab, MatchListItemDto[]> = {
      open: openItems,
      received: receivedItems,
      contacted: contactedItems,
      sent: sentItems,
      saved: combinedSavedItems,
      hidden: combinedHiddenItems,
    };

    return {
      tab: options.tab,
      primaryProfile: own.primaryProfile,
      allOwnProfilesCount: own.profiles.length,
      defaultFilter,
      appliedFilter,
      appliedSort,
      items: applySort(filterTabItems(bucketMap[options.tab])),
      counts: {
        open: openItems.length,
        received: receivedItems.length,
        contacted: contactedItems.length,
        sent: sentItems.length,
        saved: combinedSavedItems.length,
        hidden: combinedHiddenItems.length,
      },
      ...(!filterValidation.valid && filterValidation.error
        ? { filterError: filterValidation.error }
        : {}),
    };
  }

  /**
   * Server-verified account linkage check.
   *
   * Strictly distinguishes between:
   *  1. Candidate profile existing
   *  2. Candidate profile having an assigned email address (NEVER sufficient!)
   *  3. Candidate profile linked to a verified Yet Vast Auth `ownerUserId`
   *  4. That `ownerUserId` having an ACTIVE `vmv_seekers` registration in this exact unit
   */
  private async resolveVerifiedTargetLinkage(
    target: SeekerRecord,
    unitId: string
  ): Promise<{ linked: true; yvUserId: string } | { linked: false; yvUserId: null }> {
    const ownerUid = target.ownerUserId?.trim();
    if (!ownerUid) {
      return { linked: false, yvUserId: null };
    }
    if (!isVmvSeekerPersistenceConfigured()) {
      return { linked: false, yvUserId: null };
    }
    try {
      const reg = await getVmvSeekerStore().getSeekerByUserAndUnit(ownerUid, unitId);
      if (reg && reg.unitId === unitId && reg.status === "ACTIVE" && reg.yvUserId) {
        return { linked: true, yvUserId: reg.yvUserId };
      }
      return { linked: false, yvUserId: null };
    } catch {
      return { linked: false, yvUserId: null };
    }
  }

  /**
   * Executes a validated, atomic Alliance state-machine mutation.
   * Never trusts client-supplied `senderId` / `receiverId`. Verifies ownership of
   * `actorProfileId`, eligibility of `targetProfileId`, and participant identity server-side.
   */
  async performAction(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    params: {
      action: AllianceActionType;
      actorProfileId: string;
      targetProfileId: string;
      now?: Date;
    }
  ): Promise<{
    alliance: AllianceViewerDto;
    targetProfile: CandidateProfileCardDto;
  }> {
    if (!ctx.session.isValid || !ctx.userId) {
      throw createHttpError("Authentication required.", 401);
    }

    const actorProfileId = (params.actorProfileId || "").trim();
    const targetProfileId = (params.targetProfileId || "").trim();
    if (!actorProfileId || !targetProfileId) {
      throw createHttpError(
        "actorProfileId and targetProfileId are required.",
        400,
        "INVALID_PROFILE_IDS"
      );
    }
    const dataPlane = getUnitDataPlane(unit);

    // Narrow owner-only UNSAVE / HIDE / UNHIDE for a user's own PRIVATE profile.
    // Updates only `senderState` on the PRIVATE_PROFILE alliance record —
    // NEVER deletes or modifies the underlying seeker record, status, visibility, biodata, photos, or docs.
    if (
      params.action === "UNSAVE" ||
      params.action === "HIDE" ||
      params.action === "UNHIDE"
    ) {
      const maybePrivateTarget = await dataPlane.seekers.getSeekerById(targetProfileId);
      if (
        maybePrivateTarget &&
        isInUnit(maybePrivateTarget, unit.unitId) &&
        !maybePrivateTarget.isDeleted &&
        isPrivateSeekerProfile(maybePrivateTarget)
      ) {
        if (maybePrivateTarget.ownerUserId !== ctx.userId) {
          throw createHttpError(
            "Target candidate profile not found.",
            404,
            "TARGET_PROFILE_NOT_FOUND"
          );
        }
        const privAllianceId = buildPrivateProfileAllianceId(
          unit.unitId,
          ctx.userId,
          targetProfileId
        );
        const nowIso = (params.now ?? new Date()).toISOString();
        const savedPriv = await dataPlane.alliances.upsertAllianceAtomic<{ deduplicated?: boolean }>({
          allianceId: privAllianceId,
          unitId: unit.unitId,
          profileIdA: targetProfileId,
          profileIdB: targetProfileId,
          mutate: (existing) => {
            const base: AllianceRecord = existing ?? {
              allianceId: privAllianceId,
              recordKind: "PRIVATE_PROFILE",
              unitId: unit.unitId,
              pairKey: `private::${targetProfileId}`,
              participantProfileIds: [targetProfileId],
              participantUserIds: [ctx.userId],
              orientationInitialized: false,
              senderId: ctx.userId,
              receiverId: "",
              senderProfileId: targetProfileId,
              receiverProfileId: "",
              interestState: "NONE",
              contactEnabled: false,
              contactEnabledAt: null,
              contacted: false,
              contactedAt: null,
              contactedByUserId: null,
              contactedByProfileId: null,
              interestSentAt: null,
              interestAcceptedAt: null,
              interestCancelledAt: null,
              senderState: {
                userId: ctx.userId,
                profileId: targetProfileId,
                saved: true,
                savedAt: nowIso,
                hidden: false,
                hiddenAt: null,
              },
              receiverState: {
                userId: "",
                profileId: "",
                saved: false,
                savedAt: null,
                hidden: false,
                hiddenAt: null,
              },
              sharedEvents: [],
              privateEntries: [],
              createdAt: nowIso,
              updatedAt: nowIso,
            };

            if (params.action === "UNSAVE") {
              if (!base.senderState.saved) {
                return { alliance: base, result: { deduplicated: true } };
              }
              return {
                alliance: {
                  ...base,
                  senderState: { ...base.senderState, saved: false, savedAt: null },
                  privateEntries: [
                    makeTimelineEntry({
                      authorId: ctx.userId,
                      authorProfileId: targetProfileId,
                      visibility: "PRIVATE",
                      eventType: "PROFILE_UNSAVED",
                      message: "Removed private profile from Saved Profiles.",
                      nowIso,
                    }),
                    ...(base.privateEntries || []),
                  ],
                  updatedAt: nowIso,
                },
                result: { deduplicated: false },
              };
            }

            if (params.action === "HIDE") {
              if (base.senderState.hidden) {
                return { alliance: base, result: { deduplicated: true } };
              }
              return {
                alliance: {
                  ...base,
                  senderState: { ...base.senderState, hidden: true, hiddenAt: nowIso },
                  privateEntries: [
                    makeTimelineEntry({
                      authorId: ctx.userId,
                      authorProfileId: targetProfileId,
                      visibility: "PRIVATE",
                      eventType: "PROFILE_HIDDEN",
                      message: "Hidden private profile from Saved Profiles.",
                      nowIso,
                    }),
                    ...(base.privateEntries || []),
                  ],
                  updatedAt: nowIso,
                },
                result: { deduplicated: false },
              };
            }

            // UNHIDE: restore back to Saved Profiles
            if (!base.senderState.hidden) {
              return { alliance: base, result: { deduplicated: true } };
            }
            return {
              alliance: {
                ...base,
                senderState: {
                  ...base.senderState,
                  hidden: false,
                  hiddenAt: null,
                  saved: true,
                  savedAt: base.senderState.savedAt || nowIso,
                },
                privateEntries: [
                  makeTimelineEntry({
                    authorId: ctx.userId,
                    authorProfileId: targetProfileId,
                    visibility: "PRIVATE",
                    eventType: "PROFILE_UNHIDDEN",
                    message: "Restored private profile to Saved Profiles.",
                    nowIso,
                  }),
                  ...(base.privateEntries || []),
                ],
                updatedAt: nowIso,
              },
              result: { deduplicated: false },
            };
          },
        });
        const privViewer = toAllianceViewerDto(savedPriv.alliance, ctx.userId, targetProfileId);
        if (!privViewer) {
          throw createHttpError(
            "Unable to project saved private profile state.",
            500,
            "PRIVATE_ALLIANCE_PROJECTION_FAILED"
          );
        }
        const privCard = toCandidateProfileCardDto(maybePrivateTarget, unit, {
          audience: "owner",
          isPrimary: false,
          contactDetailsVisible: true,
        });
        return {
          alliance: privViewer,
          targetProfile: privCard,
          ...(savedPriv.result?.deduplicated ? { deduplicated: true } : {}),
        };
      }
    }

    if (actorProfileId === targetProfileId) {
      throw createHttpError(
        "Cannot create an Alliance between a profile and itself.",
        400,
        "SELF_ALLIANCE_FORBIDDEN"
      );
    }

    const [actorProfile, targetProfile] = await Promise.all([
      dataPlane.seekers.getSeekerById(actorProfileId),
      dataPlane.seekers.getSeekerById(targetProfileId),
    ]);

    if (!actorProfile || !isInUnit(actorProfile, unit.unitId) || actorProfile.isDeleted) {
      throw createHttpError("Actor candidate profile not found.", 404, "ACTOR_PROFILE_NOT_FOUND");
    }
    if (isPrivateSeekerProfile(actorProfile)) {
      throw createHttpError(
        "Private profiles cannot participate in external matching or pair alliances.",
        400,
        "PRIVATE_PROFILE_MATCH_FORBIDDEN"
      );
    }
    if (isDraftSeekerProfile(actorProfile)) {
      throw createHttpError(
        "Draft profiles must be reviewed and saved before participating in matching.",
        400,
        "DRAFT_PROFILE_MATCH_FORBIDDEN"
      );
    }
    if (!isOwnedByAccount(actorProfile, ctx.userId, ctx.user.email)) {
      throw createHttpError(
        "Forbidden: You do not own the acting candidate profile.",
        403,
        "ACTOR_PROFILE_OWNERSHIP_DENIED"
      );
    }
    if (actorProfile.status === "IGNORED") {
      throw createHttpError(
        "Deactivated profiles cannot participate in Alliance actions.",
        409,
        "ACTOR_PROFILE_INACTIVE"
      );
    }

    if (
      !targetProfile ||
      !isInUnit(targetProfile, unit.unitId) ||
      targetProfile.isDeleted ||
      isDraftSeekerProfile(targetProfile) ||
      isPrivateSeekerProfile(targetProfile)
    ) {
      throw createHttpError("Target candidate profile not found.", 404, "TARGET_PROFILE_NOT_FOUND");
    }
    if (isOwnedByAccount(targetProfile, ctx.userId, ctx.user.email)) {
      throw createHttpError(
        "Cannot perform match actions against your own account's candidate profile.",
        400,
        "OWN_PROFILE_MATCH_FORBIDDEN"
      );
    }
    if (targetProfile.status === "IGNORED") {
      throw createHttpError(
        "Target candidate profile is no longer active.",
        409,
        "TARGET_PROFILE_INACTIVE"
      );
    }

    const linkage = await this.resolveVerifiedTargetLinkage(targetProfile, unit.unitId);
    const hasAvailableContactInfo = hasUsableContactDetails(targetProfile);

    // Non-negotiable server-side account-linkage enforcement:
    // Unlinked candidate profiles can NEVER send or receive interests.
    // They remain saveable, hideable, unhideable, and contactable (only when authorized
    // contact info actually exists) via viewer-private UNLINKED_TARGET_STATE records with
    // NO fabricated receiverId and NO fake interest events.
    if (!linkage.linked) {
      if (
        params.action === "SEND_INTEREST" ||
        params.action === "ACCEPT_INTEREST" ||
        params.action === "CANCEL_INTEREST"
      ) {
        throw createHttpError(
          "This candidate profile is not linked to a verified active Seeker account and cannot receive or send interests.",
          409,
          "TARGET_ACCOUNT_UNLINKED"
        );
      }

      if (params.action === "CONTACT" && !hasAvailableContactInfo) {
        throw createHttpError(
          "No contact information is available for this profile.",
          409,
          "NO_CONTACT_INFO_AVAILABLE"
        );
      }

      const unlinkedAllianceId = buildUnlinkedTargetAllianceId(
        unit.unitId,
        ctx.userId,
        targetProfileId
      );
      const nowIso = (params.now ?? new Date()).toISOString();

      const outcome = await dataPlane.alliances.upsertAllianceAtomic({
        allianceId: unlinkedAllianceId,
        unitId: unit.unitId,
        profileIdA: actorProfileId,
        profileIdB: targetProfileId,
        mutate: (existing) => {
          const base =
            existing ??
            createInitialUnlinkedStateRecord({
              allianceId: unlinkedAllianceId,
              unitId: unit.unitId,
              viewerUserId: ctx.userId,
              actorProfileId,
              targetProfileId,
              nowIso,
            });
          if (base.senderId !== ctx.userId || base.unitId !== unit.unitId) {
            throw createHttpError("Forbidden: Relationship ownership mismatch.", 403);
          }

          const next: AllianceRecord = {
            ...base,
            senderState: { ...base.senderState },
            receiverState: { ...base.receiverState },
            sharedEvents: [],
            privateEntries: [...base.privateEntries],
            updatedAt: nowIso,
          };

          switch (params.action) {
            case "SAVE": {
              if (next.senderState.saved) return { alliance: existing ?? next };
              next.senderState.saved = true;
              next.senderState.savedAt = nowIso;
              next.privateEntries.push(
                makeTimelineEntry({
                  authorId: ctx.userId,
                  authorProfileId: actorProfileId,
                  visibility: "PRIVATE",
                  eventType: "PROFILE_SAVED",
                  message: "Saved this profile.",
                  nowIso,
                })
              );
              return { alliance: next };
            }
            case "UNSAVE": {
              if (!next.senderState.saved) return { alliance: existing ?? next };
              next.senderState.saved = false;
              next.senderState.savedAt = null;
              next.privateEntries.push(
                makeTimelineEntry({
                  authorId: ctx.userId,
                  authorProfileId: actorProfileId,
                  visibility: "PRIVATE",
                  eventType: "PROFILE_UNSAVED",
                  message: "Removed this profile from Saved Profiles.",
                  nowIso,
                })
              );
              return { alliance: next };
            }
            case "HIDE": {
              if (next.senderState.hidden) return { alliance: existing ?? next };
              next.senderState.hidden = true;
              next.senderState.hiddenAt = nowIso;
              next.privateEntries.push(
                makeTimelineEntry({
                  authorId: ctx.userId,
                  authorProfileId: actorProfileId,
                  visibility: "PRIVATE",
                  eventType: "PROFILE_HIDDEN",
                  message: "Hid this profile from your match lists.",
                  nowIso,
                })
              );
              return { alliance: next };
            }
            case "UNHIDE": {
              if (!next.senderState.hidden) return { alliance: existing ?? next };
              next.senderState.hidden = false;
              next.senderState.hiddenAt = null;
              next.privateEntries.push(
                makeTimelineEntry({
                  authorId: ctx.userId,
                  authorProfileId: actorProfileId,
                  visibility: "PRIVATE",
                  eventType: "PROFILE_UNHIDDEN",
                  message: "Restored this profile to your match lists.",
                  nowIso,
                })
              );
              return { alliance: next };
            }
            case "CONTACT": {
              if (next.contacted) return { alliance: existing ?? next };
              next.contactEnabled = true;
              next.contactEnabledAt = next.contactEnabledAt || nowIso;
              next.contacted = true;
              next.contactedAt = nowIso;
              next.contactedByUserId = ctx.userId;
              next.contactedByProfileId = actorProfileId;
              next.privateEntries.push(
                makeTimelineEntry({
                  authorId: ctx.userId,
                  authorProfileId: actorProfileId,
                  visibility: "PRIVATE",
                  eventType: "CONTACTED",
                  message: `Contact details viewed / contact recorded for ${targetProfile.fullName}.`,
                  nowIso,
                })
              );
              return { alliance: next };
            }
            default: {
              throw createHttpError("Unsupported action for unlinked profile.", 400);
            }
          }
        },
      });

      const dto = toAllianceViewerDto(outcome.alliance, ctx.userId, actorProfileId) ?? {
        allianceId: outcome.alliance.allianceId,
        recordKind: "UNLINKED_TARGET_STATE" as const,
        unitId: outcome.alliance.unitId,
        orientationInitialized: false,
        role: "sender" as const,
        interestState: "NONE" as const,
        contactEnabled: outcome.alliance.contactEnabled,
        contactEnabledAt: outcome.alliance.contactEnabledAt,
        contacted: outcome.alliance.contacted,
        contactedAt: outcome.alliance.contactedAt,
        interestSentAt: null,
        interestAcceptedAt: null,
        interestCancelledAt: null,
        mySaved: outcome.alliance.senderState.saved,
        mySavedAt: outcome.alliance.senderState.savedAt,
        myHidden: outcome.alliance.senderState.hidden,
        myHiddenAt: outcome.alliance.senderState.hiddenAt,
        sharedEvents: [],
        myPrivateEntries: projectPrivateEntriesForAuthor(outcome.alliance, ctx.userId),
        updatedAt: outcome.alliance.updatedAt,
      };

      return {
        alliance: dto,
        targetProfile: toCandidateProfileCardDto(targetProfile, unit, {
          audience: "match",
          contactDetailsVisible: Boolean(dto.contacted),
          hasLinkedAccount: false,
          hasAvailableContactInfo,
        }),
      };
    }

    const targetOwnerUserId = linkage.yvUserId;
    if (targetOwnerUserId === ctx.userId) {
      throw createHttpError(
        "Cannot perform match actions against your own account's candidate profile.",
        400,
        "OWN_PROFILE_MATCH_FORBIDDEN"
      );
    }

    // For initiating interest, strictly require opposite profile types
    if (
      params.action === "SEND_INTEREST" &&
      actorProfile.profileType === targetProfile.profileType
    ) {
      throw createHttpError(
        "Interest can only be sent to an opposite profile type.",
        400,
        "PROFILE_TYPE_MISMATCH"
      );
    }

    const allianceId = buildDeterministicAllianceId(
      unit.unitId,
      actorProfileId,
      targetProfileId
    );
    const nowIso = (params.now ?? new Date()).toISOString();

    const outcome = await dataPlane.alliances.upsertAllianceAtomic({
      allianceId,
      unitId: unit.unitId,
      profileIdA: actorProfileId,
      profileIdB: targetProfileId,
      mutate: (existing) => {
        const base =
          existing ??
          createInitialAlliance({
            allianceId,
            unitId: unit.unitId,
            senderId: ctx.userId,
            senderProfileId: actorProfileId,
            receiverId: targetOwnerUserId,
            receiverProfileId: targetProfileId,
            orientationInitialized: params.action === "SEND_INTEREST",
            nowIso,
          });

        const swapNeeded = params.action === "SEND_INTEREST";
        const { record, role } = resolveParticipantRoleOrSwapIfUninitialized(
          base,
          ctx.userId,
          actorProfileId,
          swapNeeded
        );

        const next: AllianceRecord = {
          ...record,
          senderState: { ...record.senderState },
          receiverState: { ...record.receiverState },
          sharedEvents: [...record.sharedEvents],
          privateEntries: [...record.privateEntries],
          updatedAt: nowIso,
        };
        const myState = role === "sender" ? next.senderState : next.receiverState;

        switch (params.action) {
          case "SEND_INTEREST": {
            if (next.interestState === "ACCEPTED") {
              throw createHttpError(
                "Interest has already been accepted for this pair.",
                409,
                "INTEREST_ALREADY_ACCEPTED"
              );
            }
            if (next.interestState === "SENT") {
              if (role === "sender") {
                // Idempotent retry by sender
                return { alliance: existing ? existing : next };
              }
              throw createHttpError(
                "Interest was already received from this profile. Accept it instead.",
                409,
                "INTEREST_ALREADY_RECEIVED"
              );
            }
            // NONE or CANCELLED -> SENT (preserves original orientation once locked!)
            if (next.orientationInitialized && role !== "sender") {
              throw createHttpError(
                "Cannot re-initiate interest from the receiving side of an existing relationship.",
                409,
                "ORIENTATION_LOCKED"
              );
            }
            next.orientationInitialized = true;
            next.interestState = "SENT";
            next.interestSentAt = nowIso;
            next.sharedEvents.push(
              makeTimelineEntry({
                authorId: ctx.userId,
                authorProfileId: actorProfileId,
                visibility: "SHARED",
                eventType: "INTEREST_SENT",
                message: `${actorProfile.fullName} sent interest to ${targetProfile.fullName}.`,
                nowIso,
              })
            );
            return { alliance: next };
          }

          case "ACCEPT_INTEREST": {
            if (role !== "receiver") {
              throw createHttpError(
                "Only the receiving participant can accept interest.",
                403,
                "ACCEPT_RECEIVER_ONLY"
              );
            }
            if (next.interestState === "ACCEPTED") {
              // Idempotent repeat acceptance
              return { alliance: existing ?? next };
            }
            if (next.interestState !== "SENT") {
              throw createHttpError(
                "There is no pending interest to accept.",
                409,
                "NO_PENDING_INTEREST"
              );
            }
            next.interestState = "ACCEPTED";
            next.interestAcceptedAt = nowIso;
            next.contactEnabled = true;
            next.contactEnabledAt = next.contactEnabledAt || nowIso;
            next.sharedEvents.push(
              makeTimelineEntry({
                authorId: ctx.userId,
                authorProfileId: actorProfileId,
                visibility: "SHARED",
                eventType: "INTEREST_ACCEPTED",
                message: `${actorProfile.fullName} accepted interest from ${targetProfile.fullName}. Contact is now enabled.`,
                nowIso,
              })
            );
            return { alliance: next };
          }

          case "CANCEL_INTEREST": {
            if (role !== "sender") {
              throw createHttpError(
                "Only the initiating sender can cancel pending interest.",
                403,
                "CANCEL_SENDER_ONLY"
              );
            }
            if (next.interestState === "CANCELLED") {
              // Idempotent repeat cancellation
              return { alliance: existing ?? next };
            }
            if (next.interestState !== "SENT") {
              throw createHttpError(
                "Only pending sent interest can be cancelled.",
                409,
                "CANNOT_CANCEL_INTEREST"
              );
            }
            next.interestState = "CANCELLED";
            next.interestCancelledAt = nowIso;
            next.sharedEvents.push(
              makeTimelineEntry({
                authorId: ctx.userId,
                authorProfileId: actorProfileId,
                visibility: "SHARED",
                eventType: "INTEREST_CANCELLED",
                message: `${actorProfile.fullName} cancelled the pending interest.`,
                nowIso,
              })
            );
            return { alliance: next };
          }

          case "SAVE": {
            if (myState.saved) {
              return { alliance: existing ?? next };
            }
            myState.saved = true;
            myState.savedAt = nowIso;
            next.privateEntries.push(
              makeTimelineEntry({
                authorId: ctx.userId,
                authorProfileId: actorProfileId,
                visibility: "PRIVATE",
                eventType: "PROFILE_SAVED",
                message: "Saved this profile.",
                nowIso,
              })
            );
            return { alliance: next };
          }

          case "UNSAVE": {
            if (!myState.saved) {
              return { alliance: existing ?? next };
            }
            myState.saved = false;
            myState.savedAt = null;
            next.privateEntries.push(
              makeTimelineEntry({
                authorId: ctx.userId,
                authorProfileId: actorProfileId,
                visibility: "PRIVATE",
                eventType: "PROFILE_UNSAVED",
                message: "Removed this profile from Saved Matches.",
                nowIso,
              })
            );
            return { alliance: next };
          }

          case "HIDE": {
            if (myState.hidden) {
              return { alliance: existing ?? next };
            }
            myState.hidden = true;
            myState.hiddenAt = nowIso;
            next.privateEntries.push(
              makeTimelineEntry({
                authorId: ctx.userId,
                authorProfileId: actorProfileId,
                visibility: "PRIVATE",
                eventType: "PROFILE_HIDDEN",
                message: "Hid this profile from your match lists.",
                nowIso,
              })
            );
            return { alliance: next };
          }

          case "UNHIDE": {
            if (!myState.hidden) {
              return { alliance: existing ?? next };
            }
            myState.hidden = false;
            myState.hiddenAt = null;
            next.privateEntries.push(
              makeTimelineEntry({
                authorId: ctx.userId,
                authorProfileId: actorProfileId,
                visibility: "PRIVATE",
                eventType: "PROFILE_UNHIDDEN",
                message: "Restored this profile to your match lists.",
                nowIso,
              })
            );
            return { alliance: next };
          }

          case "CONTACT": {
            if (next.contacted) {
              // Idempotent: once Contacted, no duplicate mutation or event!
              return { alliance: existing ?? next };
            }
            if (!next.contactEnabled && next.interestState !== "ACCEPTED") {
              throw createHttpError(
                "Contact is enabled once interest has been accepted.",
                409,
                "CONTACT_NOT_ENABLED"
              );
            }
            next.contactEnabled = true;
            next.contactEnabledAt = next.contactEnabledAt || nowIso;
            next.contacted = true;
            next.contactedAt = nowIso;
            next.contactedByUserId = ctx.userId;
            next.contactedByProfileId = actorProfileId;
            next.sharedEvents.push(
              makeTimelineEntry({
                authorId: ctx.userId,
                authorProfileId: actorProfileId,
                visibility: "SHARED",
                eventType: "CONTACT_INITIATED",
                message: `${actorProfile.fullName} initiated contact with ${targetProfile.fullName}.`,
                nowIso,
              })
            );
            next.sharedEvents.push(
              makeTimelineEntry({
                authorId: ctx.userId,
                authorProfileId: actorProfileId,
                visibility: "SHARED",
                eventType: "CONTACTED",
                message: "Status updated to Contacted.",
                nowIso,
              })
            );
            return { alliance: next };
          }

          default: {
            throw createHttpError("Unsupported Alliance action.", 400, "INVALID_ACTION");
          }
        }
      },
    });

    const viewerDto = toAllianceViewerDto(outcome.alliance, ctx.userId, actorProfileId);
    if (!viewerDto) {
      // Edge case: user unsaved/unhid a private-only record with no shared interaction left
      const fallbackRole =
        outcome.alliance.senderId === ctx.userId ? "sender" : "receiver";
      const myState =
        fallbackRole === "sender"
          ? outcome.alliance.senderState
          : outcome.alliance.receiverState;
      return {
        alliance: {
          allianceId: outcome.alliance.allianceId,
          unitId: outcome.alliance.unitId,
          orientationInitialized: outcome.alliance.orientationInitialized,
          role: fallbackRole,
          interestState: outcome.alliance.interestState,
          contactEnabled: outcome.alliance.contactEnabled,
          contactEnabledAt: outcome.alliance.contactEnabledAt,
          contacted: outcome.alliance.contacted,
          contactedAt: outcome.alliance.contactedAt,
          interestSentAt: outcome.alliance.interestSentAt,
          interestAcceptedAt: outcome.alliance.interestAcceptedAt,
          interestCancelledAt: outcome.alliance.interestCancelledAt,
          mySaved: myState.saved,
          mySavedAt: myState.savedAt,
          myHidden: myState.hidden,
          myHiddenAt: myState.hiddenAt,
          sharedEvents: projectSharedEvents(outcome.alliance),
          myPrivateEntries: projectPrivateEntriesForAuthor(outcome.alliance, ctx.userId),
          updatedAt: outcome.alliance.updatedAt,
        },
        targetProfile: toCandidateProfileCardDto(targetProfile, unit, {
          audience: "match",
          contactDetailsVisible: false,
          hasLinkedAccount: true,
          hasAvailableContactInfo,
        }),
      };
    }

    return {
      alliance: viewerDto,
      targetProfile: toCandidateProfileCardDto(targetProfile, unit, {
        audience: "match",
        contactDetailsVisible: Boolean(
          viewerDto.contactEnabled || viewerDto.contacted
        ),
        hasLinkedAccount: true,
        hasAvailableContactInfo,
      }),
    };
  }

  private async getAuthorizedAllianceForParticipant(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    allianceId: string
  ): Promise<AllianceRecord> {
    if (!ctx.session.isValid || !ctx.userId) {
      throw createHttpError("Authentication required.", 401);
    }
    const cleanId = (allianceId || "").trim();
    if (!cleanId) {
      throw createHttpError("allianceId is required.", 400);
    }
    const record = await getUnitDataPlane(unit).alliances.getAllianceById(cleanId);
    if (!record || record.unitId !== unit.unitId) {
      throw createHttpError("Alliance record not found.", 404);
    }
    if (!isUserParticipantInAlliance(record, ctx.userId)) {
      throw createHttpError(
        "Forbidden: You are not a participant in this Alliance.",
        403,
        "ALLIANCE_ACCESS_DENIED"
      );
    }
    return record;
  }

  /**
   * Returns ONLY `SHARED` system events for an authorized participant.
   */
  async getSharedEvents(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    allianceId: string
  ): Promise<{ allianceId: string; events: AllianceTimelineEntry[] }> {
    const record = await this.getAuthorizedAllianceForParticipant(ctx, unit, allianceId);
    if (isPrivateProfileAlliance(record) || isUnlinkedTargetAlliance(record)) {
      throw createHttpError("Alliance record not found.", 404);
    }
    // Do not leak a private-only Alliance created solely by the opposite participant
    const dto = toAllianceViewerDto(record, ctx.userId);
    if (!dto) {
      throw createHttpError("Alliance record not found.", 404);
    }
    return {
      allianceId: record.allianceId,
      events: dto.sharedEvents,
    };
  }

  /**
   * Returns ONLY private entries authored by the authenticated caller (`authorId === ctx.userId`).
   * The opposite participant's private comments are NEVER loaded into the response payload.
   */
  async getPrivateComments(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    allianceId: string
  ): Promise<{ allianceId: string; comments: AllianceTimelineEntry[] }> {
    const record = await this.getAuthorizedAllianceForParticipant(ctx, unit, allianceId);
    const dto = toAllianceViewerDto(record, ctx.userId);
    if (!dto) {
      throw createHttpError("Alliance record not found.", 404);
    }
    return {
      allianceId: record.allianceId,
      comments: dto.myPrivateEntries,
    };
  }

  /**
   * Appends a strictly author-private comment to an existing Alliance record and
   * automatically saves the profile for the caller (without duplicates or touching
   * the opposite participant's state).
   * Visible exclusively to `ctx.userId`.
   */
  async addPrivateComment(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    allianceId: string,
    rawMessage: string,
    now: Date = new Date()
  ): Promise<{
    allianceId: string;
    alliance: AllianceViewerDto;
    comment: AllianceTimelineEntry;
    comments: AllianceTimelineEntry[];
    autoSaved: boolean;
  }> {
    if (!ctx.session.isValid || !ctx.userId) {
      throw createHttpError("Authentication required.", 401);
    }
    const cleanMessage = typeof rawMessage === "string" ? rawMessage.trim() : "";
    if (!cleanMessage) {
      throw createHttpError("Comment text cannot be empty.", 400, "EMPTY_COMMENT");
    }
    if (cleanMessage.length > MAX_PRIVATE_COMMENT_LENGTH) {
      throw createHttpError(
        `Comment must be ${MAX_PRIVATE_COMMENT_LENGTH} characters or fewer.`,
        400,
        "COMMENT_TOO_LONG"
      );
    }

    const nowIso = now.toISOString();
    const updatedOutcome = await getUnitDataPlane(unit).alliances.updateAllianceByIdAtomic({
      allianceId: allianceId.trim(),
      mutate: (existing) => {
        if (existing.unitId !== unit.unitId) {
          throw createHttpError("Alliance record not found.", 404);
        }
        if (!isUserParticipantInAlliance(existing, ctx.userId)) {
          throw createHttpError(
            "Forbidden: You are not a participant in this Alliance.",
            403,
            "ALLIANCE_ACCESS_DENIED"
          );
        }
        const viewerDto = toAllianceViewerDto(existing, ctx.userId);
        if (!viewerDto) {
          throw createHttpError("Alliance record not found.", 404);
        }

        const isSingleOwnerRecord =
          isPrivateProfileAlliance(existing) || isUnlinkedTargetAlliance(existing);
        const isSender = isSingleOwnerRecord || existing.senderId === ctx.userId;
        const nextSenderState = { ...existing.senderState };
        const nextReceiverState = { ...existing.receiverState };
        const myState = isSender ? nextSenderState : nextReceiverState;

        const authorProfileId = isSender
          ? existing.senderProfileId
          : existing.receiverProfileId;

        const newEntries: AllianceTimelineEntry[] = [];
        let autoSaved = false;
        if (!myState.saved) {
          myState.saved = true;
          myState.savedAt = myState.savedAt || nowIso;
          autoSaved = true;
          newEntries.push(
            makeTimelineEntry({
              authorId: ctx.userId,
              authorProfileId,
              visibility: "PRIVATE",
              eventType: "PROFILE_SAVED",
              message: "Automatically saved this profile when adding a private note.",
              nowIso,
            })
          );
        }

        const comment = makeTimelineEntry({
          authorId: ctx.userId,
          authorProfileId,
          visibility: "PRIVATE",
          eventType: "PRIVATE_COMMENT",
          message: cleanMessage,
          nowIso,
        });
        newEntries.push(comment);

        const next: AllianceRecord = {
          ...existing,
          senderState: nextSenderState,
          receiverState: nextReceiverState,
          privateEntries: [...existing.privateEntries, ...newEntries],
          updatedAt: nowIso,
        };
        return { alliance: next, result: { comment, autoSaved } };
      },
    });

    if (!updatedOutcome || !updatedOutcome.result) {
      throw createHttpError("Alliance record not found.", 404);
    }

    const dto = toAllianceViewerDto(updatedOutcome.alliance, ctx.userId);
    if (!dto) {
      throw createHttpError("Alliance record not found.", 404);
    }

    return {
      allianceId: updatedOutcome.alliance.allianceId,
      alliance: dto,
      comment: updatedOutcome.result.comment,
      comments: projectPrivateEntriesForAuthor(updatedOutcome.alliance, ctx.userId),
      autoSaved: updatedOutcome.result.autoSaved,
    };
  }

  /**
   * Saves a strictly author-private note directly against any authorized profile
   * (used by shared profile views where an Alliance record may not exist yet).
   * Automatically adds the profile to the caller's Saved Profiles without duplicates
   * and without exposing the note or saved state to the profile owner or other users.
   */
  async addPrivateNoteForProfile(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    rawProfileId: string,
    rawMessage: string,
    now: Date = new Date()
  ): Promise<{
    allianceId: string;
    alliance: AllianceViewerDto;
    comment: AllianceTimelineEntry;
    comments: AllianceTimelineEntry[];
    autoSaved: boolean;
  }> {
    if (!ctx.session.isValid || !ctx.userId) {
      throw createHttpError("Authentication required.", 401);
    }
    const cleanProfileId = (rawProfileId || "").trim();
    if (!cleanProfileId) {
      throw createHttpError("profileId is required.", 400, "INVALID_PROFILE_ID");
    }
    const cleanMessage = typeof rawMessage === "string" ? rawMessage.trim() : "";
    if (!cleanMessage) {
      throw createHttpError("Comment text cannot be empty.", 400, "EMPTY_COMMENT");
    }
    if (cleanMessage.length > MAX_PRIVATE_COMMENT_LENGTH) {
      throw createHttpError(
        `Comment must be ${MAX_PRIVATE_COMMENT_LENGTH} characters or fewer.`,
        400,
        "COMMENT_TOO_LONG"
      );
    }

    const dataPlane = getUnitDataPlane(unit);
    const nowIso = now.toISOString();
    const isAdminHere =
      ctx.platformRole === "VMV_ADMIN" ||
      (ctx.platformRole === "UNIT_ADMIN" && ctx.assignedUnitIds.includes(unit.unitId));

    if (ctx.platformRole === "UNIT_ADMIN" && !ctx.assignedUnitIds.includes(unit.unitId)) {
      throw createHttpError("Forbidden: Cross-unit access denied.", 403);
    }

    const seeker = await dataPlane.seekers.getSeekerById(cleanProfileId);
    let mode: "private_self" | "pair" | "viewer_private" = "viewer_private";
    let actorProfileId = cleanProfileId;
    let targetOwnerUserId = "";

    if (seeker) {
      if (seeker.isDeleted || (seeker.unitId && seeker.unitId !== unit.unitId)) {
        throw createHttpError("Profile not found.", 404);
      }

      if (isPrivateSeekerProfile(seeker)) {
        if (!seeker.ownerUserId || seeker.ownerUserId !== ctx.userId) {
          throw createHttpError("Profile not found.", 404);
        }
        mode = "private_self";
      } else {
        const isOwner = isOwnedByAccount(seeker, ctx.userId, ctx.user.email);
        if (!isOwner && !isAdminHere) {
          if (seeker.status === "IGNORED" || isDraftSeekerProfile(seeker)) {
            throw createHttpError("Profile not found.", 404);
          }
          const own = await this.getOwnProfilesWithPrimary(ctx, unit);
          const isOppositeToPrimary = Boolean(
            own.primaryProfile && own.primaryProfile.profileType !== seeker.profileType
          );
          let hasExistingAlliance = false;
          if (own.primaryProfileId) {
            const pairAl = await dataPlane.alliances
              .getAllianceByProfilePair(unit.unitId, own.primaryProfileId, seeker.seekerUniqueId)
              .catch(() => null);
            if (pairAl && isUserParticipantInAlliance(pairAl, ctx.userId)) {
              const dto = toAllianceViewerDto(pairAl, ctx.userId, own.primaryProfileId);
              if (dto) hasExistingAlliance = true;
            }
            if (!hasExistingAlliance) {
              const unlId = buildUnlinkedTargetAllianceId(
                unit.unitId,
                ctx.userId,
                seeker.seekerUniqueId
              );
              const unlAl = await dataPlane.alliances.getAllianceById(unlId).catch(() => null);
              if (unlAl && unlAl.unitId === unit.unitId && unlAl.senderId === ctx.userId) {
                hasExistingAlliance = true;
              }
            }
          }
          if (!isOppositeToPrimary && !hasExistingAlliance) {
            throw createHttpError("Forbidden: You are not authorized to add notes to this profile.", 403);
          }

          const linkage = await this.resolveVerifiedTargetLinkage(seeker, unit.unitId);
          if (own.primaryProfileId && linkage.linked && linkage.yvUserId !== ctx.userId) {
            mode = "pair";
            actorProfileId = own.primaryProfileId;
            targetOwnerUserId = linkage.yvUserId;
          }
        }
      }
    } else {
      const legacy = await dataPlane.profiles.getProfileById(cleanProfileId);
      if (!legacy || legacy.isDeleted || legacy.isTestProfile) {
        throw createHttpError("Profile not found.", 404);
      }
      const isLegacyOwner = Boolean(legacy.createdByUserId && legacy.createdByUserId === ctx.userId);
      if (legacy.status !== "VERIFIED" && !isLegacyOwner && !isAdminHere) {
        throw createHttpError("Forbidden: You are not authorized to add notes to this profile.", 403);
      }
      mode = "viewer_private";
    }

    const allianceId =
      mode === "private_self"
        ? buildPrivateProfileAllianceId(unit.unitId, ctx.userId, cleanProfileId)
        : mode === "pair"
          ? buildDeterministicAllianceId(unit.unitId, actorProfileId, cleanProfileId)
          : buildUnlinkedTargetAllianceId(unit.unitId, ctx.userId, cleanProfileId);

    const outcome = await dataPlane.alliances.upsertAllianceAtomic({
      allianceId,
      unitId: unit.unitId,
      profileIdA: mode === "pair" ? actorProfileId : cleanProfileId,
      profileIdB: cleanProfileId,
      mutate: (existing) => {
        let base: AllianceRecord;
        if (existing) {
          base = existing;
        } else if (mode === "private_self") {
          base = {
            allianceId,
            recordKind: "PRIVATE_PROFILE",
            unitId: unit.unitId,
            pairKey: `private::${cleanProfileId}`,
            participantProfileIds: [cleanProfileId],
            participantUserIds: [ctx.userId],
            orientationInitialized: false,
            senderId: ctx.userId,
            receiverId: "",
            senderProfileId: cleanProfileId,
            receiverProfileId: "",
            interestState: "NONE",
            contactEnabled: false,
            contactEnabledAt: null,
            contacted: false,
            contactedAt: null,
            contactedByUserId: null,
            contactedByProfileId: null,
            interestSentAt: null,
            interestAcceptedAt: null,
            interestCancelledAt: null,
            senderState: {
              userId: ctx.userId,
              profileId: cleanProfileId,
              saved: false,
              savedAt: null,
              hidden: false,
              hiddenAt: null,
            },
            receiverState: {
              userId: "",
              profileId: "",
              saved: false,
              savedAt: null,
              hidden: false,
              hiddenAt: null,
            },
            sharedEvents: [],
            privateEntries: [],
            createdAt: nowIso,
            updatedAt: nowIso,
          };
        } else if (mode === "pair") {
          base = createInitialAlliance({
            allianceId,
            unitId: unit.unitId,
            senderId: ctx.userId,
            senderProfileId: actorProfileId,
            receiverId: targetOwnerUserId,
            receiverProfileId: cleanProfileId,
            orientationInitialized: false,
            nowIso,
          });
        } else {
          base = createInitialUnlinkedStateRecord({
            allianceId,
            unitId: unit.unitId,
            viewerUserId: ctx.userId,
            actorProfileId: cleanProfileId,
            targetProfileId: cleanProfileId,
            nowIso,
          });
        }

        if (base.unitId !== unit.unitId) {
          throw createHttpError("Profile not found.", 404);
        }
        if (mode !== "pair" && base.senderId !== ctx.userId) {
          throw createHttpError("Forbidden: Relationship ownership mismatch.", 403);
        }

        const isSender =
          mode !== "pair"
            ? true
            : resolveParticipantRoleOrSwapIfUninitialized(
                base,
                ctx.userId,
                actorProfileId,
                false
              ).role === "sender";

        const nextSenderState = { ...base.senderState };
        const nextReceiverState = { ...base.receiverState };
        const myState = isSender ? nextSenderState : nextReceiverState;

        const newEntries: AllianceTimelineEntry[] = [];
        let autoSaved = false;
        if (!myState.saved) {
          myState.saved = true;
          myState.savedAt = myState.savedAt || nowIso;
          autoSaved = true;
          newEntries.push(
            makeTimelineEntry({
              authorId: ctx.userId,
              authorProfileId: isSender ? base.senderProfileId : base.receiverProfileId,
              visibility: "PRIVATE",
              eventType: "PROFILE_SAVED",
              message: "Automatically saved this profile when adding a private note.",
              nowIso,
            })
          );
        }

        const comment = makeTimelineEntry({
          authorId: ctx.userId,
          authorProfileId: isSender ? base.senderProfileId : base.receiverProfileId,
          visibility: "PRIVATE",
          eventType: "PRIVATE_COMMENT",
          message: cleanMessage,
          nowIso,
        });
        newEntries.push(comment);

        const next: AllianceRecord = {
          ...base,
          senderState: nextSenderState,
          receiverState: nextReceiverState,
          privateEntries: [...base.privateEntries, ...newEntries],
          updatedAt: nowIso,
        };
        return { alliance: next, result: { comment, autoSaved } };
      },
    });

    if (!outcome.result) {
      throw createHttpError("Unable to save private note.", 500);
    }

    const dto = toAllianceViewerDto(
      outcome.alliance,
      ctx.userId,
      mode === "pair" ? actorProfileId : undefined
    );
    if (!dto) {
      throw createHttpError("Unable to project saved private note state.", 500);
    }

    return {
      allianceId: outcome.alliance.allianceId,
      alliance: dto,
      comment: outcome.result.comment,
      comments: projectPrivateEntriesForAuthor(outcome.alliance, ctx.userId),
      autoSaved: outcome.result.autoSaved,
    };
  }

  /**
   * Edits an existing author-private comment (`PRIVATE_COMMENT`). Strictly enforces
   * `authorId === ctx.userId` so neither another Seeker nor UnitAdmin can edit it.
   */
  async updatePrivateComment(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    allianceId: string,
    entryId: string,
    rawMessage: string
  ): Promise<{
    allianceId: string;
    comment: AllianceTimelineEntry;
    comments: AllianceTimelineEntry[];
  }> {
    if (!ctx.session.isValid || !ctx.userId) {
      throw createHttpError("Authentication required.", 401);
    }
    const cleanMessage = typeof rawMessage === "string" ? rawMessage.trim() : "";
    if (!cleanMessage) {
      throw createHttpError("Comment text cannot be empty.", 400, "EMPTY_COMMENT");
    }
    if (cleanMessage.length > MAX_PRIVATE_COMMENT_LENGTH) {
      throw createHttpError(
        `Comment must be ${MAX_PRIVATE_COMMENT_LENGTH} characters or fewer.`,
        400,
        "COMMENT_TOO_LONG"
      );
    }

    const nowIso = new Date().toISOString();
    const updatedOutcome = await getUnitDataPlane(unit).alliances.updateAllianceByIdAtomic({
      allianceId: allianceId.trim(),
      mutate: (existing) => {
        if (existing.unitId !== unit.unitId) {
          throw createHttpError("Alliance record not found.", 404);
        }
        if (!isUserParticipantInAlliance(existing, ctx.userId)) {
          throw createHttpError("Forbidden: You are not a participant in this Alliance.", 403);
        }
        const idx = existing.privateEntries.findIndex(
          (e) =>
            e.entryId === entryId &&
            e.visibility === "PRIVATE" &&
            e.eventType === "PRIVATE_COMMENT" &&
            e.authorId === ctx.userId
        );
        if (idx === -1) {
          throw createHttpError("Private comment not found.", 404);
        }
        const nextEntries = [...existing.privateEntries];
        const edited: AllianceTimelineEntry = {
          ...nextEntries[idx]!,
          message: cleanMessage,
          metadata: { ...(nextEntries[idx]!.metadata || {}), editedAt: nowIso },
        };
        nextEntries[idx] = edited;
        return {
          alliance: { ...existing, privateEntries: nextEntries, updatedAt: nowIso },
          result: edited,
        };
      },
    });
    if (!updatedOutcome || !updatedOutcome.result) {
      throw createHttpError("Private comment not found.", 404);
    }
    return {
      allianceId: updatedOutcome.alliance.allianceId,
      comment: updatedOutcome.result,
      comments: projectPrivateEntriesForAuthor(updatedOutcome.alliance, ctx.userId),
    };
  }

  /**
   * Deletes an existing author-private comment (`PRIVATE_COMMENT`). Strictly enforces
   * `authorId === ctx.userId`.
   */
  async deletePrivateComment(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    allianceId: string,
    entryId: string
  ): Promise<{
    allianceId: string;
    deleted: true;
    comments: AllianceTimelineEntry[];
  }> {
    if (!ctx.session.isValid || !ctx.userId) {
      throw createHttpError("Authentication required.", 401);
    }

    const nowIso = new Date().toISOString();
    const updatedOutcome = await getUnitDataPlane(unit).alliances.updateAllianceByIdAtomic({
      allianceId: allianceId.trim(),
      mutate: (existing) => {
        if (existing.unitId !== unit.unitId) {
          throw createHttpError("Alliance record not found.", 404);
        }
        if (!isUserParticipantInAlliance(existing, ctx.userId)) {
          throw createHttpError("Forbidden: You are not a participant in this Alliance.", 403);
        }
        const found = existing.privateEntries.some(
          (e) =>
            e.entryId === entryId &&
            e.visibility === "PRIVATE" &&
            (e.eventType === "PRIVATE_COMMENT" ||
              e.eventType === "ANONYMOUS_PRIVATE_COMMENT") &&
            e.authorId === ctx.userId
        );
        if (!found) {
          throw createHttpError("Private comment not found.", 404);
        }
        const nextEntries = existing.privateEntries.filter((e) => e.entryId !== entryId);
        return {
          alliance: { ...existing, privateEntries: nextEntries, updatedAt: nowIso },
        };
      },
    });
    if (!updatedOutcome) {
      throw createHttpError("Alliance record not found.", 404);
    }
    return {
      allianceId: updatedOutcome.alliance.allianceId,
      deleted: true,
      comments: projectPrivateEntriesForAuthor(updatedOutcome.alliance, ctx.userId),
    };
  }

  /**
   * Authorizes read-only streaming of validated IMAGE photos (NEVER PDFs or source documents)
   * for eligible external match profiles inside the same unit.
   */
  async getMatchPhotoContent(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    candidateProfileId: string,
    fileId: string,
    options?: { requestOrigin?: string; fetchImpl?: typeof fetch }
  ): Promise<{ buffer: Buffer; contentType: string; originalFileName: string }> {
    if (!ctx.session.isValid || !ctx.userId) {
      throw createHttpError("Authentication required.", 401);
    }
    const dataPlane = getUnitDataPlane(unit);
    const candidate = await dataPlane.seekers.getSeekerById(candidateProfileId);
    if (!candidate || !isInUnit(candidate, unit.unitId) || candidate.isDeleted) {
      throw createHttpError("Candidate profile not found.", 404);
    }

    // Private profiles: strictly ONLY the verified author may read photos (never UnitAdmin or other Seekers)
    if (isPrivateSeekerProfile(candidate)) {
      if (!candidate.ownerUserId || candidate.ownerUserId !== ctx.userId) {
        throw createHttpError("Candidate profile not found.", 404);
      }
    }

    const isOwner = isOwnedByAccount(candidate, ctx.userId, ctx.user.email);
    if (!isOwner) {
      if (candidate.status === "IGNORED" || isDraftSeekerProfile(candidate)) {
        throw createHttpError("Candidate profile not found.", 404);
      }
      const own = await this.getOwnProfilesWithPrimary(ctx, unit);
      const isOppositeToPrimary = Boolean(
        own.primaryProfile && own.primaryProfile.profileType !== candidate.profileType
      );
      let isAllianceParticipant = false;
      if (own.primaryProfileId) {
        const al = await dataPlane.alliances.getAllianceByProfilePair(
          unit.unitId,
          own.primaryProfileId,
          candidate.seekerUniqueId
        );
        if (al && isUserParticipantInAlliance(al, ctx.userId)) {
          const dto = toAllianceViewerDto(al, ctx.userId, own.primaryProfileId);
          if (dto) {
            isAllianceParticipant = true;
          }
        }
        if (!isAllianceParticipant) {
          const unlId = buildUnlinkedTargetAllianceId(
            unit.unitId,
            ctx.userId,
            candidate.seekerUniqueId
          );
          const unlAl = await dataPlane.alliances.getAllianceById(unlId);
          if (unlAl && unlAl.unitId === unit.unitId && unlAl.senderId === ctx.userId) {
            const dto = toAllianceViewerDto(unlAl, ctx.userId, own.primaryProfileId);
            if (dto) {
              isAllianceParticipant = true;
            }
          }
        }
      }
      if (!isOppositeToPrimary && !isAllianceParticipant) {
        throw createHttpError(
          "Forbidden: You are not authorized to view photos for this profile.",
          403
        );
      }
    }

    const matchFile = (candidate.uploadedFiles || []).find((f) => f.fileId === fileId);
    if (!matchFile) {
      throw createHttpError("Photo not found.", 404);
    }
    if (!isImageUpload(matchFile.mimeType)) {
      throw createHttpError(
        "Forbidden: Source documents and PDFs are strictly private and cannot be viewed via match photos.",
        403
      );
    }
    const expectedSeekerId = candidate.storageSeekerId || matchFile.seekerId;
    if (
      matchFile.unitId !== unit.unitId ||
      matchFile.candidateProfileId !== candidate.seekerUniqueId ||
      !isPathWithinUnitBoundary(matchFile.githubPath, unit) ||
      !isPathWithinSeekerFolder(matchFile.githubPath, expectedSeekerId, unit)
    ) {
      throw createHttpError("Forbidden: Invalid photo association.", 403);
    }

    const content = await fetchGitHubFileContent(matchFile.githubPath, unit, {
      requestOrigin: options?.requestOrigin,
      fetchImpl: options?.fetchImpl,
    });
    if (!content) {
      throw createHttpError("Photo could not be found in central storage.", 404);
    }

    return {
      buffer: content.buffer,
      contentType: matchFile.mimeType,
      originalFileName: matchFile.originalFileName,
    };
  }
}

export const allianceService = new AllianceService();
