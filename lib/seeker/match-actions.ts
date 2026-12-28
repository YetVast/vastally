import type {
  AllianceActionType,
  AllianceViewerDto,
  CandidateProfileCardDto,
} from "@/types/alliance";

/**
 * - `available`: the member can ask for the contact details now.
 * - `requested`: the bureau has been asked and has not answered yet.
 * - `contacted`: the contact details have been opened.
 */
export type ContactState = "unavailable" | "available" | "requested" | "contacted";

export function getContactState(
  profile: CandidateProfileCardDto,
  alliance: AllianceViewerDto | null | undefined
): ContactState {
  if (profile.isPrivateProfile) return "unavailable";
  const isShared = alliance?.contactEnabled || alliance?.interestState === "ACCEPTED";
  if (alliance?.contacted) return isShared ? "contacted" : "requested";
  const canAsk = profile.hasLinkedAccount ? isShared : profile.hasAvailableContactInfo;
  return canAsk ? "available" : "unavailable";
}

export interface ActionTexts {
  title: string;
  question: string;
  confirmLabel: string;
  /** Shown while the server works on it. */
  progress: string;
  done: string;
  isDestructive?: boolean;
}

/** Everything the screens say about one action, before, during and after it. */
export function describeMatchAction(
  action: AllianceActionType,
  profile: CandidateProfileCardDto
): ActionTexts {
  const name = profile.fullName;
  const isPrivate = Boolean(profile.isPrivateProfile);
  switch (action) {
    case "HIDE":
      return {
        title: "Hide Profile?",
        question: isPrivate
          ? "This private profile will be moved from your Saved Profiles to Hidden Profiles. Its PRIVATE status, ownership, and data remain untouched."
          : "This profile will be removed from your Open Profiles and moved to Hidden Profiles. You can restore it later.",
        confirmLabel: "Hide Profile",
        progress: "Hiding profile...",
        done: `${name} moved to Hidden Profiles.`,
        isDestructive: true,
      };
    case "UNHIDE":
      return {
        title: "Unhide Profile?",
        question: isPrivate
          ? `Restore "${name}" from Hidden Profiles back to your Saved Profiles?`
          : `Restore ${name} from Hidden Profiles? The profile will reappear in Open Profiles if it still satisfies matching eligibility.`,
        confirmLabel: "Unhide Profile",
        progress: "Restoring profile...",
        done: `${name} restored from Hidden Profiles.`,
      };
    case "SAVE":
      return {
        title: "Save Profile?",
        question: `Add ${name} to your private Saved Profiles list? Only you can see your saved list.`,
        confirmLabel: "Save Profile",
        progress: "Saving profile...",
        done: `${name} saved privately to Saved Profiles.`,
      };
    case "UNSAVE":
      return {
        title: "Remove from Saved?",
        question: `Remove ${name} from your Saved Profiles list? You can save this profile again later.`,
        confirmLabel: "Remove from Saved",
        progress: "Removing from saved...",
        done: `${name} removed from Saved Profiles.`,
        isDestructive: true,
      };
    case "SEND_INTEREST":
      return {
        title: "Send Interest?",
        question: `Send an interest request to ${name}? Their account will be able to review and respond to your interest.`,
        confirmLabel: "Send Interest",
        progress: "Sending interest...",
        done: `Interest sent to ${name}.`,
      };
    case "ACCEPT_INTEREST":
      return {
        title: "Accept Interest?",
        question: `Accept the interest from ${name}? Authorized contact details will become enabled for both participants.`,
        confirmLabel: "Accept Interest",
        progress: "Accepting interest...",
        done: `Interest accepted for ${name}. Contact details are now enabled.`,
      };
    case "CANCEL_INTEREST":
      return {
        title: "Cancel Interest?",
        question: `Cancel your pending interest sent to ${name}?`,
        confirmLabel: "Cancel Interest",
        progress: "Cancelling interest...",
        done: `Pending interest cancelled for ${name}.`,
        isDestructive: true,
      };
    case "CONTACT":
      return profile.hasLinkedAccount
        ? {
            title: "Contact Profile?",
            question: `Record contact with ${name} and unlock their authorized contact details inside this Profile View?`,
            confirmLabel: "Contact",
            progress: "Sending contact request...",
            done: `Contact recorded for ${name}. Authorized contact details are unlocked.`,
          }
        : {
            title: "Ask for Contact Details?",
            question: `The family of ${name} has no account here, so the bureau decides whether to share their contact details with you. Send your request to the bureau?`,
            confirmLabel: "Send Request",
            progress: "Sending contact request...",
            done: `The bureau has been asked for the contact details of ${name}. They will appear in this profile once the bureau shares them.`,
          };
  }
}
