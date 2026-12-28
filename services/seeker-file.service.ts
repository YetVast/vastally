import crypto from "crypto";
import { getUnitDataPlane, getVmvSeekerStore, type UnitDataScope } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import {
  deleteStorageFile,
  deleteStorageFilesQuietly,
  fetchGitHubFileContent,
  isPathWithinSeekerFolder,
  uploadSeekerProfileFiles,
  writeSeekerFileManifest,
} from "@/lib/github/github-storage";
import {
  buildStoredFileName,
  hasValidSeekerUploadMagicBytes,
  isImageUpload,
  MAX_SEEKER_TOTAL_BYTES,
  MAX_SEEKER_UPLOAD_FILES,
  validateSeekerUploadFileMetadata,
} from "@/lib/seeker/file-validation";
import {
  canUserAccessSeeker,
  isDraftSeekerProfile,
  isPrivateSeekerProfile,
} from "@/lib/seeker/profile";
import { generatePrefixedId } from "@/lib/utils/uuid";
import { generatePendingSeekerId } from "@/lib/vmv/seeker-id";
import { formatUnitIdTimestampUtc } from "@/lib/vmv/unit-id";
import { unitPaths } from "@/lib/vmv/unit-paths";
import type { SeekerRecord, SeekerUploadedFile, SeekerUploadedFileDto } from "@/types/seeker";
import type { ServerAuthorizationContext } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";

const RESERVATION_TTL_MS = 5 * 60 * 1000;

export interface SeekerFilesListing {
  files: SeekerUploadedFileDto[];
  /** Counts every candidate that shares the same storage folder. */
  uploadCount: number;
  totalBytes: number;
  maxFiles: number;
  maxTotalBytes: number;
}

export interface IncomingUploadFile {
  name: string;
  mimeType: string;
  size: number;
  buffer: Buffer;
}

function toFileDto(file: SeekerUploadedFile, unit: UnitRecord): SeekerUploadedFileDto {
  const { githubPath, githubSha, contentSha256, uploadedByYvUserId, ...visible } = file;
  const profileId = encodeURIComponent(file.candidateProfileId);
  return {
    ...visible,
    previewUrl: `${unitPaths(unit.slug).api}/seekers/${profileId}/files/${encodeURIComponent(file.fileId)}`,
  };
}

/**
 * The storage folder of a candidate, which never changes once files are in it. It is named after
 * the family's registration, or after the candidate when no family account is linked, as with
 * biodatas that the bureau imported itself.
 */
export async function resolveStorageSeekerId(
  candidate: SeekerRecord,
  unit: UnitDataScope
): Promise<string> {
  if (candidate.storageSeekerId) return candidate.storageSeekerId;

  const { ownerUserId, ownerEmail } = candidate;
  const registrations = getVmvSeekerStore();
  const registration =
    (ownerUserId && (await registrations.getSeekerByUserAndUnit(ownerUserId, unit.unitId))) ||
    (ownerEmail && (await registrations.getSeekerByEmail(ownerEmail, unit.unitId)));
  if (registration) return registration.previousPendingSeekerId || registration.seekerId;
  if (ownerEmail) {
    return generatePendingSeekerId(ownerEmail, unit.unitId, new Date(candidate.createdAt));
  }
  const name = (ownerUserId || candidate.seekerUniqueId).replace(/[^a-zA-Z0-9_-]/g, "_");
  return `unlinked_${name}_${unit.unitId}`;
}

/** Refuses a file entry that points outside the candidate's own folder. */
function assertStoredForCandidate(
  file: SeekerUploadedFile,
  candidate: SeekerRecord,
  unit: UnitRecord
): void {
  const folderId = candidate.storageSeekerId || file.seekerId;
  if (
    file.unitId !== unit.unitId ||
    file.candidateProfileId !== candidate.seekerUniqueId ||
    file.seekerId !== folderId ||
    !isPathWithinSeekerFolder(file.githubPath, folderId, unit)
  ) {
    throw new HttpError(
      403,
      "Forbidden: File does not belong to this Seeker registration and unit."
    );
  }
}

