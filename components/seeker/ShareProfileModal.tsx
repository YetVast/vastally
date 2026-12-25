"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Copy,
  ListChecks,
  Loader2,
  Lock,
  Share2,
  ShieldOff,
  X,
} from "lucide-react";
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
import type { ShareSelectedItems } from "@/types/profile-share";
import { SelectShareItemsModal } from "./SelectShareItemsModal";
import styles from "./ShareProfileModal.module.css";

interface ShareProfileModalProps {
  open: boolean;
  profile: CandidateProfileCardDto | null;
  unit: ShareUnitContext | null;
  onClose: () => void;
  /** When false (e.g. unauthenticated public feed), hides public-notes / selective-share controls. */
  allowPublicNotesOption?: boolean;
  testId?: string;
}

interface GeneratedShareLink {
  shareId: string;
  shareToken: string;
  sharePath: string;
  allowsNotes: boolean;
}

function resolveShareApiBasePath(unitSlug: string): string {
  const cleanSlug = unitSlug.trim().toLowerCase();
  if (cleanSlug === "vastalliance") return "/api";
  return `/api/units/${encodeURIComponent(cleanSlug)}`;
}

function notifySavedProfilesChanged(profileId: string) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent("vmv:saved-profiles-changed", { detail: { profileId } })
  );
}

