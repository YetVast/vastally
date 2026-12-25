import { assertAdmin } from "@/lib/auth/rbac";
import { getUnitDataPlane } from "@/lib/db";
import { groupProfileDetailsIntoFourSections } from "@/lib/document-processing/mapping/biodataOrdering";
import { formatBirthDateTimeDisplay, formatBirthYearMonth, parseBirthYearMonth } from "@/lib/seeker/match-filters";
import { isDraftSeekerProfile, isPrivateSeekerProfile } from "@/lib/seeker/profile";
import { normalizeModerationStatus } from "@/lib/seeker/status";
import { inferProfileTypeFromDetails } from "@/lib/seeker/terminology";
import { toCandidateProfileCardDto } from "@/services/alliance.service";
import { moderationService } from "@/services/moderation.service";
import { seekerService } from "@/services/seeker.service";
import type { CandidateProfileCardDto } from "@/types/alliance";
import type { ProfileRecord, ProfileStatus } from "@/types/profile";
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
  /** Shared 4-row card DTO used inside UnitAdmin's reusable Profile View modal */
  cardDto: CandidateProfileCardDto;
  /** Present only for legacy `profiles` records so existing ProfileForm edit modal works seamlessly */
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

function isSeekerCreatedByAdmin(s: SeekerRecord): boolean {
  return s.creationSource === "ADMIN" || s.creationSource === "UNIT_ADMIN";
}

function mapSeekerToUnified(s: SeekerRecord, unit: UnitRecord): UnifiedAdminProfileDto {
  if (isPrivateSeekerProfile(s) || s.status === "PRIVATE") {
    throw new Error("Private profiles cannot be exposed to UnitAdmin.");
  }
  return {
    profileId: s.seekerUniqueId,
    sourceCollection: "seekers",
    profileName: s.fullName || s.name,
    profileType: s.candidateIdentity,
    dateOfBirthDisplay:
      formatBirthDateTimeDisplay(s.dateOfBirth, s.timeOfBirth) ||
      formatBirthYearMonth(s.dateOfBirth) ||
      "—",
    ownerDisplay: s.ownerEmail || s.ownerUserId || "Not linked",
    createdByLabel: isSeekerCreatedByAdmin(s) ? "UnitAdmin" : "Seeker",
    status: normalizeModerationStatus(s.status),
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    cardDto: toCandidateProfileCardDto(s, unit, {
      audience: "owner",
      isPrimary: false,
      contactDetailsVisible: true,
    }),
  };
}

