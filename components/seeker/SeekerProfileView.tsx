"use client";

import { useEffect, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Image as ImageIcon,
  Lock,
  MessageSquare,
  PhoneCall,
  ShieldCheck,
  Star,
  UserX,
  X,
} from "lucide-react";
import { ContactActionLinks } from "@/components/document/ContactActionLinks";
import type { CandidateProfileCardDto, MatchPhotoDto } from "@/types/alliance";
import styles from "./SeekerProfileView.module.css";

interface SeekerProfileViewProps {
  profile: CandidateProfileCardDto;
  /** Shows primary star badge on Row 1 when true */
  isPrimary?: boolean;
  /**
   * When true, renders ONLY Row 1 initially (used for compact lists).
   * Clicking Row 1 toggles the full 4-row Profile View + footer.
   */
  collapsedToIdentity?: boolean;
  defaultIdentityExpanded?: boolean;
  onIdentityToggle?: (expanded: boolean) => void;
  /**
   * When provided, clicking ANYWHERE on the identity/title row opens the shared
   * Profile View modal. Action buttons use `stopPropagation()` so they never trigger this.
   */
  onNameClick?: (profile: CandidateProfileCardDto) => void;
  /**
   * Rendering mode:
   * - "card": compact listing card (default)
   * - "modal": 6-row Profile View modal layout with sticky identity header
   */
  variant?: "card" | "modal";
  /** Optional close handler rendered as the extreme-right Close button in modal identity header */
  onClose?: () => void;
  /** Optionally hide inline Row 3 details on compact cards when a modal displays full bio-data */
  hideInlineDetails?: boolean;
  /** Contextual action controls (Send Interest, Save, Hide, Unhide, etc.) */
  actions?: React.ReactNode;
  /** Private Notes and Activity slot rendered in Row 6 (shared state with Notes option) */
  expandedFooter?: React.ReactNode;
  /** Optional: allow opening Contact Details automatically (still false by default) */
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
 * Shared Profile View component reused across My Profile, all listing cards,
 * and the 6-row Profile View modal.
 *
 * Modal layout:
 *  Row 1 — Static/sticky Profile Identity header (name, Bride/Groom, status, birth YYYY-Mmm badge, Close)
 *  Row 2 — Photo Gallery (~50% height, centered empty state, full-screen preview w/ identity row)
 *  Row 3 — Options row (Notes, Contact + contextual actions)
 *  Row 4 — Expandable Contact Details (collapsed by default)
 *  Row 5 — Expandable More Details (collapsed by default; independently expandable 30:70 sections)
 *  Row 6 — Expandable Private Notes and Activity (shared state with Options -> Notes)
 */
export function SeekerProfileView({
  profile,
  isPrimary = false,
  collapsedToIdentity = false,
  defaultIdentityExpanded = false,
  onIdentityToggle,
  onNameClick,
  variant = "card",
  onClose,
  hideInlineDetails = false,
  actions,
  expandedFooter,
  defaultContactOpen = false,
  showProfileTypeBadge = false,
  showStatusBadge = false,
  showLinkageBadge = false,
  testId,
}: SeekerProfileViewProps) {
  const [identityExpanded, setIdentityExpanded] = useState(
    !collapsedToIdentity || defaultIdentityExpanded
  );
  const [moreDetailsOpen, setMoreDetailsOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(defaultContactOpen);
  const [notesOpen, setNotesOpen] = useState(false);
  const [activePhoto, setActivePhoto] = useState<MatchPhotoDto | null>(null);
  const [failedPhotoIds, setFailedPhotoIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!activePhoto) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setActivePhoto(null);
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [activePhoto]);

  const isModal = variant === "modal";
  const showFullCard = isModal || !collapsedToIdentity || identityExpanded;

  const extraBioCount =
    profile.candidateDetails.length +
    profile.employment.length +
    profile.education.length +
    profile.familyDetails.length;

  const totalCardDetailsCount =
    extraBioCount + (profile.contactDetailsVisible ? profile.contactDetails.length : 0);

  const handleToggleIdentity = () => {
    const next = !identityExpanded;
    setIdentityExpanded(next);
    onIdentityToggle?.(next);
  };

  const statusLabel =
    profile.status === "VERIFIED"
      ? "Verified"
      : profile.status === "IGNORED"
        ? "Ignored"
        : "Pending";

  const statusClass =
    profile.status === "VERIFIED"
      ? styles.statusVerified
      : profile.status === "IGNORED"
        ? styles.statusIgnored
        : styles.statusPending;

  const renderIdentityRowContent = (opts?: {
    showCloseButton?: boolean;
    onCloseClick?: () => void;
    closeAriaLabel?: string;
    closeTestId?: string;
  }) => (
    <div
      className={`${styles.identityRow} ${!showFullCard ? styles.identityRowCompactOnly : ""} ${
        opts?.showCloseButton ? styles.identityRowSticky : ""
      } ${onNameClick && !isModal ? styles.identityRowClickable : ""}`}
      data-testid="profile-view-row-identity"
      onClick={
        onNameClick && !isModal
          ? (e) => {
              e.stopPropagation();
              onNameClick(profile);
            }
          : undefined
      }
      role={onNameClick && !isModal ? "button" : undefined}
      tabIndex={onNameClick && !isModal ? 0 : undefined}
      aria-label={
        onNameClick && !isModal
          ? `Open profile details for ${profile.fullName}`
          : undefined
      }
      onKeyDown={
        onNameClick && !isModal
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
        {onNameClick && !isModal ? (
          <span className={styles.fullNameButton} data-testid="profile-name-trigger">
            {profile.fullName}
          </span>
        ) : (
          <span className={styles.fullName}>{profile.fullName}</span>
        )}
        {showProfileTypeBadge && (
          <span className={styles.profileTypeChip}>{profile.candidateIdentity}</span>
        )}
        {showStatusBadge && (
          <span
            className={`${styles.statusBadge} ${statusClass}`}
            data-testid="profile-status-badge"
          >
            {statusLabel}
          </span>
        )}
        <span
          className={styles.birthBadge}
          data-testid="profile-view-birth-col"
        >
          {profile.birthYearMonthDisplay || "—"}
        </span>
        {showLinkageBadge &&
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
        {profile.isPrivateProfile && (
          <span className={styles.privateBadge} data-testid="private-profile-badge">
            <Lock size={11} aria-hidden="true" />
            Private
          </span>
        )}
      </div>

      <div className={styles.identityRightCol}>
        {collapsedToIdentity && !onNameClick && !isModal && (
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
            <X size={16} aria-hidden="true" />
            <span className={styles.closeBtnText}>Close</span>
          </button>
        )}
      </div>
    </div>
  );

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

  if (isModal) {
    return (
      <article
        className={`${styles.card} ${styles.cardModal}`}
        data-testid={testId || `profile-modal-content-${profile.profileId}`}
        aria-label={`${profile.fullName} (${profile.candidateIdentity})`}
      >
        {/* ROW 1 — Static / Sticky Profile Identity Header */}
        {renderIdentityRowContent({
          showCloseButton: Boolean(onClose),
          onCloseClick: onClose,
          closeAriaLabel: "Close profile view",
          closeTestId: "profile-view-modal-close",
        })}

        {/* Scrollable body for Rows 2 through 6 */}
        <div className={styles.modalScrollBody} data-testid="profile-modal-scroll-body">
          {/* ROW 2 — Photo Gallery (~50% height, centered empty state) */}
          <div
            className={`${styles.photosRow} ${styles.photosRowModal}`}
            data-testid="profile-view-row-photos"
          >
            {profile.photos.length === 0 ? (
              <div className={styles.photoEmptyStateCentered} data-testid="photos-empty-centered">
                <ImageIcon size={24} aria-hidden="true" />
                <span>No photos added yet.</span>
              </div>
            ) : (
              <div
                className={styles.photosGalleryModal}
                role="region"
                aria-label={`${profile.fullName} photos`}
              >
                {profile.photos.map((photo) => {
                  const failed = Boolean(failedPhotoIds[photo.fileId]);
                  return (
                    <button
                      key={photo.fileId}
                      type="button"
                      className={styles.photoThumbModal}
                      onClick={(e) => {
                        e.stopPropagation();
                        setActivePhoto(photo);
                      }}
                      aria-label={`View photo ${photo.originalFileName}`}
                    >
                      {failed ? (
                        <ImageIcon size={26} color="var(--muted-foreground)" aria-hidden="true" />
                      ) : (
                        <img
                          src={photo.previewUrl}
                          alt={photo.originalFileName}
                          className={styles.photoThumbImg}
                          loading="lazy"
                          onError={() =>
                            setFailedPhotoIds((prev) => ({
                              ...prev,
                              [photo.fileId]: true,
                            }))
                          }
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* ROW 3 — Options Row (Notes, Contact, and contextual actions) */}
          <div className={styles.optionsRow} data-testid="profile-view-row-options">
            <div className={styles.optionsGroup}>
              <button
                type="button"
                className={`${styles.optionBtn} ${notesOpen ? styles.optionBtnActive : ""}`}
                aria-expanded={notesOpen}
                onClick={(e) => {
                  e.stopPropagation();
                  setNotesOpen((prev) => !prev);
                }}
                data-testid="profile-option-notes-btn"
              >
                <MessageSquare size={14} aria-hidden="true" />
                <span>Notes</span>
              </button>
              <button
                type="button"
                className={`${styles.optionBtn} ${contactOpen ? styles.optionBtnActive : ""}`}
                aria-expanded={contactOpen}
                onClick={(e) => {
                  e.stopPropagation();
                  setContactOpen((prev) => !prev);
                }}
                data-testid="profile-option-contact-btn"
              >
                <PhoneCall size={14} aria-hidden="true" />
                <span>Contact Details</span>
              </button>
            </div>
            {actions && (
              <div
                className={styles.modalContextualActions}
                data-testid="profile-view-row-actions"
                onClick={(e) => e.stopPropagation()}
              >
                {actions}
              </div>
            )}
          </div>

          {/* ROW 4 — Expandable Contact Details (collapsed by default) */}
          <div className={styles.sectionBlock} data-testid="profile-view-row-contact">
            <button
              type="button"
              className={styles.detailsToggle}
              aria-expanded={contactOpen}
              onClick={(e) => {
                e.stopPropagation();
                setContactOpen((prev) => !prev);
              }}
              data-testid="profile-contact-details-toggle"
            >
              <span className={styles.detailsToggleLeft}>
                {contactOpen ? (
                  <ChevronDown size={16} aria-hidden="true" />
                ) : (
                  <ChevronRight size={16} aria-hidden="true" />
                )}
                <span>Contact Details</span>
              </span>
              <span className={styles.detailsCountBadge}>
                {profile.contactDetailsVisible && profile.contactDetails.length > 0
                  ? `${profile.contactDetails.length} item${profile.contactDetails.length === 1 ? "" : "s"}`
                  : "Collapsed"}
              </span>
            </button>
            {contactOpen && (
              <div className={styles.detailsPanel} data-testid="profile-contact-details-panel">
                {!profile.contactDetailsVisible ? (
                  <p className={styles.noDetailsNote}>
                    {profile.hasLinkedAccount
                      ? "Contact details are visible once interest has been accepted."
                      : profile.hasAvailableContactInfo
                        ? "Click Contact to view authorized contact details for this profile."
                        : "No contact information is available for this profile."}
                  </p>
                ) : profile.contactDetails.length === 0 ? (
                  <p className={styles.noDetailsNote}>
                    No contact information is available for this profile.
                  </p>
                ) : (
                  renderContactContent()
                )}
              </div>
            )}
          </div>

          {/* ROW 5 — Expandable More Details (collapsed by default; independently expandable 30:70 sections) */}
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
                <span>More Details</span>
              </span>
              <span className={styles.detailsCountBadge}>
                {extraBioCount > 0 ? `${extraBioCount} item${extraBioCount === 1 ? "" : "s"}` : "None"}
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
                        defaultOpen={false}
                      >
                        {renderCandidateDetailsContent()}
                      </ExpandableBioSection>
                    )}
                    {profile.employment.length > 0 && (
                      <ExpandableBioSection
                        title="Employment Details"
                        count={profile.employment.length}
                        defaultOpen={false}
                      >
                        {renderEmploymentContent()}
                      </ExpandableBioSection>
                    )}
                    {profile.education.length > 0 && (
                      <ExpandableBioSection
                        title="Education Details"
                        count={profile.education.length}
                        defaultOpen={false}
                      >
                        {renderEducationContent()}
                      </ExpandableBioSection>
                    )}
                    {profile.familyDetails.length > 0 && (
                      <ExpandableBioSection
                        title="Family Details"
                        count={profile.familyDetails.length}
                        defaultOpen={false}
                      >
                        {renderFamilyContent()}
                      </ExpandableBioSection>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          {/* ROW 6 — Expandable Private Notes and Activity (shared state with Options -> Notes) */}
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
        </div>

        {/* Full-screen photo preview displaying the profile identity row at the top */}
        {activePhoto && (
          <div
            className={styles.lightboxBackdrop}
            role="dialog"
            aria-modal="true"
            aria-label={`Photo preview: ${activePhoto.originalFileName}`}
            data-testid="fullscreen-photo-preview"
            onClick={(e) => {
              e.stopPropagation();
              setActivePhoto(null);
            }}
          >
            <div className={styles.lightboxFullscreen} onClick={(e) => e.stopPropagation()}>
              {renderIdentityRowContent({
                showCloseButton: true,
                onCloseClick: () => setActivePhoto(null),
                closeAriaLabel: "Close photo preview",
                closeTestId: "fullscreen-photo-close",
              })}
              <div className={styles.lightboxBodyFullscreen}>
                <img
                  src={activePhoto.previewUrl}
                  alt={activePhoto.originalFileName}
                  className={styles.lightboxImgFullscreen}
                />
              </div>
            </div>
          </div>
        )}
      </article>
    );
  }

  // Standard compact card mode (Matches listings & My Profile)
  return (
    <article
      className={`${styles.card} ${isPrimary ? styles.cardPrimary : ""}`}
      data-testid={testId || `profile-view-${profile.profileId}`}
      aria-label={`${profile.fullName} (${profile.candidateIdentity})`}
    >
      {/* ROW 1 — Entire identity row clickable when onNameClick is provided */}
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
          {/* ROW 2 — Photos */}
          <div className={styles.photosRow} data-testid="profile-view-row-photos">
            {profile.photos.length === 0 ? (
              <div className={styles.photoEmptyState}>
                <ImageIcon size={16} aria-hidden="true" />
                <span>No photos added yet.</span>
              </div>
            ) : (
              <div
                className={styles.photosRail}
                role="region"
                aria-label={`${profile.fullName} photos`}
              >
                {profile.photos.map((photo) => {
                  const failed = Boolean(failedPhotoIds[photo.fileId]);
                  return (
                    <button
                      key={photo.fileId}
                      type="button"
                      className={styles.photoThumbButton}
                      onClick={(e) => {
                        e.stopPropagation();
                        setActivePhoto(photo);
                      }}
                      aria-label={`View photo ${photo.originalFileName}`}
                    >
                      {failed ? (
                        <ImageIcon size={22} color="var(--muted-foreground)" aria-hidden="true" />
                      ) : (
                        <img
                          src={photo.previewUrl}
                          alt={photo.originalFileName}
                          className={styles.photoThumbImg}
                          loading="lazy"
                          onError={() =>
                            setFailedPhotoIds((prev) => ({
                              ...prev,
                              [photo.fileId]: true,
                            }))
                          }
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* ROW 3 — Inline More Details (hidden on Matches cards where modal displays details) */}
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
                  <span>More Details</span>
                </span>
                <span className={styles.detailsCountBadge}>
                  {totalCardDetailsCount > 0
                    ? `${totalCardDetailsCount} item${totalCardDetailsCount === 1 ? "" : "s"}`
                    : "None"}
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
                      {profile.education.length > 0 && (
                        <div className={styles.detailsSection}>
                          <h4 className={styles.detailsSectionTitle}>Education Details</h4>
                          {renderEducationContent()}
                        </div>
                      )}
                      {profile.familyDetails.length > 0 && (
                        <div className={styles.detailsSection}>
                          <h4 className={styles.detailsSectionTitle}>Family Details</h4>
                          {renderFamilyContent()}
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

          {/* Contextual Actions */}
          {actions && (
            <div
              className={styles.actionsRow}
              data-testid="profile-view-row-actions"
              onClick={(e) => e.stopPropagation()}
            >
              {actions}
            </div>
          )}

          {expandedFooter && (
            <div className={styles.expandedFooter} onClick={(e) => e.stopPropagation()}>
              {expandedFooter}
            </div>
          )}
        </>
      )}

      {/* Full-screen photo preview from card thumbnail */}
      {activePhoto && (
        <div
          className={styles.lightboxBackdrop}
          role="dialog"
          aria-modal="true"
          aria-label={`Photo preview: ${activePhoto.originalFileName}`}
          data-testid="fullscreen-photo-preview"
          onClick={(e) => {
            e.stopPropagation();
            setActivePhoto(null);
          }}
        >
          <div className={styles.lightboxFullscreen} onClick={(e) => e.stopPropagation()}>
            {renderIdentityRowContent({
              showCloseButton: true,
              onCloseClick: () => setActivePhoto(null),
              closeAriaLabel: "Close photo preview",
              closeTestId: "fullscreen-photo-close",
            })}
            <div className={styles.lightboxBodyFullscreen}>
              <img
                src={activePhoto.previewUrl}
                alt={activePhoto.originalFileName}
                className={styles.lightboxImgFullscreen}
              />
            </div>
          </div>
        </div>
      )}
    </article>
  );
}
