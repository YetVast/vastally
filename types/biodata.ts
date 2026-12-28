/**
 * How the candidate's name got here. `uncertain`: a document had several, and somebody still has
 * to say which one is right.
 */
export type NameSource = "extracted" | "user_entered" | "user_modified" | "uncertain" | "missing";

export interface EducationEntry {
  id: string;
  qualification: string;
  institution?: string;
  graduationYear?: string;
  specialization?: string;
}

export interface EmploymentEntry {
  id: string;
  designation: string;
  employer?: string;
  location?: string;
  duration?: string;
  experienceYears?: string;
}

export interface FamilyDetailEntry {
  id: string;
  label: string;
  value: string;
  relation?: string;
}

export interface BiodataDetailEntry {
  id: string;
  label: string;
  value: string;
  /** `YYYY-MM-DD`, on a row with the date of birth. */
  dateValue?: string;
  /** 24-hour `HH:MM`, on a row with the time of birth. */
  timeValue?: string;
  /** The day and the month of the date could be the other way around. */
  isAmbiguous?: boolean;
}

/** A line of a document that could not be matched to anything. */
export interface UnclassifiedBiodataItem {
  id: string;
  text: string;
  section?: string;
}

/** The rows of each section are kept in the order in which they are shown. */
export interface BiodataSections {
  candidateDetails: BiodataDetailEntry[];
  employment: EmploymentEntry[];
  familyDetails: FamilyDetailEntry[];
  education: EducationEntry[];
  contactDetails: BiodataDetailEntry[];
}

export interface StructuredBiodata extends BiodataSections {
  fullName: string;
  /** What the document calls the name, such as "Bride's Name". */
  candidateNameLabel?: string;
  /** Every name that could be the candidate's. */
  candidateNames: string[];
  unclassifiedFields: UnclassifiedBiodataItem[];
  provenance: { fullName?: { status: NameSource } };
  rawExtractedText: string;
}
