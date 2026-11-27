import { StructuredBiodata } from "@/types/biodata";
import { CreateProfileInput } from "@/types/profile";

/**
 * Maps structured biodata into the authoritative VastAlliance profile schema.
 * Reuses existing ProfileDetailItem labels without creating duplicate schemas
 * and ensures all extracted, family, custom, and unclassified fields survive submission.
 */
export function mapBiodataToProfileInput(biodata: StructuredBiodata): CreateProfileInput {
  const details: Array<{ label: string; value: string }> = [];
  const seenPairs = new Set<string>();

  const pushDetail = (label: string, value?: string) => {
    const cleanLabel = label?.trim();
    const cleanValue = value?.trim();
    if (!cleanLabel || !cleanValue) return;
    const key = `${cleanLabel.toLowerCase()}::${cleanValue.toLowerCase()}`;
    if (seenPairs.has(key)) return;
    seenPairs.add(key);
    details.push({ label: cleanLabel, value: cleanValue });
  };

  const { personalInfo, education, employment, familyDetails, unclassifiedFields } = biodata;

  // Personal details
  pushDetail("Date of Birth", personalInfo.dateOfBirth);
  pushDetail("Birth Time", personalInfo.birthTime);
  pushDetail("Birthplace", personalInfo.birthPlace);
  if (personalInfo.age) {
    pushDetail("Age", String(personalInfo.age));
  }
  pushDetail("Gender", personalInfo.gender);
  pushDetail("Height", personalInfo.height);
  pushDetail("Complexion", personalInfo.complexion);
  pushDetail("Marital Status", personalInfo.maritalStatus);
  pushDetail("Religion", personalInfo.religion);
  pushDetail("Community", personalInfo.community);
  pushDetail("Nationality", personalInfo.nationality);

  const phoneList = (
    personalInfo.phones && personalInfo.phones.length > 0
      ? personalInfo.phones
      : personalInfo.phone
        ? [personalInfo.phone]
        : []
  )
    .map((p) => p.trim())
    .filter(Boolean);
  if (phoneList.length > 0) {
    pushDetail("Phone", phoneList.join(", "));
  }

  pushDetail("Email", personalInfo.email);
  pushDetail("Address", personalInfo.address);
  pushDetail("Location", personalInfo.location);
  pushDetail("Native Place", personalInfo.nativePlace);

  if (personalInfo.languages && personalInfo.languages.length > 0) {
    pushDetail("Languages", personalInfo.languages.join(", "));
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

    pushDetail("Education", eduSummary);
    pushDetail("Qualification", primaryEdu.qualification);
    pushDetail("Specialization", primaryEdu.specialization);
    pushDetail("College", primaryEdu.institution);
    pushDetail("Graduation Year", primaryEdu.graduationYear);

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

      pushDetail(`Education (${edu.qualification || i + 1})`, summary);
    }
  }

  // Employment details
  if (employment.length > 0) {
    const primaryEmp = employment[0];
    pushDetail("Occupation", primaryEmp.designation);
    pushDetail("Company", primaryEmp.employer);
    pushDetail("Work Location", primaryEmp.location);
    pushDetail("Experience", primaryEmp.duration || primaryEmp.experienceYears);
    pushDetail("Salary", personalInfo.salary);

    for (let i = 1; i < employment.length; i++) {
      const emp = employment[i];
      const summary = [
        emp.designation,
        emp.employer ? `at ${emp.employer}` : "",
        emp.location ? `(${emp.location})` : "",
        emp.duration ? `[${emp.duration}]` : "",
      ]
        .filter(Boolean)
        .join(" ");

      pushDetail(`Previous Role (${i})`, summary);
    }
  } else {
    pushDetail("Salary", personalInfo.salary);
  }

  // Structured Family Details (preserved as separate fields, never combined)
  if (familyDetails && familyDetails.length > 0) {
    for (const fam of familyDetails) {
      pushDetail(fam.label, fam.value);
    }
  }

  // Narrative Family Background & Personal Description (only when genuine narrative exists)
  pushDetail("Family Background", personalInfo.familyBackground);
  pushDetail("Personal Description", personalInfo.personalDescription);

  // Custom & Horoscope fields from document
  if (personalInfo.customFields) {
    for (const cf of personalInfo.customFields) {
      pushDetail(cf.label, cf.value);
    }
  }

  // Preserve any unclassified items that were kept by the user
  if (unclassifiedFields && unclassifiedFields.length > 0) {
    for (const item of unclassifiedFields) {
      const label = item.section ? `Note (${item.section})` : "Additional Note";
      pushDetail(label, item.text);
    }
  }

  return {
    name: biodata.fullName,
    details,
  };
}
