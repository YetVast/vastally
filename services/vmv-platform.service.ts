import { getUnitDataPlane, getVmvControlPlaneStore } from "@/lib/db";
import { toUnitAdminAssignmentRecord } from "@/lib/db/vmv-document-helpers";
import { assertUnitAdminAccess, assertVmvAdmin } from "@/lib/auth/rbac";
import { buildPhoneActionLinks } from "@/lib/document-processing/normalization/phoneNormalizer";
import { DATA_REPO_NAME } from "@/lib/github/github-storage-auth";
import {
  getGitHubContentProxyUrl,
  getUnitGitHubFolderPaths,
  rollbackUnitGitHubPaths,
  syncUnitFolderAndAssetsToGitHub,
} from "@/lib/github/github-storage";
import { DEFAULT_LEGACY_UNIT_ID, validateUnitSlug } from "@/lib/vmv/slug";
import { generateUnitId } from "@/lib/vmv/unit-id";
import {
  DEFAULT_UNIT_FEATURES,
  resolveDefaultLegacyUnit,
  toPublicUnitSummary,
} from "@/lib/vmv/unit-resolver";
import type { ServerAuthorizationContext, VastSessionUser } from "@/types/user";
import type {
  AddUnitAdminInput,
  CreateUnitInput,
  EmbeddedUnitAdminRecord,
  PublicUnitSummary,
  SaveUnitInput,
  UnitAdminAssignmentRecord,
  UnitAdminAssignmentStatus,
  UnitRecord,
  UnitStatus,
  UpdateUnitAdminInput,
  UpdateUnitInput,
} from "@/types/vmv";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const VALID_UNIT_STATUSES = new Set<UnitStatus>([
  "PENDING_SETUP",
  "ACTIVE",
  "SUSPENDED",
  "REJECTED",
  "ARCHIVED",
]);
const VALID_UNIT_ADMIN_STATUSES = new Set<UnitAdminAssignmentStatus>([
  "ACTIVE",
  "SUSPENDED",
  "REVOKED",
]);

/**
 * Allowed business lifecycle transitions on `unit.status`.
 * Technical `provisioningState` remains completely independent of these transitions.
 */
export const ALLOWED_UNIT_STATUS_TRANSITIONS: Record<UnitStatus, UnitStatus[]> = {
  PENDING_SETUP: ["ACTIVE", "REJECTED", "SUSPENDED", "ARCHIVED"],
  ACTIVE: ["SUSPENDED", "ARCHIVED"],
  SUSPENDED: ["ACTIVE", "ARCHIVED"],
  REJECTED: ["PENDING_SETUP", "ARCHIVED"],
  ARCHIVED: [],
};

const ALLOWED_IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);
const MAX_UNIT_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_DESCRIPTION_LENGTH = 500;

function actorInfo(actor: VastSessionUser | ServerAuthorizationContext): {
  actorUserId: string;
  actorName: string;
} {
  const user = "platformRole" in actor ? actor.user : actor;
  return {
    actorUserId: user.yvUserId,
    actorName: user.displayName || user.email || user.yvUserId,
  };
}

export function getUnitDetailsUrl(unitId: string): string {
  return `/vmv-admin/editunit/${encodeURIComponent(unitId)}`;
}

function safeDecodeUnitId(rawUnitId: string): string {
  const trimmed = (rawUnitId || "").trim();
  if (!trimmed) return "";
  try {
    return decodeURIComponent(trimmed).trim();
  } catch {
    return trimmed;
  }
}

function createHttpError(
  message: string,
  status: number,
  extra?: {
    unitId?: string;
    detailsUrl?: string;
    recoverable?: boolean;
    provisioningStatus?: UnitRecord["dataStoreConfig"]["provisioningStatus"];
    stage?: string;
    code?: string;
  }
): Error {
  const err = new Error(message) as Error & {
    status?: number;
    unitId?: string;
    detailsUrl?: string;
    recoverable?: boolean;
    provisioningStatus?: UnitRecord["dataStoreConfig"]["provisioningStatus"];
    stage?: string;
    code?: string;
  };
  err.status = status;
  if (extra) {
    Object.assign(err, extra);
  }
  return err;
}

function validateAndNormalizeEmails(rawEmails: unknown): string[] {
  if (!Array.isArray(rawEmails) || rawEmails.length === 0) {
    throw createHttpError(
      "At least one valid UnitAdmin email address is required.",
      400
    );
  }

  const seen = new Set<string>();
  const normalizedList: string[] = [];

  for (const item of rawEmails) {
    if (typeof item !== "string") {
      throw createHttpError("Each UnitAdmin email must be a text email address.", 400);
    }
    const email = item.trim().toLowerCase();
    if (!email) {
      throw createHttpError(
        "UnitAdmin email addresses cannot be blank. At least one valid UnitAdmin email must remain.",
        400
      );
    }
    if (!EMAIL_REGEX.test(email)) {
      throw createHttpError(`Invalid UnitAdmin email address: "${item.trim()}".`, 400);
    }
    if (seen.has(email)) {
      throw createHttpError(
        `Duplicate UnitAdmin email addresses are not allowed: ${email}.`,
        400
      );
    }
    seen.add(email);
    normalizedList.push(email);
  }

  return normalizedList;
}

function validateOptionalDescription(rawDescription: unknown): string | undefined {
  if (rawDescription === undefined || rawDescription === null) return undefined;
  if (typeof rawDescription !== "string") {
    throw createHttpError("Unit description must be text.", 400);
  }
  const trimmed = rawDescription.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > MAX_DESCRIPTION_LENGTH) {
    throw createHttpError(
      `Unit description must be ${MAX_DESCRIPTION_LENGTH} characters or fewer.`,
      400
    );
  }
  return trimmed;
}

function validateOptionalPhone(rawPhone: unknown): string | undefined {
  if (rawPhone === undefined || rawPhone === null) return undefined;
  if (typeof rawPhone !== "string") {
    throw createHttpError("UnitAdmin phone number must be a string.", 400);
  }
  const trimmed = rawPhone.trim();
  if (!trimmed) return undefined;
  const parsed = buildPhoneActionLinks(trimmed);
  if (!parsed) {
    throw createHttpError(
      "Please enter a valid UnitAdmin contact phone number (7–15 digits).",
      400
    );
  }
  return trimmed;
}

