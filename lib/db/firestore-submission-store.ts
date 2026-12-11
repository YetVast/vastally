import { DocumentSubmissionRecord, SubmissionStatus } from "@/types/submission";
import { ISubmissionStore } from "./submission-types";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

export class FirestoreSubmissionStore implements ISubmissionStore {
  private db: FirebaseFirestore.Firestore;
  private collectionName = "document_submissions";

  constructor() {
    if (!getApps().length) {
      const projectId = process.env.FIREBASE_PROJECT_ID;
      const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
      const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");

      if (projectId && clientEmail && privateKey) {
        initializeApp({
          credential: cert({
            projectId,
            clientEmail,
            privateKey,
          }),
        });
      } else {
        initializeApp();
      }
    }
    this.db = getFirestore();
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
      q = q.where("status", "==", status);
    }
    q = q.orderBy("createdAt", "desc");
    const snap = await q.get();
    return snap.docs.map((d) => d.data() as DocumentSubmissionRecord);
  }

  async hasActivePendingSubmission(userId: string): Promise<boolean> {
    const snap = await this.db
      .collection(this.collectionName)
      .where("userId", "==", userId)
      .where("status", "==", "PENDING_REVIEW")
      .limit(1)
      .get();

    return !snap.empty;
  }

  async deleteSubmissionById(submissionId: string): Promise<void> {
    await this.db.collection(this.collectionName).doc(submissionId).delete();
  }
}
