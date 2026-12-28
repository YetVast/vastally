import crypto from "crypto";
import { assertAuthenticated, isUnitAdminRole } from "@/lib/auth/rbac";
import { getUnitDataPlane, type UnitDataScope } from "@/lib/db";
import { readDocument } from "@/lib/document-processing/extraction/readDocument";
import { parseBiodata } from "@/lib/document-processing/parsing/biodataParser";
import { splitMultipleBiodatas } from "@/lib/document-processing/parsing/multiBiodataSplitter";
import { HttpError } from "@/lib/errors";
import { checkUpload, checkUploadContent } from "@/lib/seeker/file-validation";
import {
  assessExtractionCompleteness,
  detectProfileType,
  findBirth,
  prepareImportedBiodata,
  splitFullName,
} from "@/lib/seeker/import-helpers";
import { buildNewSeekerRecord, cleanIdempotencyKey } from "@/lib/seeker/new-record";
import { verifiedEmail } from "@/lib/seeker/ownership";
import {
  buildNormalizedSeekerNameKey,
  canUserAccessSeeker,
  isDraftSeekerProfile,
  isPrivateSeekerProfile,
} from "@/lib/seeker/profile";
import { normalizeProfileTypeValue } from "@/lib/seeker/terminology";
import { getDocumentStorage } from "@/lib/storage";
import { isInUnit } from "@/services/own-profiles.service";
import { seekerService } from "@/services/seeker.service";
import type {
  BulkImportCandidateOutcome,
  BulkImportDraftRowDto,
  BulkImportFileOutcome,
  ImportSourceKind,
  SeekerProfileType,
  SeekerRecord,
} from "@/types/seeker";
import type { VastSessionUser } from "@/types/user";

const MAX_TEXT_BYTES = 100 * 1024;
const MAX_CANDIDATES_PER_FILE = 500;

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
  missingFields: string[];
  warnings: string[];
}

interface ImportOptions {
  unit: UnitDataScope;
  referenceDate?: Date;
}

/** Removes the internal address of the original document. */
export function sanitizeSeekerForClient(seeker: SeekerRecord): SeekerRecord {
  if (!seeker.importMetadata?.sourceStoragePath) return seeker;
  const { sourceStoragePath: _internal, ...importMetadata } = seeker.importMetadata;
  return { ...seeker, importMetadata };
}

const profileTypeLabel = (seeker: SeekerRecord) =>
  seeker.profileTypeUnknown ? "Unknown" : seeker.candidateIdentity;

function toBulkImportDraftRowDto(seeker: SeekerRecord): BulkImportDraftRowDto {
  const meta = seeker.importMetadata;
  const hasActualName = Boolean(seeker.fullName?.trim());
  return {
    profileId: seeker.seekerUniqueId,
    profileName: hasActualName ? seeker.fullName : seeker.seekerUniqueId,
    hasActualName,
    profileTypeLabel: profileTypeLabel(seeker),
    dateOfBirth: seeker.dateOfBirth || "Not Available",
    sourceFileName:
      meta?.originalFileName || (meta?.sourceKind === "PASTE_TEXT" ? "Pasted Text" : "Manual"),
    sourceKind: meta?.sourceKind ?? "BULK_IMPORT",
    extractionStatus: meta?.extractionStatus ?? "PARTIAL",
    status: seeker.status,
    missingFields: meta?.missingFields ?? [],
    warnings: meta?.warnings ?? [],
    createdAt: seeker.createdAt,
    updatedAt: seeker.updatedAt,
  };
}

function requireProfileType(value: unknown): SeekerProfileType {
  const profileType = normalizeProfileTypeValue(value);
  if (!profileType) {
    throw new HttpError(
      400,
      "Please select either Bride or Groom before continuing.",
      "INVALID_PROFILE_TYPE"
    );
  }
  return profileType;
}

function assertTextFits(text: string): void {
  if (Buffer.byteLength(text, "utf8") > MAX_TEXT_BYTES) {
    throw new HttpError(400, "Biodata text exceeds the 100 KB limit.", "TEXT_TOO_LARGE");
  }
}

