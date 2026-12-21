import crypto from "crypto";
import { getUnitDataPlane, getVmvControlPlaneStore } from "@/lib/db";
import { assertUnitAdminAccess, assertVmvAdmin } from "@/lib/auth/rbac";
import { revokeAllUserSessionsBefore } from "@/lib/auth/revocation";
import { buildPhoneActionLinks } from "@/lib/document-processing/normalization/phoneNormalizer";
import { DATA_REPO_NAME } from "@/lib/github/github-storage-auth";
import {
  getGitHubContentProxyUrl,
  getUnitGitHubFolderPaths,
  rollbackUnitGitHubPaths,
  syncUnitFolderAndAssetsToGitHub,
} from "@/lib/github/github-storage";
import { DEFAULT_LEGACY_UNIT_ID, validateUnitSlug } from "@/lib/vmv/slug";
import {
  generateUnitId,
  msUntilNextUtcSecond,
  normalizeUnitNameForId,
} from "@/lib/vmv/unit-id";
import {
  DEFAULT_UNIT_FEATURES,
  resolveDefaultLegacyUnit,
  toPublicUnitSummary,
} from "@/lib/vmv/unit-resolver";
import type { ServerAuthorizationContext, VastSessionUser } from "@/types/user";
import type {
  CreateUnitInput,
  ManageUnitAdminInput,
  PublicUnitSummary,
  SaveUnitInput,
  UnitAdminAssignmentRecord,
  UnitAdminAssignmentStatus,
  UnitAdminEntry,
  UnitRecord,
  UnitStatus,
  UpdateUnitInput,
  UpdateUnitStatusInput,
} from "@/types/vmv";

const ALLOWED_UNIT_STATUS_TRANSITIONS: Record<UnitStatus, ReadonlySet<UnitStatus>> = {
  PENDING_SETUP: new Set<UnitStatus>(["PENDING_SETUP", "PENDING", "ACTIVE", "SUSPENDED", "REJECTED", "ARCHIVED"]),
  PENDING: new Set<UnitStatus>(["PENDING", "PENDING_SETUP", "ACTIVE", "SUSPENDED", "REJECTED", "ARCHIVED"]),
  ACTIVE: new Set<UnitStatus>(["ACTIVE", "SUSPENDED", "ARCHIVED"]),
  SUSPENDED: new Set<UnitStatus>(["SUSPENDED", "ACTIVE", "ARCHIVED"]),
  REJECTED: new Set<UnitStatus>(["REJECTED", "PENDING", "PENDING_SETUP", "ACTIVE", "ARCHIVED"]),
  ARCHIVED: new Set<UnitStatus>(["ARCHIVED"]),
};