/**
 * A photo for somebody the caller has already allowed to see this candidate. Documents such as
 * PDFs are refused: only the family and the bureau may open those.
 */
export async function readCandidatePhoto(
  candidate: SeekerRecord,
  fileId: string,
  unit: UnitRecord
): Promise<{ buffer: Buffer; contentType: string; originalFileName: string }> {
  const file = candidate.uploadedFiles?.find((item) => item.fileId === fileId);
  if (!file) throw new HttpError(404, "Photo not found.");
  if (!isImageUpload(file.mimeType)) {
    throw new HttpError(403, "Forbidden: Source documents and PDFs are strictly private.");
  }
  assertStoredForCandidate(file, candidate, unit);
  const content = await fetchGitHubFileContent(file.githubPath, unit);
  if (!content) throw new HttpError(404, "Photo could not be found in central storage.");
  return {
    buffer: content.buffer,
    contentType: file.mimeType,
    originalFileName: file.originalFileName,
  };
}

/** Checks type, size and real content of every file, and that none was picked twice. */
function validateUploads(files: IncomingUploadFile[]) {
  if (files.length === 0) throw new HttpError(400, "Please select at least one file to upload.");
  if (files.length > MAX_SEEKER_UPLOAD_FILES) {
    throw new HttpError(
      400,
      `Maximum ${MAX_SEEKER_UPLOAD_FILES} files allowed per Seeker registration.`
    );
  }
  const hashes = new Set<string>();
  const validated = files.map(({ name, mimeType, buffer }) => {
    const check = validateSeekerUploadFileMetadata({
      name,
      type: mimeType,
      size: buffer.byteLength,
    });
    if (!check.valid || !check.normalizedMimeType || !check.sanitizedFileName) {
      throw new HttpError(400, check.error || "Invalid upload file.");
    }
    const originalFileName = check.sanitizedFileName;
    if (!hasValidSeekerUploadMagicBytes(buffer, check.normalizedMimeType)) {
      throw new HttpError(
        400,
        `File "${originalFileName}" contents do not match declared format (${check.normalizedMimeType}).`
      );
    }
    const contentSha256 = crypto.createHash("sha256").update(buffer).digest("hex");
    if (hashes.has(contentSha256)) {
      throw new HttpError(
        409,
        `Duplicate file "${originalFileName}" detected in this upload batch.`,
        "DUPLICATE_FILE"
      );
    }
    hashes.add(contentSha256);
    return {
      originalFileName,
      mimeType: check.normalizedMimeType,
      fileSize: buffer.byteLength,
      contentSha256,
      buffer,
    };
  });
  if (validated.reduce((total, file) => total + file.fileSize, 0) > MAX_SEEKER_TOTAL_BYTES) {
    throw new HttpError(400, "Total upload size across all files exceeds the 50 MB limit.");
  }
  return validated;
}

/** Photos and documents that belong to a candidate's profile. */
export class SeekerFileService {
  private async getAuthorizedCandidate(
    candidateProfileId: string,
    ctx: ServerAuthorizationContext,
    unit: UnitRecord
  ): Promise<SeekerRecord> {
    if (!ctx.session.isValid || !ctx.userId) throw new HttpError(401, "Authentication required.");
    const candidate = await getUnitDataPlane(unit).seekers.getSeekerById(candidateProfileId);
    if (!candidate || (candidate.unitId && candidate.unitId !== unit.unitId)) {
      throw new HttpError(404, "Profile not found.");
    }
    if (!canUserAccessSeeker(ctx.user, candidate)) {
      // Do not even confirm that a private profile or somebody's draft exists.
      if (isPrivateSeekerProfile(candidate) || isDraftSeekerProfile(candidate)) {
        throw new HttpError(404, "Profile not found.");
      }
      throw new HttpError(
        403,
        "Forbidden: You do not have permission to access files for this profile."
      );
    }
    return candidate;
  }

