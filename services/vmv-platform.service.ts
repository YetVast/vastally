import { assertUnitAdminAccess, assertVmvAdmin } from "@/lib/auth/rbac";
import { getUnitDataPlane, getVmvControlPlaneStore } from "@/lib/db";
import { DEFAULT_UNIT_FEATURES, toUnitAdminAssignment } from "@/lib/db/unit-record";
import { errorCode, errorMessage, errorStatus, HttpError } from "@/lib/errors";
import {
  deleteStorageFilesQuietly,
  getGitHubContentProxyUrl,
  syncUnitFolderAndAssetsToGitHub,
} from "@/lib/github/github-storage";
import { DEFAULT_LEGACY_UNIT_ID, normalizeUnitSlug, validateUnitSlug } from "@/lib/vmv/slug";
import {
  addUnitAdmin,
  newUnitAdmin,
  removeUnitAdmin,
  setUnitAdminEmails,
  updateUnitAdmin,
  type UnitChangeStamp,
} from "@/lib/vmv/unit-admins";
import { generateUnitId } from "@/lib/vmv/unit-id";
import {
  parseUnitAdminEmails,
  parseUnitDescription,
  parseUnitImageChange,
  parseUnitName,
  parseUnitPhone,
  type UnitImageChange,
} from "@/lib/vmv/unit-input";
import { requireUnitById, toPublicUnitSummary } from "@/lib/vmv/unit-resolver";
import type { ServerAuthorizationContext, VastSessionUser } from "@/types/user";
import type {
  AddUnitAdminInput,
  CreateUnitInput,
  EmbeddedUnitAdminRecord,
  PublicUnitSummary,
  SaveUnitInput,
  UnitAdminAssignmentRecord,
  UnitProvisioningState,
  UnitRecord,
  UnitStatus,
  UpdateUnitAdminInput,
  UpdateUnitInput,
} from "@/types/vmv";

type Actor = VastSessionUser | ServerAuthorizationContext;

interface UnitWithAdmins {
  unit: UnitRecord;
  unitAdmins: UnitAdminAssignmentRecord[];
}

interface ProvisionedUnit extends UnitWithAdmins {
  detailsUrl: string;
  /** The same request was sent before; this is the unit it made. */
  deduplicated?: boolean;
}

interface UnitImageChanges {
  bride: UnitImageChange;
  groom: UnitImageChange;
}

const KEEP_IMAGES: UnitImageChanges = { bride: { action: "KEEP" }, groom: { action: "KEEP" } };

/** Which status a VMVAdmin may give a unit next. Setting up its storage is a separate matter. */
export const ALLOWED_UNIT_STATUS_TRANSITIONS: Record<UnitStatus, UnitStatus[]> = {
  PENDING_SETUP: ["ACTIVE", "REJECTED", "SUSPENDED", "ARCHIVED"],
  ACTIVE: ["SUSPENDED", "ARCHIVED"],
  SUSPENDED: ["ACTIVE", "ARCHIVED"],
  REJECTED: ["PENDING_SETUP", "ARCHIVED"],
  ARCHIVED: [],
};

/** Everything a UnitAdmin may change about their own unit. */
const UNIT_ADMIN_FIELDS = [
  "name",
  "slug",
  "description",
  "unitAdminPhone",
  "brideImageAction",
  "brideSelectionImageBase64",
  "brideSelectionImageMimeType",
  "groomImageAction",
  "groomSelectionImageBase64",
  "groomSelectionImageMimeType",
] as const;

const PROTECTED_FIELDS = [
  "role",
  "platformRole",
  "assignedUnitIds",
  "targetUnitId",
  "status",
  "provisioningState",
  "dataStoreConfig",
  "storageConfig",
  "unitAdmins",
  "createdAt",
  "createdByYvUserId",
  "createdByUserId",
];

export function getUnitDetailsUrl(unitId: string): string {
  return `/vmv-admin/editunit/${encodeURIComponent(unitId)}`;
}

