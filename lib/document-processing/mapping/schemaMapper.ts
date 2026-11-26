import { StructuredBiodata } from "@/types/biodata";
import { CreateProfileInput, ProfileDetailItem } from "@/types/profile";
import crypto from "crypto";

/**
 * Maps structured biodata into the authoritative VastAlliance profile schema.
 * Reuses existing ProfileDetailItem labels without creating duplicate schemas.
 */
export function mapBiodataToProfileInput(biodata: StructuredBiodata): CreateProfileInput {
  const details: Array<{ label: string; value: string }> = [];

  const { personalInfo, education, employment } = biodata;

  // Personal details
  if (personalInfo.dateOfBirth) {
    details.push({
      label: "Date of Birth",
      value: personalInfo.dateOfBirth,
    });
  }

  if (personalInfo.age) {
    details.push({
      label: "Age",
      value: String(personalInfo.age),
    });
  }

  if (personalInfo.gender) {
    details.push({
      label: "Gender",
      value: personalInfo.gender,
    });
  }

  if (personalInfo.phone) {
    details.push({
      label: "Phone",
      value: personalInfo.phone,
    });
  }

  if (personalInfo.email) {
    details.push({
      label: "Email",
      value: personalInfo.email,
    });
  }

  if (personalInfo.location) {
    details.push({
      label: "Location",
      value: personalInfo.location,
    });
  }

  if (personalInfo.nativePlace) {
    details.push({
      label: "Native Place",
      value: personalInfo.nativePlace,
    });
  }

  if (personalInfo.languages && personalInfo.languages.length > 0) {
    details.push({
      label: "Languages",
      value: personalInfo.languages.join(", "),
    });
  }

  if (personalInfo.familyBackground) {
    details.push({
      label: "Family Background",
      value: personalInfo.familyBackground,
    });
  }

  if (personalInfo.personalDescription) {
    details.push({
      label: "Personal Description",
      value: personalInfo.personalDescription,
    });
  }

  // Education details
  if (education.length > 0) {
    const primaryEdu = education[0];
    const eduSummary = [
      primaryEdu.qualification,
      primaryEdu.specialization ? `in ${primaryEdu.specialization}` : "",
      primaryEdu.institution ? `from ${primaryEdu.institution}` : "",
      primaryEdu.graduationYear ? `(${primaryEdu.graduationYear})` : "",
    ]
      .filter(Boolean)
      .join(" ");

    details.push({
      label: "Education",
      value: eduSummary,
    });

    if (primaryEdu.institution) {
      details.push({
        label: "College",
        value: primaryEdu.institution,
      });
    }

    if (primaryEdu.qualification) {
      details.push({
        label: "Qualification",
        value: primaryEdu.qualification,
      });
    }

    // Additional education entries as custom items
    for (let i = 1; i < education.length; i++) {
      const edu = education[i];
      const summary = [
        edu.qualification,
        edu.specialization ? `in ${edu.specialization}` : "",
        edu.institution ? `from ${edu.institution}` : "",
        edu.graduationYear ? `(${edu.graduationYear})` : "",
      ]
        .filter(Boolean)
        .join(" ");

      details.push({
        label: `Education (${edu.qualification})`,
        value: summary,
      });
    }
  }

  // Employment details
  if (employment.length > 0) {
    const primaryEmp = employment[0];
    details.push({
      label: "Occupation",
      value: primaryEmp.designation,
    });

    if (primaryEmp.employer) {
      details.push({
        label: "Company",
        value: primaryEmp.employer,
      });
    }

    // Additional employment entries
    for (let i = 1; i < employment.length; i++) {
      const emp = employment[i];
      const summary = [emp.designation, emp.employer ? `at ${emp.employer}` : ""]
        .filter(Boolean)
        .join(" ");

      details.push({
        label: `Previous Role (${i})`,
        value: summary,
      });
    }
  }

  // Custom attributes (Marital status, Religion, Height, etc.)
  if (personalInfo.maritalStatus) {
    details.push({
      label: "Marital Status",
      value: personalInfo.maritalStatus,
    });
  }

  if (personalInfo.religion) {
    details.push({
      label: "Religion",
      value: personalInfo.religion,
    });
  }

  if (personalInfo.community) {
    details.push({
      label: "Community",
      value: personalInfo.community,
    });
  }

  if (personalInfo.nationality) {
    details.push({
      label: "Nationality",
      value: personalInfo.nationality,
    });
  }

  // Custom fields from document
  if (personalInfo.customFields) {
    for (const cf of personalInfo.customFields) {
      details.push({
        label: cf.label,
        value: cf.value,
      });
    }
  }

  return {
    name: biodata.fullName,
    details,
  };
}
