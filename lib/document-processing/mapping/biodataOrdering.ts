import {
  BiodataDetailEntry,
  EducationEntry,
  EmploymentEntry,
  PersonalInfo,
  StructuredBiodata,
} from "@/types/biodata";
import { ProfileDetailItem, ProfileDetailSection } from "@/types/profile";
import { generatePrefixedId } from "@/lib/utils/uuid";

export interface NormalizedBiodataSections {
  candidateDetails: BiodataDetailEntry[];
  employment: EmploymentEntry[];
  education: EducationEntry[];
  contactDetails: BiodataDetailEntry[];
}

export interface FourSectionProfileViewModel {
  name: string;
  candidateNameLabel?: string;
  candidateDetails: Array<{ id: string; label: string; value: string }>;
  employment: EmploymentEntry[];
  education: EducationEntry[];
  contactDetails: Array<{ id: string; label: string; value: string }>;
}

const CONTACT_LABEL_REGEX =
  /^(?:phone(?:\s*(?:no\.?|number))?|mobile(?:\s*(?:no\.?|number))?|contact(?:\s*(?:no\.?|numbers?))?|office\s*contact|work\s*(?:phone|contact)|home\s*(?:phone|contact)|alt(?:ernate)?\s*(?:phone|mobile|contact(?:\s*no\.?)?)|secondary\s*(?:phone|mobile|contact)|whatsapp(?:\s*(?:no\.?|number))?|tel(?:ephone)?|e-?mail(?:\s*(?:id|address))?|address|residential\s*address|permanent\s*address|present\s*address|current\s*address|home\s*address|full\s*address|communication\s*address|correspondence\s*address)$/i;

export function isContactDetailLabel(label: string): boolean {
  return CONTACT_LABEL_REGEX.test(label.trim());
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
  contactDetails: BiodataDetailEntry[];
} {
  const candidateDetails: BiodataDetailEntry[] = [];
  const contactDetails: BiodataDetailEntry[] = [];
  let cOrder = 1;
  let ctOrder = 1;

  const pushCandidate = (label: string, val?: string, extra?: Partial<BiodataDetailEntry>) => {
    const trimmed = val?.trim();
    if (!trimmed) return;
    candidateDetails.push({
      id: generatePrefixedId("legacy-cand"),
      label,
      value: trimmed,
      sortOrder: cOrder++,
      fieldKind: "text",
      ...extra,
    });
  };

  const pushContact = (label: string, val?: string) => {
    const trimmed = val?.trim();
    if (!trimmed) return;
    contactDetails.push({
      id: generatePrefixedId("legacy-contact"),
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
  pushCandidate("Family Background", personalInfo.familyBackground);
  pushCandidate("Personal Description", personalInfo.personalDescription);

  for (const cf of personalInfo.customFields || []) {
    if (isContactDetailLabel(cf.label)) {
      pushContact(cf.label, cf.value);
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

  return { candidateDetails, contactDetails };
}

/**
 * Normalizes any persisted or newly parsed StructuredBiodata (v0, v2, or current 4-section)
 * into clean, display-ordered 4-section collections without data loss or duplication.
 */
export function normalizeBiodataSections(biodata: StructuredBiodata): NormalizedBiodataSections {
  const employment = reindexSortOrder(sortByDisplayOrder(biodata.employment || []));
  const education = reindexSortOrder(sortByDisplayOrder(biodata.education || []));

  // Current 4-section model
  if (biodata.candidateDetails !== undefined || biodata.contactDetails !== undefined) {
    return {
      candidateDetails: reindexSortOrder(sortByDisplayOrder(biodata.candidateDetails || [])),
      employment,
      education,
      contactDetails: reindexSortOrder(sortByDisplayOrder(biodata.contactDetails || [])),
    };
  }

  // Previous v2 model (additionalDetails + familyDetails)
  if (biodata.additionalDetails !== undefined || (biodata.familyDetails && biodata.familyDetails.length > 0)) {
    const rawCandidate: BiodataDetailEntry[] = [];
    const rawContact: BiodataDetailEntry[] = [];

    for (const fam of biodata.familyDetails || []) {
      rawCandidate.push({
        id: fam.id,
        label: fam.label,
        value: fam.value,
        sourceOrder: fam.sourceOrder,
        sortOrder: fam.sortOrder ?? fam.sourceOrder,
        fieldKind: "text",
      });
    }

    for (const add of biodata.additionalDetails || []) {
      if (isContactDetailLabel(add.label)) {
        rawContact.push({ ...add, sortOrder: add.sortOrder ?? add.sourceOrder });
      } else {
        rawCandidate.push({ ...add, sortOrder: add.sortOrder ?? add.sourceOrder });
      }
    }

    return {
      candidateDetails: reindexSortOrder(sortByDisplayOrder(rawCandidate)),
      employment,
      education,
      contactDetails: reindexSortOrder(sortByDisplayOrder(rawContact)),
    };
  }

  // Legacy v0 personalInfo model
  const legacy = deriveFromLegacyPersonalInfo(biodata.personalInfo);
  return {
    candidateDetails: legacy.candidateDetails,
    employment,
    education,
    contactDetails: legacy.contactDetails,
  };
}

/**
 * Builds the 4-group Preview model from authoritative StructuredBiodata JSON,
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
    contactDetails: normalized.contactDetails
      .filter((c) => c.label.trim() && c.value.trim())
      .map((c) => ({ id: c.id, label: c.label.trim(), value: c.value.trim() })),
  };
}

/**
 * Groups persisted `ProfileDetailItem[]` (from ProfileRecord or PublicProfileItem)
 * back into the exact 4 logical sections in saved `sortOrder`, ensuring Preview and
 * Approved Public / Detail Profile views render identically.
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
  const contactDetails: Array<{ id: string; label: string; value: string }> = [];

  for (const item of sorted) {
    let section = item.section;
    if (!section) {
      const lower = item.label.trim().toLowerCase();
      if (isContactDetailLabel(item.label)) {
        section = "contact";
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
    }

    const row = { id: item.id, label: item.label, value: item.value };
    if (section === "employment") employmentDetails.push(row);
    else if (section === "education") educationDetails.push(row);
    else if (section === "contact") contactDetails.push(row);
    else candidateDetails.push(row);
  }

  return {
    name,
    candidateDetails,
    employmentDetails,
    educationDetails,
    contactDetails,
  };
}

/**
 * Helper to preserve legacy alias for existing imports if needed.
 */
export const sortBySourceOrder = sortByDisplayOrder;
export type ProfileDetailWithSection = ProfileDetailItem;
