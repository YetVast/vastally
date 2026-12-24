import { StructuredBiodata } from "@/types/biodata";
import { CreateProfileInput, ProfileDetailSection } from "@/types/profile";
import { normalizeBiodataSections } from "./biodataOrdering";

/**
 * Maps structured biodata into the authoritative VastAlliance profile schema.
 * Preserves section tags (`candidate`, `employment`, `education`, `contact`),
 * original labels, and user-customized `sortOrder` while remaining backward compatible
 * with legacy v0 and v2 biodata payloads.
 */
export function mapBiodataToProfileInput(biodata: StructuredBiodata): CreateProfileInput {
  const details: Array<{
    label: string;
    value: string;
    section?: ProfileDetailSection;
    sortOrder?: number;
  }> = [];
  const seenPairs = new Set<string>();
  let nextSortOrder = 1;

  const pushDetail = (label: string, value: string | undefined, section: ProfileDetailSection) => {
    const cleanLabel = label?.trim();
    const cleanValue = value?.trim();
    if (!cleanLabel || !cleanValue) return;
    const key = `${section}::${cleanLabel.toLowerCase()}::${cleanValue.toLowerCase()}`;
    if (seenPairs.has(key)) return;
    seenPairs.add(key);
    details.push({
      label: cleanLabel,
      value: cleanValue,
      section,
      sortOrder: nextSortOrder++,
    });
  };

  const normalized = normalizeBiodataSections(biodata);

  // 1. Candidate Details (in saved display order)
  for (const item of normalized.candidateDetails) {
    pushDetail(item.label, item.value, "candidate");
  }

  // Unclassified lines (if any remain) stay preserved under candidate section
  for (const unc of biodata.unclassifiedFields || []) {
    if (unc.text.trim()) {
      const label = unc.section ? `Note (${unc.section})` : "Additional Note";
      pushDetail(label, unc.text, "candidate");
    }
  }

  // 2. Employment Details (in saved display order)
  normalized.employment.forEach((emp, empIdx) => {
    if (empIdx === 0) {
      pushDetail("Occupation", emp.designation, "employment");
      pushDetail("Company", emp.employer, "employment");
      pushDetail("Work Location", emp.location, "employment");
      pushDetail("Experience", emp.duration || emp.experienceYears, "employment");
    } else {
      const summary = [
        emp.designation,
        emp.employer ? `at ${emp.employer}` : "",
        emp.location ? `(${emp.location})` : "",
        emp.duration ? `[${emp.duration}]` : "",
      ]
        .filter(Boolean)
        .join(" ");
      pushDetail(`Previous Role (${empIdx})`, summary, "employment");
    }
  });

  // 3. Family Details (in saved display order, between Employment and Education Details)
  for (const fam of normalized.familyDetails) {
    pushDetail(fam.label, fam.value, "family");
  }

  // 4. Education Details (in saved display order)
  normalized.education.forEach((edu, eduIdx) => {
    const summary = [
      edu.qualification,
      edu.specialization ? `in ${edu.specialization}` : "",
      edu.institution ? `from ${edu.institution}` : "",
      edu.graduationYear ? `(${edu.graduationYear})` : "",
    ]
      .filter(Boolean)
      .join(" ");

    if (eduIdx === 0) {
      pushDetail("Education", summary, "education");
      pushDetail("Qualification", edu.qualification, "education");
      pushDetail("Specialization", edu.specialization, "education");
      pushDetail("College", edu.institution, "education");
      pushDetail("Graduation Year", edu.graduationYear, "education");
    } else {
      pushDetail(`Education (${edu.qualification || eduIdx + 1})`, summary, "education");
    }
  });

  // 5. Contact Details (in saved display order, skipping empty rows on profile projection)
  for (const contact of normalized.contactDetails) {
    pushDetail(contact.label, contact.value, "contact");
  }

  return {
    name: biodata.fullName,
    details,
  };
}
