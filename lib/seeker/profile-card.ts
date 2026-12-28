import {
  extractFamilyDetailLabel,
  extractFamilyDetailValue,
  groupProfileDetailsIntoFourSections,
  normalizeBiodataSections,
} from "@/lib/document-processing/mapping/biodataOrdering";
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
import type { ProfileRecord } from "@/types/profile";
import type { SeekerRecord } from "@/types/seeker";

const HIDDEN_BIRTH_LABELS = new Set([
  "date of birth",
  "birth time",
  "date & time of birth",
  "date and time of birth",
]);

const filled = (value?: string) => Boolean(value?.trim());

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
  return normalizeBiodataSections(record.biodata).contactDetails.some(
    (contact) => filled(contact.label) && filled(contact.value)
  );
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
  const sections = normalizeBiodataSections(record.biodata);
  const birthMonth = parseBirthYearMonth(record.dateOfBirth);
  const status = normalizeProfileStatus(record.status, { isPrivate });
  const fullBirthDate =
    isOwnerView || options.showFullBirthDate ? formatFullBirthDate(record.dateOfBirth) : "";

  const cleanRows = (rows: { id: string; label: string; value: string }[]) =>
    rows
      .filter((row) => filled(row.label) && filled(row.value))
      .map((row) => ({ id: row.id, label: row.label.trim(), value: row.value.trim() }));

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
    candidateDetails: cleanRows(
      sections.candidateDetails.filter(
        (row) =>
          !isProfileTypeEntry(row) &&
          !isGenderEntry(row) &&
          !HIDDEN_BIRTH_LABELS.has(row.label.trim().toLowerCase())
      )
    ),
    employment: sections.employment.filter((job) =>
      [job.designation, job.employer, job.location, job.duration].some(filled)
    ),
    education: sections.education.filter((degree) =>
      [degree.qualification, degree.specialization, degree.institution, degree.graduationYear].some(
        filled
      )
    ),
    familyDetails: cleanRows(
      sections.familyDetails.map((relative, index) => ({
        id: relative.id?.trim() || `fam-${index + 1}`,
        label: extractFamilyDetailLabel(relative),
        value: extractFamilyDetailValue(relative),
      }))
    ),
    contactDetails: contactDetailsVisible ? cleanRows(sections.contactDetails) : [],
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
export function findLegacyBirthDate(profile: ProfileRecord): string {
  return (
    profile.details?.find((row) => /date\s*of\s*birth|birth\s*date/i.test(row.label))?.value ?? ""
  );
}

/** Shows a record of the older `profiles` collection like any other profile. */
export function mapLegacyProfileToCardDto(
  profile: ProfileRecord,
  options: { contactDetailsVisible?: boolean } = {}
): CandidateProfileCardDto {
  const { contactDetailsVisible = true } = options;
  const isGroom = inferProfileTypeFromDetails(profile.details) === "GROOM";
  const grouped = groupProfileDetailsIntoFourSections(profile.name, profile.details ?? []);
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
    status: normalizeModerationStatus(profile.status),
    visibility: "PUBLIC",
    photos: [],
    candidateDetails: grouped.candidateDetails.filter(
      (row) => !["profile type", "gender"].includes(row.label.trim().toLowerCase())
    ),
    employment: grouped.employmentDetails.map((row) => ({ id: row.id, designation: joined(row) })),
    education: grouped.educationDetails.map((row) => ({ id: row.id, qualification: joined(row) })),
    familyDetails: grouped.familyDetails,
    contactDetails: contactDetailsVisible ? grouped.contactDetails : [],
    contactDetailsVisible,
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
  };
}
