import {
  Bookmark,
  BookmarkCheck,
  Check,
  Clock,
  Eye,
  EyeOff,
  Heart,
  Pencil,
  PhoneCall,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { getContactState } from "@/lib/seeker/match-actions";
import type {
  AllianceActionType,
  MatchListItemDto,
  MatchSectionTab,
} from "@/types/alliance";
import styles from "./MatchesClient.module.css";

const LOOKS = {
  primary: styles.actionBtnPrimary,
  secondary: styles.actionBtnSecondary,
  success: styles.actionBtnSuccess,
  danger: styles.actionBtnDanger,
  quiet: styles.actionBtnQuiet,
};
interface ActionButtonProps {
  icon: LucideIcon;
  label: string;
  /** What the button does, when its label only says how things are. */
  description?: string;
  look: keyof typeof LOOKS;
  disabled: boolean;
  onClick: () => void;
  testId?: string;
}

function ActionButton({
  icon: Icon,
  label,
  description,
  look,
  disabled,
  onClick,
  testId,
}: ActionButtonProps) {
  return (
    <button
      type="button"
      className={LOOKS[look]}
      data-main={look !== "quiet" || undefined}
      aria-label={description}
      disabled={disabled}
      onClick={onClick}
      data-testid={testId}
    >
      <Icon size={15} aria-hidden="true" />
      {label}
    </button>
  );
}

interface MatchActionsProps {
  item: MatchListItemDto;
  tab: MatchSectionTab;
  /** The profile window has its own Contact button, so there these leave it out. */
  place: "card" | "window";
  disabled: boolean;
  onAction: (action: AllianceActionType) => void;
  onEditPrivate: () => void;
}

/** The buttons a member can use on a candidate, depending on what happened between them so far. */
export function MatchActions({
  item,
  tab,
  place,
  disabled,
  onAction,
  onEditPrivate,
}: MatchActionsProps) {
  const { profile, alliance } = item;
  const isCard = place === "card";
  const isLinked = Boolean(profile.hasLinkedAccount);
  const isHidden = Boolean(alliance?.myHidden) || (isCard && tab === "hidden");
  const interest = alliance?.interestState ?? "NONE";
  const button = (
    action: AllianceActionType,
    icon: LucideIcon,
    label: string,
    look: keyof typeof LOOKS,
    { testId, description }: { testId?: string; description?: string } = {}
  ) => (
    <ActionButton
      key={action}
      icon={icon}
      label={label}
      description={description}
      look={look}
      disabled={disabled}
      onClick={() => onAction(action)}
      testId={testId}
    />
  );
  const hide = (testId?: string) =>
    button("HIDE", EyeOff, "Hide", "quiet", { testId });
  const unhide = (look: "primary" | "secondary") =>
    button("UNHIDE", Eye, "Unhide", look, { testId: "unhide-profile-btn" });

  if (item.isPrivateProfile || profile.isPrivateProfile) {
    return (
      <>
        <ActionButton
          icon={Pencil}
          label="Edit"
          look="primary"
          disabled={disabled}
          onClick={onEditPrivate}
          testId="saved-edit-btn"
        />
        {isHidden ? unhide("secondary") : hide("private-hide-btn")}
      </>
    );
  }

  const save = alliance?.mySaved
    ? button("UNSAVE", BookmarkCheck, "Saved", "quiet", { description: "Remove from Saved" })
    : button("SAVE", Bookmark, "Save", "quiet");
  const contact = (look: "primary" | "secondary" = "primary") => {
    const state = getContactState(profile, alliance);
    if (state === "available") {
      return button("CONTACT", PhoneCall, isLinked ? "Contact" : "Ask for Contact", look);
    }
    if (state === "unavailable") return null;
    const Icon = state === "contacted" ? PhoneCall : Clock;
    return (
      <span
        className={styles.contactedStatusBadge}
        data-main
        data-testid="contacted-status-badge"
      >
        <Icon size={14} aria-hidden="true" />
        {state === "contacted" ? "Contacted" : "Waiting for the Bureau"}
      </span>
    );
  };
  const sendInterest =
    isLinked &&
    (interest === "NONE" || interest === "CANCELLED") &&
    button("SEND_INTEREST", Heart, "Send Interest", "primary");
  const cancelInterest =
    interest === "SENT" && button("CANCEL_INTEREST", XCircle, "Cancel Interest", "danger");
  const acceptInterest = button("ACCEPT_INTEREST", Check, "Accept Interest", "success");

  if (!isCard) {
    return (
      <>
        {!isHidden && sendInterest}
        {!isHidden && isLinked && interest === "SENT" && (
          <>{alliance?.role === "receiver" ? acceptInterest : cancelInterest}</>
        )}
        {save}
        {isHidden ? unhide("primary") : hide()}
      </>
    );
  }
  if (isHidden) {
    return (
      <>
        {unhide("primary")}
        {contact("secondary")}
      </>
    );
  }
  if (tab === "received") {
    return (
      <>
        {interest === "ACCEPTED" ? (
          <span className={styles.acceptedHintBadge}>
            <Check size={13} aria-hidden="true" />
            Accepted
          </span>
        ) : (
          acceptInterest
        )}
        {contact()}
        {save}
        {hide()}
      </>
    );
  }
  if (tab === "sent") {
    return (
      <>
        {cancelInterest}
        {save}
        {contact()}
      </>
    );
  }
  return (
    <>
      {isLinked ? sendInterest : contact()}
      {save}
      {hide()}
    </>
  );
}
