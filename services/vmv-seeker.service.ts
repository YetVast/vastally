import { assertUnitAdminAccess } from "@/lib/auth/rbac";
import { getVmvSeekerStore } from "@/lib/db";
import { toVmvSeekerAdminDto, toVmvSeekerSelfDto } from "@/lib/db/vmv-seeker-helpers";
import type { VmvSeekerListFilter } from "@/lib/db/vmv-seeker-types";
import { isValidSeekerEmail, normalizeSeekerEmail } from "@/lib/vmv/seeker-id";
import type { ServerAuthorizationContext } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";
import type {
  CreatePendingVmvSeekerInput,
  UpdateVmvSeekerProfileInput,
  VmvSeekerAdminDto,
  VmvSeekerErrorCode,
  VmvSeekerRecord,
  VmvSeekerSelfDto,
  VmvSeekerUnitContext,
} from "@/types/vmv-seeker";
import type { SeekerContextTokenPayload } from "@/lib/auth/seeker-context";

const MAX_DISPLAY_NAME_LENGTH = 120;
const MAX_REASON_LENGTH = 300;

export class VmvSeekerError extends Error {
  public readonly status: number;
  public readonly code: VmvSeekerErrorCode;

  constructor(code: VmvSeekerErrorCode, message: string, status: number) {
    super(message);
    this.name = "VmvSeekerError";
    this.code = code;
    this.status = status;
  }
}

function assertActiveUnit(unit: UnitRecord): void {
  if (unit.status !== "ACTIVE") {
    throw new VmvSeekerError(
      "UNIT_INACTIVE",
      unit.status === "SUSPENDED"
        ? `Unit "${unit.displayName}" is currently suspended.`
        : `Unit "${unit.displayName}" is not currently active.`,
      403
    );
  }
}

function sanitizeOptionalDisplayName(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "string") {
    const err = new Error("Display name must be text.") as Error & { status?: number };
    err.status = 400;
    throw err;
  }
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length > MAX_DISPLAY_NAME_LENGTH) {
    const err = new Error(
      `Display name must be ${MAX_DISPLAY_NAME_LENGTH} characters or fewer.`
    ) as Error & { status?: number };
    err.status = 400;
    throw err;
  }
  return trimmed;
}

function sanitizeOptionalReason(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "string") {
    const err = new Error("Reason must be text.") as Error & { status?: number };
    err.status = 400;
    throw err;
  }
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, MAX_REASON_LENGTH);
}

/**
 * Explicit role precedence for a unit:
 *   1. VMV_ADMIN (YETVAST_VMV_ADMIN_USER_ID)
 *   2. UNIT_ADMIN (active embedded assignment in target `vmv_units` document)
 *   3. SEEKER (all other authenticated users, scoped by `vmv_seekers`)
 */
export function hasAdminPrecedenceForUnit(
  ctx: Pick<ServerAuthorizationContext, "platformRole" | "assignedUnitIds">,
  unit: Pick<UnitRecord, "unitId">
): boolean {
  if (ctx.platformRole === "VMV_ADMIN") return true;
  return ctx.platformRole === "UNIT_ADMIN" && ctx.assignedUnitIds.includes(unit.unitId);
}

export class VmvSeekerService {
  private get store() {
    return getVmvSeekerStore();
  }

