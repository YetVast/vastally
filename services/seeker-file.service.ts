import crypto from "crypto";
import { getUnitDataPlane, getVmvSeekerStore, type UnitDataScope } from "@/lib/db";
import { isUnitAdminRole } from "@/lib/auth/rbac";
import {
  buildProfilePhotoFileName,
  buildStoredSeekerFileName,
  hasValidSeekerUploadMagicBytes,
  isImageUpload,
  MAX_SEEKER_FILE_BYTES,
  MAX_SEEKER_TOTAL_BYTES,
  MAX_SEEKER_UPLOAD_FILES,
  validateSeekerUploadFileMetadata,
} from "@/lib/seeker/file-validation";
import {
  deleteStorageFile,
  fetchGitHubFileContent,
  isPathWithinSeekerFolder,
  isPathWithinUnitBoundary,
  readSeekerBiodataManifestFromGitHub,
  rollbackUploadedSeekerFilesFromGitHub,
  uploadSeekerProfileFilesToGitHub,
  writeSeekerBiodataManifestToGitHub,
  type SeekerBiodataManifest,
} from "@/lib/github/github-storage";
import { isCentralStorageConfigured } from "@/lib/github/github-storage-auth";
import { generatePendingSeekerId, normalizeSeekerEmail } from "@/lib/vmv/seeker-id";
import { isPrivateSeekerProfile } from "@/lib/seeker/profile";
import { DEFAULT_LEGACY_UNIT_ID } from "@/lib/vmv/slug";
import { formatUnitIdTimestampUtc } from "@/lib/vmv/unit-id";
import { generatePrefixedId } from "@/lib/utils/uuid";
import { SeekerRecord, SeekerUploadedFile, SeekerUploadedFileDto } from "@/types/seeker";
import type { ServerAuthorizationContext } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";
import { hasAdminPrecedenceForUnit } from "./vmv-seeker.service";

const RESERVATION_TTL_MS = 5 * 60 * 1000; // 5 minutes

export interface SeekerFilesListingResult {
  files: SeekerUploadedFileDto[];
  uploadCount: number;
  candidateFileCount: number;
  maxFiles: number;
  remainingSlots: number;
  totalBytes: number;
  maxTotalBytes: number;
  storageSeekerId: string;
  source: "github_manifest" | "persisted_metadata";
  warning?: string;
}

export interface IncomingUploadFileInput {
  name: string;
  mimeType: string;
  size: number;
  buffer: Buffer;
}

function createHttpError(message: string, status: number, code?: string): Error {
  const err = new Error(message) as Error & { status?: number; code?: string };
  err.status = status;
  if (code) err.code = code;
  return err;
}

function buildApiBasePath(unit?: (UnitDataScope & { slug?: string }) | null): string {
  if (
    unit &&
    unit.slug &&
    unit.unitId !== DEFAULT_LEGACY_UNIT_ID &&
    !unit.isLegacyDefaultUnit
  ) {
    return `/api/units/${encodeURIComponent(unit.slug)}`;
  }
  return "/api";
}

export function toSeekerUploadedFileDto(
  file: SeekerUploadedFile,
  unit?: (UnitDataScope & { slug?: string }) | null
): SeekerUploadedFileDto {
  const apiBase = buildApiBasePath(unit);
  return {
    fileId: file.fileId,
    seekerId: file.seekerId,
    unitId: file.unitId,
    candidateProfileId: file.candidateProfileId,
    fileIndex: file.fileIndex,
    originalFileName: file.originalFileName,
    storedFileName: file.storedFileName,
    mimeType: file.mimeType,
    fileSize: file.fileSize,
    uploadedAt: file.uploadedAt,
    uploadTimestamp: file.uploadTimestamp,
    previewUrl: `${apiBase}/seekers/${encodeURIComponent(file.candidateProfileId)}/files/${encodeURIComponent(file.fileId)}`,
  };
}

