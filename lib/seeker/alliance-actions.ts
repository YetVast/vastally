import { isPrivateProfileAlliance, isUnlinkedTargetAlliance } from "@/lib/db/alliance-helpers";
import { HttpError } from "@/lib/errors";
import { generatePrefixedId } from "@/lib/utils/uuid";
import type {
  AllianceActionType,
  AllianceEventType,
  AllianceParticipantState,
  AllianceRecord,
  AllianceTimelineEntry,
} from "@/types/alliance";

type Role = "sender" | "receiver";

export interface AllianceActionInput {
  action: AllianceActionType;
  userId: string;
  actor: { profileId: string; fullName: string };
  target: { fullName: string; hasContactDetails: boolean };
  nowIso: string;
}

export function makeTimelineEntry(params: {
  authorId: string;
  authorProfileId: string | null;
  visibility: "SHARED" | "PRIVATE";
  eventType: AllianceEventType;
  message: string;
  nowIso: string;
}): AllianceTimelineEntry {
  const { nowIso, ...entry } = params;
  return {
    entryId: generatePrefixedId(params.visibility === "SHARED" ? "evt" : "note"),
    ...entry,
    createdAt: nowIso,
  };
}

/** Saved and hidden: visible to nobody but the person who chose it. */
const PERSONAL_ACTIONS = {
  SAVE: {
    change: (nowIso: string) => ({ saved: true, savedAt: nowIso }),
    isDone: (state: AllianceParticipantState) => state.saved,
    eventType: "PROFILE_SAVED",
    message: "Saved this profile.",
  },
  UNSAVE: {
    change: () => ({ saved: false, savedAt: null }),
    isDone: (state: AllianceParticipantState) => !state.saved,
    eventType: "PROFILE_UNSAVED",
    message: "Removed this profile from Saved Profiles.",
  },
  HIDE: {
    change: (nowIso: string) => ({ hidden: true, hiddenAt: nowIso }),
    isDone: (state: AllianceParticipantState) => state.hidden,
    eventType: "PROFILE_HIDDEN",
    message: "Hid this profile from your match lists.",
  },
  UNHIDE: {
    change: () => ({ hidden: false, hiddenAt: null }),
    isDone: (state: AllianceParticipantState) => !state.hidden,
    eventType: "PROFILE_UNHIDDEN",
    message: "Restored this profile to your match lists.",
  },
} as const;

function changeOwnState(
  record: AllianceRecord,
  role: Role,
  change: Partial<AllianceParticipantState>
): AllianceRecord {
  return role === "sender"
    ? { ...record, senderState: { ...record.senderState, ...change } }
    : { ...record, receiverState: { ...record.receiverState, ...change } };
}

export function findParticipantRole(
  record: AllianceRecord,
  userId: string,
  profileId: string
): Role {
  if (isPrivateProfileAlliance(record) || isUnlinkedTargetAlliance(record)) {
    if (record.senderId === userId) return "sender";
  } else if (record.senderId === userId && record.senderProfileId === profileId) {
    return "sender";
  } else if (record.receiverId === userId && record.receiverProfileId === profileId) {
    return "receiver";
  }
  throw new HttpError(
    403,
    "Forbidden: You do not participate in this Alliance with the specified profile.",
    "ALLIANCE_PARTICIPANT_MISMATCH"
  );
}

/** Whoever sends the first interest becomes the sender for good; private states move along. */
function swapSides(record: AllianceRecord): AllianceRecord {
  return {
    ...record,
    senderId: record.receiverId,
    receiverId: record.senderId,
    senderProfileId: record.receiverProfileId,
    receiverProfileId: record.senderProfileId,
    senderState: record.receiverState,
    receiverState: record.senderState,
  };
}

/**
 * The rules of interest, contact, saving and hiding. Returns the changed record, or the very same
 * one when the action was done before, so that repeating a request is harmless.
 */
