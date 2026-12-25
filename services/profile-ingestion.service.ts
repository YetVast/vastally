import crypto from "crypto";
import { assertAuthenticated, isUnitAdminRole } from "@/lib/auth/rbac";
import { getUnitDataPlane, type UnitDataScope } from "@/lib/db";
import {
  MAX_BULK_IMPORT_FILES,
  MAX_BULK_TOTAL_BYTES,
  validateIngestionFileMetadata,
  validateIngestionFileSignature,
} from "@/lib/document-processing/extraction/bulkFileValidation";
import { extractUploadedFileServerSide } from "@/lib/document-processing/extraction/serverIngestionExtractor";
import { parseBiodata } from "@/lib/document-processing/parsing/biodataParser";
import { splitMultipleBiodatas } from "@/lib/document-processing/parsing/multiBiodataSplitter";
import {
  assessExtractionCompleteness,
  detectProfileTypeFromBiodata,
  extractBirthDateAndTimeFromBiodata,
  extractNamePartsFromFullName,
  prepareImportedStructuredBiodata,
} from "@/lib/seeker/import-helpers";
import {
  buildNormalizedSeekerNameKey,
  canUserAccessSeeker,
  generateSeekerBaseId,
  generateTemporaryProfileId,
  isDraftSeekerProfile,
  isPrivateSeekerProfile,
  projectDetailsFromBiodata,
  resolveProfileTypeMetadata,
  type TemporaryProfileIdPrefix,
} from "@/lib/seeker/profile";
import { normalizeProfileTypeValue } from "@/lib/seeker/terminology";
import { getDocumentStorage } from "@/lib/storage";
import { generateUUID } from "@/lib/utils/uuid";
import type {
  BulkImportCandidateOutcome,
  BulkImportDraftRowDto,
  BulkImportFileOutcome,
  ImportSourceKind,
  SeekerImportMetadata,
  SeekerProfileStatus,
  SeekerProfileType,
  SeekerRecord,
} from "@/types/seeker";
import type { VastSessionUser } from "@/types/user";

const MAX_PASTE_TEXT_BYTES = 100 * 1024; // 100 KB

export interface IngestionFileInput {
  name: string;
  mimeType: string;
  size: number;
  buffer: Buffer;
}

export interface SingleImportResult {
  seeker: SeekerRecord;
  deduplicated?: boolean;
  extractionStatus: "SUCCESS" | "PARTIAL";
  hasTemporaryId: boolean;
  missingFields: string[];
  warnings: string[];
}

export function sanitizeSeekerForClient(seeker: SeekerRecord): SeekerRecord {
  if (!seeker.importMetadata || !seeker.importMetadata.sourceStoragePath) {
    return seeker;
  }
  const { sourceStoragePath: _omitted, ...safeImportMetadata } = seeker.importMetadata;
  void _omitted;
  return {
    ...seeker,
    importMetadata: safeImportMetadata,
  };
}

function createHttpError(message: string, status: number, code?: string): Error {
  const err = new Error(message) as Error & { status?: number; code?: string };
  err.status = status;
  if (code) err.code = code;
  return err;
}

function normalizeIdempotencyKey(raw?: string | null): string | undefined {
  if (typeof raw !== "string") return undefined;
  const cleaned = raw.trim();
  if (!cleaned || !/^[a-zA-Z0-9_:\-]{8,128}$/.test(cleaned)) return undefined;
  return cleaned.replace(/:/g, "_");
}

function buildDeterministicContentIdemKey(params: {
  unitId: string;
  userId: string;
  sourceHash: string;
  recordIndex: number;
  kind: string;
}): string {
  const digest = crypto
    .createHash("sha256")
    .update(`${params.kind}|${params.unitId}|${params.userId}|${params.sourceHash}|${params.recordIndex}`)
    .digest("hex")
    .slice(0, 32);
  return `${params.kind}_${digest}`;
}

