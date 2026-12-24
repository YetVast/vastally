"use client";

import { useEffect, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Image as ImageIcon,
  Lock,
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
   * When provided, clicking the profile name opens the shared Profile View modal
   * instead of toggling inline expansion.
   */
  onNameClick?: (profile: CandidateProfileCardDto) => void;
  /**
   * Rendering mode:
   * - "card": compact 4-row listing card (default)
   * - "modal": full Profile View inside modal with individually expandable bio-data sections
   */
  variant?: "card" | "modal";
  /** Optionally hide inline Row 3 details on compact cards when a modal displays full bio-data */
  hideInlineDetails?: boolean;
  /** Row 4 contextual action controls */
  actions?: React.ReactNode;
  /** Optional content rendered directly below Row 4 when expanded (e.g. AllianceActivityPanel) */
  expandedFooter?: React.ReactNode;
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
        onClick={() => setOpen((prev) => !prev)}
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
 * Shared 4-row Candidate Profile View reused across My Profile, all Matches / Contacted /
 * Saved / Hidden listings, and the shared Profile View modal.
 *
 * Row 1 — Candidate Identity (Full Name, Bride/Groom label, Birth YYYY-Mmm, status badges)
 * Row 2 — Photos (horizontal scroll, original aspect ratio, click to preview larger)
 * Row 3 — Bio-Data (expandable dropdown / sections, contact details subject to authorization)
 * Row 4 — Contextual Actions
 */
export function SeekerProfileView({
  profile,
  isPrimary = false,
  collapsedToIdentity = false,
  defaultIdentityExpanded = false,
  onIdentityToggle,
  onNameClick,
  variant = "card",
  hideInlineDetails = false,
  actions,
  expandedFooter,
  showProfileTypeBadge = false,
  showStatusBadge = false,
  showLinkageBadge = false,
  testId,
}: SeekerProfileViewProps) {
  const [identityExpanded, setIdentityExpanded] = useState(
    !collapsedToIdentity || defaultIdentityExpanded
  );
  const [moreDetailsOpen, setMoreDetailsOpen] = useState(false);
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

  const extraCount =
    profile.candidateDetails.length +
    profile.employment.length +
    profile.education.length +
    profile.familyDetails.length +
    (profile.contactDetailsVisible ? profile.contactDetails.length : 0);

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

  const nameElement = onNameClick ? (
    <button
      type="button"
      className={styles.fullNameButton}
      data-testid="profile-name-trigger"
      onClick={(e) => {
        e.stopPropagation();
        onNameClick(profile);
      }}
    >
      {profile.fullName}
    </button>
  ) : (
    <span className={styles.fullName}>{profile.fullName}</span>
  );

  const identityInner = (
    <div
      className={`${styles.identityRow} ${!showFullCard ? styles.identityRowCompactOnly : ""}`}
      data-testid="profile-view-row-identity"
    >
      <div className={styles.nameCol} data-testid="profile-view-name-col">
        {nameElement}
        {showProfileTypeBadge && (
          <span className={styles.profileTypeChip}>{profile.candidateIdentity}</span>
        )}
        {showStatusBadge && (
          <span className={`${styles.statusBadge} ${statusClass}`} data-testid="profile-status-badge">
            {statusLabel}
          </span>
        )}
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

      <div className={styles.birthCol} data-testid="profile-view-birth-col">
        <span className={styles.birthText}>
          {profile.birthYearMonthDisplay || "—"}
        </span>
        {collapsedToIdentity && !onNameClick && (
          <span className={styles.compactChevron} aria-hidden="true">
            {identityExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
          </span>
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
        <span className={styles.structuredCardTitle}>{emp.designation}</span>
        {(emp.employer || emp.location) && (
          <span className={styles.structuredCardMeta}>
            {[emp.employer, emp.location].filter(Boolean).join(", ")}
          </span>
        )}
        {(emp.duration || emp.experienceYears) && (
          <span className={styles.structuredCardMeta}>
            {emp.duration || emp.experienceYears}
          </span>
        )}
      </div>
    ));

  const renderEducationContent = () =>
    profile.education.map((edu) => (
      <div key={edu.id} className={styles.structuredCard}>
        <span className={styles.structuredCardTitle}>
          {edu.qualification}
          {edu.specialization ? ` — ${edu.specialization}` : ""}
        </span>
        {(edu.institution || edu.graduationYear) && (
          <span className={styles.structuredCardMeta}>
            {[edu.institution, edu.graduationYear].filter(Boolean).join(" • ")}
          </span>
        )}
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

  return (
    <article
      className={`${styles.card} ${isPrimary ? styles.cardPrimary : ""} ${isModal ? styles.cardModal : ""}`}
      data-testid={testId || `profile-view-${profile.profileId}`}
      aria-label={`${profile.fullName} (${profile.candidateIdentity})`}
    >
      {/* ROW 1 — Candidate Identity */}
      {collapsedToIdentity && !onNameClick && !isModal ? (
        <button
          type="button"
          className={styles.identityRowButton}
          aria-expanded={identityExpanded}
          onClick={handleToggleIdentity}
          data-testid="profile-view-identity-toggle"
        >
          {identityInner}
        </button>
      ) : (
        identityInner
      )}

      {showFullCard && (
        <>
          {/* ROW 2 — Photos (horizontal scrolling, original aspect ratio, click for preview) */}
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
                      className={`${styles.photoThumbButton} ${isModal ? styles.photoThumbModal : ""}`}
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

          {/* ROW 3 — Bio-Data (expandable sections in modal; More Details dropdown on cards) */}
          {!hideInlineDetails && (
            <div className={styles.detailsRow} data-testid="profile-view-row-details">
              {isModal ? (
                <div className={styles.modalBioStack} data-testid="profile-view-details-panel">
                  {extraCount === 0 ? (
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
                      {profile.contactDetailsVisible && profile.contactDetails.length > 0 && (
                        <ExpandableBioSection
                          title="Contact Details"
                          count={profile.contactDetails.length}
                          defaultOpen={true}
                        >
                          {renderContactContent()}
                        </ExpandableBioSection>
                      )}
                    </>
                  )}
                </div>
              ) : (
                <>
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
                      {extraCount > 0 ? `${extraCount} item${extraCount === 1 ? "" : "s"}` : "None"}
                    </span>
                  </button>

                  {moreDetailsOpen && (
                    <div
                      id={`more-details-${profile.profileId}`}
                      className={styles.detailsPanel}
                      data-testid="profile-view-details-panel"
                    >
                      {extraCount === 0 ? (
                        <p className={styles.noDetailsNote}>
                          No additional biodata details have been added yet.
                        </p>
                      ) : (
                        <>
                          {profile.candidateDetails.length > 0 && (
                            <div className={styles.detailsSection}>
                              <h4 className={styles.detailsSectionTitle}>Personal Details</h4>
                              {renderCandidateDetailsContent()}
                            </div>
                          )}

                          {profile.employment.length > 0 && (
                            <div className={styles.detailsSection}>
                              <h4 className={styles.detailsSectionTitle}>Employment</h4>
                              {renderEmploymentContent()}
                            </div>
                          )}

                          {profile.education.length > 0 && (
                            <div className={styles.detailsSection}>
                              <h4 className={styles.detailsSectionTitle}>Education</h4>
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
                </>
              )}
            </div>
          )}

          {/* ROW 4 — Contextual Actions */}
          {actions && (
            <div
              className={styles.actionsRow}
              data-testid="profile-view-row-actions"
              onClick={(e) => e.stopPropagation()}
            >
              {actions}
            </div>
          )}

          {/* Optional expanded activity/comments slot (kept below Row 4) */}
          {expandedFooter && (
            <div className={styles.expandedFooter} onClick={(e) => e.stopPropagation()}>
              {expandedFooter}
            </div>
          )}
        </>
      )}

      {activePhoto && (
        <div
          className={styles.lightboxBackdrop}
          role="dialog"
          aria-modal="true"
          aria-label={`Photo preview: ${activePhoto.originalFileName}`}
          onClick={(e) => {
            e.stopPropagation();
            setActivePhoto(null);
          }}
        >
          <div className={styles.lightboxDialog} onClick={(e) => e.stopPropagation()}>
            <div className={styles.lightboxHeader}>
              <span className={styles.lightboxTitle}>{activePhoto.originalFileName}</span>
              <button
                type="button"
                className={styles.lightboxCloseBtn}
                onClick={(e) => {
                  e.stopPropagation();
                  setActivePhoto(null);
                }}
                aria-label="Close photo preview"
              >
                <X size={15} aria-hidden="true" />
                <span>Close</span>
              </button>
            </div>
            <div className={styles.lightboxBody}>
              <img
                src={activePhoto.previewUrl}
                alt={activePhoto.originalFileName}
                className={styles.lightboxImg}
              />
            </div>
          </div>
        </div>
      )}
    </article>
  );
}
