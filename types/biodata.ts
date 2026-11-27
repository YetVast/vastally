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
}

export interface EmploymentEntry {
  id: string;
  designation: string;
  employer?: string;
  location?: string;
  duration?: string;
  experienceYears?: string;
  sourceOrder?: number;
}

export interface FamilyDetailEntry {
  id: string;
  label: string;
  value: string;
  relation?: string;
  sourceOrder?: number;
}

export type AdditionalFieldKind = "text" | "date" | "time" | "date_time";

export interface AdditionalDetailEntry {
  id: string;
  label: string;
  value: string;
  sourceOrder?: number;
  fieldKind?: AdditionalFieldKind;
  dateValue?: string; // ISO YYYY-MM-DD for native <input type="date">
  timeValue?: string; // 24-hour HH:MM for native <input type="time">
  isAmbiguous?: boolean;
  originalValue?: string;
}

export interface UnclassifiedBiodataItem {
  id: string;
  text: string;
  section?: string;
  pageNumber?: number;
  sourceOrder?: number;
  reason: string;
}

/**
 * Legacy personalInfo container retained for backward compatibility with
 * previously persisted Firestore submissions. New parser outputs store dynamic
 * label-value attributes in `additionalDetails` without duplicating data here.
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
  education: EducationEntry[];
  employment: EmploymentEntry[];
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
