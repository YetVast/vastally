export type FieldSourceStatus =
  | "extracted"
  | "user_entered"
  | "user_modified"
  | "uncertain"
  | "missing";

export type HeuristicConfidenceLevel = "high" | "medium" | "low";

export interface BiodataFieldProvenance {
  field: string;
  sourceText?: string;
  sourceLabel?: string;
  section?: string;
  pageNumber?: number;
  confidence?: HeuristicConfidenceLevel | number;
  confidenceBasis?: string;
  status: FieldSourceStatus;
  isAmbiguous?: boolean;
}

export interface EducationEntry {
  id: string;
  qualification: string;
  institution?: string;
  graduationYear?: string;
  specialization?: string;
  sourceOrder?: number;
  sortOrder?: number;
}

export interface EmploymentEntry {
  id: string;
  designation: string;
  employer?: string;
  location?: string;
  duration?: string;
  experienceYears?: string;
  sourceOrder?: number;
  sortOrder?: number;
}

export interface FamilyDetailEntry {
  id: string;
  label: string;
  value: string;
  relation?: string;
  sourceOrder?: number;
  sortOrder?: number;
}

export type AdditionalFieldKind = "text" | "date" | "time" | "date_time";

export interface BiodataDetailEntry {
  id: string;
  label: string;
  value: string;
  sourceOrder?: number; // Original extracted document order (extraction provenance)
  sortOrder?: number;   // User-customized display order (persisted)
  fieldKind?: AdditionalFieldKind;
  dateValue?: string;   // ISO YYYY-MM-DD for native <input type="date">
  timeValue?: string;   // 24-hour HH:MM for native <input type="time">
  isAmbiguous?: boolean;
  originalValue?: string;
}

export type AdditionalDetailEntry = BiodataDetailEntry;

export interface UnclassifiedBiodataItem {
  id: string;
  text: string;
  section?: string;
  pageNumber?: number;
  sourceOrder?: number;
  reason: string;
}

/**
 * Legacy personalInfo container retained strictly for backward compatibility with
 * pre-existing persisted Firestore submissions. Newly parsed outputs keep this minimal
 * ({ fullName }) without duplicating fields stored in candidateDetails/contactDetails.
 */
export interface PersonalInfo {
  fullName: string;
  dateOfBirth?: string;
  dobIsAmbiguous?: boolean;
  birthTime?: string;
  birthPlace?: string;
  age?: string;
  gender?: string;
  maritalStatus?: string;
  height?: string;
  complexion?: string;
  salary?: string;
  nationality?: string;
  religion?: string;
  community?: string;
  phone?: string;
  phones?: string[];
  email?: string;
  location?: string;
  nativePlace?: string;
  address?: string;
  languages?: string[];
  familyBackground?: string;
  personalDescription?: string;
  customFields?: Array<{ label: string; value: string }>;
}

export interface StructuredBiodata {
  fullName: string;
  candidateNameLabel?: string;
  candidateNames: string[];
  personalInfo: PersonalInfo;
  candidateDetails?: BiodataDetailEntry[];
  employment: EmploymentEntry[];
  education: EducationEntry[];
  contactDetails?: BiodataDetailEntry[];
  // Legacy v2 fields retained optionally for backward-compatible reading of persisted submissions
  familyDetails?: FamilyDetailEntry[];
  additionalDetails?: AdditionalDetailEntry[];
  unclassifiedFields?: UnclassifiedBiodataItem[];
  provenance: Record<string, BiodataFieldProvenance>;
  rawExtractedText: string;
}

export interface BiodataValidationResult {
  isValid: boolean;
  errors: Array<{ field: string; message: string }>;
  warnings: Array<{ field: string; message: string }>;
}
