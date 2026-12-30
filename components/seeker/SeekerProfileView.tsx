"use client";

import { useEffect, useRef, useState } from "react";
import { Lock, PhoneCall, Share2, ShieldCheck, Star, UserX, X } from "lucide-react";
import { useNotification } from "@/components/ui/NotificationToast";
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
  /** A card in a list, or the content of the profile window. */
  /** As a page the content is as long as it needs to be; in a window it scrolls by itself. */
  variant?: "card" | "modal" | "page";
  isPrimary?: boolean;
  /** Only the row with the name, as in the Contacted section. */
  titleOnly?: boolean;
  hideInlineDetails?: boolean;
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
  defaultDetailsOpen?: boolean;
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

interface IdentityRowProps
  extends Pick<
    SeekerProfileViewProps,
    | "profile"
    | "isPrimary"
    | "titleOnly"
    | "showProfileTypeBadge"
    | "showStatusBadge"
    | "showLinkageBadge"
  > {
  isHeader?: boolean;
  onOpen?: () => void;
  close?: { onClick: () => void; label: string; testId: string };
}

/** Name, birth month, type, status and account of the candidate, always in this order. */
function IdentityRow({
  profile,
  isPrimary,
  titleOnly,
  showProfileTypeBadge,
  showStatusBadge,
  showLinkageBadge,
  isHeader = false,
  onOpen,
  close,
}: IdentityRowProps) {
  const isPrivate = Boolean(profile.isPrivateProfile || profile.status === "PRIVATE");
  const status = normalizeProfileStatus(profile.status, { isPrivate });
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
      className={[
        styles.identityRow,
        isHeader ? styles.identityRowModal : styles.identityRowCard,
        titleOnly && styles.identityRowCompactOnly,
        close && styles.identityRowSticky,
        opens && styles.identityRowClickable,
      ]
        .filter(Boolean)
        .join(" ")}
      data-testid="profile-view-row-identity"
      {...opens}
    >
      <div className={styles.identityMetaGroup} data-testid="profile-view-name-col">
        {titleOnly && (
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
        <span
          className={opens ? styles.fullNameButton : styles.fullName}
          data-testid={opens && "profile-name-trigger"}
        >
          {profile.fullName}
        </span>
        <span className={styles.birthBadge} data-testid="profile-view-birth-col">
          {profile.birthYearMonthDisplay || "—"}
        </span>
        {showProfileTypeBadge && (
          <span className={styles.profileTypeChip} data-testid="profile-type-badge">
            {profile.candidateIdentity}
          </span>
        )}
        {(showStatusBadge || isPrivate) && (
          <span
            className={`${styles.statusBadge} ${STATUS_CLASSES[status] ?? styles.statusNotVerified}`}
            data-testid={isPrivate ? "private-profile-badge" : "profile-status-badge"}
            data-profile-status={status}
          >
            {isPrivate && <Lock size={11} aria-hidden="true" />}
            {formatProfileStatusLabel(status)}
          </span>
        )}
        {showLinkageBadge && !isPrivate && profile.hasLinkedAccount === true && (
          <span className={styles.linkedBadge} data-testid="profile-linked-badge">
            <ShieldCheck size={11} aria-hidden="true" />
            Linked
          </span>
        )}
        {showLinkageBadge && !isPrivate && profile.hasLinkedAccount === false && (
          <span className={styles.unlinkedBadge} data-testid="profile-unlinked-badge">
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
      </div>
      {close && (
        <div className={styles.identityRightCol}>
          <button
            type="button"
            className={styles.identityCloseBtn}
            onClick={(event) => {
              event.stopPropagation();
              close.onClick();
            }}
            aria-label={close.label}
            data-testid={close.testId}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

/** One candidate, everywhere in VMV: as a card in a list and as the content of the window. */
export function SeekerProfileView(props: SeekerProfileViewProps) {
  const {
    profile,
    variant = "card",
    isPrimary = false,
    titleOnly = false,
    hideInlineDetails = false,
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
  } = props;
  const { notify } = useNotification();
  const isWindow = variant !== "card";
  const isPage = variant === "page";
  const hasPhotos = profile.photos.length > 0;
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
        message: copied ? `Shared ${name} and copied link to clipboard.` : `Shared ${name}.`,
      });
    } else if (copied && outcome !== "cancelled") {
      notify({ type: "success", message: `Share message and link copied for ${name}.` });
    }
  };

  const identity = {
    profile,
    isPrimary,
    showProfileTypeBadge,
    showStatusBadge,
    showLinkageBadge,
  };
  const openProfile = onNameClick && (() => onNameClick(profile));
  const label = `${profile.fullName} (${profile.candidateIdentity})`;

  if (titleOnly) {
    return (
      <article
        className={`${styles.card} ${styles.cardTitleOnly}`}
        data-testid={testId || `profile-view-${profile.profileId}`}
        aria-label={label}
      >
        <IdentityRow {...identity} titleOnly onOpen={openProfile} />
      </article>
    );
  }

  const photos = (
    <ProfilePhotos
      profile={profile}
      isWindow={isWindow}
      onOpenProfile={isWindow ? undefined : openProfile}
      renderFullscreenHeader={(close) => (
        <IdentityRow
          {...identity}
          isHeader
          close={{ onClick: close, label: "Close photo preview", testId: "fullscreen-photo-close" }}
        />
      )}
    />
  );
  const shareButton = shareUnit && showShareOption && (
    <button
      type="button"
      className={`${styles.optionBtn} ${styles.optionBtnShare}`}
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
    return (
      <article
        className={`${styles.card} ${isPrimary ? styles.cardPrimary : ""} ${
          hasPhotos ? styles.cardWithPhotos : styles.cardWithoutPhotos
        } ${openProfile ? styles.cardClickable : ""}`}
        data-testid={testId || `profile-view-${profile.profileId}`}
        aria-label={label}
        onClick={openProfile}
      >
        <IdentityRow {...identity} onOpen={openProfile} />
        <div
          className={`${styles.photosRow} ${
            hasPhotos ? styles.photosRowCardWithPhotos : styles.photosRowCardDefault
          }`}
          data-testid="profile-view-row-photos"
        >
          {photos}
        </div>
        {!hideInlineDetails && (
          <AllDetails
            profile={profile}
            isWindow={false}
            defaultOpen={props.defaultDetailsOpen ?? false}
          />
        )}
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
        {shareWindow}
      </article>
    );
  }

  return (
    <article
      className={`${styles.card} ${styles.cardModal} ${
        isPage ? styles.cardPage : ""
      }`}
      data-testid={testId || `profile-modal-content-${profile.profileId}`}
      aria-label={label}
    >
      <IdentityRow
        {...identity}
        isHeader
        close={
          onClose && {
            onClick: onClose,
            label: "Close profile view",
            testId: "profile-view-modal-close",
          }
        }
      />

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
        </div>

        {(showContactOption || actions || shareButton) && (
          <div
            className={styles.optionsRowModal}
            data-testid="profile-view-row-options"
            onClick={(event) => event.stopPropagation()}
          >
            <div className={styles.optionsLeftGroup}>
              {showContactOption && (
                <button
                  type="button"
                  className={`${styles.optionBtn} ${contactOpen ? styles.optionBtnActive : ""}`}
                  aria-expanded={contactOpen}
                  onClick={() => {
                    setContactOpen(onContactOptionClick ? true : !contactOpen);
                    onContactOptionClick?.();
                  }}
                  data-testid="profile-option-contact-btn"
                >
                  <PhoneCall size={14} aria-hidden="true" />
                  <span>Contact</span>
                </button>
              )}
              {actions}
            </div>
            {shareButton}
          </div>
        )}

        {showContactOption && contactOpen && (
          <div className={styles.contactInlinePanel} data-testid="profile-contact-details-panel">
            {profile.contactDetailsVisible && profile.contactDetails.length > 0 ? (
              <ContactDetails profile={profile} />
            ) : (
              <div className={styles.contactEmptyStack}>
                <p className={styles.noDetailsNote} data-testid="no-contact-info-note">
                  {profile.contactDetailsVisible
                    ? "No contact information available"
                    : describeMissingContact(profile, contactState)}
                </p>
                {onContactOptionClick && (
                  <button
                    type="button"
                    className={`${styles.optionBtn} ${styles.optionBtnActive}`}
                    onClick={onContactOptionClick}
                  >
                    <PhoneCall size={14} aria-hidden="true" />
                    <span>{profile.hasLinkedAccount ? "Contact" : "Ask for Contact"}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        <AllDetails
          profile={profile}
          isWindow
          defaultOpen={props.defaultDetailsOpen ?? !hasPhotos}
        />

        {showNotesSection && (
          <div className={styles.sectionBlock} data-testid="profile-view-row-notes">
            <DisclosureButton
              label={<span>Private Notes and Activity</span>}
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
                  <p className={styles.noDetailsNote} style={{ padding: "0.85rem 1rem" }}>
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
