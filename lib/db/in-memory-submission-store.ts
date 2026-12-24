import { isNotVerifiedLikeStatus } from "@/lib/seeker/status";
import { DocumentSubmissionRecord, SubmissionStatus } from "@/types/submission";
import { ISubmissionStore } from "./submission-types";

export class InMemorySubmissionStore implements ISubmissionStore {
  private submissions = new Map<string, DocumentSubmissionRecord>();

  exportSnapshot(): Record<string, DocumentSubmissionRecord> {
    return Object.fromEntries(
      Array.from(this.submissions.entries()).map(([k, v]) => [k, JSON.parse(JSON.stringify(v))])
    );
  }

  importSnapshot(data: Record<string, DocumentSubmissionRecord>): void {
    this.submissions.clear();
    for (const [k, v] of Object.entries(data || {})) {
      this.submissions.set(k, JSON.parse(JSON.stringify(v)));
    }
  }

  async saveSubmission(submission: DocumentSubmissionRecord): Promise<void> {
    this.submissions.set(submission.submissionId, JSON.parse(JSON.stringify(submission)));
  }

  async getSubmissionById(submissionId: string): Promise<DocumentSubmissionRecord | null> {
    const sub = this.submissions.get(submissionId);
    if (!sub) return null;
    return JSON.parse(JSON.stringify(sub));
  }

  async listSubmissionsByUserId(userId: string): Promise<DocumentSubmissionRecord[]> {
    const all = Array.from(this.submissions.values()).filter((s) => s.userId === userId);
    all.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return JSON.parse(JSON.stringify(all));
  }

  async listAllSubmissions(status?: SubmissionStatus): Promise<DocumentSubmissionRecord[]> {
    let all = Array.from(this.submissions.values());
    if (status) {
      if (status === "NOT_VERIFIED") {
        all = all.filter((s) => isNotVerifiedLikeStatus(s.status));
      } else {
        all = all.filter((s) => s.status === status);
      }
    }
    all.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return JSON.parse(JSON.stringify(all));
  }

  async hasActivePendingSubmission(userId: string): Promise<boolean> {
    for (const sub of Array.from(this.submissions.values())) {
      if (sub.userId === userId && isNotVerifiedLikeStatus(sub.status)) {
        return true;
      }
    }
    return false;
  }

  async deleteSubmissionById(submissionId: string): Promise<void> {
    this.submissions.delete(submissionId);
  }

  async clearAll(): Promise<void> {
    this.submissions.clear();
  }
}
