import { cache } from "react";
import { getVmvControlPlaneStore } from "@/lib/db";
import { DEFAULT_UNIT_FEATURES } from "@/lib/db/unit-record";
import { HttpError } from "@/lib/errors";
import {
  DEFAULT_LEGACY_UNIT_ID,
  DEFAULT_LEGACY_UNIT_SLUG,
  normalizeUnitSlug,
} from "@/lib/vmv/slug";
import type { PublicUnitSummary, UnitRecord } from "@/types/vmv";

export function buildDefaultLegacyUnitRecord(): UnitRecord {
  const now = "2026-11-16T00:00:00.000Z";
  return {
    unitId: DEFAULT_LEGACY_UNIT_ID,
    slug: DEFAULT_LEGACY_UNIT_SLUG,
    name: "VastAlliance",
    displayName: "VastAlliance",
    unitAdmins: [],
    unitAdminEmails: [],
    activeUnitAdminUserIds: [],
    pendingUnitAdminEmails: [],
    status: "ACTIVE",
    theme: {
      tagline: "Verified family & bio-data matchmaking unit",
    },
    features: { ...DEFAULT_UNIT_FEATURES },
    dataStoreConfig: { provisioningStatus: "READY" },
    createdAt: now,
    updatedAt: now,
    createdByYvUserId: "system",
    activatedAt: now,
    isLegacyDefaultUnit: true,
  };
}

/** Resolves a registered Unit by its immutable unitId. One page asks the database only once. */
export const resolveUnitById = cache(async (unitId: string): Promise<UnitRecord | null> => {
  // An id with a slash would name a different place in the database.
  if (!unitId || unitId.includes("/") || /^\.+$/.test(unitId)) return null;
  const found = await getVmvControlPlaneStore().getUnitById(unitId);
  if (found) return found;
  return unitId === DEFAULT_LEGACY_UNIT_ID ? buildDefaultLegacyUnitRecord() : null;
});

const findUnitBySlug = cache(async (slug: string): Promise<UnitRecord | null> => {
  const found = await getVmvControlPlaneStore().getUnitBySlug(slug);
  if (found) return found;
  return slug === DEFAULT_LEGACY_UNIT_SLUG ? resolveUnitById(DEFAULT_LEGACY_UNIT_ID) : null;
});

/**
 * Resolves a registered Unit strictly by URL slug from the central VMV Control Plane.
 * Returns null for unknown slugs. The original `vastalliance` bureau always resolves, even before
 * a VMVAdmin has saved a record for it.
 */
export async function resolveUnitBySlug(unitSlug: string): Promise<UnitRecord | null> {
  const normalized = normalizeUnitSlug(unitSlug);
  return normalized ? findUnitBySlug(normalized) : null;
}

export async function requireUnitBySlug(unitSlug: string): Promise<UnitRecord> {
  const unit = await resolveUnitBySlug(unitSlug);
  if (!unit) throw new HttpError(404, "Unit not found.");
  return unit;
}

export async function requireUnitById(unitId: string): Promise<UnitRecord> {
  const unit = await resolveUnitById(unitId);
  if (!unit) throw new HttpError(404, "Unit not found.");
  return unit;
}

export function toPublicUnitSummary(unit: UnitRecord): PublicUnitSummary {
  return {
    unitId: unit.unitId,
    slug: unit.slug,
    name: unit.name,
    displayName: unit.displayName,
    status: unit.status,
    theme: { ...unit.theme },
    features: { ...unit.features },
  };
}

export function assertUnitActiveForSeeker(unit: UnitRecord): void {
  if (unit.status !== "ACTIVE") {
    throw new HttpError(
      403,
      unit.status === "SUSPENDED"
        ? `${unit.displayName} is temporarily suspended.`
        : `${unit.displayName} is not currently active.`
    );
  }
}
