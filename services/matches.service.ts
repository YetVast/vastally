import { getUnitDataPlane, getVmvSeekerStore } from "@/lib/db";
import {
  buildPrivateProfileAllianceId,
  isPrivateProfileAlliance,
  isUnlinkedTargetAlliance,
  toAllianceViewerDto,
} from "@/lib/db/alliance-helpers";
import {
  ALL_BIRTH_DATES,
  matchesBirthYearMonthFilter,
  validateBirthYearMonthFilter,
} from "@/lib/seeker/match-filters";
import { MATCH_TABS } from "@/lib/seeker/match-tabs";
import { isSeekerOwner } from "@/lib/seeker/ownership";
import { isDraftSeekerProfile, isPrivateSeekerProfile } from "@/lib/seeker/profile";
import { hasUsableContactDetails, toCandidateProfileCardDto } from "@/lib/seeker/profile-card";
import { isInUnit, loadOwnProfiles } from "@/services/own-profiles.service";
import type {
  AllianceRecord,
  BirthYearMonthFilter,
  CandidateProfileCardDto,
  MatchesResponseDto,
  MatchListItemDto,
  MatchSectionTab,
  MatchSortOption,
  MatchTabCountsDto,
} from "@/types/alliance";
import type { SeekerRecord } from "@/types/seeker";
import type { ServerAuthorizationContext } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";

const DEFAULT_PAGE_SIZE = 50;

export interface MatchesQuery {
  tab: MatchSectionTab;
  filter?: Partial<BirthYearMonthFilter> | null;
  search?: string;
  entryType?: "all" | "private" | "matches";
  linkage?: "all" | "linked" | "unlinked";
  sort?: MatchSortOption;
  /** How many results to return; the answer says how many there are in total. */
  limit?: number;
}

function emptySections(): Record<MatchSectionTab, MatchListItemDto[]> {
  return { open: [], received: [], contacted: [], sent: [], saved: [], hidden: [] };
}

const lastChange = (item: MatchListItemDto) =>
  Date.parse(item.alliance?.updatedAt || item.profile.updatedAt) || 0;
const byLastChange = (a: MatchListItemDto, b: MatchListItemDto) => lastChange(b) - lastChange(a);
const byName = (a: MatchListItemDto, b: MatchListItemDto) =>
  a.profile.fullName.localeCompare(b.profile.fullName);

function latestNoteTime(item: MatchListItemDto): number {
  const times = (item.alliance?.myPrivateEntries ?? [])
    .filter((entry) => ["PRIVATE_COMMENT", "ANONYMOUS_PRIVATE_COMMENT"].includes(entry.eventType))
    .flatMap((entry) => [entry.createdAt, String(entry.metadata?.editedAt ?? "")])
    .map((time) => Date.parse(time) || 0);
  return Math.max(0, ...times);
}

/** Contact details are searched only when this viewer may see them. */
function matchesSearch(profile: CandidateProfileCardDto, query: string): boolean {
  const needle = query.toLowerCase();
  const texts = [
    profile.fullName,
    profile.profileId,
    profile.candidateIdentity,
    profile.birthYearMonthDisplay,
    ...[
      ...profile.candidateDetails,
      ...profile.familyDetails,
      ...(profile.contactDetailsVisible ? profile.contactDetails : []),
    ].flatMap((row) => [row.label, row.value]),
    ...profile.employment.flatMap((job) => [
      job.designation,
      job.employer,
      job.location,
      job.duration,
      job.experienceYears,
    ]),
    ...profile.education.flatMap((degree) => [
      degree.qualification,
      degree.specialization,
      degree.institution,
      degree.graduationYear,
    ]),
  ];
  return texts.some((value) => value?.toLowerCase().includes(needle));
}