export function toBulkImportDraftRowDto(seeker: SeekerRecord): BulkImportDraftRowDto {
  const meta = seeker.importMetadata;
  const hasActualName = Boolean(seeker.fullName && seeker.fullName.trim());
  const profileTypeLabel: "Bride" | "Groom" | "Unknown" = seeker.profileTypeUnknown
    ? "Unknown"
    : seeker.candidateIdentity || (seeker.profileType === "GROOM" ? "Groom" : "Bride");

  return {
    profileId: seeker.seekerUniqueId,
    profileName: hasActualName ? seeker.fullName : seeker.seekerUniqueId,
    hasActualName,
    profileTypeLabel,
    dateOfBirth: seeker.dateOfBirth || "Not Available",
    sourceFileName: meta?.originalFileName || (meta?.sourceKind === "PASTE_TEXT" ? "Pasted Text" : "Manual"),
    sourceKind: meta?.sourceKind || "BULK_IMPORT",
    extractionStatus: meta?.extractionStatus || (hasActualName && seeker.dateOfBirth ? "SUCCESS" : "PARTIAL"),
    status: seeker.status,
    hasTemporaryId: Boolean(meta?.hasTemporaryId),
    missingFields: meta?.missingFields || [],
    warnings: meta?.warnings || [],
    createdAt: seeker.createdAt,
    updatedAt: seeker.updatedAt,
  };
}

/**
 * Unified server-side ingestion service integrating Paste Text, Single File,
 * and sequential Bulk Import directly into the existing VMV `seekers` store,
 * `parseBiodata` pipeline, and private `IDocumentStorage` adapter.
 *
 * Security invariants:
 * - Owner, creator, role, unit, and initial lifecycle status (`DRAFT` / `PRIVATE`)
 *   are always derived strictly from the server-verified session and unit scope.
 * - Client-supplied ownership, role, unitId, or status overrides are ignored.
 * - Private uploaded documents are stored strictly via `IDocumentStorage` and
 *   internal storage paths are stripped from all client DTOs.
 */
export class ProfileIngestionService {
  private getStore(unit?: UnitDataScope | null) {
    return getUnitDataPlane(unit).seekers;
  }

  private async persistPrivateSourceDocument(params: {
    unit?: UnitDataScope | null;
    userId: string;
    file: IngestionFileInput;
    sanitizedFileName: string;
    mimeType: string;
  }): Promise<string | undefined> {
    try {
      const storage = getDocumentStorage(params.unit);
      const storagePath = await storage.saveDocument(
        params.file.buffer,
        params.sanitizedFileName,
        params.mimeType,
        params.userId
      );
      return storagePath;
    } catch {
      // Do not crash profile creation if optional local/cloud private doc backup fails
      // in an environment without configured storage bucket; extraction still proceeds.
      return undefined;
    }
  }

