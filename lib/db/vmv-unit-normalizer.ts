import crypto from "crypto";
import type {
  UnitAdminAssignmentRecord,
  UnitAdminAssignmentStatus,
  UnitAdminEntry,
  UnitRecord,
} from "@/types/vmv";

export const VMV_UNITS_COLLECTION = "vmv_units" as const;

export function normalizeEmail(email: string | null | undefined): string {
  return typeof email === "string" ? email.trim().toLowerCase() : "";
}

export function normalizeSlug(slug: string | null | undefined): string {
  return typeof slug === "string" ? slug.trim().toLowerCase() : "";
}

export function normalizeYvUserId(yvUserId: string | null | undefined): string | null {
  if (typeof yvUserId !== "string") return null;
  const trimmed = yvUserId.trim();
  return trimmed ? trimmed : null;
}

export function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

export function unitAdminEntryToRecord(
  unit: Pick<UnitRecord, "unitId" | "slug">,
  entry: UnitAdminEntry
): UnitAdminAssignmentRecord {
  const assignedBy = entry.assignedByYvUserId || "system";
  return {
    assignmentId: entry.assignmentId,
    unitId: unit.unitId,
    unitSlug: normalizeSlug(unit.slug),
    yvUserId: normalizeYvUserId(entry.yvUserId),
    email: normalizeEmail(entry.email),
    displayName: entry.displayName || normalizeEmail(entry.email) || entry.yvUserId || "UnitAdmin",
    status: entry.status,
    assignedByUserId: assignedBy,
    assignedByName: entry.assignedByName || assignedBy,
    assignedAt: entry.assignedAt,
    updatedAt: entry.updatedAt,
    ...(entry.revokedAt ? { revokedAt: entry.revokedAt } : {}),
    ...(entry.revocationReason ? { revocationReason: entry.revocationReason } : {}),
  };
}

export function assignmentRecordToEntry(assignment: UnitAdminAssignmentRecord): UnitAdminEntry {
  const email = normalizeEmail(assignment.email);
  const yvUserId = normalizeYvUserId(assignment.yvUserId);
  const entry: UnitAdminEntry = {
    assignmentId: assignment.assignmentId,
    yvUserId,
    email,
    displayName: assignment.displayName || email || yvUserId || "UnitAdmin",
    status: assignment.status,
    assignedAt: assignment.assignedAt,
    assignedByYvUserId: assignment.assignedByUserId,
    ...(assignment.assignedByName ? { assignedByName: assignment.assignedByName } : {}),
    updatedAt: assignment.updatedAt,
  };
  if (assignment.revokedAt) {
    entry.revokedAt = assignment.revokedAt;
  }
  if (assignment.revocationReason) {
    entry.revocationReason = assignment.revocationReason;
  }
  return entry;
}

export function computeUnitAdminDerivedFields(unitAdmins: UnitAdminEntry[]): {
  unitAdminEmails: string[];
  unitAdminYvUserIds: string[];
  activeUnitAdminYvUserIds: string[];
} {
  const activeEmails = new Set<string>();
  const allYvUserIds = new Set<string>();
  const activeYvUserIds = new Set<string>();

  for (const entry of unitAdmins) {
    const email = normalizeEmail(entry.email);
    const uid = normalizeYvUserId(entry.yvUserId);

    if (uid) {
      allYvUserIds.add(uid);
      if (entry.status === "ACTIVE") {
        activeYvUserIds.add(uid);
      }
    }
    if (email && entry.status === "ACTIVE") {
      activeEmails.add(email);
    }
  }

  return {
    unitAdminEmails: Array.from(activeEmails),
    unitAdminYvUserIds: Array.from(allYvUserIds),
    activeUnitAdminYvUserIds: Array.from(activeYvUserIds),
  };
}

function findMatchingEntryIndex(
  entries: UnitAdminEntry[],
  candidate: {
    assignmentId?: string;
    yvUserId?: string | null;
    email?: string | null;
  }
): number {
  const cid = candidate.assignmentId?.trim();
  if (cid) {
    const byId = entries.findIndex((e) => e.assignmentId === cid);
    if (byId !== -1) return byId;
  }

  const uid = normalizeYvUserId(candidate.yvUserId);
  if (uid) {
    const uidLower = uid.toLowerCase();
    const byUid = entries.findIndex((e) => e.yvUserId?.toLowerCase() === uidLower);
    if (byUid !== -1) return byUid;
  }

  const email = normalizeEmail(candidate.email);
  if (email) {
    const byEmail = entries.findIndex((e) => normalizeEmail(e.email) === email);
    if (byEmail !== -1) return byEmail;
  }

  return -1;
}

