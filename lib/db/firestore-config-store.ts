import { IConfigStore } from "./config-types";
import { VastAllianceConfig } from "@/types/seeker";
import { getDefaultFirestore } from "./firebase-registry";
import type { FirestoreStoreScopeOptions } from "./firestore-store";

export class FirestoreConfigStore implements IConfigStore {
  private db: FirebaseFirestore.Firestore;
  private readonly collectionName: string;
  private readonly docId = "vastalliance_config";

  constructor(scope?: FirestoreStoreScopeOptions) {
    this.db = scope?.db ?? getDefaultFirestore();
    this.collectionName = `${scope?.collectionPrefix ?? ""}app_config`;
  }

  async getConfig(): Promise<VastAllianceConfig | null> {
    const snap = await this.db.collection(this.collectionName).doc(this.docId).get();
    if (!snap.exists) return null;
    return snap.data() as VastAllianceConfig;
  }

  async saveConfig(config: VastAllianceConfig): Promise<void> {
    await this.db.collection(this.collectionName).doc(this.docId).set(config);
  }
}