function assertAuthorizedCandidateAccess(
  ctx: ServerAuthorizationContext,
  unit: UnitRecord,
  candidate: SeekerRecord
): void {
  if (!ctx.session.isValid || !ctx.userId) {
    throw createHttpError("Authentication required.", 401);
  }
  if (candidate.isDeleted) {
    throw createHttpError("Profile not found.", 404);
  }
  if (candidate.unitId && candidate.unitId !== unit.unitId) {
    throw createHttpError("Profile not found in this unit.", 404);
  }
  // Strictly isolate PRIVATE_PROFILE_BY_USER records: ONLY the verified author may access files
  // — even UnitAdmins and VMVAdmins are blocked (404 to prevent existence leakage).
  if (isPrivateSeekerProfile(candidate)) {
    if (!candidate.ownerUserId || candidate.ownerUserId !== ctx.userId) {
      throw createHttpError("Profile not found.", 404);
    }
    return;
  }
  if (hasAdminPrecedenceForUnit(ctx, unit)) {
    return;
  }
  if (
    ctx.platformRole === "UNIT_ADMIN" &&
    !ctx.assignedUnitIds.includes(unit.unitId)
  ) {
    throw createHttpError(
      `Forbidden: You are not assigned as UnitAdmin for unit "${unit.slug}".`,
      403,
      "CROSS_UNIT_ACCESS_DENIED"
    );
  }
  if (isUnitAdminRole(ctx.user.role) && !ctx.assignedUnitIds.includes(unit.unitId)) {
    // Allow legacy ADMIN role on legacy default unit when unit matches
    if (ctx.user.role === "ADMIN" && unit.isLegacyDefaultUnit) {
      return;
    }
    throw createHttpError(
      "Forbidden: Cross-unit access denied.",
      403,
      "CROSS_UNIT_ACCESS_DENIED"
    );
  }
  if (candidate.ownerUserId) {
    if (candidate.ownerUserId !== ctx.userId) {
      throw createHttpError(
        "Forbidden: You do not have permission to access files for this profile.",
        403
      );
    }
    return;
  }
  if (candidate.ownerEmail && ctx.user.email) {
    if (
      candidate.ownerEmail.trim().toLowerCase() ===
      ctx.user.email.trim().toLowerCase()
    ) {
      return;
    }
  }
  throw createHttpError(
    "Forbidden: You do not have permission to access files for this profile.",
    403
  );
}

/**
 * Resolves the authoritative VMV Seeker registration ID (`seekerId`) that owns
 * GitHub storage for a Candidate profile record.
 *
 * Guarantees:
 * - Never uses the UnitAdmin's identity as `seekerId`.
 * - Never confuses `candidateProfileId` (`seekerUniqueId`) with `seekerId`.
 * - Once pinned on `candidate.storageSeekerId`, preserves it immutably across
 *   subsequent identity linking (`pending_...` -> canonical).
 * - If a `vmv_seekers` record was already promoted from pending to canonical before
 *   the first upload, prefers `previousPendingSeekerId` so folder ownership stays aligned.
 * - For UnitAdmin-created profiles whose assigned email has no `vmv_seekers` row yet,
 *   derives a stable deterministic pending registration ID from `(ownerEmail, unitId, createdAt)`
 *   and pins it to the Candidate record (never the UnitAdmin's ID).
 */
