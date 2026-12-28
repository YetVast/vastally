import { VmvSeekerError } from "@/lib/vmv/seeker-error";
import { generateCanonicalSeekerId, generatePendingSeekerId } from "@/lib/vmv/seeker-id";
import {
  VMV_SEEKER_STATUSES,
  type ShareProfilePreferences,
  type VmvSeekerRecord,
  type VmvSeekerRegistrationSource,
  type VmvSeekerStatus,
} from "@/types/vmv-seeker";
import {
  Collection,
  equals,
  newestFirst,
  type CollectionTransaction,
  type DocumentDatabase,
} from "./document-db";

export const VMV_SEEKERS_COLLECTION = "vmv_seekers";

export interface VmvSeekerListFilter {
  search?: string;
  status?: VmvSeekerStatus;
  registrationSource?: VmvSeekerRegistrationSource;
}

export type RegistrationAction = "APPROVE" | "SUSPEND" | "REACTIVATE";

/** Proof that somebody may change a registration: it must be theirs, in this bureau. */
export interface RegistrationOwner {
  seekerId: string;
  unitId: string;
  yvUserId: string;
}

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

export function cleanSharePreferences(raw: unknown): ShareProfilePreferences | null {
  if (!raw || typeof raw !== "object") return null;
  const { selectedFields, selectedPhotoIds, updatedAt } = raw as Partial<ShareProfilePreferences>;
  const names = (value: unknown, limit: number) =>
    [...new Set((Array.isArray(value) ? value : []).map(text).filter(Boolean))].slice(0, limit);
  const preferences = {
    selectedFields: names(selectedFields, 120),
    selectedPhotoIds: names(selectedPhotoIds, 20),
    updatedAt: text(updatedAt) || "1970-01-01T00:00:00.000Z",
  };
  return preferences.selectedFields.length || preferences.selectedPhotoIds.length
    ? preferences
    : null;
}

export function normalizeRegistration(id: string, raw: Partial<VmvSeekerRecord>): VmvSeekerRecord {
  const yvUserId = text(raw.yvUserId) || null;
  const email = text(raw.email);
  const createdAt = raw.createdAt || raw.updatedAt || "1970-01-01T00:00:00.000Z";
  return {
    seekerId: raw.seekerId || id,
    yvUserId,
    yvUserIdNormalized: yvUserId?.toLowerCase() ?? null,
    unitId: raw.unitId || "",
    unitSlug: text(raw.unitSlug).toLowerCase(),
    displayName: text(raw.displayName) || null,
    email,
    emailNormalized: (text(raw.emailNormalized) || email).toLowerCase(),
    emailVerified: raw.emailVerified ?? null,
    role: "SEEKER",
    // A status nobody recognises must never open the door by itself.
    status: VMV_SEEKER_STATUSES.includes(raw.status as VmvSeekerStatus)
      ? (raw.status as VmvSeekerStatus)
      : yvUserId
        ? "PENDING_APPROVAL"
        : "PENDING_IDENTITY",
    registrationSource:
      raw.registrationSource === "UNIT_ADMIN_CREATED" ? "UNIT_ADMIN_CREATED" : "SELF_REGISTERED",
    createdAt,
    updatedAt: raw.updatedAt || createdAt,
    lastLoginAt: raw.lastLoginAt ?? null,
    createdByYvUserId: text(raw.createdByYvUserId) || yvUserId || "system",
    linkedAt: raw.linkedAt ?? null,
    approvedAt: raw.approvedAt ?? null,
    approvedByYvUserId: raw.approvedByYvUserId ?? null,
    suspendedAt: raw.suspendedAt ?? null,
    suspendedByYvUserId: raw.suspendedByYvUserId ?? null,
    suspensionReason: raw.suspensionReason ?? null,
    reactivatedAt: raw.reactivatedAt ?? null,
    reactivatedByYvUserId: raw.reactivatedByYvUserId ?? null,
    previousPendingSeekerId: raw.previousPendingSeekerId ?? null,
    primaryProfileId: text(raw.primaryProfileId) || null,
    primaryProfileUpdatedAt: raw.primaryProfileUpdatedAt ?? null,
    shareProfilePreferences: cleanSharePreferences(raw.shareProfilePreferences),
  };
}

