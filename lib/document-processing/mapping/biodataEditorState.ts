import { AdditionalDetailEntry, StructuredBiodata } from "@/types/biodata";
import {
  format24HourTo12Hour,
  formatDateAndTimeDisplay,
  normalizeDate,
} from "../normalization/dateNormalizer";

export function updateAdditionalDateEntry(
  cur: AdditionalDetailEntry,
  newIsoDate: string
): AdditionalDetailEntry {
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
  cur: AdditionalDetailEntry,
  newTime24: string
): AdditionalDetailEntry {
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
  cur: AdditionalDetailEntry,
  rawText: string
): AdditionalDetailEntry {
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

export function prepareBiodataSubmissionPayload(current: StructuredBiodata): StructuredBiodata {
  return {
    ...current,
    familyDetails: (current.familyDetails || []).filter(
      (f) => f.label.trim() || f.value.trim()
    ),
    additionalDetails: (current.additionalDetails || []).filter(
      (a) => a.label.trim() || a.value.trim()
    ),
  };
}
