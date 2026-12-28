import { assertUnitAdminAccess } from "@/lib/auth/rbac";
import type { SeekerContextTokenPayload } from "@/lib/auth/seeker-context";
import { getVmvSeekerStore } from "@/lib/db";
import {
  cleanSharePreferences,
  type RegistrationAction,
  type VmvSeekerListFilter,
} from "@/lib/db/registration-store";
import { HttpError } from "@/lib/errors";
import { VmvSeekerError } from "@/lib/vmv/seeker-error";
import { isValidSeekerEmail } from "@/lib/vmv/seeker-id";
import type { ServerAuthorizationContext } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";
import type {
  VmvSeekerAdminDto,
  VmvSeekerRecord,
  VmvSeekerSelfDto,
  VmvSeekerUnitContext,
} from "@/types/vmv-seeker";

const MAX_DISPLAY_NAME_LENGTH = 120;
const MAX_REASON_LENGTH = 300;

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

function assertSignedIn(ctx: ServerAuthorizationContext): void {
  if (!ctx.session.isValid || !ctx.userId) {
    throw new VmvSeekerError("INVALID_SEEKER_CONTEXT", "Authentication required.", 401);
  }
}

function readOptionalText(raw: unknown, label: string): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "string") throw new HttpError(400, `${label} must be text.`);
  return raw.trim() || null;
}

function readDisplayName(raw: unknown): string | null {
  const displayName = readOptionalText(raw, "Display name");
  if (displayName && displayName.length > MAX_DISPLAY_NAME_LENGTH) {
    throw new HttpError(
      400,
      `Display name must be ${MAX_DISPLAY_NAME_LENGTH} characters or fewer.`
    );
  }
  return displayName;
}

function toUnitContext(seeker: VmvSeekerRecord, unit: UnitRecord): VmvSeekerUnitContext {
  return {
    yvUserId: seeker.yvUserId!,
    seekerId: seeker.seekerId,
    unitId: seeker.unitId,
    unitSlug: unit.slug,
    role: "SEEKER",
  };
}

function toAdminDto(record: VmvSeekerRecord): VmvSeekerAdminDto {
  const {
    yvUserIdNormalized,
    previousPendingSeekerId,
    primaryProfileId,
    primaryProfileUpdatedAt,
    shareProfilePreferences,
    ...visible
  } = record;
  return { ...visible, identityLinked: Boolean(record.yvUserId) };
}