function validateOptionalYvUserId(rawYvUserId: unknown): string | null {
  if (rawYvUserId === undefined || rawYvUserId === null) return null;
  if (typeof rawYvUserId !== "string") {
    throw createHttpError("Yet Vast User ID must be text.", 400);
  }
  const trimmed = rawYvUserId.trim();
  if (!trimmed) return null;
  if (/[\s,/\\[\]]/.test(trimmed) || trimmed.length > 128) {
    throw createHttpError("Invalid Yet Vast User ID format.", 400);
  }
  return trimmed;
}

function validateSelectionImageInput(
  base64: unknown,
  mimeType: unknown,
  label: string
): { base64Content: string; mimeType: string } {
  if (typeof base64 !== "string" || !base64.trim()) {
    throw createHttpError(`${label} file data is missing.`, 400);
  }
  if (typeof mimeType !== "string" || !ALLOWED_IMAGE_MIMES.has(mimeType)) {
    throw createHttpError(`${label} must be a JPG, PNG, or WebP image.`, 400);
  }
  const byteSize = Buffer.byteLength(base64, "base64");
  if (byteSize <= 0 || byteSize > MAX_UNIT_IMAGE_BYTES) {
    throw createHttpError(`${label} must be between 1 byte and 5MB.`, 400);
  }
  return { base64Content: base64, mimeType };
}

/**
 * Pure helper that reconciles embedded `unitAdmins` on a single unit document
 * with a desired normalized email list, preserving claimed `yvUserId` identities,
 * keeping existing metadata intact, and marking removed entries `REVOKED`.
 */
function reconcileEmbeddedUnitAdmins(
  existingAdmins: EmbeddedUnitAdminRecord[],
  desiredEmails: string[],
  actor: { actorUserId: string; actorName: string },
  now: string
): EmbeddedUnitAdminRecord[] {
  const desiredSet = new Set(desiredEmails.map((e) => e.trim().toLowerCase()));
  const byEmail = new Map<string, EmbeddedUnitAdminRecord>();
  const nextEntries: EmbeddedUnitAdminRecord[] = [];
  const handledEmails = new Set<string>();

  for (const entry of existingAdmins || []) {
    const emailKey = entry.email.trim().toLowerCase();
    if (emailKey && !byEmail.has(emailKey)) {
      byEmail.set(emailKey, entry);
    }
  }

  for (const email of desiredEmails) {
    const match = byEmail.get(email);
    handledEmails.add(email);
    if (match) {
      const reactivated: EmbeddedUnitAdminRecord = {
        ...match,
        email,
        displayName: match.displayName || email,
        status: "ACTIVE",
        updatedAt: now,
      };
      delete reactivated.revokedAt;
      delete reactivated.revocationReason;
      nextEntries.push(reactivated);
    } else {
      nextEntries.push({
        yvUserId: null,
        email,
        displayName: email,
        status: "ACTIVE",
        assignedAt: now,
        assignedByYvUserId: actor.actorUserId,
        assignedByName: actor.actorName,
        updatedAt: now,
      });
    }
  }

  for (const prev of existingAdmins || []) {
    const prevEmail = prev.email.trim().toLowerCase();
    if (prevEmail && handledEmails.has(prevEmail)) continue;
    if (prev.status === "ACTIVE" && (!prevEmail || !desiredSet.has(prevEmail))) {
      nextEntries.push({
        ...prev,
        status: "REVOKED",
        revokedAt: now,
        revocationReason: "Removed from unit UnitAdmin emails",
        updatedAt: now,
      });
    } else {
      // Preserve existing SUSPENDED / REVOKED history inside the same document.
      nextEntries.push(prev);
    }
  }

  return nextEntries;
}

function activeAssignmentViews(unit: UnitRecord): UnitAdminAssignmentRecord[] {
  return (unit.unitAdmins || [])
    .filter((entry) => entry.status === "ACTIVE")
    .map((entry) => toUnitAdminAssignmentRecord(unit, entry));
}

function deriveEffectiveEmails(unit: UnitRecord): string[] {
  const fromAdmins = (unit.unitAdmins || [])
    .filter((a) => a.status === "ACTIVE" && a.email)
    .map((a) => a.email.trim().toLowerCase());
  return Array.from(
    new Set([
      ...fromAdmins,
      ...(unit.unitAdminEmails || []).map((e) => e.trim().toLowerCase()).filter(Boolean),
    ])
  );
}

export class VmvPlatformService {
  private get store() {
    return getVmvControlPlaneStore();
  }

  private async syncUnitDataPlaneConfig(unit: UnitRecord, actorUserId: string): Promise<void> {
    const plane = getUnitDataPlane(unit);
    const existingCfg = await plane.config.getConfig();
    await plane.config.saveConfig({
      id: "vastalliance_config",
      displayName: unit.name,
      ...(unit.unitAdminPhone ? { adminContactPhone: unit.unitAdminPhone } : {}),
      ...(unit.brideSelectionImagePath
        ? { brideSelectionImagePath: unit.brideSelectionImagePath }
        : {}),
      ...(unit.brideSelectionImageUrl
        ? { brideSelectionImageUrl: unit.brideSelectionImageUrl }
        : existingCfg?.brideSelectionImageStoragePath
          ? {
              brideSelectionImageStoragePath: existingCfg.brideSelectionImageStoragePath,
              brideSelectionImageUrl: existingCfg.brideSelectionImageUrl,
            }
          : {}),
      ...(unit.groomSelectionImagePath
        ? { groomSelectionImagePath: unit.groomSelectionImagePath }
        : {}),
      ...(unit.groomSelectionImageUrl
        ? { groomSelectionImageUrl: unit.groomSelectionImageUrl }
        : existingCfg?.groomSelectionImageStoragePath
          ? {
              groomSelectionImageStoragePath: existingCfg.groomSelectionImageStoragePath,
              groomSelectionImageUrl: existingCfg.groomSelectionImageUrl,
            }
          : {}),
      updatedAt: unit.updatedAt,
      updatedBy: actorUserId,
    });
  }

  async checkSlugAvailability(
    rawSlug: string,
    excludeUnitId?: string
  ): Promise<{ valid: boolean; available: boolean; slug: string; error?: string }> {
    let allowLegacyDefaultSlug = false;
    if (excludeUnitId === DEFAULT_LEGACY_UNIT_ID) {
      allowLegacyDefaultSlug = true;
    } else if (excludeUnitId) {
      const existingUnit = await this.store.getUnitById(excludeUnitId);
      if (existingUnit?.isLegacyDefaultUnit) {
        allowLegacyDefaultSlug = true;
      }
    }

    const res = validateUnitSlug(rawSlug, { allowLegacyDefaultSlug });
    if (!res.valid) {
      return { valid: false, available: false, slug: res.slug, error: res.error };
    }

    const existing = await this.store.getUnitBySlug(res.slug);
    if (existing && existing.unitId !== excludeUnitId) {
      return {
        valid: false,
        available: false,
        slug: res.slug,
        error: `Unit slug "${res.slug}" is already in use by "${existing.name}".`,
      };
    }

    return { valid: true, available: true, slug: res.slug };
  }