  private async persistCandidateRecord(params: {
    user: VastSessionUser;
    unit?: (UnitDataScope & { slug?: string }) | null;
    rawText: string;
    sourceKind: Exclude<ImportSourceKind, "MANUAL">;
    forcedProfileType: SeekerProfileType | null;
    visibility: "PUBLIC" | "PRIVATE";
    originalFileName?: string;
    mimeType?: string;
    extractionMethod?: string;
    sourceStoragePath?: string;
    batchId?: string;
    recordIndex?: number;
    extraWarnings?: string[];
    idempotencyKey?: string;
    referenceDate?: Date;
  }): Promise<SingleImportResult> {
    const store = this.getStore(params.unit);
    const nowDate = params.referenceDate ?? new Date();
    const nowIso = nowDate.toISOString();
    const isAdmin = isUnitAdminRole(params.user.role);
    const isPrivateProfile = params.visibility === "PRIVATE";

    const parsed = parseBiodata(params.rawText);
    const nameParts = extractNamePartsFromFullName(parsed.fullName);
    const birthInfo = extractBirthDateAndTimeFromBiodata(parsed, nowDate);
    const detectedType = params.forcedProfileType
      ? { profileType: params.forcedProfileType, detected: true, basis: "user_selected" }
      : detectProfileTypeFromBiodata(parsed, params.rawText);

    const profileTypeUnknown = !detectedType.detected || !detectedType.profileType;
    const effectiveProfileType: SeekerProfileType = detectedType.profileType ?? "BRIDE";
    const profileMeta = resolveProfileTypeMetadata(effectiveProfileType);

    const hasName = nameParts.valid && Boolean(nameParts.fullName);
    const hasDob = Boolean(birthInfo.dateOfBirth);
    const hasTemporaryId = !(hasName && hasDob);

    let baseId: string;
    if (hasName && hasDob) {
      baseId = generateSeekerBaseId(
        nameParts.firstName || nameParts.fullName,
        nameParts.surname,
        birthInfo.dateOfBirth,
        birthInfo.timeOfBirth || "00:00"
      );
    } else {
      const tempPrefix: TemporaryProfileIdPrefix =
        params.sourceKind === "BULK_IMPORT"
          ? "biodata"
          : params.forcedProfileType === "BRIDE"
            ? "bride"
            : params.forcedProfileType === "GROOM"
              ? "groom"
              : "biodata";
      baseId = generateTemporaryProfileId(tempPrefix, nowDate);
    }

    const preparedBiodata = prepareImportedStructuredBiodata({
      parsed,
      profileType: profileTypeUnknown ? null : effectiveProfileType,
      fullName: hasName ? nameParts.fullName : "",
      dateOfBirth: birthInfo.dateOfBirth,
      timeOfBirth: birthInfo.timeOfBirth,
      sourceKind: params.sourceKind,
    });

    const details = projectDetailsFromBiodata(preparedBiodata);
    const { extractionStatus, missingFields } = assessExtractionCompleteness({
      hasName,
      hasDob,
      profileTypeDetected: !profileTypeUnknown,
      biodata: preparedBiodata,
    });

    const warnings = [
      ...birthInfo.warnings,
      ...(params.extraWarnings || []),
      ...(hasTemporaryId
        ? [
            `Temporary ID generated (${baseId}) because ${
              !hasName && !hasDob
                ? "candidate name and date of birth"
                : !hasName
                  ? "candidate name"
                  : "date of birth"
            } could not be extracted.`,
          ]
        : []),
    ];

    const nameKey = hasName
      ? buildNormalizedSeekerNameKey(nameParts.firstName, nameParts.surname)
      : {
          firstName: "",
          surname: "",
          fullName: "",
          normalizedFirstName: "",
          normalizedSurname: "",
          normalizedFullName: "",
          nameKeyHash: `incomplete_${generateUUID()}`,
        };

    // Flag potential duplicate against existing active non-Draft, non-Private profiles
    if (hasName) {
      try {
        const existingAll = await store.listSeekers();
        const dup = existingAll.find(
          (rec) =>
            !rec.isDeleted &&
            !isPrivateSeekerProfile(rec) &&
            !isDraftSeekerProfile(rec) &&
            (!params.unit?.unitId || !rec.unitId || rec.unitId === params.unit.unitId) &&
            rec.normalizedFirstName === nameKey.normalizedFirstName &&
            rec.normalizedSurname === nameKey.normalizedSurname
        );
        if (dup) {
          warnings.push(
            `Possible duplicate: an existing profile ("${dup.fullName}") already exists in this unit. Please review before saving.`
          );
        }
      } catch {
        // Non-blocking advisory check
      }
    }

    const ownerUserId = isPrivateProfile
      ? params.user.yvUserId
      : isAdmin
        ? null
        : params.user.yvUserId;
    const ownerEmail = isPrivateProfile
      ? params.user.email
        ? params.user.email.trim().toLowerCase()
        : null
      : isAdmin
        ? null
        : params.user.email
          ? params.user.email.trim().toLowerCase()
          : null;

    const creationSource = isPrivateProfile
      ? "PRIVATE_PROFILE_BY_USER"
      : isAdmin
        ? "ADMIN"
        : "MATCH_SEEKER";
    const status: SeekerProfileStatus = isPrivateProfile ? "PRIVATE" : "DRAFT";
    const tags = isPrivateProfile ? [] : isAdmin ? ["Added by Admin"] : [];
    const createdBy = params.user.displayName || params.user.email || params.user.yvUserId;
    const createdByEmail = params.user.email ? params.user.email.trim().toLowerCase() : null;

    const importMetadata: SeekerImportMetadata = {
      sourceKind: params.sourceKind,
      ...(params.originalFileName ? { originalFileName: params.originalFileName } : {}),
      ...(params.mimeType ? { mimeType: params.mimeType } : {}),
      ...(params.extractionMethod ? { extractionMethod: params.extractionMethod } : {}),
      extractionStatus,
      extractedAt: nowIso,
      ...(params.batchId ? { batchId: params.batchId } : {}),
      ...(params.recordIndex !== undefined ? { recordIndex: params.recordIndex } : {}),
      profileTypeDetected: !profileTypeUnknown,
      hasTemporaryId,
      missingFields,
      ...(warnings.length > 0 ? { warnings } : {}),
      ...(params.sourceStoragePath ? { sourceStoragePath: params.sourceStoragePath } : {}),
    };

    const result = await store.createSeekerAtomic({
      baseId,
      nameKeyHash: nameKey.nameKeyHash,
      normalizedFirstName: nameKey.normalizedFirstName,
      normalizedSurname: nameKey.normalizedSurname,
      ...(params.idempotencyKey ? { idempotencyKey: params.idempotencyKey } : {}),
      // Always skip global name uniqueness index while unreviewed (DRAFT) or incomplete
      // so empty/typo names never falsely collide or overwrite existing profiles.
      skipGlobalNameIndex: true,
      buildRecord: (seekerUniqueId: string): SeekerRecord => ({
        seekerUniqueId,
        profileId: seekerUniqueId,
        profileType: effectiveProfileType,
        ...(profileTypeUnknown ? { profileTypeUnknown: true } : {}),
        candidateIdentity: profileMeta.candidateIdentity,
        candidateGender: profileMeta.candidateGender,
        firstName: nameKey.firstName,
        surname: nameKey.surname,
        fullName: nameKey.fullName,
        name: nameKey.fullName,
        normalizedFirstName: nameKey.normalizedFirstName,
        normalizedSurname: nameKey.normalizedSurname,
        normalizedFullName: nameKey.normalizedFullName,
        dateOfBirth: birthInfo.dateOfBirth,
        timeOfBirth: birthInfo.timeOfBirth,
        birthTime12h: birthInfo.birthTime12h,
        ownerUserId,
        ownerEmail,
        ...(params.unit?.unitId ? { unitId: params.unit.unitId } : {}),
        ...(params.unit?.slug ? { unitSlug: params.unit.slug } : {}),
        ...(params.idempotencyKey ? { idempotencyKey: params.idempotencyKey } : {}),
        createdBy,
        createdByUserId: params.user.yvUserId,
        createdByEmail,
        createdByRole: params.user.role,
        creationSource,
        visibility: isPrivateProfile ? "PRIVATE" : "PUBLIC",
        importMetadata,
        createdAt: nowIso,
        updatedAt: nowIso,
        status,
        tags,
        moderationHistory: [],
        details,
        biodata: preparedBiodata,
        isDeleted: false,
      }),
    });

    if (!result.created) {
      throw createHttpError(
        "Unable to create imported profile due to a conflicting record.",
        409,
        "IMPORT_CONFLICT"
      );
    }

    const resolvedStatus = result.seeker.importMetadata?.extractionStatus ?? extractionStatus;
    return {
      seeker: sanitizeSeekerForClient(result.seeker),
      ...(result.deduplicated ? { deduplicated: true } : {}),
      extractionStatus: resolvedStatus === "SUCCESS" ? "SUCCESS" : "PARTIAL",
      hasTemporaryId: result.seeker.importMetadata?.hasTemporaryId ?? hasTemporaryId,
      missingFields: result.seeker.importMetadata?.missingFields ?? missingFields,
      warnings: result.seeker.importMetadata?.warnings ?? warnings,
    };
  }

