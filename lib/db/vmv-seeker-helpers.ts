import type {
  ShareProfilePreferences,
  VmvSeekerAdminDto,
  VmvSeekerRecord,
  VmvSeekerSelfDto,
} from "@/types/vmv-seeker";

function normalizeSharePreferences(
  raw: unknown
): ShareProfilePreferences | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Partial<ShareProfilePreferences>;
  const selectedFields = Array.isArray(obj.selectedFields)
    ? Array.from(
        new Set(
          obj.selectedFields
            .filter((s): s is string => typeof s === "string")
            .map((s) => s.trim())
            .filter(Boolean)
        )
      ).slice(0, 120)
    : [];
  const selectedPhotoIds = Array.isArray(obj.selectedPhotoIds)
    ? Array.from(
        new Set(
          obj.selectedPhotoIds
            .filter((s): s is string => typeof s === "string")
            .map((s) => s.trim())
            .filter(Boolean)
        )
      ).slice(0, 20)
    : [];
  if (selectedFields.length === 0 && selectedPhotoIds.length === 0) return null;
  return {
    selectedFields,
    selectedPhotoIds,
    updatedAt:
      typeof obj.updatedAt === "string" && obj.updatedAt.trim()
        ? obj.updatedAt.trim()
        : "1970-01-01T00:00:00.000Z",
  };
}
import { stripUndefinedDeep } from "./vmv-document-helpers";
import type { VmvSeekerListFilter } from "./vmv-seeker-types";

export function normalizeLoadedVmvSeeker(
  docId: string,
  raw: Partial<VmvSeekerRecord>
): VmvSeekerRecord {
  const yvUserId =
    typeof raw.yvUserId === "string" && raw.yvUserId.trim()
      ? raw.yvUserId.trim()
      : null;
  const email = typeof raw.email === "string" ? raw.email.trim() : "";
  const emailNormalized =
    typeof raw.emailNormalized === "string" && raw.emailNormalized.trim()
      ? raw.emailNormalized.trim().toLowerCase()
      : email.toLowerCase();
  const createdAt = raw.createdAt || raw.updatedAt || "1970-01-01T00:00:00.000Z";
  const updatedAt = raw.updatedAt || createdAt;

  return {
    seekerId: raw.seekerId || docId,
    yvUserId,
    yvUserIdNormalized: yvUserId ? yvUserId.toLowerCase() : null,
    unitId: raw.unitId || "",
    unitSlug: typeof raw.unitSlug === "string" ? raw.unitSlug.trim().toLowerCase() : "",
    displayName:
      typeof raw.displayName === "string" && raw.displayName.trim()
        ? raw.displayName.trim()
        : null,
    email,
    emailNormalized,
    role: "SEEKER",
    status:
      raw.status === "PENDING_IDENTITY" ||
      raw.status === "ACTIVE" ||
      raw.status === "SUSPENDED"
        ? raw.status
        : yvUserId
          ? "ACTIVE"
          : "PENDING_IDENTITY",
    registrationSource:
      raw.registrationSource === "UNIT_ADMIN_CREATED"
        ? "UNIT_ADMIN_CREATED"
        : "SELF_REGISTERED",
    createdAt,
    updatedAt,
    lastLoginAt: typeof raw.lastLoginAt === "string" ? raw.lastLoginAt : null,
    createdByYvUserId:
      typeof raw.createdByYvUserId === "string" && raw.createdByYvUserId.trim()
        ? raw.createdByYvUserId.trim()
        : yvUserId || "system",
    linkedAt: typeof raw.linkedAt === "string" ? raw.linkedAt : null,
    suspendedAt: typeof raw.suspendedAt === "string" ? raw.suspendedAt : null,
    suspendedByYvUserId:
      typeof raw.suspendedByYvUserId === "string" ? raw.suspendedByYvUserId : null,
    suspensionReason:
      typeof raw.suspensionReason === "string" ? raw.suspensionReason : null,
    reactivatedAt: typeof raw.reactivatedAt === "string" ? raw.reactivatedAt : null,
    reactivatedByYvUserId:
      typeof raw.reactivatedByYvUserId === "string" ? raw.reactivatedByYvUserId : null,
    previousPendingSeekerId:
      typeof raw.previousPendingSeekerId === "string"
        ? raw.previousPendingSeekerId
        : null,
    primaryProfileId:
      typeof raw.primaryProfileId === "string" && raw.primaryProfileId.trim()
        ? raw.primaryProfileId.trim()
        : null,
    primaryProfileUpdatedAt:
      typeof raw.primaryProfileUpdatedAt === "string"
        ? raw.primaryProfileUpdatedAt
        : null,
    shareProfilePreferences: normalizeSharePreferences(raw.shareProfilePreferences),
  };
}

