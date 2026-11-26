import { StructuredBiodata } from "./biodata";

export type SubmissionStatus = "DRAFT" | "PENDING_REVIEW" | "APPROVED" | "REJECTED";

export interface DocumentSubmissionRecord {
  submissionId: string;
  userId: string;
  userDisplayName: string;
  userEmail: string;
  documentFileName: string;
  documentFileSize: number;
  documentMimeType: string;
  documentStoragePath: string; // Server-only private storage reference
  biodata: StructuredBiodata;
  profileId?: string; // Generated upon approval or association
  status: SubmissionStatus;
  submittedAt: string;
  reviewedAt?: string;
  reviewedBy?: string;
  reviewRemarks?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateSubmissionInput {
  documentFileName: string;
  documentFileSize: number;
  documentMimeType: string;
  documentStoragePath: string;
  biodata: StructuredBiodata;
}

export interface ReviewSubmissionInput {
  action: "APPROVE" | "REJECT";
  remarks?: string;
}
