import { BiodataValidationResult, StructuredBiodata } from "@/types/biodata";
import { validateName } from "./nameValidator";

/**
 * Validates the structured biodata payload ensuring required invariants:
 * - Candidate name is valid and present.
 * - Flags multiple plausible candidate names awaiting confirmation.
 * - Warns on ambiguous dates (in additionalDetails or legacy personalInfo) needing confirmation.
 * - Flags unclassified lines requiring user review if any remain.
 */
export function validateBiodata(biodata: StructuredBiodata): BiodataValidationResult {
  const errors: Array<{ field: string; message: string }> = [];
  const warnings: Array<{ field: string; message: string }> = [];

  // 1. Mandatory Name Validation
  const nameResult = validateName(biodata.fullName);
  if (!nameResult.isValid) {
    errors.push({
      field: "fullName",
      message: nameResult.error || "Candidate full name is mandatory.",
    });
  }

  // 2. Multiple Candidate Name Confirmation Check
  if (
    (biodata.candidateNames || []).length > 1 &&
    biodata.provenance["fullName"]?.status === "uncertain"
  ) {
    warnings.push({
      field: "fullName",
      message:
        "Multiple plausible candidate names were detected. Please confirm the correct candidate name before submitting.",
    });
  }

  // 3. Ambiguous Date Check (both dynamic additionalDetails and legacy personalInfo)
  const ambiguousDates = (biodata.additionalDetails || []).filter((d) => d.isAmbiguous);
  if (ambiguousDates.length > 0) {
    for (const item of ambiguousDates) {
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
