"use client";

import { useEffect, useRef, useState } from "react";
import {
  BadgeCheck,
  BriefcaseBusiness,
  ChevronRight,
  GraduationCap,
  Lock,
  MapPin,
  NotebookPen,
  PhoneCall,
  Share2,
  ShieldCheck,
  Star,
  UserRound,
  UserX,
  X,
  type LucideIcon,
} from "lucide-react";
import { useNotification } from "@/components/ui/NotificationToast";
import { getAge, listKeyFacts, type KeyFact } from "@/lib/seeker/key-facts";
import type { ContactState } from "@/lib/seeker/match-actions";
import {
  buildProfileShareMessage,
  buildProfileShareMetadata,
  buildShareProfileUrl,
  copyShareTextToClipboard,
  invokeNativeProfileShare,
  type ShareUnitContext,
} from "@/lib/seeker/share";
import { formatProfileStatusLabel, normalizeProfileStatus } from "@/lib/seeker/status";
import { useResetOnChange } from "@/lib/ui/useResetOnChange";
import type { CandidateProfileCardDto } from "@/types/alliance";
import { DefaultProfileImage } from "./DefaultProfileImage";
import { AllDetails, ContactDetails, DisclosureButton } from "./ProfileDetails";
import { ProfilePhotos } from "./ProfilePhotos";
import { ShareProfileModal } from "./ShareProfileModal";
import styles from "./SeekerProfileView.module.css";

export interface SeekerProfileViewProps {
  profile: CandidateProfileCardDto;
  /**
   * A card in a list, or everything about the candidate: in a window, where it scrolls by itself,
   * or as a page, which is as long as it needs to be.
   */
  variant?: "card" | "modal" | "page";
  isPrimary?: boolean;
  /** Only the row with the name, as in the Contacted section. */
  titleOnly?: boolean;
  /** Opens the profile window; a click anywhere on a card does this. */
  onNameClick?: (profile: CandidateProfileCardDto) => void;
  onClose?: () => void;
  /** Buttons such as Save, Hide, Send Interest or Edit. */
  actions?: React.ReactNode;
  showContactOption?: boolean;
  defaultContactOpen?: boolean;
  contactState?: ContactState;
  /** Asks for the contact details; only given while the viewer can do so. */
  onContactOptionClick?: () => void;
  showShareOption?: boolean;
  /** Whether links may let visitors add notes; not for people who are not signed in. */
  allowPublicNotesOption?: boolean;
  shareUnit?: ShareUnitContext | null;
  showNotesSection?: boolean;
  /** Opens the notes and scrolls to them, for example after a note was added. */
  forceNotesOpen?: boolean;
  /** The notes and activity so far. */
  expandedFooter?: React.ReactNode;
  /** The box to write a note in, which stays at the bottom of the window. */
  notesFooter?: React.ReactNode;
  showProfileTypeBadge?: boolean;
  showStatusBadge?: boolean;
  showLinkageBadge?: boolean;
  testId?: string;
}

const STATUS_CLASSES: Record<string, string> = {
  PRIVATE: styles.statusPrivate,
  VERIFIED: styles.statusVerified,
  IGNORED: styles.statusIgnored,
};

function describeMissingContact(
  profile: CandidateProfileCardDto,
  state: ContactState | undefined
): string {
  if (state === "requested") {
    return "The bureau has been asked for these contact details. They appear here once the bureau shares them.";
  }
  if (profile.hasLinkedAccount) return "Contact details are visible once interest has been accepted.";
  return profile.hasAvailableContactInfo
    ? "The family has no account here. Ask the bureau to share their contact details with you."
    : "No contact information available";
}

type BadgesProps = Pick<
  SeekerProfileViewProps,
  "profile" | "isPrimary" | "showStatusBadge" | "showLinkageBadge"
>;

