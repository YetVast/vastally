import { IConfigStore } from "./config-types";
import { VastAllianceConfig } from "@/types/seeker";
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

export class FirestoreConfigStore implements IConfigStore {
  private db: FirebaseFirestore.Firestore;
  private readonly collectionName = "app_config";
  private readonly docId = "vastalliance_config";

  constructor() {
    initFirebase();
    this.db = getFirestore();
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