/** Account holders registered with a bureau. Their candidate profiles are kept elsewhere. */
export class VmvSeekerStore {
  private readonly registrations: Collection<VmvSeekerRecord>;

  constructor(db: DocumentDatabase) {
    this.registrations = new Collection(db, VMV_SEEKERS_COLLECTION, normalizeRegistration);
  }

  getSeekerById(seekerId: string): Promise<VmvSeekerRecord | null> {
    return this.registrations.get(seekerId);
  }

  async getSeekerByUserAndUnit(yvUserId: string, unitId: string): Promise<VmvSeekerRecord | null> {
    const userId = text(yvUserId).toLowerCase();
    if (!userId || !unitId) return null;
    const [found] = await this.registrations.find(
      [equals("unitId", unitId), equals("yvUserIdNormalized", userId)],
      1
    );
    return found ?? null;
  }

  async getSeekerByEmail(email: string, unitId: string): Promise<VmvSeekerRecord | null> {
    const [found] = await this.registrations.find(
      [equals("unitId", unitId), equals("emailNormalized", email.trim().toLowerCase())],
      1
    );
    return found ?? null;
  }

  async listSeekersByUnit(
    unitId: string,
    filter: VmvSeekerListFilter = {}
  ): Promise<VmvSeekerRecord[]> {
    if (!unitId) return [];
    const search = text(filter.search).toLowerCase();
    const all = await this.registrations.find([equals("unitId", unitId)]);
    return all
      .filter(
        (item) =>
          (!filter.status || item.status === filter.status) &&
          (!filter.registrationSource || item.registrationSource === filter.registrationSource) &&
          [item.emailNormalized, item.displayName, item.seekerId, item.yvUserIdNormalized].some(
            (value) => (value ?? "").toLowerCase().includes(search)
          )
      )
      .sort((a, b) => newestFirst("createdAt")(a, b) || a.seekerId.localeCompare(b.seekerId));
  }

  /**
   * Finds or makes the registration of somebody who just signed in, whatever its status:
   * 1. their own registration in this bureau;
   * 2. an invitation for their email, which needs an email that the sign-in service has verified;
   * 3. otherwise a new request that waits until the bureau approves it.
   */
  enterUnit(person: {
    yvUserId: string;
    unitId: string;
    unitSlug: string;
    email: string | null;
    emailVerified: boolean;
    displayName: string | null;
    now: Date;
  }): Promise<{ seeker: VmvSeekerRecord; created: boolean; linked: boolean }> {
    const { unitId, unitSlug, emailVerified, now } = person;
    const yvUserId = person.yvUserId.trim();
    const email = text(person.email);
    const displayName = text(person.displayName) || null;
    const nowIso = now.toISOString();

    return this.registrations.transact(async (tx) => {
      const [own] = await tx.find(
        [equals("unitId", unitId), equals("yvUserIdNormalized", yvUserId.toLowerCase())],
        1
      );
      if (own) {
        if (own.status === "SUSPENDED") return { seeker: own, created: false, linked: false };
        const seeker = tx.set(own.seekerId, {
          ...own,
          unitSlug,
          displayName: own.displayName || displayName,
          emailVerified:
            email.toLowerCase() === own.emailNormalized ? emailVerified : own.emailVerified,
          lastLoginAt: nowIso,
          updatedAt: nowIso,
        });
        return { seeker, created: false, linked: false };
      }

      if (!email) {
        throw new VmvSeekerError(
          "EMAIL_REQUIRED",
          "A valid email address from Yet Vast Auth is required to register.",
          400
        );
      }

      const invitation = await findByEmail(tx, unitId, email);
      if (invitation) assertInvitationUsable(invitation, emailVerified);
      const seekerId = generateCanonicalSeekerId(
        yvUserId,
        unitId,
        invitation ? new Date(invitation.createdAt) : now
      );
      if (await tx.get(seekerId)) {
        throw new VmvSeekerError(
          "IDENTITY_ALREADY_REGISTERED",
          "A conflicting Seeker registration identifier already exists.",
          409
        );
      }

      const linkedNow = {
        seekerId,
        yvUserId,
        unitSlug,
        emailVerified,
        linkedAt: nowIso,
        lastLoginAt: nowIso,
        updatedAt: nowIso,
      };
      if (invitation) {
        const seeker = tx.create(seekerId, {
          ...invitation,
          ...linkedNow,
          displayName: displayName || invitation.displayName,
          status: "ACTIVE",
          previousPendingSeekerId: invitation.seekerId,
        });
        tx.delete(invitation.seekerId);
        return { seeker, created: false, linked: true };
      }
      const seeker = tx.create(
        seekerId,
        normalizeRegistration(seekerId, {
          ...linkedNow,
          unitId,
          displayName,
          email,
          status: "PENDING_APPROVAL",
          registrationSource: "SELF_REGISTERED",
          createdAt: nowIso,
          createdByYvUserId: yvUserId,
        })
      );
      return { seeker, created: true, linked: false };
    });
  }