/** Checks a file's type, size and real content, then reads its text. */
async function readUploadedFile(
  file: IngestionFileInput,
  purpose: "single" | "bulk",
  scannedText?: string
) {
  const { name, mimeType: type, buffer } = file;
  const check = checkUpload({ name, type, size: buffer.byteLength }, purpose);
  if (!check.valid) throw new HttpError(400, check.error, "INVALID_FILE");
  const { fileName, mimeType, kind } = check;
  const problem = checkUploadContent(buffer, fileName);
  if (problem) throw new HttpError(400, problem, "INVALID_FILE_SIGNATURE");
  if (scannedText) assertTextFits(scannedText);
  const content = await readDocument({ buffer, fileName, kind, scannedText });
  return { fileName, mimeType, kind, content };
}

type ReadFile = Awaited<ReturnType<typeof readUploadedFile>>;

/** The separate candidates in one file: rows of a workbook, or biodatas after one another. */
function listCandidatesInFile({ kind, content }: ReadFile) {
  const { records, text, warnings } = content;
  if (records) return records;
  if (kind === "image") return [{ text, warnings }];
  return splitMultipleBiodatas(text).map((segment) => ({
    text: segment.text,
    warnings: [...warnings, ...segment.warnings],
  }));
}

/** Reads biodatas from pasted text and files, and stores them as drafts to be reviewed. */
export class ProfileIngestionService {
  async createProfileFromPasteText(
    user: VastSessionUser,
    input: {
      profileType: unknown;
      text: unknown;
      visibility?: "PUBLIC" | "PRIVATE";
      idempotencyKey?: string;
    },
    options: ImportOptions
  ): Promise<SingleImportResult> {
    assertAuthenticated(user);
    const profileType = requireProfileType(input.profileType);
    const text = typeof input.text === "string" ? input.text.trim() : "";
    if (!text) {
      throw new HttpError(400, "Please paste biodata text before continuing.", "EMPTY_BIODATA_TEXT");
    }
    assertTextFits(text);
    return this.createCandidate(user, options, {
      text,
      profileType,
      isPrivate: input.visibility === "PRIVATE",
      sourceKind: "PASTE_TEXT",
      source: { extractionMethod: "paste_text" },
      warnings: [],
      idempotencyKey: cleanIdempotencyKey(input.idempotencyKey),
      existing: await this.listExisting(options.unit),
    });
  }

  async createProfileFromSingleFile(
    user: VastSessionUser,
    input: {
      profileType: unknown;
      file: IngestionFileInput;
      visibility?: "PUBLIC" | "PRIVATE";
      clientScannedPdfText?: string;
      idempotencyKey?: string;
    },
    options: ImportOptions
  ): Promise<SingleImportResult> {
    assertAuthenticated(user);
    const profileType = requireProfileType(input.profileType);
    const read = await readUploadedFile(input.file, "single", input.clientScannedPdfText);
    const original = await this.keepOriginal(user, options.unit, input.file, read);
    const result = await this.createCandidate(user, options, {
      text: read.content.text,
      profileType,
      isPrivate: input.visibility === "PRIVATE",
      sourceKind: "SINGLE_FILE",
      source: original.source,
      warnings: [...read.content.warnings, ...original.warnings],
      idempotencyKey: cleanIdempotencyKey(input.idempotencyKey),
      existing: await this.listExisting(options.unit),
    });
    if (result.deduplicated) await original.discard();
    return result;
  }

