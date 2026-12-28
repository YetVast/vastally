import { assertAdmin } from "@/lib/auth/rbac";
import { getUnitDataPlane } from "@/lib/db";
import { formatBirthDateTimeDisplay, formatBirthYearMonth } from "@/lib/seeker/match-filters";
import { isDraftSeekerProfile, isPrivateSeekerProfile } from "@/lib/seeker/profile";
import {
  findLegacyBirthDate,
  mapLegacyProfileToCardDto,
  toCandidateProfileCardDto,
} from "@/lib/seeker/profile-card";
import { normalizeModerationStatus } from "@/lib/seeker/status";
import { inferProfileTypeFromDetails } from "@/lib/seeker/terminology";
import { moderationService } from "@/services/moderation.service";
import { isInUnit } from "@/services/own-profiles.service";
import { seekerService } from "@/services/seeker.service";
import type { CandidateProfileCardDto } from "@/types/alliance";
import type { CreationSource, ProfileRecord, ProfileStatus } from "@/types/profile";
import type { SeekerRecord } from "@/types/seeker";
import type { VastSessionUser } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";

export interface UnifiedAdminProfileCounts {
  totalProfiles: number;
  pendingProfiles: number;
  verifiedProfiles: number;
  ignoredProfiles: number;
}

export interface UnifiedAdminProfileDto {
  profileId: string;
  sourceCollection: "seekers" | "profiles";
  profileName: string;
  profileType: "Bride" | "Groom" | "—";
  dateOfBirthDisplay: string;
  ownerDisplay: string;
  createdByLabel: "UnitAdmin" | "Seeker";
  status: ProfileStatus;
  createdAt: string;
  updatedAt: string;
  /** What the Profile View window shows, the same as for members. */
  cardDto: CandidateProfileCardDto;
  /** Only for records of the older `profiles` collection, which have their own edit form. */
  legacyProfile?: ProfileRecord;
}

export interface UnifiedAdminProfilesListResult {
  profiles: UnifiedAdminProfileDto[];
  counts: UnifiedAdminProfileCounts;
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

const creatorLabel = (source?: SeekerRecord["creationSource"] | CreationSource) =>
  source === "ADMIN" || source === "UNIT_ADMIN" ? "UnitAdmin" : "Seeker";

/** UnitAdmins never see a member's private profiles, not even how many there are. */
function isVisibleToBureau(seeker: SeekerRecord, unit: UnitRecord): boolean {
  return (
    isInUnit(seeker, unit) && !isPrivateSeekerProfile(seeker) && !isDraftSeekerProfile(seeker)
  );
}

function fromSeeker(seeker: SeekerRecord, unit: UnitRecord): UnifiedAdminProfileDto {
  return {
    profileId: seeker.seekerUniqueId,
    sourceCollection: "seekers",
    profileName: seeker.fullName || seeker.name,
    profileType: seeker.candidateIdentity,
    dateOfBirthDisplay:
      formatBirthDateTimeDisplay(seeker.dateOfBirth, seeker.timeOfBirth) ||
      formatBirthYearMonth(seeker.dateOfBirth) ||
      "—",
    ownerDisplay: seeker.ownerEmail || seeker.ownerUserId || "Not linked",
    createdByLabel: creatorLabel(seeker.creationSource),
    status: normalizeModerationStatus(seeker.status),
    createdAt: seeker.createdAt,
    updatedAt: seeker.updatedAt,
    cardDto: toCandidateProfileCardDto(seeker, unit, {
      audience: "owner",
      isPrimary: false,
      contactDetailsVisible: true,
    }),
  };
}

function fromLegacyProfile(profile: ProfileRecord): UnifiedAdminProfileDto {
  const type = inferProfileTypeFromDetails(profile.details);
  return {
    profileId: profile.profileId,
    sourceCollection: "profiles",
    profileName: profile.name,
    profileType: type === "BRIDE" ? "Bride" : type === "GROOM" ? "Groom" : "—",
    dateOfBirthDisplay: findLegacyBirthDate(profile) || "—",
    ownerDisplay: profile.createdBy || profile.createdByUserId || "—",
    createdByLabel: creatorLabel(profile.creationSource),
    status: normalizeModerationStatus(profile.status),
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
    cardDto: mapLegacyProfileToCardDto(profile),
    legacyProfile: profile,
  };
}

function countByStatus(profiles: UnifiedAdminProfileDto[]): UnifiedAdminProfileCounts {
  const count = (status: ProfileStatus) =>
    profiles.filter((profile) => profile.status === status).length;
  return {
    totalProfiles: profiles.length,
    pendingProfiles: count("NOT_VERIFIED"),
    verifiedProfiles: count("VERIFIED"),
    ignoredProfiles: count("IGNORED"),
  };
}

function searchableText(profile: UnifiedAdminProfileDto): string {
  const { cardDto } = profile;
  return [
    profile.profileName,
    profile.ownerDisplay,
    profile.profileType,
    profile.createdByLabel,
    profile.profileId,
    profile.dateOfBirthDisplay,
    ...cardDto.candidateDetails.map((row) => row.value),
    ...cardDto.employment.flatMap((job) => [job.designation, job.employer, job.location]),
    ...cardDto.education.flatMap((degree) => [degree.qualification, degree.institution]),
    ...cardDto.familyDetails.map((row) => row.value),
  ]
    .filter(Boolean)
    .join("\n")
    .toLowerCase();
}

/** The bureau's candidates as its UnitAdmins see them, whichever collection they are kept in. */
export class AdminProfilesService {
  private async listAll(unit: UnitRecord): Promise<UnifiedAdminProfileDto[]> {
    const { seekers, profiles } = getUnitDataPlane(unit);
    const [candidates, legacyProfiles] = await Promise.all([
      seekers.listSeekers(),
      profiles.listProfiles({ includeTest: false }),
    ]);
    const unified = new Map<string, UnifiedAdminProfileDto>();
    for (const profile of legacyProfiles) {
      unified.set(profile.profileId, fromLegacyProfile(profile));
    }
    for (const seeker of candidates) {
      if (isVisibleToBureau(seeker, unit)) {
        unified.set(seeker.seekerUniqueId, fromSeeker(seeker, unit));
      }
    }
    return [...unified.values()].sort(
      (a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0)
    );
  }

