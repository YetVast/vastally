"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, Lock, Share2, X } from "lucide-react";
import { useNotification } from "@/components/ui/NotificationToast";
import {
  buildProfileShareMessage,
  buildProfileShareMetadata,
  buildShareProfileUrl,
  copyShareTextToClipboard,
  invokeNativeProfileShare,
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
 * Shared application modal for sharing a profile's Vivaha Maha Vedika message and direct URL.
 * Supports native Web Share API (letting users pick WhatsApp, Telegram, SMS, etc.) and
 * clipboard-copy fallback. Never auto-opens WhatsApp and never uses browser alerts.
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
  const messageRef = useRef<HTMLTextAreaElement | null>(null);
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

  const shareMessage = useMemo(() => {
    if (!meta || !shareUrl) return "";
    return buildProfileShareMessage(meta, shareUrl);
  }, [meta, shareUrl]);

  if (!open || !profile || !unit || !meta) return null;

  const isPrivateProfile = Boolean(
    profile.isPrivateProfile || profile.status === "PRIVATE" || profile.visibility === "PRIVATE"
  );

  const canNativeShare =
    typeof navigator !== "undefined" && typeof navigator.share === "function";

  const markCopiedAndNotify = (text: string) => {
    setCopied(true);
    if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
    resetTimerRef.current = setTimeout(() => setCopied(false), 3000);
    notify({ type: "success", message: text });
  };

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const ok = await copyShareTextToClipboard(shareMessage, messageRef.current || inputRef.current);
    if (ok) {
      markCopiedAndNotify(`Profile share message and link copied for ${meta.profileName}.`);
    } else {
      messageRef.current?.select();
      notify({
        type: "warning",
        message: "Could not copy automatically. Please copy the highlighted text manually.",
      });
    }
  };

  const handleNativeShare = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const copyPromise = copyShareTextToClipboard(shareMessage);
    const outcome = await invokeNativeProfileShare(meta, shareUrl);
    const copiedOk = await copyPromise;

    if (outcome === "shared") {
      notify({
        type: "success",
        message: copiedOk
          ? `Shared ${meta.profileName} and copied link to clipboard.`
          : `Shared ${meta.profileName}.`,
      });
      return;
    }

    if (outcome === "cancelled") {
      return;
    }

    // Native share unavailable or failed — clipboard-copy fallback
    if (copiedOk) {
      markCopiedAndNotify(
        `Native sharing is unavailable on this device. Share message and link copied for ${meta.profileName}.`
      );
    } else {
      notify({
        type: "warning",
        message: "Native sharing is unavailable. Please copy the share details manually.",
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
            <span className={styles.metaLabel}>Profile Type</span>
            <span className={styles.metaValue} data-testid={`${testId}-type`}>
              {meta.candidateIdentity}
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
              account. Sharing this link does not change its visibility.
            </span>
          </div>
        )}

        <div className={styles.urlFieldGroup}>
          <label htmlFor={`${testId}-message-input`} className={styles.urlLabel}>
            Share Message (Vivaha Maha Vedika)
          </label>
          <textarea
            ref={messageRef}
            id={`${testId}-message-input`}
            readOnly
            rows={5}
            className={styles.messagePreview}
            value={shareMessage}
            onFocus={(e) => e.currentTarget.select()}
            data-testid={`${testId}-message-input`}
          />
        </div>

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
          {canNativeShare && (
            <button
              type="button"
              className={styles.nativeShareBtn}
              onClick={handleNativeShare}
              data-testid={`${testId}-native-share-btn`}
            >
              <Share2 size={15} aria-hidden="true" />
              <span>Share</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
