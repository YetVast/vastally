import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import { IDocumentStorage, StoredDocument } from "./types";
import {
  FirebasePrivateDocumentStorage,
  type StorageUnitScope,
} from "./firebase-storage";
import { DEFAULT_LEGACY_UNIT_ID } from "@/lib/vmv/slug";

/**
 * Local private filesystem document storage.
 * Stores files outside public web root with random secure hash keys.
 */
export class LocalPrivateDocumentStorage implements IDocumentStorage {
  private baseDir: string;

  constructor(customDir?: string) {
    this.baseDir = customDir || path.join(process.cwd(), "data", "private-documents");
  }

  private async ensureDir(): Promise<void> {
    try {
      await fs.mkdir(this.baseDir, { recursive: true });
    } catch {
      // directory exists
    }
  }

  async saveDocument(
    buffer: Buffer,
    fileName: string,
    mimeType: string,
    userId: string
  ): Promise<string> {
    await this.ensureDir();

    const timestamp = Date.now();
    const randomHex = crypto.randomBytes(16).toString("hex");
    const safeExt = path.extname(fileName) || ".bin";
    const storageKey = `${userId}_${timestamp}_${randomHex}${safeExt}`;
    const filePath = path.join(this.baseDir, storageKey);

    const metaPath = `${filePath}.meta.json`;
    const meta = {
      originalFileName: fileName,
      mimeType,
      userId,
      uploadedAt: new Date().toISOString(),
      fileSize: buffer.byteLength,
    };

    await fs.writeFile(filePath, buffer);
    await fs.writeFile(metaPath, JSON.stringify(meta, null, 2), "utf-8");

    return storageKey;
  }

  async getDocument(storagePath: string): Promise<StoredDocument | null> {
    await this.ensureDir();

    // Prevent directory traversal
    const safeKey = path.basename(storagePath);
    const filePath = path.join(this.baseDir, safeKey);
    const metaPath = `${filePath}.meta.json`;

    try {
      const buffer = await fs.readFile(filePath);
      let mimeType = "application/octet-stream";
      let fileName = safeKey;

      try {
        const metaRaw = await fs.readFile(metaPath, "utf-8");
        const meta = JSON.parse(metaRaw);
        if (meta.mimeType) mimeType = meta.mimeType;
        if (meta.originalFileName) fileName = meta.originalFileName;
      } catch {
        // use defaults
      }

      return {
        buffer,
        mimeType,
        fileName,
      };
    } catch {
      return null;
    }
  }
}

function hasFirebase(): boolean {
  return (
    Boolean(process.env.FIREBASE_PROJECT_ID) &&
    (Boolean(process.env.FIREBASE_CLIENT_EMAIL) || Boolean(process.env.GOOGLE_APPLICATION_CREDENTIALS))
  );
}

let storageInstance: IDocumentStorage | null = null;
const unitStorageInstances = new Map<string, IDocumentStorage>();

export function getDocumentStorage(unitScope?: StorageUnitScope | null): IDocumentStorage {
  if (storageInstance && (!unitScope || unitScope.unitId === DEFAULT_LEGACY_UNIT_ID || unitScope.isLegacyDefaultUnit)) {
    return storageInstance;
  }

  if (
    unitScope &&
    unitScope.unitId !== DEFAULT_LEGACY_UNIT_ID &&
    !unitScope.isLegacyDefaultUnit
  ) {
    if (storageInstance && process.env.NODE_ENV === "test") {
      // Allow tests that override global document storage to inject isolated unit dirs if needed
    }
    const existing = unitStorageInstances.get(unitScope.unitId);
    if (existing) return existing;

    if (
      hasFirebase() &&
      (process.env.NODE_ENV === "production" ||
        Boolean(unitScope.dataStoreConfig?.storageBucket) ||
        Boolean(process.env.FIREBASE_STORAGE_BUCKET))
    ) {
      try {
        const inst = new FirebasePrivateDocumentStorage(unitScope);
        unitStorageInstances.set(unitScope.unitId, inst);
        return inst;
      } catch (err) {
        console.warn("Failed to initialize unit FirebasePrivateDocumentStorage, falling back to local private storage:", err);
      }
    }

    const inst = new LocalPrivateDocumentStorage(
      path.join(process.cwd(), "data", "private-documents", "units", unitScope.unitId)
    );
    unitStorageInstances.set(unitScope.unitId, inst);
    return inst;
  }

  if (storageInstance) {
    return storageInstance;
  }

  if (hasFirebase() && (process.env.NODE_ENV === "production" || Boolean(process.env.FIREBASE_STORAGE_BUCKET))) {
    try {
      storageInstance = new FirebasePrivateDocumentStorage();
      return storageInstance;
    } catch (err) {
      console.warn("Failed to initialize FirebasePrivateDocumentStorage, falling back to local private storage:", err);
    }
  }

  storageInstance = new LocalPrivateDocumentStorage();
  return storageInstance;
}

export function setDocumentStorageForTesting(storage: IDocumentStorage | null) {
  storageInstance = storage;
  unitStorageInstances.clear();
}

export function setUnitDocumentStorageForTesting(unitId: string, storage: IDocumentStorage | null) {
  if (!storage) {
    unitStorageInstances.delete(unitId);
  } else {
    unitStorageInstances.set(unitId, storage);
  }
}
