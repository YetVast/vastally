import { BiodataDetailEntry, StructuredBiodata } from "@/types/biodata";
import {
  format24HourTo12Hour,
  formatDateAndTimeDisplay,
  normalizeDate,
} from "../normalization/dateNormalizer";
import { reindexSortOrder } from "./biodataOrdering";

/**
 * Pure array reorder helper preserving sequential `sortOrder` (`1..N`) without
 * mutating extraction provenance `sourceOrder`.
 */
export function reorderEntries<T extends { sortOrder?: number }>(
  items: T[],
  fromIndex: number,
  toIndex: number
): T[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length
  ) {
    return items;
  }
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return reindexSortOrder(next);
}

/**
 * Removes an entry by ID and re-indexes `sortOrder`.
 */
export function removeEntryAndReindex<T extends { id: string; sortOrder?: number }>(
  items: T[],
  id: string
): T[] {
  return reindexSortOrder(items.filter((item) => item.id !== id));
}

export function updateAdditionalDateEntry(
  cur: BiodataDetailEntry,
  newIsoDate: string
): BiodataDetailEntry {
  if (cur.fieldKind === "date_time") {
    const serialized = formatDateAndTimeDisplay(
      newIsoDate || undefined,
      cur.timeValue || undefined
    );
    return {
      ...cur,
      dateValue: newIsoDate || undefined,
      isAmbiguous: false,
      value: serialized,
    };
  }
  return {
    ...cur,
    dateValue: newIsoDate || undefined,
    isAmbiguous: false,
    value: newIsoDate,
  };
}

export function updateAdditionalTimeEntry(
  cur: BiodataDetailEntry,
  newTime24: string
): BiodataDetailEntry {
  if (cur.fieldKind === "date_time") {
    const rawFallback = cur.isAmbiguous ? cur.value.split(",")[0]?.trim() : undefined;
    const serialized = formatDateAndTimeDisplay(
      cur.isAmbiguous ? undefined : cur.dateValue,
      newTime24 || undefined,
      rawFallback
    );
    return {
      ...cur,
      timeValue: newTime24 || undefined,
      value: serialized,
    };
  }
  return {
    ...cur,
    timeValue: newTime24 || undefined,
    value: newTime24 ? format24HourTo12Hour(newTime24) : "",
  };
}

export function confirmAmbiguousDateEntry(
  cur: BiodataDetailEntry,
  rawText: string
): BiodataDetailEntry {
  const norm = normalizeDate(rawText);
  if (norm.normalized && !norm.isAmbiguous) {
    const serialized =
      cur.fieldKind === "date_time"
        ? formatDateAndTimeDisplay(norm.normalized, cur.timeValue)
        : norm.normalized;
    return {
      ...cur,
      dateValue: norm.normalized,
      isAmbiguous: false,
      value: serialized,
    };
  }
  const serialized =
    cur.fieldKind === "date_time" && cur.timeValue
      ? `${rawText}, ${format24HourTo12Hour(cur.timeValue)}`
      : rawText;
  return {
    ...cur,
    dateValue: undefined,
    isAmbiguous: true,
    value: serialized,
  };
}

/**
 * Prepares the authoritative StructuredBiodata payload for submission,
 * persisting explicit `sortOrder` across all 5 sections and allowing empty contact entries.
 */
export function prepareBiodataSubmissionPayload(current: StructuredBiodata): StructuredBiodata {
  const candidateDetails = reindexSortOrder(
    (current.candidateDetails || []).filter((c) => c.label.trim() || c.value.trim())
  );
  const employment = reindexSortOrder(current.employment || []);
  const education = reindexSortOrder(current.education || []);
  const familyDetails = reindexSortOrder(
    (current.familyDetails || []).filter((f) => f.label.trim() || f.value.trim())
  );
  // Empty contact entries are explicitly permitted
  const contactDetails = reindexSortOrder(current.contactDetails || []);

  return {
    ...current,
    candidateDetails,
    employment,
    education,
    familyDetails,
    contactDetails,
  };
}
