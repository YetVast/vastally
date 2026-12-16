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
  DEFAULT_UNIT_FEATURES,
  resolveDefaultLegacyUnit,
  toPublicUnitSummary,
} from "@/lib/vmv/unit-resolver";
import type { ServerAuthorizationContext, VastSessionUser } from "@/types/user";
import type {
  CreateUnitInput,
  PublicUnitSummary,
  SaveUnitInput,
  UnitAdminAssignmentRecord,
  UnitRecord,
  UpdateUnitInput,
} from "@/types/vmv";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const ALLOWED_IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);
const MAX_UNIT_IMAGE_BYTES = 5 * 1024 * 1024;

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

function createHttpError(message: string, status: number): Error {
  const err = new Error(message) as Error & { status?: number };
  err.status = status;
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
          await revokeAllUserSessionsBefore(prev.yvUserId, "unit_admin_removed");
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

    if (options?.requireVmvAdmin) {
      assertVmvAdmin(context);
    } else if (
      context.platformRole !== "VMV_ADMIN" &&
      (context.platformRole !== "UNIT_ADMIN" || !context.assignedUnitIds.includes(unitId))
    ) {
      throw createHttpError(
        `Forbidden: UnitAdmin privileges for unit "${unitId}" are required.`,
        403
      );
    }

    let unit = await this.store.getUnitById(unitId);
    if (!unit && unitId === DEFAULT_LEGACY_UNIT_ID) {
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

  async createUnit(
    adminActor: VastSessionUser | ServerAuthorizationContext,
    input: CreateUnitInput
  ): Promise<{ unit: UnitRecord; unitAdmins: UnitAdminAssignmentRecord[]; deduplicated?: boolean }> {
    assertVmvAdmin(adminActor);

    const idempotencyKey =
      typeof input.idempotencyKey === "string" && input.idempotencyKey.trim()
        ? input.idempotencyKey.trim()
        : undefined;

    if (idempotencyKey) {
      const existingIdempotent = await this.store.getUnitByIdempotencyKey(idempotencyKey);
      if (existingIdempotent) {
        const unitAdmins = await this.store.listUnitAdminAssignments({
          unitId: existingIdempotent.unitId,
          status: "ACTIVE",
        });
        return { unit: existingIdempotent, unitAdmins, deduplicated: true };
      }
    }

    const name = typeof input.name === "string" ? input.name.trim() : "";
    if (name.length < 2 || name.length > 80) {
      throw createHttpError("Unit Name must be between 2 and 80 characters.", 400);
    }

    const slugCheck = await this.checkSlugAvailability(input.slug || name);
    if (!slugCheck.valid) {
      const status = slugCheck.available === false && slugCheck.error?.includes("already in use") ? 409 : 400;
      throw createHttpError(slugCheck.error || "Invalid unit slug.", status);
    }

    const unitAdminEmails = validateAndNormalizeEmails(input.unitAdminEmails);
    const unitAdminPhone = validateOptionalPhone(input.unitAdminPhone);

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

    const { actorUserId } = actorInfo(adminActor);
    const now = new Date().toISOString();
    const unitId = `unit_${slugCheck.slug}_${crypto.randomBytes(4).toString("hex")}`;
    const ghPaths = getUnitGitHubFolderPaths(unitId);

    const unitDataForGitHub = {
      unitId,
      name,
      slug: slugCheck.slug,
      unitAdminEmails,
      ...(unitAdminPhone ? { unitAdminPhone } : {}),
      createdAt: now,
      updatedAt: now,
      createdByUserId: actorUserId,
    };

    const ghResult = await syncUnitFolderAndAssetsToGitHub({
      unitId,
      isCreate: true,
      unitDataPayload: unitDataForGitHub,
      brideImage,
      groomImage,
    });

    const unitScope = { unitId, slug: slugCheck.slug };
    const unit: UnitRecord = {
      unitId,
      slug: slugCheck.slug,
      name,
      displayName: name,
      unitAdminEmails,
      ...(unitAdminPhone ? { unitAdminPhone, contactPhone: unitAdminPhone } : {}),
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
      githubFolderPath: ghPaths.rootFolder,
      githubUnitDataPath: ghResult.unitDataFilePath,
      githubBiodataFolderPath: ghPaths.biodataFolder,
      status: "ACTIVE",
      theme: {},
      features: { ...DEFAULT_UNIT_FEATURES },
      dataStoreConfig: {
        mode: "unit_scoped_firestore",
        githubRepoName: DATA_REPO_NAME,
        provisioningStatus: "READY",
      },
      ...(idempotencyKey ? { idempotencyKey } : {}),
      createdAt: now,
      updatedAt: now,
      createdByUserId: actorUserId,
      activatedAt: now,
    };

    try {
      const createdRes = await this.store.createUnitAtomic(unit);
      if (!createdRes.created || !createdRes.unit) {
        await rollbackUnitGitHubPaths(ghResult.uploadedPaths);
        throw createHttpError(
          createdRes.reason === "SLUG_TAKEN"
            ? `Unit slug "${slugCheck.slug}" is already allocated.`
            : "Could not create unit due to an ID conflict.",
          409
        );
      }

      const unitAdmins = await this.syncUnitAdminsForUnit(
        createdRes.unit,
        unitAdminEmails,
        adminActor
      );
      await this.syncUnitDataPlaneConfig(createdRes.unit, actorUserId);

      return { unit: createdRes.unit, unitAdmins };
    } catch (err) {
      await rollbackUnitGitHubPaths(ghResult.uploadedPaths);
      throw err;
    }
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

    if (
      rawBody.role !== undefined ||
      rawBody.platformRole !== undefined ||
      rawBody.assignedUnitIds !== undefined ||
      rawBody.targetUnitId !== undefined
    ) {
      throw createHttpError(
        "Forbidden: Role or cross-unit assignment fields cannot be modified.",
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
        };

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
}

export const vmvPlatformService = new VmvPlatformService();