  /** Imports one file of a bulk import. What fails is reported and never stops the rest. */
  async processBulkImportFile(
    user: VastSessionUser,
    input: { file: IngestionFileInput; batchId?: string; clientScannedPdfText?: string },
    options: ImportOptions
  ): Promise<BulkImportFileOutcome> {
    assertAuthenticated(user);
    const { file } = input;
    const failedFile = (error: string) => ({
      candidates: [{ error }],
      createdCount: 0,
      failedCount: 1,
      error,
    });

    let read: ReadFile;
    try {
      read = await readUploadedFile(file, "bulk", input.clientScannedPdfText);
    } catch (error) {
      // The browser has to read a scan first, and then sends the file again.
      if (!(error instanceof HttpError) || error.code === "NEEDS_CLIENT_OCR") throw error;
      return failedFile(error.message);
    }
    const candidates = listCandidatesInFile(read);
    if (candidates.length > MAX_CANDIDATES_PER_FILE) {
      return failedFile(
        `"${read.fileName}" holds ${candidates.length} candidates. Please split it into files of at most ${MAX_CANDIDATES_PER_FILE}.`
      );
    }

    const original = await this.keepOriginal(user, options.unit, file, read);
    const existing = await this.listExisting(options.unit);
    const fileHash = crypto.createHash("sha256").update(file.buffer).digest("hex");
    const outcomes: BulkImportCandidateOutcome[] = [];
    for (const [recordIndex, candidate] of candidates.entries()) {
      try {
        const { seeker, deduplicated } = await this.createCandidate(user, options, {
          text: candidate.text,
          profileType: null,
          isPrivate: false,
          sourceKind: "BULK_IMPORT",
          source: {
            ...original.source,
            recordIndex,
            ...(input.batchId ? { batchId: input.batchId } : {}),
          },
          warnings: [...candidate.warnings, ...original.warnings],
          // Importing the same file again finds the drafts it already made.
          idempotencyKey: `bulk_${crypto
            .createHash("sha256")
            .update(`bulk|${options.unit.unitId}|${user.yvUserId}|${fileHash}|${recordIndex}`)
            .digest("hex")
            .slice(0, 32)}`,
          existing,
        });
        outcomes.push({
          profileId: seeker.seekerUniqueId,
          ...(deduplicated ? { deduplicated } : {}),
        });
      } catch (error) {
        console.error("Could not store an imported candidate:", error);
        outcomes.push({
          error: error instanceof HttpError ? error.message : "This profile could not be saved.",
        });
      }
    }

    const created = outcomes.filter((outcome) => outcome.profileId);
    if (created.every((outcome) => outcome.deduplicated)) await original.discard();
    const error = outcomes.find((outcome) => outcome.error)?.error;
    const { warnings } = read.content;
    return {
      candidates: outcomes,
      createdCount: created.length,
      failedCount: outcomes.length - created.length,
      ...(warnings.length > 0 ? { warnings } : {}),
      ...(error ? { error } : {}),
    };
  }

  /** Imported drafts that the caller may still review. */
  async listAccessibleDraftProfiles(
    user: VastSessionUser,
    unit: UnitDataScope
  ): Promise<BulkImportDraftRowDto[]> {
    assertAuthenticated(user);
    const { seekers } = getUnitDataPlane(unit);
    const candidates = isUnitAdminRole(user.role)
      ? await seekers.listSeekers()
      : await seekers.listSeekersByOwner(user.yvUserId, verifiedEmail(user));
    return candidates
      .filter(
        (seeker) =>
          isInUnit(seeker, unit) &&
          isDraftSeekerProfile(seeker) &&
          canUserAccessSeeker(user, seeker)
      )
      .map(toBulkImportDraftRowDto);
  }

  /** Reviewed candidates of the bureau, to point out possible duplicates. */
  private async listExisting(unit: UnitDataScope): Promise<SeekerRecord[]> {
    const seekers = await getUnitDataPlane(unit).seekers.listSeekers();
    return seekers.filter(
      (seeker) =>
        isInUnit(seeker, unit) && !isPrivateSeekerProfile(seeker) && !isDraftSeekerProfile(seeker)
    );
  }

