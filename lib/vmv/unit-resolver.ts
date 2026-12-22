import { getVmvControlPlaneStore } from "@/lib/db";
import { DATA_REPO_NAME } from "@/lib/github/github-storage-auth";
import {
  DEFAULT_LEGACY_UNIT_ID,
  DEFAULT_LEGACY_UNIT_SLUG,
  normalizeUnitSlug,
} from "@/lib/vmv/slug";
import type { PublicUnitSummary, UnitFeaturesConfig, UnitRecord } from "@/types/vmv";

export const DEFAULT_UNIT_FEATURES: UnitFeaturesConfig = {
  publicFeedEnabled: true,
  seekerOnboardingEnabled: true,
  addProfileEnabled: true,
  documentSubmissionsEnabled: true,
  githubStorageEnabled: true,
};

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
    dataStoreConfig: {
      mode: "unit_scoped_firestore",
      githubRepoName: DATA_REPO_NAME,
      provisioningStatus: "READY",
    },
    storageConfig: {
      mode: "unit_scoped_firestore",
      githubRepoName: DATA_REPO_NAME,
      provisioningStatus: "READY",
    },
    createdAt: now,
    updatedAt: now,
    createdByYvUserId: "system",
    createdByUserId: "system",
    activatedAt: now,
    isLegacyDefaultUnit: true,
  };
}

/**
 * Resolves a registered Unit strictly by URL slug from the central VMV Control Plane.
 * Returns null for unknown slugs.
 */
export async function resolveUnitBySlug(unitSlug: string): Promise<UnitRecord | null> {
  const normalized = normalizeUnitSlug(unitSlug);
  if (!normalized) return null;
  const store = getVmvControlPlaneStore();
  const found = await store.getUnitBySlug(normalized);
  if (found) return found;
  return null;
}

/**
 * Resolves a registered Unit by its immutable unitId.
 */
export async function resolveUnitById(unitId: string): Promise<UnitRecord | null> {
  if (!unitId) return null;
  const store = getVmvControlPlaneStore();
  const found = await store.getUnitById(unitId);
  if (found) return found;
  if (unitId === DEFAULT_LEGACY_UNIT_ID) {
    return buildDefaultLegacyUnitRecord();
  }
  return null;
}

/**
 * Resolves the legacy default unit (`vastalliance`) for backward-compatible root routes.
 * Uses the persisted central record if one was created/updated, otherwise returns the
 * immutable legacy descriptor without writing to the central store.
 */
export async function resolveDefaultLegacyUnit(): Promise<UnitRecord> {
  const store = getVmvControlPlaneStore();
  const existingById = await store.getUnitById(DEFAULT_LEGACY_UNIT_ID);
  if (existingById) return existingById;
  const existingBySlug = await store.getUnitBySlug(DEFAULT_LEGACY_UNIT_SLUG);
  if (existingBySlug) return existingBySlug;
  return buildDefaultLegacyUnitRecord();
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
    const err = new Error(
      unit.status === "SUSPENDED"
        ? `${unit.displayName} is temporarily suspended.`
        : `${unit.displayName} is not currently active.`
    ) as Error & { status?: number };
    err.status = 403;
    throw err;
  }
}
