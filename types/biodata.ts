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

export interface UnclassifiedBiodataItem {
  id: string;
  text: string;
  section?: string;
  pageNumber?: number;
  reason: string;
}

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
  candidateNames: string[];
  personalInfo: PersonalInfo;
  education: EducationEntry[];
  employment: EmploymentEntry[];
  familyDetails?: FamilyDetailEntry[];
  unclassifiedFields?: UnclassifiedBiodataItem[];
  provenance: Record<string, BiodataFieldProvenance>;
  rawExtractedText: string;
}

export interface BiodataValidationResult {
  isValid: boolean;
  errors: Array<{ field: string; message: string }>;
  warnings: Array<{ field: string; message: string }>;
}
