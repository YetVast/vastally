import { StructuredBiodata } from "@/types/biodata";
import { CreateProfileInput } from "@/types/profile";
import {
  deriveAdditionalDetailsFromLegacyPersonalInfo,
  sortBySourceOrder,
} from "./biodataOrdering";

/**
 * Maps structured biodata into the authoritative VastAlliance profile schema.
 * Preserves original source labels and document source ordering for newly extracted
 * records while remaining 100% compatible with legacy `personalInfo` submissions.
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

  // Legacy path when additionalDetails is undefined (pre-existing persisted submissions)
  if (biodata.additionalDetails === undefined) {
    const legacyAdditional = deriveAdditionalDetailsFromLegacyPersonalInfo(biodata.personalInfo);
    for (const item of legacyAdditional) {
      pushDetail(item.label, item.value);
    }

    if (biodata.education.length > 0) {
      const primaryEdu = biodata.education[0];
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

      for (let i = 1; i < biodata.education.length; i++) {
        const edu = biodata.education[i];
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

    if (biodata.employment.length > 0) {
      const primaryEmp = biodata.employment[0];
      pushDetail("Occupation", primaryEmp.designation);
      pushDetail("Company", primaryEmp.employer);
      pushDetail("Work Location", primaryEmp.location);
      pushDetail("Experience", primaryEmp.duration || primaryEmp.experienceYears);

      for (let i = 1; i < biodata.employment.length; i++) {
        const emp = biodata.employment[i];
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
    }

    for (const fam of biodata.familyDetails || []) {
      pushDetail(fam.label, fam.value);
    }

    return {
      name: biodata.fullName,
      details,
    };
  }

  // New source-ordered path: collect Education, Employment, Family, Additional, Unclassified
  interface OrderedBucket {
    sourceOrder: number;
    idx: number;
    entries: Array<{ label: string; value: string }>;
  }
  const buckets: OrderedBucket[] = [];
  let idx = 0;

  biodata.education.forEach((edu, eduIdx) => {
    const entries: Array<{ label: string; value: string }> = [];
    const summary = [
      edu.qualification,
      edu.specialization ? `in ${edu.specialization}` : "",
      edu.institution ? `from ${edu.institution}` : "",
      edu.graduationYear ? `(${edu.graduationYear})` : "",
    ]
      .filter(Boolean)
      .join(" ");

    if (eduIdx === 0) {
      if (summary) entries.push({ label: "Education", value: summary });
      if (edu.qualification) entries.push({ label: "Qualification", value: edu.qualification });
      if (edu.specialization) entries.push({ label: "Specialization", value: edu.specialization });
      if (edu.institution) entries.push({ label: "College", value: edu.institution });
      if (edu.graduationYear) entries.push({ label: "Graduation Year", value: edu.graduationYear });
    } else if (summary) {
      entries.push({ label: `Education (${edu.qualification || eduIdx + 1})`, value: summary });
    }

    if (entries.length > 0) {
      buckets.push({
        sourceOrder: edu.sourceOrder ?? Number.MAX_SAFE_INTEGER,
        idx: idx++,
        entries,
      });
    }
  });

  biodata.employment.forEach((emp, empIdx) => {
    const entries: Array<{ label: string; value: string }> = [];
    if (empIdx === 0) {
      if (emp.designation) entries.push({ label: "Occupation", value: emp.designation });
      if (emp.employer) entries.push({ label: "Company", value: emp.employer });
      if (emp.location) entries.push({ label: "Work Location", value: emp.location });
      const dur = emp.duration || emp.experienceYears;
      if (dur) entries.push({ label: "Experience", value: dur });
    } else {
      const summary = [
        emp.designation,
        emp.employer ? `at ${emp.employer}` : "",
        emp.location ? `(${emp.location})` : "",
        emp.duration ? `[${emp.duration}]` : "",
      ]
        .filter(Boolean)
        .join(" ");
      if (summary) entries.push({ label: `Previous Role (${empIdx})`, value: summary });
    }

    if (entries.length > 0) {
      buckets.push({
        sourceOrder: emp.sourceOrder ?? Number.MAX_SAFE_INTEGER,
        idx: idx++,
        entries,
      });
    }
  });

  for (const fam of sortBySourceOrder(biodata.familyDetails || [])) {
    if (fam.label.trim() && fam.value.trim()) {
      buckets.push({
        sourceOrder: fam.sourceOrder ?? Number.MAX_SAFE_INTEGER,
        idx: idx++,
        entries: [{ label: fam.label.trim(), value: fam.value.trim() }],
      });
    }
  }

  for (const add of sortBySourceOrder(biodata.additionalDetails || [])) {
    if (add.label.trim() && add.value.trim()) {
      buckets.push({
        sourceOrder: add.sourceOrder ?? Number.MAX_SAFE_INTEGER,
        idx: idx++,
        entries: [{ label: add.label.trim(), value: add.value.trim() }],
      });
    }
  }

  for (const unc of sortBySourceOrder(biodata.unclassifiedFields || [])) {
    if (unc.text.trim()) {
      const label = unc.section ? `Note (${unc.section})` : "Additional Note";
      buckets.push({
        sourceOrder: unc.sourceOrder ?? Number.MAX_SAFE_INTEGER,
        idx: idx++,
        entries: [{ label, value: unc.text.trim() }],
      });
    }
  }

  buckets.sort((a, b) => {
    if (a.sourceOrder !== b.sourceOrder) return a.sourceOrder - b.sourceOrder;
    return a.idx - b.idx;
  });

  for (const bucket of buckets) {
    for (const entry of bucket.entries) {
      pushDetail(entry.label, entry.value);
    }
  }

  return {
    name: biodata.fullName,
    details,
  };
}