export async function resolveStorageSeekerId(
  candidate: SeekerRecord,
  unit: UnitRecord,
  options?: { pinIfMissing?: boolean }
): Promise<string> {
  if (candidate.storageSeekerId && candidate.storageSeekerId.trim()) {
    return candidate.storageSeekerId.trim();
  }

  const vmvSeekerStore = getVmvSeekerStore();
  let resolvedId: string | null = null;

  if (candidate.ownerUserId) {
    const byUid = await vmvSeekerStore
      .getSeekerByUserAndUnit(candidate.ownerUserId, unit.unitId)
      .catch(() => null);
    if (byUid) {
      resolvedId = byUid.previousPendingSeekerId || byUid.seekerId;
    }
  }

  if (!resolvedId && candidate.ownerEmail) {
    const normEmail = normalizeSeekerEmail(candidate.ownerEmail);
    if (normEmail) {
      const byEmail = await vmvSeekerStore
        .getSeekerByEmailAndUnit(normEmail, unit.unitId)
        .catch(() => null);
      if (byEmail) {
        resolvedId = byEmail.previousPendingSeekerId || byEmail.seekerId;
      }
    }
  }

  if (!resolvedId && candidate.ownerEmail) {
    const normEmail = normalizeSeekerEmail(candidate.ownerEmail);
    const createdDate = new Date(candidate.createdAt);
    const stableDate = Number.isNaN(createdDate.getTime())
      ? new Date("2026-01-01T00:00:00.000Z")
      : createdDate;
    resolvedId = generatePendingSeekerId(normEmail, unit.unitId, stableDate);
  }

  if (!resolvedId && candidate.ownerUserId) {
    const safeUid = candidate.ownerUserId.trim().toLowerCase().replace(/[^a-z0-9_]/g, "_");
    resolvedId = `unlinked_${safeUid}_${unit.unitId}`;
  }

  if (!resolvedId) {
    throw createHttpError(
      "Cannot determine Seeker registration owner for file storage. Assign a valid email address first.",
      409,
      "STORAGE_SEEKER_UNRESOLVED"
    );
  }

  if (options?.pinIfMissing) {
    const seekerStore = getUnitDataPlane(unit).seekers;
    if (seekerStore.pinStorageSeekerIdAtomic) {
      const pinned = await seekerStore.pinStorageSeekerIdAtomic({
        candidateProfileId: candidate.seekerUniqueId,
        storageSeekerId: resolvedId,
        nowIso: new Date().toISOString(),
      });
      if (pinned?.storageSeekerId) {
        return pinned.storageSeekerId;
      }
    }
  }

  return resolvedId;
}

function buildManifest(params: {
  storageSeekerId: string;
  unitId: string;
  allFilesForSeeker: SeekerUploadedFile[];
  nextFileIndex: number;
  nowIso: string;
}): SeekerBiodataManifest {
  const sorted = [...params.allFilesForSeeker].sort(
    (a, b) => a.fileIndex - b.fileIndex
  );
  return {
    schemaVersion: 1,
    seekerId: params.storageSeekerId,
    unitId: params.unitId,
    nextFileIndex: Math.max(
      params.nextFileIndex,
      sorted.reduce((acc, f) => Math.max(acc, f.fileIndex + 1), 1)
    ),
    updatedAt: params.nowIso,
    files: sorted,
  };
}

export class SeekerFileService {
  private async getAuthorizedCandidate(
    candidateProfileId: string,
    ctx: ServerAuthorizationContext,
    unit: UnitRecord
  ): Promise<SeekerRecord> {
    const seekerStore = getUnitDataPlane(unit).seekers;
    const candidate = await seekerStore.getSeekerById(candidateProfileId);
    if (!candidate) {
      throw createHttpError("Profile not found.", 404);
    }
    assertAuthorizedCandidateAccess(ctx, unit, candidate);
    return candidate;
  }

  private async gatherSeekerRegistrationFiles(
    storageSeekerId: string,
    primaryCandidate: SeekerRecord,
    unit: UnitRecord
  ): Promise<{ allFiles: SeekerUploadedFile[]; nextFileIndex: number }> {
    const seekerStore = getUnitDataPlane(unit).seekers;
    const siblings = seekerStore.listSeekersByStorageSeekerId
      ? await seekerStore.listSeekersByStorageSeekerId(storageSeekerId)
      : [primaryCandidate];

    const recordMap = new Map<string, SeekerRecord>();
    recordMap.set(primaryCandidate.seekerUniqueId, primaryCandidate);
    for (const s of siblings) {
      recordMap.set(s.seekerUniqueId, s);
    }

    const fileMap = new Map<string, SeekerUploadedFile>();
    let nextFileIndex = 1;
    for (const rec of recordMap.values()) {
      for (const f of rec.uploadedFiles || []) {
        if (f.unitId === unit.unitId && f.seekerId === storageSeekerId) {
          fileMap.set(f.fileId, f);
        }
        if (f.fileIndex + 1 > nextFileIndex) nextFileIndex = f.fileIndex + 1;
      }
      if ((rec.nextUploadedFileIndex || 0) > nextFileIndex) {
        nextFileIndex = rec.nextUploadedFileIndex!;
      }
    }

    return {
      allFiles: Array.from(fileMap.values()).sort((a, b) => a.fileIndex - b.fileIndex),
      nextFileIndex,
    };
  }

