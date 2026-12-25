"use client";

import { useEffect, useState } from "react";
import { useBodyScrollLock } from "@/lib/ui/useBodyScrollLock";
import type { ShareUnitContext } from "@/lib/seeker/share";
import type { CandidateProfileCardDto } from "@/types/alliance";
import { SeekerProfileView } from "./SeekerProfileView";
import styles from "./ProfileViewModal.module.css";

interface ProfileViewModalProps {
  profile: CandidateProfileCardDto | null;
  onClose: () => void;
  /** Role context (controls only available actions — server enforces all authorization). */
  viewerRole?: "SEEKER" | "UNIT_ADMIN" | "PUBLIC";
  /** Contextual actions rendered in the Options Row (Save, Hide, Edit Profile, Status dropdown, etc.). */
  actions?: React.ReactNode;
  /** Show the Contact button in the Options Row (defaults to true for Seeker, false for UnitAdmin/Public). */
  showContactOption?: boolean;
  onContactOptionClick?: () => void;
  contactSectionAction?: React.ReactNode;
  /** Show the Share button at the extreme right of the Options Row (defaults to true when shareUnit or onShareClick is provided). */
  showShareOption?: boolean;
  /** Show the "Anyone can add notes" checkbox inside the Share Profile popup (defaults to viewerRole !== "PUBLIC"). */
  allowPublicNotesOption?: boolean;
  shareUnit?: ShareUnitContext | null;
  onShareClick?: (profile: CandidateProfileCardDto) => void;
  /** Show the expandable Private Notes and Activity section (defaults to true when notes content is supplied). */
  showNotesSection?: boolean;
  /** Expandable Private Notes & Activity timeline body (without composer when notesFooter is supplied). */
  expandedFooter?: React.ReactNode;
  /**
   * Static bottom footer containing the Add Private Note text box & Send button.
   * ONLY pass when the modal actually contains the Private Notes component.
   */
  notesFooter?: React.ReactNode;
  /** Force-expand Private Notes section when a note is appended from the static footer. */
  forceNotesOpen?: boolean;
  /** Default expansion state for the All Details section (e.g. selective share links). */
  defaultDetailsOpen?: boolean;
  showStatusBadge?: boolean;
  showLinkageBadge?: boolean;
  defaultContactOpen?: boolean;
  photosLoading?: boolean;
  testId?: string;
}

/**
 * SINGLE shared Profile View modal for the entire VMV platform (Seeker, UnitAdmin, Shared, and Public views).
 *
 * - Conditional dimensions based on photo availability:
 *   - No photos: min-height 60dvh, ~10dvh gap above, remaining vertical space below.
 *   - With photos: min-height 85dvh, ~5dvh gap above and ~10dvh gap below, 500px min photo section.
 * - Respects mobile safe areas and adjusts dynamically when `visualViewport` shrinks (virtual keyboard).
 * - Fixed identity header at top (single Close X button at extreme right).
 * - Independently scrollable body between header and optional static notes footer.
 * - Prevents background page scrolling while open.
 */
export function ProfileViewModal({
  profile,
  onClose,
  viewerRole = "SEEKER",
  actions,
  showContactOption,
  onContactOptionClick,
  contactSectionAction,
  showShareOption,
  allowPublicNotesOption,
  shareUnit,
  onShareClick,
  showNotesSection,
  expandedFooter,
  notesFooter,
  forceNotesOpen = false,
  defaultDetailsOpen,
  showStatusBadge = true,
  showLinkageBadge = true,
  defaultContactOpen = false,
  photosLoading = false,
  testId = "profile-view-modal",
}: ProfileViewModalProps) {
  useBodyScrollLock(Boolean(profile));

  const [visualHeight, setVisualHeight] = useState<number | null>(null);

  useEffect(() => {
    if (!profile || typeof window === "undefined") return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);

    const vv = window.visualViewport;
    const syncViewport = () => {
      if (vv && vv.height > 0 && vv.height < window.innerHeight - 80) {
        setVisualHeight(Math.round(vv.height));
      } else {
        setVisualHeight(null);
      }
    };
    syncViewport();
    vv?.addEventListener("resize", syncViewport);

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      vv?.removeEventListener("resize", syncViewport);
    };
  }, [profile, onClose]);

  if (!profile) return null;

  const hasPhotos = profile.photos.length > 0;
  const resolvedShowContactOption =
    showContactOption !== undefined ? showContactOption : viewerRole === "SEEKER";
  const resolvedShowShareOption = showShareOption;
  const resolvedAllowPublicNotesOption =
    allowPublicNotesOption !== undefined ? allowPublicNotesOption : viewerRole !== "PUBLIC";
  const resolvedShowNotesSection =
    showNotesSection !== undefined
      ? showNotesSection
      : Boolean(expandedFooter || notesFooter);

  // Respect mobile virtual keyboard height so the static notes footer stays reachable
  const dialogInlineStyle =
    visualHeight !== null
      ? {
          height: `${Math.max(240, Math.round(visualHeight * 0.9))}px`,
          minHeight: `${Math.max(200, Math.round(visualHeight * 0.6))}px`,
          maxHeight: `${Math.max(240, visualHeight - 16)}px`,
        }
      : undefined;

  return (
    <div
      className={`${styles.backdrop} ${
        hasPhotos ? styles.backdropWithPhotos : styles.backdropNoPhotos
      }`}
      role="dialog"
      aria-modal="true"
      aria-label={profile.fullName}
      data-testid={testId}
      data-viewer-role={viewerRole}
      data-has-photos={hasPhotos ? "true" : "false"}
      onClick={onClose}
    >
      <div
        className={`${styles.dialog} ${
          hasPhotos ? styles.dialogWithPhotos : styles.dialogNoPhotos
        }`}
        style={dialogInlineStyle}
        onClick={(e) => e.stopPropagation()}
      >
        <SeekerProfileView
          profile={profile}
          variant="modal"
          onClose={onClose}
          photosLoading={photosLoading}
          showProfileTypeBadge={true}
          showStatusBadge={showStatusBadge}
          showLinkageBadge={showLinkageBadge}
          defaultContactOpen={defaultContactOpen}
          showContactOption={resolvedShowContactOption}
          showShareOption={resolvedShowShareOption}
          allowPublicNotesOption={resolvedAllowPublicNotesOption}
          shareUnit={shareUnit}
          onShareClick={onShareClick}
          showNotesSection={resolvedShowNotesSection}
          forceNotesOpen={forceNotesOpen}
          defaultDetailsOpen={defaultDetailsOpen}
          actions={actions}
          onContactOptionClick={onContactOptionClick}
          contactSectionAction={contactSectionAction}
          expandedFooter={expandedFooter}
          notesFooter={notesFooter}
          testId={`profile-modal-content-${profile.profileId}`}
        />
      </div>
    </div>
  );
}