  private async getAuthorizedFile(
    candidateProfileId: string,
    fileId: string,
    ctx: ServerAuthorizationContext,
    unit: UnitRecord
  ): Promise<{ candidate: SeekerRecord; file: SeekerUploadedFile }> {
    const candidate = await this.getAuthorizedCandidate(candidateProfileId, ctx, unit);
    const file = candidate.uploadedFiles?.find((item) => item.fileId === fileId);
    if (!file) throw new HttpError(404, "Uploaded file not found.");
    assertStoredForCandidate(file, candidate, unit);
    return { candidate, file };
  }

  /** Every file in the candidate's storage folder, including those of candidates sharing it. */
  private async readFolder(candidate: SeekerRecord, unit: UnitDataScope) {
    const seekerId = await resolveStorageSeekerId(candidate, unit);
    const sharing = await getUnitDataPlane(unit).seekers.listSeekersByStorageId(seekerId);
    const files = sharing
      .flatMap((seeker) => seeker.uploadedFiles ?? [])
      .filter((file) => file.unitId === unit.unitId && file.seekerId === seekerId)
      .sort((a, b) => a.fileIndex - b.fileIndex);
    const nextFileIndex = Math.max(1, ...sharing.map((item) => item.nextUploadedFileIndex ?? 1));
    return { seekerId, files, nextFileIndex };
  }

  private toListing(
    candidate: SeekerRecord,
    folderFiles: SeekerUploadedFile[],
    unit: UnitRecord
  ): SeekerFilesListing {
    return {
      files: folderFiles
        .filter((file) => file.candidateProfileId === candidate.seekerUniqueId)
        .map((file) => toFileDto(file, unit)),
      uploadCount: folderFiles.length,
      totalBytes: folderFiles.reduce((total, file) => total + file.fileSize, 0),
      maxFiles: MAX_SEEKER_UPLOAD_FILES,
      maxTotalBytes: MAX_SEEKER_TOTAL_BYTES,
    };
  }

  /** After a change: refreshes the backup list in storage and returns the current files. */
  private async refreshListing(
    candidate: SeekerRecord,
    unit: UnitRecord
  ): Promise<SeekerFilesListing> {
    const folder = await this.readFolder(candidate, unit);
    await writeSeekerFileManifest({ ...folder, unit }).catch((error) =>
      console.error("Could not refresh the backup list of files:", error)
    );
    return this.toListing(candidate, folder.files, unit);
  }

  async listFiles(
    candidateProfileId: string,
    ctx: ServerAuthorizationContext,
    unit: UnitRecord
  ): Promise<SeekerFilesListing> {
    const candidate = await this.getAuthorizedCandidate(candidateProfileId, ctx, unit);
    const { files } = await this.readFolder(candidate, unit);
    return this.toListing(candidate, files, unit);
  }