  /**
   * Single Profile — Paste Text workflow.
   */
  async createProfileFromPasteText(
    user: VastSessionUser,
    input: {
      profileType: unknown;
      text: unknown;
      visibility?: "PUBLIC" | "PRIVATE";
      idempotencyKey?: string;
    },
    options?: { unit?: (UnitDataScope & { slug?: string }) | null; referenceDate?: Date }
  ): Promise<SingleImportResult> {
    assertAuthenticated(user);

    const profileType = normalizeProfileTypeValue(input.profileType);
    if (!profileType) {
      throw createHttpError(
        "Please select either Bride or Groom before continuing.",
        400,
        "INVALID_PROFILE_TYPE"
      );
    }

    const rawText = typeof input.text === "string" ? input.text.trim() : "";
    if (!rawText) {
      throw createHttpError(
        "Please paste biodata text before continuing.",
        400,
        "EMPTY_BIODATA_TEXT"
      );
    }
    if (Buffer.byteLength(rawText, "utf8") > MAX_PASTE_TEXT_BYTES) {
      throw createHttpError(
        "Pasted biodata text exceeds the 100 KB limit.",
        400,
        "TEXT_TOO_LARGE"
      );
    }

    const idempotencyKey = normalizeIdempotencyKey(input.idempotencyKey);

    return this.persistCandidateRecord({
      user,
      unit: options?.unit,
      rawText,
      sourceKind: "PASTE_TEXT",
      forcedProfileType: profileType,
      visibility: input.visibility === "PRIVATE" ? "PRIVATE" : "PUBLIC",
      extractionMethod: "paste_text",
      idempotencyKey,
      referenceDate: options?.referenceDate,
    });
  }

