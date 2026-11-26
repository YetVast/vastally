import path from "path";
import crypto from "crypto";
import { IDocumentStorage, StoredDocument } from "./types";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getStorage } from "firebase-admin/storage";

/**
 * Production Firebase / Google Cloud Storage adapter for private document persistence.
 * Uploads files to a private storage bucket without public access URLs.
 */
export class FirebasePrivateDocumentStorage implements IDocumentStorage {
  private bucket: any;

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

    const bucketName = process.env.FIREBASE_STORAGE_BUCKET;
    this.bucket = bucketName ? getStorage().bucket(bucketName) : getStorage().bucket();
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
    const storagePath = `private_documents/${userId}/${timestamp}_${randomHex}${safeExt}`;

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