/**
 * Shared application modal for sharing a profile with:
 * - Compact preserved two-line preview (`Full Name (unit)` bold + `YYYY-Mmm-DD` smaller)
 * - Optional "Add Info Items" selective field & photo sharing picker
 * - Optional "Anyone can add notes" capability-link toggle (default UNCHECKED on every open)
 * - Auto-saving to the authenticated author's Saved Profiles on share/generate
 * - Revocation controls via ConfirmModal (never browser alerts)
 * - Native Web Share API and clipboard fallback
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
  const [selectedItems, setSelectedItems] = useState<ShareSelectedItems | null>(null);
  const [selectItemsOpen, setSelectItemsOpen] = useState(false);
  const [generatedLink, setGeneratedLink] = useState<GeneratedShareLink | null>(null);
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

  // Always reset checkbox to UNCHECKED and clear ephemeral selection/token state on every open.
  useEffect(() => {
    setCopied(false);
    setAllowPublicNotes(false);
    setSelectedItems(null);
    setSelectItemsOpen(false);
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
        // Non-fatal: actions will surface errors cleanly if needed.
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open, profile, unit, allowPublicNotesOption, fetchShareLinksSummary]);

  useEffect(() => {
    if (!open || revokeConfirmMode || selectItemsOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [open, revokeConfirmMode, selectItemsOpen, onClose]);

  const hasSelectedItems = Boolean(
    selectedItems &&
      (selectedItems.details.length > 0 || selectedItems.photoFileIds.length > 0)
  );

  const activeShareToken =
    (allowPublicNotes || hasSelectedItems) && generatedLink
      ? generatedLink.shareToken
      : null;

  const meta = useMemo(() => {
    if (!profile || !unit) return null;
    return buildProfileShareMetadata(profile, unit, activeShareToken);
  }, [profile, unit, activeShareToken]);

  const shareUrl = useMemo(() => {
    if (!profile || !unit) return "";
    return buildShareProfileUrl(unit.unitSlug, profile.profileId, origin, activeShareToken);
  }, [profile, unit, origin, activeShareToken]);

  const selectedDetailItems = useMemo(
    () => selectedItems?.details ?? [],
    [selectedItems]
  );

  const shareMessage = useMemo(() => {
    if (!meta || !shareUrl) return "";
    return buildProfileShareMessage(meta, shareUrl, selectedDetailItems);
  }, [meta, shareUrl, selectedDetailItems]);

  if (!open || !profile || !unit || !meta) return null;

  const isPrivateProfile = Boolean(
    profile.isPrivateProfile || profile.status === "PRIVATE" || profile.visibility === "PRIVATE"
  );

  const canNativeShare =
    typeof navigator !== "undefined" && typeof navigator.share === "function";

  const ensureCsrfToken = async (): Promise<string> => {
    if (csrfToken) return csrfToken;
    const summary = await fetchShareLinksSummary();
    return summary?.csrfToken || "";
  };

  const recordNormalShareAutoSave = async () => {
    if (!allowPublicNotesOption) return;
    try {
      const tokenToUse = await ensureCsrfToken();
      if (!tokenToUse) return;
      const apiBase = resolveShareApiBasePath(unit.unitSlug);
      const res = await fetch(
        `${apiBase}/profiles/${encodeURIComponent(profile.profileId)}/share-links`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-csrf-token": tokenToUse,
          },
          body: JSON.stringify({ mode: "record_share", csrfToken: tokenToUse }),
        }
      );
      if (res.ok) {
        notifySavedProfilesChanged(profile.profileId);
      }
    } catch {
      // Non-fatal fallback; copy/share action still completes
    }
  };

  const mintScopedShareLink = async (
    nextAllowNotes: boolean,
    nextSelection: ShareSelectedItems | null
  ): Promise<boolean> => {
    const hasItems = Boolean(
      nextSelection &&
        (nextSelection.details.length > 0 || nextSelection.photoFileIds.length > 0)
    );
    if (!nextAllowNotes && !hasItems) {
      setGeneratedLink(null);
      setAllowPublicNotes(false);
      setSelectedItems(null);
      return true;
    }

    setToggleBusy(true);
    setShareLinkError("");
    try {
      const tokenToUse = await ensureCsrfToken();
      if (!tokenToUse) {
        throw new Error("Please sign in to create a special share link.");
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
          body: JSON.stringify({
            allowPublicNotes: nextAllowNotes,
            ...(hasItems
              ? {
                  selectedItems: {
                    detailKeys: nextSelection!.details.map((d) => d.key),
                    photoFileIds: nextSelection!.photoFileIds,
                  },
                }
              : {}),
            csrfToken: tokenToUse,
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || "Unable to generate share link.");
      }

      setGeneratedLink({
        shareId: String(data.shareId),
        shareToken: String(data.shareToken),
        sharePath: String(data.sharePath),
        allowsNotes: nextAllowNotes,
      });
      setAllowPublicNotes(nextAllowNotes);
      setSelectedItems(hasItems ? nextSelection : null);
      setActiveLinkCount((prev) => prev + 1);
      notifySavedProfilesChanged(profile.profileId);

      notify({
        type: "success",
        message: data.autoSaved
          ? "Share link generated and profile added to your Saved Profiles."
          : nextAllowNotes
            ? "Generated a link that allows anyone with it to add private notes."
            : "Generated a selective share link with your chosen info items.",
      });
      return true;
    } catch (err) {
      const msg = (err as Error).message || "Unable to generate share link.";
      setShareLinkError(msg);
      notify({ type: "error", message: msg });
      return false;
    } finally {
      setToggleBusy(false);
    }
  };

  const handleTogglePublicNotes = async (checked: boolean) => {
    setCopied(false);
    if (!checked) {
      if (hasSelectedItems) {
        await mintScopedShareLink(false, selectedItems);
      } else {
        setAllowPublicNotes(false);
        setGeneratedLink(null);
        setShareLinkError("");
      }
      return;
    }
    const ok = await mintScopedShareLink(true, selectedItems);
    if (!ok) {
      setAllowPublicNotes(false);
    }
  };

  const handleApplySelectedItems = async (nextSelection: ShareSelectedItems | null) => {
    setSelectItemsOpen(false);
    setCopied(false);
    if (!nextSelection) {
      setSelectedItems(null);
      if (allowPublicNotes) {
        await mintScopedShareLink(true, null);
      } else {
        setGeneratedLink(null);
      }
      return;
    }
    await mintScopedShareLink(allowPublicNotes, nextSelection);
  };

  const handleClearSelectedItems = async (e: React.MouseEvent) => {
    e.stopPropagation();
    await handleApplySelectedItems(null);
  };

  const markCopiedAndNotify = (text: string) => {
    setCopied(true);
    if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
    resetTimerRef.current = setTimeout(() => setCopied(false), 3000);
    notify({ type: "success", message: text });
  };

  const handleConfirmRevoke = async () => {
    if (!revokeConfirmMode || revokeBusy) return;
    setRevokeBusy(true);
    setRevokeError("");
    try {
      const tokenToUse = await ensureCsrfToken();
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
        setSelectedItems(null);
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
        setSelectedItems(null);
        setActiveLinkCount(0);
        setRevokeConfirmMode(null);
        notify({
          type: "success",
          message: "All active share links have been revoked.",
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
    const ok = await copyShareTextToClipboard(
      shareMessage,
      messageRef.current || inputRef.current
    );
    if (!activeShareToken) {
      void recordNormalShareAutoSave();
    }
    if (ok) {
      markCopiedAndNotify(
        `Profile share message and link copied for ${meta.profileName}.`
      );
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
    if (!activeShareToken) {
      void recordNormalShareAutoSave();
    }
    const outcome = await invokeNativeProfileShare(meta, shareUrl, selectedDetailItems);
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

  const selectedPhotoCount = selectedItems?.photoFileIds.length ?? 0;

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

        {/* Preserved exact two-line profile preview (no Bride/Groom, no DOB:/Unit: labels) */}
        <div className={styles.previewCard} data-testid={`${testId}-metadata`}>
          <div className={styles.previewLinePrimary} data-testid={`${testId}-title-line`}>
            {formatSharePreviewTitle(meta)}
          </div>
          <div className={styles.previewLineSecondary} data-testid={`${testId}-dob`}>
            {meta.birthDateDisplay}
          </div>

          {hasSelectedItems && (
            <div className={styles.selectedPreviewBlock} data-testid={`${testId}-selected-items`}>
              {selectedDetailItems.length > 0 && (
                <dl className={styles.selectedKvList}>
                  {selectedDetailItems.map((item) => (
                    <div key={item.key} className={styles.selectedKvRow}>
                      <dt className={styles.selectedKvLabel}>{item.label}</dt>
                      <dd className={styles.selectedKvValue}>{item.value}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {selectedPhotoCount > 0 && (
                <div className={styles.selectedPhotoNote} data-testid={`${testId}-selected-photo-count`}>
                  {selectedPhotoCount} photo{selectedPhotoCount === 1 ? "" : "s"} selected
                </div>
              )}
              <div className={styles.selectedActionsRow}>
                <button
                  type="button"
                  className={styles.inlineTextBtn}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectItemsOpen(true);
                  }}
                >
                  Edit items
                </button>
                <button
                  type="button"
                  className={styles.inlineClearBtn}
                  onClick={handleClearSelectedItems}
                  data-testid={`${testId}-clear-selected-btn`}
                >
                  Clear
                </button>
              </div>
            </div>
          )}
        </div>

        {isPrivateProfile && !allowPublicNotes && !hasSelectedItems && (
          <div className={styles.privateNotice} data-testid={`${testId}-private-notice`}>
            <Lock size={15} style={{ flexShrink: 0, marginTop: "2px" }} aria-hidden="true" />
            <span>
              Private profile: Only you can view this profile after signing in with your
              account. Sharing this normal link does not change its visibility.
            </span>
          </div>
        )}

        {allowPublicNotesOption && (
          <div className={styles.addItemsRow}>
            <button
              type="button"
              className={styles.addItemsBtn}
              disabled={toggleBusy}
              onClick={(e) => {
                e.stopPropagation();
                setSelectItemsOpen(true);
              }}
              data-testid={`${testId}-add-info-items-btn`}
            >
              <ListChecks size={15} aria-hidden="true" />
              <span>Add Info Items</span>
            </button>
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

            {generatedLink && (
              <div
                className={styles.permissionMetaRow}
                data-testid={`${testId}-public-notes-active`}
              >
                <span className={styles.permissionHint}>
                  {allowPublicNotes
                    ? hasSelectedItems
                      ? "Anyone with this link can view only the selected info items and submit notes as Someone."
                      : "Anyone with this link can view this profile and submit notes as Someone."
                    : "Anyone with this link can view only the selected info items (read-only)."}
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

            {!generatedLink && activeLinkCount > 0 && (
              <div
                className={styles.permissionMetaRow}
                data-testid={`${testId}-active-links-summary`}
              >
                <span className={styles.permissionHint}>
                  {activeLinkCount} active special share link
                  {activeLinkCount === 1 ? "" : "s"}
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
              <p
                className={styles.errorText}
                role="alert"
                data-testid={`${testId}-share-link-error`}
              >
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

      <SelectShareItemsModal
        open={selectItemsOpen}
        profile={profile}
        initialSelection={selectedItems}
        onCancel={() => setSelectItemsOpen(false)}
        onApply={(next) => void handleApplySelectedItems(next)}
      />

      <ConfirmModal
        open={Boolean(revokeConfirmMode)}
        title={
          revokeConfirmMode === "all"
            ? "Revoke All Special Share Links?"
            : "Revoke Share Link?"
        }
        message={
          revokeConfirmMode === "all"
            ? "All active special share links you created for this profile will immediately stop working. Existing notes already submitted will remain in your Private Notes."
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