function stampFor(actor: Actor, now = new Date()): UnitChangeStamp {
  const user = "platformRole" in actor ? actor.user : actor;
  return {
    userId: user.yvUserId,
    userName: user.displayName || user.email || user.yvUserId,
    now: now.toISOString(),
  };
}

function withAdmins(unit: UnitRecord): UnitWithAdmins {
  return { unit, unitAdmins: unit.unitAdmins.map((admin) => toUnitAdminAssignment(unit, admin)) };
}

function withActiveAdmins(unit: UnitRecord): UnitWithAdmins {
  const { unitAdmins } = withAdmins(unit);
  return { unit, unitAdmins: unitAdmins.filter((admin) => admin.status === "ACTIVE") };
}

const parseImageChanges = (input: SaveUnitInput): UnitImageChanges => ({
  bride: parseUnitImageChange(input, "bride"),
  groom: parseUnitImageChange(input, "groom"),
});

/** Writes a unit's folder and pictures, and returns what changes in the unit's own record. */
async function saveUnitFiles(
  unit: UnitRecord,
  images: UnitImageChanges,
  options: { isCreate: boolean; now: string; updatedBy?: string }
) {
  const uploadOf = (change: UnitImageChange) =>
    change.action === "UPLOAD" ? change.image : undefined;
  const keptPath = (change: UnitImageChange, path?: string) =>
    change.action === "REMOVE" ? undefined : path;
  const replacedPaths = [
    images.bride.action !== "KEEP" && unit.brideSelectionImagePath,
    images.groom.action !== "KEEP" && unit.groomSelectionImagePath,
  ].filter((path): path is string => Boolean(path));

  const { brideSelectionImagePath, groomSelectionImagePath, uploadedPaths } =
    await syncUnitFolderAndAssetsToGitHub({
      unit,
      isCreate: options.isCreate,
      unitDataPayload: {
        unitId: unit.unitId,
        name: unit.name,
        slug: unit.slug,
        unitAdminEmails: unit.unitAdminEmails,
        ...(unit.unitAdminPhone ? { unitAdminPhone: unit.unitAdminPhone } : {}),
        createdAt: unit.createdAt,
        updatedAt: options.now,
        createdByUserId: unit.createdByYvUserId,
        ...(options.updatedBy ? { updatedByUserId: options.updatedBy } : {}),
      },
      brideImage: uploadOf(images.bride),
      groomImage: uploadOf(images.groom),
      existingBridePath: keptPath(images.bride, unit.brideSelectionImagePath),
      existingGroomPath: keptPath(images.groom, unit.groomSelectionImagePath),
      deletePaths: replacedPaths,
    });
  const urlOf = (path?: string) => (path ? getGitHubContentProxyUrl(path, unit) : undefined);
  return {
    uploadedPaths,
    imageFields: {
      brideSelectionImagePath,
      brideSelectionImageUrl: urlOf(brideSelectionImagePath),
      groomSelectionImagePath,
      groomSelectionImageUrl: urlOf(groomSelectionImagePath),
    },
  };
}

/** Copies what members see of their bureau into the bureau's own settings. */
async function syncUnitConfig(unit: UnitRecord, updatedBy: string): Promise<void> {
  const { config } = getUnitDataPlane(unit);
  const existing = await config.getConfig();
  await config.saveConfig({
    id: "vastalliance_config",
    displayName: unit.name,
    adminContactPhone: unit.unitAdminPhone,
    brideSelectionImagePath: unit.brideSelectionImagePath,
    groomSelectionImagePath: unit.groomSelectionImagePath,
    // Without a picture of its own, a unit keeps the one an older version stored elsewhere.
    ...(unit.brideSelectionImageUrl || !existing?.brideSelectionImageStoragePath
      ? { brideSelectionImageUrl: unit.brideSelectionImageUrl }
      : {
          brideSelectionImageStoragePath: existing.brideSelectionImageStoragePath,
          brideSelectionImageUrl: existing.brideSelectionImageUrl,
        }),
    ...(unit.groomSelectionImageUrl || !existing?.groomSelectionImageStoragePath
      ? { groomSelectionImageUrl: unit.groomSelectionImageUrl }
      : {
          groomSelectionImageStoragePath: existing.groomSelectionImageStoragePath,
          groomSelectionImageUrl: existing.groomSelectionImageUrl,
        }),
    updatedAt: unit.updatedAt,
    updatedBy,
  });
}

