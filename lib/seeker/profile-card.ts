import {
  groupProfileDetails,
  listFilledSections,
} from "@/lib/document-processing/mapping/biodataSections";
import { birthLabelKind, revealsBirth } from "@/lib/document-processing/mapping/detailLabels";
import { isImageUpload } from "@/lib/seeker/file-validation";
import {
  formatBirthDateTimeDisplay,
  formatBirthYearMonth,
  formatFullBirthDate,
  parseBirthYearMonth,
} from "@/lib/seeker/match-filters";
import { isPrivateSeekerProfile } from "@/lib/seeker/profile";
import { normalizeModerationStatus, normalizeProfileStatus } from "@/lib/seeker/status";
import {
  inferProfileTypeFromDetails,
  isGenderEntry,
  isProfileTypeEntry,
} from "@/lib/seeker/terminology";
import { unitPaths } from "@/lib/vmv/unit-paths";
import type { CandidateProfileCardDto, MatchPhotoDto } from "@/types/alliance";
import type { ProfileRecord, ProfileStatus, PublicProfileItem } from "@/types/profile";
import type { SeekerRecord } from "@/types/seeker";

/** Images only: documents a family uploaded are never listed here. */
function listPhotos(
  record: SeekerRecord,
  unitSlug: string,
  audience: "owner" | "match"
): MatchPhotoDto[] {
  const candidateId = encodeURIComponent(record.seekerUniqueId);
  const folder =
    audience === "owner" ? `seekers/${candidateId}/files` : `matches/photos/${candidateId}`;
  return (record.uploadedFiles ?? [])
    .filter((file) => isImageUpload(file.mimeType))
    .sort((a, b) => a.fileIndex - b.fileIndex)
    .map((file) => ({
      fileId: file.fileId,
      originalFileName: file.originalFileName,
      mimeType: file.mimeType,
      previewUrl: `${unitPaths(unitSlug).api}/${folder}/${encodeURIComponent(file.fileId)}`,
    }));
}

export function hasUsableContactDetails(record: SeekerRecord): boolean {
  return listFilledSections(record.biodata).contactDetails.length > 0;
}

/**
 * What a candidate's profile looks like to its owner or bureau ("owner"), or to another member
 * ("match"). Members see the month of birth, never the day or time, and contact details only when
 * the caller says so. Storage paths and account ids are never included.
 */
export function toCandidateProfileCardDto(
  record: SeekerRecord,
  unit: { slug: string },
  options: {
    audience: "owner" | "match";
    contactDetailsVisible: boolean;
    isPrimary?: boolean;
    hasLinkedAccount?: boolean;
    hasAvailableContactInfo?: boolean;
    /** Shows a member the full date, for links made by the owner or the bureau. */
    showFullBirthDate?: boolean;
  }
): CandidateProfileCardDto {
  const { audience, contactDetailsVisible } = options;
  const isOwnerView = audience === "owner";
  const isPrivate = isPrivateSeekerProfile(record);
  const sections = listFilledSections(record.biodata);
  const birthMonth = parseBirthYearMonth(record.dateOfBirth);
  const status = normalizeProfileStatus(record.status, { isPrivate });
  const fullBirthDate =
    isOwnerView || options.showFullBirthDate ? formatFullBirthDate(record.dateOfBirth) : "";

  return {
    profileId: record.seekerUniqueId,
    profileType: record.profileType,
    candidateIdentity: record.candidateIdentity,
    fullName: record.fullName,
    dateOfBirth: isOwnerView ? record.dateOfBirth : birthMonth?.isoKey || "",
    ...(isOwnerView
      ? {
          timeOfBirth: record.timeOfBirth,
          formattedBirthDateTime: formatBirthDateTimeDisplay(
            record.dateOfBirth,
            record.timeOfBirth
          ),
        }
      : {}),
    birthYearMonthDisplay: formatBirthYearMonth(record.dateOfBirth),
    ...(fullBirthDate ? { shareDateOfBirth: fullBirthDate } : {}),
    birthYearMonthKey: birthMonth?.isoKey || "",
    status: status === "DRAFT" ? "NOT_VERIFIED" : status,
    ...(options.isPrimary !== undefined ? { isPrimary: options.isPrimary } : {}),
    ...(isPrivate
      ? { isPrivateProfile: true, visibility: "PRIVATE" }
      : { visibility: "PUBLIC" }),
    photos: listPhotos(record, unit.slug, audience),
    candidateDetails: sections.candidateDetails.filter(
      (row) =>
        !isProfileTypeEntry(row) &&
        !isGenderEntry(row) &&
        !(isOwnerView ? birthLabelKind(row.label) : revealsBirth(row.label))
    ),
    employment: sections.employment,
    education: sections.education,
    familyDetails: sections.familyDetails,
    contactDetails: contactDetailsVisible ? sections.contactDetails : [],
    contactDetailsVisible,
    ...(options.hasLinkedAccount !== undefined
      ? { hasLinkedAccount: options.hasLinkedAccount }
      : {}),
    ...(options.hasAvailableContactInfo !== undefined
      ? { hasAvailableContactInfo: options.hasAvailableContactInfo }
      : {}),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

/** The date of birth as it was typed into a profile from the older `profiles` collection. */
export function findLegacyBirthDate(profile: Pick<ProfileRecord, "details">): string {
  const row = profile.details.find((detail) => /^date/.test(birthLabelKind(detail.label) ?? ""));
  return row?.value ?? "";
}

/** Shows a record of the older `profiles` collection like any other profile. */
export function mapLegacyProfileToCardDto(
  profile: PublicProfileItem & { status?: ProfileStatus },
  { contactDetailsVisible = true } = {}
): CandidateProfileCardDto {
  const isGroom = inferProfileTypeFromDetails(profile.details) === "GROOM";
  const { candidate, employment, education, family, contact } = groupProfileDetails(
    profile.details
  );
  const dateOfBirth = findLegacyBirthDate(profile);
  const birthMonth = parseBirthYearMonth(dateOfBirth);
  const joined = (row: { label: string; value: string }) =>
    row.value ? `${row.label}: ${row.value}` : row.label;

  return {
    profileId: profile.profileId,
    profileType: isGroom ? "GROOM" : "BRIDE",
    candidateIdentity: isGroom ? "Groom" : "Bride",
    fullName: profile.name,
    dateOfBirth,
    birthYearMonthDisplay: birthMonth?.display || dateOfBirth,
    birthYearMonthKey: birthMonth?.isoKey || "",
    status: normalizeModerationStatus(profile.status ?? "VERIFIED"),
    visibility: "PUBLIC",
    photos: [],
    candidateDetails: candidate.filter((row) => !isProfileTypeEntry(row) && !isGenderEntry(row)),
    employment: employment.map((row) => ({ id: row.id, designation: joined(row) })),
    education: education.map((row) => ({ id: row.id, qualification: joined(row) })),
    familyDetails: family,
    contactDetails: contactDetailsVisible ? contact : [],
    contactDetailsVisible,
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
  };
}