export function mapLegacyProfileToCardDto(p: ProfileRecord): CandidateProfileCardDto {
  const inferredType = inferProfileTypeFromDetails(p.details);
  const grouped = groupProfileDetailsIntoFourSections(p.name, p.details || []);
  const dobRow = (p.details || []).find((d) =>
    /date\s*of\s*birth|birth\s*date/i.test(d.label)
  );
  const parsedYm = parseBirthYearMonth(dobRow?.value);

  return {
    profileId: p.profileId,
    profileType: inferredType === "GROOM" ? "GROOM" : "BRIDE",
    candidateIdentity: inferredType === "GROOM" ? "Groom" : "Bride",
    fullName: p.name,
    dateOfBirth: dobRow?.value || "",
    birthYearMonthDisplay: parsedYm?.display || (dobRow?.value ? dobRow.value : ""),
    birthYearMonthKey: parsedYm?.isoKey || "",
    status: normalizeModerationStatus(p.status),
    visibility: "PUBLIC",
    photos: [],
    candidateDetails: grouped.candidateDetails.filter(
      (d) =>
        d.label.trim().toLowerCase() !== "profile type" &&
        d.label.trim().toLowerCase() !== "gender"
    ),
    employment: grouped.employmentDetails.map((e) => ({
      id: e.id,
      designation: e.value ? `${e.label}: ${e.value}` : e.label,
    })),
    education: grouped.educationDetails.map((e) => ({
      id: e.id,
      qualification: e.value ? `${e.label}: ${e.value}` : e.label,
    })),
    familyDetails: grouped.familyDetails,
    contactDetails: grouped.contactDetails,
    contactDetailsVisible: true,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

function mapLegacyProfileToUnified(p: ProfileRecord): UnifiedAdminProfileDto {
  const inferredType = inferProfileTypeFromDetails(p.details);
  const dobRow = (p.details || []).find((d) =>
    /date\s*of\s*birth|birth\s*date/i.test(d.label)
  );
  const isAdmin = p.creationSource === "ADMIN" || p.creationSource === "UNIT_ADMIN";

  return {
    profileId: p.profileId,
    sourceCollection: "profiles",
    profileName: p.name,
    profileType:
      inferredType === "BRIDE"
        ? "Bride"
        : inferredType === "GROOM"
          ? "Groom"
          : "—",
    dateOfBirthDisplay: dobRow?.value || "—",
    ownerDisplay: p.createdBy || p.createdByUserId || "—",
    createdByLabel: isAdmin ? "UnitAdmin" : "Seeker",
    status: normalizeModerationStatus(p.status),
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    legacyProfile: p,
    cardDto: mapLegacyProfileToCardDto(p),
  };
}

export class AdminProfilesService {
  /**
   * Returns a single deduplicated list combining non-private `seekers` and non-duplicate
   * `profiles` for the UnitAdmin Dashboard.
   *
   * Security invariant:
   * - Strictly excludes `PRIVATE_PROFILE_BY_USER` (`visibility === "PRIVATE"`) records!
   *   UnitAdmins can NEVER see private profiles or their counts through this service.
   */
  async listUnifiedProfiles(
    adminUser: VastSessionUser,
    unit: UnitRecord,
    params?: {
      status?: ProfileStatus | "";
      profileType?: "Bride" | "Groom" | "";
      createdBy?: "UnitAdmin" | "Seeker" | "";
      search?: string;
      page?: number;
      limit?: number;
    }
  ): Promise<UnifiedAdminProfilesListResult> {
    assertAdmin(adminUser);
    const dataPlane = getUnitDataPlane(unit);

    const [rawSeekers, legacyResult, seekerSubs] = await Promise.all([
      dataPlane.seekers.listSeekers(),
      dataPlane.profiles.listProfiles({ includeTest: false, page: 1, limit: 10000 }),
      dataPlane.seekerSubmissions.listAllSubmissions(undefined, false).catch(() => []),
    ]);

    const seenProfileIds = new Set<string>();
    const linkedSubmissionProfileIds = new Set<string>();
    for (const sub of seekerSubs) {
      if (sub.profileId) linkedSubmissionProfileIds.add(sub.profileId);
    }

    const unified: UnifiedAdminProfileDto[] = [];

    // 1. Primary source: non-private, non-draft Seeker candidate records
    for (const s of rawSeekers) {
      if (s.isDeleted) continue;
      if (s.unitId && s.unitId !== unit.unitId) continue;
      if (isPrivateSeekerProfile(s)) continue; // STRICT: exclude private profiles from UnitAdmin!
      if (isDraftSeekerProfile(s)) continue; // STRICT: exclude unreviewed Draft profiles until saved!
      if (seenProfileIds.has(s.seekerUniqueId)) continue;
      seenProfileIds.add(s.seekerUniqueId);
      unified.push(mapSeekerToUnified(s, unit));
    }

    // 2. Include legacy `profiles` records that are NOT duplicates of a `seekers` record
    const seekerOwnerNameKeys = new Set(
      unified.map((u) => `${u.ownerDisplay.toLowerCase()}::${u.profileName.trim().toLowerCase()}`)
    );
    for (const p of legacyResult.profiles) {
      if (p.isDeleted || p.isTestProfile) continue;
      if (seenProfileIds.has(p.profileId)) continue;
      const key = `${(p.createdBy || "").toLowerCase()}::${p.name.trim().toLowerCase()}`;
      if (seekerOwnerNameKeys.has(key) && linkedSubmissionProfileIds.has(p.profileId)) {
        continue;
      }
      seenProfileIds.add(p.profileId);
      unified.push(mapLegacyProfileToUnified(p));
    }

    unified.sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));

    const counts: UnifiedAdminProfileCounts = {
      totalProfiles: unified.length,
      pendingProfiles: unified.filter((u) => u.status === "NOT_VERIFIED").length,
      verifiedProfiles: unified.filter((u) => u.status === "VERIFIED").length,
      ignoredProfiles: unified.filter((u) => u.status === "IGNORED").length,
    };

    const statusFilter = params?.status || "";
    const profileTypeFilter = params?.profileType || "";
    const createdByFilter = params?.createdBy || "";
    const searchNorm = (params?.search || "").trim().toLowerCase();

    const filtered = unified.filter((item) => {
      if (statusFilter && item.status !== statusFilter) return false;
      if (profileTypeFilter && item.profileType !== profileTypeFilter) return false;
      if (createdByFilter && item.createdByLabel !== createdByFilter) return false;
      if (searchNorm) {
        const hitName = item.profileName.toLowerCase().includes(searchNorm);
        const hitOwner = item.ownerDisplay.toLowerCase().includes(searchNorm);
        const hitType = item.profileType.toLowerCase().includes(searchNorm);
        const hitCreator = item.createdByLabel.toLowerCase().includes(searchNorm);
        const hitId = item.profileId.toLowerCase().includes(searchNorm);
        const hitDob = item.dateOfBirthDisplay.toLowerCase().includes(searchNorm);
        const hitDetails =
          item.cardDto.candidateDetails.some((d) =>
            d.value.toLowerCase().includes(searchNorm)
          ) ||
          item.cardDto.employment.some(
            (e) =>
              (e.designation || "").toLowerCase().includes(searchNorm) ||
              (e.employer || "").toLowerCase().includes(searchNorm) ||
              (e.location || "").toLowerCase().includes(searchNorm)
          ) ||
          item.cardDto.education.some(
            (ed) =>
              (ed.qualification || "").toLowerCase().includes(searchNorm) ||
              (ed.institution || "").toLowerCase().includes(searchNorm)
          ) ||
          item.cardDto.familyDetails.some((f) =>
            f.value.toLowerCase().includes(searchNorm)
          );
        if (!hitName && !hitOwner && !hitType && !hitCreator && !hitId && !hitDob && !hitDetails) {
          return false;
        }
      }
      return true;
    });

    const page = Math.max(1, params?.page || 1);
    const limit = Math.min(100, Math.max(1, params?.limit || 10));
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * limit;

    return {
      profiles: filtered.slice(start, start + limit),
      counts,
      total,
      page: safePage,
      limit,
      totalPages,
    };
  }

  /**
   * UnitAdmin-only status transition (`NOT_VERIFIED` | `VERIFIED` | `IGNORED`) across either
   * `seekers` (non-private only) or legacy `profiles`, returning updated DTO + counts.
   */
  async updateUnifiedProfileStatus(
    adminUser: VastSessionUser,
    unit: UnitRecord,
    profileId: string,
    nextStatus: ProfileStatus,
    reason?: string
  ): Promise<{ profile: UnifiedAdminProfileDto; counts: UnifiedAdminProfileCounts }> {
    assertAdmin(adminUser);
    if (nextStatus !== "NOT_VERIFIED" && nextStatus !== "VERIFIED" && nextStatus !== "IGNORED") {
      const err = new Error('Status must be "NOT_VERIFIED", "VERIFIED", or "IGNORED".') as Error & {
        status?: number;
      };
      err.status = 400;
      throw err;
    }

    const dataPlane = getUnitDataPlane(unit);
    const seeker = await dataPlane.seekers.getSeekerById(profileId);
    let updatedDto: UnifiedAdminProfileDto;

    if (seeker) {
      // Strictly reject private profiles inside seekerService.updateSeekerModerationStatus (404)
      const updated = await seekerService.updateSeekerModerationStatus(
        profileId,
        adminUser,
        nextStatus,
        reason,
        unit
      );
      updatedDto = mapSeekerToUnified(updated, unit);
    } else {
      const updatedProfile = await moderationService.changeStatus(
        profileId,
        adminUser,
        nextStatus,
        reason,
        unit
      );
      updatedDto = mapLegacyProfileToUnified(updatedProfile);
    }

    const refreshed = await this.listUnifiedProfiles(adminUser, unit, { page: 1, limit: 1 });
    return { profile: updatedDto, counts: refreshed.counts };
  }
}

export const adminProfilesService = new AdminProfilesService();
