import {
  AdditionalDetailEntry,
  EducationEntry,
  EmploymentEntry,
  FamilyDetailEntry,
  PersonalInfo,
  StructuredBiodata,
} from "@/types/biodata";
import { generatePrefixedId } from "@/lib/utils/uuid";

export interface OrderedBiodataDisplayItem {
  key: string;
  category: "education" | "employment" | "family" | "additional" | "unclassified";
  label: string;
  value: string;
  sourceOrder: number;
  education?: EducationEntry;
  employment?: EmploymentEntry;
}

/**
 * Formats an EducationEntry concisely for display or document preview.
 */
export function formatEducationSummary(edu: EducationEntry): string {
  return [
    edu.qualification?.trim(),
    edu.specialization?.trim() ? `(${edu.specialization.trim()})` : "",
    edu.institution?.trim() ? `from ${edu.institution.trim()}` : "",
    edu.graduationYear?.trim() ? `(${edu.graduationYear.trim()})` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * Formats an EmploymentEntry concisely for display or document preview.
 */
export function formatEmploymentSummary(emp: EmploymentEntry): string {
  return [
    emp.designation?.trim(),
    emp.employer?.trim(),
    emp.location?.trim(),
    emp.duration?.trim() ? `(${emp.duration.trim()})` : "",
  ]
    .filter(Boolean)
    .join(", ")
    .replace(/, (\([^)]+\))$/, " $1");
}

/**
 * Converts legacy `PersonalInfo` fields (from pre-existing persisted submissions)
 * into `AdditionalDetailEntry[]` so the simplified review UI and preview handle
 * legacy records without data loss or schema migration.
 */
export function deriveAdditionalDetailsFromLegacyPersonalInfo(
  personalInfo: PersonalInfo
): AdditionalDetailEntry[] {
  const derived: AdditionalDetailEntry[] = [];
  let order = 1000;

  const pushIf = (label: string, val?: string, extra?: Partial<AdditionalDetailEntry>) => {
    const trimmed = val?.trim();
    if (!trimmed) return;
    derived.push({
      id: generatePrefixedId("legacy"),
      label,
      value: trimmed,
      sourceOrder: order++,
      fieldKind: "text",
      ...extra,
    });
  };

  pushIf("Date of Birth", personalInfo.dateOfBirth, {
    fieldKind: personalInfo.dobIsAmbiguous ? "text" : "date",
    dateValue: personalInfo.dobIsAmbiguous ? undefined : personalInfo.dateOfBirth,
    isAmbiguous: personalInfo.dobIsAmbiguous,
  });
  pushIf("Birth Time", personalInfo.birthTime);
  pushIf("Birthplace", personalInfo.birthPlace);
  pushIf("Age", personalInfo.age);
  pushIf("Gender", personalInfo.gender);
  pushIf("Height", personalInfo.height);
  pushIf("Complexion", personalInfo.complexion);
  pushIf("Marital Status", personalInfo.maritalStatus);
  pushIf("Religion", personalInfo.religion);
  pushIf("Community", personalInfo.community);
  pushIf("Nationality", personalInfo.nationality);
  pushIf("Salary", personalInfo.salary);
  pushIf(
    "Phone",
    personalInfo.phones?.length ? personalInfo.phones.join(", ") : personalInfo.phone
  );
  pushIf("Email", personalInfo.email);
  pushIf("Address", personalInfo.address);
  pushIf("Location", personalInfo.location);
  pushIf("Native Place", personalInfo.nativePlace);
  if (personalInfo.languages?.length) {
    pushIf("Languages", personalInfo.languages.join(", "));
  }
  pushIf("Family Background", personalInfo.familyBackground);
  pushIf("Personal Description", personalInfo.personalDescription);

  for (const cf of personalInfo.customFields || []) {
    pushIf(cf.label, cf.value);
  }

  return derived;
}

/**
 * Returns all populated biodata items (Education, Employment, Family, Additional)
 * merged and stably sorted in original document source order for Preview rendering.
 */
export function buildOrderedPreviewItems(biodata: StructuredBiodata): OrderedBiodataDisplayItem[] {
  const items: Array<OrderedBiodataDisplayItem & { insertionIndex: number }> = [];
  let idx = 0;

  const additionalList: AdditionalDetailEntry[] =
    biodata.additionalDetails !== undefined
      ? biodata.additionalDetails
      : deriveAdditionalDetailsFromLegacyPersonalInfo(biodata.personalInfo);

  for (const edu of biodata.education || []) {
    const summary = formatEducationSummary(edu);
    if (!summary) continue;
    items.push({
      key: `edu-${edu.id}`,
      category: "education",
      label: "Education",
      value: summary,
      sourceOrder: edu.sourceOrder ?? Number.MAX_SAFE_INTEGER,
      education: edu,
      insertionIndex: idx++,
    });
  }

  for (const emp of biodata.employment || []) {
    const summary = formatEmploymentSummary(emp);
    if (!summary) continue;
    items.push({
      key: `emp-${emp.id}`,
      category: "employment",
      label: "Occupation",
      value: summary,
      sourceOrder: emp.sourceOrder ?? Number.MAX_SAFE_INTEGER,
      employment: emp,
      insertionIndex: idx++,
    });
  }

  for (const fam of biodata.familyDetails || []) {
    const label = fam.label.trim();
    const value = fam.value.trim();
    if (!label || !value) continue;
    items.push({
      key: `fam-${fam.id}`,
      category: "family",
      label,
      value,
      sourceOrder: fam.sourceOrder ?? Number.MAX_SAFE_INTEGER,
      insertionIndex: idx++,
    });
  }

  for (const add of additionalList) {
    const label = add.label.trim();
    const value = add.value.trim();
    if (!label || !value) continue;
    items.push({
      key: `add-${add.id}`,
      category: "additional",
      label,
      value,
      sourceOrder: add.sourceOrder ?? Number.MAX_SAFE_INTEGER,
      insertionIndex: idx++,
    });
  }

  items.sort((a, b) => {
    if (a.sourceOrder !== b.sourceOrder) {
      return a.sourceOrder - b.sourceOrder;
    }
    return a.insertionIndex - b.insertionIndex;
  });

  return items;
}

export function sortBySourceOrder<T extends { sourceOrder?: number }>(entries: T[]): T[] {
  return [...entries]
    .map((entry, idx) => ({ entry, idx }))
    .sort((a, b) => {
      const orderA = a.entry.sourceOrder ?? Number.MAX_SAFE_INTEGER;
      const orderB = b.entry.sourceOrder ?? Number.MAX_SAFE_INTEGER;
      if (orderA !== orderB) return orderA - orderB;
      return a.idx - b.idx;
    })
    .map((x) => x.entry);
}
