import { birthLabelKind } from "@/lib/document-processing/mapping/detailLabels";
import { normalizeBiodataSections } from "@/lib/document-processing/mapping/biodataSections";
import { validateName } from "@/lib/document-processing/validation/nameValidator";
import {
  birthRow,
  getBirthDateBounds,
  profileTypeRow,
  resolveProfileTypeMetadata,
} from "@/lib/seeker/profile";
import {
  inferProfileTypeFromDetails,
  isGenderEntry,
  isProfileTypeEntry,
} from "@/lib/seeker/terminology";
import type { StructuredBiodata } from "@/types/biodata";
import type { ImportExtractionStatus, SeekerProfileType } from "@/types/seeker";

/** Splits a full name before its last word. Both parts are empty when it is no valid name. */
export function splitFullName(fullName: string): { firstName: string; surname: string } {
  const { isValid, sanitizedName } = validateName(fullName);
  if (!isValid) return { firstName: "", surname: "" };
  const words = sanitizedName.split(" ");
  const surname = words.length > 1 ? words.pop()! : "";
  return { firstName: words.join(" "), surname };
}

/**
 * The date (`YYYY-MM-DD`) and time (`HH:MM`) of birth in a biodata; empty when missing. A date
 * that is unclear or impossible becomes a warning, so that the import can still go on.
 */
export function findBirth(
  biodata: StructuredBiodata,
  referenceDate: Date = new Date()
): { dateOfBirth: string; timeOfBirth: string; warnings: string[] } {
  const rows = biodata.candidateDetails.filter((row) => birthLabelKind(row.label));
  const warnings = rows
    .filter((row) => row.isAmbiguous)
    .map((row) => `Date of birth "${row.value}" is ambiguous and needs confirmation.`);
  const timeOfBirth = rows.find((row) => row.timeValue)?.timeValue ?? "";
  const dateOfBirth = rows.find((row) => row.dateValue)?.dateValue ?? "";
  const { minDate, maxDate } = getBirthDateBounds(referenceDate);
  if (!dateOfBirth || (dateOfBirth >= minDate && dateOfBirth <= maxDate)) {
    return { dateOfBirth, timeOfBirth, warnings };
  }
  warnings.push(
    `Extracted date of birth "${dateOfBirth}" is outside allowed bounds (${minDate} to ${maxDate}).`
  );
  return { dateOfBirth: "", timeOfBirth, warnings };
}

const BRIDE_WORDS =
  /\b(?:bride(?:'s)?\s+(?:name|biodata|bio[\s-]*data|profile|details)|looking\s+for\s+(?:a\s+)?groom|daughter\s+of|d\/o)\b/i;
const GROOM_WORDS =
  /\b(?:groom(?:'s)?\s+(?:name|biodata|bio[\s-]*data|profile|details)|looking\s+for\s+(?:a\s+)?bride|son\s+of|s\/o)\b/i;

/** Whether a biodata is a bride's or a groom's; `null` when it does not say so clearly. */
export function detectProfileType(biodata: StructuredBiodata): SeekerProfileType | null {
  const stated = inferProfileTypeFromDetails(biodata.candidateDetails);
  if (stated) return stated;
  const nameLabel = biodata.candidateNameLabel?.toLowerCase() ?? "";
  if (nameLabel.includes("bride")) return "BRIDE";
  if (nameLabel.includes("groom")) return "GROOM";

  const gender = biodata.candidateDetails
    .find((row) => isGenderEntry(row) || /^sex$/i.test(row.label.trim()))
    ?.value.trim();
  if (/^(?:female|f|woman|girl|bride)$/i.test(gender ?? "")) return "BRIDE";
  if (/^(?:male|m|man|boy|groom)$/i.test(gender ?? "")) return "GROOM";

  const isBride = BRIDE_WORDS.test(biodata.rawExtractedText);
  const isGroom = GROOM_WORDS.test(biodata.rawExtractedText);
  if (isBride === isGroom) return null;
  return isBride ? "BRIDE" : "GROOM";
}

/** Adds what is known for certain to a biodata read from a document, in place of its own rows. */
export function prepareImportedBiodata(
  parsed: StructuredBiodata,
  known: {
    profileType: SeekerProfileType | null;
    fullName: string;
    dateOfBirth: string;
    timeOfBirth: string;
  }
): StructuredBiodata {
  const { profileType, fullName, dateOfBirth, timeOfBirth } = known;
  const sections = normalizeBiodataSections(parsed);
  const isReplaced = (label: string) => {
    const kind = birthLabelKind(label);
    return Boolean(kind && dateOfBirth && (kind !== "time" || timeOfBirth));
  };
  return {
    ...parsed,
    ...sections,
    fullName,
    candidateNameLabel: `${
      profileType ? resolveProfileTypeMetadata(profileType).candidateIdentity : "Candidate"
    } Name`,
    candidateNames:
      parsed.candidateNames.length > 0 ? parsed.candidateNames : fullName ? [fullName] : [],
    candidateDetails: [
      ...(profileType ? [profileTypeRow(profileType)] : []),
      ...(dateOfBirth ? [birthRow(dateOfBirth, timeOfBirth)] : []),
      ...sections.candidateDetails.filter(
        (row) => !isProfileTypeEntry(row) && !isReplaced(row.label)
      ),
    ],
    provenance: fullName ? parsed.provenance : { fullName: { status: "missing" } },
  };
}

/** What an imported profile still lacks. */
export function assessExtractionCompleteness(params: {
  hasName: boolean;
  hasDob: boolean;
  hasProfileType: boolean;
  biodata: StructuredBiodata;
}): { extractionStatus: ImportExtractionStatus; missingFields: string[] } {
  const { hasName, hasDob, hasProfileType, biodata } = params;
  const missingFields = [
    ...(hasName ? [] : ["Candidate Name"]),
    ...(hasDob ? [] : ["Date of Birth"]),
    ...(hasProfileType ? [] : ["Profile Type"]),
  ];
  const { candidateDetails, employment, education, familyDetails, contactDetails } = biodata;
  const hasOtherDetails =
    candidateDetails.some((row) => !isProfileTypeEntry(row) && !birthLabelKind(row.label)) ||
    employment.length + education.length + familyDetails.length + contactDetails.length > 0;
  if (missingFields.length === 0 && !hasOtherDetails) missingFields.push("Additional Details");
  return { extractionStatus: missingFields.length > 0 ? "PARTIAL" : "SUCCESS", missingFields };
}
