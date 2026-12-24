"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, Lock, Share2, X } from "lucide-react";
import { useNotification } from "@/components/ui/NotificationToast";
import {
  buildProfileShareMetadata,
  buildShareProfileUrl,
  type ShareUnitContext,
} from "@/lib/seeker/share";
import type { CandidateProfileCardDto } from "@/types/alliance";
import styles from "./ShareProfileModal.module.css";

interface ShareProfileModalProps {
  open: boolean;
  profile: CandidateProfileCardDto | null;
  unit: ShareUnitContext | null;
  onClose: () => void;
  testId?: string;
}

/**
 * Shared application modal for copying a profile's dedicated shareable URL.
 * Displays strictly Profile Name, DOB (YYYY-MMM), Unit Name, and the shareable link.
 * Never uses browser alerts; reports copy confirmation via NotificationToast.
 */
export function ShareProfileModal({
  open,
  profile,
  unit,
  onClose,
  testId = "share-profile-modal",
}: ShareProfileModalProps) {
  const { notify } = useNotification();
  const [copied, setCopied] = useState(false);
  const [origin, setOrigin] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined" && window.location?.origin) {
      setOrigin(window.location.origin);
    }
  }, []);

  useEffect(() => {
    setCopied(false);
    return () => {
      if (resetTimerRef.current) {
        clearTimeout(resetTimerRef.current);
        resetTimerRef.current = null;
      }
    };
  }, [open, profile?.profileId]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [open, onClose]);

  const meta = useMemo(() => {
    if (!profile || !unit) return null;
    return buildProfileShareMetadata(profile, unit);
  }, [profile, unit]);

  const shareUrl = useMemo(() => {
    if (!profile || !unit) return "";
    return buildShareProfileUrl(unit.unitSlug, profile.profileId, origin);
  }, [profile, unit, origin]);

  if (!open || !profile || !unit || !meta) return null;

  const isPrivateProfile = Boolean(
    profile.isPrivateProfile || profile.status === "PRIVATE" || profile.visibility === "PRIVATE"
  );

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    let success = false;
    try {
      if (
        typeof navigator !== "undefined" &&
        navigator.clipboard &&
        typeof navigator.clipboard.writeText === "function"
      ) {
        await navigator.clipboard.writeText(shareUrl);
        success = true;
      }
    } catch {
      success = false;
    }

    if (!success && typeof document !== "undefined") {
      try {
        const el = inputRef.current;
        if (el) {
          el.focus();
          el.select();
          el.setSelectionRange(0, shareUrl.length);
          success = document.execCommand("copy");
        } else {
          const temp = document.createElement("textarea");
          temp.value = shareUrl;
          temp.setAttribute("readonly", "");
          temp.style.position = "fixed";
          temp.style.opacity = "0";
          document.body.appendChild(temp);
          temp.select();
          success = document.execCommand("copy");
          document.body.removeChild(temp);
        }
      } catch {
        success = false;
      }
    }

    if (success) {
      setCopied(true);
      if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
      resetTimerRef.current = setTimeout(() => setCopied(false), 3000);
      notify({
        type: "success",
        message: `Share link copied for ${meta.profileName}.`,
      });
    } else {
      inputRef.current?.select();
      notify({
        type: "warning",
        message: "Could not copy automatically. Please copy the highlighted link manually.",
      });
    }
  };

  return (
    <div
      className={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby={`${testId}-title`}
      data-testid={testId}
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div className={styles.dialog} onClick={(e) => e.stopPropagation()}>
        <div className={styles.header}>
          <div className={styles.titleGroup}>
            <Share2 size={18} aria-hidden="true" />
            <h2 id={`${testId}-title`} className={styles.title}>
              Share Profile
            </h2>
          </div>
          <button
            type="button"
            className={styles.closeIconBtn}
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            aria-label="Close share dialog"
            data-testid={`${testId}-close-icon`}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className={styles.metaCard} data-testid={`${testId}-metadata`}>
          <div className={styles.metaRow}>
            <span className={styles.metaLabel}>Profile Name</span>
            <span className={styles.metaValue} data-testid={`${testId}-name`}>
              {meta.profileName}
            </span>
          </div>
          <div className={styles.metaRow}>
            <span className={styles.metaLabel}>Date of Birth</span>
            <span className={styles.metaValue} data-testid={`${testId}-dob`}>
              {meta.birthYearMonth}
            </span>
          </div>
          <div className={styles.metaRow}>
            <span className={styles.metaLabel}>Unit Name</span>
            <span className={styles.metaValue} data-testid={`${testId}-unit`}>
              {meta.unitName}
            </span>
          </div>
        </div>

        {isPrivateProfile && (
          <div className={styles.privateNotice} data-testid={`${testId}-private-notice`}>
            <Lock size={15} style={{ flexShrink: 0, marginTop: "2px" }} aria-hidden="true" />
            <span>
              Private profile: Only you can view this profile after signing in with your
              Yet Vast account. Sharing this link does not change its visibility.
            </span>
          </div>
        )}

        <div className={styles.urlFieldGroup}>
          <label htmlFor={`${testId}-url-input`} className={styles.urlLabel}>
            Shareable Profile URL
          </label>
          <input
            ref={inputRef}
            id={`${testId}-url-input`}
            type="text"
            readOnly
            className={styles.urlInput}
            value={shareUrl}
            onFocus={(e) => e.currentTarget.select()}
            data-testid={`${testId}-url-input`}
          />
        </div>

        <div className={styles.actions}>
          <button
            type="button"
            className={styles.closeBtn}
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            data-testid={`${testId}-close-btn`}
          >
            Close
          </button>
          <button
            type="button"
            className={`${styles.copyBtn} ${copied ? styles.copyBtnCopied : ""}`}
            onClick={handleCopy}
            data-testid={`${testId}-copy-btn`}
          >
            {copied ? (
              <>
                <Check size={15} aria-hidden="true" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy size={15} aria-hidden="true" />
                <span>Copy Link</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