/** Creates and manages the bureaus of the platform. */
export class VmvPlatformService {
  private get store() {
    return getVmvControlPlaneStore();
  }

  /** Changes a unit's record and notes who did it. */
  private change(
    unitId: string,
    stamp: UnitChangeStamp,
    change: (current: UnitRecord) => Partial<UnitRecord>
  ): Promise<UnitRecord> {
    return this.store.updateUnit(unitId, (current) => ({
      ...current,
      ...change(current),
      updatedAt: stamp.now,
      updatedByYvUserId: stamp.userId,
    }));
  }

  /** Returns the cleaned-up address name, or explains why the unit cannot have it. */
  private async requireFreeSlug(rawSlug: string, unitId?: string): Promise<string> {
    const isFirstBureau =
      unitId === DEFAULT_LEGACY_UNIT_ID ||
      Boolean(unitId && (await this.store.getUnitById(unitId))?.isLegacyDefaultUnit);
    const { valid, slug, error } = validateUnitSlug(rawSlug, {
      allowLegacyDefaultSlug: isFirstBureau,
    });
    if (!valid) throw new HttpError(400, error || "Invalid unit slug.");
    const owner = await this.store.getUnitBySlug(slug);
    if (owner && owner.unitId !== unitId) {
      throw new HttpError(409, `Unit slug "${slug}" is already in use by "${owner.name}".`);
    }
    return slug;
  }

  async checkSlugAvailability(
    rawSlug: string,
    excludeUnitId?: string
  ): Promise<{ valid: boolean; available: boolean; slug: string; error?: string }> {
    try {
      const slug = await this.requireFreeSlug(rawSlug, excludeUnitId);
      return { valid: true, available: true, slug };
    } catch (error) {
      if (errorStatus(error) >= 500) throw error;
      return {
        valid: false,
        available: false,
        slug: normalizeUnitSlug(rawSlug),
        error: errorMessage(error, "Invalid unit slug."),
      };
    }
  }

  async listPublicActiveUnits(): Promise<PublicUnitSummary[]> {
    const units = await this.store.listUnits();
    return units.filter((unit) => unit.status === "ACTIVE").map(toPublicUnitSummary);
  }

  async listUnitsForVmvAdmin(actor: Actor): Promise<UnitRecord[]> {
    assertVmvAdmin(actor);
    return this.store.listUnits();
  }

  /** The unit's own admins may open it, and VMVAdmin may open every unit. */
  async getUnitForEditor(
    context: ServerAuthorizationContext,
    unitId: string,
    options: { requireVmvAdmin?: boolean } = {}
  ): Promise<UnitRecord> {
    if (options.requireVmvAdmin) assertVmvAdmin(context);
    else this.assertAssignedTo(context, unitId);
    const unit = await requireUnitById(unitId);
    if (!options.requireVmvAdmin) assertUnitAdminAccess(context, unit);
    return unit;
  }

  /** Refuses before looking the unit up, so that nobody can find out which units exist. */
  private assertAssignedTo(context: ServerAuthorizationContext, unitId: string): void {
    assertUnitAdminAccess(context, { unitId, slug: unitId, status: "ACTIVE" });
  }