export function applyAllianceAction(
  record: AllianceRecord,
  input: AllianceActionInput
): AllianceRecord {
  const { action, userId, actor, target, nowIso } = input;
  const role = findParticipantRole(record, userId, actor.profileId);
  const conflict = (message: string, code: string) => new HttpError(409, message, code);
  const entry = (
    visibility: AllianceTimelineEntry["visibility"],
    eventType: AllianceEventType,
    message: string
  ) =>
    makeTimelineEntry({
      authorId: userId,
      authorProfileId: actor.profileId,
      visibility,
      eventType,
      message,
      nowIso,
    });
  const withPrivateEntry = (next: AllianceRecord, type: AllianceEventType, message: string) => ({
    ...next,
    privateEntries: [...next.privateEntries, entry("PRIVATE", type, message)],
    updatedAt: nowIso,
  });
  const withSharedEvent = (next: AllianceRecord, type: AllianceEventType, message: string) => ({
    ...next,
    sharedEvents: [...next.sharedEvents, entry("SHARED", type, message)],
    updatedAt: nowIso,
  });
  const contactedNow = {
    contacted: true,
    contactedAt: nowIso,
    contactedByUserId: userId,
    contactedByProfileId: actor.profileId,
  };

  if (
    action === "SAVE" ||
    action === "UNSAVE" ||
    action === "HIDE" ||
    action === "UNHIDE"
  ) {
    const rule = PERSONAL_ACTIONS[action];
    const state = role === "sender" ? record.senderState : record.receiverState;
    if (rule.isDone(state)) return record;
    const change: Partial<AllianceParticipantState> = rule.change(nowIso);
    // A private profile is only ever listed among the saved ones, so unhiding brings it back there.
    if (action === "UNHIDE" && isPrivateProfileAlliance(record) && !state.saved) {
      Object.assign(change, { saved: true, savedAt: nowIso });
    }
    return withPrivateEntry(changeOwnState(record, role, change), rule.eventType, rule.message);
  }

  if (isUnlinkedTargetAlliance(record)) {
    if (action !== "CONTACT") {
      throw conflict(
        "This candidate profile is not linked to a verified active Seeker account and cannot receive or send interests.",
        "TARGET_ACCOUNT_UNLINKED"
      );
    }
    if (record.contacted) return record;
    if (!target.hasContactDetails) {
      throw conflict(
        "No contact information is available for this profile.",
        "NO_CONTACT_INFO_AVAILABLE"
      );
    }
    // Nobody from this family could agree, so the bureau decides whether to share the details.
    return withPrivateEntry(
      { ...record, ...contactedNow },
      "CONTACTED",
      `Asked the bureau for the contact details of ${target.fullName}.`
    );
  }

  switch (action) {
    case "SEND_INTEREST": {
      const oriented =
        role === "receiver" && !record.orientationInitialized ? swapSides(record) : record;
      const isSender = role === "sender" || oriented !== record;
      if (record.interestState === "ACCEPTED") {
        throw conflict(
          "Interest has already been accepted for this pair.",
          "INTEREST_ALREADY_ACCEPTED"
        );
      }
      if (record.interestState === "SENT") {
        if (isSender) return record;
        throw conflict(
          "Interest was already received from this profile. Accept it instead.",
          "INTEREST_ALREADY_RECEIVED"
        );
      }
      if (!isSender) {
        throw conflict(
          "Cannot re-initiate interest from the receiving side of an existing relationship.",
          "ORIENTATION_LOCKED"
        );
      }
      return withSharedEvent(
        {
          ...oriented,
          orientationInitialized: true,
          interestState: "SENT",
          interestSentAt: nowIso,
        },
        "INTEREST_SENT",
        `${actor.fullName} sent interest to ${target.fullName}.`
      );
    }
    case "ACCEPT_INTEREST":
      if (role !== "receiver") {
        throw new HttpError(
          403,
          "Only the receiving participant can accept interest.",
          "ACCEPT_RECEIVER_ONLY"
        );
      }
      if (record.interestState === "ACCEPTED") return record;
      if (record.interestState !== "SENT") {
        throw conflict("There is no pending interest to accept.", "NO_PENDING_INTEREST");
      }
      return withSharedEvent(
        {
          ...record,
          interestState: "ACCEPTED",
          interestAcceptedAt: nowIso,
          contactEnabled: true,
          contactEnabledAt: record.contactEnabledAt || nowIso,
        },
        "INTEREST_ACCEPTED",
        `${actor.fullName} accepted interest from ${target.fullName}. Contact is now enabled.`
      );
    case "CANCEL_INTEREST":
      if (role !== "sender") {
        throw new HttpError(
          403,
          "Only the initiating sender can cancel pending interest.",
          "CANCEL_SENDER_ONLY"
        );
      }
      if (record.interestState === "CANCELLED") return record;
      if (record.interestState !== "SENT") {
        throw conflict(
          "Only pending sent interest can be cancelled.",
          "CANNOT_CANCEL_INTEREST"
        );
      }
      return withSharedEvent(
        { ...record, interestState: "CANCELLED", interestCancelledAt: nowIso },
        "INTEREST_CANCELLED",
        `${actor.fullName} cancelled the pending interest.`
      );
    case "CONTACT":
      if (record.contacted) return record;
      if (!record.contactEnabled && record.interestState !== "ACCEPTED") {
        throw conflict(
          "Contact is enabled once interest has been accepted.",
          "CONTACT_NOT_ENABLED"
        );
      }
      return withSharedEvent(
        withSharedEvent(
          {
            ...record,
            ...contactedNow,
            contactEnabled: true,
            contactEnabledAt: record.contactEnabledAt || nowIso,
          },
          "CONTACT_INITIATED",
          `${actor.fullName} initiated contact with ${target.fullName}.`
        ),
        "CONTACTED",
        "Status updated to Contacted."
      );
  }
}

/**
 * Adds entries that only `userId` can read, and puts the profile among their saved ones when it
 * is not there yet.
 */
export function addPrivateEntries(
  record: AllianceRecord,
  params: {
    userId: string;
    entries: AllianceTimelineEntry[];
    savedMessage: string;
    nowIso: string;
  }
): { alliance: AllianceRecord; autoSaved: boolean } {
  const { userId, nowIso } = params;
  const role: Role = record.senderId === userId ? "sender" : "receiver";
  const isSender = role === "sender";
  const authorProfileId = (isSender ? record.senderProfileId : record.receiverProfileId) ?? null;
  const state = isSender ? record.senderState : record.receiverState;
  const autoSaved = !state.saved;
  if (!autoSaved && params.entries.length === 0) return { alliance: record, autoSaved };

  const entries = params.entries.map(
    (item): AllianceTimelineEntry => ({ ...item, authorProfileId })
  );
  if (autoSaved) {
    entries.unshift(
      makeTimelineEntry({
        authorId: userId,
        authorProfileId,
        visibility: "PRIVATE",
        eventType: "PROFILE_SAVED",
        message: params.savedMessage,
        nowIso,
      })
    );
  }
  const saved = autoSaved ? { saved: true, savedAt: nowIso } : {};
  return {
    alliance: {
      ...changeOwnState(record, role, saved),
      privateEntries: [...record.privateEntries, ...entries],
      updatedAt: nowIso,
    },
    autoSaved,
  };
}
