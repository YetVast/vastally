import { ISeekerSubmissionStore } from "./seeker-submission-types";
import { SeekerSubmissionRecord, SeekerSubmissionStatus } from "@/types/seeker";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

function initFirebase() {
  if (!getApps().length) {
    const projectId = process.env.FIREBASE_PROJECT_ID;
    const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
    const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");
    if (projectId && clientEmail && privateKey) {
      initializeApp({ credential: cert({ projectId, clientEmail, privateKey }) });
    } else {
      initializeApp();
    }
  }
}

export class FirestoreSeekerSubmissionStore implements ISeekerSubmissionStore {
  private db: FirebaseFirestore.Firestore;
  private readonly collectionName = "seeker_submissions";

  constructor() {
    initFirebase();
    this.db = getFirestore();
  }

  generateSubmissionId(): string {
    return this.db.collection(this.collectionName).doc().id;
  }

  async saveSubmission(submission: SeekerSubmissionRecord): Promise<void> {
    await this.db.collection(this.collectionName).doc(submission.submissionId).set(submission);
  }

  async getSubmissionById(submissionId: string): Promise<SeekerSubmissionRecord | null> {
    const snap = await this.db.collection(this.collectionName).doc(submissionId).get();
    if (!snap.exists) return null;
    return snap.data() as SeekerSubmissionRecord;
  }

  async getActiveSubmissionByUserId(userId: string): Promise<SeekerSubmissionRecord | null> {
    const snap = await this.db
      .collection(this.collectionName)
      .where("uid", "==", userId)
      .get();
    if (snap.empty) return null;
    const records = snap.docs
      .map((d) => d.data() as SeekerSubmissionRecord)
      .filter((r) => !r.isTestSubmission && r.profileStatus !== "REJECTED")
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return records[0] ?? null;
  }

  async listAllSubmissions(
    status?: SeekerSubmissionStatus,
    includeTest = false
  ): Promise<SeekerSubmissionRecord[]> {
    const snap = await this.db
      .collection(this.collectionName)
      .orderBy("createdAt", "desc")
      .get();
    let results = snap.docs.map((d) => d.data() as SeekerSubmissionRecord);
    if (!includeTest) {
      results = results.filter((r) => !r.isTestSubmission);
    }
    if (status) {
      results = results.filter((r) => r.profileStatus === status);
    }
    return results;
  }

  async listSubmissionsByUserId(userId: string): Promise<SeekerSubmissionRecord[]> {
    const snap = await this.db
      .collection(this.collectionName)
      .where("uid", "==", userId)
      .get();
    return snap.docs
      .map((d) => d.data() as SeekerSubmissionRecord)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  async hasActivePendingSubmission(userId: string): Promise<boolean> {
    const snap = await this.db
      .collection(this.collectionName)
      .where("uid", "==", userId)
      .get();
    return snap.docs
      .map((d) => d.data() as SeekerSubmissionRecord)
      .some((r) => !r.isTestSubmission && r.profileStatus === "PENDING_REVIEW");
  }

  async deleteSubmissionById(submissionId: string): Promise<void> {
    await this.db.collection(this.collectionName).doc(submissionId).delete();
  }

  async deleteTestSubmissions(): Promise<void> {
    const snap = await this.db
      .collection(this.collectionName)
      .where("isTestSubmission", "==", true)
      .get();
    const batch = this.db.batch();
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  }
}
