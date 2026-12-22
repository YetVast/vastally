import { BiodataValidationResult, StructuredBiodata } from "@/types/biodata";
import { getProfileTerminology } from "@/lib/seeker/terminology";
import { validateName } from "./nameValidator";

/**
 * Validates the structured biodata payload ensuring required invariants:
 * - Candidate/Bride/Groom name is valid and present.
 * - Flags multiple plausible names awaiting confirmation.
 * - Warns on ambiguous dates (in candidateDetails, legacy additionalDetails, or personalInfo).
 * - Flags unclassified lines requiring user review if any remain.
 * Note: Empty contact entries are explicitly permitted; phone numbers are not required.
 */
export function validateBiodata(
  biodata: StructuredBiodata,
  options?: { profileType?: "BRIDE" | "GROOM" | "Bride" | "Groom" | null }
): BiodataValidationResult {
  const terminology = getProfileTerminology(options?.profileType ?? null);
  const errors: Array<{ field: string; message: string }> = [];
  const warnings: Array<{ field: string; message: string }> = [];

  // 1. Mandatory Name Validation
  const nameResult = validateName(biodata.fullName);
  if (!nameResult.isValid) {
    errors.push({
      field: "fullName",
      message: nameResult.error || `${terminology.nameLabel} is mandatory.`,
    });
  }

  // 2. Multiple Candidate Name Confirmation Check
  if (
    (biodata.candidateNames || []).length > 1 &&
    biodata.provenance["fullName"]?.status === "uncertain"
  ) {
    warnings.push({
      field: "fullName",
      message: terminology.multipleNamesError,
    });
  }

  // 3. Ambiguous Date Check across current and legacy shapes
  const ambiguousEntries = [
    ...(biodata.candidateDetails || []),
    ...(biodata.additionalDetails || []),
  ].filter((d) => d.isAmbiguous);

  if (ambiguousEntries.length > 0) {
    for (const item of ambiguousEntries) {
      warnings.push({
        field: item.label,
        message: `${item.label} "${item.value}" is ambiguous. Please confirm Day and Month.`,
      });
    }
  } else if (biodata.personalInfo.dobIsAmbiguous) {
    warnings.push({
      field: "dateOfBirth",
      message: `Date of birth "${biodata.personalInfo.dateOfBirth}" is ambiguous. Please confirm Day and Month.`,
    });
  }

  // 4. Unclassified Information Check
  if ((biodata.unclassifiedFields || []).length > 0) {
    warnings.push({
      field: "unclassifiedFields",
      message: `${biodata.unclassifiedFields!.length} unrecognized line(s) were preserved for your review.`,
    });
  }

  return {
    isValid: errors.length === 0,
    errors,
    warnings,
  };
}
