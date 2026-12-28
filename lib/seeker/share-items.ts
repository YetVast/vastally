import type { CandidateProfileCardDto } from "@/types/alliance";
import type { EducationEntry, EmploymentEntry } from "@/types/biodata";
import type {
  ShareSelectableSectionId,
  ShareSelectedDetailItem,
  ShareSelectedItems,
  ShareSelectedPhotoItem,
} from "@/types/profile-share";
import type { ShareProfilePreferences } from "@/types/vmv-seeker";

interface SelectableShareCatalog {
  sections: Array<{
    id: ShareSelectableSectionId;
    title: string;
    items: ShareSelectedDetailItem[];
  }>;
  photos: ShareSelectedPhotoItem[];
  totalSelectableCount: number;
}

const MAX_SELECTED_DETAILS = 120;
const MAX_SELECTED_PHOTOS = 12;
const MAX_KEY_LENGTH = 160;
const MAX_LABEL_LENGTH = 120;
const MAX_VALUE_LENGTH = 500;

const JOB_FIELDS = {
  designation: "Designation",
  employer: "Employer",
  location: "Work Location",
  duration: "Duration",
};
const DEGREE_FIELDS = {
  qualification: "Qualification",
  specialization: "Specialization",
  institution: "Institution",
  graduationYear: "Graduation Year",
};

