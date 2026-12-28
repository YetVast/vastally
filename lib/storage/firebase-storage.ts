import crypto from "crypto";
import path from "path";
import { getVmvStorageBucket } from "@/lib/db/firebase-registry";
import type { IDocumentStorage, StoredDocument } from "./types";

/** Keeps documents in a private Firebase Storage bucket, one folder per bureau. */
export class FirebasePrivateDocumentStorage implements IDocumentStorage {
  private readonly bucket = getVmvStorageBucket();

  constructor(private readonly folder: string) {}

  async saveDocument(
    buffer: Buffer,
    fileName: string,
    mimeType: string,
    userId: string
  ): Promise<string> {
    const name = `${Date.now()}_${crypto.randomBytes(16).toString("hex")}`;
    const extension = path.extname(fileName) || ".bin";
    const storagePath = `${this.folder}private_documents/${userId}/${name}${extension}`;
    await this.bucket.file(storagePath).save(buffer, {
      metadata: {
        contentType: mimeType,
        metadata: { originalFileName: fileName, userId, uploadedAt: new Date().toISOString() },
      },
      private: true,
      resumable: false,
    });
    return storagePath;
  }

  async getDocument(storagePath: string): Promise<StoredDocument | null> {
    const file = this.bucket.file(storagePath);
    const [exists] = await file.exists();
    if (!exists) return null;
    const [[buffer], [metadata]] = await Promise.all([file.download(), file.getMetadata()]);
    return {
      buffer,
      mimeType: metadata.contentType || "application/octet-stream",
      fileName: String(metadata.metadata?.originalFileName || path.basename(storagePath)),
    };
  }

  async deleteDocument(storagePath: string): Promise<void> {
    await this.bucket.file(storagePath).delete({ ignoreNotFound: true });
  }
}
