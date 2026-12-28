export interface StoredDocument {
  buffer: Buffer;
  mimeType: string;
  fileName: string;
}

/** Private files that are never reachable by a public address. */
export interface IDocumentStorage {
  /** Returns the path under which the document can be read again. */
  saveDocument(
    buffer: Buffer,
    fileName: string,
    mimeType: string,
    userId: string
  ): Promise<string>;

  /** `null` when there is no such document; any other problem is an error. */
  getDocument(storagePath: string): Promise<StoredDocument | null>;

  /** Does nothing when the document is already gone. */
  deleteDocument(storagePath: string): Promise<void>;
}
