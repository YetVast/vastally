import { IGitHubConnectionStore } from "./github-connection-types";
import { GitHubConnectionRecord } from "@/types/seeker";
import { getDefaultFirestore } from "./firebase-registry";
import type { FirestoreStoreScopeOptions } from "./firestore-store";

export class FirestoreGitHubConnectionStore implements IGitHubConnectionStore {
  private db: FirebaseFirestore.Firestore;
  private readonly collectionName: string;
  private readonly docId = "github_storage";

  constructor(scope?: FirestoreStoreScopeOptions) {
    this.db = scope?.db ?? getDefaultFirestore();
    this.collectionName = `${scope?.collectionPrefix ?? ""}app_integrations`;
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