  async createUnit(actor: Actor, input: CreateUnitInput): Promise<ProvisionedUnit> {
    assertVmvAdmin(actor);
    const images = parseImageChanges(input);
    const idempotencyKey =
      typeof input.idempotencyKey === "string" ? input.idempotencyKey.trim() : "";
    const earlier = await this.store.getUnitByIdempotencyKey(idempotencyKey);
    if (earlier) {
      const isReady =
        earlier.status === "ACTIVE" && earlier.dataStoreConfig.provisioningStatus === "READY";
      const result = isReady
        ? { ...withActiveAdmins(earlier), detailsUrl: getUnitDetailsUrl(earlier.unitId) }
        : await this.resumeProvisioning(earlier.unitId, actor, images);
      return { ...result, deduplicated: true };
    }

    const name = parseUnitName(input.name);
    const description = parseUnitDescription(input.description);
    const slug = await this.requireFreeSlug(input.slug || name);
    const unitAdminEmails = parseUnitAdminEmails(input.unitAdminEmails);
    const unitAdminPhone = parseUnitPhone(input.unitAdminPhone);

    // The unit's id holds the time it was created, so both come from the same moment.
    const createdAt = new Date();
    const stamp = stampFor(actor, createdAt);
    const created = await this.store.createUnitAtomic({
      unitId: generateUnitId(name, createdAt),
      slug,
      name,
      displayName: name,
      ...(description ? { description } : {}),
      unitAdmins: unitAdminEmails.map((email) => newUnitAdmin({ email }, stamp)),
      unitAdminEmails,
      ...(unitAdminPhone ? { unitAdminPhone } : {}),
      status: "PENDING_SETUP",
      theme: {},
      features: { ...DEFAULT_UNIT_FEATURES },
      dataStoreConfig: { provisioningStatus: "PROVISIONING_PENDING" },
      provisioningState: { stage: "RECORD_CREATED", attempts: 1, updatedAt: stamp.now },
      ...(idempotencyKey ? { idempotencyKey } : {}),
      createdAt: stamp.now,
      updatedAt: stamp.now,
      createdByYvUserId: stamp.userId,
    });
    if (!created.unit) {
      throw new HttpError(
        409,
        created.reason === "SLUG_TAKEN"
          ? `Unit slug "${slug}" is already allocated.`
          : "A unit with this normalized name was created within the same UTC second. Please retry to generate a new timestamped Unit ID."
      );
    }
    return this.provision(created.unit, actor, images);
  }

  /** Continues setting up a unit whose storage could not be reached earlier. */
  async retryUnitProvisioning(actor: Actor, unitId: string): Promise<ProvisionedUnit> {
    assertVmvAdmin(actor);
    return this.resumeProvisioning(unitId, actor, KEEP_IMAGES);
  }

  private async resumeProvisioning(
    unitId: string,
    actor: Actor,
    images: UnitImageChanges
  ): Promise<ProvisionedUnit> {
    const stamp = stampFor(actor);
    const unit = await this.change(unitId, stamp, ({ provisioningState }) => ({
      provisioningState: {
        stage: provisioningState?.stage ?? "RECORD_CREATED",
        attempts: (provisioningState?.attempts ?? 0) + 1,
        updatedAt: stamp.now,
      },
    }));
    return this.provision(unit, actor, images);
  }

