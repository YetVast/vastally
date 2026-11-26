import { BiodataValidationResult, StructuredBiodata } from "@/types/biodata";
import { validateName } from "./nameValidator";

/**
 * Validates the structured biodata payload ensuring required invariants:
 * - Candidate name is valid and present.
 * - Warns on ambiguous dates needing confirmation.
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

  // 2. Ambiguous Date Check
  if (biodata.personalInfo.dobIsAmbiguous) {
    warnings.push({
      field: "dateOfBirth",
      message: `Date of birth "${biodata.personalInfo.dateOfBirth}" is ambiguous. Please confirm Day and Month.`,
    });
  }

  return {
    isValid: errors.length === 0,
    errors,
    warnings,
  };
}
