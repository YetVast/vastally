/**
 * Files kept in the private central storage repository.
 *
 * - `appData/units/<unitId>/unitdata/`: unit details and selection pictures
 * - `appData/units/<unitId>/seekers/<seekerId>/biodata/`: profile photos and documents
 *
 * The original `vastalliance` unit keeps its files directly under `appData/` (`config/`, `seekers/`).
 */
import type { UnitDataScope } from "@/lib/db";
import { DEFAULT_LEGACY_UNIT_ID } from "@/lib/vmv/slug";
import { unitPaths } from "@/lib/vmv/unit-paths";
import type { SeekerUploadedFile } from "@/types/seeker";
import { openCentralStorage, openPrivateStorage } from "./github-storage-auth";
import { CentralStorageError } from "./yetvast-central-storage-client";

const UNIT_ROOT = "appData";

function assertSafeStoragePath(path: string): string {
  if (
    !path ||
    /[\\\0\r\n]/.test(path) ||
    path.split("/").some((segment) => !segment.trim() || segment === "." || segment === "..")
  ) {
    throw new CentralStorageError("INVALID_STORAGE_PATH");
  }
  return path;
}

function assertSafeSegment(segment: string): string {
  const trimmed = segment.trim();
  if (!/^[a-zA-Z0-9._-]+$/.test(trimmed) || trimmed === "." || trimmed === "..") {
    throw new CentralStorageError("INVALID_STORAGE_PATH");
  }
  return trimmed;
}

function isLegacyUnit(unit: UnitDataScope): boolean {
  return Boolean(unit.isLegacyDefaultUnit) || unit.unitId === DEFAULT_LEGACY_UNIT_ID;
}

function getUnitRoot(unit: UnitDataScope): string {
  return isLegacyUnit(unit) ? UNIT_ROOT : `${UNIT_ROOT}/units/${assertSafeSegment(unit.unitId)}`;
}

function getUnitDataFolder(unit: UnitDataScope): string {
  return `${getUnitRoot(unit)}/${isLegacyUnit(unit) ? "config" : "unitdata"}`;
}

function getSeekerFolder(seekerId: string, unit: UnitDataScope): string {
  return `${getUnitRoot(unit)}/seekers/${assertSafeSegment(seekerId)}`;
}

export function getUnitStoragePaths(unit: UnitDataScope) {
  const rootFolder = getUnitRoot(unit);
  return {
    rootFolder,
    unitDataFilePath: `${getUnitDataFolder(unit)}/unit.json`,
    biodataFolder: isLegacyUnit(unit) ? rootFolder : `${rootFolder}/biodata`,
  };
}

function isInside(path: string, getFolder: () => string): boolean {
  try {
    return assertSafeStoragePath(path).startsWith(`${getFolder()}/`);
  } catch {
    return false;
  }
}

export function isPathWithinUnitBoundary(path: string, unit: UnitDataScope): boolean {
  if (isLegacyUnit(unit) && path.startsWith(`${UNIT_ROOT}/units/`)) return false;
  return isInside(path, () => getUnitRoot(unit));
}

export function isPathWithinSeekerFolder(
  path: string,
  seekerId: string,
  unit: UnitDataScope
): boolean {
  return isPathWithinUnitBoundary(path, unit) && isInside(path, () => getSeekerFolder(seekerId, unit));
}

/** The unit's Bride/Groom pictures, which every member of the unit may see. */
export function isUnitSelectionImagePath(path: string, unit: UnitDataScope): boolean {
  return (
    isInside(path, () => getUnitDataFolder(unit)) &&
    /\/(bride|groom)-selection-image\.[a-z0-9]+$/i.test(path)
  );
}

/** Address of a stored file, served through this app's own access checks. */
export function getGitHubContentProxyUrl(path: string, unit: { slug: string }): string {
  return `${unitPaths(unit.slug).api}/github-content?path=${encodeURIComponent(path)}`;
}