  async listFiles(
    candidateProfileId: string,
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    options?: { requestOrigin?: string; fetchImpl?: typeof fetch; readManifest?: boolean }
  ): Promise<SeekerFilesListingResult> {
    const candidate = await this.getAuthorizedCandidate(candidateProfileId, ctx, unit);
    const storageSeekerId = await resolveStorageSeekerId(candidate, unit, {
      pinIfMissing: false,
    });
    const { allFiles: persistedSeekerFiles } = await this.gatherSeekerRegistrationFiles(
      storageSeekerId,
      candidate,
      unit
    );

    let source: "github_manifest" | "persisted_metadata" = "persisted_metadata";
    let warning: string | undefined;
    let activeSeekerFiles = persistedSeekerFiles;

    const shouldReadManifest =
      options?.readManifest ??
      (Boolean(candidate.storageSeekerId) &&
        (isCentralStorageConfigured() || Boolean(options?.fetchImpl)));

    if (shouldReadManifest) {
      try {
        const manifestRes = await readSeekerBiodataManifestFromGitHub(
          storageSeekerId,
          unit,
          { requestOrigin: options?.requestOrigin, fetchImpl: options?.fetchImpl }
        );
        if (manifestRes?.manifest) {
          // Enforce strict unit + seeker ownership boundary on manifest entries
          activeSeekerFiles = manifestRes.manifest.files
            .filter(
              (f) =>
                f.unitId === unit.unitId &&
                f.seekerId === storageSeekerId &&
                isPathWithinSeekerFolder(f.githubPath, storageSeekerId, unit)
            )
            .sort((a, b) => a.fileIndex - b.fileIndex);
          source = "github_manifest";
        }
      } catch {
        warning =
          "Could not refresh directly from central storage; showing last persisted file metadata.";
      }
    }

    const candidateFiles = activeSeekerFiles
      .filter((f) => f.candidateProfileId === candidate.seekerUniqueId)
      .sort((a, b) => a.fileIndex - b.fileIndex);

    const totalBytes = activeSeekerFiles.reduce((acc, f) => acc + f.fileSize, 0);
    const uploadCount = activeSeekerFiles.length;

    return {
      files: candidateFiles.map((f) => toSeekerUploadedFileDto(f, unit)),
      uploadCount,
      candidateFileCount: candidateFiles.length,
      maxFiles: MAX_SEEKER_UPLOAD_FILES,
      remainingSlots: Math.max(0, MAX_SEEKER_UPLOAD_FILES - uploadCount),
      totalBytes,
      maxTotalBytes: MAX_SEEKER_TOTAL_BYTES,
      storageSeekerId,
      source,
      ...(warning ? { warning } : {}),
    };
  }

