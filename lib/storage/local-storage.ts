import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import type { IDocumentStorage, StoredDocument } from "./types";

const isMissing = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";

/** Keeps documents in a folder on this computer, for development and tests. */
export class LocalPrivateDocumentStorage implements IDocumentStorage {
  constructor(private readonly folder: string) {}

  async saveDocument(
    buffer: Buffer,
    fileName: string,
    mimeType: string,
    userId: string
  ): Promise<string> {
    const extension = path.extname(fileName) || ".bin";
    const key = `${userId}_${Date.now()}_${crypto.randomBytes(16).toString("hex")}${extension}`;
    const filePath = this.resolve(key);
    await fs.mkdir(this.folder, { recursive: true });
    await fs.writeFile(filePath, buffer);
    await fs.writeFile(`${filePath}.meta.json`, JSON.stringify({ fileName, mimeType, userId }));
    return key;
  }

  async getDocument(storagePath: string): Promise<StoredDocument | null> {
    const filePath = this.resolve(storagePath);
    try {
      const buffer = await fs.readFile(filePath);
      const details = JSON.parse(await fs.readFile(`${filePath}.meta.json`, "utf-8"));
      return {
        buffer,
        mimeType: details.mimeType,
        fileName: details.fileName ?? details.originalFileName,
      };
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }

  async deleteDocument(storagePath: string): Promise<void> {
    const filePath = this.resolve(storagePath);
    await fs.rm(filePath, { force: true });
    await fs.rm(`${filePath}.meta.json`, { force: true });
  }

  /** Only the last part of a path counts, so nothing outside the folder can be reached. */
  private resolve(storagePath: string): string {
    return path.join(this.folder, path.basename(storagePath));
  }
}