  async uploadFiles(
    candidateProfileId: string,
    incomingFiles: IncomingUploadFile[],
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    now: Date = new Date()
  ): Promise<SeekerFilesListing & { uploaded: SeekerUploadedFileDto[] }> {
    const uploads = validateUploads(incomingFiles);
    const candidate = await this.getAuthorizedCandidate(candidateProfileId, ctx, unit);
    const { seekers } = getUnitDataPlane(unit);
    const profileId = candidate.seekerUniqueId;
    const uploadTimestamp = formatUnitIdTimestampUtc(now);
    const uploadedAt = now.toISOString();
    const reservationId = generatePrefixedId("uplres");

    const { allocatedIndexes, storageSeekerId } = await seekers.reserveUploadSlots({
      candidateProfileId: profileId,
      storageSeekerId: await resolveStorageSeekerId(candidate, unit),
      unitId: unit.unitId,
      incomingFileCount: uploads.length,
      incomingTotalBytes: uploads.reduce((total, file) => total + file.fileSize, 0),
      incomingHashes: uploads.map((file) => file.contentSha256),
      maxFiles: MAX_SEEKER_UPLOAD_FILES,
      maxTotalBytes: MAX_SEEKER_TOTAL_BYTES,
      reservationId,
      nowIso: uploadedAt,
      expiresAtIso: new Date(now.getTime() + RESERVATION_TTL_MS).toISOString(),
    });

    let storedPaths: string[] = [];
    try {
      const prepared = uploads.map((upload, i) => ({
        ...upload,
        fileIndex: allocatedIndexes[i]!,
        storedFileName: buildStoredFileName({
          profileId,
          fileIndex: allocatedIndexes[i]!,
          mimeType: upload.mimeType,
        }),
      }));
      const stored = await uploadSeekerProfileFiles({
        seekerId: storageSeekerId,
        uploadTimestamp,
        files: prepared,
        unit,
      });
      storedPaths = stored.map(({ path }) => path);

      const records = prepared.map(
        ({ buffer, ...details }, i): SeekerUploadedFile => ({
          ...details,
          fileId: generatePrefixedId("file"),
          seekerId: storageSeekerId,
          unitId: unit.unitId,
          candidateProfileId: profileId,
          githubPath: stored[i]!.path,
          githubSha: stored[i]!.sha,
          uploadedAt,
          uploadTimestamp,
          uploadedByYvUserId: ctx.userId,
        })
      );
      const saved = await seekers.finalizeUpload(profileId, reservationId, records);
      return {
        uploaded: records.map((file) => toFileDto(file, unit)),
        ...(await this.refreshListing(saved, unit)),
      };
    } catch (error) {
      await deleteStorageFilesQuietly(storedPaths, "chore: roll back failed upload");
      await seekers
        .releaseUpload(profileId, reservationId)
        .catch((failure) => console.error("Could not release an upload reservation:", failure));
      throw error;
    }
  }

  async getFileContentForPreview(
    candidateProfileId: string,
    fileId: string,
    ctx: ServerAuthorizationContext,
    unit: UnitRecord
  ): Promise<{ buffer: Buffer; contentType: string; file: SeekerUploadedFile }> {
    const { file } = await this.getAuthorizedFile(candidateProfileId, fileId, ctx, unit);
    const content = await fetchGitHubFileContent(file.githubPath, unit);
    if (!content) throw new HttpError(404, "File could not be found in central storage.");
    return { buffer: content.buffer, contentType: file.mimeType || content.contentType, file };
  }

  /** Removes the stored file first; if that fails the profile keeps showing it. */
  async deleteFile(
    candidateProfileId: string,
    fileId: string,
    ctx: ServerAuthorizationContext,
    unit: UnitRecord
  ): Promise<SeekerFilesListing & { deleted: true; deletedFileId: string }> {
    const { candidate, file } = await this.getAuthorizedFile(candidateProfileId, fileId, ctx, unit);
    const deleted = await deleteStorageFile(file.githubPath, "chore: delete profile file", {
      sha: file.githubSha || undefined,
    });
    if (!deleted) {
      throw new HttpError(
        502,
        "Failed to delete file from central repository. The file has not been removed.",
        "GITHUB_DELETE_FAILED"
      );
    }
    const updated = await getUnitDataPlane(unit).seekers.removeUploadedFile(
      candidate.seekerUniqueId,
      fileId
    );
    return {
      deleted: true,
      deletedFileId: fileId,
      ...(await this.refreshListing(updated ?? candidate, unit)),
    };
  }

  /** For a candidate that is being deleted. Throws when a stored file could not be removed. */
  async deleteAllFiles(candidate: SeekerRecord, unit: UnitDataScope): Promise<void> {
    const files = candidate.uploadedFiles ?? [];
    if (files.length === 0) return;
    for (const file of files) {
      await deleteStorageFile(file.githubPath, "chore: delete files of a removed profile");
    }
    await writeSeekerFileManifest({ ...(await this.readFolder(candidate, unit)), unit });
  }
}

export const seekerFileService = new SeekerFileService();
