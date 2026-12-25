import { format24HourTo12Hour } from "@/lib/document-processing/normalization/dateNormalizer";
import { normalizeBiodataSections } from "@/lib/document-processing/mapping/biodataOrdering";
import { validateName } from "@/lib/document-processing/validation/nameValidator";
import { formatBirthDateTimeDisplay } from "@/lib/seeker/match-filters";
import { getBirthDateBounds, resolveProfileTypeMetadata } from "@/lib/seeker/profile";
import { normalizeProfileTypeValue } from "@/lib/seeker/terminology";
import { generateUUID } from "@/lib/utils/uuid";
import type { BiodataDetailEntry, StructuredBiodata } from "@/types/biodata";
import type { ImportExtractionStatus, SeekerProfileType } from "@/types/seeker";

/**
 * Splits a validated candidate full name into `{ firstName, surname }` segments.
 * Never fabricates a name when input is empty or invalid.
 */
export function extractNamePartsFromFullName(rawFullName: string): {
  valid: boolean;
  fullName: string;
  firstName: string;
  surname: string;
} {
  const checked = validateName(rawFullName || "");
  if (!checked.isValid || !checked.sanitizedName) {
    return { valid: false, fullName: "", firstName: "", surname: "" };
  }
  const parts = checked.sanitizedName.split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return { valid: false, fullName: "", firstName: "", surname: "" };
  }
  if (parts.length === 1) {
    return {
      valid: true,
      fullName: parts[0],
      firstName: parts[0],
      surname: "",
    };
  }
  const surname = parts[parts.length - 1];
  const firstName = parts.slice(0, -1).join(" ");
  return {
    valid: true,
    fullName: checked.sanitizedName,
    firstName,
    surname,
  };
}

function isBirthDateOnlyLabel(label: string): boolean {
  return /^(?:date\s*of\s*birth|dob|birth\s*date|born\s*on)$/i.test(label.trim());
}

function isCombinedBirthDateTimeLabel(label: string): boolean {
  const norm = label.trim().toLowerCase();
  return (
    norm.includes("date") &&
    norm.includes("time") &&
    norm.includes("birth")
  ) || /^(?:dob|birth\s*date)\s*(?:&|and|,|\/)\s*(?:tob|time|birth\s*time)$/i.test(norm);
}

function isBirthTimeOnlyLabel(label: string): boolean {
  return /^(?:birth\s*time|time\s*of\s*birth|tob)$/i.test(label.trim());
}

/**
 * Extracts normalized DOB (`YYYY-MM-DD`) and TOB (`HH:MM`) from `StructuredBiodata`
 * without converting through UTC. Invalid or out-of-bounds values are flagged as warnings
 * rather than throwing, so partial imports still persist cleanly for review.
 */
export function extractBirthDateAndTimeFromBiodata(
  biodata: StructuredBiodata,
  referenceDate: Date = new Date()
): {
  dateOfBirth: string;
  timeOfBirth: string;
  birthTime12h: string;
  dobAmbiguous: boolean;
  warnings: string[];
} {
  const warnings: string[] = [];
  const bounds = getBirthDateBounds(referenceDate);
  const details = biodata.candidateDetails || [];

  let dateOfBirth = "";
  let timeOfBirth = "";
  let dobAmbiguous = false;

  for (const entry of details) {
    if (isCombinedBirthDateTimeLabel(entry.label) || isBirthDateOnlyLabel(entry.label)) {
      if (entry.isAmbiguous) {
        dobAmbiguous = true;
        warnings.push(
          `Date of birth "${entry.originalValue || entry.value}" is ambiguous and needs confirmation.`
        );
      } else if (!dateOfBirth && entry.dateValue && /^\d{4}-\d{2}-\d{2}$/.test(entry.dateValue)) {
        dateOfBirth = entry.dateValue;
      }
      if (!timeOfBirth && entry.timeValue && /^([01]\d|2[0-3]):([0-5]\d)$/.test(entry.timeValue)) {
        timeOfBirth = entry.timeValue;
      }
    } else if (isBirthTimeOnlyLabel(entry.label)) {
      if (!timeOfBirth && entry.timeValue && /^([01]\d|2[0-3]):([0-5]\d)$/.test(entry.timeValue)) {
        timeOfBirth = entry.timeValue;
      }
    }
  }

  // Validate extracted DOB against calendar + VMV bounds without rejecting the profile
  if (dateOfBirth) {
    const [y, m, d] = dateOfBirth.split("-").map((n) => parseInt(n, 10));
    const dt = new Date(Date.UTC(y, m - 1, d));
    const validCal =
      dt.getUTCFullYear() === y &&
      dt.getUTCMonth() === m - 1 &&
      dt.getUTCDate() === d;
    if (!validCal) {
      warnings.push(`Extracted date of birth "${dateOfBirth}" is not a valid calendar date.`);
      dateOfBirth = "";
    } else if (dateOfBirth < bounds.minDate || dateOfBirth > bounds.maxDate) {
      warnings.push(
        `Extracted date of birth "${dateOfBirth}" is outside allowed bounds (${bounds.minDate} to ${bounds.maxDate}).`
      );
      // Retain value in candidateDetails for user visibility; treat as unconfirmed for ID generation
      dateOfBirth = "";
    }
  }

  const birthTime12h = timeOfBirth ? format24HourTo12Hour(timeOfBirth) : "";
  return { dateOfBirth, timeOfBirth, birthTime12h, dobAmbiguous, warnings };
}