  /**
   * Sets up a unit's storage and settings, then opens it. Each step is recorded, so that a
   * failure leaves everything done so far in place and the set-up can be resumed.
   */
  private async provision(
    unit: UnitRecord,
    actor: Actor,
    images: UnitImageChanges
  ): Promise<ProvisionedUnit> {
    const { unitId } = unit;
    const attempts = Math.max(unit.provisioningState?.attempts ?? 0, 1);
    const detailsUrl = getUnitDetailsUrl(unitId);
    const record = (
      stage: UnitProvisioningState["stage"],
      change: (current: UnitRecord) => Partial<UnitRecord> = () => ({}),
      failure: Pick<UnitProvisioningState, "lastError" | "lastErrorCode"> = {}
    ) => {
      const stamp = stampFor(actor);
      return this.change(unitId, stamp, (current) => ({
        ...change(current),
        provisioningState: { stage, attempts, updatedAt: stamp.now, ...failure },
      }));
    };

    let ready: UnitRecord;
    try {
      const { imageFields } = await saveUnitFiles(unit, images, {
        isCreate: unit.dataStoreConfig.provisioningStatus !== "READY",
        now: stampFor(actor).now,
      });
      ready = await record("STORAGE_INITIALIZED", () => ({
        ...imageFields,
        dataStoreConfig: { provisioningStatus: "READY" },
      }));
    } catch (error) {
      const reason = errorMessage(error, "Central storage folder initialization failed.");
      const code = errorCode(error, "") || undefined;
      const status = errorStatus(error, 502);
      const pending = { provisioningStatus: "PROVISIONING_PENDING" as const };
      await record("STORAGE_FAILED", () => ({ dataStoreConfig: pending }), {
        lastError: reason,
        ...(code ? { lastErrorCode: code } : {}),
      }).catch((failure) => console.error("Could not note a failed unit set-up:", failure));
      throw new HttpError(
        status >= 400 && status < 600 ? status : 502,
        `Unit record was saved, but central storage initialization failed: ${reason}. You can resume provisioning safely from the unit page.`,
        code,
        { unitId, detailsUrl, recoverable: true, ...pending, stage: "STORAGE_FAILED" }
      );
    }

    try {
      await syncUnitConfig(ready, stampFor(actor).userId);
    } catch (error) {
      const reason = errorMessage(error, "Failed to synchronize unit data configuration.");
      await record("CONFIG_SYNC_FAILED", undefined, { lastError: reason }).catch((failure) =>
        console.error("Could not note a failed unit set-up:", failure)
      );
      throw new HttpError(
        500,
        `Unit storage is ready, but unit configuration sync failed: ${reason}. Resume provisioning to activate the unit.`,
        undefined,
        {
          unitId,
          detailsUrl,
          recoverable: true,
          provisioningStatus: "READY",
          stage: "CONFIG_SYNC_FAILED",
        }
      );
    }

    // A unit that was suspended, rejected or archived meanwhile stays that way.
    const completed = await record("COMPLETED", (current) =>
      current.status === "PENDING_SETUP"
        ? { status: "ACTIVE", activatedAt: current.activatedAt || new Date().toISOString() }
        : {}
    );
    return { ...withActiveAdmins(completed), detailsUrl };
  }

  async transitionUnitStatus(
    actor: Actor,
    unitId: string,
    targetStatus: unknown
  ): Promise<UnitRecord> {
    assertVmvAdmin(actor);
    if (typeof targetStatus !== "string" || !Object.hasOwn(ALLOWED_UNIT_STATUS_TRANSITIONS, targetStatus)) {
      throw new HttpError(
        400,
        "Invalid target unit status. Must be PENDING_SETUP, ACTIVE, SUSPENDED, REJECTED, or ARCHIVED."
      );
    }
    const status = targetStatus as UnitStatus;
    const stamp = stampFor(actor);
    return this.change(unitId, stamp, (current) => {
      if (current.status === status) return {};
      if (!ALLOWED_UNIT_STATUS_TRANSITIONS[current.status].includes(status)) {
        throw new HttpError(
          409,
          `Cannot transition unit status from "${current.status}" to "${status}".`
        );
      }
      return status === "ACTIVE"
        ? { status, activatedAt: current.activatedAt || stamp.now }
        : { status };
    });
  }

  private async changeAdmins(
    actor: Actor,
    unitId: string,
    change: (admins: EmbeddedUnitAdminRecord[], stamp: UnitChangeStamp) => EmbeddedUnitAdminRecord[]
  ): Promise<UnitWithAdmins> {
    assertVmvAdmin(actor);
    const stamp = stampFor(actor);
    return withAdmins(
      await this.change(unitId, stamp, ({ unitAdmins }) => ({
        unitAdmins: change(unitAdmins, stamp),
      }))
    );
  }

  addUnitAdmin(actor: Actor, unitId: string, input: AddUnitAdminInput): Promise<UnitWithAdmins> {
    return this.changeAdmins(actor, unitId, (admins, stamp) => addUnitAdmin(admins, input, stamp));
  }

