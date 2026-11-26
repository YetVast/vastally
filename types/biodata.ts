export type FieldSourceStatus =
  | "extracted"
  | "user_entered"
  | "user_modified"
  | "uncertain"
  | "missing";

export interface BiodataFieldProvenance {
  field: string;
  sourceText?: string;
  pageNumber?: number;
  confidence?: number;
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
  duration?: string;
  experienceYears?: string;
}

export interface PersonalInfo {
  fullName: string;
  dateOfBirth?: string;
  dobIsAmbiguous?: boolean;
  age?: string;
  gender?: string;
  maritalStatus?: string;
  nationality?: string;
  religion?: string;
  community?: string;
  phone?: string;
  email?: string;
  location?: string;
  nativePlace?: string;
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
  provenance: Record<string, BiodataFieldProvenance>;
  rawExtractedText: string;
}

export interface BiodataValidationResult {
  isValid: boolean;
  errors: Array<{ field: string; message: string }>;
  warnings: Array<{ field: string; message: string }>;
}