/** Status and account of the candidate, always in this order. */
function Badges({ profile, isPrimary, showStatusBadge, showLinkageBadge }: BadgesProps) {
  const isPrivate = Boolean(profile.isPrivateProfile || profile.status === "PRIVATE");
  const status = normalizeProfileStatus(profile.status, { isPrivate });
  return (
    <>
      {(showStatusBadge || isPrivate) && (
        <span
          className={`${styles.statusBadge} ${STATUS_CLASSES[status] ?? styles.statusNotVerified}`}
          data-testid={isPrivate ? "private-profile-badge" : "profile-status-badge"}
          data-profile-status={status}
        >
          {isPrivate && <Lock size={11} aria-hidden="true" />}
          {status === "VERIFIED" && <BadgeCheck size={13} aria-hidden="true" />}
          {formatProfileStatusLabel(status)}
        </span>
      )}
      {showLinkageBadge && !isPrivate && profile.hasLinkedAccount === true && (
        <span
          className={styles.linkedBadge}
          title="This family has an account here"
          data-testid="profile-linked-badge"
        >
          <ShieldCheck size={11} aria-hidden="true" />
          Linked
        </span>
      )}
      {showLinkageBadge && !isPrivate && profile.hasLinkedAccount === false && (
        <span
          className={styles.unlinkedBadge}
          title="This family has no account here; the bureau passes on requests"
          data-testid="profile-unlinked-badge"
        >
          <UserX size={11} aria-hidden="true" />
          Unlinked
        </span>
      )}
      {isPrimary && (
        <span className={styles.primaryBadge} data-testid="primary-profile-badge">
          <Star size={11} aria-hidden="true" />
          Primary
        </span>
      )}
    </>
  );
}

const IDENTITY_CLASSES = {
  card: styles.identityRowCard,
  window: styles.identityRowModal,
  row: styles.identityRowCompactOnly,
};

interface IdentityRowProps extends BadgesProps {
  /** Where it stands: on a card, at the top of the window, or as a row that is all there is. */
  place: "card" | "window" | "row";
  showProfileTypeBadge?: boolean;
  onOpen?: () => void;
  onClose?: () => void;
}

/**
 * Name, birth month, age and type of the candidate, always in this order. Cards and the window
 * show the badges on the photo; a row has no photo and shows them last.
 */
function IdentityRow({
  place,
  showProfileTypeBadge,
  onOpen,
  onClose,
  ...badges
}: IdentityRowProps) {
  const { profile } = badges;
  const isRow = place === "row";
  const age = isRow ? null : getAge(profile.birthYearMonthKey);
  const Name = place === "window" ? "h2" : "span";
  const opens = onOpen && {
    role: "button",
    tabIndex: 0,
    "aria-label": `Open profile details for ${profile.fullName}`,
    onClick: (event: React.MouseEvent) => {
      event.stopPropagation();
      onOpen();
    },
    onKeyDown: (event: React.KeyboardEvent) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      event.stopPropagation();
      onOpen();
    },
  };

  return (
    <div
      className={`${styles.identityRow} ${IDENTITY_CLASSES[place]} ${
        opens ? styles.identityRowClickable : ""
      }`}
      data-testid="profile-view-row-identity"
      {...opens}
    >
      <div className={styles.identityMetaGroup} data-testid="profile-view-name-col">
        {isRow && (
          <DefaultProfileImage
            profileType={profile.profileType}
            src={profile.photos[0]?.previewUrl ?? null}
            subjectName={profile.fullName}
            className={styles.titleOnlyAvatar}
            imgClassName={styles.titleOnlyAvatarImg}
            loading="lazy"
            testId="profile-title-only-avatar"
          />
        )}
        <Name
          className={opens ? styles.fullNameButton : styles.fullName}
          data-testid={opens && "profile-name-trigger"}
        >
          {profile.fullName}
        </Name>
        <span className={styles.birthBadge} data-testid="profile-view-birth-col">
          {profile.birthYearMonthDisplay || "—"}
        </span>
        {age !== null && <span className={styles.age}>{age} years</span>}
        {showProfileTypeBadge && (
          <span className={styles.profileTypeChip} data-testid="profile-type-badge">
            {profile.candidateIdentity}
          </span>
        )}
        {isRow && <Badges {...badges} />}
      </div>
      {onClose && (
        <button
          type="button"
          className={styles.closeBtn}
          onClick={onClose}
          aria-label="Close profile view"
          data-testid="profile-view-modal-close"
        >
          <X size={18} aria-hidden="true" />
        </button>
      )}
      {isRow && opens && (
        <ChevronRight size={18} className={styles.titleOnlyArrow} aria-hidden="true" />
      )}
    </div>
  );
}

const FACT_ICONS: Record<KeyFact["kind"], LucideIcon> = {
  job: BriefcaseBusiness,
  education: GraduationCap,
  place: MapPin,
  background: UserRound,
};