function cleanText(raw: unknown, maxLength: number): string {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/[\u0000-\u001F\u007F]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

const unique = <T>(values: T[]): T[] => [...new Set(values)];

/** An empty choice is no choice. */
const asSelection = (
  details: ShareSelectedDetailItem[],
  photoFileIds: string[]
): ShareSelectedItems | null =>
  details.length + photoFileIds.length > 0 ? { details, photoFileIds } : null;

function rowItems(
  section: ShareSelectableSectionId,
  rows: Array<{ id: string; label: string; value: string }>
): ShareSelectedDetailItem[] {
  return rows
    .map((row) => ({
      key: `${section}:${row.id}`,
      section,
      label: row.label.trim(),
      value: row.value.trim(),
    }))
    .filter((item) => item.label && item.value);
}

/** One item for each filled field of a job or degree, numbered when there are several. */
function recordItems(
  section: "employment" | "education",
  records: Array<{ id: string }>,
  fields: Record<string, string>
): ShareSelectedDetailItem[] {
  const name = section === "employment" ? "Employment" : "Education";
  return records.flatMap((record, index) => {
    const prefix = records.length > 1 ? `${name} ${index + 1} · ` : "";
    return Object.entries(fields).flatMap(([field, label]) => {
      const value = (record as Record<string, string | undefined>)[field]?.trim();
      if (!value) return [];
      const key = `${section}:${record.id}:${field}`;
      return [{ key, section, label: `${prefix}${label}`, value }];
    });
  });
}

/** Everything in a profile that its owner can choose to put on a share link. */
export function extractSelectableShareItems(
  profile: CandidateProfileCardDto
): SelectableShareCatalog {
  const sections: SelectableShareCatalog["sections"] = [
    {
      id: "candidate" as const,
      title: "Candidate Details",
      items: rowItems("candidate", profile.candidateDetails),
    },
    {
      id: "employment" as const,
      title: "Employment Details",
      items: recordItems("employment", profile.employment, JOB_FIELDS),
    },
    {
      id: "education" as const,
      title: "Education Details",
      items: recordItems("education", profile.education, DEGREE_FIELDS),
    },
    {
      id: "family" as const,
      title: "Family Details",
      items: rowItems("family", profile.familyDetails),
    },
    {
      id: "contact" as const,
      title: "Contact Details",
      items: profile.contactDetailsVisible ? rowItems("contact", profile.contactDetails) : [],
    },
  ].filter((section) => section.items.length > 0);
  const photos = profile.photos.map(({ fileId, originalFileName, mimeType }) => ({
    fileId,
    originalFileName,
    mimeType,
  }));
  return {
    sections,
    photos,
    totalSelectableCount:
      photos.length + sections.reduce((sum, section) => sum + section.items.length, 0),
  };
}

/**
 * Turns the choice that a browser sent into what the link will show. Only the keys count; the
 * labels and values come from the profile itself.
 */
export function sanitizeAndFreezeSelectedItems(
  authoritativeCard: CandidateProfileCardDto,
  rawInput: unknown
): ShareSelectedItems | null {
  if (!rawInput || typeof rawInput !== "object") return null;
  const input = rawInput as {
    detailKeys?: unknown;
    details?: unknown;
    photoFileIds?: unknown;
  };
  const list = (value: unknown, limit: number): unknown[] =>
    Array.isArray(value) ? value.slice(0, limit) : [];
  const sentKeys = Array.isArray(input.detailKeys)
    ? input.detailKeys
    : list(input.details, MAX_SELECTED_DETAILS).map((item) => (item as { key?: unknown })?.key);

  const catalog = extractSelectableShareItems(authoritativeCard);
  const itemsByKey = new Map(
    catalog.sections.flatMap(({ items }) => items.map((item) => [item.key.toLowerCase(), item]))
  );
  const items = list(sentKeys, MAX_SELECTED_DETAILS).flatMap(
    (key) => itemsByKey.get(cleanText(key, MAX_KEY_LENGTH).toLowerCase()) ?? []
  );
  const photoIds = list(input.photoFileIds, MAX_SELECTED_PHOTOS).filter((id) =>
    catalog.photos.some((photo) => photo.fileId === id)
  ) as string[];
  return asSelection(
    unique(items).map((item) => ({
      key: item.key.slice(0, MAX_KEY_LENGTH),
      section: item.section,
      label: cleanText(item.label, MAX_LABEL_LENGTH),
      value: cleanText(item.value, MAX_VALUE_LENGTH),
    })),
    unique(photoIds)
  );
}

/** Puts the fields of a job or degree that were chosen one by one together again. */
function joinRecords<Entry extends EmploymentEntry | EducationEntry>(
  details: ShareSelectedDetailItem[],
  section: "employment" | "education",
  fields: object,
  createEntry: (id: string) => Entry
): Entry[] {
  const entries = new Map<string, Entry>();
  for (const { key, value } of details.filter((item) => item.section === section)) {
    const [, id = key, field = ""] = key.match(/^\w+:(.+):(\w+)$/) ?? [];
    const entry = entries.get(id) ?? createEntry(id);
    entries.set(id, field in fields ? { ...entry, [field]: value } : entry);
  }
  return [...entries.values()];
}

/** The profile as a share link shows it: who it is, and beyond that only the chosen items. */
export function buildSelectiveSharedProfileDto(params: {
  baseCard: CandidateProfileCardDto;
  selectedItems: ShareSelectedItems | null;
  scopedPhotos: CandidateProfileCardDto["photos"];
}): CandidateProfileCardDto {
  const { baseCard, scopedPhotos } = params;
  const { details = [], photoFileIds = [] } = params.selectedItems ?? {};
  const rows = (...sections: ShareSelectableSectionId[]) =>
    details
      .filter((item) => sections.includes(item.section))
      .map((item) => ({ id: item.key, label: item.label, value: item.value }));
  const contactDetails = rows("contact");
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
    // In the order in which they were chosen.
    photos: photoFileIds.flatMap(
      (fileId) => scopedPhotos.find((photo) => photo.fileId === fileId) ?? []
    ),
    candidateDetails: rows("candidate", "other"),
    employment: joinRecords<EmploymentEntry>(details, "employment", JOB_FIELDS, (id) => ({
      id,
      designation: "",
    })),
    education: joinRecords<EducationEntry>(details, "education", DEGREE_FIELDS, (id) => ({
      id,
      qualification: "",
    })),
    familyDetails: rows("family"),
    contactDetails,
    contactDetailsVisible: contactDetails.length > 0,
    createdAt: baseCard.createdAt,
    updatedAt: baseCard.updatedAt,
  };
}

