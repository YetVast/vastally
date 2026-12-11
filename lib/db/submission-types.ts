import { DocumentSubmissionRecord, SubmissionStatus } from "@/types/submission";

export interface ISubmissionStore {
  saveSubmission(submission: DocumentSubmissionRecord): Promise<void>;
  getSubmissionById(submissionId: string): Promise<DocumentSubmissionRecord | null>;
  listSubmissionsByUserId(userId: string): Promise<DocumentSubmissionRecord[]>;
  listAllSubmissions(status?: SubmissionStatus): Promise<DocumentSubmissionRecord[]>;
  hasActivePendingSubmission(userId: string): Promise<boolean>;
  deleteSubmissionById?(submissionId: string): Promise<void>;
  clearAll?(): Promise<void>;
}
