import crypto from "crypto";
import type {
  AllianceRecord,
  AllianceTimelineEntry,
  AllianceViewerDto,
} from "@/types/alliance";

export function canonicalizeProfilePair(
  profileIdA: string,
  profileIdB: string
): [string, string] {
  const a = profileIdA.trim();
  const b = profileIdB.trim();
  return a.localeCompare(b) <= 0 ? [a, b] : [b, a];
}

export function buildAlliancePairKey(
  profileIdA: string,
  profileIdB: string
): string {
  const [p1, p2] = canonicalizeProfilePair(profileIdA, profileIdB);
  return `${p1}::${p2}`;
}

/**
 * Deterministic collision-free Alliance document ID scoped to `(unitId, sorted pair)`.
 * Guarantees A->B and B->A always map to the exact same Firestore document ID.
 */
export function buildDeterministicAllianceId(
  unitId: string,
  profileIdA: string,
  profileIdB: string
): string {
  const [p1, p2] = canonicalizeProfilePair(profileIdA, profileIdB);
  const hash = crypto
    .createHash("sha256")
    .update(`${unitId.trim()}\0${p1}\0${p2}`)
    .digest("hex")
    .slice(0, 32);
  return `al_${hash}`;
}

/**
 * Deterministic collision-free Alliance record ID for a user-authored PRIVATE_PROFILE entry.
 * Scoped strictly to `(unitId, authorUserId, profileId)` with NO fake receiver identity.
 */
export function buildPrivateProfileAllianceId(
  unitId: string,
  authorUserId: string,
  profileId: string
): string {
  const hash = crypto
    .createHash("sha256")
    .update(`private\0${unitId.trim()}\0${authorUserId.trim()}\0${profileId.trim()}`)
    .digest("hex")
    .slice(0, 32);
  return `priv_${hash}`;
}

/**
 * Deterministic collision-free Alliance record ID for viewer-private state (`saved`, `hidden`,
 * `contacted`, private notes) on an UNLINKED candidate profile (no verified Yet Vast Auth owner).
 * Scoped strictly to `(unitId, viewerUserId, targetProfileId)` with NO fake receiver identity.
 */
export function buildUnlinkedTargetAllianceId(
  unitId: string,
  viewerUserId: string,
  targetProfileId: string
): string {
  const hash = crypto
    .createHash("sha256")
    .update(`unlinked\0${unitId.trim()}\0${viewerUserId.trim()}\0${targetProfileId.trim()}`)
    .digest("hex")
    .slice(0, 32);
  return `unl_${hash}`;
}

export function isPrivateProfileAlliance(
  record: Pick<AllianceRecord, "recordKind"> | null | undefined
): boolean {
  return record?.recordKind === "PRIVATE_PROFILE";
}

export function isUnlinkedTargetAlliance(
  record: Pick<AllianceRecord, "recordKind"> | null | undefined
): boolean {
  return record?.recordKind === "UNLINKED_TARGET_STATE";
}

export function getViewerRoleInAlliance(
  record: Pick<AllianceRecord, "senderId" | "receiverId" | "recordKind">,
  viewerUserId: string
): "sender" | "receiver" | null {
  if (
    record.recordKind === "PRIVATE_PROFILE" ||
    record.recordKind === "UNLINKED_TARGET_STATE"
  ) {
    return record.senderId === viewerUserId ? "sender" : null;
  }
  if (record.senderId === viewerUserId) return "sender";
  if (record.receiverId === viewerUserId) return "receiver";
  return null;
}

export function isUserParticipantInAlliance(
  record: Pick<AllianceRecord, "senderId" | "receiverId" | "recordKind">,
  userId: string
): boolean {
  if (
    record.recordKind === "PRIVATE_PROFILE" ||
    record.recordKind === "UNLINKED_TARGET_STATE"
  ) {
    return record.senderId === userId;
  }
  return record.senderId === userId || record.receiverId === userId;
}

/**
 * Strict server-side projection for SHARED system events only.
 */
export function projectSharedEvents(
  record: Pick<AllianceRecord, "sharedEvents">
): AllianceTimelineEntry[] {
  return (record.sharedEvents || [])
    .filter((entry) => entry.visibility === "SHARED")
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
}

/**
 * Strict server-side projection for author-PRIVATE entries only.
 * Never returns entries authored by another user.
 */