export async function readStorageFile(
  path: string
): Promise<{ buffer: Buffer; contentType: string; sha: string } | null> {
  const storage = await openCentralStorage();
  const { file } = await storage.run("read_file", {
    path: assertSafeStoragePath(path),
    ref: storage.branch,
  });
  return (
    file && {
      buffer: Buffer.from(file.contentBase64, "base64"),
      contentType: file.contentType,
      sha: file.sha,
    }
  );
}

/** Reads a file after checking that it belongs to the unit. */
export async function fetchGitHubFileContent(
  path: string,
  unit: UnitDataScope
): Promise<{ buffer: Buffer; contentType: string } | null> {
  if (!isPathWithinUnitBoundary(path, unit)) {
    throw new CentralStorageError("INVALID_STORAGE_PATH", {
      message: "Cross-unit storage access is forbidden.",
      status: 403,
    });
  }
  return readStorageFile(path);
}

export async function uploadStorageFile(
  path: string,
  content: Buffer,
  message: string,
  options: { expectedSha?: string } = {}
): Promise<void> {
  const storage = await openPrivateStorage();
  await storage.run("put_file", {
    path: assertSafeStoragePath(path),
    branch: storage.branch,
    contentBase64: content.toString("base64"),
    message,
    ...(options.expectedSha ? { expectedSha: options.expectedSha } : {}),
    retryOnConflict: true,
  });
}

export async function deleteStorageFile(
  path: string,
  message: string,
  options: { sha?: string } = {}
): Promise<boolean> {
  const storage = await openCentralStorage();
  const { deleted } = await storage.run("delete_file", {
    path: assertSafeStoragePath(path),
    branch: storage.branch,
    message,
    ...(options.sha ? { sha: options.sha } : {}),
  });
  return Boolean(deleted);
}

/** Cleans up after a failure or a replacement; a file that cannot be removed is only logged. */
export async function deleteStorageFilesQuietly(paths: string[], message: string): Promise<void> {
  for (const path of paths) {
    await deleteStorageFile(path, message).catch((error) =>
      console.error("Could not remove a stored file:", error)
    );
  }
}

export interface SelectionImageUpload {
  base64Content: string;
  mimeType: string;
}

const IMAGE_EXTENSIONS: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};

function getSelectionImagePath(slot: "bride" | "groom", mimeType: string, unit: UnitDataScope) {
  return `${getUnitDataFolder(unit)}/${slot}-selection-image${IMAGE_EXTENSIONS[mimeType] ?? ".jpg"}`;
}

export async function uploadConfigImageToGitHub(
  slot: "bride" | "groom",
  image: SelectionImageUpload,
  unit: UnitDataScope
): Promise<string> {
  const path = getSelectionImagePath(slot, image.mimeType, unit);
  await uploadStorageFile(
    path,
    Buffer.from(image.base64Content, "base64"),
    `chore: update unit ${slot} selection image`
  );
  return path;
}

