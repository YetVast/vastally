"use client";

import { useEffect, useRef, useState } from "react";
import { useBodyScrollLock } from "@/lib/ui/useBodyScrollLock";
import { useEscapeKey } from "@/lib/ui/useDismiss";
import { useWindowFocus } from "@/lib/ui/useWindowFocus";
import type { CandidateProfileCardDto } from "@/types/alliance";
import { SeekerProfileView, type SeekerProfileViewProps } from "./SeekerProfileView";
import styles from "./ProfileViewModal.module.css";

interface ProfileViewModalProps extends Omit<
  SeekerProfileViewProps,
  "profile" | "variant" | "titleOnly" | "isPrimary" | "onNameClick"
> {
  profile: CandidateProfileCardDto | null;
  onClose: () => void;
  /** Sets what is offered by default; the server decides what is allowed. */
  viewerRole?: "SEEKER" | "UNIT_ADMIN" | "PUBLIC";
}

/** The visible height while a phone's keyboard covers part of the page, otherwise `null`. */
function useHeightAboveKeyboard(): number | null {
  const [height, setHeight] = useState<number | null>(null);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const measure = () => {
      const isCovered = viewport.height > 0 && viewport.height < window.innerHeight - 80;
      setHeight(isCovered ? Math.round(viewport.height) : null);
    };
    measure();
    viewport.addEventListener("resize", measure);
    return () => viewport.removeEventListener("resize", measure);
  }, []);
  return height;
}

/** The one window in which members, bureaus and visitors look at a candidate. */
export function ProfileViewModal({ profile, ...props }: ProfileViewModalProps) {
  return profile && <ProfileWindow {...props} profile={profile} />;
}

function ProfileWindow({
  profile,
  onClose,
  viewerRole = "SEEKER",
  testId = "profile-view-modal",
  showContactOption = viewerRole === "SEEKER",
  allowPublicNotesOption = viewerRole !== "PUBLIC",
  showLinkageBadge = true,
  ...viewProps
}: ProfileViewModalProps & { profile: CandidateProfileCardDto }) {
  const height = useHeightAboveKeyboard();
  const windowRef = useRef<HTMLDivElement>(null);
  useBodyScrollLock(true);
  useEscapeKey(true, onClose);
  useWindowFocus(windowRef);
  const hasPhotos = profile.photos.length > 0;

  return (
    <div
      className={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-label={profile.fullName}
      data-testid={testId}
      data-viewer-role={viewerRole}
      data-has-photos={hasPhotos}
      data-is-typing={height !== null || undefined}
      onClick={onClose}
    >
      <div
        ref={windowRef}
        tabIndex={-1}
        className={styles.dialog}
        style={
          height === null
            ? undefined
            : {
                height: Math.max(240, Math.round(height * 0.9)),
                minHeight: Math.max(200, Math.round(height * 0.6)),
                maxHeight: Math.max(240, height - 16),
              }
        }
        onClick={(event) => event.stopPropagation()}
      >
        <SeekerProfileView
          {...viewProps}
          key={profile.profileId}
          profile={profile}
          variant="modal"
          onClose={onClose}
          showContactOption={showContactOption}
          allowPublicNotesOption={allowPublicNotesOption}
          showLinkageBadge={showLinkageBadge}
          testId={`profile-modal-content-${profile.profileId}`}
        />
      </div>
    </div>
  );
}