/** The author's private profiles, which only ever appear among their saved or hidden ones. */
async function listOwnPrivateProfiles(
  ctx: ServerAuthorizationContext,
  unit: UnitRecord,
  profiles: SeekerRecord[],
  filter: BirthYearMonthFilter
) {
  const { alliances } = getUnitDataPlane(unit);
  const items = await Promise.all(
    profiles
      .filter((seeker) => matchesBirthYearMonthFilter(seeker.dateOfBirth, filter))
      .map(async (seeker) => {
        const profileId = seeker.seekerUniqueId;
        const record = await alliances.getAllianceById(
          buildPrivateProfileAllianceId(unit.unitId, ctx.userId, profileId)
        );
        return {
          isHidden: record?.senderState.hidden ?? false,
          isSaved: record?.senderState.saved ?? true,
          item: {
            profile: toCandidateProfileCardDto(seeker, unit, {
              audience: "owner",
              isPrimary: false,
              contactDetailsVisible: true,
            }),
            alliance: record && toAllianceViewerDto(record, ctx.userId, profileId),
            isPrivateProfile: true,
          },
        };
      })
  );
  const pick = (chosen: typeof items) => chosen.map(({ item }) => item).sort(byLastChange);
  return {
    saved: pick(items.filter((entry) => !entry.isHidden && entry.isSaved)),
    hidden: pick(items.filter((entry) => entry.isHidden)),
  };
}

/** The viewer's record with each other candidate; a shared one wins over an unlinked one. */
async function loadRecordsByCandidate(
  ctx: ServerAuthorizationContext,
  unit: UnitRecord,
  primaryId: string
): Promise<Map<string, AllianceRecord>> {
  const { alliances } = getUnitDataPlane(unit);
  const [forPrimary, forUser] = await Promise.all([
    alliances.listAlliancesForProfile(primaryId),
    alliances.listAlliancesForUser(ctx.userId),
  ]);
  const records = new Map<string, AllianceRecord>();
  // Unlinked records belong to the account, so they stay when it chooses another primary profile.
  for (const record of forUser) {
    if (
      record.unitId === unit.unitId &&
      isUnlinkedTargetAlliance(record) &&
      record.senderId === ctx.userId
    ) {
      records.set(record.receiverProfileId, record);
    }
  }
  for (const record of forPrimary) {
    if (
      record.unitId !== unit.unitId ||
      isUnlinkedTargetAlliance(record) ||
      isPrivateProfileAlliance(record) ||
      ![record.senderId, record.receiverId].includes(ctx.userId)
    ) {
      continue;
    }
    const isSender = record.senderProfileId === primaryId;
    records.set(isSender ? record.receiverProfileId : record.senderProfileId, record);
  }
  return records;
}

/** Sorts every other candidate of the bureau into the sections of the Matches page. */
async function sortCandidatesIntoSections(
  ctx: ServerAuthorizationContext,
  unit: UnitRecord,
  primary: SeekerRecord,
  filter: BirthYearMonthFilter
) {
  const primaryId = primary.seekerUniqueId;
  const [candidates, records, activeMembers] = await Promise.all([
    getUnitDataPlane(unit).seekers.listSeekers(),
    loadRecordsByCandidate(ctx, unit, primaryId),
    getVmvSeekerStore().listSeekersByUnit(unit.unitId, { status: "ACTIVE" }),
  ]);
  const activeMemberIds = new Set(activeMembers.map((member) => member.yvUserIdNormalized));
  const sections = emptySections();

  for (const candidate of candidates) {
    if (
      !isInUnit(candidate, unit) ||
      candidate.status === "IGNORED" ||
      isDraftSeekerProfile(candidate) ||
      isPrivateSeekerProfile(candidate) ||
      isSeekerOwner(candidate, ctx.user)
    ) {
      continue;
    }
    const ownerId = candidate.ownerUserId?.trim().toLowerCase();
    const hasLinkedAccount = Boolean(ownerId && activeMemberIds.has(ownerId));
    const record = records.get(candidate.seekerUniqueId);
    const alliance = record ? toAllianceViewerDto(record, ctx.userId, primaryId) : null;
    const item: MatchListItemDto = {
      profile: toCandidateProfileCardDto(candidate, unit, {
        audience: "match",
        contactDetailsVisible: alliance?.contactEnabled ?? false,
        hasLinkedAccount,
        hasAvailableContactInfo: hasUsableContactDetails(candidate),
      }),
      alliance,
    };

    // Hidden candidates stay findable whatever the birth filter, so they can be brought back.
    if (alliance?.myHidden) {
      sections.hidden.push(item);
      continue;
    }
    if (!matchesBirthYearMonthFilter(candidate.dateOfBirth, filter)) continue;
    if (alliance?.mySaved) sections.saved.push(item);

    const hasOpenInterest =
      hasLinkedAccount && (alliance?.interestState === "SENT" || alliance?.interestState === "ACCEPTED");
    if (alliance?.contacted) sections.contacted.push(item);
    else if (hasOpenInterest) {
      sections[alliance?.role === "receiver" ? "received" : "sent"].push(item);
    } else if (candidate.profileType !== primary.profileType) sections.open.push(item);
  }

  for (const tab of MATCH_TABS) sections[tab].sort(tab === "open" ? byName : byLastChange);
  return sections;
}