/**
 * Who acts as an administrator of a unit rather than as a member: VMVAdmin everywhere, and
 * UnitAdmins in the units they are assigned to.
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

  /** Explains why a registration cannot be used yet, or any more. */
  assertUsableRegistration(record: VmvSeekerRecord): void {
    switch (record.status) {
      case "ACTIVE":
        return;
      case "SUSPENDED":
        throw new VmvSeekerError(
          "SEEKER_SUSPENDED",
          "Your Seeker registration in this unit is suspended.",
          403
        );
      case "PENDING_APPROVAL":
        throw new VmvSeekerError(
          "SEEKER_PENDING_APPROVAL",
          "Your request to join is waiting for the bureau's approval.",
          403
        );
      case "PENDING_IDENTITY":
        throw new VmvSeekerError(
          "SEEKER_NOT_ACTIVE",
          "Your Seeker registration in this unit is not active.",
          403
        );
    }
  }

  /**
   * Lets a signed-in person into a bureau. Members and people the bureau invited by email come in
   * directly. Anybody else leaves a request behind, which a UnitAdmin has to approve first:
   * otherwise any stranger with a sign-in could browse the candidates.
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
    assertSignedIn(ctx);
    assertActiveUnit(unit);
    if (hasAdminPrecedenceForUnit(ctx, unit)) {
      throw new VmvSeekerError(
        "ADMIN_ROLE_PRECEDENCE",
        "Administrators are not automatically registered as Seekers in units they administer.",
        409
      );
    }
    const email = ctx.user.email?.trim() || null;
    if (email && !isValidSeekerEmail(email)) {
      throw new VmvSeekerError(
        "INVALID_EMAIL",
        "Verified identity email address is not valid.",
        400
      );
    }

    const entry = await this.store.enterUnit({
      yvUserId: ctx.userId,
      unitId: unit.unitId,
      unitSlug: unit.slug,
      email,
      emailVerified: ctx.user.emailVerified === true,
      displayName: ctx.user.displayName ?? null,
      now,
    });
    this.assertUsableRegistration(entry.seeker);
    return {
      ...entry,
      selfDto: this.toSelfDto(entry.seeker),
      unitContext: toUnitContext(entry.seeker, unit),
    };
  }

  /** Checks the unit cookie against the stored registration, on every request. */
  async validateActiveSeekerContext(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    cookie: SeekerContextTokenPayload
  ): Promise<{ seeker: VmvSeekerRecord; unitContext: VmvSeekerUnitContext }> {
    assertSignedIn(ctx);
    assertActiveUnit(unit);
    const userId = ctx.userId.trim().toLowerCase();
    if (cookie.yvUserId.trim().toLowerCase() !== userId) {
      throw new VmvSeekerError(
        "INVALID_SEEKER_CONTEXT",
        "Forbidden: Unit context does not match the authenticated identity.",
        403
      );
    }
    if (cookie.unitId !== unit.unitId) {
      throw new VmvSeekerError(
        "CROSS_UNIT_ACCESS_DENIED",
        `Forbidden: Your active Seeker session is bound to unit "${cookie.unitSlug}". Switch units explicitly to access "${unit.slug}".`,
        403
      );
    }

    const seeker = await this.store.getSeekerById(cookie.seekerId);
    if (!seeker) {
      throw new VmvSeekerError(
        "SEEKER_REGISTRATION_REQUIRED",
        "No active Seeker registration found for this unit context.",
        403
      );
    }
    if (seeker.unitId !== unit.unitId) {
      throw new VmvSeekerError(
        "CROSS_UNIT_ACCESS_DENIED",
        "Forbidden: Seeker registration does not belong to this unit.",
        403
      );
    }
    if (seeker.yvUserIdNormalized !== userId) {
      throw new VmvSeekerError(
        "INVALID_SEEKER_CONTEXT",
        "Forbidden: Seeker registration ownership mismatch.",
        403
      );
    }
    this.assertUsableRegistration(seeker);
    return { seeker, unitContext: toUnitContext(seeker, unit) };
  }

  /** Registers somebody by email; they are linked and active as soon as they sign in. */
  async createPendingSeekerByUnitAdmin(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    input: { email: string; displayName?: string | null },
    now: Date = new Date()
  ): Promise<VmvSeekerAdminDto> {
    assertUnitAdminAccess(ctx, unit);
    assertActiveUnit(unit);
    if (!isValidSeekerEmail(input.email)) {
      throw new VmvSeekerError(
        "INVALID_EMAIL",
        "Please provide a valid email address for the Seeker.",
        400
      );
    }
    return toAdminDto(
      await this.store.inviteSeeker({
        unitId: unit.unitId,
        unitSlug: unit.slug,
        email: input.email.trim(),
        displayName: readDisplayName(input.displayName),
        createdByYvUserId: ctx.userId,
        now,
      })
    );
  }

  async listSeekersForUnitAdmin(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    filter?: VmvSeekerListFilter
  ): Promise<VmvSeekerAdminDto[]> {
    assertUnitAdminAccess(ctx, unit);
    return (await this.store.listSeekersByUnit(unit.unitId, filter)).map(toAdminDto);
  }

  async updateSeekerStatusByUnitAdmin(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    seekerId: string,
    action: unknown,
    reason?: unknown,
    now: Date = new Date()
  ): Promise<VmvSeekerAdminDto> {
    assertUnitAdminAccess(ctx, unit);
    if (action !== "APPROVE" && action !== "SUSPEND" && action !== "REACTIVATE") {
      throw new VmvSeekerError(
        "INVALID_STATUS_TRANSITION",
        'Action must be "APPROVE", "SUSPEND" or "REACTIVATE".',
        400
      );
    }
    return toAdminDto(
      await this.store.changeStatus({
        seekerId,
        unitId: unit.unitId,
        action: action satisfies RegistrationAction,
        actorYvUserId: ctx.userId,
        reason: readOptionalText(reason, "Reason")?.slice(0, MAX_REASON_LENGTH) ?? null,
        now,
      })
    );
  }

  async updateOwnSeekerProfile(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    seekerId: string,
    input: { displayName?: unknown }
  ): Promise<VmvSeekerSelfDto> {
    const displayName = readDisplayName(input.displayName);
    return this.updateOwn(ctx, unit, seekerId, (current) => ({ ...current, displayName }));
  }

  /** Remembers which details and photos the member usually shares. `null` forgets them. */
  async updateOwnSharePreferences(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    seekerId: string,
    raw: unknown
  ): Promise<VmvSeekerSelfDto> {
    if (raw !== null && (typeof raw !== "object" || Array.isArray(raw))) {
      throw new HttpError(400, "Invalid shareProfilePreferences value.");
    }
    const shareProfilePreferences =
      raw && cleanSharePreferences({ ...raw, updatedAt: new Date().toISOString() });
    return this.updateOwn(ctx, unit, seekerId, (current) => ({
      ...current,
      shareProfilePreferences,
    }));
  }

  private async updateOwn(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    seekerId: string,
    change: (current: VmvSeekerRecord) => VmvSeekerRecord
  ): Promise<VmvSeekerSelfDto> {
    assertActiveUnit(unit);
    const owner = { seekerId, unitId: unit.unitId, yvUserId: ctx.userId };
    return this.toSelfDto(await this.store.updateOwn(owner, change));
  }

  getSeekerForUserInUnit(yvUserId: string, unitId: string): Promise<VmvSeekerRecord | null> {
    return this.store.getSeekerByUserAndUnit(yvUserId, unitId);
  }

  /** What members may see about themselves; how they were registered stays internal. */
  toSelfDto(record: VmvSeekerRecord): VmvSeekerSelfDto {
    this.assertUsableRegistration(record);
    return {
      seekerId: record.seekerId,
      yvUserId: record.yvUserId!,
      unitId: record.unitId,
      unitSlug: record.unitSlug,
      displayName: record.displayName,
      email: record.email,
      role: "SEEKER",
      status: "ACTIVE",
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      lastLoginAt: record.lastLoginAt,
      linkedAt: record.linkedAt,
      primaryProfileId: record.primaryProfileId,
      shareProfilePreferences: record.shareProfilePreferences,
    };
  }
}

export const vmvSeekerService = new VmvSeekerService();
