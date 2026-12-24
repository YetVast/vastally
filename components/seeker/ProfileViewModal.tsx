"use client";

import { useEffect, useState } from "react";
import { useBodyScrollLock } from "@/lib/ui/useBodyScrollLock";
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
  showStatusBadge?: boolean;
  showLinkageBadge?: boolean;
  defaultContactOpen?: boolean;
  photosLoading?: boolean;
  testId?: string;
}

/**
 * SINGLE shared Profile View modal for the entire VMV platform (Seeker, UnitAdmin, and Public views).
 *
 * - Standardized 80dvh height with ~10% vertical spacing above & below, respecting mobile safe areas.
 * - Adjusts dynamically when the mobile virtual keyboard shrinks `visualViewport`.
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
  showNotesSection,
  expandedFooter,
  notesFooter,
  forceNotesOpen = false,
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

  const resolvedShowContactOption =
    showContactOption !== undefined ? showContactOption : viewerRole === "SEEKER";
  const resolvedShowNotesSection =
    showNotesSection !== undefined
      ? showNotesSection
      : Boolean(expandedFooter || notesFooter);

  // Respect mobile virtual keyboard height so the static notes footer stays reachable
  const dialogInlineStyle =
    visualHeight !== null
      ? {
          height: `${Math.max(240, Math.round(visualHeight * 0.9))}px`,
          maxHeight: `${Math.max(240, visualHeight - 16)}px`,
        }
      : undefined;

  return (
    <div
      className={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-label={profile.fullName}
      data-testid={testId}
      data-viewer-role={viewerRole}
      onClick={onClose}
    >
      <div
        className={styles.dialog}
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
          showNotesSection={resolvedShowNotesSection}
          forceNotesOpen={forceNotesOpen}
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
