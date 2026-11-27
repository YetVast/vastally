import { ISeekerSubmissionStore } from "./seeker-submission-types";
import { SeekerSubmissionRecord, SeekerSubmissionStatus } from "@/types/seeker";
import crypto from "crypto";

export class InMemorySeekerSubmissionStore implements ISeekerSubmissionStore {
  private records = new Map<string, SeekerSubmissionRecord>();

  generateSubmissionId(): string {
    return crypto.randomBytes(10).toString("hex");
  }

  async saveSubmission(submission: SeekerSubmissionRecord): Promise<void> {
    this.records.set(submission.submissionId, { ...submission });
  }

  async getSubmissionById(submissionId: string): Promise<SeekerSubmissionRecord | null> {
    return this.records.get(submissionId) ?? null;
  }

  async getActiveSubmissionByUserId(userId: string): Promise<SeekerSubmissionRecord | null> {
    for (const record of this.records.values()) {
      if (
        record.uid === userId &&
        !record.isTestSubmission &&
        record.profileStatus !== "REJECTED"
      ) {
        return record;
      }
    }
    return null;
  }

  async listAllSubmissions(
    status?: SeekerSubmissionStatus,
    includeTest = false
  ): Promise<SeekerSubmissionRecord[]> {
    let results = Array.from(this.records.values());
    if (!includeTest) {
      results = results.filter((r) => !r.isTestSubmission);
    }
    if (status) {
      results = results.filter((r) => r.profileStatus === status);
    }
    return results.sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }

  async listSubmissionsByUserId(userId: string): Promise<SeekerSubmissionRecord[]> {
    return Array.from(this.records.values())
      .filter((r) => r.uid === userId)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  async hasActivePendingSubmission(userId: string): Promise<boolean> {
    for (const record of this.records.values()) {
      if (
        record.uid === userId &&
        !record.isTestSubmission &&
        record.profileStatus === "PENDING_REVIEW"
      ) {
        return true;
      }
    }
    return false;
  }

  async deleteTestSubmissions(): Promise<void> {
    for (const [id, record] of this.records.entries()) {
      if (record.isTestSubmission) {
        this.records.delete(id);
      }
    }
  }

  async clearAll(): Promise<void> {
    this.records.clear();
  }
}
