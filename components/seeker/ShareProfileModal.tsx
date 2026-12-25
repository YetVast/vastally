"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, Loader2, Lock, Share2, ShieldOff, X } from "lucide-react";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { useNotification } from "@/components/ui/NotificationToast";
import {
  buildProfileShareMessage,
  buildProfileShareMetadata,
  buildShareProfileUrl,
  copyShareTextToClipboard,
  formatSharePreviewTitle,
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
  /** When false (e.g. unauthenticated public feed), hides the "Anyone can add notes" toggle. */
  allowPublicNotesOption?: boolean;
  testId?: string;
}

interface GeneratedPublicShareLink {
  shareId: string;
  shareToken: string;
  sharePath: string;
}

function resolveShareApiBasePath(unitSlug: string): string {
  const cleanSlug = unitSlug.trim().toLowerCase();
  if (cleanSlug === "vastalliance") return "/api";
  return `/api/units/${encodeURIComponent(cleanSlug)}`;
}

/**
 * Shared application modal for sharing a profile with a compact two-line preview,
 * generated share message, optional "Anyone can add notes" capability link toggle,
 * revocation controls, native Web Share API, and clipboard fallback.
 * Never auto-opens WhatsApp and never uses browser alerts.
 */
export function ShareProfileModal({
  open,
  profile,
  unit,
  onClose,
  allowPublicNotesOption = true,
  testId = "share-profile-modal",
}: ShareProfileModalProps) {
  const { notify } = useNotification();
  const [copied, setCopied] = useState(false);
  const [origin, setOrigin] = useState("");
  const [allowPublicNotes, setAllowPublicNotes] = useState(false);
  const [generatedLink, setGeneratedLink] = useState<GeneratedPublicShareLink | null>(null);
  const [csrfToken, setCsrfToken] = useState<string>("");
  const [activeLinkCount, setActiveLinkCount] = useState<number>(0);
  const [toggleBusy, setToggleBusy] = useState(false);
  const [shareLinkError, setShareLinkError] = useState("");
  const [revokeConfirmMode, setRevokeConfirmMode] = useState<"current" | "all" | null>(null);
  const [revokeBusy, setRevokeBusy] = useState(false);
  const [revokeError, setRevokeError] = useState("");

  const inputRef = useRef<HTMLInputElement | null>(null);
  const messageRef = useRef<HTMLTextAreaElement | null>(null);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined" && window.location?.origin) {
      setOrigin(window.location.origin);
    }
  }, []);

  // Always reset checkbox to UNCHECKED and clear ephemeral token state on every open.
  useEffect(() => {
    setCopied(false);
    setAllowPublicNotes(false);
    setGeneratedLink(null);
    setCsrfToken("");
    setActiveLinkCount(0);
    setToggleBusy(false);
    setShareLinkError("");
    setRevokeConfirmMode(null);
    setRevokeBusy(false);
    setRevokeError("");
    return () => {
      if (resetTimerRef.current) {
        clearTimeout(resetTimerRef.current);
        resetTimerRef.current = null;
      }
    };
  }, [open, profile?.profileId]);

  const fetchShareLinksSummary = useCallback(async () => {
    if (!profile || !unit || !allowPublicNotesOption) return null;
    const apiBase = resolveShareApiBasePath(unit.unitSlug);
    const res = await fetch(
      `${apiBase}/profiles/${encodeURIComponent(profile.profileId)}/share-links`,
      { method: "GET", cache: "no-store" }
    );
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    if (!data || typeof data !== "object") return null;
    if (typeof data.csrfToken === "string") {
      setCsrfToken(data.csrfToken);
    }
    if (typeof data.activeCount === "number") {
      setActiveLinkCount(data.activeCount);
    }
    return data as { csrfToken?: string; activeCount?: number };
  }, [profile, unit, allowPublicNotesOption]);

  useEffect(() => {
    if (!open || !profile || !unit || !allowPublicNotesOption) return;
    let cancelled = false;
    void fetchShareLinksSummary().catch(() => {
      if (!cancelled) {
        // Non-fatal: toggle handler will surface errors cleanly if user enables public notes.
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open, profile, unit, allowPublicNotesOption, fetchShareLinksSummary]);

  useEffect(() => {
    if (!open || revokeConfirmMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [open, revokeConfirmMode, onClose]);

  const activeShareToken =
    allowPublicNotes && generatedLink ? generatedLink.shareToken : null;

  const meta = useMemo(() => {
    if (!profile || !unit) return null;
    return buildProfileShareMetadata(profile, unit, activeShareToken);
  }, [profile, unit, activeShareToken]);

  const shareUrl = useMemo(() => {
    if (!profile || !unit) return "";
    return buildShareProfileUrl(unit.unitSlug, profile.profileId, origin, activeShareToken);
  }, [profile, unit, origin, activeShareToken]);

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

  const handleTogglePublicNotes = async (checked: boolean) => {
    setShareLinkError("");
    setCopied(false);

    if (!checked) {
      // Immediately revert Share Message and Shareable Profile URL back to the normal link.
      setAllowPublicNotes(false);
      setGeneratedLink(null);
      return;
    }

    setToggleBusy(true);
    try {
      let tokenToUse = csrfToken;
      if (!tokenToUse) {
        const summary = await fetchShareLinksSummary();
        tokenToUse = summary?.csrfToken || "";
      }
      if (!tokenToUse) {
        throw new Error("Please sign in to create a link that allows public notes.");
      }

      const apiBase = resolveShareApiBasePath(unit.unitSlug);
      const res = await fetch(
        `${apiBase}/profiles/${encodeURIComponent(profile.profileId)}/share-links`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-csrf-token": tokenToUse,
          },
          body: JSON.stringify({ csrfToken: tokenToUse }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || "Unable to generate a public-note share link.");
      }

      setGeneratedLink({
        shareId: String(data.shareId),
        shareToken: String(data.shareToken),
        sharePath: String(data.sharePath),
      });
      setAllowPublicNotes(true);
      setActiveLinkCount((prev) => prev + 1);
      notify({
        type: "success",
        message: "Created a link that allows anyone with it to add private notes.",
      });
    } catch (err) {
      const msg = (err as Error).message || "Unable to generate a public-note share link.";
      setAllowPublicNotes(false);
      setGeneratedLink(null);
      setShareLinkError(msg);
      notify({ type: "error", message: msg });
    } finally {
      setToggleBusy(false);
    }
  };

  const handleConfirmRevoke = async () => {
    if (!revokeConfirmMode || revokeBusy) return;
    setRevokeBusy(true);
    setRevokeError("");
    try {
      let tokenToUse = csrfToken;
      if (!tokenToUse) {
        const summary = await fetchShareLinksSummary();
        tokenToUse = summary?.csrfToken || "";
      }
      if (!tokenToUse) {
        throw new Error("Unable to authorize revocation. Please reopen the dialog.");
      }
      const apiBase = resolveShareApiBasePath(unit.unitSlug);
      if (revokeConfirmMode === "current" && generatedLink) {
        const res = await fetch(
          `${apiBase}/profiles/${encodeURIComponent(profile.profileId)}/share-links/${encodeURIComponent(generatedLink.shareId)}`,
          {
            method: "DELETE",
            headers: { "x-csrf-token": tokenToUse },
          }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data?.error || "Unable to revoke share link.");
        }
        setGeneratedLink(null);
        setAllowPublicNotes(false);
        setActiveLinkCount((prev) => Math.max(0, prev - 1));
        setRevokeConfirmMode(null);
        notify({ type: "success", message: "Share link revoked." });
      } else {
        const res = await fetch(
          `${apiBase}/profiles/${encodeURIComponent(profile.profileId)}/share-links`,
          {
            method: "DELETE",
            headers: {
              "Content-Type": "application/json",
              "x-csrf-token": tokenToUse,
            },
            body: JSON.stringify({ csrfToken: tokenToUse }),
          }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data?.error || "Unable to revoke active share links.");
        }
        setGeneratedLink(null);
        setAllowPublicNotes(false);
        setActiveLinkCount(0);
        setRevokeConfirmMode(null);
        notify({
          type: "success",
          message: "All active public-note share links have been revoked.",
        });
      }
    } catch (err) {
      const msg = (err as Error).message || "Unable to revoke share link.";
      setRevokeError(msg);
      notify({ type: "error", message: msg });
    } finally {
      setRevokeBusy(false);
    }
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

        {/* Compact two-line profile preview (no key-value card, no Bride/Groom, no labels) */}
        <div className={styles.previewCard} data-testid={`${testId}-metadata`}>
          <div className={styles.previewLinePrimary} data-testid={`${testId}-title-line`}>
            {formatSharePreviewTitle(meta)}
          </div>
          <div className={styles.previewLineSecondary} data-testid={`${testId}-dob`}>
            {meta.birthDateDisplay}
          </div>
        </div>

        {isPrivateProfile && !allowPublicNotes && (
          <div className={styles.privateNotice} data-testid={`${testId}-private-notice`}>
            <Lock size={15} style={{ flexShrink: 0, marginTop: "2px" }} aria-hidden="true" />
            <span>
              Private profile: Only you can view this profile after signing in with your
              account. Sharing this normal link does not change its visibility.
            </span>
          </div>
        )}

        <div className={styles.urlFieldGroup}>
          <label htmlFor={`${testId}-message-input`} className={styles.urlLabel}>
            Share Message
          </label>
          <textarea
            ref={messageRef}
            id={`${testId}-message-input`}
            readOnly
            rows={4}
            className={styles.messagePreview}
            value={shareMessage}
            onFocus={(e) => e.currentTarget.select()}
            data-testid={`${testId}-message-input`}
          />
        </div>

        {allowPublicNotesOption && (
          <div className={styles.permissionBlock}>
            <label
              className={styles.checkboxLabel}
              data-testid={`${testId}-public-notes-label`}
            >
              <input
                type="checkbox"
                className={styles.checkboxInput}
                checked={allowPublicNotes}
                disabled={toggleBusy}
                onChange={(e) => {
                  e.stopPropagation();
                  void handleTogglePublicNotes(e.target.checked);
                }}
                data-testid={`${testId}-public-notes-checkbox`}
              />
              <span className={styles.checkboxText}>Anyone can add notes</span>
              {toggleBusy && (
                <Loader2 size={14} className={styles.spin} aria-hidden="true" />
              )}
            </label>

            {allowPublicNotes && generatedLink && (
              <div className={styles.permissionMetaRow} data-testid={`${testId}-public-notes-active`}>
                <span className={styles.permissionHint}>
                  Anyone with this link can view this profile and submit notes as Someone.
                </span>
                <button
                  type="button"
                  className={styles.revokeBtn}
                  onClick={(e) => {
                    e.stopPropagation();
                    setRevokeError("");
                    setRevokeConfirmMode("current");
                  }}
                  data-testid={`${testId}-revoke-current-btn`}
                >
                  <ShieldOff size={12} aria-hidden="true" />
                  <span>Revoke link</span>
                </button>
              </div>
            )}

            {!allowPublicNotes && activeLinkCount > 0 && (
              <div className={styles.permissionMetaRow} data-testid={`${testId}-active-links-summary`}>
                <span className={styles.permissionHint}>
                  {activeLinkCount} active public-note link{activeLinkCount === 1 ? "" : "s"}
                </span>
                <button
                  type="button"
                  className={styles.revokeBtn}
                  onClick={(e) => {
                    e.stopPropagation();
                    setRevokeError("");
                    setRevokeConfirmMode("all");
                  }}
                  data-testid={`${testId}-revoke-all-btn`}
                >
                  <ShieldOff size={12} aria-hidden="true" />
                  <span>Revoke all</span>
                </button>
              </div>
            )}

            {shareLinkError && (
              <p className={styles.errorText} role="alert" data-testid={`${testId}-share-link-error`}>
                {shareLinkError}
              </p>
            )}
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
            disabled={toggleBusy}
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
              disabled={toggleBusy}
              data-testid={`${testId}-native-share-btn`}
            >
              <Share2 size={15} aria-hidden="true" />
              <span>Share</span>
            </button>
          )}
        </div>
      </div>

      <ConfirmModal
        open={Boolean(revokeConfirmMode)}
        title={revokeConfirmMode === "all" ? "Revoke All Public-Note Links?" : "Revoke Share Link?"}
        message={
          revokeConfirmMode === "all"
            ? "All active public-note links you created for this profile will immediately stop working. Existing notes already submitted will remain in your Private Notes."
            : "This link will immediately stop working for anyone who tries to open it or submit notes. Existing notes already submitted will remain in your Private Notes."
        }
        confirmLabel="Revoke"
        cancelLabel="Cancel"
        variant="danger"
        busy={revokeBusy}
        errorMessage={revokeError}
        onConfirm={() => void handleConfirmRevoke()}
        onCancel={() => {
          if (!revokeBusy) {
            setRevokeConfirmMode(null);
            setRevokeError("");
          }
        }}
        testId={`${testId}-revoke-confirm`}
      />
    </div>
  );
}