/** Saves a unit's details, folders and selection pictures together, as one all-or-nothing batch. */
export async function syncUnitFolderAndAssetsToGitHub(params: {
  unit: UnitDataScope;
  isCreate: boolean;
  unitDataPayload: Record<string, unknown>;
  brideImage?: SelectionImageUpload;
  groomImage?: SelectionImageUpload;
  existingBridePath?: string;
  existingGroomPath?: string;
  /** Pictures that were removed or replaced. */
  deletePaths?: string[];
}): Promise<{
  unitDataFilePath: string;
  brideSelectionImagePath?: string;
  groomSelectionImagePath?: string;
  uploadedPaths: string[];
}> {
  const { unit, isCreate, brideImage, groomImage } = params;
  const storage = await openPrivateStorage();
  const { rootFolder, unitDataFilePath, biodataFolder } = getUnitStoragePaths(unit);
  const files: Array<{ path: string; contentBase64: string; message: string }> = [];
  const addFile = (path: string, contentBase64: string, action: string) =>
    files.push({
      path: assertSafeStoragePath(path),
      contentBase64,
      message: `chore(${unit.unitId}): ${action}`,
    });
  const encode = (value: string) => Buffer.from(value, "utf-8").toString("base64");

  if (isCreate && !isLegacyUnit(unit)) {
    // Git cannot store empty folders, so each one starts with a placeholder file.
    addFile(`${biodataFolder}/.gitkeep`, encode("# Unit biodata\n"), "initialize biodata folder");
    addFile(
      `${rootFolder}/seekers/.gitkeep`,
      encode("# Unit seekers\n"),
      "initialize seekers folder"
    );
  }

  const bridePath = brideImage
    ? getSelectionImagePath("bride", brideImage.mimeType, unit)
    : params.existingBridePath;
  const groomPath = groomImage
    ? getSelectionImagePath("groom", groomImage.mimeType, unit)
    : params.existingGroomPath;
  if (brideImage) addFile(bridePath!, brideImage.base64Content, "upload bride selection image");
  if (groomImage) addFile(groomPath!, groomImage.base64Content, "upload groom selection image");
  const imagePaths = {
    ...(bridePath ? { brideSelectionImagePath: bridePath } : {}),
    ...(groomPath ? { groomSelectionImagePath: groomPath } : {}),
  };
  addFile(
    unitDataFilePath,
    encode(`${JSON.stringify({ ...params.unitDataPayload, ...imagePaths }, null, 2)}\n`),
    `${isCreate ? "create" : "update"} unit metadata`
  );

  await storage.run("upload_batch", {
    branch: storage.branch,
    rollbackMessage: `chore(${unit.unitId}): rollback partial unit save`,
    files,
  });
  await deleteStorageFilesQuietly(
    (params.deletePaths ?? []).filter(
      (path) =>
        path !== bridePath && path !== groomPath && isInside(path, () => getUnitDataFolder(unit))
    ),
    `chore(${unit.unitId}): remove superseded selection image`
  );

  return { unitDataFilePath, ...imagePaths, uploadedPaths: files.map(({ path }) => path) };
}

/** Uploads a profile's photos and documents as one batch; returns each file's path and version. */
export async function uploadSeekerProfileFiles(params: {
  seekerId: string;
  uploadTimestamp: string;
  files: Array<{ storedFileName: string; buffer: Buffer }>;
  unit: UnitDataScope;
}): Promise<Array<{ path: string; sha: string }>> {
  const folder = `${getSeekerFolder(params.seekerId, params.unit)}/biodata/${assertSafeSegment(params.uploadTimestamp)}`;
  const files = params.files.map(({ storedFileName, buffer }) => ({
    path: `${folder}/${assertSafeSegment(storedFileName)}`,
    contentBase64: buffer.toString("base64"),
    message: "chore: add profile file",
  }));
  const storage = await openPrivateStorage();
  const result = (await storage.run("upload_batch", {
    branch: storage.branch,
    rollbackMessage: "chore: rollback partial profile upload",
    files,
  })) as Array<{ path?: string; sha?: string }> | Record<string, unknown> | null;

  const list = Array.isArray(result) ? result : (result?.uploaded ?? result?.files);
  const uploaded: Array<{ path?: string; sha?: string }> = Array.isArray(list) ? list : [];
  return Promise.all(
    files.map(async ({ path }) => {
      const known = uploaded.find((item) => item.path === path)?.sha;
      const sha =
        known ||
        (await storage
          .run("get_file_sha", { path, ref: storage.branch })
          .then((response) => response.sha)
          .catch(() => null));
      return { path, sha: sha ?? "" };
    })
  );
}

/**
 * Saves a list of a member's files next to the files themselves. It is only a backup: the
 * database record is what the app reads.
 */
export async function writeSeekerFileManifest(params: {
  seekerId: string;
  unit: UnitDataScope;
  files: SeekerUploadedFile[];
  nextFileIndex: number;
}): Promise<void> {
  const { seekerId, unit, files, nextFileIndex } = params;
  const path = `${getSeekerFolder(seekerId, unit)}/biodata/manifest.json`;
  const manifest = {
    schemaVersion: 1,
    seekerId,
    unitId: unit.unitId,
    nextFileIndex,
    updatedAt: new Date().toISOString(),
    files,
  };
  await uploadStorageFile(
    path,
    Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, "utf-8"),
    "chore: update file manifest"
  );
}