  async listPublicActiveUnits(): Promise<PublicUnitSummary[]> {
    const units = await this.store.listUnits();
    return units
      .filter((u) => u.status === "ACTIVE")
      .map((u) => toPublicUnitSummary(u));
  }

  async listUnitsForVmvAdmin(
    adminActor: VastSessionUser | ServerAuthorizationContext
  ): Promise<UnitRecord[]> {
    assertVmvAdmin(adminActor);
    const units = await this.store.listUnits();
    return units.map((unit) => ({
      ...unit,
      unitAdminEmails: deriveEffectiveEmails(unit),
    }));
  }

  async getUnitForEditor(
    context: ServerAuthorizationContext,
    unitId: string,
    options?: { requireVmvAdmin?: boolean }
  ): Promise<UnitRecord> {
    if (!context.session.isValid) {
      throw createHttpError("Session has expired.", 401);
    }

    const resolvedUnitId = safeDecodeUnitId(unitId);
    if (
      !resolvedUnitId ||
      resolvedUnitId.includes("/") ||
      resolvedUnitId.includes("\\") ||
      resolvedUnitId === ".." ||
      resolvedUnitId === "."
    ) {
      throw createHttpError("Unit not found.", 404);
    }

    if (options?.requireVmvAdmin) {
      assertVmvAdmin(context);
    } else if (
      context.platformRole !== "VMV_ADMIN" &&
      (context.platformRole !== "UNIT_ADMIN" || !context.assignedUnitIds.includes(resolvedUnitId))
    ) {
      throw createHttpError(
        `Forbidden: UnitAdmin privileges for unit "${resolvedUnitId}" are required.`,
        403
      );
    }

    let unit = await this.store.getUnitById(resolvedUnitId);
    if (!unit && resolvedUnitId === DEFAULT_LEGACY_UNIT_ID) {
      unit = await resolveDefaultLegacyUnit();
    }
    if (!unit) {
      throw createHttpError("Unit not found.", 404);
    }

    if (!options?.requireVmvAdmin) {
      assertUnitAdminAccess(context, unit);
    }

    return {
      ...unit,
      unitAdminEmails: deriveEffectiveEmails(unit),
    };
  }