  async uploadFiles(
    candidateProfileId: string,
    incomingFiles: IncomingUploadFileInput[],
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    options?: { requestOrigin?: string; fetchImpl?: typeof fetch; now?: Date }
  ): Promise<
    SeekerFilesListingResult & { uploaded: SeekerUploadedFileDto[] }
  > {
    if (!incomingFiles.length) {
      throw createHttpError("Please select at least one file to upload.", 400);
    }
    if (incomingFiles.length > MAX_SEEKER_UPLOAD_FILES) {
      throw createHttpError(
        `Maximum ${MAX_SEEKER_UPLOAD_FILES} files allowed per Seeker registration.`,
        400
      );
    }

    const candidate = await this.getAuthorizedCandidate(candidateProfileId, ctx, unit);
    const storageSeekerId = await resolveStorageSeekerId(candidate, unit, {
      pinIfMissing: false,
    });

    // 1. Validate extension, MIME, size, magic bytes, and intra-batch duplicate SHA-256
    const validated: Array<{
      originalFileName: string;
      normalizedMimeType: string;
      fileSize: number;
      buffer: Buffer;
      contentSha256: string;
    }> = [];
    const batchHashes = new Set<string>();
    let batchBytes = 0;

    for (const file of incomingFiles) {
      const metaCheck = validateSeekerUploadFileMetadata({
        name: file.name,
        type: file.mimeType,
        size: file.size,
      });
      if (!metaCheck.valid || !metaCheck.normalizedMimeType || !metaCheck.sanitizedFileName) {
        throw createHttpError(metaCheck.error || "Invalid upload file.", 400);
      }

      if (file.buffer.byteLength !== file.size || file.buffer.byteLength === 0) {
        throw createHttpError(
          `File "${metaCheck.sanitizedFileName}" could not be read or is empty.`,
          400
        );
      }
      if (file.buffer.byteLength > MAX_SEEKER_FILE_BYTES) {
        throw createHttpError(
          `File "${metaCheck.sanitizedFileName}" exceeds the 15 MB per-file limit.`,
          400
        );
      }
      if (
        !hasValidSeekerUploadMagicBytes(
          new Uint8Array(file.buffer),
          metaCheck.normalizedMimeType
        )
      ) {
        throw createHttpError(
          `File "${metaCheck.sanitizedFileName}" contents do not match declared format (${metaCheck.normalizedMimeType}).`,
          400
        );
      }

      const contentSha256 = crypto
        .createHash("sha256")
        .update(file.buffer)
        .digest("hex");
      if (batchHashes.has(contentSha256)) {
        throw createHttpError(
          `Duplicate file "${metaCheck.sanitizedFileName}" detected in this upload batch.`,
          409,
          "DUPLICATE_FILE"
        );
      }
      batchHashes.add(contentSha256);

      batchBytes += file.buffer.byteLength;
      if (batchBytes > MAX_SEEKER_TOTAL_BYTES) {
        throw createHttpError(
          "Total upload size across all files exceeds the 50 MB limit.",
          400
        );
      }

      validated.push({
        originalFileName: metaCheck.sanitizedFileName,
        normalizedMimeType: metaCheck.normalizedMimeType,
        fileSize: file.buffer.byteLength,
        buffer: file.buffer,
        contentSha256,
      });
    }

    const now = options?.now ?? new Date();
    const nowIso = now.toISOString();
    const uploadTimestamp = formatUnitIdTimestampUtc(now);
    const expiresAtIso = new Date(now.getTime() + RESERVATION_TTL_MS).toISOString();
    const reservationId = generatePrefixedId("uplres");

    const seekerStore = getUnitDataPlane(unit).seekers;
    if (
      !seekerStore.reserveUploadSlotsAtomic ||
      !seekerStore.finalizeUploadReservationAtomic ||
      !seekerStore.releaseUploadReservationAtomic
    ) {
      throw createHttpError(
        "Atomic upload reservation is not supported by the active data store.",
        500
      );
    }

    // 2. Atomically reserve slots & unique monotonic file indexes across concurrent requests
    const reservation = await seekerStore.reserveUploadSlotsAtomic({
      candidateProfileId: candidate.seekerUniqueId,
      storageSeekerId,
      unitId: unit.unitId,
      incomingFileCount: validated.length,
      incomingTotalBytes: batchBytes,
      incomingHashes: validated.map((v) => v.contentSha256),
      maxFiles: MAX_SEEKER_UPLOAD_FILES,
      maxTotalBytes: MAX_SEEKER_TOTAL_BYTES,
      reservationId,
      nowIso,
      expiresAtIso,
    });

    if (!reservation.ok) {
      throw createHttpError(reservation.message, reservation.status, reservation.code);
    }

    const pinnedSeekerId = reservation.storageSeekerId;
    // Compute next unique 1-based photo index for this profile so uploaded photos follow
    // `<profileId>_photo<index>.<extension>` without ever overwriting an existing photo.
    let nextPhotoIndex = 1;
    const photoRegex = /_photo(\d+)\.[a-z0-9]+$/i;
    for (const existing of candidate.uploadedFiles || []) {
      const m = existing.storedFileName.match(photoRegex);
      if (m) {
        const parsed = parseInt(m[1]!, 10);
        if (parsed >= nextPhotoIndex) nextPhotoIndex = parsed + 1;
      } else if (isImageUpload(existing.mimeType) && existing.fileIndex >= nextPhotoIndex) {
        nextPhotoIndex = existing.fileIndex + 1;
      }
    }

    const preparedFiles = validated.map((item, i) => {
      const fileIndex = reservation.allocatedIndexes[i]!;
      let storedFileName: string;
      if (isImageUpload(item.normalizedMimeType)) {
        const photoIndex = nextPhotoIndex;
        nextPhotoIndex += 1;
        storedFileName = buildProfilePhotoFileName({
          profileId: candidate.seekerUniqueId,
          photoIndex,
          originalFileName: item.originalFileName,
          mimeType: item.normalizedMimeType,
        });
      } else {
        storedFileName = buildStoredSeekerFileName({
          fileIndex,
          uploadTimestamp,
          originalFileName: item.originalFileName,
          mimeType: item.normalizedMimeType,
        });
      }
      return {
        ...item,
        fileId: generatePrefixedId("file"),
        fileIndex,
        storedFileName,
      };
    });

    let uploadedPaths: string[] = [];
    try {
      // 3. Upload validated binary files into Seeker's central GitHub folder
      const uploadRes = await uploadSeekerProfileFilesToGitHub({
        seekerId: pinnedSeekerId,
        candidateProfileId: candidate.seekerUniqueId,
        uploadTimestamp,
        files: preparedFiles.map((f) => ({
          storedFileName: f.storedFileName,
          contentBuffer: f.buffer,
          fileIndex: f.fileIndex,
        })),
        unit,
        requestOrigin: options?.requestOrigin,
        fetchImpl: options?.fetchImpl,
      });
      uploadedPaths = uploadRes.uploaded.map((u) => u.path);

      const newRecords: SeekerUploadedFile[] = preparedFiles.map((f, idx) => {
        const gh = uploadRes.uploaded[idx]!;
        return {
          fileId: f.fileId,
          seekerId: pinnedSeekerId,
          unitId: unit.unitId,
          candidateProfileId: candidate.seekerUniqueId,
          fileIndex: f.fileIndex,
          originalFileName: f.originalFileName,
          storedFileName: f.storedFileName,
          githubPath: gh.path,
          githubSha: gh.sha,
          mimeType: f.normalizedMimeType,
          fileSize: f.fileSize,
          contentSha256: f.contentSha256,
          uploadedAt: nowIso,
          uploadTimestamp,
          uploadedByYvUserId: ctx.userId,
        };
      });

      // 4. Write updated central GitHub manifest.json
      const existingManifest = await readSeekerBiodataManifestFromGitHub(
        pinnedSeekerId,
        unit,
        { requestOrigin: options?.requestOrigin, fetchImpl: options?.fetchImpl }
      ).catch(() => null);

      const manifestBaseMap = new Map<string, SeekerUploadedFile>();
      for (const f of existingManifest?.manifest.files || reservation.existingFiles) {
        if (f.unitId === unit.unitId && f.seekerId === pinnedSeekerId) {
          manifestBaseMap.set(f.fileId, f);
        }
      }
      for (const f of newRecords) {
        manifestBaseMap.set(f.fileId, f);
      }

      const maxNextIndex = Math.max(
        existingManifest?.manifest.nextFileIndex || 1,
        ...Array.from(manifestBaseMap.values()).map((f) => f.fileIndex + 1)
      );

      await writeSeekerBiodataManifestToGitHub(
        pinnedSeekerId,
        buildManifest({
          storageSeekerId: pinnedSeekerId,
          unitId: unit.unitId,
          allFilesForSeeker: Array.from(manifestBaseMap.values()),
          nextFileIndex: maxNextIndex,
          nowIso,
        }),
        unit,
        {
          expectedSha: existingManifest?.sha,
          requestOrigin: options?.requestOrigin,
          fetchImpl: options?.fetchImpl,
        }
      );

      // 5. Commit metadata & release reservation atomically in Firestore
      const finalizedCandidate = await seekerStore.finalizeUploadReservationAtomic({
        candidateProfileId: candidate.seekerUniqueId,
        reservationId,
        storageSeekerId: pinnedSeekerId,
        uploadedFiles: newRecords,
        nowIso,
      });

      const { allFiles } = await this.gatherSeekerRegistrationFiles(
        pinnedSeekerId,
        finalizedCandidate,
        unit
      );
      const candidateFiles = allFiles.filter(
        (f) => f.candidateProfileId === finalizedCandidate.seekerUniqueId
      );
      const totalBytes = allFiles.reduce((acc, f) => acc + f.fileSize, 0);

      return {
        uploaded: newRecords.map((f) => toSeekerUploadedFileDto(f, unit)),
        files: candidateFiles.map((f) => toSeekerUploadedFileDto(f, unit)),
        uploadCount: allFiles.length,
        candidateFileCount: candidateFiles.length,
        maxFiles: MAX_SEEKER_UPLOAD_FILES,
        remainingSlots: Math.max(0, MAX_SEEKER_UPLOAD_FILES - allFiles.length),
        totalBytes,
        maxTotalBytes: MAX_SEEKER_TOTAL_BYTES,
        storageSeekerId: pinnedSeekerId,
        source: "github_manifest",
      };
    } catch (err) {
      // Roll back newly uploaded GitHub files and always release the reservation
      if (uploadedPaths.length > 0) {
        await rollbackUploadedSeekerFilesFromGitHub(
          uploadedPaths,
          pinnedSeekerId,
          unit,
          { requestOrigin: options?.requestOrigin, fetchImpl: options?.fetchImpl }
        );
      }
      await seekerStore
        .releaseUploadReservationAtomic({
          candidateProfileId: candidate.seekerUniqueId,
          reservationId,
          nowIso: new Date().toISOString(),
        })
        .catch(() => {});
      throw err;
    }
  }