  /**
   * Single Profile — Add by Image / PDF / Word Document workflow.
   */
  async createProfileFromSingleFile(
    user: VastSessionUser,
    input: {
      profileType: unknown;
      file: IngestionFileInput;
      visibility?: "PUBLIC" | "PRIVATE";
      clientScannedPdfText?: string;
      idempotencyKey?: string;
    },
    options?: { unit?: (UnitDataScope & { slug?: string }) | null; referenceDate?: Date }
  ): Promise<SingleImportResult & { needsClientOcr?: false }> {
    assertAuthenticated(user);

    const profileType = normalizeProfileTypeValue(input.profileType);
    if (!profileType) {
      throw createHttpError(
        "Please select either Bride or Groom before uploading.",
        400,
        "INVALID_PROFILE_TYPE"
      );
    }

    const metaCheck = validateIngestionFileMetadata(
      {
        name: input.file.name,
        type: input.file.mimeType,
        size: input.file.size,
      },
      "single"
    );
    if (!metaCheck.valid || !metaCheck.extension || !metaCheck.sanitizedFileName || !metaCheck.normalizedMimeType) {
      throw createHttpError(metaCheck.error || "Invalid uploaded file.", 400, "INVALID_FILE");
    }

    const sigCheck = validateIngestionFileSignature(
      new Uint8Array(input.file.buffer),
      metaCheck.extension,
      metaCheck.sanitizedFileName
    );
    if (!sigCheck.valid) {
      throw createHttpError(
        sigCheck.error || "File content does not match its declared format.",
        400,
        "INVALID_FILE_SIGNATURE"
      );
    }

    const extraction = await extractUploadedFileServerSide({
      buffer: input.file.buffer,
      fileName: metaCheck.sanitizedFileName,
      fileKind: sigCheck.fileKind,
      clientScannedPdfText: input.clientScannedPdfText,
    });

    if (extraction.needsClientOcr) {
      const err = createHttpError(
        extraction.errors[0] || "PDF appears to be scanned and requires browser OCR.",
        422,
        "NEEDS_CLIENT_OCR"
      ) as Error & { needsClientOcr?: boolean };
      err.needsClientOcr = true;
      throw err;
    }

    if (!extraction.success || !extraction.extractedText.trim()) {
      throw createHttpError(
        extraction.errors[0] || "Could not extract readable text from the uploaded document.",
        422,
        "EXTRACTION_FAILED"
      );
    }

    const sourceStoragePath = await this.persistPrivateSourceDocument({
      unit: options?.unit,
      userId: user.yvUserId,
      file: input.file,
      sanitizedFileName: metaCheck.sanitizedFileName,
      mimeType: metaCheck.normalizedMimeType,
    });

    const idempotencyKey = normalizeIdempotencyKey(input.idempotencyKey);

    const created = await this.persistCandidateRecord({
      user,
      unit: options?.unit,
      rawText: extraction.extractedText,
      sourceKind: "SINGLE_FILE",
      forcedProfileType: profileType,
      visibility: input.visibility === "PRIVATE" ? "PRIVATE" : "PUBLIC",
      originalFileName: metaCheck.sanitizedFileName,
      mimeType: metaCheck.normalizedMimeType,
      extractionMethod: extraction.extractionMethod,
      sourceStoragePath,
      extraWarnings: extraction.warnings,
      idempotencyKey,
      referenceDate: options?.referenceDate,
    });

    return { ...created, needsClientOcr: false };
  }