  private async provisionPersistedUnit(
    persistedUnit: UnitRecord,
    adminActor: VastSessionUser | ServerAuthorizationContext,
    options?: {
      isCreate?: boolean;
      brideImage?: { base64Content: string; mimeType: string };
      groomImage?: { base64Content: string; mimeType: string };
    }
  ): Promise<{ unit: UnitRecord; unitAdmins: UnitAdminAssignmentRecord[]; detailsUrl: string }> {
    const actor = actorInfo(adminActor);
    const { actorUserId } = actor;
    const ghPaths = getUnitGitHubFolderPaths(persistedUnit.unitId);
    const previousAttempts = persistedUnit.provisioningState?.attempts ?? 0;
    const attemptNumber = Math.max(previousAttempts, 1);

    // Stage 1: Reconcile embedded UnitAdmin assignments atomically inside `vmv_units/{unitId}`.
    const stage1Now = new Date().toISOString();
    let currentUnit = await this.store.updateUnit(persistedUnit.unitId, (current) => ({
      updated: {
        ...current,
        unitAdmins: reconcileEmbeddedUnitAdmins(
          current.unitAdmins || [],
          current.unitAdminEmails || [],
          actor,
          stage1Now
        ),
        updatedAt: stage1Now,
        updatedByYvUserId: actorUserId,
        updatedByUserId: actorUserId,
        provisioningState: {
          stage: "ADMINS_SYNCED",
          attempts: attemptNumber,
          updatedAt: stage1Now,
        },
      },
    }));
    const unitAdmins = activeAssignmentViews(currentUnit);

    // Stage 2: Initialize central storage folder structure through Yet Vast Auth.
    // On failure, preserve the Firestore unit document and any already-created storage resources
    // so provisioning can resume safely without restarting from scratch.
    let ghResult: Awaited<ReturnType<typeof syncUnitFolderAndAssetsToGitHub>>;
    try {
      ghResult = await syncUnitFolderAndAssetsToGitHub({
        unitId: currentUnit.unitId,
        isCreate: options?.isCreate ?? currentUnit.dataStoreConfig?.provisioningStatus !== "READY",
        isLegacyDefaultUnit: currentUnit.isLegacyDefaultUnit,
        unitDataPayload: {
          unitId: currentUnit.unitId,
          name: currentUnit.name,
          slug: currentUnit.slug,
          unitAdminEmails: currentUnit.unitAdminEmails,
          ...(currentUnit.unitAdminPhone ? { unitAdminPhone: currentUnit.unitAdminPhone } : {}),
          createdAt: currentUnit.createdAt,
          updatedAt: new Date().toISOString(),
          createdByUserId: currentUnit.createdByYvUserId,
        },
        brideImage: options?.brideImage,
        groomImage: options?.groomImage,
        existingBridePath: currentUnit.brideSelectionImagePath,
        existingGroomPath: currentUnit.groomSelectionImagePath,
      });
    } catch (err) {
      const errMessage =
        err instanceof Error ? err.message : "Central storage folder initialization failed.";
      const errCode = (err as { code?: string })?.code;
      const errStatus =
        (err as { httpStatus?: number; status?: number })?.httpStatus ||
        (err as { status?: number })?.status ||
        502;
      const failNow = new Date().toISOString();
      await this.store
        .updateUnit(currentUnit.unitId, (current) => ({
          updated: {
            ...current,
            status: current.status,
            updatedAt: failNow,
            dataStoreConfig: {
              ...current.dataStoreConfig,
              githubRepoName: DATA_REPO_NAME,
              provisioningStatus: "PROVISIONING_PENDING",
            },
            provisioningState: {
              stage: "STORAGE_FAILED",
              attempts: attemptNumber,
              updatedAt: failNow,
              lastError: errMessage,
              ...(errCode ? { lastErrorCode: errCode } : {}),
            },
          },
        }))
        .catch(() => {});

      throw createHttpError(
        `Unit record was saved, but central storage initialization failed: ${errMessage}. You can resume provisioning safely from the unit page.`,
        errStatus >= 400 && errStatus < 600 ? errStatus : 502,
        {
          unitId: currentUnit.unitId,
          detailsUrl: getUnitDetailsUrl(currentUnit.unitId),
          recoverable: true,
          provisioningStatus: "PROVISIONING_PENDING",
          stage: "STORAGE_FAILED",
          ...(errCode ? { code: errCode } : {}),
        }
      );
    }

    // Stage 3: Persist resulting storage metadata in the same `vmv_units/{unitId}` document.
    const unitScope = {
      unitId: currentUnit.unitId,
      slug: currentUnit.slug,
      isLegacyDefaultUnit: currentUnit.isLegacyDefaultUnit,
    };
    const storageNow = new Date().toISOString();
    currentUnit = await this.store.updateUnit(currentUnit.unitId, (current) => ({
      updated: {
        ...current,
        githubFolderPath: current.isLegacyDefaultUnit ? "appData" : ghPaths.rootFolder,
        githubUnitDataPath: ghResult.unitDataFilePath,
        githubBiodataFolderPath: current.isLegacyDefaultUnit ? "appData" : ghPaths.biodataFolder,
        ...(ghResult.brideSelectionImagePath
          ? {
              brideSelectionImagePath: ghResult.brideSelectionImagePath,
              brideSelectionImageUrl: getGitHubContentProxyUrl(
                ghResult.brideSelectionImagePath,
                unitScope
              ),
            }
          : {}),
        ...(ghResult.groomSelectionImagePath
          ? {
              groomSelectionImagePath: ghResult.groomSelectionImagePath,
              groomSelectionImageUrl: getGitHubContentProxyUrl(
                ghResult.groomSelectionImagePath,
                unitScope
              ),
            }
          : {}),
        dataStoreConfig: {
          ...current.dataStoreConfig,
          githubRepoName: DATA_REPO_NAME,
          provisioningStatus: "READY",
        },
        provisioningState: {
          stage: "STORAGE_INITIALIZED",
          attempts: attemptNumber,
          updatedAt: storageNow,
        },
        updatedAt: storageNow,
        updatedByYvUserId: actorUserId,
        updatedByUserId: actorUserId,
      },
    }));

    // Stage 4: Sync unit data-plane config (non-destructive on failure).
    try {
      await this.syncUnitDataPlaneConfig(currentUnit, actorUserId);
    } catch (err) {
      const errMessage =
        err instanceof Error ? err.message : "Failed to synchronize unit data configuration.";
      const failNow = new Date().toISOString();
      await this.store
        .updateUnit(currentUnit.unitId, (current) => ({
          updated: {
            ...current,
            updatedAt: failNow,
            provisioningState: {
              stage: "CONFIG_SYNC_FAILED",
              attempts: attemptNumber,
              updatedAt: failNow,
              lastError: errMessage,
            },
          },
        }))
        .catch(() => {});

      throw createHttpError(
        `Unit storage is ready, but unit configuration sync failed: ${errMessage}. Resume provisioning to activate the unit.`,
        500,
        {
          unitId: currentUnit.unitId,
          detailsUrl: getUnitDetailsUrl(currentUnit.unitId),
          recoverable: true,
          provisioningStatus: "READY",
          stage: "CONFIG_SYNC_FAILED",
        }
      );
    }

    // Stage 5: Mark provisioning COMPLETED; activate only if still PENDING_SETUP so
    // SUSPENDED / REJECTED / ARCHIVED lifecycle states are never silently overridden.
    const activatedNow = new Date().toISOString();
    const activatedUnit = await this.store.updateUnit(currentUnit.unitId, (current) => {
      const shouldActivate = current.status === "PENDING_SETUP";
      return {
        updated: {
          ...current,
          status: shouldActivate ? "ACTIVE" : current.status,
          activatedAt: shouldActivate ? current.activatedAt || activatedNow : current.activatedAt,
          updatedAt: activatedNow,
          updatedByYvUserId: actorUserId,
          updatedByUserId: actorUserId,
          dataStoreConfig: {
            ...current.dataStoreConfig,
            githubRepoName: DATA_REPO_NAME,
            provisioningStatus: "READY",
          },
          provisioningState: {
            stage: "COMPLETED",
            attempts: attemptNumber,
            updatedAt: activatedNow,
          },
        },
      };
    });

    return {
      unit: activatedUnit,
      unitAdmins,
      detailsUrl: getUnitDetailsUrl(activatedUnit.unitId),
    };
  }

  async retryUnitProvisioning(
    adminActor: VastSessionUser | ServerAuthorizationContext,
    unitId: string
  ): Promise<{ unit: UnitRecord; unitAdmins: UnitAdminAssignmentRecord[]; detailsUrl: string }> {
    assertVmvAdmin(adminActor);
    const resolvedUnitId = safeDecodeUnitId(unitId);
    const existing = await this.store.getUnitById(resolvedUnitId);
    if (!existing) {
      throw createHttpError("Unit not found.", 404);
    }

    const bumped = await this.store.updateUnit(existing.unitId, (current) => ({
      updated: {
        ...current,
        provisioningState: {
          stage: current.provisioningState?.stage || "RECORD_CREATED",
          attempts: (current.provisioningState?.attempts ?? 0) + 1,
          updatedAt: new Date().toISOString(),
        },
      },
    }));

    return this.provisionPersistedUnit(bumped, adminActor, {
      isCreate: bumped.dataStoreConfig?.provisioningStatus !== "READY",
    });
  }

