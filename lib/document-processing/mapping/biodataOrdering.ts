import {
  BiodataDetailEntry,
  EducationEntry,
  EmploymentEntry,
  FamilyDetailEntry,
  PersonalInfo,
  StructuredBiodata,
} from "@/types/biodata";
import { ProfileDetailItem, ProfileDetailSection } from "@/types/profile";

export interface NormalizedBiodataSections {
  candidateDetails: BiodataDetailEntry[];
  employment: EmploymentEntry[];
  education: EducationEntry[];
  familyDetails: FamilyDetailEntry[];
  contactDetails: BiodataDetailEntry[];
}

export interface FourSectionProfileViewModel {
  name: string;
  candidateNameLabel?: string;
  candidateDetails: Array<{ id: string; label: string; value: string }>;
  employment: EmploymentEntry[];
  education: EducationEntry[];
  familyDetails: Array<{ id: string; label: string; value: string }>;
  contactDetails: Array<{ id: string; label: string; value: string }>;
}

const CONTACT_LABEL_REGEX =
  /^(?:phone(?:\s*(?:no\.?|number))?|mobile(?:\s*(?:no\.?|number))?|contact(?:\s*(?:no\.?|numbers?))?|office\s*contact|work\s*(?:phone|contact)|home\s*(?:phone|contact)|alt(?:ernate)?\s*(?:phone|mobile|contact(?:\s*no\.?)?)|secondary\s*(?:phone|mobile|contact)|whatsapp(?:\s*(?:no\.?|number))?|tel(?:ephone)?|e-?mail(?:\s*(?:id|address))?|address|residential\s*address|permanent\s*address|present\s*address|current\s*address|home\s*address|full\s*address|communication\s*address|correspondence\s*address)$/i;