/** "Father", "Father's Name" and "Father Details" are the same field, in any section. */
function withParentName(fieldKey: string): string {
  const parent = fieldKey.match(
    /^(?:family|candidate):(father|mother)(?:(?:'s)? name| details| info)?$/
  );
  return parent ? `family:${parent[1]}` : fieldKey;
}

/** Names a field in a way that fits any profile, such as "education:institution". */
function toPortableFieldKey(item: ShareSelectedDetailItem): string {
  const record = item.key.match(/^(employment|education):.+:(\w+)$/);
  if (record && record[1] === item.section) return `${record[1]}:${record[2].toLowerCase()}`;
  const label = item.label.replace(/^(?:Employment|Education)\s+\d+\s*·\s*/i, "");
  return withParentName(`${item.section}:${label.trim().toLowerCase()}`);
}

/** Remembers a choice, to be used again for other profiles. */
export function toPortableSharePreferences(
  { details, photoFileIds }: ShareSelectedItems,
  updatedAt: string
): ShareProfilePreferences {
  return {
    selectedFields: unique(details.map(toPortableFieldKey)).slice(0, MAX_SELECTED_DETAILS),
    selectedPhotoIds: unique(photoFileIds.map((id) => id.trim()).filter(Boolean)).slice(
      0,
      MAX_SELECTED_PHOTOS
    ),
    updatedAt,
  };
}

/** Chooses what the remembered choice stands for in this profile, as far as it is there. */
export function applySharePreferencesToProfile(
  profile: CandidateProfileCardDto,
  preferences: ShareProfilePreferences | null | undefined
): ShareSelectedItems | null {
  if (!preferences) return null;
  const fields = new Set(
    (preferences.selectedFields ?? []).map((field) => withParentName(field.trim().toLowerCase()))
  );
  const { sections, photos } = extractSelectableShareItems(profile);
  return asSelection(
    sections
      .flatMap((section) => section.items)
      .filter(
        (item) =>
          fields.has(toPortableFieldKey(item)) ||
          // Older choices were remembered by the label alone.
          fields.has(item.label.toLowerCase())
      ),
    unique((preferences.selectedPhotoIds ?? []).map((id) => id.trim())).filter((id) =>
      photos.some((photo) => photo.fileId === id)
    )
  );
}

/** Adds a second choice to a first one, and tells what was new in it. */
export function mergeShareSelections(
  base: ShareSelectedItems | null,
  overlay: ShareSelectedItems | null
): {
  merged: ShareSelectedItems | null;
  addedDetailKeys: string[];
  addedPhotoIds: string[];
} {
  const added = subtractShareSelectionKeys(
    overlay,
    base?.details.map((item) => item.key) ?? [],
    base?.photoFileIds ?? []
  );
  const details = [...(base?.details ?? []), ...(added?.details ?? [])];
  return {
    merged: asSelection(
      [...new Map(details.map((item) => [item.key, item])).values()],
      unique([...(base?.photoFileIds ?? []), ...(added?.photoFileIds ?? [])])
    ),
    addedDetailKeys: unique(added?.details.map((item) => item.key) ?? []),
    addedPhotoIds: unique(added?.photoFileIds ?? []),
  };
}

export function subtractShareSelectionKeys(
  current: ShareSelectedItems | null,
  detailKeysToRemove: Iterable<string>,
  photoIdsToRemove: Iterable<string>
): ShareSelectedItems | null {
  if (!current) return null;
  const removedDetails = new Set(detailKeysToRemove);
  const removedPhotos = new Set(photoIdsToRemove);
  return asSelection(
    current.details.filter((item) => !removedDetails.has(item.key)),
    current.photoFileIds.filter((id) => !removedPhotos.has(id))
  );
}

/** One line of text for each chosen item, for the share message. */
export function formatSelectedDetailsLines(details?: ShareSelectedDetailItem[] | null): string[] {
  return (details ?? [])
    .filter((item) => item.label.trim() && item.value.trim())
    .map((item) => `${item.label}: ${item.value}`);
}