  async createUnit(
    adminActor: VastSessionUser | ServerAuthorizationContext,
    input: CreateUnitInput
  ): Promise<{
    unit: UnitRecord;
    unitAdmins: UnitAdminAssignmentRecord[];
    detailsUrl: string;
    deduplicated?: boolean;
  }> {
    assertVmvAdmin(adminActor);

    const idempotencyKey =
      typeof input.idempotencyKey === "string" && input.idempotencyKey.trim()
        ? input.idempotencyKey.trim()
        : undefined;

    const brideImage =
      input.brideImageAction === "UPLOAD" || input.brideSelectionImageBase64
        ? validateSelectionImageInput(
            input.brideSelectionImageBase64,
            input.brideSelectionImageMimeType,
            "Bride Selection Image"
          )
        : undefined;

    const groomImage =
      input.groomImageAction === "UPLOAD" || input.groomSelectionImageBase64
        ? validateSelectionImageInput(
            input.groomSelectionImageBase64,
            input.groomSelectionImageMimeType,
            "Groom Selection Image"
          )
        : undefined;

    if (idempotencyKey) {
      const existingIdempotent = await this.store.getUnitByIdempotencyKey(idempotencyKey);
      if (existingIdempotent) {
        if (
          existingIdempotent.status === "ACTIVE" &&
          existingIdempotent.dataStoreConfig?.provisioningStatus === "READY"
        ) {
          return {
            unit: existingIdempotent,
            unitAdmins: activeAssignmentViews(existingIdempotent),
            detailsUrl: getUnitDetailsUrl(existingIdempotent.unitId),
            deduplicated: true,
          };
        }

        // Resume incomplete provisioning instead of creating a duplicate unit document.
        const bumped = await this.store.updateUnit(existingIdempotent.unitId, (current) => ({
          updated: {
            ...current,
            provisioningState: {
              stage: current.provisioningState?.stage || "RECORD_CREATED",
              attempts: (current.provisioningState?.attempts ?? 0) + 1,
              updatedAt: new Date().toISOString(),
            },
          },
        }));
        const resumed = await this.provisionPersistedUnit(bumped, adminActor, {
          isCreate: bumped.dataStoreConfig?.provisioningStatus !== "READY",
          brideImage,
          groomImage,
        });
        return { ...resumed, deduplicated: true };
      }
    }

    const name = typeof input.name === "string" ? input.name.trim() : "";
    if (name.length < 2 || name.length > 80) {
      throw createHttpError("Unit Name must be between 2 and 80 characters.", 400);
    }

    const description = validateOptionalDescription(input.description);

    const slugCheck = await this.checkSlugAvailability(input.slug || name);
    if (!slugCheck.valid) {
      const status =
        slugCheck.available === false && slugCheck.error?.includes("already in use") ? 409 : 400;
      throw createHttpError(slugCheck.error || "Invalid unit slug.", status);
    }

    const unitAdminEmails = validateAndNormalizeEmails(input.unitAdminEmails);
    const unitAdminPhone = validateOptionalPhone(input.unitAdminPhone);

    const actor = actorInfo(adminActor);
    // Single UTC Date instance used for BOTH `unitId` and `createdAt` (mandatory invariant).
    const creationDate = new Date();
    const now = creationDate.toISOString();
    // Never accept any client-supplied unitId; always generate server-side.
    const unitId = generateUnitId(name, creationDate);
    const ghPaths = getUnitGitHubFolderPaths(unitId);

    const initialUnitAdmins: EmbeddedUnitAdminRecord[] = unitAdminEmails.map((email) => ({
      yvUserId: null,
      email,
      displayName: email,
      status: "ACTIVE",
      assignedAt: now,
      assignedByYvUserId: actor.actorUserId,
      assignedByName: actor.actorName,
      updatedAt: now,
    }));

    const initialUnit: UnitRecord = {
      unitId,
      slug: slugCheck.slug,
      name,
      displayName: name,
      ...(description ? { description } : {}),
      unitAdmins: initialUnitAdmins,
      unitAdminEmails,
      ...(unitAdminPhone
        ? { unitAdminPhone, contactPhone: unitAdminPhone, contact: { phone: unitAdminPhone } }
        : {}),
      githubFolderPath: ghPaths.rootFolder,
      githubUnitDataPath: ghPaths.unitDataFilePath,
      githubBiodataFolderPath: ghPaths.biodataFolder,
      status: "PENDING_SETUP",
      theme: {},
      features: { ...DEFAULT_UNIT_FEATURES },
      dataStoreConfig: {
        mode: "unit_scoped_firestore",
        githubRepoName: DATA_REPO_NAME,
        provisioningStatus: "PROVISIONING_PENDING",
      },
      provisioningState: {
        stage: "RECORD_CREATED",
        attempts: 1,
        updatedAt: now,
      },
      ...(idempotencyKey ? { idempotencyKey } : {}),
      createdAt: now,
      updatedAt: now,
      createdByYvUserId: actor.actorUserId,
      createdByUserId: actor.actorUserId,
    };

    const createdRes = await this.store.createUnitAtomic(initialUnit);
    if (!createdRes.created || !createdRes.unit) {
      throw createHttpError(
        createdRes.reason === "SLUG_TAKEN"
          ? `Unit slug "${slugCheck.slug}" is already allocated.`
          : "A unit with this normalized name was created within the same UTC second. Please retry to generate a new timestamped Unit ID.",
        409
      );
    }

    return this.provisionPersistedUnit(createdRes.unit, adminActor, {
      isCreate: true,
      brideImage,
      groomImage,
    });
  }

  async transitionUnitStatus(
    adminActor: VastSessionUser | ServerAuthorizationContext,
    unitId: string,
    targetStatus: unknown
  ): Promise<UnitRecord> {
    assertVmvAdmin(adminActor);
    const resolvedUnitId = safeDecodeUnitId(unitId);
    if (!resolvedUnitId) {
      throw createHttpError("Unit not found.", 404);
    }

    if (typeof targetStatus !== "string" || !VALID_UNIT_STATUSES.has(targetStatus as UnitStatus)) {
      throw createHttpError(
        "Invalid target unit status. Must be PENDING_SETUP, ACTIVE, SUSPENDED, REJECTED, or ARCHIVED.",
        400
      );
    }
    const nextStatus = targetStatus as UnitStatus;
    const { actorUserId } = actorInfo(adminActor);
    const now = new Date().toISOString();

    return this.store.updateUnit(resolvedUnitId, (current) => {
      if (current.status === nextStatus) {
        return { updated: current };
      }
      const allowed = ALLOWED_UNIT_STATUS_TRANSITIONS[current.status] || [];
      if (!allowed.includes(nextStatus)) {
        throw createHttpError(
          `Cannot transition unit status from "${current.status}" to "${nextStatus}".`,
          409
        );
      }

      // Strictly update lifecycle `status` without altering `provisioningState` or `storageConfig`.
      return {
        updated: {
          ...current,
          status: nextStatus,
          ...(nextStatus === "ACTIVE" ? { activatedAt: current.activatedAt || now } : {}),
          updatedAt: now,
          updatedByYvUserId: actorUserId,
          updatedByUserId: actorUserId,
        },
      };
    });
  }