/** The few things a family wants to know first. */
function KeyFacts({ profile }: { profile: CandidateProfileCardDto }) {
  const facts = listKeyFacts(profile);
  if (facts.length === 0) return null;
  return (
    <ul className={styles.keyFacts} data-testid="profile-key-facts">
      {facts.map(({ kind, text }) => {
        const Icon = FACT_ICONS[kind];
        return (
          <li key={kind}>
            <Icon size={15} aria-hidden="true" />
            <span>{text}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** One candidate, everywhere in VMV: as a card in a list and as the content of the window. */
export function SeekerProfileView({
  profile,
  variant = "card",
  isPrimary = false,
  titleOnly = false,
  onNameClick,
  onClose,
  actions,
  showContactOption = true,
  defaultContactOpen = false,
  contactState,
  onContactOptionClick,
  shareUnit,
  showShareOption = true,
  allowPublicNotesOption = true,
  forceNotesOpen = false,
  expandedFooter,
  notesFooter,
  showNotesSection = Boolean(expandedFooter || notesFooter),
  showProfileTypeBadge = true,
  showStatusBadge = true,
  showLinkageBadge = false,
  testId,
}: SeekerProfileViewProps) {
  const { notify } = useNotification();
  const isWindow = variant !== "card";
  const isPage = variant === "page";
  const hasPhotos = profile.photos.length > 0;
  const hasContactDetails = profile.contactDetailsVisible && profile.contactDetails.length > 0;
  const [contactOpen, setContactOpen] = useState(defaultContactOpen);
  const [notesOpen, setNotesOpen] = useState(forceNotesOpen);
  const [shareOpen, setShareOpen] = useState(false);
  const scrollBodyRef = useRef<HTMLDivElement>(null);

  useResetOnChange(forceNotesOpen, () => {
    if (forceNotesOpen) setNotesOpen(true);
  });
  useEffect(() => {
    if (!forceNotesOpen) return;
    requestAnimationFrame(() => {
      const body = isPage ? document.documentElement : scrollBodyRef.current;
      body?.scrollTo?.({ top: body.scrollHeight, behavior: "smooth" });
    });
  }, [forceNotesOpen, isPage]);

  /** Opens the share window, and offers the phone's own share menu at the same time. */
  const share = async (unit: ShareUnitContext) => {
    setShareOpen(true);
    const metadata = buildProfileShareMetadata(profile, unit);
    const url = buildShareProfileUrl(unit.unitSlug, profile.profileId, window.location.origin);
    const copying = copyShareTextToClipboard(buildProfileShareMessage(metadata, url));
    // Browsers only allow this directly after the click, so it must not wait for the copy.
    const outcome = await invokeNativeProfileShare(metadata, url);
    const copied = await copying;
    const name = metadata.profileName;
    if (outcome === "shared") {
      notify({
        type: "success",
        message: copied ? `Shared ${name} and copied the link.` : `Shared ${name}.`,
      });
    } else if (copied && outcome !== "cancelled") {
      notify({ type: "success", message: `Text and link for ${name} copied.` });
    }
  };

  const badges = { profile, isPrimary, showStatusBadge, showLinkageBadge };
  const identity = { ...badges, showProfileTypeBadge };
  const openProfile = onNameClick && (() => onNameClick(profile));
  const label = `${profile.fullName} (${profile.candidateIdentity})`;

  if (titleOnly) {
    return (
      <article
        className={`${styles.card} ${styles.cardTitleOnly}`}
        data-testid={testId || `profile-view-${profile.profileId}`}
        aria-label={label}
      >
        <IdentityRow {...identity} place="row" onOpen={openProfile} />
      </article>
    );
  }

  const photos = (
    <ProfilePhotos
      profile={profile}
      isWindow={isWindow}
      onOpenProfile={isWindow ? undefined : openProfile}
    />
  );
  const photoBadges = (
    <div className={styles.photoBadges}>
      <Badges {...badges} />
    </div>
  );
  const shareButton = shareUnit && showShareOption && (
    <button
      type="button"
      className={styles.optionBtnQuiet}
      onClick={(event) => {
        event.stopPropagation();
        void share(shareUnit);
      }}
      aria-label={`Share profile for ${profile.fullName}`}
      data-testid="profile-option-share-btn"
    >
      <Share2 size={14} aria-hidden="true" />
      <span>Share</span>
    </button>
  );
  const shareWindow = shareUnit && (
    <ShareProfileModal
      open={shareOpen}
      profile={profile}
      unit={shareUnit}
      allowPublicNotesOption={allowPublicNotesOption}
      onClose={() => setShareOpen(false)}
    />
  );

  if (!isWindow) {
    // The window for sharing stands beside the card, so that nothing the card does moves it.
    return (
      <>
        <article
          className={`${styles.card} ${isPrimary ? styles.cardPrimary : ""} ${
            openProfile ? styles.cardClickable : ""
          }`}
          data-testid={testId || `profile-view-${profile.profileId}`}
          aria-label={label}
          onClick={openProfile}
        >
          <div className={styles.photosRowCard} data-testid="profile-view-row-photos">
            {photos}
          </div>
          <IdentityRow {...identity} place="card" onOpen={openProfile} />
          {photoBadges}
          <KeyFacts profile={profile} />
          {(actions || shareButton) && (
            <div
              className={styles.actionsRowCard}
              data-testid="profile-view-row-actions"
              onClick={(event) => event.stopPropagation()}
            >
              {actions}
              {shareButton}
            </div>
          )}
        </article>
        {shareWindow}
      </>
    );
  }

  return (
    <article
      className={`${styles.card} ${styles.cardModal} ${isPage ? styles.cardPage : ""}`}
      data-testid={testId || `profile-modal-content-${profile.profileId}`}
      aria-label={label}
    >
      <IdentityRow {...identity} place="window" onClose={onClose} />

      <div
        ref={scrollBodyRef}
        className={styles.modalScrollBody}
        data-testid="profile-modal-scroll-body"
      >
        <div
          className={`${styles.photosRow} ${
            hasPhotos ? styles.photosRowModalWithPhotos : styles.photosRowModalDefault
          }`}
          data-testid="profile-view-row-photos"
        >
          {photos}
          {photoBadges}
        </div>

        <KeyFacts profile={profile} />

        {(showContactOption || actions || shareButton) && (
          <div
            className={styles.optionsRowModal}
            data-testid="profile-view-row-options"
            onClick={(event) => event.stopPropagation()}
          >
            {showContactOption && (
              <button
                type="button"
                className={
                  onContactOptionClick || hasContactDetails
                    ? styles.optionBtnMain
                    : styles.optionBtnSecond
                }
                aria-expanded={contactOpen}
                onClick={() => {
                  setContactOpen(onContactOptionClick ? true : !contactOpen);
                  onContactOptionClick?.();
                }}
                data-main
                data-testid="profile-option-contact-btn"
              >
                <PhoneCall size={16} aria-hidden="true" />
                <span>
                  {onContactOptionClick && !profile.hasLinkedAccount ? "Ask for Contact" : "Contact"}
                </span>
              </button>
            )}
            {actions}
            {shareButton}
          </div>
        )}

        {showContactOption && contactOpen && (
          <div className={styles.contactInlinePanel} data-testid="profile-contact-details-panel">
            {hasContactDetails ? (
              <ContactDetails profile={profile} />
            ) : (
              <p className={styles.noDetailsNote} data-testid="no-contact-info-note">
                {profile.contactDetailsVisible
                  ? "No contact information available"
                  : describeMissingContact(profile, contactState)}
              </p>
            )}
          </div>
        )}

        <AllDetails profile={profile} />

        {showNotesSection && (
          <div className={styles.sectionBlock} data-testid="profile-view-row-notes">
            <DisclosureButton
              icon={NotebookPen}
              label="Private Notes and Activity"
              isOpen={notesOpen}
              onToggle={() => setNotesOpen(!notesOpen)}
              testId="profile-notes-section-toggle"
            />
            {notesOpen && (
              <div
                className={styles.expandedFooter}
                data-testid="profile-notes-section-panel"
                onClick={(event) => event.stopPropagation()}
              >
                {expandedFooter || (
                  <p className={styles.noDetailsNote}>
                    Save, Contact, or Send Interest on this profile to begin recording private notes
                    and activity.
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {notesFooter && (
        <div
          className={styles.modalStaticFooter}
          data-testid="profile-modal-static-footer"
          onClick={(event) => event.stopPropagation()}
        >
          {notesFooter}
        </div>
      )}
      {shareWindow}
    </article>
  );
}