  /** A UnitAdmin registers somebody by email; they become active when they first sign in. */
  inviteSeeker(invitation: {
    unitId: string;
    unitSlug: string;
    email: string;
    displayName: string | null;
    createdByYvUserId: string;
    now: Date;
  }): Promise<VmvSeekerRecord> {
    const { unitId, email, now, ...details } = invitation;
    const seekerId = generatePendingSeekerId(email, unitId, now);
    return this.registrations.transact(async (tx) => {
      const existing = (await findByEmail(tx, unitId, email)) ?? (await tx.get(seekerId));
      if (existing) throw alreadyRegistered(existing.status);
      const nowIso = now.toISOString();
      return tx.create(
        seekerId,
        normalizeRegistration(seekerId, {
          ...details,
          unitId,
          email,
          status: "PENDING_IDENTITY",
          registrationSource: "UNIT_ADMIN_CREATED",
          createdAt: nowIso,
          updatedAt: nowIso,
        })
      );
    });
  }

  /** Suspending a request that still waits for approval declines it. */
  changeStatus(params: {
    seekerId: string;
    unitId: string;
    action: RegistrationAction;
    actorYvUserId: string;
    reason?: string | null;
    now: Date;
  }): Promise<VmvSeekerRecord> {
    const { action, actorYvUserId } = params;
    const nowIso = params.now.toISOString();
    return this.registrations.transact(async (tx) => {
      const current = await tx.get(params.seekerId);
      if (!current || current.unitId !== params.unitId) {
        throw new VmvSeekerError(
          "SEEKER_NOT_FOUND",
          "Seeker registration not found in this unit.",
          404
        );
      }
      const refuseUnless = (allowed: boolean, message: string) => {
        if (!allowed) throw new VmvSeekerError("INVALID_STATUS_TRANSITION", message, 409);
      };
      let change: Partial<VmvSeekerRecord>;
      if (action === "SUSPEND") {
        refuseUnless(
          current.status !== "SUSPENDED",
          "Seeker registration is already suspended."
        );
        change = {
          status: "SUSPENDED",
          suspendedAt: nowIso,
          suspendedByYvUserId: actorYvUserId,
          suspensionReason: params.reason ?? null,
        };
      } else if (action === "APPROVE") {
        refuseUnless(
          current.status === "PENDING_APPROVAL",
          "Only registrations that are waiting for approval can be approved."
        );
        change = { status: "ACTIVE", approvedAt: nowIso, approvedByYvUserId: actorYvUserId };
      } else {
        refuseUnless(
          current.status === "SUSPENDED",
          "Only suspended Seeker registrations can be reactivated."
        );
        change = {
          status: current.yvUserId ? "ACTIVE" : "PENDING_IDENTITY",
          reactivatedAt: nowIso,
          reactivatedByYvUserId: actorYvUserId,
        };
      }
      return tx.set(current.seekerId, { ...current, ...change, updatedAt: nowIso });
    });
  }