  /**
   * Keeps the uploaded document. An import still goes on when that fails, but whoever uploaded
   * it is told to keep their own copy.
   */
  private async keepOriginal(
    user: VastSessionUser,
    unit: UnitDataScope,
    file: IngestionFileInput,
    { fileName, mimeType, content }: ReadFile
  ) {
    const source = {
      originalFileName: fileName,
      mimeType,
      extractionMethod: content.method,
    };
    try {
      const storage = getDocumentStorage(unit);
      const sourceStoragePath = await storage.saveDocument(
        file.buffer,
        fileName,
        mimeType,
        user.yvUserId
      );
      return {
        source: { ...source, sourceStoragePath },
        warnings: [],
        /** For a repeated upload, whose first copy is already kept. */
        discard: () =>
          storage
            .deleteDocument(sourceStoragePath)
            .catch((error: unknown) => console.error("Could not remove a second copy:", error)),
      };
    } catch (error) {
      console.error("Could not keep an uploaded document:", error);
      return {
        source,
        warnings: [`The original file "${fileName}" could not be stored. Please keep your own copy.`],
        discard: async () => {},
      };
    }
  }

  private async createCandidate(
    user: VastSessionUser,
    { unit, referenceDate }: ImportOptions,
    input: {
      text: string;
      /** `null`: work it out from the biodata. */
      profileType: SeekerProfileType | null;
      isPrivate: boolean;
      sourceKind: Exclude<ImportSourceKind, "MANUAL">;
      source: Partial<SeekerRecord["importMetadata"]>;
      warnings: string[];
      idempotencyKey?: string;
      existing: SeekerRecord[];
    }
  ): Promise<SingleImportResult> {
    const now = referenceDate ?? new Date();
    const nowIso = now.toISOString();
    const parsed = parseBiodata(input.text);
    const { firstName, surname } = splitFullName(parsed.fullName);
    const name = buildNormalizedSeekerNameKey(firstName, surname);
    const birth = findBirth(parsed, now);
    const profileType = input.profileType ?? detectProfileType(parsed);
    const biodata = prepareImportedBiodata(parsed, {
      profileType,
      fullName: name.fullName,
      dateOfBirth: birth.dateOfBirth,
      timeOfBirth: birth.timeOfBirth,
    });
    const { extractionStatus, missingFields } = assessExtractionCompleteness({
      hasName: Boolean(name.fullName),
      hasDob: Boolean(birth.dateOfBirth),
      hasProfileType: profileType !== null,
      biodata,
    });

    const duplicate =
      name.fullName &&
      input.existing.find(
        (seeker) =>
          seeker.normalizedFirstName === name.normalizedFirstName &&
          seeker.normalizedSurname === name.normalizedSurname &&
          (!birth.dateOfBirth || seeker.dateOfBirth === birth.dateOfBirth)
      );
    const warnings = [
      ...birth.warnings,
      ...input.warnings,
      ...(duplicate
        ? [
            `Possible duplicate: an existing profile ("${duplicate.fullName}") already exists in this unit. Please review before saving.`,
          ]
        : []),
    ];

    const result = await getUnitDataPlane(unit).seekers.createSeeker(
      buildNewSeekerRecord({
        user,
        unit,
        isPrivate: input.isPrivate,
        isDraft: true,
        profileType,
        name,
        dateOfBirth: birth.dateOfBirth,
        timeOfBirth: birth.timeOfBirth,
        biodata,
        importMetadata: {
          ...input.source,
          sourceKind: input.sourceKind,
          extractionStatus,
          extractedAt: nowIso,
          profileTypeDetected: profileType !== null,
          missingFields,
          ...(warnings.length > 0 ? { warnings } : {}),
        },
        idempotencyKey: input.idempotencyKey,
        nowIso,
      })
    );
    // Cannot happen without `refuseDuplicate`; the check is here for the compiler.
    if (!result.created) throw new HttpError(409, "This profile already exists.");
    if (input.isPrivate) {
      await seekerService.savePrivateProfile(result.seeker, user.yvUserId, unit);
    }
    const stored = result.seeker.importMetadata;
    return {
      seeker: sanitizeSeekerForClient(result.seeker),
      ...(result.deduplicated ? { deduplicated: true } : {}),
      extractionStatus: stored?.extractionStatus === "SUCCESS" ? "SUCCESS" : "PARTIAL",
      missingFields: stored?.missingFields ?? [],
      warnings: stored?.warnings ?? [],
    };
  }
}

export const profileIngestionService = new ProfileIngestionService();
