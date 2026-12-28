import type {
  EmbeddedUnitAdminRecord,
  UnitAdminAssignmentRecord,
  UnitDataStoreConfig,
  UnitFeaturesConfig,
  UnitRecord,
} from "@/types/vmv";

export const DEFAULT_UNIT_FEATURES: UnitFeaturesConfig = {
  publicFeedEnabled: true,
  addProfileEnabled: true,
};

/** Second copies of the same facts that older versions kept next to the originals. */
interface OlderUnitFields {
  contact?: { phone?: string };
  contactPhone?: string;
  branding?: unknown;
  storageConfig?: Partial<UnitDataStoreConfig>;
  createdByUserId?: string;
  updatedByUserId?: string;
}

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

export const normalizeEmail = (value: unknown) => text(value).toLowerCase();

/** Cleans up one UnitAdmin entry, or returns `null` when it names nobody. */
function normalizeUnitAdmin(
  raw: Partial<EmbeddedUnitAdminRecord>,
  defaults: { createdAt: string; createdBy: string }
): EmbeddedUnitAdminRecord | null {
  const email = normalizeEmail(raw.email);
  const yvUserId = text(raw.yvUserId) || null;
  if (!email && !yvUserId) return null;
  const assignedAt = raw.assignedAt || defaults.createdAt;
  return {
    yvUserId,
    email,
    displayName: text(raw.displayName) || email || yvUserId || "",
    status: raw.status === "SUSPENDED" || raw.status === "REVOKED" ? raw.status : "ACTIVE",
    assignedAt,
    assignedByYvUserId: raw.assignedByYvUserId || defaults.createdBy,
    ...(raw.assignedByName ? { assignedByName: raw.assignedByName } : {}),
    updatedAt: raw.updatedAt || assignedAt,
    ...(raw.revokedAt ? { revokedAt: raw.revokedAt } : {}),
    ...(raw.revocationReason ? { revocationReason: raw.revocationReason } : {}),
  };
}

function normalizeUnitAdmins(
  raw: Partial<EmbeddedUnitAdminRecord>[],
  defaults: { createdAt: string; createdBy: string }
): EmbeddedUnitAdminRecord[] {
  const seen = new Set<string>();
  const admins: EmbeddedUnitAdminRecord[] = [];
  for (const item of raw) {
    const admin = normalizeUnitAdmin(item ?? {}, defaults);
    if (!admin) continue;
    const keys = [
      admin.email && `email:${admin.email}`,
      admin.yvUserId && `user:${admin.yvUserId.toLowerCase()}`,
    ].filter((key): key is string => Boolean(key));
    if (keys.some((key) => seen.has(key))) continue;
    keys.forEach((key) => seen.add(key));
    admins.push(admin);
  }
  return admins;
}

/**
 * Brings a bureau record into its one expected shape, both when it is loaded and when it is saved.
 * The three lists that Firestore searches are always worked out from `unitAdmins`.
 */
export function normalizeUnit(id: string, raw: Partial<UnitRecord>): UnitRecord {
  const { contact, contactPhone, branding, storageConfig, createdByUserId, updatedByUserId, ...unit } =
    raw as Partial<UnitRecord> & OlderUnitFields;
  void branding;

  const name = unit.name || unit.displayName || id;
  const createdAt = unit.createdAt || unit.updatedAt || "1970-01-01T00:00:00.000Z";
  const createdByYvUserId = unit.createdByYvUserId || createdByUserId || "system";
  const updatedByYvUserId = unit.updatedByYvUserId || updatedByUserId;
  const unitAdminPhone = unit.unitAdminPhone ?? contactPhone ?? contact?.phone;

  // Before UnitAdmins were stored with their identity, a bureau only had a list of emails.
  const rawAdmins =
    unit.unitAdmins ?? (unit.unitAdminEmails ?? []).map((email) => ({ email: String(email) }));
  const unitAdmins = normalizeUnitAdmins(rawAdmins, { createdAt, createdBy: createdByYvUserId });
  const active = unitAdmins.filter((admin) => admin.status === "ACTIVE");

  return {
    ...unit,
    unitId: unit.unitId || id,
    slug: normalizeEmail(unit.slug),
    name,
    displayName: unit.displayName || name,
    ...(unitAdminPhone ? { unitAdminPhone } : {}),
    unitAdmins,
    unitAdminEmails: active.map((admin) => admin.email).filter(Boolean),
    activeUnitAdminUserIds: active.flatMap((admin) => admin.yvUserId?.toLowerCase() ?? []),
    pendingUnitAdminEmails: active.flatMap((admin) =>
      !admin.yvUserId && admin.email ? [admin.email] : []
    ),
    status: unit.status || "PENDING_SETUP",
    theme: unit.theme ?? {},
    features: { ...DEFAULT_UNIT_FEATURES, ...unit.features },
    dataStoreConfig: {
      provisioningStatus:
        (unit.dataStoreConfig ?? storageConfig)?.provisioningStatus ?? "PROVISIONING_PENDING",
    },
    createdAt,
    updatedAt: unit.updatedAt || createdAt,
    createdByYvUserId,
    ...(updatedByYvUserId ? { updatedByYvUserId } : {}),
  };
}

/** One UnitAdmin entry together with the bureau it belongs to. */
export function toUnitAdminAssignment(
  unit: Pick<UnitRecord, "unitId" | "slug">,
  admin: EmbeddedUnitAdminRecord
): UnitAdminAssignmentRecord {
  const identity = admin.yvUserId ? `uid:${admin.yvUserId.toLowerCase()}` : `email:${admin.email}`;
  return {
    ...admin,
    assignmentId: `${unit.unitId}::${identity}`,
    unitId: unit.unitId,
    unitSlug: unit.slug,
    assignedByName: admin.assignedByName || admin.assignedByYvUserId,
  };
}
