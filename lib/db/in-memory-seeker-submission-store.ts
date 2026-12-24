import { isNotVerifiedLikeStatus } from "@/lib/seeker/status";
import { ISeekerSubmissionStore } from "./seeker-submission-types";
import { SeekerSubmissionRecord, SeekerSubmissionStatus } from "@/types/seeker";
import crypto from "crypto";

export class InMemorySeekerSubmissionStore implements ISeekerSubmissionStore {
  private records = new Map<string, SeekerSubmissionRecord>();

  exportSnapshot(): Record<string, SeekerSubmissionRecord> {
    return Object.fromEntries(
      Array.from(this.records.entries()).map(([k, v]) => [k, JSON.parse(JSON.stringify(v))])
    );
  }

  importSnapshot(data: Record<string, SeekerSubmissionRecord>): void {
    this.records.clear();
    for (const [k, v] of Object.entries(data || {})) {
      this.records.set(k, JSON.parse(JSON.stringify(v)));
    }
  }

  generateSubmissionId(): string {
    return crypto.randomBytes(10).toString("hex");
  }

  async saveSubmission(submission: SeekerSubmissionRecord): Promise<void> {
    this.records.set(submission.submissionId, JSON.parse(JSON.stringify(submission)));
  }

  async getSubmissionById(submissionId: string): Promise<SeekerSubmissionRecord | null> {
    const rec = this.records.get(submissionId);
    return rec ? JSON.parse(JSON.stringify(rec)) : null;
  }

  async getActiveSubmissionByUserId(userId: string): Promise<SeekerSubmissionRecord | null> {
    for (const record of this.records.values()) {
      if (
        record.uid === userId &&
        !record.isTestSubmission &&
        record.profileStatus !== "REJECTED"
      ) {
        return JSON.parse(JSON.stringify(record));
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
      if (status === "NOT_VERIFIED") {
        results = results.filter((r) => isNotVerifiedLikeStatus(r.profileStatus));
      } else {
        results = results.filter((r) => r.profileStatus === status);
      }
    }
    return results
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .map((r) => JSON.parse(JSON.stringify(r)));
  }

  async listSubmissionsByUserId(userId: string): Promise<SeekerSubmissionRecord[]> {
    return Array.from(this.records.values())
      .filter((r) => r.uid === userId)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .map((r) => JSON.parse(JSON.stringify(r)));
  }

  async hasActivePendingSubmission(userId: string): Promise<boolean> {
    for (const record of this.records.values()) {
      if (
        record.uid === userId &&
        !record.isTestSubmission &&
        isNotVerifiedLikeStatus(record.profileStatus)
      ) {
        return true;
      }
    }
    return false;
  }

  async deleteSubmissionById(submissionId: string): Promise<void> {
    this.records.delete(submissionId);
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