  async getFileContentForPreview(
    candidateProfileId: string,
    fileId: string,
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    options?: { requestOrigin?: string; fetchImpl?: typeof fetch }
  ): Promise<{ buffer: Buffer; contentType: string; file: SeekerUploadedFile }> {
    const candidate = await this.getAuthorizedCandidate(candidateProfileId, ctx, unit);
    const storageSeekerId = await resolveStorageSeekerId(candidate, unit, {
      pinIfMissing: false,
    });

    const match = (candidate.uploadedFiles || []).find((f) => f.fileId === fileId);
    if (!match) {
      throw createHttpError("Uploaded file not found.", 404);
    }

    if (
      match.unitId !== unit.unitId ||
      match.candidateProfileId !== candidate.seekerUniqueId ||
      match.seekerId !== storageSeekerId ||
      !isPathWithinUnitBoundary(match.githubPath, unit) ||
      !isPathWithinSeekerFolder(match.githubPath, storageSeekerId, unit)
    ) {
      throw createHttpError(
        "Forbidden: File association does not match this Seeker registration and unit.",
        403
      );
    }

    const content = await fetchGitHubFileContent(match.githubPath, unit, {
      requestOrigin: options?.requestOrigin,
      fetchImpl: options?.fetchImpl,
    });
    if (!content) {
      throw createHttpError("File could not be found in central storage.", 404);
    }

    return {
      buffer: content.buffer,
      contentType: match.mimeType || content.contentType,
      file: match,
    };
  }