/** One section of the Matches page, seen from the account's primary candidate. */
export async function listMatches(
  ctx: ServerAuthorizationContext,
  unit: UnitRecord,
  query: MatchesQuery
): Promise<MatchesResponseDto> {
  const { tab, entryType = "all", linkage = "all", sort = "default" } = query;
  const own = await loadOwnProfiles(ctx, unit);
  const { primary } = own;
  const defaultFilter = primary ? ALL_BIRTH_DATES : null;
  const { normalized: filter, error: filterError } = validateBirthYearMonthFilter(
    query.filter,
    defaultFilter
  );

  const sections = primary
    ? await sortCandidatesIntoSections(ctx, unit, primary, filter)
    : emptySections();
  const ownPrivate = await listOwnPrivateProfiles(ctx, unit, own.privateProfiles, filter);
  sections.saved.unshift(...ownPrivate.saved);
  sections.hidden.unshift(...ownPrivate.hidden);

  const mixesPrivateProfiles = tab === "saved" || tab === "hidden";
  const search = query.search?.trim() ?? "";
  const items = sections[tab].filter(({ profile, isPrivateProfile }) => {
    if (tab === "hidden" && filter.mode === "range") {
      if (!matchesBirthYearMonthFilter(profile.dateOfBirth, filter)) return false;
    }
    if (mixesPrivateProfiles && entryType !== "all") {
      if ((entryType === "private") !== Boolean(isPrivateProfile)) return false;
    }
    if (tab === "contacted" && linkage !== "all") {
      if ((linkage === "linked") !== Boolean(profile.hasLinkedAccount)) return false;
    }
    return !search || matchesSearch(profile, search);
  });
  if (sort === "latest_private_note") {
    // Profiles without a note keep their order, after the others.
    items.sort((a, b) => latestNoteTime(b) - latestNoteTime(a));
  }

  const counts = Object.fromEntries(
    MATCH_TABS.map((name) => [name, sections[name].length])
  ) as unknown as MatchTabCountsDto;
  return {
    tab,
    primaryProfile:
      primary &&
      toCandidateProfileCardDto(primary, unit, {
        audience: "owner",
        isPrimary: true,
        contactDetailsVisible: true,
      }),
    allOwnProfilesCount: own.profiles.length,
    defaultFilter,
    appliedFilter: filter,
    appliedSort: sort,
    items: items.slice(0, Math.max(1, query.limit ?? DEFAULT_PAGE_SIZE)),
    totalItems: items.length,
    counts,
    ...(filterError ? { filterError } : {}),
  };
}

/** How many candidates each section of the Matches page holds. */
export async function countMatches(
  ctx: ServerAuthorizationContext,
  unit: UnitRecord
): Promise<MatchTabCountsDto> {
  const { counts } = await listMatches(ctx, unit, { tab: "open", filter: { mode: "default" } });
  return counts;
}
