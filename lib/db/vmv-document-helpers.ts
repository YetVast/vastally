import type {
  EmbeddedUnitAdminRecord,
  UnitAdminAssignmentRecord,
  UnitRecord,
} from "@/types/vmv";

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

/**
 * Generates a deterministic logical identifier for an embedded UnitAdmin entry
 * strictly for API/UI keying (never creates a separate document or collection).
 */
export function buildEmbeddedAssignmentId(
  unitId: string,
  entry: Pick<EmbeddedUnitAdminRecord, "yvUserId" | "email">
): string {
  const identityKey = entry.yvUserId
    ? `uid:${entry.yvUserId.trim().toLowerCase()}`
    : `email:${entry.email.trim().toLowerCase()}`;
  return `${unitId}::${identityKey}`;
}

export function normalizeEmbeddedUnitAdmins(
  rawAdmins: unknown,
  fallbackEmails?: string[],
  fallbackMeta?: { createdAt: string; updatedAt: string; assignedByYvUserId: string }
): EmbeddedUnitAdminRecord[] {
  const entries: EmbeddedUnitAdminRecord[] = [];
  const seenUserIds = new Set<string>();
  const seenEmails = new Set<string>();

  if (Array.isArray(rawAdmins)) {
    for (const item of rawAdmins) {
      if (!item || typeof item !== "object") continue;
      const raw = item as Partial<EmbeddedUnitAdminRecord> & { assignedByUserId?: string };
      const normalizedEmail =
        typeof raw.email === "string" ? raw.email.trim().toLowerCase() : "";
      const normalizedUid =
        typeof raw.yvUserId === "string" && raw.yvUserId.trim()
          ? raw.yvUserId.trim()
          : null;

      if (!normalizedEmail && !normalizedUid) continue;

      const uidKey = normalizedUid ? normalizedUid.toLowerCase() : null;
      if (uidKey && seenUserIds.has(uidKey)) continue;
      if (!uidKey && normalizedEmail && seenEmails.has(normalizedEmail)) continue;
      if (uidKey && normalizedEmail && seenEmails.has(normalizedEmail)) {
        // Avoid duplicating an entry that already exists for the same email
        continue;
      }

      if (uidKey) seenUserIds.add(uidKey);
      if (normalizedEmail) seenEmails.add(normalizedEmail);

      const assignedAt = raw.assignedAt || fallbackMeta?.createdAt || new Date().toISOString();
      const updatedAt = raw.updatedAt || fallbackMeta?.updatedAt || assignedAt;
      const assignedByYvUserId =
        raw.assignedByYvUserId ||
        raw.assignedByUserId ||
        fallbackMeta?.assignedByYvUserId ||
        "system";

      entries.push({
        yvUserId: normalizedUid,
        email: normalizedEmail,
        displayName:
          typeof raw.displayName === "string" && raw.displayName.trim()
            ? raw.displayName.trim()
            : normalizedEmail || normalizedUid || "",
        status:
          raw.status === "ACTIVE" || raw.status === "SUSPENDED" || raw.status === "REVOKED"
            ? raw.status
            : "ACTIVE",
        assignedAt,
        assignedByYvUserId,
        ...(raw.assignedByName ? { assignedByName: raw.assignedByName } : {}),
        updatedAt,
        ...(raw.revokedAt ? { revokedAt: raw.revokedAt } : {}),
        ...(raw.revocationReason ? { revocationReason: raw.revocationReason } : {}),
      });
    }
  }

  // Legacy migration safety: if an existing unit doc only has `unitAdminEmails`
  // (no embedded `unitAdmins` yet), materialize embedded pending entries on read/write.
  if (entries.length === 0 && Array.isArray(fallbackEmails)) {
    const now = fallbackMeta?.updatedAt || fallbackMeta?.createdAt || new Date().toISOString();
    for (const rawEmail of fallbackEmails) {
      if (typeof rawEmail !== "string") continue;
      const email = rawEmail.trim().toLowerCase();
      if (!email || seenEmails.has(email)) continue;
      seenEmails.add(email);
      entries.push({
        yvUserId: null,
        email,
        displayName: email,
        status: "ACTIVE",
        assignedAt: fallbackMeta?.createdAt || now,
        assignedByYvUserId: fallbackMeta?.assignedByYvUserId || "system",
        updatedAt: now,
      });
    }
  }

  return entries;
}

export function deriveUnitAdminIndexFields(unitAdmins: EmbeddedUnitAdminRecord[]): {
  unitAdminEmails: string[];
  activeUnitAdminUserIds: string[];
  pendingUnitAdminEmails: string[];
} {
  const emailSet = new Set<string>();
  const activeUidSet = new Set<string>();
  const pendingEmailSet = new Set<string>();

  for (const admin of unitAdmins) {
    if (admin.status !== "ACTIVE") continue;
    const normalizedEmail = admin.email.trim().toLowerCase();
    if (normalizedEmail) {
      emailSet.add(normalizedEmail);
    }
    if (admin.yvUserId && admin.yvUserId.trim()) {
      activeUidSet.add(admin.yvUserId.trim().toLowerCase());
    } else if (normalizedEmail) {
      pendingEmailSet.add(normalizedEmail);
    }
  }

  return {
    unitAdminEmails: Array.from(emailSet),
    activeUnitAdminUserIds: Array.from(activeUidSet),
    pendingUnitAdminEmails: Array.from(pendingEmailSet),
  };
}