export function projectPrivateEntriesForAuthor(
  record: Pick<AllianceRecord, "privateEntries">,
  viewerUserId: string
): AllianceTimelineEntry[] {
  return (record.privateEntries || [])
    .filter(
      (entry) =>
        entry.visibility === "PRIVATE" && entry.authorId === viewerUserId
    )
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
}

/**
 * Strict server-side DTO projection for one viewing participant.
 * Guarantees:
 * - Never exposes the other participant's `saved`, `savedAt`, `hidden`, `hiddenAt`.
 * - Never exposes the other participant's private comments or private activity entries.
 * - Returns `null` when viewer is not a participant, OR when the Alliance exists solely
 *   because the OTHER participant privately saved/hid this profile (prevents existence leak).
 */
export function toAllianceViewerDto(
  record: AllianceRecord,
  viewerUserId: string,
  viewerProfileId?: string | null
): AllianceViewerDto | null {
  const role = getViewerRoleInAlliance(record, viewerUserId);
  if (!role) return null;

  if (viewerProfileId && record.recordKind !== "UNLINKED_TARGET_STATE") {
    const ownedProfileId =
      role === "sender" ? record.senderProfileId : record.receiverProfileId;
    if (ownedProfileId !== viewerProfileId) return null;
  }

  const myState = role === "sender" ? record.senderState : record.receiverState;
  const myPrivateEntries = projectPrivateEntriesForAuthor(record, viewerUserId);

  // Critical privacy rule: if no shared interest/contact interaction exists and the
  // viewing participant has never saved, hidden, or commented privately, return null so
  // the viewer cannot infer that the other participant privately saved or hid them!
  const isPrivateRecord = record.recordKind === "PRIVATE_PROFILE";
  const isUnlinkedRecord = record.recordKind === "UNLINKED_TARGET_STATE";
  const hasSharedInteraction =
    !isPrivateRecord &&
    !isUnlinkedRecord &&
    record.orientationInitialized &&
    (record.interestState !== "NONE" || record.contacted || record.contactEnabled);
  const hasViewerOwnPrivateActivity =
    isPrivateRecord ||
    myState.saved ||
    myState.hidden ||
    (isUnlinkedRecord && record.contacted) ||
    myPrivateEntries.length > 0;

  if (!hasSharedInteraction && !hasViewerOwnPrivateActivity) {
    return null;
  }

  return {
    allianceId: record.allianceId,
    recordKind: record.recordKind ?? "PAIR_ALLIANCE",
    unitId: record.unitId,
    orientationInitialized: record.orientationInitialized,
    role,
    interestState: isUnlinkedRecord ? "NONE" : record.interestState,
    contactEnabled: record.contactEnabled,
    contactEnabledAt: record.contactEnabledAt,
    contacted: record.contacted,
    contactedAt: record.contactedAt,
    interestSentAt: record.interestSentAt,
    interestAcceptedAt: record.interestAcceptedAt,
    interestCancelledAt: record.interestCancelledAt,
    mySaved: myState.saved,
    mySavedAt: myState.savedAt,
    myHidden: myState.hidden,
    myHiddenAt: myState.hiddenAt,
    sharedEvents: isPrivateRecord || isUnlinkedRecord ? [] : projectSharedEvents(record),
    myPrivateEntries,
    updatedAt: record.updatedAt,
  };
}

