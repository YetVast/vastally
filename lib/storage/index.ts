import path from "path";
import type { UnitDataScope } from "@/lib/db";
import { hasVmvStorageBucket } from "@/lib/db/firebase-registry";
import { HttpError } from "@/lib/errors";
import { resolveConfiguredTestDbPath } from "@/lib/test-data/environment";
import { DEFAULT_LEGACY_UNIT_ID } from "@/lib/vmv/slug";
import { FirebasePrivateDocumentStorage } from "./firebase-storage";
import { LocalPrivateDocumentStorage } from "./local-storage";
import type { IDocumentStorage } from "./types";

export { LocalPrivateDocumentStorage };

let storageForTesting: IDocumentStorage | null = null;

/**
 * Where a bureau's private documents are kept. In production that must be a storage bucket: a
 * server there forgets its own disk within minutes, so saving to it would lose the files.
 */
export function getDocumentStorage(unit: UnitDataScope): IDocumentStorage {
  if (storageForTesting) return storageForTesting;
  const isFirstBureau = unit.unitId === DEFAULT_LEGACY_UNIT_ID || unit.isLegacyDefaultUnit;
  const folder = isFirstBureau ? "" : `units/${unit.unitId}/`;
  if (hasVmvStorageBucket()) return new FirebasePrivateDocumentStorage(folder);
  if (process.env.NODE_ENV === "production") {
    throw new HttpError(
      503,
      "Document storage is not set up. Please contact your administrator.",
      "DOCUMENT_STORAGE_UNAVAILABLE"
    );
  }
  // Beside the folder of the local test database, because the two belong together.
  const databaseFolder = path.dirname(resolveConfiguredTestDbPath());
  return new LocalPrivateDocumentStorage(
    path.join(path.dirname(databaseFolder), "private-documents", folder)
  );
}

export function setDocumentStorageForTesting(storage: IDocumentStorage | null): void {
  storageForTesting = storage;
}