/**
 * Normalizes a UnitRecord read from `vmv_units/{docId}` without rewriting its `unitId`.
 */
export function normalizeLoadedUnit(docId: string, raw: Partial<UnitRecord>): UnitRecord {
  const unitId = raw.unitId || docId;
  const slug = typeof raw.slug === "string" ? raw.slug.trim().toLowerCase() : "";
  const name = raw.name || raw.displayName || docId;
  const displayName = raw.displayName || raw.name || docId;
  const createdAt = raw.createdAt || raw.updatedAt || "1970-01-01T00:00:00.000Z";
  const updatedAt = raw.updatedAt || createdAt;
  const createdByYvUserId = raw.createdByYvUserId || raw.createdByUserId || "system";
  const updatedByYvUserId = raw.updatedByYvUserId || raw.updatedByUserId;

  const rawEmails = Array.isArray(raw.unitAdminEmails) ? raw.unitAdminEmails : [];
  const unitAdmins = normalizeEmbeddedUnitAdmins(raw.unitAdmins, rawEmails, {
    createdAt,
    updatedAt,
    assignedByYvUserId: createdByYvUserId,
  });

  const derived = deriveUnitAdminIndexFields(unitAdmins);
  const phone = raw.contact?.phone ?? raw.unitAdminPhone ?? raw.contactPhone;

  const brideSelectionImagePath =
    raw.branding?.brideSelectionImagePath ?? raw.brideSelectionImagePath;
  const brideSelectionImageUrl =
    raw.branding?.brideSelectionImageUrl ?? raw.brideSelectionImageUrl;
  const groomSelectionImagePath =
    raw.branding?.groomSelectionImagePath ?? raw.groomSelectionImagePath;
  const groomSelectionImageUrl =
    raw.branding?.groomSelectionImageUrl ?? raw.groomSelectionImageUrl;

  const dataStoreConfig = raw.dataStoreConfig ?? {
    mode: raw.storageConfig?.mode ?? "unit_scoped_firestore",
    ...(raw.storageConfig?.firebaseProjectId
      ? { firebaseProjectId: raw.storageConfig.firebaseProjectId }
      : {}),
    ...(raw.storageConfig?.firebaseDatabaseId
      ? { firebaseDatabaseId: raw.storageConfig.firebaseDatabaseId }
      : {}),
    ...(raw.storageConfig?.credentialsEnvKey
      ? { credentialsEnvKey: raw.storageConfig.credentialsEnvKey }
      : {}),
    ...(raw.storageConfig?.storageBucket
      ? { storageBucket: raw.storageConfig.storageBucket }
      : {}),
    ...(raw.storageConfig?.githubRepoName
      ? { githubRepoName: raw.storageConfig.githubRepoName }
      : {}),
    provisioningStatus: raw.storageConfig?.provisioningStatus ?? "PROVISIONING_PENDING",
  };

  return {
    ...raw,
    unitId,
    slug,
    name,
    displayName,
    ...(raw.description !== undefined ? { description: raw.description } : {}),
    ...(phone || raw.contact?.email
      ? {
          contact: {
            ...(phone ? { phone } : {}),
            ...(raw.contact?.email ? { email: raw.contact.email } : {}),
          },
        }
      : {}),
    ...(brideSelectionImagePath ||
    brideSelectionImageUrl ||
    groomSelectionImagePath ||
    groomSelectionImageUrl
      ? {
          branding: {
            ...(brideSelectionImagePath ? { brideSelectionImagePath } : {}),
            ...(brideSelectionImageUrl ? { brideSelectionImageUrl } : {}),
            ...(groomSelectionImagePath ? { groomSelectionImagePath } : {}),
            ...(groomSelectionImageUrl ? { groomSelectionImageUrl } : {}),
          },
        }
      : {}),
    unitAdmins,
    unitAdminEmails: derived.unitAdminEmails,
    activeUnitAdminUserIds: derived.activeUnitAdminUserIds,
    pendingUnitAdminEmails: derived.pendingUnitAdminEmails,
    status: raw.status || "PENDING_SETUP",
    theme: raw.theme || {},
    features: raw.features || {
      publicFeedEnabled: true,
      seekerOnboardingEnabled: true,
      addProfileEnabled: true,
      documentSubmissionsEnabled: true,
      githubStorageEnabled: true,
    },
    dataStoreConfig,
    storageConfig: {
      ...dataStoreConfig,
      ...(raw.githubFolderPath ? { githubFolderPath: raw.githubFolderPath } : {}),
      ...(raw.githubUnitDataPath ? { githubUnitDataPath: raw.githubUnitDataPath } : {}),
      ...(raw.githubBiodataFolderPath ? { githubBiodataFolderPath: raw.githubBiodataFolderPath } : {}),
    },
    createdAt,
    updatedAt,
    createdByYvUserId,
    createdByUserId: createdByYvUserId,
    ...(updatedByYvUserId
      ? { updatedByYvUserId, updatedByUserId: updatedByYvUserId }
      : {}),
  } as UnitRecord;
}