export function normalizeLoadedAllianceRecord(
  docId: string,
  raw: Partial<AllianceRecord>
): AllianceRecord {
  const fallbackIso = raw.createdAt || raw.updatedAt || "1970-01-01T00:00:00.000Z";
  const recordKind =
    raw.recordKind === "PRIVATE_PROFILE"
      ? "PRIVATE_PROFILE"
      : raw.recordKind === "UNLINKED_TARGET_STATE"
        ? "UNLINKED_TARGET_STATE"
        : "PAIR_ALLIANCE";

  const pIds: string[] =
    recordKind === "PRIVATE_PROFILE"
      ? Array.from(
          new Set(
            (Array.isArray(raw.participantProfileIds) && raw.participantProfileIds.length > 0
              ? raw.participantProfileIds
              : [raw.senderProfileId || ""]
            ).filter(Boolean)
          )
        )
      : recordKind === "UNLINKED_TARGET_STATE"
        ? Array.from(
            new Set(
              (Array.isArray(raw.participantProfileIds) && raw.participantProfileIds.length > 0
                ? raw.participantProfileIds
                : [raw.senderProfileId || "", raw.receiverProfileId || ""]
              ).filter(Boolean)
            )
          )
        : Array.isArray(raw.participantProfileIds) && raw.participantProfileIds.length === 2
          ? canonicalizeProfilePair(raw.participantProfileIds[0], raw.participantProfileIds[1])
          : canonicalizeProfilePair(raw.senderProfileId || "", raw.receiverProfileId || "");

  const senderState = raw.senderState ?? {
    userId: raw.senderId || "",
    profileId: raw.senderProfileId || "",
    saved: recordKind === "PRIVATE_PROFILE",
    savedAt: recordKind === "PRIVATE_PROFILE" ? fallbackIso : null,
    hidden: false,
    hiddenAt: null,
  };
  const receiverState = raw.receiverState ?? {
    userId:
      recordKind === "PRIVATE_PROFILE" || recordKind === "UNLINKED_TARGET_STATE"
        ? ""
        : raw.receiverId || "",
    profileId: recordKind === "PRIVATE_PROFILE" ? "" : raw.receiverProfileId || "",
    saved: false,
    savedAt: null,
    hidden: false,
    hiddenAt: null,
  };

  return {
    allianceId: raw.allianceId || docId,
    recordKind,
    unitId: raw.unitId || "",
    pairKey:
      raw.pairKey ||
      (recordKind === "PRIVATE_PROFILE"
        ? `private::${raw.senderProfileId || pIds[0] || ""}`
        : recordKind === "UNLINKED_TARGET_STATE"
          ? `unlinked::${raw.senderId || ""}::${raw.receiverProfileId || pIds[1] || ""}`
          : buildAlliancePairKey(pIds[0] || "", pIds[1] || "")),
    participantProfileIds: pIds,
    participantUserIds:
      recordKind === "PRIVATE_PROFILE" || recordKind === "UNLINKED_TARGET_STATE"
        ? raw.senderId
          ? [raw.senderId]
          : []
        : Array.isArray(raw.participantUserIds)
          ? Array.from(new Set(raw.participantUserIds.filter(Boolean)))
          : Array.from(new Set([raw.senderId || "", raw.receiverId || ""].filter(Boolean))),
    orientationInitialized:
      recordKind === "PRIVATE_PROFILE" || recordKind === "UNLINKED_TARGET_STATE"
        ? false
        : Boolean(raw.orientationInitialized),
    senderId: raw.senderId || "",
    receiverId:
      recordKind === "PRIVATE_PROFILE" || recordKind === "UNLINKED_TARGET_STATE"
        ? ""
        : raw.receiverId || "",
    senderProfileId: raw.senderProfileId || "",
    receiverProfileId: recordKind === "PRIVATE_PROFILE" ? "" : raw.receiverProfileId || "",
    interestState:
      recordKind === "UNLINKED_TARGET_STATE" || recordKind === "PRIVATE_PROFILE"
        ? "NONE"
        : raw.interestState === "SENT" ||
            raw.interestState === "ACCEPTED" ||
            raw.interestState === "CANCELLED"
          ? raw.interestState
          : "NONE",
    contactEnabled: Boolean(raw.contactEnabled),
    contactEnabledAt: raw.contactEnabledAt ?? null,
    contacted: Boolean(raw.contacted),
    contactedAt: raw.contactedAt ?? null,
    contactedByUserId: raw.contactedByUserId ?? null,
    contactedByProfileId: raw.contactedByProfileId ?? null,
    interestSentAt: raw.interestSentAt ?? null,
    interestAcceptedAt: raw.interestAcceptedAt ?? null,
    interestCancelledAt: raw.interestCancelledAt ?? null,
    senderState: {
      userId: senderState.userId || raw.senderId || "",
      profileId: senderState.profileId || raw.senderProfileId || "",
      saved: Boolean(senderState.saved),
      savedAt: senderState.savedAt ?? null,
      hidden: Boolean(senderState.hidden),
      hiddenAt: senderState.hiddenAt ?? null,
    },
    receiverState: {
      userId: receiverState.userId || raw.receiverId || "",
      profileId: receiverState.profileId || raw.receiverProfileId || "",
      saved: Boolean(receiverState.saved),
      savedAt: receiverState.savedAt ?? null,
      hidden: Boolean(receiverState.hidden),
      hiddenAt: receiverState.hiddenAt ?? null,
    },
    sharedEvents: Array.isArray(raw.sharedEvents) ? raw.sharedEvents : [],
    privateEntries: Array.isArray(raw.privateEntries) ? raw.privateEntries : [],
    createdAt: fallbackIso,
    updatedAt: raw.updatedAt || fallbackIso,
  };
}