/**
 * Infers Bride/Groom profile type from structured biodata and raw extracted text.
 * Never guesses when ambiguous or contradictory.
 */
export function detectProfileTypeFromBiodata(
  biodata: StructuredBiodata,
  rawText?: string
): { profileType: SeekerProfileType | null; detected: boolean; basis?: string } {
  const details = biodata.candidateDetails || [];

  // 1. Explicit Profile Type label
  const profileTypeEntry = details.find(
    (d) => d.label.trim().toLowerCase() === "profile type"
  );
  if (profileTypeEntry) {
    const norm = normalizeProfileTypeValue(profileTypeEntry.value);
    if (norm) {
      return { profileType: norm, detected: true, basis: "explicit_profile_type" };
    }
  }

  // 2. Candidate Name label hint (e.g. "Bride Name:", "Groom Name:")
  if (biodata.candidateNameLabel) {
    const lowerLabel = biodata.candidateNameLabel.trim().toLowerCase();
    if (lowerLabel.includes("bride")) {
      return { profileType: "BRIDE", detected: true, basis: "name_label" };
    }
    if (lowerLabel.includes("groom")) {
      return { profileType: "GROOM", detected: true, basis: "name_label" };
    }
  }

  // 3. Explicit Gender / Sex label
  const genderEntry = details.find((d) =>
    /^(?:gender|sex)$/i.test(d.label.trim())
  );
  if (genderEntry) {
    const g = genderEntry.value.trim().toLowerCase();
    if (/^(?:female|f|woman|girl|bride)$/.test(g)) {
      return { profileType: "BRIDE", detected: true, basis: "gender_field" };
    }
    if (/^(?:male|m|man|boy|groom)$/.test(g)) {
      return { profileType: "GROOM", detected: true, basis: "gender_field" };
    }
  }

  // 4. Careful contextual hints in raw text (avoid false positives from "Looking for Bride"!)
  const text = (rawText || biodata.rawExtractedText || "").trim();
  if (text) {
    const brideSignals = [
      /\b(?:bride(?:'s)?\s+(?:name|biodata|bio[\s\-]*data|profile|details))\b/i,
      /\b(?:looking\s+for\s+(?:a\s+)?groom)\b/i,
      /\b(?:daughter\s+of|d\/o)\b/i,
    ];
    const groomSignals = [
      /\b(?:groom(?:'s)?\s+(?:name|biodata|bio[\s\-]*data|profile|details))\b/i,
      /\b(?:looking\s+for\s+(?:a\s+)?bride)\b/i,
      /\b(?:son\s+of|s\/o)\b/i,
    ];

    const hasBride = brideSignals.some((re) => re.test(text));
    const hasGroom = groomSignals.some((re) => re.test(text));
    if (hasBride && !hasGroom) {
      return { profileType: "BRIDE", detected: true, basis: "text_context" };
    }
    if (hasGroom && !hasBride) {
      return { profileType: "GROOM", detected: true, basis: "text_context" };
    }
  }

  return { profileType: null, detected: false };
}

/**
 * Normalizes extracted `StructuredBiodata` into the exact shape expected by
 * `editBioData` (`BiodataReviewEditor`), preserving every extracted field,
 * custom row, and unclassified line without duplicating or inventing data.
 */
export function prepareImportedStructuredBiodata(params: {
  parsed: StructuredBiodata;
  profileType: SeekerProfileType | null;
  fullName: string;
  dateOfBirth: string;
  timeOfBirth: string;
  sourceKind: "PASTE_TEXT" | "SINGLE_FILE" | "BULK_IMPORT";
}): StructuredBiodata {
  const sections = normalizeBiodataSections(params.parsed);
  const meta = params.profileType ? resolveProfileTypeMetadata(params.profileType) : null;

  // Keep all non-ProfileType / non-duplicate-birth rows intact so nothing extracted is lost
  const extraCandidateDetails: BiodataDetailEntry[] = sections.candidateDetails.filter(
    (entry) => {
      const lower = entry.label.trim().toLowerCase();
      if (lower === "profile type") return false;
      // Only remove raw DOB/TOB rows if we successfully extracted a clean structured birth row
      if (
        params.dateOfBirth &&
        (isCombinedBirthDateTimeLabel(entry.label) ||
          isBirthDateOnlyLabel(entry.label) ||
          (params.timeOfBirth && isBirthTimeOnlyLabel(entry.label)))
      ) {
        return false;
      }
      return true;
    }
  );

  const headDetails: BiodataDetailEntry[] = [];
  if (meta) {
    headDetails.push({
      id: generateUUID(),
      label: "Profile Type",
      value: meta.candidateIdentity,
      sourceOrder: 1,
      sortOrder: 1,
      fieldKind: "text",
    });
  }

  if (params.dateOfBirth) {
    const formatted = params.timeOfBirth
      ? formatBirthDateTimeDisplay(params.dateOfBirth, params.timeOfBirth)
      : params.dateOfBirth;
    headDetails.push({
      id: generateUUID(),
      label: "Date & Time of Birth",
      value: formatted,
      sourceOrder: headDetails.length + 1,
      sortOrder: headDetails.length + 1,
      fieldKind: params.timeOfBirth ? "date_time" : "date",
      dateValue: params.dateOfBirth,
      ...(params.timeOfBirth ? { timeValue: params.timeOfBirth } : {}),
    });
  }

  const candidateDetails: BiodataDetailEntry[] = [
    ...headDetails,
    ...extraCandidateDetails.map((item, idx) => ({
      ...item,
      sortOrder: headDetails.length + idx + 1,
    })),
  ];

  const provenance = { ...(params.parsed.provenance || {}) };
  if (!params.fullName) {
    provenance.fullName = {
      field: "fullName",
      status: "missing",
      confidence: "low",
      confidenceBasis: `Candidate name could not be extracted from ${params.sourceKind.toLowerCase().replace("_", " ")}`,
    };
  }

  return {
    ...params.parsed,
    fullName: params.fullName,
    candidateNameLabel: meta ? `${meta.candidateIdentity} Name` : "Candidate Name",
    candidateNames:
      params.parsed.candidateNames && params.parsed.candidateNames.length > 0
        ? params.parsed.candidateNames
        : params.fullName
          ? [params.fullName]
          : [],
    personalInfo: {
      ...(params.parsed.personalInfo || {}),
      fullName: params.fullName,
    },
    candidateDetails,
    employment: sections.employment,
    education: sections.education,
    familyDetails: sections.familyDetails,
    contactDetails: sections.contactDetails,
    unclassifiedFields: params.parsed.unclassifiedFields || [],
    provenance,
    rawExtractedText: params.parsed.rawExtractedText || "",
  };
}

/**
 * Computes extraction completeness status (`SUCCESS` | `PARTIAL`) and missing field labels
 * for a candidate record that has been parsed into structured fields.
 */
export function assessExtractionCompleteness(params: {
  hasName: boolean;
  hasDob: boolean;
  profileTypeDetected: boolean;
  biodata: StructuredBiodata;
}): { extractionStatus: ImportExtractionStatus; missingFields: string[] } {
  const missingFields: string[] = [];
  if (!params.hasName) missingFields.push("Candidate Name");
  if (!params.hasDob) missingFields.push("Date of Birth");
  if (!params.profileTypeDetected) missingFields.push("Profile Type");

  const hasAnyOtherDetails =
    (params.biodata.candidateDetails?.length || 0) > (params.profileTypeDetected ? 1 : 0) ||
    (params.biodata.employment?.length || 0) > 0 ||
    (params.biodata.education?.length || 0) > 0 ||
    (params.biodata.familyDetails?.length || 0) > 0 ||
    (params.biodata.contactDetails?.length || 0) > 0;

  if (missingFields.length === 0 && hasAnyOtherDetails) {
    return { extractionStatus: "SUCCESS", missingFields: [] };
  }
  if (missingFields.length === 0 && !hasAnyOtherDetails) {
    return { extractionStatus: "PARTIAL", missingFields: ["Additional Details"] };
  }
  return { extractionStatus: "PARTIAL", missingFields };
}