export function upsertUnitAdminEntryInArray(
  existingEntries: UnitAdminEntry[],
  assignment: UnitAdminAssignmentRecord
): UnitAdminEntry[] {
  const next = existingEntries.map((e) => ({ ...e }));
  const incoming = assignmentRecordToEntry(assignment);
  const idx = findMatchingEntryIndex(next, {
    assignmentId: incoming.assignmentId,
    yvUserId: incoming.yvUserId,
    email: incoming.email,
  });

  if (idx === -1) {
    next.push(incoming);
    return next;
  }

  const current = next[idx]!;
  // Preserve verified yvUserId if already bound and incoming omits it
  const resolvedYvUserId = incoming.yvUserId ?? current.yvUserId ?? null;
  const updated: UnitAdminEntry = {
    ...current,
    assignmentId: current.assignmentId || incoming.assignmentId,
    yvUserId: resolvedYvUserId,
    email: incoming.email || current.email,
    displayName: incoming.displayName || current.displayName,
    status: incoming.status,
    updatedAt: incoming.updatedAt,
    updatedByYvUserId: incoming.assignedByYvUserId,
  };

  if (incoming.status === "ACTIVE") {
    delete updated.revokedAt;
    delete updated.revocationReason;
  } else {
    if (incoming.revokedAt) updated.revokedAt = incoming.revokedAt;
    if (incoming.revocationReason) updated.revocationReason = incoming.revocationReason;
  }

  next[idx] = updated;
  return next;
}

export function normalizeUnitDocument(docId: string, raw: Partial<UnitRecord>): UnitRecord {
  const unitId = raw.unitId || docId;
  const slug = normalizeSlug(raw.slug);
  const now = raw.updatedAt || raw.createdAt || new Date().toISOString();

  let unitAdmins: UnitAdminEntry[];
  const hasEmbeddedAdmins = Array.isArray(raw.unitAdmins) && raw.unitAdmins.length > 0;
  const hasLegacyEmails =
    Array.isArray(raw.unitAdminEmails) &&
    raw.unitAdminEmails.some((e) => Boolean(normalizeEmail(e)));

  if (hasEmbeddedAdmins || !hasLegacyEmails) {
    unitAdmins = (Array.isArray(raw.unitAdmins) ? raw.unitAdmins : []).map((entry) => ({
      assignmentId:
        entry.assignmentId ||
        `UADM_${crypto.createHash("sha1").update(`${unitId}:${normalizeEmail(entry.email)}:${entry.yvUserId || ""}`).digest("hex").slice(0, 12)}`,
      yvUserId: normalizeYvUserId(entry.yvUserId),
      email: normalizeEmail(entry.email),
      displayName:
        entry.displayName || normalizeEmail(entry.email) || entry.yvUserId || "UnitAdmin",
      status: (entry.status || "ACTIVE") as UnitAdminAssignmentStatus,
      assignedAt: entry.assignedAt || now,
      assignedByYvUserId:
        entry.assignedByYvUserId || raw.createdByYvUserId || raw.createdByUserId || "system",
      ...(entry.assignedByName ? { assignedByName: entry.assignedByName } : {}),
      updatedAt: entry.updatedAt || now,
      ...(entry.updatedByYvUserId ? { updatedByYvUserId: entry.updatedByYvUserId } : {}),
      ...(entry.revokedAt ? { revokedAt: entry.revokedAt } : {}),
      ...(entry.revocationReason ? { revocationReason: entry.revocationReason } : {}),
    }));
  } else {
    // Hydrate unitAdmins[] from unitAdminEmails on initial creation or legacy documents
    unitAdmins = Array.from(
      new Set((raw.unitAdminEmails || []).map((e) => normalizeEmail(e)).filter(Boolean))
    ).map((email) => ({
      assignmentId: `UADM_${crypto.createHash("sha1").update(`${unitId}:${email}`).digest("hex").slice(0, 12)}`,
      yvUserId: null,
      email,
      displayName: email,
      status: "ACTIVE" as const,
      assignedAt: raw.createdAt || now,
      assignedByYvUserId: raw.createdByYvUserId || raw.createdByUserId || "system",
      updatedAt: now,
    }));
  }

  const derived = computeUnitAdminDerivedFields(unitAdmins);
  const createdByUserId = raw.createdByUserId || raw.createdByYvUserId || "system";
  const updatedByUserId = raw.updatedByUserId || raw.updatedByYvUserId;

  const normalized: UnitRecord = {
    ...raw,
    unitId,
    slug,
    name: raw.name || raw.displayName || docId,
    displayName: raw.displayName || raw.name || docId,
    unitAdmins,
    unitAdminEmails: derived.unitAdminEmails,
    unitAdminYvUserIds: derived.unitAdminYvUserIds,
    activeUnitAdminYvUserIds: derived.activeUnitAdminYvUserIds,
    status: raw.status || "PENDING_SETUP",
    theme: raw.theme || {},
    features: raw.features || {
      publicFeedEnabled: true,
      seekerOnboardingEnabled: true,
      addProfileEnabled: true,
      documentSubmissionsEnabled: true,
      githubStorageEnabled: true,
    },
    dataStoreConfig: raw.dataStoreConfig || {
      mode: "unit_scoped_firestore",
      provisioningStatus: "PROVISIONING_PENDING",
    },
    createdAt: raw.createdAt || now,
    updatedAt: raw.updatedAt || now,
    createdByUserId,
    createdByYvUserId: raw.createdByYvUserId || createdByUserId,
    ...(updatedByUserId
      ? {
          updatedByUserId,
          updatedByYvUserId: raw.updatedByYvUserId || updatedByUserId,
        }
      : {}),
  };

  return normalized;
}
