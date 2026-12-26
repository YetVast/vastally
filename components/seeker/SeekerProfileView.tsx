"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  Loader2,
  Lock,
  PhoneCall,
  RefreshCw,
  Share2,
  ShieldCheck,
  Star,
  UserX,
  X,
} from "lucide-react";
import { ContactActionLinks } from "@/components/document/ContactActionLinks";
import { useNotification } from "@/components/ui/NotificationToast";
import {
  buildProfileShareMessage,
  buildProfileShareMetadata,
  buildShareProfileUrl,
  copyShareTextToClipboard,
  invokeNativeProfileShare,
  type ShareUnitContext,
} from "@/lib/seeker/share";
import { useBodyScrollLock } from "@/lib/ui/useBodyScrollLock";
import { formatProfileStatusLabel, normalizeProfileStatus } from "@/lib/seeker/status";
import type { CandidateProfileCardDto } from "@/types/alliance";
import { DefaultProfileImage } from "./DefaultProfileImage";
import { ShareProfileModal } from "./ShareProfileModal";
import styles from "./SeekerProfileView.module.css";

interface SeekerProfileViewProps {
  profile: CandidateProfileCardDto;
  /** Shows primary star badge on Row 1 when true */
  isPrimary?: boolean;
  /** When true, renders ONLY the clickable identity/title row (used on Contacted tab) */
  titleOnly?: boolean;
  /** Legacy collapsible card mode (used where appropriate) */
  collapsedToIdentity?: boolean;
  defaultIdentityExpanded?: boolean;
  onIdentityToggle?: (expanded: boolean) => void;
  /**
   * When provided, clicking ANYWHERE on the identity/title row opens the shared
   * Profile View modal. Action buttons call `stopPropagation()` so they never trigger this.
   */
  onNameClick?: (profile: CandidateProfileCardDto) => void;
  /**
   * Rendering mode:
   * - "card": listing card
   * - "modal": unified conditional Profile View modal (60dvh no-photo / 85dvh with-photo)
   */
  variant?: "card" | "modal";
  /** True while photo metadata is still being fetched asynchronously */
  photosLoading?: boolean;
  /** Close handler rendered at extreme right in modal & full-screen preview */
  onClose?: () => void;
  /** Optionally hide inline More Details on compact cards */
  hideInlineDetails?: boolean;
  /** Contextual actions (Save, Hide, Unhide, Send Interest, Edit, Moderation status, etc.) */
  actions?: React.ReactNode;
  /** Show the Contact button in the modal options row (default true). */
  showContactOption?: boolean;
  /** Optional handler when clicking Options -> Contact triggers confirmation flow */
  onContactOptionClick?: () => void;
  /** Optional Contact action button rendered inside the expanded Contact section */
  contactSectionAction?: React.ReactNode;
  /** Show the Share button at the extreme right of the Options Row (defaults to true when shareUnit or onShareClick is provided). */
  showShareOption?: boolean;
  /** Show the "Anyone can add notes" toggle inside the Share Profile modal (default true). */
  allowPublicNotesOption?: boolean;
  shareUnit?: ShareUnitContext | null;
  onShareClick?: (profile: CandidateProfileCardDto) => void;
  /** Show the expandable Private Notes and Activity section (defaults to true when notes content is passed). */
  showNotesSection?: boolean;
  /** Force-expand Private Notes section when a note is appended from the static footer. */
  forceNotesOpen?: boolean;
  /** Explicit default expansion state for All Details (used by selective share views). */
  defaultDetailsOpen?: boolean;
  /** Private Notes and Activity timeline slot rendered in the expandable section. */
  expandedFooter?: React.ReactNode;
  /** Static bottom footer (Add Private Note input + Send button), strictly rendered ONLY when provided. */
  notesFooter?: React.ReactNode;
  defaultContactOpen?: boolean;
  showProfileTypeBadge?: boolean;
  showStatusBadge?: boolean;
  showLinkageBadge?: boolean;
  testId?: string;
}

function ExpandableBioSection({
  title,
  count,
  defaultOpen = false,
  children,
}: {
  title: string;
  count: number;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className={styles.bioAccordion}>
      <button
        type="button"
        className={styles.bioAccordionToggle}
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
      >
        <span className={styles.detailsToggleLeft}>
          {open ? (
            <ChevronDown size={15} aria-hidden="true" />
          ) : (
            <ChevronRight size={15} aria-hidden="true" />
          )}
          <span className={styles.detailsSectionTitle}>{title}</span>
        </span>
        <span className={styles.detailsCountBadge}>
          {count} item{count === 1 ? "" : "s"}
        </span>
      </button>
      {open && <div className={styles.bioAccordionBody}>{children}</div>}
    </div>
  );
}

/**
 * Shared Profile View component reused across Open, Received, Sent, Contacted,
 * Saved, Hidden Profiles, and My Profile.
 *
 * Identity Header Order:
 *  1. Full name
 *  2. Date of birth (YYYY-MMM)
 *  3. Profile type (Bride/Groom)
 *  4. Verification status (Verified / Not Verified / Ignored / Private)
 *  5. Linked / Unlinked status (where applicable)
 *  + Close (X) button at extreme right (modal / fullscreen photo preview)
 *
 * Modal Details Priority Order:
 *  1. Candidate Details -> 2. Employment Details -> 3. Family Details -> 4. Education Details
 *  (Contact Details ONLY appears directly below the options row when clicking Contact — no permanent heading/dropdown.)
 */
