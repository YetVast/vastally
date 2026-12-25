import type { CandidateProfileCardDto } from "@/types/alliance";
import type {
  ShareSelectableSectionId,
  ShareSelectedDetailItem,
  ShareSelectedItems,
  ShareSelectedPhotoItem,
} from "@/types/profile-share";

export interface SelectableShareSection {
  id: ShareSelectableSectionId;
  title: string;
  items: ShareSelectedDetailItem[];
}

export interface SelectableShareCatalog {
  sections: SelectableShareSection[];
  photos: ShareSelectedPhotoItem[];
  totalSelectableCount: number;
}

const MAX_SELECTED_DETAILS = 120;
const MAX_SELECTED_PHOTOS = 12;
const MAX_KEY_LENGTH = 160;
const MAX_LABEL_LENGTH = 120;
const MAX_VALUE_LENGTH = 500;

function cleanText(raw: unknown, maxLen: number): string {
  if (typeof raw !== "string") return "";
  return raw.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim().slice(0, maxLen);
}

/**
 * Extracts every user-selectable profile field (strictly excluding internal DB IDs,
 * auth IDs, moderation history, private notes, storage credentials, and share tokens)
 * organized into the canonical VMV sections.
 */
export function extractSelectableShareItems(
  profile: CandidateProfileCardDto
): SelectableShareCatalog {
  const sections: SelectableShareSection[] = [];

  const candidateItems: ShareSelectedDetailItem[] = profile.candidateDetails
    .filter((d) => d.label.trim() && d.value.trim())
    .map((d) => ({
      key: `candidate:${d.id}`,
      section: "candidate",
      label: d.label.trim(),
      value: d.value.trim(),
    }));
  if (candidateItems.length > 0) {
    sections.push({
      id: "candidate",
      title: "Candidate Details",
      items: candidateItems,
    });
  }

  const employmentItems: ShareSelectedDetailItem[] = [];
  profile.employment.forEach((emp, idx) => {
    const prefix = profile.employment.length > 1 ? `Employment ${idx + 1} · ` : "";
    if (emp.designation?.trim()) {
      employmentItems.push({
        key: `employment:${emp.id}:designation`,
        section: "employment",
        label: `${prefix}Designation`,
        value: emp.designation.trim(),
      });
    }
    if (emp.employer?.trim()) {
      employmentItems.push({
        key: `employment:${emp.id}:employer`,
        section: "employment",
        label: `${prefix}Employer`,
        value: emp.employer.trim(),
      });
    }
    if (emp.location?.trim()) {
      employmentItems.push({
        key: `employment:${emp.id}:location`,
        section: "employment",
        label: `${prefix}Work Location`,
        value: emp.location.trim(),
      });
    }
    if (emp.duration?.trim()) {
      employmentItems.push({
        key: `employment:${emp.id}:duration`,
        section: "employment",
        label: `${prefix}Duration`,
        value: emp.duration.trim(),
      });
    }
  });
  if (employmentItems.length > 0) {
    sections.push({
      id: "employment",
      title: "Employment Details",
      items: employmentItems,
    });
  }

  const educationItems: ShareSelectedDetailItem[] = [];
  profile.education.forEach((edu, idx) => {
    const prefix = profile.education.length > 1 ? `Education ${idx + 1} · ` : "";
    if (edu.qualification?.trim()) {
      educationItems.push({
        key: `education:${edu.id}:qualification`,
        section: "education",
        label: `${prefix}Qualification`,
        value: edu.qualification.trim(),
      });
    }
    if (edu.specialization?.trim()) {
      educationItems.push({
        key: `education:${edu.id}:specialization`,
        section: "education",
        label: `${prefix}Specialization`,
        value: edu.specialization.trim(),
      });
    }
    if (edu.institution?.trim()) {
      educationItems.push({
        key: `education:${edu.id}:institution`,
        section: "education",
        label: `${prefix}Institution`,
        value: edu.institution.trim(),
      });
    }
    if (edu.graduationYear?.trim()) {
      educationItems.push({
        key: `education:${edu.id}:graduationYear`,
        section: "education",
        label: `${prefix}Graduation Year`,
        value: edu.graduationYear.trim(),
      });
    }
  });
  if (educationItems.length > 0) {
    sections.push({
      id: "education",
      title: "Education Details",
      items: educationItems,
    });
  }

  const familyItems: ShareSelectedDetailItem[] = profile.familyDetails
    .filter((f) => f.label.trim() && f.value.trim())
    .map((f) => ({
      key: `family:${f.id}`,
      section: "family",
      label: f.label.trim(),
      value: f.value.trim(),
    }));
  if (familyItems.length > 0) {
    sections.push({
      id: "family",
      title: "Family Details",
      items: familyItems,
    });
  }

  const contactItems: ShareSelectedDetailItem[] = profile.contactDetailsVisible
    ? profile.contactDetails
        .filter((c) => c.label.trim() && c.value.trim())
        .map((c) => ({
          key: `contact:${c.id}`,
          section: "contact",
          label: c.label.trim(),
          value: c.value.trim(),
        }))
    : [];
  if (contactItems.length > 0) {
    sections.push({
      id: "contact",
      title: "Contact Details",
      items: contactItems,
    });
  }

  const photos: ShareSelectedPhotoItem[] = (profile.photos || []).map((p) => ({
    fileId: p.fileId,
    originalFileName: p.originalFileName,
    mimeType: p.mimeType,
  }));

  const totalDetails = sections.reduce((sum, s) => sum + s.items.length, 0);
  return {
    sections,
    photos,
    totalSelectableCount: totalDetails + photos.length,
  };
}