const VALID_UNIT_STATUSES = new Set<UnitStatus>([
  "PENDING_SETUP",
  "PENDING",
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

const PROTECTED_UNIT_ADMIN_UPDATE_FIELDS = new Set([
  "role",
  "platformRole",
  "assignedUnitIds",
  "targetUnitId",
  "status",
  "provisioningState",
  "dataStoreConfig",
  "storageConfig",
  "unitAdmins",
  "unitAdminYvUserIds",
  "activeUnitAdminYvUserIds",
  "createdByUserId",
  "createdByYvUserId",
  "isLegacyDefaultUnit",
  "idempotencyKey",
  "githubFolderPath",
  "githubUnitDataPath",
  "githubBiodataFolderPath",
]);

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const ALLOWED_IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);
const MAX_UNIT_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_UNIT_ID_COLLISION_ATTEMPTS = 5;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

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

function resolveEffectiveEmailsForUnit(
  unit: UnitRecord,
  assignments: UnitAdminAssignmentRecord[]
): string[] {
  const fromAssignments = assignments
    .filter((a) => a.status === "ACTIVE" && a.email)
    .map((a) => a.email.trim().toLowerCase());
  return Array.from(
    new Set([
      ...(unit.unitAdminEmails || []).map((e) => e.trim().toLowerCase()).filter(Boolean),
      ...fromAssignments,
    ])
  );
}

export class VmvPlatformService {
  private get store() {
    return getVmvControlPlaneStore();
  }

  private async syncUnitAdminsForUnit(
    unit: UnitRecord,
    desiredEmails: string[],
    actor: VastSessionUser | ServerAuthorizationContext
  ): Promise<UnitAdminAssignmentRecord[]> {
    const existing = await this.store.listUnitAdminAssignments({ unitId: unit.unitId });
    const existingByEmail = new Map<string, UnitAdminAssignmentRecord>();
    for (const item of existing) {
      if (item.email) {
        existingByEmail.set(item.email.trim().toLowerCase(), item);
      }
    }

    const desiredSet = new Set(desiredEmails);
    const { actorUserId, actorName } = actorInfo(actor);
    const now = new Date().toISOString();
    const activeRecords: UnitAdminAssignmentRecord[] = [];

    for (const email of desiredEmails) {
      const match = existingByEmail.get(email);
      const record: UnitAdminAssignmentRecord = match
        ? {
            ...match,
            unitSlug: unit.slug,
            email,
            displayName: match.displayName || email,
            status: "ACTIVE",
            updatedAt: now,
          }
        : {
            assignmentId: `UADM_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`,
            unitId: unit.unitId,
            unitSlug: unit.slug,
            yvUserId: null,
            email,
            displayName: email,
            status: "ACTIVE",
            assignedByUserId: actorUserId,
            assignedByName: actorName,
            assignedAt: now,
            updatedAt: now,
          };

      if (match) {
        delete record.revokedAt;
        delete record.revocationReason;
      }

      await this.store.saveUnitAdminAssignment(record);
      activeRecords.push(record);
    }

    for (const prev of existing) {
      const prevEmail = prev.email?.trim().toLowerCase();
      if (prev.status === "ACTIVE" && prevEmail && !desiredSet.has(prevEmail)) {
        const revoked: UnitAdminAssignmentRecord = {
          ...prev,
          status: "REVOKED",
          revokedAt: now,
          revocationReason: "Removed from unit UnitAdmin emails",
          updatedAt: now,
        };
        await this.store.saveUnitAdminAssignment(revoked);
        if (prev.yvUserId) {
          // Do not revoke a user's session globally when they still hold active
          // UnitAdmin assignments on other units.
          const remaining = await this.store.listAssignmentsForUser(prev.yvUserId, prev.email);
          const stillActiveElsewhere = remaining.some(
            (r) => r.status === "ACTIVE" && r.unitId !== unit.unitId
          );
          if (!stillActiveElsewhere) {
            await revokeAllUserSessionsBefore(prev.yvUserId, "unit_admin_removed");
          }
        }
      }
    }

    return activeRecords;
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
    const [units, allAssignments] = await Promise.all([
      this.store.listUnits(),
      this.store.listUnitAdminAssignments(),
    ]);

    return units.map((unit) => ({
      ...unit,
      unitAdminEmails: resolveEffectiveEmailsForUnit(
        unit,
        allAssignments.filter((a) => a.unitId === unit.unitId)
      ),
    }));
  }

  async getUnitForEditor(
    context: ServerAuthorizationContext,
    unitId: string,
    options?: { requireVmvAdmin?: boolean }
  ): Promise<UnitRecord> {
    if (!context.session.isValid) {
      throw createHttpError("Session has been revoked or expired.", 401);
    }

    const resolvedUnitId = safeDecodeUnitId(unitId);
    if (!resolvedUnitId || resolvedUnitId.includes("/") || resolvedUnitId.includes("\\") || resolvedUnitId === ".." || resolvedUnitId === ".") {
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

    const assignments = await this.store.listUnitAdminAssignments({ unitId: unit.unitId });
    return {
      ...unit,
      unitAdminEmails: resolveEffectiveEmailsForUnit(unit, assignments),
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
    const { actorUserId } = actorInfo(adminActor);
    const ghPaths = getUnitGitHubFolderPaths(persistedUnit.unitId);
    const previousAttempts = persistedUnit.provisioningState?.attempts ?? 0;
    const attemptNumber = Math.max(previousAttempts, 1);

    // Stage 1: Sync UnitAdmin assignments (idempotent by unitId + normalized email).
    const unitAdmins = await this.syncUnitAdminsForUnit(
      persistedUnit,
      persistedUnit.unitAdminEmails,
      adminActor
    );
    let currentUnit = await this.store.updateUnit(persistedUnit.unitId, (current) => ({
      updated: {
        ...current,
        updatedAt: new Date().toISOString(),
        provisioningState: {
          stage: "ADMINS_SYNCED",
          attempts: attemptNumber,
          updatedAt: new Date().toISOString(),
        },
      },
    }));

    // Stage 2: Initialize central storage folder structure through Yet Vast Auth.
    // On failure, preserve the Firestore unit record and any already-created storage resources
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
          createdByUserId: currentUnit.createdByUserId,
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
      const errStatus = (err as { httpStatus?: number; status?: number })?.httpStatus ||
        (err as { status?: number })?.status ||
        502;
      const failNow = new Date().toISOString();
      await this.store
        .updateUnit(currentUnit.unitId, (current) => ({
          updated: {
            ...current,
            status: current.status === "ACTIVE" ? current.status : "PENDING_SETUP",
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

    // Stage 3: Persist resulting storage metadata in authoritative Firestore record.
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

    // Stage 5: Mark unit ACTIVE once all required steps succeed — never override
    // explicit business lifecycle states (SUSPENDED, REJECTED, ARCHIVED).
    const activatedNow = new Date().toISOString();
    const activatedUnit = await this.store.updateUnit(currentUnit.unitId, (current) => ({
      updated: {
        ...current,
        status:
          current.status === "SUSPENDED" ||
          current.status === "ARCHIVED" ||
          current.status === "REJECTED"
            ? current.status
            : "ACTIVE",
        activatedAt: current.activatedAt || activatedNow,
        updatedAt: activatedNow,
        updatedByUserId: actorUserId,
        updatedByYvUserId: actorUserId,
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
    }));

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
          const unitAdmins = await this.store.listUnitAdminAssignments({
            unitId: existingIdempotent.unitId,
            status: "ACTIVE",
          });
          return {
            unit: existingIdempotent,
            unitAdmins,
            detailsUrl: getUnitDetailsUrl(existingIdempotent.unitId),
            deduplicated: true,
          };
        }

        // Resume incomplete provisioning instead of creating a duplicate record.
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
    if (!normalizeUnitNameForId(name)) {
      throw createHttpError("Unit Name must contain at least one letter or number.", 400);
    }

    const slugCheck = await this.checkSlugAvailability(input.slug || name);
    if (!slugCheck.valid) {
      const status =
        slugCheck.available === false && slugCheck.error?.includes("already in use") ? 409 : 400;
      throw createHttpError(slugCheck.error || "Invalid unit slug.", status);
    }

    const unitAdminEmails = validateAndNormalizeEmails(input.unitAdminEmails);
    const unitAdminPhone = validateOptionalPhone(input.unitAdminPhone);

    const { actorUserId } = actorInfo(adminActor);

    // Reserve slug and persist authoritative PENDING_SETUP record in Firestore FIRST.
    // Generate deterministic UTC unit ID strictly on the server from the unit name and
    // the single creation timestamp shared with `createdAt`. Never accept client-supplied IDs.
    // On a same-name, same-second ID collision, wait for the next UTC second and retry with
    // a newly generated timestamp so the ID matches the actual creation attempt.
    let createdUnit: UnitRecord | undefined;
    let lastReason: "SLUG_TAKEN" | "UNIT_EXISTS" | undefined;

    for (let attempt = 1; attempt <= MAX_UNIT_ID_COLLISION_ATTEMPTS; attempt++) {
      const attemptDate = new Date();
      const createdAt = attemptDate.toISOString();
      const unitId = generateUnitId(name, attemptDate);
      const ghPaths = getUnitGitHubFolderPaths(unitId);

      const initialUnit: UnitRecord = {
        unitId,
        slug: slugCheck.slug,
        name,
        displayName: name,
        ...(typeof input.description === "string" && input.description.trim()
          ? { description: input.description.trim().slice(0, 500) }
          : {}),
        unitAdmins: [],
        unitAdminEmails,
        unitAdminYvUserIds: [],
        activeUnitAdminYvUserIds: [],
        ...(unitAdminPhone
          ? {
              unitAdminPhone,
              contactPhone: unitAdminPhone,
              contact: { phone: unitAdminPhone },
            }
          : {}),
        githubFolderPath: ghPaths.rootFolder,
        githubUnitDataPath: ghPaths.unitDataFilePath,
        githubBiodataFolderPath: ghPaths.biodataFolder,
        status: "PENDING_SETUP",
        theme: input.theme ? { ...input.theme } : {},
        features: { ...DEFAULT_UNIT_FEATURES, ...(input.features || {}) },
        dataStoreConfig: {
          mode: "unit_scoped_firestore",
          githubRepoName: DATA_REPO_NAME,
          provisioningStatus: "PROVISIONING_PENDING",
        },
        provisioningState: {
          stage: "RECORD_CREATED",
          attempts: 1,
          updatedAt: createdAt,
        },
        ...(idempotencyKey ? { idempotencyKey } : {}),
        createdAt,
        updatedAt: createdAt,
        createdByUserId: actorUserId,
        createdByYvUserId: actorUserId,
      };

      const createdRes = await this.store.createUnitAtomic(initialUnit);
      if (createdRes.created && createdRes.unit) {
        createdUnit = createdRes.unit;
        break;
      }

      lastReason = createdRes.reason;
      if (createdRes.reason === "SLUG_TAKEN") {
        throw createHttpError(
          `Unit slug "${slugCheck.slug}" is already allocated.`,
          409
        );
      }

      if (attempt < MAX_UNIT_ID_COLLISION_ATTEMPTS) {
        const previousSecond = Math.floor(attemptDate.getTime() / 1000);
        let waitMs = msUntilNextUtcSecond(attemptDate);
        await sleep(waitMs);
        // Guard against timer firing slightly before the UTC second flips over
        while (Math.floor(Date.now() / 1000) <= previousSecond) {
          waitMs = Math.max(10, 1000 - new Date().getUTCMilliseconds() + 5);
          await sleep(waitMs);
        }
      }
    }

    if (!createdUnit) {
      throw createHttpError(
        lastReason === "SLUG_TAKEN"
          ? `Unit slug "${slugCheck.slug}" is already allocated.`
          : "Could not allocate a unique unit ID because another unit with the same name was created at the same moment. Please try again.",
        409
      );
    }

    return this.provisionPersistedUnit(createdUnit, adminActor, {
      isCreate: true,
      brideImage,
      groomImage,
    });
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
      throw createHttpError("Session has been revoked or expired.", 401);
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

    for (const key of Object.keys(rawBody)) {
      if (PROTECTED_UNIT_ADMIN_UPDATE_FIELDS.has(key)) {
        throw createHttpError(
          `Forbidden: Protected field "${key}" cannot be modified by UnitAdmin.`,
          403
        );
      }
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
      unitAdminEmails: rawBody.unitAdminEmails as string[],
      unitAdminPhone:
        typeof rawBody.unitAdminPhone === "string" ? rawBody.unitAdminPhone : undefined,
      brideImageAction:
        rawBody.brideImageAction as UpdateUnitInput["brideImageAction"],
      brideSelectionImageBase64:
        typeof rawBody.brideSelectionImageBase64 === "string"
          ? rawBody.brideSelectionImageBase64
          : undefined,
      brideSelectionImageMimeType:
        typeof rawBody.brideSelectionImageMimeType === "string"
          ? rawBody.brideSelectionImageMimeType
          : undefined,
      groomImageAction:
        rawBody.groomImageAction as UpdateUnitInput["groomImageAction"],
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
    actor: VastSessionUser | ServerAuthorizationContext,
    input: SaveUnitInput
  ): Promise<{ unit: UnitRecord; unitAdmins: UnitAdminAssignmentRecord[] }> {
    const name = typeof input.name === "string" ? input.name.trim() : "";
    if (name.length < 2 || name.length > 80) {
      throw createHttpError("Unit Name must be between 2 and 80 characters.", 400);
    }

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
      input.brideImageAction ??
      (input.brideSelectionImageBase64 ? "UPLOAD" : "KEEP");
    const groomAction =
      input.groomImageAction ??
      (input.groomSelectionImageBase64 ? "UPLOAD" : "KEEP");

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

    const { actorUserId } = actorInfo(actor);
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
      createdByUserId: existing.createdByUserId,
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

      const updatedRecord = await this.store.updateUnit(existing.unitId, (current) => {
        const next: UnitRecord = {
          ...current,
          name,
          displayName: name,
          slug: slugCheck.slug,
          unitAdminEmails,
          githubFolderPath: current.githubFolderPath || ghPaths.rootFolder,
          githubUnitDataPath: ghResult.unitDataFilePath,
          githubBiodataFolderPath: current.githubBiodataFolderPath || ghPaths.biodataFolder,
          updatedAt: now,
          updatedByUserId: actorUserId,
          updatedByYvUserId: actorUserId,
        };

        if (typeof input.description === "string") {
          const desc = input.description.trim().slice(0, 500);
          if (desc) {
            next.description = desc;
          } else {
            delete next.description;
          }
        }

        if (unitAdminPhone) {
          next.unitAdminPhone = unitAdminPhone;
          next.contactPhone = unitAdminPhone;
          next.contact = { ...(current.contact || {}), phone: unitAdminPhone };
        } else {
          delete next.unitAdminPhone;
          delete next.contactPhone;
          if (current.contact) {
            const nextContact = { ...current.contact };
            delete nextContact.phone;
            if (Object.keys(nextContact).length > 0) {
              next.contact = nextContact;
            } else {
              delete next.contact;
            }
          }
        }

        const nextBranding = { ...(current.branding || {}) };
        if (ghResult.brideSelectionImagePath) {
          next.brideSelectionImagePath = ghResult.brideSelectionImagePath;
          next.brideSelectionImageUrl = getGitHubContentProxyUrl(
            ghResult.brideSelectionImagePath,
            nextUnitScope
          );
          nextBranding.brideSelectionImagePath = next.brideSelectionImagePath;
          nextBranding.brideSelectionImageUrl = next.brideSelectionImageUrl;
        } else {
          delete next.brideSelectionImagePath;
          delete next.brideSelectionImageUrl;
          delete nextBranding.brideSelectionImagePath;
          delete nextBranding.brideSelectionImageUrl;
        }

        if (ghResult.groomSelectionImagePath) {
          next.groomSelectionImagePath = ghResult.groomSelectionImagePath;
          next.groomSelectionImageUrl = getGitHubContentProxyUrl(
            ghResult.groomSelectionImagePath,
            nextUnitScope
          );
          nextBranding.groomSelectionImagePath = next.groomSelectionImagePath;
          nextBranding.groomSelectionImageUrl = next.groomSelectionImageUrl;
        } else {
          delete next.groomSelectionImagePath;
          delete next.groomSelectionImageUrl;
          delete nextBranding.groomSelectionImagePath;
          delete nextBranding.groomSelectionImageUrl;
        }

        if (Object.keys(nextBranding).length > 0) {
          next.branding = nextBranding;
        } else {
          delete next.branding;
        }

        return { updated: next };
      });

      const unitAdmins = await this.syncUnitAdminsForUnit(
        updatedRecord,
        unitAdminEmails,
        actor
      );
      await this.syncUnitDataPlaneConfig(updatedRecord, actorUserId);

      return { unit: updatedRecord, unitAdmins };
    } catch (err) {
      await rollbackUnitGitHubPaths(ghResult.uploadedPaths);
      throw err;
    }
  }

  /**
   * Transitions a unit's business lifecycle `status` inside its single `vmv_units` document.
   * Strictly keeps `provisioningState` (technical setup progress) untouched.
   */
  async transitionUnitStatus(
    adminActor: VastSessionUser | ServerAuthorizationContext,
    unitId: string,
    input: UpdateUnitStatusInput
  ): Promise<UnitRecord> {
    assertVmvAdmin(adminActor);
    const resolvedUnitId = safeDecodeUnitId(unitId);
    const nextStatus = input?.status;

    if (!nextStatus || !VALID_UNIT_STATUSES.has(nextStatus)) {
      throw createHttpError(
        `Invalid unit status "${String(nextStatus)}". Allowed: ${Array.from(VALID_UNIT_STATUSES).join(", ")}.`,
        400
      );
    }

    const { actorUserId } = actorInfo(adminActor);
    const now = new Date().toISOString();

    return this.store.updateUnit(resolvedUnitId, (current) => {
      const allowed = ALLOWED_UNIT_STATUS_TRANSITIONS[current.status];
      if (!allowed || !allowed.has(nextStatus)) {
        throw createHttpError(
          `Invalid lifecycle transition from "${current.status}" to "${nextStatus}".`,
          409
        );
      }

      const updated: UnitRecord = {
        ...current,
        status: nextStatus,
        updatedAt: now,
        updatedByUserId: actorUserId,
        updatedByYvUserId: actorUserId,
        ...(nextStatus === "ACTIVE" && !current.activatedAt ? { activatedAt: now } : {}),
        // Preserve technical provisioningState verbatim
        ...(current.provisioningState ? { provisioningState: { ...current.provisioningState } } : {}),
      };

      return { updated };
    });
  }

  /**
   * Reads the embedded `unitAdmins[]` entries directly from `vmv_units/{unitId}`.
   */
  async listUnitAdminsForUnit(
    adminActor: VastSessionUser | ServerAuthorizationContext,
    unitId: string
  ): Promise<UnitAdminEntry[]> {
    assertVmvAdmin(adminActor);
    const resolvedUnitId = safeDecodeUnitId(unitId);
    const unit = await this.store.getUnitById(resolvedUnitId);
    if (!unit) {
      throw createHttpError("Unit not found.", 404);
    }
    return unit.unitAdmins || [];
  }

  /**
   * Adds or assigns a UnitAdmin directly inside `vmv_units/{unitId}.unitAdmins`.
   * Prevents duplicate assignments within the unit and never trusts client-supplied
   * `assignedByYvUserId`.
   */
  async addOrAssignUnitAdmin(
    adminActor: VastSessionUser | ServerAuthorizationContext,
    unitId: string,
    input: ManageUnitAdminInput
  ): Promise<{ unit: UnitRecord; assignment: UnitAdminAssignmentRecord }> {
    assertVmvAdmin(adminActor);
    const resolvedUnitId = safeDecodeUnitId(unitId);
    const unit = await this.store.getUnitById(resolvedUnitId);
    if (!unit) {
      throw createHttpError("Unit not found.", 404);
    }

    const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
    const yvUserId =
      typeof input.yvUserId === "string" && input.yvUserId.trim()
        ? input.yvUserId.trim()
        : null;

    if (!email && !yvUserId) {
      throw createHttpError(
        "A valid email address or verified Yet Vast user ID is required.",
        400
      );
    }
    if (email && !EMAIL_REGEX.test(email)) {
      throw createHttpError(`Invalid UnitAdmin email address: "${email}".`, 400);
    }

    const desiredStatus: UnitAdminAssignmentStatus = input.status || "ACTIVE";
    if (!VALID_UNIT_ADMIN_STATUSES.has(desiredStatus)) {
      throw createHttpError(`Invalid UnitAdmin status: "${String(input.status)}".`, 400);
    }

    const existingEntries = unit.unitAdmins || [];
    const duplicate = existingEntries.find((entry) => {
      const sameUid = Boolean(yvUserId && entry.yvUserId && entry.yvUserId.toLowerCase() === yvUserId.toLowerCase());
      const sameEmail = Boolean(email && entry.email && entry.email.toLowerCase() === email);
      return sameUid || sameEmail;
    });

    if (duplicate && duplicate.status === "ACTIVE" && desiredStatus === "ACTIVE") {
      throw createHttpError(
        "This user is already assigned as an active UnitAdmin for this unit.",
        409
      );
    }

    const { actorUserId, actorName } = actorInfo(adminActor);
    const now = new Date().toISOString();
    const displayName =
      typeof input.displayName === "string" && input.displayName.trim()
        ? input.displayName.trim().slice(0, 120)
        : duplicate?.displayName || email || yvUserId || "UnitAdmin";

    const assignment: UnitAdminAssignmentRecord = {
      assignmentId:
        duplicate?.assignmentId ||
        `UADM_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`,
      unitId: unit.unitId,
      unitSlug: unit.slug,
      yvUserId: yvUserId ?? duplicate?.yvUserId ?? null,
      email: email || duplicate?.email || "",
      displayName,
      status: desiredStatus,
      assignedByUserId: duplicate?.assignedByYvUserId || actorUserId,
      assignedByName: duplicate?.assignedByName || actorName,
      assignedAt: duplicate?.assignedAt || now,
      updatedAt: now,
      ...(desiredStatus !== "ACTIVE"
        ? {
            revokedAt: now,
            revocationReason: input.reason || "updated_by_vmv_admin",
          }
        : {}),
    };

    await this.store.saveUnitAdminAssignment(assignment);
    const updatedUnit = (await this.store.getUnitById(unit.unitId))!;
    return { unit: updatedUnit, assignment };
  }

  /**
   * Updates, suspends, reactivates, or revokes a single UnitAdmin assignment inside
   * `vmv_units/{unitId}.unitAdmins`. Never affects assignments in other unit documents.
   */
  async updateUnitAdminAssignment(
    adminActor: VastSessionUser | ServerAuthorizationContext,
    unitId: string,
    input: ManageUnitAdminInput
  ): Promise<{ unit: UnitRecord; assignment: UnitAdminAssignmentRecord }> {
    assertVmvAdmin(adminActor);
    const resolvedUnitId = safeDecodeUnitId(unitId);
    const assignmentId = input.assignmentId?.trim();
    if (!assignmentId) {
      throw createHttpError("assignmentId is required.", 400);
    }

    const unit = await this.store.getUnitById(resolvedUnitId);
    if (!unit) {
      throw createHttpError("Unit not found.", 404);
    }

    const existing = (unit.unitAdmins || []).find((e) => e.assignmentId === assignmentId);
    if (!existing) {
      throw createHttpError("UnitAdmin assignment not found in this unit.", 404);
    }

    const nextStatus = input.status ?? existing.status;
    if (!VALID_UNIT_ADMIN_STATUSES.has(nextStatus)) {
      throw createHttpError(`Invalid UnitAdmin status: "${String(nextStatus)}".`, 400);
    }

    const { actorUserId, actorName } = actorInfo(adminActor);
    const now = new Date().toISOString();

    const assignment: UnitAdminAssignmentRecord = {
      assignmentId: existing.assignmentId,
      unitId: unit.unitId,
      unitSlug: unit.slug,
      yvUserId:
        input.yvUserId !== undefined
          ? (input.yvUserId ? input.yvUserId.trim() : null)
          : existing.yvUserId,
      email:
        typeof input.email === "string" && input.email.trim()
          ? input.email.trim().toLowerCase()
          : existing.email,
      displayName:
        typeof input.displayName === "string" && input.displayName.trim()
          ? input.displayName.trim().slice(0, 120)
          : existing.displayName,
      status: nextStatus,
      assignedByUserId: existing.assignedByYvUserId || actorUserId,
      assignedByName: existing.assignedByName || actorName,
      assignedAt: existing.assignedAt,
      updatedAt: now,
      ...(nextStatus !== "ACTIVE"
        ? {
            revokedAt: now,
            revocationReason: input.reason || `status_set_to_${nextStatus.toLowerCase()}`,
          }
        : {}),
    };

    if (assignment.email && !EMAIL_REGEX.test(assignment.email)) {
      throw createHttpError(`Invalid UnitAdmin email address: "${assignment.email}".`, 400);
    }

    await this.store.saveUnitAdminAssignment(assignment);
    const updatedUnit = (await this.store.getUnitById(unit.unitId))!;
    return { unit: updatedUnit, assignment };
  }

  /**
   * Removes a UnitAdmin assignment from `vmv_units/{unitId}.unitAdmins` only.
   * Does not affect assignments for the same user in any other unit document.
   */
  async removeUnitAdmin(
    adminActor: VastSessionUser | ServerAuthorizationContext,
    unitId: string,
    assignmentId: string
  ): Promise<{ unit: UnitRecord; removed: UnitAdminEntry }> {
    assertVmvAdmin(adminActor);
    const resolvedUnitId = safeDecodeUnitId(unitId);
    const trimmedId = assignmentId.trim();
    if (!trimmedId) {
      throw createHttpError("assignmentId is required.", 400);
    }

    if (!this.store.removeUnitAdminFromUnit) {
      throw createHttpError("Store does not support removing UnitAdmin entries.", 500);
    }

    const removed = await this.store.removeUnitAdminFromUnit(resolvedUnitId, trimmedId);
    if (!removed) {
      throw createHttpError("UnitAdmin assignment not found in this unit.", 404);
    }

    const updatedUnit = (await this.store.getUnitById(resolvedUnitId))!;
    return { unit: updatedUnit, removed };
  }
}

export const vmvPlatformService = new VmvPlatformService();
