import {
  extractFamilyDetailLabel,
  extractFamilyDetailValue,
} from "@/lib/document-processing/mapping/biodataOrdering";
import type { EducationEntry, EmploymentEntry } from "@/types/biodata";
import type { CandidateProfileCardDto } from "@/types/alliance";
import type {
  ShareSelectableSectionId,
  ShareSelectedDetailItem,
  ShareSelectedItems,
  ShareSelectedPhotoItem,
} from "@/types/profile-share";
import type { ShareProfilePreferences } from "@/types/vmv-seeker";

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

  const familyItems: ShareSelectedDetailItem[] = (profile.familyDetails || [])
    .map((f, idx) => {
      const label = extractFamilyDetailLabel(f);
      const value = extractFamilyDetailValue(f);
      const safeId = (f.id || "").trim() || `idx-${idx + 1}`;
      return {
        key: `family:${safeId}`,
        section: "family" as const,
        label,
        value,
      };
    })
    .filter((item) => item.label && item.value);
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
  const detailByLowerKey = new Map<string, ShareSelectedDetailItem>();
  for (const sec of catalog.sections) {
    for (const item of sec.items) {
      detailByKey.set(item.key, item);
      detailByLowerKey.set(item.key.toLowerCase(), item);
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
  const addedKeys = new Set<string>();
  for (const key of requestedKeys) {
    const matched = detailByKey.get(key) || detailByLowerKey.get(key.toLowerCase());
    if (matched && !addedKeys.has(matched.key)) {
      addedKeys.add(matched.key);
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
  selectedItems: ShareSelectedItems | null;
  scopedPhotos: CandidateProfileCardDto["photos"];
}): CandidateProfileCardDto {
  const { baseCard, selectedItems, scopedPhotos } = params;
  const details = selectedItems?.details ?? [];
  const selectedPhotoIds = selectedItems?.photoFileIds ?? [];

  const candidateDetails = details
    .filter((d) => d.section === "candidate" || d.section === "other")
    .map((d) => ({ id: d.key, label: d.label, value: d.value }));

  const familyDetails = details
    .filter((d) => d.section === "family")
    .map((d) => ({ id: d.key, label: d.label, value: d.value }));

  const contactDetails = details
    .filter((d) => d.section === "contact")
    .map((d) => ({ id: d.key, label: d.label, value: d.value }));

  // Reconstruct structured Employment entries so SeekerProfileView renders each field cleanly
  const employmentMap = new Map<string, EmploymentEntry>();
  for (const d of details.filter((x) => x.section === "employment")) {
    const match = d.key.match(/^employment:(.+):(designation|employer|location|duration)$/);
    const groupId = match?.[1] || d.key;
    const field = match?.[2];
    const entry = employmentMap.get(groupId) ?? { id: groupId, designation: "" };
    if (field === "designation") {
      entry.designation = d.value;
    } else if (field === "employer") {
      entry.employer = d.value;
    } else if (field === "location") {
      entry.location = d.value;
    } else if (field === "duration") {
      entry.duration = d.value;
    } else {
      entry.designation = d.value;
    }
    employmentMap.set(groupId, entry);
  }

  // Reconstruct structured Education entries so SeekerProfileView renders each field cleanly
  const educationMap = new Map<string, EducationEntry>();
  for (const d of details.filter((x) => x.section === "education")) {
    const match = d.key.match(
      /^education:(.+):(qualification|specialization|institution|graduationYear)$/
    );
    const groupId = match?.[1] || d.key;
    const field = match?.[2];
    const entry = educationMap.get(groupId) ?? { id: groupId, qualification: "" };
    if (field === "qualification") {
      entry.qualification = d.value;
    } else if (field === "specialization") {
      entry.specialization = d.value;
    } else if (field === "institution") {
      entry.institution = d.value;
    } else if (field === "graduationYear") {
      entry.graduationYear = d.value;
    } else {
      entry.qualification = d.value;
    }
    educationMap.set(groupId, entry);
  }

  // Preserve EXACT author-selected photo ordering (never expose unselected photos)
  const photoById = new Map(scopedPhotos.map((p) => [p.fileId, p]));
  const orderedPhotos: CandidateProfileCardDto["photos"] = [];
  for (const fileId of selectedPhotoIds) {
    const found = photoById.get(fileId);
    if (found) orderedPhotos.push(found);
  }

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
    photos: orderedPhotos,
    candidateDetails,
    employment: Array.from(employmentMap.values()),
    education: Array.from(educationMap.values()),
    familyDetails,
    contactDetails,
    contactDetailsVisible: contactDetails.length > 0,
    createdAt: baseCard.createdAt,
    updatedAt: baseCard.updatedAt,
  };
}

/**
 * Converts a profile's selected field items into portable semantic keys
 * (`<section>:<normalizedLabel>`) so saved defaults match equivalent fields
 * across any profile the user shares in the future.
 */
function toPortableFieldKey(item: ShareSelectedDetailItem): string {
  if (item.section === "employment" || item.section === "education") {
    const match = item.key.match(/^(employment|education):.+:([a-zA-Z]+)$/);
    if (match) {
      return `${match[1]}:${match[2].toLowerCase()}`;
    }
  }
  const normalizedLabel = item.label
    .replace(/^(Employment|Education)\s+\d+\s*·\s*/i, "")
    .trim()
    .toLowerCase();
  if (item.section === "family") {
    if (
      normalizedLabel === "father" ||
      normalizedLabel === "father's name" ||
      normalizedLabel === "father name" ||
      normalizedLabel === "father details" ||
      normalizedLabel === "father info"
    ) {
      return "family:father";
    }
    if (
      normalizedLabel === "mother" ||
      normalizedLabel === "mother's name" ||
      normalizedLabel === "mother name" ||
      normalizedLabel === "mother details" ||
      normalizedLabel === "mother info"
    ) {
      return "family:mother";
    }
  }
  return `${item.section}:${normalizedLabel}`;
}

function matchesPreferredField(
  item: ShareSelectedDetailItem,
  preferredFields: Set<string>
): boolean {
  const portable = toPortableFieldKey(item);
  if (preferredFields.has(portable)) return true;
  // Support legacy saved preferences stored before family partitioning or without section prefix
  const bareLabel = item.label.trim().toLowerCase();
  if (preferredFields.has(bareLabel)) return true;
  if (portable === "family:father") {
    return (
      preferredFields.has("candidate:father") ||
      preferredFields.has("candidate:father's name") ||
      preferredFields.has("candidate:father name") ||
      preferredFields.has("family:father's name") ||
      preferredFields.has("family:father name")
    );
  }
  if (portable === "family:mother") {
    return (
      preferredFields.has("candidate:mother") ||
      preferredFields.has("candidate:mother's name") ||
      preferredFields.has("candidate:mother name") ||
      preferredFields.has("family:mother's name") ||
      preferredFields.has("family:mother name")
    );
  }
  return false;
}

export function toPortableSharePreferences(
  selectedItems: ShareSelectedItems,
  updatedAt: string
): ShareProfilePreferences {
  const fieldSet = new Set<string>();
  for (const item of selectedItems.details) {
    const key = toPortableFieldKey(item);
    if (key) fieldSet.add(key);
  }
  const photoIds = Array.from(
    new Set(selectedItems.photoFileIds.map((id) => id.trim()).filter(Boolean))
  ).slice(0, MAX_SELECTED_PHOTOS);

  return {
    selectedFields: Array.from(fieldSet).slice(0, MAX_SELECTED_DETAILS),
    selectedPhotoIds: photoIds,
    updatedAt,
  };
}

/**
 * Applies saved account-level Share Profile preferences to a target profile,
 * selecting ONLY fields and photos that actually exist and are non-empty on that profile.
 */
export function applySharePreferencesToProfile(
  profile: CandidateProfileCardDto,
  preferences: ShareProfilePreferences | null | undefined
): ShareSelectedItems | null {
  if (!preferences) return null;
  const preferredFields = new Set(
    (preferences.selectedFields || []).map((f) => f.trim().toLowerCase()).filter(Boolean)
  );
  const preferredPhotos = (preferences.selectedPhotoIds || [])
    .map((id) => id.trim())
    .filter(Boolean);
  if (preferredFields.size === 0 && preferredPhotos.length === 0) return null;

  const catalog = extractSelectableShareItems(profile);
  const matchedDetails: ShareSelectedDetailItem[] = [];
  for (const section of catalog.sections) {
    for (const item of section.items) {
      if (item.value.trim() && matchesPreferredField(item, preferredFields)) {
        matchedDetails.push(item);
      }
    }
  }

  const availablePhotoIds = new Set(catalog.photos.map((p) => p.fileId));
  const matchedPhotoIds: string[] = [];
  for (const id of preferredPhotos) {
    if (availablePhotoIds.has(id) && !matchedPhotoIds.includes(id)) {
      matchedPhotoIds.push(id);
    }
  }

  if (matchedDetails.length === 0 && matchedPhotoIds.length === 0) return null;
  return {
    details: matchedDetails,
    photoFileIds: matchedPhotoIds,
  };
}

/**
 * Merges two ShareSelectedItems sets preserving order and deduplicating by key/fileId.
 */
export function mergeShareSelections(
  base: ShareSelectedItems | null,
  overlay: ShareSelectedItems | null
): {
  merged: ShareSelectedItems | null;
  addedDetailKeys: string[];
  addedPhotoIds: string[];
} {
  const details: ShareSelectedDetailItem[] = [];
  const seenKeys = new Set<string>();
  const addedDetailKeys: string[] = [];

  for (const item of base?.details || []) {
    if (!seenKeys.has(item.key)) {
      seenKeys.add(item.key);
      details.push(item);
    }
  }
  for (const item of overlay?.details || []) {
    if (!seenKeys.has(item.key)) {
      seenKeys.add(item.key);
      details.push(item);
      addedDetailKeys.push(item.key);
    }
  }

  const photoFileIds: string[] = [];
  const seenPhotos = new Set<string>();
  const addedPhotoIds: string[] = [];

  for (const id of base?.photoFileIds || []) {
    if (!seenPhotos.has(id)) {
      seenPhotos.add(id);
      photoFileIds.push(id);
    }
  }
  for (const id of overlay?.photoFileIds || []) {
    if (!seenPhotos.has(id)) {
      seenPhotos.add(id);
      photoFileIds.push(id);
      addedPhotoIds.push(id);
    }
  }

  if (details.length === 0 && photoFileIds.length === 0) {
    return { merged: null, addedDetailKeys, addedPhotoIds };
  }
  return { merged: { details, photoFileIds }, addedDetailKeys, addedPhotoIds };
}

/**
 * Removes specified detail keys and photo IDs from a selection while preserving
 * all other independently selected entries.
 */
export function subtractShareSelectionKeys(
  current: ShareSelectedItems | null,
  detailKeysToRemove: Iterable<string>,
  photoIdsToRemove: Iterable<string>
): ShareSelectedItems | null {
  if (!current) return null;
  const dropDetails = new Set(detailKeysToRemove);
  const dropPhotos = new Set(photoIdsToRemove);
  const details = current.details.filter((d) => !dropDetails.has(d.key));
  const photoFileIds = current.photoFileIds.filter((id) => !dropPhotos.has(id));
  if (details.length === 0 && photoFileIds.length === 0) return null;
  return { details, photoFileIds };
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