  async listUnifiedProfiles(
    adminUser: VastSessionUser,
    unit: UnitRecord,
    params: {
      status?: ProfileStatus | "";
      profileType?: "Bride" | "Groom" | "";
      createdBy?: "UnitAdmin" | "Seeker" | "";
      search?: string;
      page?: number;
      limit?: number;
    } = {}
  ): Promise<UnifiedAdminProfilesListResult> {
    assertAdmin(adminUser);
    const all = await this.listAll(unit);
    const search = params.search?.trim().toLowerCase();
    const matching = all.filter(
      (profile) =>
        (!params.status || profile.status === params.status) &&
        (!params.profileType || profile.profileType === params.profileType) &&
        (!params.createdBy || profile.createdByLabel === params.createdBy) &&
        (!search || searchableText(profile).includes(search))
    );

    const limit = Math.min(100, Math.max(1, params.limit || 10));
    const totalPages = Math.max(1, Math.ceil(matching.length / limit));
    const page = Math.min(Math.max(1, params.page || 1), totalPages);
    return {
      profiles: matching.slice((page - 1) * limit, page * limit),
      counts: countByStatus(all),
      total: matching.length,
      page,
      limit,
      totalPages,
    };
  }

  /** Verifies, ignores or resets a profile, and returns it with the new totals. */
  async updateUnifiedProfileStatus(
    adminUser: VastSessionUser,
    unit: UnitRecord,
    profileId: string,
    status: ProfileStatus,
    reason?: string
  ): Promise<{ profile: UnifiedAdminProfileDto; counts: UnifiedAdminProfileCounts }> {
    assertAdmin(adminUser);
    const isSeeker = await getUnitDataPlane(unit).seekers.getSeekerById(profileId);
    const profile = isSeeker
      ? fromSeeker(
          await seekerService.updateSeekerModerationStatus(
            profileId,
            adminUser,
            status,
            reason,
            unit
          ),
          unit
        )
      : fromLegacyProfile(
          await moderationService.changeStatus(profileId, adminUser, status, reason, unit)
        );
    return { profile, counts: countByStatus(await this.listAll(unit)) };
  }
}

export const adminProfilesService = new AdminProfilesService();
