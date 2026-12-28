import type { BiodataSections, StructuredBiodata } from "@/types/biodata";
import type { ProfileDetailSection } from "@/types/profile";
import { isContactDetail, isContactDetailLabel, isFamilyDetailLabel } from "./detailLabels";

interface Row {
  id: string;
  label: string;
  value: string;
}

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const joined = (parts: unknown[]): string => parts.map(text).filter(Boolean).join(" — ");

/** The label of a row about the family. Some records only say which relative it is about. */
function extractFamilyDetailLabel(entry: unknown): string {
  const { label, relation } = (entry ?? {}) as Record<string, unknown>;
  return text(label) || text(relation);
}

/** The value of a row about the family, which in some records is an object with several parts. */
function extractFamilyDetailValue(entry: unknown): string {
  const row = (entry ?? {}) as Record<string, unknown>;
  if (typeof row.value === "string") return row.value.trim();
  const parts = (row.value && typeof row.value === "object" ? row.value : row) as Record<
    string,
    unknown
  >;
  const known = joined([
    parts.name,
    parts.occupation ?? parts.profession,
    parts.details ?? parts.description,
  ]);
  return known || (parts === row ? "" : joined(Object.values(parts)));
}

/** Adds rows that are not there yet, by id or by what they say. */
function withoutRepeats<T extends Row>(rows: T[]): T[] {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const says = `says ${row.label.trim()}::${row.value.trim()}`.toLowerCase();
    if (seen.has(row.id) || (row.value.trim() && seen.has(says))) return false;
    seen.add(row.id).add(says);
    return true;
  });
}

/**
 * The sections of a biodata, with every row where it belongs, whatever section it was typed or
 * read into. Contact details in particular must not stay among the details of the candidate or the
 * family, because everybody in the bureau can see those.
 */
export function normalizeBiodataSections(biodata: Partial<StructuredBiodata>): BiodataSections {
  const candidate = biodata.candidateDetails ?? [];
  const family = (biodata.familyDetails ?? []).map((row, index) => ({
    ...row,
    id: text(row.id) || `fam-${index + 1}`,
    label: extractFamilyDetailLabel(row),
    value: extractFamilyDetailValue(row),
  }));
  const isAboutFamily = (row: Row) => !isContactDetail(row) && isFamilyDetailLabel(row.label);
  return {
    candidateDetails: candidate.filter((row) => !isContactDetail(row) && !isAboutFamily(row)),
    employment: biodata.employment ?? [],
    familyDetails: withoutRepeats([
      ...family.filter((row) => !isContactDetail(row)),
      ...candidate.filter(isAboutFamily),
    ]),
    education: biodata.education ?? [],
    contactDetails: withoutRepeats([
      ...(biodata.contactDetails ?? []),
      ...candidate.filter(isContactDetail),
      ...family.filter(isContactDetail),
    ]),
  };
}

/** What there is to show of a biodata: rows with a label and a value, and jobs and degrees. */
export function listFilledSections(biodata: Partial<StructuredBiodata>): BiodataSections {
  const sections = normalizeBiodataSections(biodata);
  const filledRows = <T extends Row>(rows: T[]) =>
    rows
      .map(({ id, label, value }) => ({ id, label: label.trim(), value: value.trim() }))
      .filter((row) => row.label && row.value);
  const filledRecords = <T extends { id: string }>(records: T[]) =>
    records.filter(({ id: _id, ...fields }) => Object.values(fields).some(text));
  return {
    candidateDetails: filledRows(sections.candidateDetails),
    employment: filledRecords(sections.employment),
    familyDetails: filledRows(sections.familyDetails),
    education: filledRecords(sections.education),
    contactDetails: filledRows(sections.contactDetails),
  };
}

const EMPLOYMENT_LABEL = /^(?:occupation|company|work location|experience|previous role.*|employment.*)$/i;
const EDUCATION_LABEL =
  /^(?:education|qualification|specialization|college|graduation year|education \(.*)$/i;

function sectionOf(row: { label: string; section?: ProfileDetailSection }): ProfileDetailSection {
  const label = row.label.trim();
  if (row.section && row.section !== "candidate") return row.section;
  if (isFamilyDetailLabel(label)) return "family";
  if (row.section) return row.section;
  if (isContactDetailLabel(label)) return "contact";
  if (EMPLOYMENT_LABEL.test(label)) return "employment";
  return EDUCATION_LABEL.test(label) ? "education" : "candidate";
}

/** Sorts the rows of a record of the older `profiles` directory into sections. */
export function groupProfileDetails(
  details: Array<Row & { section?: ProfileDetailSection; sortOrder?: number }>
): Record<ProfileDetailSection, Row[]> {
  const sections: Record<ProfileDetailSection, Row[]> = {
    candidate: [],
    employment: [],
    education: [],
    family: [],
    contact: [],
  };
  const order = (row: { sortOrder?: number }) => row.sortOrder ?? Number.MAX_SAFE_INTEGER;
  for (const row of [...details].sort((a, b) => order(a) - order(b))) {
    sections[sectionOf(row)].push({ id: row.id, label: row.label, value: row.value });
  }
  return sections;
}
