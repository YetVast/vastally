"use client";

import { useEffect } from "react";
import { X } from "lucide-react";
import type { CandidateProfileCardDto } from "@/types/alliance";
import { SeekerProfileView } from "./SeekerProfileView";
import styles from "./ProfileViewModal.module.css";

interface ProfileViewModalProps {
  profile: CandidateProfileCardDto | null;
  onClose: () => void;
  actions?: React.ReactNode;
  expandedFooter?: React.ReactNode;
  showStatusBadge?: boolean;
  showLinkageBadge?: boolean;
}

/**
 * Shared accessible modal wrapping `SeekerProfileView` in `variant="modal"`.
 * Reused consistently across Open Profiles, Received Interests, Sent Interest,
 * Contacted, Saved, and Hidden Profiles.
 */
export function ProfileViewModal({
  profile,
  onClose,
  actions,
  expandedFooter,
  showStatusBadge = true,
  showLinkageBadge = true,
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
      aria-label={`Profile details: ${profile.fullName}`}
      data-testid="profile-view-modal"
      onClick={onClose}
    >
      <div className={styles.dialog} onClick={(e) => e.stopPropagation()}>
        <div className={styles.header}>
          <span className={styles.headerTitle}>Profile View</span>
          <button
            type="button"
            className={styles.closeBtn}
            onClick={onClose}
            aria-label="Close profile view"
            data-testid="profile-view-modal-close"
          >
            <X size={16} aria-hidden="true" />
            <span>Close</span>
          </button>
        </div>

        <div className={styles.scrollBody}>
          <SeekerProfileView
            profile={profile}
            variant="modal"
            showProfileTypeBadge={true}
            showStatusBadge={showStatusBadge}
            showLinkageBadge={showLinkageBadge}
            actions={actions}
            expandedFooter={expandedFooter}
            testId={`profile-modal-content-${profile.profileId}`}
          />
        </div>
      </div>
    </div>
  );
}