  /**
   * Bulk Import — sequentially processes a single uploaded file (which may produce
   * 1 candidate profile from an image/single-profile PDF/DOCX, OR multiple independent
   * `DRAFT` profiles from a multi-row Excel workbook or multi-profile PDF/Word document).
   *
   * Never wraps multiple candidates inside one transaction: partial success is mandatory.
   */
  async processBulkImportFile(
    user: VastSessionUser,
    input: {
      file: IngestionFileInput;
      batchId?: string;
      clientScannedPdfText?: string;
    },
    options?: { unit?: (UnitDataScope & { slug?: string }) | null; referenceDate?: Date }
  ): Promise<BulkImportFileOutcome> {
    assertAuthenticated(user);

    const unitId = options?.unit?.unitId || "vastalliance";
    const metaCheck = validateIngestionFileMetadata(
      {
        name: input.file.name,
        type: input.file.mimeType,
        size: input.file.size,
      },
      "bulk"
    );

    if (!metaCheck.valid || !metaCheck.extension || !metaCheck.sanitizedFileName || !metaCheck.normalizedMimeType) {
      return {
        fileName: input.file.name,
        mimeType: input.file.mimeType,
        fileSize: input.file.size,
        processingState: "FAILED",
        candidates: [
          {
            recordIndex: 0,
            processingState: "FAILED",
            extractionStatus: "FAILED",
            sourceFileName: input.file.name,
            profileTypeLabel: "Unknown",
            error: metaCheck.error || "Unsupported or invalid file.",
          },
        ],
        createdCount: 0,
        failedCount: 1,
        error: metaCheck.error || "Unsupported or invalid file.",
      };
    }

    const sigCheck = validateIngestionFileSignature(
      new Uint8Array(input.file.buffer),
      metaCheck.extension,
      metaCheck.sanitizedFileName
    );
    if (!sigCheck.valid) {
      const errMsg = sigCheck.error || "File signature does not match extension.";
      return {
        fileName: metaCheck.sanitizedFileName,
        mimeType: metaCheck.normalizedMimeType,
        fileSize: input.file.size,
        processingState: "FAILED",
        candidates: [
          {
            recordIndex: 0,
            processingState: "FAILED",
            extractionStatus: "FAILED",
            sourceFileName: metaCheck.sanitizedFileName,
            profileTypeLabel: "Unknown",
            error: errMsg,
          },
        ],
        createdCount: 0,
        failedCount: 1,
        error: errMsg,
      };
    }

    const extraction = await extractUploadedFileServerSide({
      buffer: input.file.buffer,
      fileName: metaCheck.sanitizedFileName,
      fileKind: sigCheck.fileKind,
      clientScannedPdfText: input.clientScannedPdfText,
    });

    if (extraction.needsClientOcr) {
      const msg = extraction.errors[0] || "PDF appears scanned and needs OCR.";
      return {
        fileName: metaCheck.sanitizedFileName,
        mimeType: metaCheck.normalizedMimeType,
        fileSize: input.file.size,
        processingState: "FAILED",
        needsClientOcr: true,
        extractionMethod: extraction.extractionMethod,
        candidates: [],
        createdCount: 0,
        failedCount: 1,
        error: msg,
      };
    }

    if (!extraction.success) {
      const msg =
        extraction.errors[0] || `Failed to extract content from "${metaCheck.sanitizedFileName}".`;
      return {
        fileName: metaCheck.sanitizedFileName,
        mimeType: metaCheck.normalizedMimeType,
        fileSize: input.file.size,
        processingState: "FAILED",
        extractionMethod: extraction.extractionMethod,
        candidates: [
          {
            recordIndex: 0,
            processingState: "FAILED",
            extractionStatus: "FAILED",
            sourceFileName: metaCheck.sanitizedFileName,
            profileTypeLabel: "Unknown",
            error: msg,
          },
        ],
        createdCount: 0,
        failedCount: 1,
        skippedEmptyRows: extraction.skippedEmptyRows,
        warnings: extraction.warnings,
        error: msg,
      };
    }

    const sourceStoragePath = await this.persistPrivateSourceDocument({
      unit: options?.unit,
      userId: user.yvUserId,
      file: input.file,
      sanitizedFileName: metaCheck.sanitizedFileName,
      mimeType: metaCheck.normalizedMimeType,
    });

    const fileSha256 = crypto
      .createHash("sha256")
      .update(input.file.buffer)
      .digest("hex");

    // Determine independent candidate chunks to persist sequentially
    const candidateInputs: Array<{
      recordIndex: number;
      text: string;
      warnings: string[];
    }> = [];
    const fileWarnings = [...extraction.warnings];

    if (extraction.excelRecords && extraction.excelRecords.length > 0) {
      extraction.excelRecords.forEach((rec, idx) => {
        candidateInputs.push({
          recordIndex: idx,
          text: rec.formattedText,
          warnings: rec.warnings,
        });
      });
    } else if (sigCheck.fileKind === "image") {
      // Treat each independently uploaded biodata image as its own candidate source document
      candidateInputs.push({
        recordIndex: 0,
        text: extraction.extractedText,
        warnings: [],
      });
    } else {
      const split = splitMultipleBiodatas(extraction.extractedText);
      fileWarnings.push(...split.warnings);
      split.segments.forEach((seg, idx) => {
        candidateInputs.push({
          recordIndex: idx,
          text: seg.text,
          warnings: split.ambiguous ? split.warnings : [],
        });
      });
    }

    if (candidateInputs.length === 0) {
      const msg = `No identifiable candidate biodata records were found in "${metaCheck.sanitizedFileName}".`;
      return {
        fileName: metaCheck.sanitizedFileName,
        mimeType: metaCheck.normalizedMimeType,
        fileSize: input.file.size,
        processingState: "FAILED",
        extractionMethod: extraction.extractionMethod,
        candidates: [
          {
            recordIndex: 0,
            processingState: "FAILED",
            extractionStatus: "FAILED",
            sourceFileName: metaCheck.sanitizedFileName,
            profileTypeLabel: "Unknown",
            error: msg,
          },
        ],
        createdCount: 0,
        failedCount: 1,
        warnings: fileWarnings,
        error: msg,
      };
    }

    // Sequential creation — partial success guaranteed!
    const outcomes: BulkImportCandidateOutcome[] = [];
    let createdCount = 0;
    let failedCount = 0;

    for (const item of candidateInputs) {
      const idemKey = buildDeterministicContentIdemKey({
        unitId,
        userId: user.yvUserId,
        sourceHash: fileSha256,
        recordIndex: item.recordIndex,
        kind: "bulk",
      });

      try {
        const res = await this.persistCandidateRecord({
          user,
          unit: options?.unit,
          rawText: item.text,
          sourceKind: "BULK_IMPORT",
          forcedProfileType: null, // Bulk import identifies Bride/Groom automatically or leaves Unknown
          visibility: "PUBLIC",
          originalFileName: metaCheck.sanitizedFileName,
          mimeType: metaCheck.normalizedMimeType,
          extractionMethod: extraction.extractionMethod,
          sourceStoragePath,
          batchId: input.batchId,
          recordIndex: item.recordIndex,
          extraWarnings: item.warnings,
          idempotencyKey: idemKey,
          referenceDate: options?.referenceDate,
        });

        const s = res.seeker;
        const typeLabel: "Bride" | "Groom" | "Unknown" = s.profileTypeUnknown
          ? "Unknown"
          : s.candidateIdentity;
        createdCount++;
        outcomes.push({
          recordIndex: item.recordIndex,
          processingState: "DRAFT_CREATED",
          extractionStatus: res.extractionStatus,
          sourceFileName: metaCheck.sanitizedFileName,
          profileId: s.seekerUniqueId,
          profileName: s.fullName || s.seekerUniqueId,
          profileTypeLabel: typeLabel,
          dateOfBirth: s.dateOfBirth || "Not Available",
          status: "DRAFT",
          hasTemporaryId: res.hasTemporaryId,
          deduplicated: Boolean(res.deduplicated),
          missingFields: res.missingFields,
          warnings: res.warnings,
        });
      } catch (err) {
        failedCount++;
        outcomes.push({
          recordIndex: item.recordIndex,
          processingState: "FAILED",
          extractionStatus: "FAILED",
          sourceFileName: metaCheck.sanitizedFileName,
          profileTypeLabel: "Unknown",
          error: (err as Error).message || "Failed to persist Draft profile record.",
        });
      }
    }

    return {
      fileName: metaCheck.sanitizedFileName,
      mimeType: metaCheck.normalizedMimeType,
      fileSize: input.file.size,
      processingState: createdCount > 0 ? "DRAFT_CREATED" : "FAILED",
      extractionMethod: extraction.extractionMethod,
      candidates: outcomes,
      createdCount,
      failedCount,
      ...(extraction.skippedEmptyRows !== undefined
        ? { skippedEmptyRows: extraction.skippedEmptyRows }
        : {}),
      ...(fileWarnings.length > 0 ? { warnings: fileWarnings } : {}),
      ...(createdCount === 0 && outcomes[0]?.error ? { error: outcomes[0].error } : {}),
    };
  }