  /** Lets an active member change their own registration in one step. */
  updateOwn(
    owner: RegistrationOwner,
    change: (current: VmvSeekerRecord) => VmvSeekerRecord
  ): Promise<VmvSeekerRecord> {
    return this.registrations.transact(async (tx) => {
      const current = await tx.get(owner.seekerId);
      if (!current) {
        throw new VmvSeekerError("SEEKER_NOT_FOUND", "Seeker registration not found.", 404);
      }
      if (
        current.unitId !== owner.unitId ||
        current.yvUserIdNormalized !== owner.yvUserId.trim().toLowerCase()
      ) {
        throw new VmvSeekerError(
          "CROSS_UNIT_ACCESS_DENIED",
          "Forbidden: You do not own this Seeker registration.",
          403
        );
      }
      if (current.status !== "ACTIVE") {
        throw new VmvSeekerError(
          current.status === "SUSPENDED" ? "SEEKER_SUSPENDED" : "SEEKER_NOT_ACTIVE",
          "Only active Seeker registrations can be updated.",
          403
        );
      }
      const next = change(current);
      if (next === current) return current;
      return tx.set(current.seekerId, { ...next, updatedAt: new Date().toISOString() });
    });
  }

  /**
   * Chooses the candidate a member acts for by default. With `onlyIfCurrentIs`, a choice that was
   * made in the meantime is kept.
   */
  setPrimaryProfile(
    owner: RegistrationOwner,
    primaryProfileId: string | null,
    onlyIfCurrentIs?: string | null
  ): Promise<VmvSeekerRecord> {
    return this.updateOwn(owner, (current) =>
      onlyIfCurrentIs !== undefined && current.primaryProfileId !== onlyIfCurrentIs
        ? current
        : { ...current, primaryProfileId, primaryProfileUpdatedAt: new Date().toISOString() }
    );
  }
}

async function findByEmail(
  tx: CollectionTransaction<VmvSeekerRecord>,
  unitId: string,
  email: string
): Promise<VmvSeekerRecord | undefined> {
  const [found] = await tx.find(
    [equals("unitId", unitId), equals("emailNormalized", email.trim().toLowerCase())],
    1
  );
  return found;
}

function assertInvitationUsable(invitation: VmvSeekerRecord, emailVerified: boolean): void {
  if (invitation.yvUserId) {
    throw new VmvSeekerError(
      "EMAIL_ALREADY_REGISTERED",
      "This email address is already linked to another Seeker registration in this unit.",
      409
    );
  }
  if (invitation.status === "SUSPENDED") {
    throw new VmvSeekerError(
      "SEEKER_SUSPENDED",
      "This Seeker registration is currently suspended and cannot be linked.",
      403
    );
  }
  if (!emailVerified) {
    throw new VmvSeekerError(
      "EMAIL_VERIFICATION_REQUIRED",
      "A verified email address from Yet Vast Auth is required to link your pending Seeker registration.",
      403
    );
  }
}

function alreadyRegistered(status: VmvSeekerStatus): VmvSeekerError {
  switch (status) {
    case "PENDING_IDENTITY":
      return new VmvSeekerError(
        "EMAIL_ALREADY_PENDING",
        "A pending Seeker registration already exists for this email in this unit.",
        409
      );
    case "PENDING_APPROVAL":
      return new VmvSeekerError(
        "EMAIL_ALREADY_PENDING",
        "This person has already asked to join and is waiting for your approval.",
        409
      );
    case "SUSPENDED":
      return new VmvSeekerError(
        "EMAIL_ALREADY_SUSPENDED",
        "A suspended Seeker registration already exists for this email in this unit.",
        409
      );
    case "ACTIVE":
      return new VmvSeekerError(
        "EMAIL_ALREADY_REGISTERED",
        "An active Seeker registration already exists for this email in this unit.",
        409
      );
  }
}