  /**
   * Convergent server-side Seeker resolution for both registration methods:
   * - Repeat login by verified `yvUserId` retrieves the existing registration.
   * - Matching verified email (`user.emailVerified === true`) atomically links a
   *   `UNIT_ADMIN_CREATED` `PENDING_IDENTITY` registration and promotes its document ID.
   * - Otherwise creates a new `SELF_REGISTERED` `ACTIVE` registration.
   *
   * Never auto-converts VMV_ADMIN or assigned UNIT_ADMIN accounts into Seekers.
   */
  async resolveOrRegisterSeekerForUnit(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    now: Date = new Date()
  ): Promise<{
    seeker: VmvSeekerRecord;
    selfDto: VmvSeekerSelfDto;
    unitContext: VmvSeekerUnitContext;
    created: boolean;
    linked: boolean;
  }> {
    if (!ctx.session.isValid || !ctx.userId) {
      throw new VmvSeekerError("INVALID_SEEKER_CONTEXT", "Authentication required.", 401);
    }

    assertActiveUnit(unit);

    if (hasAdminPrecedenceForUnit(ctx, unit)) {
      throw new VmvSeekerError(
        "ADMIN_ROLE_PRECEDENCE",
        "Administrators are not automatically registered as Seekers in units they administer.",
        409
      );
    }

    const rawEmail = typeof ctx.user.email === "string" ? ctx.user.email.trim() : "";
    const emailNormalized = rawEmail ? normalizeSeekerEmail(rawEmail) : null;
    if (emailNormalized && !isValidSeekerEmail(emailNormalized)) {
      throw new VmvSeekerError(
        "INVALID_EMAIL",
        "Verified identity email address is not valid.",
        400
      );
    }

    const result = await this.store.resolveOrLinkOrCreateAtomic({
      yvUserId: ctx.userId,
      unitId: unit.unitId,
      unitSlug: unit.slug,
      email: rawEmail || null,
      emailNormalized,
      emailVerified: ctx.user.emailVerified === true,
      displayName: ctx.user.displayName ?? null,
      now,
    });

    if (!result.ok) {
      throw new VmvSeekerError(result.code, result.message, result.status);
    }

    const seeker = result.seeker;
    const unitContext: VmvSeekerUnitContext = {
      yvUserId: seeker.yvUserId!,
      seekerId: seeker.seekerId,
      unitId: seeker.unitId,
      unitSlug: unit.slug,
      role: "SEEKER",
    };

    return {
      seeker,
      selfDto: toVmvSeekerSelfDto(seeker),
      unitContext,
      created: result.created,
      linked: result.linked,
    };
  }

  /**
   * Validates a verified unit-context cookie against authoritative `vmv_seekers`
   * persistence and active unit status on every protected request.
   */
  async validateActiveSeekerContext(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    cookiePayload: SeekerContextTokenPayload
  ): Promise<{
    seeker: VmvSeekerRecord;
    unitContext: VmvSeekerUnitContext;
  }> {
    if (!ctx.session.isValid || !ctx.userId) {
      throw new VmvSeekerError("INVALID_SEEKER_CONTEXT", "Authentication required.", 401);
    }

    assertActiveUnit(unit);

    if (cookiePayload.yvUserId.trim().toLowerCase() !== ctx.userId.trim().toLowerCase()) {
      throw new VmvSeekerError(
        "INVALID_SEEKER_CONTEXT",
        "Forbidden: Unit context does not match the authenticated identity.",
        403
      );
    }

    if (cookiePayload.unitId !== unit.unitId) {
      throw new VmvSeekerError(
        "CROSS_UNIT_ACCESS_DENIED",
        `Forbidden: Your active Seeker session is bound to unit "${cookiePayload.unitSlug}". Switch units explicitly to access "${unit.slug}".`,
        403
      );
    }

    const record = await this.store.getSeekerById(cookiePayload.seekerId);
    if (!record) {
      throw new VmvSeekerError(
        "SEEKER_REGISTRATION_REQUIRED",
        "No active Seeker registration found for this unit context.",
        403
      );
    }

    if (record.unitId !== unit.unitId) {
      throw new VmvSeekerError(
        "CROSS_UNIT_ACCESS_DENIED",
        "Forbidden: Seeker registration does not belong to this unit.",
        403
      );
    }

    if (
      !record.yvUserIdNormalized ||
      record.yvUserIdNormalized !== ctx.userId.trim().toLowerCase()
    ) {
      throw new VmvSeekerError(
        "INVALID_SEEKER_CONTEXT",
        "Forbidden: Seeker registration ownership mismatch.",
        403
      );
    }

    if (record.status === "SUSPENDED") {
      throw new VmvSeekerError(
        "SEEKER_SUSPENDED",
        "Your Seeker registration in this unit is suspended.",
        403
      );
    }

    if (record.status !== "ACTIVE") {
      throw new VmvSeekerError(
        "SEEKER_NOT_ACTIVE",
        "Your Seeker registration in this unit is not active.",
        403
      );
    }

    return {
      seeker: record,
      unitContext: {
        yvUserId: record.yvUserId!,
        seekerId: record.seekerId,
        unitId: record.unitId,
        unitSlug: unit.slug,
        role: "SEEKER",
      },
    };
  }

