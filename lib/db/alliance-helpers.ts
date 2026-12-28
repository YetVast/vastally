import crypto from "crypto";
import { maskIp } from "@/lib/utils/client-ip";
import type {
  AllianceParticipantState,
  AllianceRecord,
  AllianceRecordKind,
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

/** Record ids are derived from who and what they connect, so nobody can create one twice. */
function deriveId(prefix: string, ...parts: string[]): string {
  const source = parts.map((part) => part.trim()).join("\0");
  return `${prefix}_${crypto.createHash("sha256").update(source).digest("hex").slice(0, 32)}`;
}

/** The shared record of two candidates; A to B and B to A give the same id. */
export function buildDeterministicAllianceId(
  unitId: string,
  profileIdA: string,
  profileIdB: string
): string {
  return deriveId("al", unitId, ...canonicalizeProfilePair(profileIdA, profileIdB));
}

/** An author's own state (saved, hidden, notes) on a private profile they made. */
export function buildPrivateProfileAllianceId(
  unitId: string,
  authorUserId: string,
  profileId: string
): string {
  return deriveId("priv", "private", unitId, authorUserId, profileId);
}

/** One viewer's state on a candidate that no account holder is linked to. */
export function buildUnlinkedTargetAllianceId(
  unitId: string,
  viewerUserId: string,
  targetProfileId: string
): string {
  return deriveId("unl", "unlinked", unitId, viewerUserId, targetProfileId);
}

type WithKind = Pick<AllianceRecord, "recordKind">;

export function isPrivateProfileAlliance(record: WithKind | null | undefined): boolean {
  return record?.recordKind === "PRIVATE_PROFILE";
}

export function isUnlinkedTargetAlliance(record: WithKind | null | undefined): boolean {
  return record?.recordKind === "UNLINKED_TARGET_STATE";
}

/** Private and unlinked records belong to one person only, who is stored as the sender. */
function hasSingleOwner(record: WithKind): boolean {
  return isPrivateProfileAlliance(record) || isUnlinkedTargetAlliance(record);
}

export function getViewerRoleInAlliance(
  record: Pick<AllianceRecord, "senderId" | "receiverId" | "recordKind">,
  viewerUserId: string
): "sender" | "receiver" | null {
  if (record.senderId === viewerUserId) return "sender";
  return !hasSingleOwner(record) && record.receiverId === viewerUserId ? "receiver" : null;
}

export function isUserParticipantInAlliance(
  record: Pick<AllianceRecord, "senderId" | "receiverId" | "recordKind">,
  userId: string
): boolean {
  return getViewerRoleInAlliance(record, userId) !== null;
}

const oldestFirst = (a: AllianceTimelineEntry, b: AllianceTimelineEntry) =>
  Date.parse(a.createdAt) - Date.parse(b.createdAt);

function projectSharedEvents(record: AllianceRecord): AllianceTimelineEntry[] {
  return record.sharedEvents.filter((entry) => entry.visibility === "SHARED").sort(oldestFirst);
}

/** Older notes were stored with the whole internet address of the visitor who wrote them. */
function maskVisitor(entry: AllianceTimelineEntry): AllianceTimelineEntry {
  const { deviceMetadata } = entry;
  if (!deviceMetadata?.observedIpAddress) return entry;
  const observedIpAddress = maskIp(deviceMetadata.observedIpAddress);
  return { ...entry, deviceMetadata: { ...deviceMetadata, observedIpAddress } };
}

/** Only the entries the viewer wrote; never somebody else's private notes. */
export function projectPrivateEntriesForAuthor(
  record: Pick<AllianceRecord, "privateEntries">,
  viewerUserId: string
): AllianceTimelineEntry[] {
  return record.privateEntries
    .filter((entry) => entry.visibility === "PRIVATE" && entry.authorId === viewerUserId)
    .map(maskVisitor)
    .sort(oldestFirst);
}

/**
 * What one participant may see of a record. The other side's saved and hidden flags and private
 * notes are never part of it.
 */
export function projectAllianceForParticipant(
  record: AllianceRecord,
  viewerUserId: string
): AllianceViewerDto | null {
  const role = getViewerRoleInAlliance(record, viewerUserId);
  if (!role) return null;
  const myState = role === "sender" ? record.senderState : record.receiverState;
  return {
    allianceId: record.allianceId,
    recordKind: record.recordKind ?? "PAIR_ALLIANCE",
    unitId: record.unitId,
    orientationInitialized: record.orientationInitialized,
    role,
    interestState: record.interestState,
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
    sharedEvents: hasSingleOwner(record) ? [] : projectSharedEvents(record),
    myPrivateEntries: projectPrivateEntriesForAuthor(record, viewerUserId),
    updatedAt: record.updatedAt,
  };
}

/**
 * Like {@link projectAllianceForParticipant}, but `null` when the record exists only because the
 * OTHER side privately saved or hid this profile. Returning it would give that away.
 */
export function toAllianceViewerDto(
  record: AllianceRecord,
  viewerUserId: string,
  viewerProfileId?: string | null
): AllianceViewerDto | null {
  const dto = projectAllianceForParticipant(record, viewerUserId);
  if (!dto) return null;
  if (viewerProfileId && !isUnlinkedTargetAlliance(record)) {
    const ownProfileId = dto.role === "sender" ? record.senderProfileId : record.receiverProfileId;
    if (ownProfileId !== viewerProfileId) return null;
  }
  const hasSharedInteraction =
    record.orientationInitialized &&
    (record.interestState !== "NONE" || record.contacted || record.contactEnabled);
  const hasOwnActivity =
    isPrivateProfileAlliance(record) ||
    dto.mySaved ||
    dto.myHidden ||
    (isUnlinkedTargetAlliance(record) && record.contacted) ||
    dto.myPrivateEntries.length > 0;
  return hasSharedInteraction || hasOwnActivity ? dto : null;
}

function normalizeState(
  raw: Partial<AllianceParticipantState> | undefined,
  userId: string,
  profileId: string
): AllianceParticipantState {
  return {
    userId: raw?.userId || userId,
    profileId: raw?.profileId || profileId,
    saved: Boolean(raw?.saved),
    savedAt: raw?.savedAt ?? null,
    hidden: Boolean(raw?.hidden),
    hiddenAt: raw?.hiddenAt ?? null,
  };
}

const INTEREST_STATES: AllianceRecord["interestState"][] = ["SENT", "ACCEPTED", "CANCELLED"];

/** Fills in whatever an older or partly written record lacks. */
export function normalizeLoadedAllianceRecord(
  docId: string,
  raw: Partial<AllianceRecord>
): AllianceRecord {
  const createdAt = raw.createdAt || raw.updatedAt || "1970-01-01T00:00:00.000Z";
  const recordKind: AllianceRecordKind =
    raw.recordKind === "PRIVATE_PROFILE" || raw.recordKind === "UNLINKED_TARGET_STATE"
      ? raw.recordKind
      : "PAIR_ALLIANCE";
  const isPrivate = recordKind === "PRIVATE_PROFILE";
  const isPair = recordKind === "PAIR_ALLIANCE";

  const senderId = raw.senderId || "";
  const receiverId = isPair ? raw.receiverId || "" : "";
  const senderProfileId = raw.senderProfileId || "";
  const receiverProfileId = isPrivate ? "" : raw.receiverProfileId || "";
  const known = raw.participantProfileIds?.length
    ? raw.participantProfileIds
    : [senderProfileId, receiverProfileId];
  const participantProfileIds = isPair
    ? canonicalizeProfilePair(known[0] || "", known[1] || "")
    : [...new Set(known.filter(Boolean))];

  return {
    allianceId: raw.allianceId || docId,
    recordKind,
    unitId: raw.unitId || "",
    pairKey:
      raw.pairKey ||
      (isPrivate
        ? `private::${senderProfileId}`
        : isPair
          ? participantProfileIds.join("::")
          : `unlinked::${senderId}::${receiverProfileId}`),
    participantProfileIds,
    participantUserIds: [
      ...new Set(
        (isPair && raw.participantUserIds ? raw.participantUserIds : [senderId, receiverId]).filter(
          Boolean
        )
      ),
    ],
    orientationInitialized: isPair && Boolean(raw.orientationInitialized),
    senderId,
    receiverId,
    senderProfileId,
    receiverProfileId,
    interestState:
      INTEREST_STATES.find((state) => isPair && state === raw.interestState) ?? "NONE",
    contactEnabled: Boolean(raw.contactEnabled),
    contactEnabledAt: raw.contactEnabledAt ?? null,
    contacted: Boolean(raw.contacted),
    contactedAt: raw.contactedAt ?? null,
    contactedByUserId: raw.contactedByUserId ?? null,
    contactedByProfileId: raw.contactedByProfileId ?? null,
    interestSentAt: raw.interestSentAt ?? null,
    interestAcceptedAt: raw.interestAcceptedAt ?? null,
    interestCancelledAt: raw.interestCancelledAt ?? null,
    // A private profile counts as saved by its author until they remove it.
    senderState: normalizeState(
      raw.senderState ?? { saved: isPrivate, savedAt: isPrivate ? createdAt : null },
      senderId,
      senderProfileId
    ),
    receiverState: normalizeState(raw.receiverState, receiverId, receiverProfileId),
    sharedEvents: raw.sharedEvents ?? [],
    privateEntries: raw.privateEntries ?? [],
    createdAt,
    updatedAt: raw.updatedAt || createdAt,
  };
}

/** A record with nothing in it yet, ready for its first change. */
export function newAllianceRecord(
  parties: Pick<AllianceRecord, "allianceId" | "unitId" | "senderId" | "senderProfileId"> &
    Partial<Pick<AllianceRecord, "recordKind" | "receiverId" | "receiverProfileId">>,
  nowIso: string
): AllianceRecord {
  return normalizeLoadedAllianceRecord(parties.allianceId, {
    ...parties,
    createdAt: nowIso,
    updatedAt: nowIso,
  });
}