  async addUnitAdmin(
    adminActor: VastSessionUser | ServerAuthorizationContext,
    unitId: string,
    input: AddUnitAdminInput
  ): Promise<{ unit: UnitRecord; unitAdmins: UnitAdminAssignmentRecord[] }> {
    assertVmvAdmin(adminActor);
    const resolvedUnitId = safeDecodeUnitId(unitId);
    if (!resolvedUnitId) {
      throw createHttpError("Unit not found.", 404);
    }

    const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
    if (!email || !EMAIL_REGEX.test(email)) {
      throw createHttpError("A valid UnitAdmin email address is required.", 400);
    }
    const yvUserId = validateOptionalYvUserId(input.yvUserId);
    const displayName =
      typeof input.displayName === "string" && input.displayName.trim()
        ? input.displayName.trim().slice(0, 120)
        : email;

    const actor = actorInfo(adminActor);
    const now = new Date().toISOString();

    const updated = await this.store.updateUnit(resolvedUnitId, (current) => {
      const admins = [...(current.unitAdmins || [])];

      if (yvUserId) {
        const uidIndex = admins.findIndex(
          (a) => a.yvUserId && a.yvUserId.trim().toLowerCase() === yvUserId.toLowerCase()
        );
        if (uidIndex !== -1) {
          if (admins[uidIndex].status !== "REVOKED") {
            throw createHttpError(
              `UnitAdmin with Yet Vast User ID "${yvUserId}" is already assigned to this unit.`,
              409
            );
          }
          // Reactivate previously revoked entry for same identity without duplicating.
          const reactivated: EmbeddedUnitAdminRecord = {
            ...admins[uidIndex],
            email,
            displayName,
            status: "ACTIVE",
            updatedAt: now,
          };
          delete reactivated.revokedAt;
          delete reactivated.revocationReason;
          admins[uidIndex] = reactivated;
          return {
            updated: {
              ...current,
              unitAdmins: admins,
              updatedAt: now,
              updatedByYvUserId: actor.actorUserId,
              updatedByUserId: actor.actorUserId,
            },
          };
        }
      }

      const emailIndex = admins.findIndex((a) => a.email.trim().toLowerCase() === email);
      if (emailIndex !== -1) {
        if (admins[emailIndex].status !== "REVOKED") {
          throw createHttpError(
            `UnitAdmin with email "${email}" is already assigned to this unit.`,
            409
          );
        }
        const reactivated: EmbeddedUnitAdminRecord = {
          ...admins[emailIndex],
          yvUserId: yvUserId ?? admins[emailIndex].yvUserId,
          email,
          displayName,
          status: "ACTIVE",
          updatedAt: now,
        };
        delete reactivated.revokedAt;
        delete reactivated.revocationReason;
        admins[emailIndex] = reactivated;
      } else {
        admins.push({
          yvUserId,
          email,
          displayName,
          status: "ACTIVE",
          assignedAt: now,
          assignedByYvUserId: actor.actorUserId,
          assignedByName: actor.actorName,
          updatedAt: now,
        });
      }

      return {
        updated: {
          ...current,
          unitAdmins: admins,
          updatedAt: now,
          updatedByYvUserId: actor.actorUserId,
          updatedByUserId: actor.actorUserId,
        },
      };
    });

    return {
      unit: updated,
      unitAdmins: updated.unitAdmins.map((entry) => toUnitAdminAssignmentRecord(updated, entry)),
    };
  }

  async updateUnitAdmin(
    adminActor: VastSessionUser | ServerAuthorizationContext,
    unitId: string,
    input: UpdateUnitAdminInput
  ): Promise<{ unit: UnitRecord; unitAdmins: UnitAdminAssignmentRecord[] }> {
    assertVmvAdmin(adminActor);
    const resolvedUnitId = safeDecodeUnitId(unitId);
    if (!resolvedUnitId) {
      throw createHttpError("Unit not found.", 404);
    }

    const targetUid = validateOptionalYvUserId(input.targetYvUserId);
    const targetEmail =
      typeof input.targetEmail === "string" && input.targetEmail.trim()
        ? input.targetEmail.trim().toLowerCase()
        : null;

    if (!targetUid && !targetEmail) {
      throw createHttpError(
        "Either targetYvUserId or targetEmail is required to identify the UnitAdmin.",
        400
      );
    }

    if (input.status !== undefined && !VALID_UNIT_ADMIN_STATUSES.has(input.status)) {
      throw createHttpError(
        "Invalid UnitAdmin status. Must be ACTIVE, SUSPENDED, or REVOKED.",
        400
      );
    }

    let nextEmail: string | undefined;
    if (input.email !== undefined) {
      const normalized = input.email.trim().toLowerCase();
      if (!normalized || !EMAIL_REGEX.test(normalized)) {
        throw createHttpError("Invalid UnitAdmin email address.", 400);
      }
      nextEmail = normalized;
    }

    const nextDisplayName =
      typeof input.displayName === "string" && input.displayName.trim()
        ? input.displayName.trim().slice(0, 120)
        : undefined;

    const { actorUserId } = actorInfo(adminActor);
    const now = new Date().toISOString();

    const updated = await this.store.updateUnit(resolvedUnitId, (current) => {
      const admins = [...(current.unitAdmins || [])];
      const idx = admins.findIndex((a) => {
        if (targetUid && a.yvUserId) {
          return a.yvUserId.trim().toLowerCase() === targetUid.toLowerCase();
        }
        return Boolean(targetEmail && a.email.trim().toLowerCase() === targetEmail);
      });

      if (idx === -1) {
        throw createHttpError("UnitAdmin assignment not found on this unit.", 404);
      }

      if (nextEmail && nextEmail !== admins[idx].email.trim().toLowerCase()) {
        const duplicateEmail = admins.some(
          (a, i) => i !== idx && a.email.trim().toLowerCase() === nextEmail
        );
        if (duplicateEmail) {
          throw createHttpError(
            `Another UnitAdmin on this unit already uses "${nextEmail}".`,
            409
          );
        }
      }

      const prev = admins[idx];
      const nextStatus = input.status ?? prev.status;
      const modified: EmbeddedUnitAdminRecord = {
        ...prev,
        ...(nextEmail ? { email: nextEmail } : {}),
        ...(nextDisplayName ? { displayName: nextDisplayName } : {}),
        status: nextStatus,
        updatedAt: now,
      };
      if (nextStatus === "REVOKED") {
        modified.revokedAt = now;
        modified.revocationReason =
          typeof input.revocationReason === "string" && input.revocationReason.trim()
            ? input.revocationReason.trim()
            : "Revoked by VMVAdmin";
      } else if (nextStatus === "ACTIVE") {
        delete modified.revokedAt;
        delete modified.revocationReason;
      }

      admins[idx] = modified;

      return {
        updated: {
          ...current,
          unitAdmins: admins,
          updatedAt: now,
          updatedByYvUserId: actorUserId,
          updatedByUserId: actorUserId,
        },
      };
    });

    return {
      unit: updated,
      unitAdmins: updated.unitAdmins.map((entry) => toUnitAdminAssignmentRecord(updated, entry)),
    };
  }