  /**
   * Method 2 — UnitAdmin creates a `PENDING_IDENTITY` Seeker registration inside
   * their assigned active unit. Never invents or binds a `yvUserId`.
   */
  async createPendingSeekerByUnitAdmin(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    input: CreatePendingVmvSeekerInput,
    now: Date = new Date()
  ): Promise<VmvSeekerAdminDto> {
    assertUnitAdminAccess(ctx, unit);
    assertActiveUnit(unit);

    const rawEmail = typeof input?.email === "string" ? input.email.trim() : "";
    const emailNormalized = normalizeSeekerEmail(rawEmail);
    if (!emailNormalized || !isValidSeekerEmail(emailNormalized)) {
      throw new VmvSeekerError(
        "INVALID_EMAIL",
        "Please provide a valid email address for the Seeker.",
        400
      );
    }

    const displayName = sanitizeOptionalDisplayName(input?.displayName);

    const result = await this.store.createPendingSeekerAtomic({
      unitId: unit.unitId,
      unitSlug: unit.slug,
      email: rawEmail,
      emailNormalized,
      displayName,
      createdByYvUserId: ctx.userId,
      now,
    });

    if (!result.ok) {
      throw new VmvSeekerError(result.code, result.message, result.status);
    }

    return toVmvSeekerAdminDto(result.seeker);
  }

  async listSeekersForUnitAdmin(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    filter?: VmvSeekerListFilter
  ): Promise<VmvSeekerAdminDto[]> {
    assertUnitAdminAccess(ctx, unit);
    const records = await this.store.listSeekersByUnit(unit.unitId, filter);
    return records.map(toVmvSeekerAdminDto);
  }

  async getSeekerDetailForUnitAdmin(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    seekerId: string
  ): Promise<VmvSeekerAdminDto> {
    assertUnitAdminAccess(ctx, unit);
    const record = await this.store.getSeekerById(seekerId);
    if (!record || record.unitId !== unit.unitId) {
      throw new VmvSeekerError(
        "SEEKER_NOT_FOUND",
        "Seeker registration not found in this unit.",
        404
      );
    }
    return toVmvSeekerAdminDto(record);
  }

  async updateSeekerStatusByUnitAdmin(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    seekerId: string,
    action: "SUSPEND" | "REACTIVATE",
    reason?: string | null,
    now: Date = new Date()
  ): Promise<VmvSeekerAdminDto> {
    assertUnitAdminAccess(ctx, unit);
    if (action !== "SUSPEND" && action !== "REACTIVATE") {
      throw new VmvSeekerError(
        "INVALID_STATUS_TRANSITION",
        'Action must be "SUSPEND" or "REACTIVATE".',
        400
      );
    }
    const cleanReason = sanitizeOptionalReason(reason);
    const result = await this.store.updateStatusInUnitAtomic({
      seekerId,
      unitId: unit.unitId,
      action,
      actorYvUserId: ctx.userId,
      reason: cleanReason,
      now,
    });
    if (!result.ok) {
      throw new VmvSeekerError(result.code, result.message, result.status);
    }
    return toVmvSeekerAdminDto(result.seeker);
  }

  async updateOwnSeekerProfile(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    seekerId: string,
    input: UpdateVmvSeekerProfileInput,
    now: Date = new Date()
  ): Promise<VmvSeekerSelfDto> {
    assertActiveUnit(unit);
    const displayName = sanitizeOptionalDisplayName(input?.displayName);
    const result = await this.store.updateProfileInUnitAtomic({
      seekerId,
      unitId: unit.unitId,
      yvUserId: ctx.userId,
      displayName,
      now,
    });
    if (!result.ok) {
      throw new VmvSeekerError(result.code, result.message, result.status);
    }
    return toVmvSeekerSelfDto(result.seeker);
  }

  async getSeekerForUserInUnit(
    yvUserId: string,
    unitId: string
  ): Promise<VmvSeekerRecord | null> {
    return this.store.getSeekerByUserAndUnit(yvUserId, unitId);
  }

  async getSeekerById(seekerId: string): Promise<VmvSeekerRecord | null> {
    return this.store.getSeekerById(seekerId);
  }

  toSelfDto(record: VmvSeekerRecord): VmvSeekerSelfDto {
    return toVmvSeekerSelfDto(record);
  }
}

export const vmvSeekerService = new VmvSeekerService();