/**
 * Prepares a single `vmv_units/{unitId}` document for atomic Firestore persistence,
 * keeping embedded `unitAdmins`, derived query indexes, contact/branding/storage
 * metadata, and actor aliases consistent.
 */
export function prepareUnitDocumentForWrite(unit: UnitRecord): UnitRecord {
  const normalizedSlug = unit.slug.trim().toLowerCase();
  const createdByYvUserId = unit.createdByYvUserId || unit.createdByUserId || "system";
  const updatedByYvUserId = unit.updatedByYvUserId || unit.updatedByUserId;

  const unitAdmins = normalizeEmbeddedUnitAdmins(unit.unitAdmins, unit.unitAdminEmails, {
    createdAt: unit.createdAt,
    updatedAt: unit.updatedAt,
    assignedByYvUserId: createdByYvUserId,
  });

  const derived = deriveUnitAdminIndexFields(unitAdmins);
  const phone = unit.unitAdminPhone ?? unit.contactPhone ?? unit.contact?.phone;

  const contact =
    phone || unit.contact?.email
      ? {
          ...(phone ? { phone } : {}),
          ...(unit.contact?.email ? { email: unit.contact.email } : {}),
        }
      : undefined;

  const branding =
    unit.brideSelectionImagePath ||
    unit.brideSelectionImageUrl ||
    unit.groomSelectionImagePath ||
    unit.groomSelectionImageUrl
      ? {
          ...(unit.brideSelectionImagePath
            ? { brideSelectionImagePath: unit.brideSelectionImagePath }
            : {}),
          ...(unit.brideSelectionImageUrl
            ? { brideSelectionImageUrl: unit.brideSelectionImageUrl }
            : {}),
          ...(unit.groomSelectionImagePath
            ? { groomSelectionImagePath: unit.groomSelectionImagePath }
            : {}),
          ...(unit.groomSelectionImageUrl
            ? { groomSelectionImageUrl: unit.groomSelectionImageUrl }
            : {}),
        }
      : undefined;

  const storageConfig = {
    ...unit.dataStoreConfig,
    ...(unit.githubFolderPath ? { githubFolderPath: unit.githubFolderPath } : {}),
    ...(unit.githubUnitDataPath ? { githubUnitDataPath: unit.githubUnitDataPath } : {}),
    ...(unit.githubBiodataFolderPath ? { githubBiodataFolderPath: unit.githubBiodataFolderPath } : {}),
  };

  const assembled: UnitRecord = {
    ...unit,
    slug: normalizedSlug,
    displayName: unit.displayName || unit.name,
    unitAdmins,
    unitAdminEmails: derived.unitAdminEmails,
    activeUnitAdminUserIds: derived.activeUnitAdminUserIds,
    pendingUnitAdminEmails: derived.pendingUnitAdminEmails,
    ...(contact ? { contact } : {}),
    ...(branding ? { branding } : {}),
    storageConfig,
    createdByYvUserId,
    createdByUserId: createdByYvUserId,
    ...(updatedByYvUserId
      ? { updatedByYvUserId, updatedByUserId: updatedByYvUserId }
      : {}),
  };

  if (!contact) {
    delete assembled.contact;
  }
  if (!branding) {
    delete assembled.branding;
  }

  return stripUndefinedDeep(assembled);
}

export function toUnitAdminAssignmentRecord(
  unit: Pick<UnitRecord, "unitId" | "slug">,
  entry: EmbeddedUnitAdminRecord
): UnitAdminAssignmentRecord {
  return {
    assignmentId: buildEmbeddedAssignmentId(unit.unitId, entry),
    unitId: unit.unitId,
    unitSlug: unit.slug,
    yvUserId: entry.yvUserId,
    email: entry.email,
    displayName: entry.displayName,
    status: entry.status,
    assignedByYvUserId: entry.assignedByYvUserId,
    assignedByUserId: entry.assignedByYvUserId,
    assignedByName: entry.assignedByName || entry.assignedByYvUserId,
    assignedAt: entry.assignedAt,
    updatedAt: entry.updatedAt,
    ...(entry.revokedAt ? { revokedAt: entry.revokedAt } : {}),
    ...(entry.revocationReason ? { revocationReason: entry.revocationReason } : {}),
  };
}

export function sortUnitsDeterministic(units: UnitRecord[]): UnitRecord[] {
  return [...units].sort((a, b) => {
    const aTime = Date.parse(a.createdAt || a.updatedAt || "") || 0;
    const bTime = Date.parse(b.createdAt || b.updatedAt || "") || 0;
    if (bTime !== aTime) return bTime - aTime;
    return a.unitId.localeCompare(b.unitId);
  });
}