const FAMILY_LABEL_REGEX =
  /^(?:father(?:'s)?(?:\s+[\w\s]+)?|mother(?:'s)?(?:\s+[\w\s]+)?|parents?(?:'s)?(?:\s+[\w\s]+)?|(?:elder\s+|younger\s+)?(?:brother|sister)s?(?:'s)?(?:\s+[\w\s]+)?|siblings?(?:'s)?(?:\s+[\w\s]+)?|family\s*(?:background|details|type|status|values|members?|structure|note|info)?|paternal(?:\s+[\w\s]+)?|maternal(?:\s+[\w\s]+)?|no\.?\s*of\s*(?:brothers|sisters|siblings)|number\s*of\s*(?:brothers|sisters|siblings))$/i;

export function isContactDetailLabel(label: string): boolean {
  return CONTACT_LABEL_REGEX.test(label.trim());
}

export function isFamilyDetailLabel(label: string): boolean {
  const trimmed = label.trim();
  if (!trimmed || isContactDetailLabel(trimmed)) return false;
  if (/^mother\s*tongue$/i.test(trimmed)) return false;
  return FAMILY_LABEL_REGEX.test(trimmed);
}

/**
 * Safely extracts a display label from a structured or legacy FamilyDetailEntry,
 * falling back to `relation` when `label` is blank or missing.
 */
export function extractFamilyDetailLabel(entry: unknown): string {
  if (!entry || typeof entry !== "object") return "";
  const rec = entry as Record<string, unknown>;
  const rawLabel = typeof rec.label === "string" ? rec.label.trim() : "";
  if (rawLabel) return rawLabel;
  const rawRelation = typeof rec.relation === "string" ? rec.relation.trim() : "";
  return rawRelation;
}

/**
 * Safely extracts a display value from a structured or nested FamilyDetailEntry
 * (plain string `value`, nested object `{ name, occupation, details, description }`,
 * or alternate top-level `name`/`occupation`/`details` properties). Never emits
 * `"[object Object]"`.
 */
export function extractFamilyDetailValue(entry: unknown): string {
  if (!entry || typeof entry !== "object") return "";
  const rec = entry as Record<string, unknown>;

  const joinParts = (parts: unknown[]): string =>
    parts
      .filter((p): p is string => typeof p === "string" && p.trim().length > 0)
      .map((p) => p.trim())
      .join(" — ");

  if (typeof rec.value === "string") {
    return rec.value.trim();
  }
  if (rec.value && typeof rec.value === "object" && !Array.isArray(rec.value)) {
    const nested = rec.value as Record<string, unknown>;
    const joined = joinParts([
      nested.name,
      nested.occupation ?? nested.profession,
      nested.details ?? nested.description,
    ]);
    if (joined) return joined;
    const fallbackVals = Object.values(nested).filter(
      (v): v is string => typeof v === "string" && v.trim().length > 0
    );
    return fallbackVals.map((v) => v.trim()).join(" — ");
  }

  return joinParts([
    rec.name,
    rec.occupation ?? rec.profession,
    rec.details ?? rec.description,
  ]);
}

/**
 * Stably sorts entries by customized `sortOrder` first, falling back to `sourceOrder`.
 */
export function sortByDisplayOrder<T extends { sortOrder?: number; sourceOrder?: number }>(
  entries: T[]
): T[] {
  return [...entries]
    .map((entry, idx) => ({ entry, idx }))
    .sort((a, b) => {
      const orderA = a.entry.sortOrder ?? a.entry.sourceOrder ?? Number.MAX_SAFE_INTEGER;
      const orderB = b.entry.sortOrder ?? b.entry.sourceOrder ?? Number.MAX_SAFE_INTEGER;
      if (orderA !== orderB) return orderA - orderB;
      return a.idx - b.idx;
    })
    .map((x) => x.entry);
}

/**
 * Re-indexes `sortOrder` sequentially (`1..N`) to persist current display order.
 */
export function reindexSortOrder<T extends { sortOrder?: number }>(entries: T[]): T[] {
  return entries.map((entry, idx) => ({
    ...entry,
    sortOrder: idx + 1,
  }));
}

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

function deriveFromLegacyPersonalInfo(personalInfo: PersonalInfo): {
  candidateDetails: BiodataDetailEntry[];
  familyDetails: FamilyDetailEntry[];
  contactDetails: BiodataDetailEntry[];
} {
  const candidateDetails: BiodataDetailEntry[] = [];
  const familyDetails: FamilyDetailEntry[] = [];
  const contactDetails: BiodataDetailEntry[] = [];
  let cOrder = 1;
  let fOrder = 1;
  let ctOrder = 1;

  const pushCandidate = (label: string, val?: string, extra?: Partial<BiodataDetailEntry>) => {
    const trimmed = val?.trim();
    if (!trimmed) return;
    candidateDetails.push({
      id: `legacy-cand-${cOrder}`,
      label,
      value: trimmed,
      sortOrder: cOrder++,
      fieldKind: "text",
      ...extra,
    });
  };

  const pushFamily = (label: string, val?: string) => {
    const trimmed = val?.trim();
    if (!trimmed) return;
    familyDetails.push({
      id: `legacy-fam-${fOrder}`,
      label,
      value: trimmed,
      sortOrder: fOrder++,
    });
  };

  const pushContact = (label: string, val?: string) => {
    const trimmed = val?.trim();
    if (!trimmed) return;
    contactDetails.push({
      id: `legacy-contact-${ctOrder}`,
      label,
      value: trimmed,
      sortOrder: ctOrder++,
      fieldKind: "text",
    });
  };

  pushCandidate("Date of Birth", personalInfo.dateOfBirth, {
    fieldKind: personalInfo.dobIsAmbiguous ? "text" : "date",
    dateValue: personalInfo.dobIsAmbiguous ? undefined : personalInfo.dateOfBirth,
    isAmbiguous: personalInfo.dobIsAmbiguous,
  });
  pushCandidate("Birth Time", personalInfo.birthTime);
  pushCandidate("Birthplace", personalInfo.birthPlace);
  pushCandidate("Age", personalInfo.age);
  pushCandidate("Gender", personalInfo.gender);
  pushCandidate("Height", personalInfo.height);
  pushCandidate("Complexion", personalInfo.complexion);
  pushCandidate("Marital Status", personalInfo.maritalStatus);
  pushCandidate("Religion", personalInfo.religion);
  pushCandidate("Community", personalInfo.community);
  pushCandidate("Nationality", personalInfo.nationality);
  pushCandidate("Salary", personalInfo.salary);
  pushCandidate("Location", personalInfo.location);
  pushCandidate("Native Place", personalInfo.nativePlace);
  if (personalInfo.languages?.length) {
    pushCandidate("Languages", personalInfo.languages.join(", "));
  }
  pushFamily("Family Background", personalInfo.familyBackground);
  pushCandidate("Personal Description", personalInfo.personalDescription);

  for (const cf of personalInfo.customFields || []) {
    if (isContactDetailLabel(cf.label)) {
      pushContact(cf.label, cf.value);
    } else if (isFamilyDetailLabel(cf.label)) {
      pushFamily(cf.label, cf.value);
    } else {
      pushCandidate(cf.label, cf.value);
    }
  }

  if (personalInfo.phones?.length) {
    for (const ph of personalInfo.phones) {
      pushContact("Phone", ph);
    }
  } else if (personalInfo.phone) {
    pushContact("Phone", personalInfo.phone);
  }
  pushContact("Email", personalInfo.email);
  pushContact("Address", personalInfo.address);

  return { candidateDetails, familyDetails, contactDetails };
}

/**
 * Normalizes any persisted or newly parsed StructuredBiodata (v0, v2, v3, or current 5-section)
 * into clean, display-ordered collections without data loss or duplication.
 */
export function normalizeBiodataSections(biodata: StructuredBiodata): NormalizedBiodataSections {
  const employment = reindexSortOrder(sortByDisplayOrder(biodata.employment || []));
  const education = reindexSortOrder(sortByDisplayOrder(biodata.education || []));

  // Current 5-section or prior 4-section model
  if (biodata.candidateDetails !== undefined || biodata.contactDetails !== undefined) {
    const normalizedFamilyInput: FamilyDetailEntry[] = (biodata.familyDetails || []).map(
      (f, idx) => ({
        ...f,
        id: (f.id || "").trim() || `fam-${idx + 1}`,
        label: extractFamilyDetailLabel(f),
        value: extractFamilyDetailValue(f),
      })
    );

    // Always migrate any Father/Mother/family entries sitting inside candidateDetails
    // into familyDetails (deduped by id or normalized label+value) so no family field
    // is ever misclassified or omitted even if familyDetails already had other rows.
    const seenFamKeys = new Set(
      normalizedFamilyInput.map(
        (f) => `${f.label.toLowerCase()}::${f.value.toLowerCase()}`
      )
    );
    const seenFamIds = new Set(normalizedFamilyInput.map((f) => f.id));
    const remainingCandidate: BiodataDetailEntry[] = [];
    const extractedFamily: FamilyDetailEntry[] = [];

    for (const entry of sortByDisplayOrder(biodata.candidateDetails || [])) {
      if (isFamilyDetailLabel(entry.label)) {
        const cleanLabel = entry.label.trim();
        const cleanValue = extractFamilyDetailValue(entry);
        const dupKey = `${cleanLabel.toLowerCase()}::${cleanValue.toLowerCase()}`;
        if (!seenFamIds.has(entry.id) && !seenFamKeys.has(dupKey)) {
          seenFamIds.add(entry.id);
          seenFamKeys.add(dupKey);
          extractedFamily.push({
            id: entry.id,
            label: cleanLabel,
            value: cleanValue,
            sourceOrder: entry.sourceOrder,
            sortOrder: entry.sortOrder,
          });
        }
      } else {
        remainingCandidate.push(entry);
      }
    }

    const mergedFamily =
      extractedFamily.length > 0
        ? sortByDisplayOrder([...normalizedFamilyInput, ...extractedFamily])
        : sortByDisplayOrder(normalizedFamilyInput);

    return {
      candidateDetails: reindexSortOrder(remainingCandidate),
      employment,
      education,
      familyDetails: reindexSortOrder(mergedFamily),
      contactDetails: reindexSortOrder(sortByDisplayOrder(biodata.contactDetails || [])),
    };
  }

  // Previous v2 model (additionalDetails + familyDetails)
  if (biodata.additionalDetails !== undefined || (biodata.familyDetails && biodata.familyDetails.length > 0)) {
    const rawCandidate: BiodataDetailEntry[] = [];
    const rawFamily: FamilyDetailEntry[] = [...(biodata.familyDetails || [])];
    const rawContact: BiodataDetailEntry[] = [];

    for (const add of biodata.additionalDetails || []) {
      if (isContactDetailLabel(add.label)) {
        rawContact.push({ ...add, sortOrder: add.sortOrder ?? add.sourceOrder });
      } else if (isFamilyDetailLabel(add.label)) {
        rawFamily.push({
          id: add.id,
          label: add.label,
          value: add.value,
          sourceOrder: add.sourceOrder,
          sortOrder: add.sortOrder ?? add.sourceOrder,
        });
      } else {
        rawCandidate.push({ ...add, sortOrder: add.sortOrder ?? add.sourceOrder });
      }
    }

    return {
      candidateDetails: reindexSortOrder(sortByDisplayOrder(rawCandidate)),
      employment,
      education,
      familyDetails: reindexSortOrder(sortByDisplayOrder(rawFamily)),
      contactDetails: reindexSortOrder(sortByDisplayOrder(rawContact)),
    };
  }

  // Legacy v0 personalInfo model
  const legacy = deriveFromLegacyPersonalInfo(biodata.personalInfo);
  return {
    candidateDetails: legacy.candidateDetails,
    employment,
    education,
    familyDetails: legacy.familyDetails,
    contactDetails: legacy.contactDetails,
  };
}

/**
 * Builds the 5-group Preview model from authoritative StructuredBiodata JSON,
 * excluding empty rows and keeping each section in its saved display order.
 */
export function buildBiodataPreviewViewModel(
  biodata: StructuredBiodata
): FourSectionProfileViewModel {
  const normalized = normalizeBiodataSections(biodata);

  return {
    name: biodata.fullName.trim(),
    candidateNameLabel: biodata.candidateNameLabel,
    candidateDetails: normalized.candidateDetails
      .filter((d) => d.label.trim() && d.value.trim())
      .map((d) => ({ id: d.id, label: d.label.trim(), value: d.value.trim() })),
    employment: normalized.employment.filter(
      (e) => e.designation.trim() || e.employer?.trim() || e.location?.trim() || e.duration?.trim()
    ),
    education: normalized.education.filter(
      (e) => e.qualification.trim() || e.specialization?.trim() || e.institution?.trim() || e.graduationYear?.trim()
    ),
    familyDetails: normalized.familyDetails
      .filter((f) => f.label.trim() && f.value.trim())
      .map((f) => ({ id: f.id, label: f.label.trim(), value: f.value.trim() })),
    contactDetails: normalized.contactDetails
      .filter((c) => c.label.trim() && c.value.trim())
      .map((c) => ({ id: c.id, label: c.label.trim(), value: c.value.trim() })),
  };
}

/**
 * Groups persisted `ProfileDetailItem[]` (from ProfileRecord or PublicProfileItem)
 * back into Candidate, Employment, Education, Family, and Contact sections in saved `sortOrder`,
 * ensuring Preview and Approved Public / Detail Profile views render identically.
 */
export function groupProfileDetailsIntoFourSections(
  name: string,
  details: Array<{
    id: string;
    label: string;
    value: string;
    section?: ProfileDetailSection;
    sortOrder?: number;
  }>
): {
  name: string;
  candidateDetails: Array<{ id: string; label: string; value: string }>;
  employmentDetails: Array<{ id: string; label: string; value: string }>;
  educationDetails: Array<{ id: string; label: string; value: string }>;
  familyDetails: Array<{ id: string; label: string; value: string }>;
  contactDetails: Array<{ id: string; label: string; value: string }>;
} {
  const sorted = [...details]
    .map((d, idx) => ({ d, idx }))
    .sort((a, b) => {
      const oA = a.d.sortOrder ?? Number.MAX_SAFE_INTEGER;
      const oB = b.d.sortOrder ?? Number.MAX_SAFE_INTEGER;
      if (oA !== oB) return oA - oB;
      return a.idx - b.idx;
    })
    .map((x) => x.d);

  const candidateDetails: Array<{ id: string; label: string; value: string }> = [];
  const employmentDetails: Array<{ id: string; label: string; value: string }> = [];
  const educationDetails: Array<{ id: string; label: string; value: string }> = [];
  const familyDetails: Array<{ id: string; label: string; value: string }> = [];
  const contactDetails: Array<{ id: string; label: string; value: string }> = [];

  for (const item of sorted) {
    let section = item.section;
    if (!section) {
      const lower = item.label.trim().toLowerCase();
      if (isContactDetailLabel(item.label)) {
        section = "contact";
      } else if (isFamilyDetailLabel(item.label)) {
        section = "family";
      } else if (
        lower === "occupation" ||
        lower === "company" ||
        lower === "work location" ||
        lower === "experience" ||
        lower.startsWith("previous role") ||
        lower.startsWith("employment")
      ) {
        section = "employment";
      } else if (
        lower === "education" ||
        lower === "qualification" ||
        lower === "specialization" ||
        lower === "college" ||
        lower === "graduation year" ||
        lower.startsWith("education (")
      ) {
        section = "education";
      } else {
        section = "candidate";
      }
    } else if (section === "candidate" && isFamilyDetailLabel(item.label)) {
      // Legacy 4-section ProfileRecord items marked as "candidate" route cleanly to Family Details
      section = "family";
    }

    const row = { id: item.id, label: item.label, value: item.value };
    if (section === "employment") employmentDetails.push(row);
    else if (section === "education") educationDetails.push(row);
    else if (section === "family") familyDetails.push(row);
    else if (section === "contact") contactDetails.push(row);
    else candidateDetails.push(row);
  }

  return {
    name,
    candidateDetails,
    employmentDetails,
    educationDetails,
    familyDetails,
    contactDetails,
  };
}

export const groupProfileDetailsIntoSections = groupProfileDetailsIntoFourSections;

/**
 * Helper to preserve legacy alias for existing imports if needed.
 */
export const sortBySourceOrder = sortByDisplayOrder;
export type ProfileDetailWithSection = ProfileDetailItem;