  /**
   * Processes an entire batch of uploaded files sequentially with partial success.
   */
  async processBulkImportBatch(
    user: VastSessionUser,
    files: IngestionFileInput[],
    options?: {
      unit?: (UnitDataScope & { slug?: string }) | null;
      batchId?: string;
      referenceDate?: Date;
    }
  ): Promise<{
    batchId: string;
    files: BulkImportFileOutcome[];
    totalCreated: number;
    totalFailed: number;
  }> {
    assertAuthenticated(user);

    if (!files || files.length === 0) {
      throw createHttpError("Please upload at least one file.", 400, "NO_FILES");
    }
    if (files.length > MAX_BULK_IMPORT_FILES) {
      throw createHttpError(
        `Maximum of ${MAX_BULK_IMPORT_FILES} files allowed per bulk import session.`,
        400,
        "TOO_MANY_FILES"
      );
    }
    const totalBytes = files.reduce((sum, f) => sum + (f.size || 0), 0);
    if (totalBytes > MAX_BULK_TOTAL_BYTES) {
      throw createHttpError(
        "Aggregate upload size exceeds the 50 MB batch limit.",
        400,
        "BATCH_SIZE_EXCEEDED"
      );
    }

    const batchId = options?.batchId || `batch_${generateUUID()}`;
    const fileOutcomes: BulkImportFileOutcome[] = [];
    let totalCreated = 0;
    let totalFailed = 0;

    for (const file of files) {
      const outcome = await this.processBulkImportFile(
        user,
        { file, batchId },
        { unit: options?.unit, referenceDate: options?.referenceDate }
      );
      fileOutcomes.push(outcome);
      totalCreated += outcome.createdCount;
      totalFailed += outcome.failedCount;
    }

    return {
      batchId,
      files: fileOutcomes,
      totalCreated,
      totalFailed,
    };
  }

  /**
   * Lists persisted `DRAFT` profiles accessible to the current user inside the unit
   * so closing/reopening the Bulk Import interface never loses created Drafts.
   */
  async listAccessibleDraftProfiles(
    user: VastSessionUser,
    unit?: UnitDataScope | null
  ): Promise<BulkImportDraftRowDto[]> {
    assertAuthenticated(user);
    const store = this.getStore(unit);
    const all = isUnitAdminRole(user.role)
      ? await store.listSeekers()
      : await store.listSeekersByOwner(user.yvUserId, user.email);

    return all
      .filter((rec) => {
        if (rec.isDeleted) return false;
        if (unit?.unitId && rec.unitId && rec.unitId !== unit.unitId) return false;
        if (!isDraftSeekerProfile(rec)) return false;
        return canUserAccessSeeker(user, rec);
      })
      .sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0))
      .map(toBulkImportDraftRowDto);
  }
}

export const profileIngestionService = new ProfileIngestionService();