export function prepareVmvSeekerForWrite(record: VmvSeekerRecord): VmvSeekerRecord {
  const normalizedUid =
    typeof record.yvUserId === "string" && record.yvUserId.trim()
      ? record.yvUserId.trim()
      : null;
  const trimmedEmail = (record.email || "").trim();
  const normalizedEmail = (record.emailNormalized || trimmedEmail).trim().toLowerCase();

  return stripUndefinedDeep<VmvSeekerRecord>({
    ...record,
    yvUserId: normalizedUid,
    yvUserIdNormalized: normalizedUid ? normalizedUid.toLowerCase() : null,
    unitSlug: (record.unitSlug || "").trim().toLowerCase(),
    displayName:
      typeof record.displayName === "string" && record.displayName.trim()
        ? record.displayName.trim()
        : null,
    email: trimmedEmail,
    emailNormalized: normalizedEmail,
    role: "SEEKER",
    lastLoginAt: record.lastLoginAt ?? null,
    linkedAt: record.linkedAt ?? null,
    suspendedAt: record.suspendedAt ?? null,
    suspendedByYvUserId: record.suspendedByYvUserId ?? null,
    suspensionReason: record.suspensionReason ?? null,
    reactivatedAt: record.reactivatedAt ?? null,
    reactivatedByYvUserId: record.reactivatedByYvUserId ?? null,
    previousPendingSeekerId: record.previousPendingSeekerId ?? null,
    primaryProfileId:
      typeof record.primaryProfileId === "string" && record.primaryProfileId.trim()
        ? record.primaryProfileId.trim()
        : null,
    primaryProfileUpdatedAt: record.primaryProfileUpdatedAt ?? null,
    shareProfilePreferences: normalizeSharePreferences(record.shareProfilePreferences),
  });
}

export function filterAndSortVmvSeekers(
  records: VmvSeekerRecord[],
  filter?: VmvSeekerListFilter
): VmvSeekerRecord[] {
  const searchNorm = filter?.search ? filter.search.trim().toLowerCase() : "";

  return records
    .filter((item) => {
      if (filter?.status && item.status !== filter.status) return false;
      if (
        filter?.registrationSource &&
        item.registrationSource !== filter.registrationSource
      ) {
        return false;
      }
      if (searchNorm) {
        const matchesEmail = item.emailNormalized.includes(searchNorm);
        const matchesName = (item.displayName || "").toLowerCase().includes(searchNorm);
        const matchesId = item.seekerId.toLowerCase().includes(searchNorm);
        const matchesUid = (item.yvUserIdNormalized || "").includes(searchNorm);
        if (!matchesEmail && !matchesName && !matchesId && !matchesUid) {
          return false;
        }
      }
      return true;
    })
    .sort((a, b) => {
      const aTime = Date.parse(a.createdAt || a.updatedAt || "") || 0;
      const bTime = Date.parse(b.createdAt || b.updatedAt || "") || 0;
      if (bTime !== aTime) return bTime - aTime;
      return a.seekerId.localeCompare(b.seekerId);
    });
}

export function toVmvSeekerAdminDto(record: VmvSeekerRecord): VmvSeekerAdminDto {
  return {
    seekerId: record.seekerId,
    yvUserId: record.yvUserId,
    unitId: record.unitId,
    unitSlug: record.unitSlug,
    displayName: record.displayName,
    email: record.email,
    emailNormalized: record.emailNormalized,
    role: "SEEKER",
    status: record.status,
    registrationSource: record.registrationSource,
    identityLinked: Boolean(record.yvUserId),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    lastLoginAt: record.lastLoginAt,
    createdByYvUserId: record.createdByYvUserId,
    linkedAt: record.linkedAt,
    suspendedAt: record.suspendedAt ?? null,
    suspendedByYvUserId: record.suspendedByYvUserId ?? null,
    suspensionReason: record.suspensionReason ?? null,
    reactivatedAt: record.reactivatedAt ?? null,
    reactivatedByYvUserId: record.reactivatedByYvUserId ?? null,
  };
}

export function toVmvSeekerSelfDto(record: VmvSeekerRecord): VmvSeekerSelfDto {
  if (!record.yvUserId || record.status !== "ACTIVE") {
    const err = new Error("Seeker registration is not active.") as Error & { status?: number };
    err.status = 403;
    throw err;
  }
  return {
    seekerId: record.seekerId,
    yvUserId: record.yvUserId,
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
    primaryProfileId: record.primaryProfileId ?? null,
    shareProfilePreferences: normalizeSharePreferences(record.shareProfilePreferences),
  };
}

export function parseCreatedAtDateOrFallback(createdAt: string, fallback: Date): Date {
  const parsed = Date.parse(createdAt);
  if (Number.isNaN(parsed)) return fallback;
  return new Date(parsed);
}
