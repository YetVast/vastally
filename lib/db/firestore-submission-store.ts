import { LEGACY_NOT_VERIFIED_STATUSES } from "@/lib/seeker/status";
import { DocumentSubmissionRecord, SubmissionStatus } from "@/types/submission";
import { ISubmissionStore } from "./submission-types";
import { getDefaultFirestore } from "./firebase-registry";
import type { FirestoreStoreScopeOptions } from "./firestore-store";

export class FirestoreSubmissionStore implements ISubmissionStore {
  private db: FirebaseFirestore.Firestore;
  private collectionName: string;

  constructor(scope?: FirestoreStoreScopeOptions) {
    this.db = scope?.db ?? getDefaultFirestore();
    this.collectionName = `${scope?.collectionPrefix ?? ""}document_submissions`;
  }

  async saveSubmission(submission: DocumentSubmissionRecord): Promise<void> {
    const docRef = this.db.collection(this.collectionName).doc(submission.submissionId);
    await docRef.set(submission);
  }

  async getSubmissionById(submissionId: string): Promise<DocumentSubmissionRecord | null> {
    const docRef = this.db.collection(this.collectionName).doc(submissionId);
    const snap = await docRef.get();
    if (!snap.exists) return null;
    return snap.data() as DocumentSubmissionRecord;
  }

  async listSubmissionsByUserId(userId: string): Promise<DocumentSubmissionRecord[]> {
    const snap = await this.db
      .collection(this.collectionName)
      .where("userId", "==", userId)
      .orderBy("createdAt", "desc")
      .get();

    return snap.docs.map((d) => d.data() as DocumentSubmissionRecord);
  }

  async listAllSubmissions(status?: SubmissionStatus): Promise<DocumentSubmissionRecord[]> {
    let q: FirebaseFirestore.Query = this.db.collection(this.collectionName);
    if (status) {
      if (status === "NOT_VERIFIED") {
        q = q.where("status", "in", [...LEGACY_NOT_VERIFIED_STATUSES]);
      } else {
        q = q.where("status", "==", status);
      }
    }
    q = q.orderBy("createdAt", "desc");
    const snap = await q.get();
    return snap.docs.map((d) => d.data() as DocumentSubmissionRecord);
  }

  async hasActivePendingSubmission(userId: string): Promise<boolean> {
    const snap = await this.db
      .collection(this.collectionName)
      .where("userId", "==", userId)
      .where("status", "in", [...LEGACY_NOT_VERIFIED_STATUSES])
      .limit(1)
      .get();

    return !snap.empty;
  }

  async deleteSubmissionById(submissionId: string): Promise<void> {
    await this.db.collection(this.collectionName).doc(submissionId).delete();
  }
}
