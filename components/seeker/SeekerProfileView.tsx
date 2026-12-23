"use client";

import { useEffect, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Image as ImageIcon,
  Lock,
  Star,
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
   * When true, renders ONLY Row 1 initially (used for Sent Interest, Saved Matches,
   * and Contacted lists). Clicking Row 1 toggles the full 4-row Profile View + footer.
   */
  collapsedToIdentity?: boolean;
  defaultIdentityExpanded?: boolean;
  onIdentityToggle?: (expanded: boolean) => void;
  /** Row 4 contextual action controls */
  actions?: React.ReactNode;
  /** Optional content rendered directly below Row 4 when expanded (e.g. AllianceActivityPanel) */
  expandedFooter?: React.ReactNode;
  showProfileTypeBadge?: boolean;
  testId?: string;
}

/**
 * Shared 4-row Candidate Profile View reused across My Profile and all five Matches sections.
 *
 * Row 1 — Candidate Identity (70% Full Name | 30% Birth YYYY-Mmm, hidden horizontal scroll)
 * Row 2 — Photos (horizontal scroll, no auto-scroll, image-only lightbox preview)
 * Row 3 — More Details (expandable dropdown, collapsed by default)
 * Row 4 — Contextual Actions
 */
export function SeekerProfileView({
  profile,
  isPrimary = false,
  collapsedToIdentity = false,
  defaultIdentityExpanded = false,
  onIdentityToggle,
  actions,
  expandedFooter,
  showProfileTypeBadge = false,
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
      if (e.key === "Escape") setActivePhoto(null);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [activePhoto]);

  const showFullCard = !collapsedToIdentity || identityExpanded;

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

  const identityInner = (
    <div
      className={`${styles.identityRow} ${!showFullCard ? styles.identityRowCompactOnly : ""}`}
      data-testid="profile-view-row-identity"
    >
      <div className={styles.nameCol} data-testid="profile-view-name-col">
        <span className={styles.fullName}>{profile.fullName}</span>
        {showProfileTypeBadge && (
          <span className={styles.profileTypeChip}>{profile.candidateIdentity}</span>
        )}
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
        {collapsedToIdentity && (
          <span className={styles.compactChevron} aria-hidden="true">
            {identityExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
          </span>
        )}
      </div>
    </div>
  );

  return (
    <article
      className={`${styles.card} ${isPrimary ? styles.cardPrimary : ""}`}
      data-testid={testId || `profile-view-${profile.profileId}`}
      aria-label={`${profile.fullName} (${profile.candidateIdentity})`}
    >
      {/* ROW 1 — Candidate Identity */}
      {collapsedToIdentity ? (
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
          {/* ROW 2 — Photos (horizontal scrolling, no automatic scrolling) */}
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
                      onClick={() => setActivePhoto(photo)}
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

          {/* ROW 3 — More Details (collapsed by default) */}
          <div className={styles.detailsRow} data-testid="profile-view-row-details">
            <button
              type="button"
              className={styles.detailsToggle}
              aria-expanded={moreDetailsOpen}
              aria-controls={`more-details-${profile.profileId}`}
              onClick={() => setMoreDetailsOpen((prev) => !prev)}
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
                        <dl className={styles.detailsList}>
                          {profile.candidateDetails.map((row) => (
                            <div key={row.id} className={styles.detailItemRow}>
                              <dt className={styles.detailLabel}>{row.label}</dt>
                              <dd className={styles.detailValue}>{row.value}</dd>
                            </div>
                          ))}
                        </dl>
                      </div>
                    )}

                    {profile.employment.length > 0 && (
                      <div className={styles.detailsSection}>
                        <h4 className={styles.detailsSectionTitle}>Employment</h4>
                        {profile.employment.map((emp) => (
                          <div key={emp.id} className={styles.structuredCard}>
                            <span className={styles.structuredCardTitle}>
                              {emp.designation}
                            </span>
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
                        ))}
                      </div>
                    )}

                    {profile.education.length > 0 && (
                      <div className={styles.detailsSection}>
                        <h4 className={styles.detailsSectionTitle}>Education</h4>
                        {profile.education.map((edu) => (
                          <div key={edu.id} className={styles.structuredCard}>
                            <span className={styles.structuredCardTitle}>
                              {edu.qualification}
                              {edu.specialization ? ` — ${edu.specialization}` : ""}
                            </span>
                            {(edu.institution || edu.graduationYear) && (
                              <span className={styles.structuredCardMeta}>
                                {[edu.institution, edu.graduationYear]
                                  .filter(Boolean)
                                  .join(" • ")}
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {profile.familyDetails.length > 0 && (
                      <div className={styles.detailsSection}>
                        <h4 className={styles.detailsSectionTitle}>Family Details</h4>
                        <dl className={styles.detailsList}>
                          {profile.familyDetails.map((row) => (
                            <div key={row.id} className={styles.detailItemRow}>
                              <dt className={styles.detailLabel}>{row.label}</dt>
                              <dd className={styles.detailValue}>{row.value}</dd>
                            </div>
                          ))}
                        </dl>
                      </div>
                    )}

                    {profile.contactDetailsVisible && profile.contactDetails.length > 0 && (
                      <div className={styles.detailsSection}>
                        <h4 className={styles.detailsSectionTitle}>Contact Details</h4>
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
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          {/* ROW 4 — Contextual Actions */}
          {actions && (
            <div className={styles.actionsRow} data-testid="profile-view-row-actions">
              {actions}
            </div>
          )}

          {/* Optional expanded activity/comments slot (kept below Row 4) */}
          {expandedFooter && (
            <div className={styles.expandedFooter}>{expandedFooter}</div>
          )}
        </>
      )}

      {activePhoto && (
        <div
          className={styles.lightboxBackdrop}
          role="dialog"
          aria-modal="true"
          aria-label={`Photo preview: ${activePhoto.originalFileName}`}
          onClick={() => setActivePhoto(null)}
        >
          <div className={styles.lightboxDialog} onClick={(e) => e.stopPropagation()}>
            <div className={styles.lightboxHeader}>
              <span className={styles.lightboxTitle}>{activePhoto.originalFileName}</span>
              <button
                type="button"
                className={styles.lightboxCloseBtn}
                onClick={() => setActivePhoto(null)}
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
