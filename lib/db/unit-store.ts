import { HttpError } from "@/lib/errors";
import type {
  UnitAdminAssignmentRecord,
  UnitAdminAssignmentStatus,
  UnitRecord,
} from "@/types/vmv";
import {
  Collection,
  contains,
  equals,
  newestFirst,
  type CollectionTransaction,
  type DocumentDatabase,
} from "./document-db";
import { normalizeEmail, normalizeUnit, toUnitAdminAssignment } from "./unit-record";

export const VMV_UNITS_COLLECTION = "vmv_units";

/** Every bureau, one record each, with its UnitAdmins inside the same record. */
export class VmvControlPlaneStore {
  private readonly units: Collection<UnitRecord>;

  constructor(db: DocumentDatabase) {
    this.units = new Collection(db, VMV_UNITS_COLLECTION, normalizeUnit);
  }

  createUnitAtomic(
    unit: UnitRecord
  ): Promise<{ created: boolean; reason?: "SLUG_TAKEN" | "UNIT_EXISTS"; unit?: UnitRecord }> {
    return this.units.transact(async (tx) => {
      if (await tx.get(unit.unitId)) return { created: false, reason: "UNIT_EXISTS" };
      if (await isSlugTaken(tx, unit.slug)) return { created: false, reason: "SLUG_TAKEN" };
      return { created: true, unit: tx.create(unit.unitId, unit) };
    });
  }

  /** Changes a bureau in one step. Its id and creation details can never change. */
  updateUnit(unitId: string, change: (current: UnitRecord) => UnitRecord): Promise<UnitRecord> {
    return this.units.transact(async (tx) => {
      const current = await tx.get(unitId);
      if (!current) throw new HttpError(404, "Unit not found.");
      const { unitId: id, createdAt, createdByYvUserId } = current;
      const next = { ...change(current), unitId: id, createdAt, createdByYvUserId };
      if (normalizeEmail(next.slug) !== current.slug && (await isSlugTaken(tx, next.slug, id))) {
        throw new HttpError(
          409,
          `Slug "${normalizeEmail(next.slug)}" is already allocated to another unit.`
        );
      }
      return tx.set(unitId, next);
    });
  }

  getUnitById(unitId: string): Promise<UnitRecord | null> {
    return this.units.get(unitId);
  }

  getUnitBySlug(slug: string): Promise<UnitRecord | null> {
    return this.findOne("slug", normalizeEmail(slug));
  }

  getUnitByIdempotencyKey(idempotencyKey: string): Promise<UnitRecord | null> {
    return this.findOne("idempotencyKey", idempotencyKey);
  }

  private async findOne(field: string, value: string): Promise<UnitRecord | null> {
    if (!value) return null;
    const [found] = await this.units.find([equals(field, value)], 1);
    return found ?? null;
  }

  async listUnits(): Promise<UnitRecord[]> {
    return (await this.units.find()).sort(byNewestThenId);
  }

  async listUnitAdminAssignments(
    filter: { unitId?: string; status?: UnitAdminAssignmentStatus } = {}
  ): Promise<UnitAdminAssignmentRecord[]> {
    const units = filter.unitId
      ? [await this.getUnitById(filter.unitId)].filter((unit) => unit !== null)
      : await this.listUnits();
    return units
      .flatMap((unit) => unit.unitAdmins.map((admin) => toUnitAdminAssignment(unit, admin)))
      .filter((assignment) => !filter.status || assignment.status === filter.status)
      .sort(newestFirst("assignedAt"));
  }

  /**
   * Active assignments of an account, and invitations that wait for `email`. Pass the email only
   * when the sign-in service has verified it.
   */
  async listAssignmentsForUser(
    yvUserId: string,
    email: string | null
  ): Promise<UnitAdminAssignmentRecord[]> {
    const userId = yvUserId.trim().toLowerCase();
    const invited = normalizeEmail(email);
    const [assigned, waiting] = await Promise.all([
      userId ? this.units.find([contains("activeUnitAdminUserIds", userId)]) : [],
      invited ? this.units.find([contains("pendingUnitAdminEmails", invited)]) : [],
    ]);
    const units = new Map([...assigned, ...waiting].map((unit) => [unit.unitId, unit]));
    return [...units.values()].sort(byNewestThenId).flatMap((unit) =>
      unit.unitAdmins
        .filter((admin) =>
          admin.yvUserId
            ? admin.yvUserId.toLowerCase() === userId
            : Boolean(invited) && admin.email === invited
        )
        .map((admin) => toUnitAdminAssignment(unit, admin))
    );
  }

  /** Turns an invitation for `email` into an assignment of the account that just signed in. */
  claimUnitAdminInUnit(
    unitId: string,
    yvUserId: string,
    email: string,
    displayName?: string | null
  ): Promise<UnitAdminAssignmentRecord | null> {
    const userId = yvUserId.trim();
    const invited = normalizeEmail(email);
    return this.units.transact(async (tx) => {
      const unit = userId && invited ? await tx.get(unitId) : null;
      if (!unit) return null;
      const own = unit.unitAdmins.find(
        (admin) => admin.yvUserId?.toLowerCase() === userId.toLowerCase()
      );
      if (own) return toUnitAdminAssignment(unit, own);
      const invitation = unit.unitAdmins.find(
        (admin) => admin.status === "ACTIVE" && !admin.yvUserId && admin.email === invited
      );
      if (!invitation) return null;

      const now = new Date().toISOString();
      const claimed = {
        ...invitation,
        yvUserId: userId,
        displayName: displayName?.trim() || invitation.displayName,
        updatedAt: now,
      };
      const saved = tx.set(unitId, {
        ...unit,
        unitAdmins: unit.unitAdmins.map((admin) => (admin === invitation ? claimed : admin)),
        updatedAt: now,
      });
      return toUnitAdminAssignment(saved, claimed);
    });
  }
}

async function isSlugTaken(
  tx: CollectionTransaction<UnitRecord>,
  slug: string,
  exceptUnitId?: string
): Promise<boolean> {
  const found = await tx.find([equals("slug", normalizeEmail(slug))]);
  return found.some((unit) => unit.unitId !== exceptUnitId);
}

function byNewestThenId(a: UnitRecord, b: UnitRecord): number {
  return newestFirst("createdAt")(a, b) || a.unitId.localeCompare(b.unitId);
}
