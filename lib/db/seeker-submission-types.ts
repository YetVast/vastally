import {
  SeekerSubmissionRecord,
  SeekerSubmissionStatus,
} from "@/types/seeker";

export interface ISeekerSubmissionStore {
  generateSubmissionId?(): string;
  saveSubmission(submission: SeekerSubmissionRecord): Promise<void>;
  getSubmissionById(submissionId: string): Promise<SeekerSubmissionRecord | null>;
  getActiveSubmissionByUserId(userId: string): Promise<SeekerSubmissionRecord | null>;
  listAllSubmissions(status?: SeekerSubmissionStatus, includeTest?: boolean): Promise<SeekerSubmissionRecord[]>;
  listSubmissionsByUserId(userId: string): Promise<SeekerSubmissionRecord[]>;
  hasActivePendingSubmission(userId: string): Promise<boolean>;
  deleteSubmissionById?(submissionId: string): Promise<void>;
  deleteTestSubmissions?(): Promise<void>;
  clearAll?(): Promise<void>;
}
