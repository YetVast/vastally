export interface StoredDocument {
  buffer: Buffer;
  mimeType: string;
  fileName: string;
}

export interface IDocumentStorage {
  /**
   * Saves an uploaded document to private storage.
   * Returns a unique private storage path / key.
   */
  saveDocument(
    buffer: Buffer,
    fileName: string,
    mimeType: string,
    userId: string
  ): Promise<string>;

  /**
   * Retrieves a private document by its storage path.
   * Returns null if not found.
   */
  getDocument(storagePath: string): Promise<StoredDocument | null>;
}
