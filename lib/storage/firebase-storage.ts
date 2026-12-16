import path from "path";
import crypto from "crypto";
import { IDocumentStorage, StoredDocument } from "./types";
import { getUnitStorageBucket } from "@/lib/db/firebase-registry";
import { DEFAULT_LEGACY_UNIT_ID } from "@/lib/vmv/slug";
import type { UnitDataStoreConfig } from "@/types/vmv";

export interface StorageUnitScope {
  unitId: string;
  isLegacyDefaultUnit?: boolean;
  dataStoreConfig?: UnitDataStoreConfig;
}

/**
 * Production Firebase / Google Cloud Storage adapter for private document persistence.
 * Uploads files to a private storage bucket without public access URLs.
 */
export class FirebasePrivateDocumentStorage implements IDocumentStorage {
  private bucket: any;
  private pathPrefix: string;

  constructor(scope?: StorageUnitScope) {
    this.bucket = getUnitStorageBucket(scope?.unitId, scope?.dataStoreConfig);
    if (
      scope &&
      scope.unitId !== DEFAULT_LEGACY_UNIT_ID &&
      !scope.isLegacyDefaultUnit &&
      scope.dataStoreConfig?.mode !== "dedicated_firebase_app"
    ) {
      this.pathPrefix = `units/${scope.unitId}/`;
    } else {
      this.pathPrefix = "";
    }
  }

  async saveDocument(
    buffer: Buffer,
    fileName: string,
    mimeType: string,
    userId: string
  ): Promise<string> {
    const timestamp = Date.now();
    const randomHex = crypto.randomBytes(16).toString("hex");
    const safeExt = path.extname(fileName) || ".bin";
    const storagePath = `${this.pathPrefix}private_documents/${userId}/${timestamp}_${randomHex}${safeExt}`;

    const file = this.bucket.file(storagePath);

    await file.save(buffer, {
      metadata: {
        contentType: mimeType,
        metadata: {
          originalFileName: fileName,
          userId,
          uploadedAt: new Date().toISOString(),
          fileSize: buffer.byteLength,
        },
      },
      private: true,
      resumable: false,
    });

    return storagePath;
  }

  async getDocument(storagePath: string): Promise<StoredDocument | null> {
    try {
      const file = this.bucket.file(storagePath);
      const [exists] = await file.exists();
      if (!exists) return null;

      const [buffer] = await file.download();
      const [metadata] = await file.getMetadata();

      const mimeType = metadata.contentType || "application/octet-stream";
      const fileName =
        metadata.metadata?.originalFileName || path.basename(storagePath);

      return {
        buffer,
        mimeType,
        fileName,
      };
    } catch (err) {
      console.error("Error retrieving document from Firebase Storage:", err);
      return null;
    }
  }
}