/**
 * Validates client-submitted selection keys and photo IDs strictly against the
 * authoritative server-side profile DTO, producing a frozen allowlist snapshot.
 * Never trusts client-supplied labels, values, or internal fields.
 */
export function sanitizeAndFreezeSelectedItems(
  authoritativeCard: CandidateProfileCardDto,
  rawInput: unknown
): ShareSelectedItems | null {
  if (!rawInput || typeof rawInput !== "object") return null;
  const obj = rawInput as {
    detailKeys?: unknown;
    details?: Array<{ key?: unknown }>;
    photoFileIds?: unknown;
  };

  const catalog = extractSelectableShareItems(authoritativeCard);
  const detailByKey = new Map<string, ShareSelectedDetailItem>();
  for (const sec of catalog.sections) {
    for (const item of sec.items) {
      detailByKey.set(item.key, item);
    }
  }
  const allowedPhotoIds = new Set(catalog.photos.map((p) => p.fileId));

  const requestedKeys: string[] = [];
  if (Array.isArray(obj.detailKeys)) {
    for (const k of obj.detailKeys.slice(0, MAX_SELECTED_DETAILS)) {
      const clean = cleanText(k, MAX_KEY_LENGTH);
      if (clean && !requestedKeys.includes(clean)) requestedKeys.push(clean);
    }
  } else if (Array.isArray(obj.details)) {
    for (const item of obj.details.slice(0, MAX_SELECTED_DETAILS)) {
      const clean = cleanText(item?.key, MAX_KEY_LENGTH);
      if (clean && !requestedKeys.includes(clean)) requestedKeys.push(clean);
    }
  }

  const frozenDetails: ShareSelectedDetailItem[] = [];
  for (const key of requestedKeys) {
    const matched = detailByKey.get(key);
    if (matched) {
      frozenDetails.push({
        key: matched.key.slice(0, MAX_KEY_LENGTH),
        section: matched.section,
        label: cleanText(matched.label, MAX_LABEL_LENGTH),
        value: cleanText(matched.value, MAX_VALUE_LENGTH),
      });
    }
  }

  const frozenPhotoIds: string[] = [];
  if (Array.isArray(obj.photoFileIds)) {
    for (const id of obj.photoFileIds.slice(0, MAX_SELECTED_PHOTOS)) {
      const clean = cleanText(id, MAX_KEY_LENGTH);
      if (clean && allowedPhotoIds.has(clean) && !frozenPhotoIds.includes(clean)) {
        frozenPhotoIds.push(clean);
      }
    }
  }

  if (frozenDetails.length === 0 && frozenPhotoIds.length === 0) {
    return null;
  }

  return {
    details: frozenDetails,
    photoFileIds: frozenPhotoIds,
  };
}

/**
 * Projects a strictly allowlisted `CandidateProfileCardDto` containing ONLY the
 * author-selected frozen detail items and selected photos.
 * Unselected fields and newly added profile fields are NEVER exposed.
 */
export function buildSelectiveSharedProfileDto(params: {
  baseCard: CandidateProfileCardDto;
  selectedItems: ShareSelectedItems;
  scopedPhotos: CandidateProfileCardDto["photos"];
}): CandidateProfileCardDto {
  const { baseCard, selectedItems, scopedPhotos } = params;
  const selectedPhotoSet = new Set(selectedItems.photoFileIds);

  const candidateDetails = selectedItems.details
    .filter((d) => d.section === "candidate" || d.section === "other")
    .map((d) => ({ id: d.key, label: d.label, value: d.value }));

  const familyDetails = selectedItems.details
    .filter((d) => d.section === "family")
    .map((d) => ({ id: d.key, label: d.label, value: d.value }));

  const contactDetails = selectedItems.details
    .filter((d) => d.section === "contact")
    .map((d) => ({ id: d.key, label: d.label, value: d.value }));

  const employment = selectedItems.details
    .filter((d) => d.section === "employment")
    .map((d) => ({
      id: d.key,
      designation: `${d.label}: ${d.value}`,
    }));

  const education = selectedItems.details
    .filter((d) => d.section === "education")
    .map((d) => ({
      id: d.key,
      qualification: `${d.label}: ${d.value}`,
    }));

  return {
    profileId: baseCard.profileId,
    profileType: baseCard.profileType,
    candidateIdentity: baseCard.candidateIdentity,
    fullName: baseCard.fullName,
    dateOfBirth: baseCard.dateOfBirth,
    ...(baseCard.shareDateOfBirth ? { shareDateOfBirth: baseCard.shareDateOfBirth } : {}),
    birthYearMonthDisplay: baseCard.birthYearMonthDisplay,
    birthYearMonthKey: baseCard.birthYearMonthKey,
    status: baseCard.status,
    ...(baseCard.isPrivateProfile ? { isPrivateProfile: true } : {}),
    visibility: baseCard.visibility,
    photos: scopedPhotos.filter((p) => selectedPhotoSet.has(p.fileId)),
    candidateDetails,
    employment,
    education,
    familyDetails,
    contactDetails,
    contactDetailsVisible: contactDetails.length > 0,
    createdAt: baseCard.createdAt,
    updatedAt: baseCard.updatedAt,
  };
}

/**
 * Formats selected additional key-value items for inclusion below the two-line preview
 * in the share message.
 */
export function formatSelectedDetailsLines(
  details?: ShareSelectedDetailItem[] | null
): string[] {
  if (!details || details.length === 0) return [];
  return details
    .filter((d) => d.label.trim() && d.value.trim())
    .map((d) => `${d.label}: ${d.value}`);
}