  updateUnitAdmin(
    actor: Actor,
    unitId: string,
    input: UpdateUnitAdminInput
  ): Promise<UnitWithAdmins> {
    return this.changeAdmins(actor, unitId, (admins, stamp) =>
      updateUnitAdmin(admins, input, stamp)
    );
  }

  removeUnitAdmin(
    actor: Actor,
    unitId: string,
    target: { targetYvUserId?: string | null; targetEmail?: string | null }
  ): Promise<UnitWithAdmins> {
    return this.changeAdmins(actor, unitId, (admins) => removeUnitAdmin(admins, target));
  }

  async updateUnitByVmvAdmin(
    actor: Actor,
    unitId: string,
    input: UpdateUnitInput
  ): Promise<UnitWithAdmins> {
    assertVmvAdmin(actor);
    return this.saveDetails(await requireUnitById(unitId), actor, input);
  }

  async updateUnitByUnitAdmin(
    context: ServerAuthorizationContext,
    unitId: string,
    body: Record<string, unknown>
  ): Promise<UnitWithAdmins> {
    this.assertAssignedTo(context, unitId);
    if (body.unitId !== undefined && body.unitId !== unitId) {
      throw new HttpError(403, "Forbidden: Request unitId does not match target unit route.");
    }
    if (PROTECTED_FIELDS.some((field) => body[field] !== undefined)) {
      throw new HttpError(
        403,
        "Forbidden: Protected unit, lifecycle, storage, or role fields cannot be modified."
      );
    }
    const unit = await requireUnitById(unitId);
    assertUnitAdminAccess(context, unit);

    const sent = Object.fromEntries(
      UNIT_ADMIN_FIELDS.filter((field) => typeof body[field] === "string").map((field) => [
        field,
        body[field],
      ])
    );
    return this.saveDetails(unit, context, {
      name: unit.name,
      slug: unit.slug,
      ...sent,
      unitAdminEmails: body.unitAdminEmails as string[],
    });
  }

  private async saveDetails(
    existing: UnitRecord,
    actor: Actor,
    input: SaveUnitInput
  ): Promise<UnitWithAdmins> {
    const { unitId } = existing;
    const name = parseUnitName(input.name);
    const description =
      input.description === undefined
        ? existing.description
        : parseUnitDescription(input.description);
    const slug = await this.requireFreeSlug(input.slug?.trim() || existing.slug, unitId);
    const unitAdminEmails = parseUnitAdminEmails(input.unitAdminEmails);
    const unitAdminPhone = parseUnitPhone(input.unitAdminPhone);
    const images = parseImageChanges(input);
    const stamp = stampFor(actor);

    const details = { name, displayName: name, slug, description, unitAdminEmails, unitAdminPhone };
    const { imageFields, uploadedPaths } = await saveUnitFiles(
      { ...existing, ...details },
      images,
      { isCreate: false, now: stamp.now, updatedBy: stamp.userId }
    );
    try {
      // The first bureau works without a record of its own until it is edited for the first time.
      if (!(await this.store.getUnitById(unitId))) await this.store.createUnitAtomic(existing);
      const updated = await this.change(unitId, stamp, (current) => ({
        ...details,
        ...imageFields,
        unitAdmins: setUnitAdminEmails(current.unitAdmins, unitAdminEmails, stamp),
      }));
      await syncUnitConfig(updated, stamp.userId);
      return withActiveAdmins(updated);
    } catch (error) {
      // Only pictures this save added; files that were there before must stay.
      const added = uploadedPaths.filter(
        (path) =>
          (path === imageFields.brideSelectionImagePath &&
            path !== existing.brideSelectionImagePath) ||
          (path === imageFields.groomSelectionImagePath && path !== existing.groomSelectionImagePath)
      );
      await deleteStorageFilesQuietly(added, `chore(${unitId}): rollback unit save`);
      throw error;
    }
  }
}

export const vmvPlatformService = new VmvPlatformService();