  async deleteFile(
    candidateProfileId: string,
    fileId: string,
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    options?: { requestOrigin?: string; fetchImpl?: typeof fetch; now?: Date }
  ): Promise<SeekerFilesListingResult & { deleted: true; deletedFileId: string }> {
    const candidate = await this.getAuthorizedCandidate(candidateProfileId, ctx, unit);
    const storageSeekerId = await resolveStorageSeekerId(candidate, unit, {
      pinIfMissing: false,
    });

    const match = (candidate.uploadedFiles || []).find((f) => f.fileId === fileId);
    if (!match) {
      throw createHttpError("Uploaded file not found.", 404);
    }

    if (
      match.unitId !== unit.unitId ||
      match.candidateProfileId !== candidate.seekerUniqueId ||
      match.seekerId !== storageSeekerId ||
      !isPathWithinUnitBoundary(match.githubPath, unit) ||
      !isPathWithinSeekerFolder(match.githubPath, storageSeekerId, unit)
    ) {
      throw createHttpError(
        "Forbidden: File does not belong to this Seeker registration and unit.",
        403
      );
    }

    // 1. Delete from central GitHub storage FIRST. If GitHub fails, DO NOT remove metadata!
    const deleted = await deleteStorageFile(
      match.githubPath,
      `chore(${candidate.seekerUniqueId}): delete seeker biodata file ${String(match.fileIndex).padStart(2, "0")}`,
      {
        unit,
        sha: match.githubSha || undefined,
        requestOrigin: options?.requestOrigin,
        fetchImpl: options?.fetchImpl,
      }
    );

    if (!deleted) {
      throw createHttpError(
        "Failed to delete file from central repository. The file has not been removed.",
        502,
        "GITHUB_DELETE_FAILED"
      );
    }

    const nowIso = (options?.now ?? new Date()).toISOString();
    const seekerStore = getUnitDataPlane(unit).seekers;
    if (!seekerStore.removeUploadedFileAtomic) {
      throw createHttpError(
        "Atomic file metadata removal is not supported by the active data store.",
        500
      );
    }

    // 2. Remove from persisted metadata without decrementing nextUploadedFileIndex
    const { seeker: updatedCandidate } = await seekerStore.removeUploadedFileAtomic({
      candidateProfileId: candidate.seekerUniqueId,
      fileId,
      nowIso,
    });

    const effectiveCandidate = updatedCandidate || candidate;
    const { allFiles, nextFileIndex } = await this.gatherSeekerRegistrationFiles(
      storageSeekerId,
      effectiveCandidate,
      unit
    );

    // 3. Refresh manifest.json in central GitHub storage
    const existingManifest = await readSeekerBiodataManifestFromGitHub(
      storageSeekerId,
      unit,
      { requestOrigin: options?.requestOrigin, fetchImpl: options?.fetchImpl }
    ).catch(() => null);

    await writeSeekerBiodataManifestToGitHub(
      storageSeekerId,
      buildManifest({
        storageSeekerId,
        unitId: unit.unitId,
        allFilesForSeeker: allFiles,
        nextFileIndex: Math.max(
          nextFileIndex,
          existingManifest?.manifest.nextFileIndex || 1
        ),
        nowIso,
      }),
      unit,
      {
        expectedSha: existingManifest?.sha,
        requestOrigin: options?.requestOrigin,
        fetchImpl: options?.fetchImpl,
      }
    ).catch(() => {
      // File is already deleted from GitHub & Firestore; manifest update failure should not mislead user about deletion,
      // though next upload/delete will reconcile it.
    });

    const candidateFiles = allFiles.filter(
      (f) => f.candidateProfileId === effectiveCandidate.seekerUniqueId
    );
    const totalBytes = allFiles.reduce((acc, f) => acc + f.fileSize, 0);

    return {
      deleted: true,
      deletedFileId: fileId,
      files: candidateFiles.map((f) => toSeekerUploadedFileDto(f, unit)),
      uploadCount: allFiles.length,
      candidateFileCount: candidateFiles.length,
      maxFiles: MAX_SEEKER_UPLOAD_FILES,
      remainingSlots: Math.max(0, MAX_SEEKER_UPLOAD_FILES - allFiles.length),
      totalBytes,
      maxTotalBytes: MAX_SEEKER_TOTAL_BYTES,
      storageSeekerId,
      source: "github_manifest",
    };
  }
}

export const seekerFileService = new SeekerFileService();