  async removeUnitAdmin(
    adminActor: VastSessionUser | ServerAuthorizationContext,
    unitId: string,
    target: { targetYvUserId?: string | null; targetEmail?: string | null }
  ): Promise<{ unit: UnitRecord; unitAdmins: UnitAdminAssignmentRecord[] }> {
    assertVmvAdmin(adminActor);
    const resolvedUnitId = safeDecodeUnitId(unitId);
    if (!resolvedUnitId) {
      throw createHttpError("Unit not found.", 404);
    }

    const targetUid = validateOptionalYvUserId(target.targetYvUserId);
    const targetEmail =
      typeof target.targetEmail === "string" && target.targetEmail.trim()
        ? target.targetEmail.trim().toLowerCase()
        : null;

    if (!targetUid && !targetEmail) {
      throw createHttpError(
        "Either targetYvUserId or targetEmail is required to remove the UnitAdmin.",
        400
      );
    }

    const { actorUserId } = actorInfo(adminActor);
    const now = new Date().toISOString();

    const updated = await this.store.updateUnit(resolvedUnitId, (current) => {
      const admins = [...(current.unitAdmins || [])];
      const idx = admins.findIndex((a) => {
        if (targetUid && a.yvUserId) {
          return a.yvUserId.trim().toLowerCase() === targetUid.toLowerCase();
        }
        return Boolean(targetEmail && a.email.trim().toLowerCase() === targetEmail);
      });

      if (idx === -1) {
        throw createHttpError("UnitAdmin assignment not found on this unit.", 404);
      }

      admins.splice(idx, 1);

      return {
        updated: {
          ...current,
          unitAdmins: admins,
          updatedAt: now,
          updatedByYvUserId: actorUserId,
          updatedByUserId: actorUserId,
        },
      };
    });

    return {
      unit: updated,
      unitAdmins: updated.unitAdmins.map((entry) => toUnitAdminAssignmentRecord(updated, entry)),
    };
  }

  async updateUnitByVmvAdmin(
    adminActor: VastSessionUser | ServerAuthorizationContext,
    unitId: string,
    input: UpdateUnitInput
  ): Promise<{ unit: UnitRecord; unitAdmins: UnitAdminAssignmentRecord[] }> {
    assertVmvAdmin(adminActor);
    let existing = await this.store.getUnitById(unitId);
    if (!existing && unitId === DEFAULT_LEGACY_UNIT_ID) {
      existing = await resolveDefaultLegacyUnit();
    }
    if (!existing) {
      throw createHttpError("Unit not found.", 404);
    }
    return this.updateUnitInternal(existing, adminActor, input);
  }

  async updateUnitByUnitAdmin(
    context: ServerAuthorizationContext,
    unitId: string,
    rawBody: Record<string, unknown>
  ): Promise<{ unit: UnitRecord; unitAdmins: UnitAdminAssignmentRecord[] }> {
    if (!context.session.isValid) {
      throw createHttpError("Session has expired.", 401);
    }

    if (
      context.platformRole !== "VMV_ADMIN" &&
      (context.platformRole !== "UNIT_ADMIN" || !context.assignedUnitIds.includes(unitId))
    ) {
      throw createHttpError(
        `Forbidden: UnitAdmin privileges for unit "${unitId}" are required.`,
        403
      );
    }

    if (rawBody.unitId !== undefined && rawBody.unitId !== unitId) {
      throw createHttpError(
        "Forbidden: Request unitId does not match target unit route.",
        403
      );
    }

    if (
      rawBody.role !== undefined ||
      rawBody.platformRole !== undefined ||
      rawBody.assignedUnitIds !== undefined ||
      rawBody.targetUnitId !== undefined ||
      rawBody.status !== undefined ||
      rawBody.provisioningState !== undefined ||
      rawBody.dataStoreConfig !== undefined ||
      rawBody.storageConfig !== undefined ||
      rawBody.unitAdmins !== undefined ||
      rawBody.createdAt !== undefined ||
      rawBody.createdByYvUserId !== undefined ||
      rawBody.createdByUserId !== undefined
    ) {
      throw createHttpError(
        "Forbidden: Protected unit, lifecycle, storage, or role fields cannot be modified.",
        403
      );
    }

    let existing = await this.store.getUnitById(unitId);
    if (!existing && unitId === DEFAULT_LEGACY_UNIT_ID) {
      existing = await resolveDefaultLegacyUnit();
    }
    if (!existing) {
      throw createHttpError("Unit not found.", 404);
    }

    assertUnitAdminAccess(context, existing);

    const input: UpdateUnitInput = {
      name: typeof rawBody.name === "string" ? rawBody.name : existing.name,
      slug: typeof rawBody.slug === "string" ? rawBody.slug : existing.slug,
      description:
        typeof rawBody.description === "string" ? rawBody.description : existing.description,
      unitAdminEmails: rawBody.unitAdminEmails as string[],
      unitAdminPhone:
        typeof rawBody.unitAdminPhone === "string" ? rawBody.unitAdminPhone : undefined,
      brideImageAction: rawBody.brideImageAction as UpdateUnitInput["brideImageAction"],
      brideSelectionImageBase64:
        typeof rawBody.brideSelectionImageBase64 === "string"
          ? rawBody.brideSelectionImageBase64
          : undefined,
      brideSelectionImageMimeType:
        typeof rawBody.brideSelectionImageMimeType === "string"
          ? rawBody.brideSelectionImageMimeType
          : undefined,
      groomImageAction: rawBody.groomImageAction as UpdateUnitInput["groomImageAction"],
      groomSelectionImageBase64:
        typeof rawBody.groomSelectionImageBase64 === "string"
          ? rawBody.groomSelectionImageBase64
          : undefined,
      groomSelectionImageMimeType:
        typeof rawBody.groomSelectionImageMimeType === "string"
          ? rawBody.groomSelectionImageMimeType
          : undefined,
      idempotencyKey:
        typeof rawBody.idempotencyKey === "string" ? rawBody.idempotencyKey : undefined,
    };

    return this.updateUnitInternal(existing, context, input);
  }