export function SeekerProfileView({
  profile,
  isPrimary = false,
  titleOnly = false,
  collapsedToIdentity = false,
  defaultIdentityExpanded = false,
  onIdentityToggle,
  onNameClick,
  variant = "card",
  photosLoading = false,
  onClose,
  hideInlineDetails = false,
  actions,
  showContactOption = true,
  onContactOptionClick,
  contactSectionAction,
  showShareOption,
  allowPublicNotesOption = true,
  shareUnit,
  onShareClick,
  showNotesSection,
  forceNotesOpen = false,
  defaultDetailsOpen,
  expandedFooter,
  notesFooter,
  defaultContactOpen = false,
  showProfileTypeBadge = true,
  showStatusBadge = true,
  showLinkageBadge = false,
  testId,
}: SeekerProfileViewProps) {
  const { notify } = useNotification();
  const isModal = variant === "modal";
  const hasPhotos = profile.photos.length > 0;

  const [identityExpanded, setIdentityExpanded] = useState(
    !collapsedToIdentity || defaultIdentityExpanded
  );
  const [moreDetailsOpen, setMoreDetailsOpen] = useState(
    defaultDetailsOpen !== undefined ? defaultDetailsOpen : isModal && !hasPhotos
  );
  const [contactOpen, setContactOpen] = useState(defaultContactOpen);
  const [notesOpen, setNotesOpen] = useState(forceNotesOpen);
  const [photoIndex, setPhotoIndex] = useState(0);
  const [fullscreenOpen, setFullscreenOpen] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [loadedPhotoIds, setLoadedPhotoIds] = useState<Record<string, boolean>>({});
  const [failedPhotoIds, setFailedPhotoIds] = useState<Record<string, boolean>>({});
  const [retryCounters, setRetryCounters] = useState<Record<string, number>>({});
  const carouselImgRef = useRef<HTMLImageElement | null>(null);
  const modalScrollBodyRef = useRef<HTMLDivElement | null>(null);

  useBodyScrollLock(fullscreenOpen);

  useEffect(() => {
    if (forceNotesOpen) {
      setNotesOpen(true);
      const body = modalScrollBodyRef.current;
      if (body && typeof body.scrollTo === "function") {
        requestAnimationFrame(() => {
          body.scrollTo({ top: body.scrollHeight, behavior: "smooth" });
        });
      }
    }
  }, [forceNotesOpen]);

  const safePhotoIndex = hasPhotos ? Math.min(photoIndex, profile.photos.length - 1) : 0;
  const currentPhoto = hasPhotos ? profile.photos[safePhotoIndex]! : null;
  const hasMultiplePhotos = profile.photos.length > 1;
  const currentRetryCount = currentPhoto ? retryCounters[currentPhoto.fileId] || 0 : 0;
  const currentPhotoSrc = currentPhoto
    ? currentRetryCount > 0
      ? `${currentPhoto.previewUrl}${currentPhoto.previewUrl.includes("?") ? "&" : "?"}retry=${currentRetryCount}`
      : currentPhoto.previewUrl
    : "";

  useEffect(() => {
    setPhotoIndex(0);
    setFullscreenOpen(false);
    setShareModalOpen(false);
    setMoreDetailsOpen(
      defaultDetailsOpen !== undefined ? defaultDetailsOpen : isModal && !hasPhotos
    );
    setLoadedPhotoIds({});
    setFailedPhotoIds({});
    setRetryCounters({});
  }, [profile.profileId, isModal, hasPhotos, defaultDetailsOpen]);

  useEffect(() => {
    if (!currentPhoto) return;
    const el = carouselImgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      setLoadedPhotoIds((prev) =>
        prev[currentPhoto.fileId] ? prev : { ...prev, [currentPhoto.fileId]: true }
      );
    }
  }, [currentPhoto, currentRetryCount]);

  useEffect(() => {
    if (!fullscreenOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setFullscreenOpen(false);
      } else if (e.key === "ArrowLeft" && hasMultiplePhotos) {
        e.preventDefault();
        setPhotoIndex((prev) => (prev - 1 + profile.photos.length) % profile.photos.length);
      } else if (e.key === "ArrowRight" && hasMultiplePhotos) {
        e.preventDefault();
        setPhotoIndex((prev) => (prev + 1) % profile.photos.length);
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [fullscreenOpen, hasMultiplePhotos, profile.photos.length]);

  const showFullCard = !titleOnly && (isModal || !collapsedToIdentity || identityExpanded);
  const showShare =
    showShareOption !== undefined
      ? showShareOption && Boolean(onShareClick || shareUnit)
      : Boolean(onShareClick || shareUnit);

  const handleOpenShare = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (onShareClick) {
      onShareClick(profile);
      return;
    }
    if (!shareUnit) return;

    // 1. Open Share Profile popup immediately
    setShareModalOpen(true);

    // 2. Generate Vivaha Maha Vedika message + direct profile URL
    const origin =
      typeof window !== "undefined" && window.location?.origin
        ? window.location.origin
        : "";
    const meta = buildProfileShareMetadata(profile, shareUnit);
    const url = buildShareProfileUrl(shareUnit.unitSlug, profile.profileId, origin);
    const message = buildProfileShareMessage(meta, url);

    // 3. Copy generated message/link to clipboard (fire immediately without blocking user gesture)
    const copyPromise = copyShareTextToClipboard(message);

    // 4-6. Invoke native Web Share API synchronously within click gesture; fall back to clipboard toast
    void (async () => {
      const outcome = await invokeNativeProfileShare(meta, url);
      const copiedOk = await copyPromise;
      if (outcome === "shared") {
        notify({
          type: "success",
          message: copiedOk
            ? `Shared ${meta.profileName} and copied link to clipboard.`
            : `Shared ${meta.profileName}.`,
        });
      } else if (outcome === "unavailable" || outcome === "failed") {
        if (copiedOk) {
          notify({
            type: "success",
            message: `Share message and link copied for ${meta.profileName}.`,
          });
        }
      }
    })();
  };

  const renderShareButton = () => {
    if (!showShare) return null;
    return (
      <button
        type="button"
        className={`${styles.optionBtn} ${styles.optionBtnShare}`}
        onClick={handleOpenShare}
        aria-label={`Share profile for ${profile.fullName}`}
        data-testid="profile-option-share-btn"
      >
        <Share2 size={14} aria-hidden="true" />
        <span>Share</span>
      </button>
    );
  };

  const visibleContactCount = profile.contactDetailsVisible
    ? profile.contactDetails.length
    : 0;

  const extraBioCount =
    profile.candidateDetails.length +
    profile.employment.length +
    profile.education.length +
    profile.familyDetails.length;

  const totalCardDetailsCount = extraBioCount + visibleContactCount;

  const handlePrevPhoto = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!hasMultiplePhotos) return;
    setPhotoIndex((prev) => (prev - 1 + profile.photos.length) % profile.photos.length);
  };

  const handleNextPhoto = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!hasMultiplePhotos) return;
    setPhotoIndex((prev) => (prev + 1) % profile.photos.length);
  };

  const handleToggleIdentity = () => {
    const next = !identityExpanded;
    setIdentityExpanded(next);
    onIdentityToggle?.(next);
  };

  const isPrivateProfile = Boolean(
    profile.isPrivateProfile || profile.status === "PRIVATE"
  );
  const canonicalStatus = normalizeProfileStatus(profile.status, {
    isPrivate: isPrivateProfile,
  });

  const statusLabel = formatProfileStatusLabel(canonicalStatus);

  const statusClass =
    canonicalStatus === "PRIVATE"
      ? styles.statusPrivate
      : canonicalStatus === "VERIFIED"
        ? styles.statusVerified
        : canonicalStatus === "IGNORED"
          ? styles.statusIgnored
          : styles.statusNotVerified;

  // Exact identity header order:
  // 1. Full name -> 2. DOB (YYYY-MMM) -> 3. Profile type -> 4. Verification status -> 5. Linked/Unlinked
  const renderIdentityRowContent = (opts?: {
    showCloseButton?: boolean;
    onCloseClick?: () => void;
    closeAriaLabel?: string;
    closeTestId?: string;
    isModalHeader?: boolean;
  }) => (
    <div
      className={`${styles.identityRow} ${
        opts?.isModalHeader ? styles.identityRowModal : styles.identityRowCard
      } ${!showFullCard ? styles.identityRowCompactOnly : ""} ${
        opts?.showCloseButton ? styles.identityRowSticky : ""
      } ${onNameClick && !isModal && !opts?.showCloseButton ? styles.identityRowClickable : ""}`}
      data-testid="profile-view-row-identity"
      onClick={
        onNameClick && !isModal && !opts?.showCloseButton
          ? (e) => {
              e.stopPropagation();
              onNameClick(profile);
            }
          : undefined
      }
      role={onNameClick && !isModal && !opts?.showCloseButton ? "button" : undefined}
      tabIndex={onNameClick && !isModal && !opts?.showCloseButton ? 0 : undefined}
      aria-label={
        onNameClick && !isModal && !opts?.showCloseButton
          ? `Open profile details for ${profile.fullName}`
          : undefined
      }
      onKeyDown={
        onNameClick && !isModal && !opts?.showCloseButton
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                e.stopPropagation();
                onNameClick(profile);
              }
            }
          : undefined
      }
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

        {/* 1. Full name */}
        {onNameClick && !isModal && !opts?.showCloseButton ? (
          <span className={styles.fullNameButton} data-testid="profile-name-trigger">
            {profile.fullName}
          </span>
        ) : (
          <span className={styles.fullName}>{profile.fullName}</span>
        )}

        {/* 2. Date of birth (YYYY-MMM) */}
        <span className={styles.birthBadge} data-testid="profile-view-birth-col">
          {profile.birthYearMonthDisplay || "—"}
        </span>

        {/* 3. Profile type (Bride/Groom) */}
        {showProfileTypeBadge && (
          <span className={styles.profileTypeChip} data-testid="profile-type-badge">
            {profile.candidateIdentity}
          </span>
        )}

        {/* 4. Status (Private profiles strictly display ONLY "Private", never moderation statuses) */}
        {showStatusBadge && (
          <span
            className={`${styles.statusBadge} ${statusClass}`}
            data-testid={isPrivateProfile ? "private-profile-badge" : "profile-status-badge"}
            data-profile-status={canonicalStatus}
          >
            {isPrivateProfile && <Lock size={11} aria-hidden="true" />}
            {statusLabel}
          </span>
        )}

        {/* 5. Linked / Unlinked status where applicable */}
        {showLinkageBadge &&
          !isPrivateProfile &&
          typeof profile.hasLinkedAccount === "boolean" &&
          (profile.hasLinkedAccount ? (
            <span className={styles.linkedBadge} data-testid="profile-linked-badge">
              <ShieldCheck size={11} aria-hidden="true" />
              Linked
            </span>
          ) : (
            <span className={styles.unlinkedBadge} data-testid="profile-unlinked-badge">
              <UserX size={11} aria-hidden="true" />
              Unlinked
            </span>
          ))}

        {isPrimary && (
          <span className={styles.primaryBadge} data-testid="primary-profile-badge">
            <Star size={11} aria-hidden="true" />
            Primary
          </span>
        )}
        {isPrivateProfile && !showStatusBadge && (
          <span className={styles.privateBadge} data-testid="private-profile-badge">
            <Lock size={11} aria-hidden="true" />
            Private
          </span>
        )}
      </div>

      <div className={styles.identityRightCol}>
        {collapsedToIdentity && !onNameClick && !isModal && !titleOnly && (
          <span className={styles.compactChevron} aria-hidden="true">
            {identityExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
          </span>
        )}
        {opts?.showCloseButton && opts.onCloseClick && (
          <button
            type="button"
            className={styles.identityCloseBtn}
            onClick={(e) => {
              e.stopPropagation();
              opts.onCloseClick?.();
            }}
            aria-label={opts.closeAriaLabel || "Close profile view"}
            data-testid={opts.closeTestId || "profile-view-modal-close"}
          >
            <X size={18} aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );

  const renderCarousel = (mode: "card" | "modal") => {
    const isModalMode = mode === "modal";
    if (photosLoading) {
      return (
        <div
          className={
            isModalMode ? styles.photoEmptyStateCenteredModal : styles.photoEmptyStateCenteredCard
          }
          role="status"
          aria-live="polite"
          data-testid="photos-loading-indicator"
        >
          <Loader2
            size={isModalMode ? 26 : 18}
            className={styles.photoLoadingSpinner}
            aria-hidden="true"
          />
          <span>Loading photos...</span>
        </div>
      );
    }

    if (!hasPhotos || !currentPhoto) {
      const defaultContent = (
        <>
          <DefaultProfileImage
            profileType={profile.profileType}
            subjectName={profile.fullName}
            className={
              isModalMode ? styles.defaultPhotoFrameModal : styles.defaultPhotoFrameCard
            }
            imgClassName={styles.defaultPhotoImg}
            loading="eager"
            testId="profile-default-image"
          />
          <span className={styles.defaultPhotoCaption}>No photos added yet.</span>
        </>
      );

      if (!isModalMode && onNameClick) {
        return (
          <button
            type="button"
            className={styles.defaultPhotoButtonCard}
            onClick={(e) => {
              e.stopPropagation();
              onNameClick(profile);
            }}
            aria-label={`Open profile view for ${profile.fullName}`}
            data-testid="card-photo-profile-trigger"
          >
            <div className={styles.defaultPhotoStack} data-testid="photos-empty-centered">
              {defaultContent}
            </div>
          </button>
        );
      }

      return (
        <div
          className={
            isModalMode ? styles.defaultPhotoWrapModal : styles.defaultPhotoWrapCard
          }
          data-testid="photos-empty-centered"
        >
          {defaultContent}
        </div>
      );
    }

    const failed = Boolean(failedPhotoIds[currentPhoto.fileId]);
    const loaded = Boolean(loadedPhotoIds[currentPhoto.fileId]);

    return (
      <div
        className={isModalMode ? styles.carouselModal : styles.carouselCard}
        data-testid="photo-carousel"
        role="region"
        aria-label={`${profile.fullName} photos (${safePhotoIndex + 1} of ${profile.photos.length})`}
      >
        {failed ? (
          <div className={styles.photoErrorState} data-testid="photos-error-state" role="alert">
            <AlertCircle size={24} aria-hidden="true" />
            <span>Unable to load photo.</span>
            <button
              type="button"
              className={styles.photoRetryBtn}
              onClick={(e) => {
                e.stopPropagation();
                setFailedPhotoIds((prev) => ({ ...prev, [currentPhoto.fileId]: false }));
                setLoadedPhotoIds((prev) => ({ ...prev, [currentPhoto.fileId]: false }));
                setRetryCounters((prev) => ({
                  ...prev,
                  [currentPhoto.fileId]: (prev[currentPhoto.fileId] || 0) + 1,
                }));
              }}
              data-testid="photo-retry-btn"
            >
              <RefreshCw size={13} aria-hidden="true" />
              Retry
            </button>
          </div>
        ) : (
          <button
            type="button"
            className={styles.carouselImageButton}
            onClick={(e) => {
              if (isModalMode) {
                e.stopPropagation();
                setFullscreenOpen(true);
              } else if (onNameClick) {
                e.stopPropagation();
                onNameClick(profile);
              }
            }}
            aria-label={
              isModalMode
                ? `Open full-screen preview of ${currentPhoto.originalFileName}`
                : `Open profile view for ${profile.fullName}`
            }
            data-testid={isModalMode ? "carousel-photo-trigger" : "card-photo-profile-trigger"}
          >
            {!loaded && (
              <div
                className={styles.photoLoadingOverlay}
                role="status"
                aria-live="polite"
                data-testid="photos-loading-indicator"
              >
                <Loader2
                  size={isModalMode ? 28 : 22}
                  className={styles.photoLoadingSpinner}
                  aria-hidden="true"
                />
                <span>Loading photos...</span>
              </div>
            )}
            <img
              ref={carouselImgRef}
              key={`${currentPhoto.fileId}-${currentRetryCount}`}
              src={currentPhotoSrc}
              alt={currentPhoto.originalFileName}
              className={`${styles.carouselImg} ${!loaded ? styles.carouselImgLoading : ""}`}
              onLoad={() =>
                setLoadedPhotoIds((prev) => ({
                  ...prev,
                  [currentPhoto.fileId]: true,
                }))
              }
              onError={() => {
                setLoadedPhotoIds((prev) => ({
                  ...prev,
                  [currentPhoto.fileId]: false,
                }));
                setFailedPhotoIds((prev) => ({
                  ...prev,
                  [currentPhoto.fileId]: true,
                }));
              }}
            />
          </button>
        )}

        {hasMultiplePhotos && (
          <>
            <button
              type="button"
              className={`${styles.carouselArrowBtn} ${styles.carouselArrowLeft}`}
              onClick={handlePrevPhoto}
              aria-label="Previous photo"
              data-testid="carousel-prev-btn"
            >
              <ChevronLeft size={20} aria-hidden="true" />
            </button>
            <button
              type="button"
              className={`${styles.carouselArrowBtn} ${styles.carouselArrowRight}`}
              onClick={handleNextPhoto}
              aria-label="Next photo"
              data-testid="carousel-next-btn"
            >
              <ChevronRight size={20} aria-hidden="true" />
            </button>
            <span className={styles.carouselCounter} data-testid="carousel-counter">
              {safePhotoIndex + 1} / {profile.photos.length}
            </span>
          </>
        )}
      </div>
    );
  };

  const renderFullscreenPreview = () => {
    if (!fullscreenOpen || !currentPhoto) return null;
    const failed = Boolean(failedPhotoIds[currentPhoto.fileId]);
    return (
      <div
        className={styles.lightboxBackdrop}
        role="dialog"
        aria-modal="true"
        aria-label={`${profile.fullName} — Photo preview`}
        data-testid="fullscreen-photo-preview"
        onClick={(e) => {
          e.stopPropagation();
          setFullscreenOpen(false);
        }}
      >
        <div className={styles.lightboxFullscreen} onClick={(e) => e.stopPropagation()}>
          {renderIdentityRowContent({
            showCloseButton: true,
            onCloseClick: () => setFullscreenOpen(false),
            closeAriaLabel: "Close photo preview",
            closeTestId: "fullscreen-photo-close",
            isModalHeader: true,
          })}
          <div className={styles.lightboxBodyFullscreen}>
            {failed ? (
              <ImageIcon size={40} color="var(--muted-foreground)" aria-hidden="true" />
            ) : (
              <img
                src={currentPhoto.previewUrl}
                alt={currentPhoto.originalFileName}
                className={styles.lightboxImgFullscreen}
              />
            )}
            {hasMultiplePhotos && (
              <>
                <button
                  type="button"
                  className={`${styles.carouselArrowBtn} ${styles.carouselArrowLeft}`}
                  onClick={handlePrevPhoto}
                  aria-label="Previous photo"
                  data-testid="fullscreen-prev-btn"
                >
                  <ChevronLeft size={24} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className={`${styles.carouselArrowBtn} ${styles.carouselArrowRight}`}
                  onClick={handleNextPhoto}
                  aria-label="Next photo"
                  data-testid="fullscreen-next-btn"
                >
                  <ChevronRight size={24} aria-hidden="true" />
                </button>
                <span className={styles.carouselCounter}>
                  {safePhotoIndex + 1} / {profile.photos.length}
                </span>
              </>
            )}
          </div>
        </div>
      </div>
    );
  };

  const renderCandidateDetailsContent = () => (
    <dl className={styles.detailsList}>
      {profile.candidateDetails.map((row) => (
        <div key={row.id} className={styles.detailItemRow}>
          <dt className={styles.detailLabel}>{row.label}</dt>
          <dd className={styles.detailValue}>{row.value}</dd>
        </div>
      ))}
    </dl>
  );

  const renderEmploymentContent = () =>
    profile.employment.map((emp) => (
      <div key={emp.id} className={styles.structuredCard}>
        <dl className={styles.detailsList}>
          <div className={styles.detailItemRow}>
            <dt className={styles.detailLabel}>Designation</dt>
            <dd className={styles.detailValue}>{emp.designation || "—"}</dd>
          </div>
          {emp.employer && (
            <div className={styles.detailItemRow}>
              <dt className={styles.detailLabel}>Employer</dt>
              <dd className={styles.detailValue}>{emp.employer}</dd>
            </div>
          )}
          {emp.location && (
            <div className={styles.detailItemRow}>
              <dt className={styles.detailLabel}>Location</dt>
              <dd className={styles.detailValue}>{emp.location}</dd>
            </div>
          )}
          {(emp.duration || emp.experienceYears) && (
            <div className={styles.detailItemRow}>
              <dt className={styles.detailLabel}>Experience</dt>
              <dd className={styles.detailValue}>
                {emp.duration || emp.experienceYears}
              </dd>
            </div>
          )}
        </dl>
      </div>
    ));

  const renderEducationContent = () =>
    profile.education.map((edu) => (
      <div key={edu.id} className={styles.structuredCard}>
        <dl className={styles.detailsList}>
          <div className={styles.detailItemRow}>
            <dt className={styles.detailLabel}>Qualification</dt>
            <dd className={styles.detailValue}>
              {edu.qualification}
              {edu.specialization ? ` — ${edu.specialization}` : ""}
            </dd>
          </div>
          {edu.institution && (
            <div className={styles.detailItemRow}>
              <dt className={styles.detailLabel}>Institution</dt>
              <dd className={styles.detailValue}>{edu.institution}</dd>
            </div>
          )}
          {edu.graduationYear && (
            <div className={styles.detailItemRow}>
              <dt className={styles.detailLabel}>Year</dt>
              <dd className={styles.detailValue}>{edu.graduationYear}</dd>
            </div>
          )}
        </dl>
      </div>
    ));

  const renderFamilyContent = () => (
    <dl className={styles.detailsList}>
      {profile.familyDetails.map((row) => (
        <div key={row.id} className={styles.detailItemRow}>
          <dt className={styles.detailLabel}>{row.label}</dt>
          <dd className={styles.detailValue}>{row.value}</dd>
        </div>
      ))}
    </dl>
  );

  const renderContactContent = () => (
    <dl className={styles.detailsList}>
      {profile.contactDetails.map((row) => (
        <div key={row.id} className={styles.detailItemRow}>
          <dt className={styles.detailLabel}>{row.label}</dt>
          <dd className={styles.detailValue}>
            <span>{row.value}</span>
            <ContactActionLinks value={row.value} label={row.label} />
          </dd>
        </div>
      ))}
    </dl>
  );

  // Title-only compact card (Contacted tab)
  if (titleOnly) {
    return (
      <article
        className={`${styles.card} ${styles.cardTitleOnly}`}
        data-testid={testId || `profile-view-${profile.profileId}`}
        aria-label={`${profile.fullName} (${profile.candidateIdentity})`}
      >
        {renderIdentityRowContent()}
      </article>
    );
  }

  // Full Profile View modal (unified for Seeker, UnitAdmin, and Public views)
  if (isModal) {
    const resolvedShowNotesSection =
      showNotesSection !== undefined
        ? showNotesSection
        : Boolean(expandedFooter || notesFooter);

    return (
      <article
        className={`${styles.card} ${styles.cardModal} ${
          hasPhotos ? styles.cardModalWithPhotos : ""
        }`}
        data-testid={testId || `profile-modal-content-${profile.profileId}`}
        aria-label={`${profile.fullName} (${profile.candidateIdentity})`}
      >
        {/* ROW 1 — Static Profile Identity Header (Single Close X button at extreme right) */}
        {renderIdentityRowContent({
          showCloseButton: Boolean(onClose),
          onCloseClick: onClose,
          closeAriaLabel: "Close profile view",
          closeTestId: "profile-view-modal-close",
          isModalHeader: true,
        })}

        {/* Independently scrollable content area between fixed header and optional static notes footer */}
        <div
          ref={modalScrollBodyRef}
          className={styles.modalScrollBody}
          data-testid="profile-modal-scroll-body"
        >
          {/* ROW 2 — Single-photo Carousel Gallery or canonical default Bride/Groom portrait */}
          <div
            className={`${styles.photosRow} ${
              hasPhotos
                ? styles.photosRowModalWithPhotos
                : photosLoading
                  ? styles.photosRowModalEmpty
                  : styles.photosRowModalDefault
            }`}
            data-testid="profile-view-row-photos"
          >
            {renderCarousel("modal")}
          </div>

          {/* ROW 3 — Profile Options Row (Contact + contextual actions + rightmost Share) */}
          {(showContactOption || actions || showShare) && (
            <div
              className={styles.optionsRowModal}
              data-testid="profile-view-row-options"
              onClick={(e) => e.stopPropagation()}
            >
              <div className={styles.optionsLeftGroup}>
                {showContactOption && (
                  <button
                    type="button"
                    className={`${styles.optionBtn} ${contactOpen ? styles.optionBtnActive : ""}`}
                    aria-expanded={contactOpen}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (onContactOptionClick) {
                        setContactOpen(true);
                        onContactOptionClick();
                      } else {
                        setContactOpen((prev) => !prev);
                      }
                    }}
                    data-testid="profile-option-contact-btn"
                  >
                    <PhoneCall size={14} aria-hidden="true" />
                    <span>Contact</span>
                  </button>
                )}
                {actions}
              </div>
              {renderShareButton()}
            </div>
          )}

          {/* Contact details revealed ONLY after user clicks Contact (NO permanent Contact Details heading or dropdown) */}
          {showContactOption && contactOpen && (
            <div
              className={styles.contactInlinePanel}
              data-testid="profile-contact-details-panel"
            >
              {!profile.contactDetailsVisible ? (
                <div className={styles.contactEmptyStack}>
                  <p className={styles.noDetailsNote} data-testid="no-contact-info-note">
                    {profile.hasLinkedAccount
                      ? "Contact details are visible once interest has been accepted."
                      : profile.hasAvailableContactInfo
                        ? "Confirm Contact to unlock authorized contact details for this profile."
                        : "No contact information available"}
                  </p>
                  {contactSectionAction}
                </div>
              ) : profile.contactDetails.length === 0 ? (
                <p className={styles.noDetailsNote} data-testid="no-contact-info-note">
                  No contact information available
                </p>
              ) : (
                renderContactContent()
              )}
            </div>
          )}

          {/* All Details expandable row — Strict priority: Candidate -> Employment -> Family -> Education */}
          <div className={styles.sectionBlock} data-testid="profile-view-row-details">
            <button
              type="button"
              className={styles.detailsToggle}
              aria-expanded={moreDetailsOpen}
              onClick={(e) => {
                e.stopPropagation();
                setMoreDetailsOpen((prev) => !prev);
              }}
              data-testid="profile-more-details-toggle"
            >
              <span className={styles.detailsToggleLeft}>
                {moreDetailsOpen ? (
                  <ChevronDown size={16} aria-hidden="true" />
                ) : (
                  <ChevronRight size={16} aria-hidden="true" />
                )}
                <span>All Details</span>
              </span>
              <span className={styles.detailsCountBadge}>
                {extraBioCount > 0 ? `${extraBioCount}` : "0"}
              </span>
            </button>
            {moreDetailsOpen && (
              <div className={styles.modalBioStack} data-testid="profile-view-details-panel">
                {extraBioCount === 0 ? (
                  <p className={styles.noDetailsNote}>
                    No additional biodata details have been added yet.
                  </p>
                ) : (
                  <>
                    {profile.candidateDetails.length > 0 && (
                      <ExpandableBioSection
                        title="Candidate Details"
                        count={profile.candidateDetails.length}
                        defaultOpen={true}
                      >
                        {renderCandidateDetailsContent()}
                      </ExpandableBioSection>
                    )}
                    {profile.employment.length > 0 && (
                      <ExpandableBioSection
                        title="Employment Details"
                        count={profile.employment.length}
                        defaultOpen={true}
                      >
                        {renderEmploymentContent()}
                      </ExpandableBioSection>
                    )}
                    {profile.familyDetails.length > 0 && (
                      <ExpandableBioSection
                        title="Family Details"
                        count={profile.familyDetails.length}
                        defaultOpen={true}
                      >
                        {renderFamilyContent()}
                      </ExpandableBioSection>
                    )}
                    {profile.education.length > 0 && (
                      <ExpandableBioSection
                        title="Education Details"
                        count={profile.education.length}
                        defaultOpen={true}
                      >
                        {renderEducationContent()}
                      </ExpandableBioSection>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          {/* Private Notes and Activity expandable row (only when modal contains Private Notes) */}
          {resolvedShowNotesSection && (
            <div className={styles.sectionBlock} data-testid="profile-view-row-notes">
              <button
                type="button"
                className={styles.detailsToggle}
                aria-expanded={notesOpen}
                onClick={(e) => {
                  e.stopPropagation();
                  setNotesOpen((prev) => !prev);
                }}
                data-testid="profile-notes-section-toggle"
              >
                <span className={styles.detailsToggleLeft}>
                  {notesOpen ? (
                    <ChevronDown size={16} aria-hidden="true" />
                  ) : (
                    <ChevronRight size={16} aria-hidden="true" />
                  )}
                  <span>Private Notes and Activity</span>
                </span>
              </button>
              {notesOpen && (
                <div
                  className={styles.expandedFooter}
                  data-testid="profile-notes-section-panel"
                  onClick={(e) => e.stopPropagation()}
                >
                  {expandedFooter ? (
                    expandedFooter
                  ) : (
                    <p className={styles.noDetailsNote} style={{ padding: "0.85rem 1rem" }}>
                      Save, Contact, or Send Interest on this profile to begin recording
                      private notes and activity.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Static bottom notes footer — ONLY rendered when modal contains Private Notes composer */}
        {notesFooter && (
          <div
            className={styles.modalStaticFooter}
            data-testid="profile-modal-static-footer"
            onClick={(e) => e.stopPropagation()}
          >
            {notesFooter}
          </div>
        )}

        {renderFullscreenPreview()}
        {shareUnit && !onShareClick && (
          <ShareProfileModal
            open={shareModalOpen}
            profile={profile}
            unit={shareUnit}
            allowPublicNotesOption={allowPublicNotesOption}
            onClose={() => setShareModalOpen(false)}
          />
        )}
      </article>
    );
  }

  // Listing Card Mode (clicking anywhere on card including photo opens Profile View, NEVER Photo View)
  return (
    <article
      className={`${styles.card} ${isPrimary ? styles.cardPrimary : ""} ${
        hasPhotos ? styles.cardWithPhotos : styles.cardWithoutPhotos
      } ${onNameClick ? styles.cardClickable : ""}`}
      data-testid={testId || `profile-view-${profile.profileId}`}
      aria-label={`${profile.fullName} (${profile.candidateIdentity})`}
      onClick={onNameClick ? () => onNameClick(profile) : undefined}
    >
      {/* ROW 1 — Identity / Title Row (min-height: 75px) */}
      {collapsedToIdentity && !onNameClick ? (
        <button
          type="button"
          className={styles.identityRowButton}
          aria-expanded={identityExpanded}
          onClick={handleToggleIdentity}
          data-testid="profile-view-identity-toggle"
        >
          {renderIdentityRowContent()}
        </button>
      ) : (
        renderIdentityRowContent()
      )}

      {showFullCard && (
        <>
          {/* ROW 2 — Photo Carousel or canonical default Bride/Groom portrait */}
          <div
            className={`${styles.photosRow} ${
              hasPhotos
                ? styles.photosRowCardWithPhotos
                : photosLoading
                  ? styles.photosRowCardEmpty
                  : styles.photosRowCardDefault
            }`}
            data-testid="profile-view-row-photos"
          >
            {renderCarousel("card")}
          </div>

          {/* Optional inline More Details (e.g. My Profile) */}
          {!hideInlineDetails && (
            <div className={styles.detailsRow} data-testid="profile-view-row-details">
              <button
                type="button"
                className={styles.detailsToggle}
                aria-expanded={moreDetailsOpen}
                aria-controls={`more-details-${profile.profileId}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setMoreDetailsOpen((prev) => !prev);
                }}
              >
                <span className={styles.detailsToggleLeft}>
                  {moreDetailsOpen ? (
                    <ChevronDown size={16} aria-hidden="true" />
                  ) : (
                    <ChevronRight size={16} aria-hidden="true" />
                  )}
                  <span>All Details</span>
                </span>
                <span className={styles.detailsCountBadge}>
                  {totalCardDetailsCount}
                </span>
              </button>

              {moreDetailsOpen && (
                <div
                  id={`more-details-${profile.profileId}`}
                  className={styles.detailsPanel}
                  data-testid="profile-view-details-panel"
                >
                  {totalCardDetailsCount === 0 ? (
                    <p className={styles.noDetailsNote}>
                      No additional biodata details have been added yet.
                    </p>
                  ) : (
                    <>
                      {profile.candidateDetails.length > 0 && (
                        <div className={styles.detailsSection}>
                          <h4 className={styles.detailsSectionTitle}>Candidate Details</h4>
                          {renderCandidateDetailsContent()}
                        </div>
                      )}
                      {profile.employment.length > 0 && (
                        <div className={styles.detailsSection}>
                          <h4 className={styles.detailsSectionTitle}>Employment Details</h4>
                          {renderEmploymentContent()}
                        </div>
                      )}
                      {profile.familyDetails.length > 0 && (
                        <div className={styles.detailsSection}>
                          <h4 className={styles.detailsSectionTitle}>Family Details</h4>
                          {renderFamilyContent()}
                        </div>
                      )}
                      {profile.education.length > 0 && (
                        <div className={styles.detailsSection}>
                          <h4 className={styles.detailsSectionTitle}>Education Details</h4>
                          {renderEducationContent()}
                        </div>
                      )}
                      {profile.contactDetailsVisible && profile.contactDetails.length > 0 && (
                        <div className={styles.detailsSection}>
                          <h4 className={styles.detailsSectionTitle}>Contact Details</h4>
                          {renderContactContent()}
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ROW 3 — Options Row (min-height: 75px, Share always rightmost when enabled) */}
          {(actions || showShare) && (
            <div
              className={styles.actionsRowCard}
              data-testid="profile-view-row-actions"
              onClick={(e) => e.stopPropagation()}
            >
              {actions}
              {renderShareButton()}
            </div>
          )}

          {expandedFooter && (
            <div className={styles.expandedFooter} onClick={(e) => e.stopPropagation()}>
              {expandedFooter}
            </div>
          )}
        </>
      )}

      {shareUnit && !onShareClick && (
        <ShareProfileModal
          open={shareModalOpen}
          profile={profile}
          unit={shareUnit}
          allowPublicNotesOption={allowPublicNotesOption}
          onClose={() => setShareModalOpen(false)}
        />
      )}
    </article>
  );
}
