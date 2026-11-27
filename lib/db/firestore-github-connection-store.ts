import { IGitHubConnectionStore } from "./github-connection-types";
import { GitHubConnectionRecord } from "@/types/seeker";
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

export class FirestoreGitHubConnectionStore implements IGitHubConnectionStore {
  private db: FirebaseFirestore.Firestore;
  private readonly collectionName = "app_integrations";
  private readonly docId = "github_storage";

  constructor() {
    initFirebase();
    this.db = getFirestore();
  }

  async getConnection(): Promise<GitHubConnectionRecord | null> {
    const snap = await this.db.collection(this.collectionName).doc(this.docId).get();
    if (!snap.exists) return null;
    return snap.data() as GitHubConnectionRecord;
  }

  async saveConnection(connection: GitHubConnectionRecord): Promise<void> {
    await this.db.collection(this.collectionName).doc(this.docId).set(connection);
  }

  async deleteConnection(): Promise<void> {
    await this.db.collection(this.collectionName).doc(this.docId).delete();
  }
}