  private async updateUnitInternal(
    existing: UnitRecord,
    actorInput: VastSessionUser | ServerAuthorizationContext,
    input: SaveUnitInput
  ): Promise<{ unit: UnitRecord; unitAdmins: UnitAdminAssignmentRecord[] }> {
    const name = typeof input.name === "string" ? input.name.trim() : "";
    if (name.length < 2 || name.length > 80) {
      throw createHttpError("Unit Name must be between 2 and 80 characters.", 400);
    }

    const description =
      input.description !== undefined
        ? validateOptionalDescription(input.description)
        : existing.description;

    const slugCandidate = input.slug?.trim() || existing.slug;
    const slugCheck = await this.checkSlugAvailability(slugCandidate, existing.unitId);
    if (!slugCheck.valid) {
      const status =
        slugCheck.available === false && slugCheck.error?.includes("already in use") ? 409 : 400;
      throw createHttpError(slugCheck.error || "Invalid unit slug.", status);
    }

    const unitAdminEmails = validateAndNormalizeEmails(input.unitAdminEmails);
    const unitAdminPhone = validateOptionalPhone(input.unitAdminPhone);

    const brideAction =
      input.brideImageAction ?? (input.brideSelectionImageBase64 ? "UPLOAD" : "KEEP");
    const groomAction =
      input.groomImageAction ?? (input.groomSelectionImageBase64 ? "UPLOAD" : "KEEP");

    const brideImage =
      brideAction === "UPLOAD"
        ? validateSelectionImageInput(
            input.brideSelectionImageBase64,
            input.brideSelectionImageMimeType,
            "Bride Selection Image"
          )
        : undefined;

    const groomImage =
      groomAction === "UPLOAD"
        ? validateSelectionImageInput(
            input.groomSelectionImageBase64,
            input.groomSelectionImageMimeType,
            "Groom Selection Image"
          )
        : undefined;

    const deletePaths: string[] = [];
    let existingBridePath = existing.brideSelectionImagePath;
    let existingGroomPath = existing.groomSelectionImagePath;

    if (brideAction === "REMOVE" && existing.brideSelectionImagePath) {
      deletePaths.push(existing.brideSelectionImagePath);
      existingBridePath = undefined;
    } else if (brideAction === "UPLOAD" && existing.brideSelectionImagePath) {
      deletePaths.push(existing.brideSelectionImagePath);
    }

    if (groomAction === "REMOVE" && existing.groomSelectionImagePath) {
      deletePaths.push(existing.groomSelectionImagePath);
      existingGroomPath = undefined;
    } else if (groomAction === "UPLOAD" && existing.groomSelectionImagePath) {
      deletePaths.push(existing.groomSelectionImagePath);
    }

    const actor = actorInfo(actorInput);
    const { actorUserId } = actor;
    const now = new Date().toISOString();
    const ghPaths = getUnitGitHubFolderPaths(existing.unitId);

    const unitDataPayload = {
      unitId: existing.unitId,
      name,
      slug: slugCheck.slug,
      unitAdminEmails,
      ...(unitAdminPhone ? { unitAdminPhone } : {}),
      createdAt: existing.createdAt,
      updatedAt: now,
      createdByUserId: existing.createdByYvUserId,
      updatedByUserId: actorUserId,
    };

    const ghResult = await syncUnitFolderAndAssetsToGitHub({
      unitId: existing.unitId,
      isCreate: false,
      isLegacyDefaultUnit: existing.isLegacyDefaultUnit,
      unitDataPayload,
      brideImage,
      groomImage,
      existingBridePath,
      existingGroomPath,
      deletePaths,
    });

    const nextUnitScope = {
      unitId: existing.unitId,
      slug: slugCheck.slug,
      isLegacyDefaultUnit: existing.isLegacyDefaultUnit,
    };

    try {
      const existingStored = await this.store.getUnitById(existing.unitId);
      if (!existingStored) {
        await this.store.createUnitAtomic(existing);
      }

      // Single atomic update writes unit details AND embedded `unitAdmins` together.
      const updatedRecord = await this.store.updateUnit(existing.unitId, (current) => {
        const next: UnitRecord = {
          ...current,
          name,
          displayName: name,
          slug: slugCheck.slug,
          unitAdmins: reconcileEmbeddedUnitAdmins(
            current.unitAdmins || [],
            unitAdminEmails,
            actor,
            now
          ),
          unitAdminEmails,
          githubFolderPath: current.githubFolderPath || ghPaths.rootFolder,
          githubUnitDataPath: ghResult.unitDataFilePath,
          githubBiodataFolderPath: current.githubBiodataFolderPath || ghPaths.biodataFolder,
          updatedAt: now,
          updatedByYvUserId: actorUserId,
          updatedByUserId: actorUserId,
        };

        if (description) {
          next.description = description;
        } else if (input.description !== undefined) {
          delete next.description;
        }

        if (unitAdminPhone) {
          next.unitAdminPhone = unitAdminPhone;
          next.contactPhone = unitAdminPhone;
        } else {
          delete next.unitAdminPhone;
          delete next.contactPhone;
        }

        if (ghResult.brideSelectionImagePath) {
          next.brideSelectionImagePath = ghResult.brideSelectionImagePath;
          next.brideSelectionImageUrl = getGitHubContentProxyUrl(
            ghResult.brideSelectionImagePath,
            nextUnitScope
          );
        } else {
          delete next.brideSelectionImagePath;
          delete next.brideSelectionImageUrl;
        }

        if (ghResult.groomSelectionImagePath) {
          next.groomSelectionImagePath = ghResult.groomSelectionImagePath;
          next.groomSelectionImageUrl = getGitHubContentProxyUrl(
            ghResult.groomSelectionImagePath,
            nextUnitScope
          );
        } else {
          delete next.groomSelectionImagePath;
          delete next.groomSelectionImageUrl;
        }

        return { updated: next };
      });

      await this.syncUnitDataPlaneConfig(updatedRecord, actorUserId);

      return { unit: updatedRecord, unitAdmins: activeAssignmentViews(updatedRecord) };
    } catch (err) {
      await rollbackUnitGitHubPaths(ghResult.uploadedPaths);
      throw err;
    }
  }
}

export const vmvPlatformService = new VmvPlatformService();
