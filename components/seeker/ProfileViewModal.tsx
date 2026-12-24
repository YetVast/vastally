"use client";

import { useEffect } from "react";
import type { CandidateProfileCardDto } from "@/types/alliance";
import { SeekerProfileView } from "./SeekerProfileView";
import styles from "./ProfileViewModal.module.css";

interface ProfileViewModalProps {
  profile: CandidateProfileCardDto | null;
  onClose: () => void;
  actions?: React.ReactNode;
  onContactOptionClick?: () => void;
  contactSectionAction?: React.ReactNode;
  expandedFooter?: React.ReactNode;
  showStatusBadge?: boolean;
  showLinkageBadge?: boolean;
  defaultContactOpen?: boolean;
}

/**
 * Shared accessible modal wrapping `SeekerProfileView` in `variant="modal"`.
 * Displays the profile's actual full name in the sticky identity header (no generic label).
 */
export function ProfileViewModal({
  profile,
  onClose,
  actions,
  onContactOptionClick,
  contactSectionAction,
  expandedFooter,
  showStatusBadge = true,
  showLinkageBadge = true,
  defaultContactOpen = false,
}: ProfileViewModalProps) {
  useEffect(() => {
    if (!profile) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [profile, onClose]);

  if (!profile) return null;

  return (
    <div
      className={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-label={profile.fullName}
      data-testid="profile-view-modal"
      onClick={onClose}
    >
      <div className={styles.dialog} onClick={(e) => e.stopPropagation()}>
        <SeekerProfileView
          profile={profile}
          variant="modal"
          onClose={onClose}
          showProfileTypeBadge={true}
          showStatusBadge={showStatusBadge}
          showLinkageBadge={showLinkageBadge}
          defaultContactOpen={defaultContactOpen}
          actions={actions}
          onContactOptionClick={onContactOptionClick}
          contactSectionAction={contactSectionAction}
          expandedFooter={expandedFooter}
          testId={`profile-modal-content-${profile.profileId}`}
        />
      </div>
    </div>
  );
}
