"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Check, Copy, ListChecks, Loader2, Lock, Share2, ShieldOff, X } from "lucide-react";
import { useNotification } from "@/components/ui/NotificationToast";
import {
  buildProfileShareMessage,
  buildProfileShareMetadata,
  buildShareProfileUrl,
  copyShareTextToClipboard,
  formatSharePreviewTitle,
  formatShareSecondaryLine,
  invokeNativeProfileShare,
  SHARE_LINK_DAYS,
  type ShareUnitContext,
} from "@/lib/seeker/share";
import {
  applySharePreferencesToProfile,
  mergeShareSelections,
  subtractShareSelectionKeys,
} from "@/lib/seeker/share-items";
import { useBodyScrollLock } from "@/lib/ui/useBodyScrollLock";
import { useEscapeKey } from "@/lib/ui/useDismiss";
import { unitPaths } from "@/lib/vmv/unit-paths";
import type { CandidateProfileCardDto } from "@/types/alliance";
import type { ShareSelectedItems } from "@/types/profile-share";
import { ManageShareLinksModal } from "./ManageShareLinksModal";
import { SelectShareItemsModal } from "./SelectShareItemsModal";
import { useShareLinks } from "./useShareLinks";
import styles from "./ShareProfileModal.module.css";

interface ShareProfileModalProps {
  open: boolean;
  profile: CandidateProfileCardDto | null;
  unit: ShareUnitContext | null;
  onClose: () => void;
  /** Visitors who are not signed in can only share the plain address of a profile. */
  allowPublicNotesOption?: boolean;
  testId?: string;
}

/** Starts afresh each time that it is opened. */
export function ShareProfileModal({ open, profile, unit, ...props }: ShareProfileModalProps) {
  if (!open || !profile || !unit) return null;
  return <ShareProfileWindow key={profile.profileId} profile={profile} unit={unit} {...props} />;
}

interface ShareProfileWindowProps extends Omit<ShareProfileModalProps, "open"> {
  profile: CandidateProfileCardDto;
  unit: ShareUnitContext;
}

const isEmpty = (selection: ShareSelectedItems | null) =>
  !selection || selection.details.length + selection.photoFileIds.length === 0;

/**
 * Shares either the plain address of a profile, which only people who may see the profile can
 * open, or a link that shows a chosen part of it. What a link shows and how long it works can be
 * changed later without a new address. Only letting anyone add notes makes a new one.
 */
function ShareProfileWindow({
  profile,
  unit,
  onClose,
  allowPublicNotesOption = true,
  testId = "share-profile-modal",
}: ShareProfileWindowProps) {
  const { notify } = useNotification();
  // The server does not know under which address the browser opened the page.
  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => ""
  );
  const [allowPublicNotes, setAllowPublicNotes] = useState(false);
  const [selection, setSelection] = useState<ShareSelectedItems | null>(null);
  /** What "Add My Preferred Info" has added, and will take away again. */
  const [preferredAdded, setPreferredAdded] = useState<{ details: string[]; photos: string[] }>({
    details: [],
    photos: [],
  });
  const [expiresInDays, setExpiresInDays] = useState<number | null>(null);
  const [isCopied, setIsCopied] = useState(false);
  const [openWindow, setOpenWindow] = useState<"items" | "links" | null>(null);
  const copiedTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const messageRef = useRef<HTMLTextAreaElement>(null);
  const shareLinks = useShareLinks(
    profile.profileId,
    unitPaths(unit.unitSlug).api,
    allowPublicNotesOption
  );
  const { newLink, isBusy } = shareLinks;

  useBodyScrollLock(true);
  useEscapeKey(true, onClose);
  useEffect(() => () => clearTimeout(copiedTimer.current), []);

  const details = selection?.details ?? [];
  const photoCount = selection?.photoFileIds.length ?? 0;
  const selectedCount = details.length + photoCount;
  const needsLink = allowPublicNotes || selectedCount > 0;
  const metadata = buildProfileShareMetadata(profile, unit, newLink?.shareToken);
  const urlWith = (token?: string) =>
    buildShareProfileUrl(unit.unitSlug, profile.profileId, origin, token);
  const shareUrl = urlWith(newLink?.shareToken);
  const shareMessage = buildProfileShareMessage(metadata, shareUrl, details);
  const messageRows = Math.max(4, Math.min(20, shareMessage.split("\n").length + 1));

  const preferred = applySharePreferencesToProfile(profile, shareLinks.preferences);
  const isPreferredApplied =
    !isEmpty(preferred) &&
    isEmpty(
      subtractShareSelectionKeys(
        preferred,
        details.map((item) => item.key),
        selection?.photoFileIds ?? []
      )
    );

  const knownLinks =
    newLink && !shareLinks.links.some((link) => link.shareId === newLink.shareId)
      ? [
          ...shareLinks.links,
          {
            ...newLink,
            status: "ACTIVE" as const,
            selectedItemCount: selectedCount,
            submissionCount: 0,
            lastUsedAt: null,
          },
        ]
      : shareLinks.links;

  const changePublicNotes = async (isAllowed: boolean) => {
    setIsCopied(false);
    if (!newLink && !isAllowed && selectedCount === 0) return setAllowPublicNotes(false);
    const created = await shareLinks.create(isAllowed, { selection, expiresInDays });
    if (!created) return;
    setAllowPublicNotes(isAllowed);
    notify({
      type: "success",
      message: isAllowed
        ? "Anonymous sharing enabled — anyone with this link can view selected info and add notes."
        : "Authentication required — visitors must sign in before viewing this link.",
    });
  };

  /** A link that exists already shows the new selection at once. */
  const changeSelection = async (next: ShareSelectedItems | null) => {
    setIsCopied(false);
    setSelection(next);
    if (newLink) await shareLinks.update(newLink.shareId, { selection: next });
  };

  const applyItems = async (next: ShareSelectedItems | null, savePreferences: boolean) => {
    setOpenWindow(null);
    setIsCopied(false);
    setSelection(next);
    if (!newLink && !next) return;
    const options = { selection: next, savePreferences };
    const isDone = newLink
      ? await shareLinks.update(newLink.shareId, options)
      : await shareLinks.create(allowPublicNotes, { ...options, expiresInDays });
    if (!isDone) return;
    const applied = newLink
      ? "Updated shared items (same link unchanged)."
      : "Selected info items applied to this share link.";
    notify({
      type: "success",
      message: savePreferences
        ? "Selected items applied and saved as your default preferences."
        : applied,
    });
  };

  const changePreferred = async (isWanted: boolean) => {
    if (!isWanted) {
      setPreferredAdded({ details: [], photos: [] });
      return changeSelection(
        subtractShareSelectionKeys(selection, preferredAdded.details, preferredAdded.photos)
      );
    }
    const available =
      preferred ??
      applySharePreferencesToProfile(
        profile,
        (await shareLinks.reload())?.shareProfilePreferences ?? null
      );
    if (!available) {
      return notify({
        type: "info",
        message: "No saved preferred info items are available for this profile.",
      });
    }
    const { merged, addedDetailKeys, addedPhotoIds } = mergeShareSelections(selection, available);
    setPreferredAdded(({ details: keys, photos }) => ({
      details: [...keys, ...addedDetailKeys],
      photos: [...photos, ...addedPhotoIds],
    }));
    return changeSelection(merged);
  };

  const clearSelection = () => {
    setPreferredAdded({ details: [], photos: [] });
    void changeSelection(null);
  };

  const changeExpiry = async (days: number | null) => {
    const previous = expiresInDays;
    setExpiresInDays(days);
    if (!newLink) return;
    const isDone = await shareLinks.update(newLink.shareId, { expiresInDays: days });
    if (!isDone) return setExpiresInDays(previous);
    notify({
      type: "success",
      message: days
        ? `This link stops working in ${days} days.`
        : "This link works until you revoke it.",
    });
  };

  /** The address to share. A chosen selection needs a link, which is made now if there is none. */
  const prepareUrl = async (): Promise<string | null> => {
    if (newLink) return shareUrl;
    if (needsLink) {
      const link = await shareLinks.create(allowPublicNotes, { selection, expiresInDays });
      return link && urlWith(link.shareToken);
    }
    void shareLinks.recordPlainShare();
    return shareUrl;
  };

  const showCopied = (message: string) => {
    setIsCopied(true);
    clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => setIsCopied(false), 3000);
    notify({ type: "success", message });
  };

  const copy = async () => {
    const url = await prepareUrl();
    if (!url) return;
    if (await copyShareTextToClipboard(buildProfileShareMessage(metadata, url, details))) {
      showCopied(`Profile share message and link copied for ${metadata.profileName}.`);
    } else {
      messageRef.current?.select();
      notify({
        type: "warning",
        message: "Could not copy automatically. Please copy the highlighted text manually.",
      });
    }
  };

  const shareNatively = async () => {
    const url = await prepareUrl();
    if (!url) return;
    const copying = copyShareTextToClipboard(buildProfileShareMessage(metadata, url, details));
    const outcome = await invokeNativeProfileShare(metadata, url, details);
    const wasCopied = await copying;
    if (outcome === "cancelled") return;
    if (outcome === "shared") {
      notify({
        type: "success",
        message: `Shared ${metadata.profileName}${wasCopied ? " and copied link to clipboard" : ""}.`,
      });
    } else if (wasCopied) {
      showCopied(
        `Native sharing is unavailable on this device. Share message and link copied for ${metadata.profileName}.`
      );
    } else {
      notify({
        type: "warning",
        message: "Native sharing is unavailable. Please copy the share details manually.",
      });
    }
  };

  const isPrivateProfile =
    profile.isPrivateProfile || profile.status === "PRIVATE" || profile.visibility === "PRIVATE";

  return (
    <>
      <div
        className={styles.backdrop}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${testId}-title`}
        data-testid={testId}
        onClick={(event) => {
          event.stopPropagation();
          onClose();
        }}
      >
        <div className={styles.dialog} onClick={(event) => event.stopPropagation()}>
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
              onClick={onClose}
              aria-label="Close share dialog"
              data-testid={`${testId}-close-icon`}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>

          <div className={styles.scrollBody} data-testid={`${testId}-scroll-body`}>
            {allowPublicNotesOption && (
              <div className={styles.controlsSection}>
                <div className={styles.actionRow} data-testid={`${testId}-action-row`}>
                  <div
                    className={styles.accessControlGroup}
                    data-testid={`${testId}-access-control-group`}
                  >
                    <label
                      className={styles.checkboxControl}
                      data-testid={`${testId}-public-notes-label`}
                    >
                      <input
                        type="checkbox"
                        className={styles.checkboxInput}
                        checked={allowPublicNotes}
                        disabled={isBusy}
                        onChange={(event) => void changePublicNotes(event.target.checked)}
                        data-testid={`${testId}-public-notes-checkbox`}
                      />
                      <span className={styles.checkboxText}>Anyone Can Add Notes</span>
                      {isBusy && <Loader2 size={13} className={styles.spin} aria-hidden="true" />}
                    </label>

                    {knownLinks.length > 0 && (
                      <button
                        type="button"
                        className={styles.revokeControlBtn}
                        disabled={isBusy}
                        onClick={() => {
                          void shareLinks.reload();
                          setOpenWindow("links");
                        }}
                        data-testid={`${testId}-revoke-links-btn`}
                      >
                        <ShieldOff size={13} aria-hidden="true" />
                        <span>Revoke Link/s</span>
                      </button>
                    )}
                  </div>

                  {needsLink && (
                    <label className={styles.expiryControl}>
                      <span>Link works for</span>
                      <select
                        className={styles.expirySelect}
                        value={expiresInDays ?? ""}
                        disabled={isBusy}
                        onChange={(event) => void changeExpiry(Number(event.target.value) || null)}
                        data-testid={`${testId}-expiry-select`}
                      >
                        <option value="">Until I revoke it</option>
                        {SHARE_LINK_DAYS.map((days) => (
                          <option key={days} value={days}>
                            {days} days
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>

                {shareLinks.error && (
                  <p
                    className={styles.errorText}
                    role="alert"
                    data-testid={`${testId}-share-link-error`}
                  >
                    {shareLinks.error}
                  </p>
                )}
              </div>
            )}

            <div className={styles.previewCard} data-testid={`${testId}-metadata`}>
              <div className={styles.previewLinePrimary} data-testid={`${testId}-title-line`}>
                {formatSharePreviewTitle(metadata)}
              </div>
              <div className={styles.previewLineSecondary} data-testid={`${testId}-dob`}>
                {formatShareSecondaryLine(metadata, details)}
              </div>
              {photoCount > 0 && (
                <div
                  className={styles.selectedPhotoNote}
                  data-testid={`${testId}-selected-photo-count`}
                >
                  {photoCount} photo{photoCount === 1 ? "" : "s"} selected
                </div>
              )}

              {allowPublicNotesOption && (
                <div
                  className={styles.previewControlsRow}
                  data-testid={`${testId}-preview-controls-row`}
                >
                  <label
                    className={styles.preferredCheckboxLabel}
                    data-testid={`${testId}-add-preferred-label`}
                  >
                    <input
                      type="checkbox"
                      className={styles.checkboxInput}
                      checked={isPreferredApplied}
                      disabled={isBusy}
                      onChange={(event) => void changePreferred(event.target.checked)}
                      data-testid={`${testId}-add-preferred-checkbox`}
                    />
                    <span>Add My Preferred Info</span>
                  </label>
                  <div className={styles.previewControlsRight}>
                    <button
                      type="button"
                      className={styles.addMoreBtn}
                      disabled={isBusy}
                      onClick={() => setOpenWindow("items")}
                      data-testid={`${testId}-add-more-btn`}
                    >
                      <ListChecks size={13} aria-hidden="true" />
                      <span>Add More{selectedCount > 0 && ` (${selectedCount})`}</span>
                    </button>
                    <button
                      type="button"
                      className={styles.inlineClearBtn}
                      disabled={isBusy || selectedCount === 0}
                      onClick={clearSelection}
                      data-testid={`${testId}-clear-selected-btn`}
                    >
                      Clear
                    </button>
                  </div>
                </div>
              )}
            </div>

            {isPrivateProfile && !needsLink && (
              <div className={styles.privateNotice} data-testid={`${testId}-private-notice`}>
                <Lock size={15} aria-hidden="true" />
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
                rows={messageRows}
                className={styles.messagePreview}
                value={shareMessage}
                onFocus={(event) => event.currentTarget.select()}
                data-testid={`${testId}-message-input`}
              />
            </div>
            <div className={styles.urlFieldGroup}>
              <label htmlFor={`${testId}-url-input`} className={styles.urlLabel}>
                Shareable Profile URL
              </label>
              <input
                id={`${testId}-url-input`}
                type="text"
                readOnly
                className={styles.urlInput}
                value={shareUrl}
                onFocus={(event) => event.currentTarget.select()}
                data-testid={`${testId}-url-input`}
              />
            </div>
          </div>

          <div className={styles.actions}>
            <button
              type="button"
              className={styles.closeBtn}
              onClick={onClose}
              data-testid={`${testId}-close-btn`}
            >
              Close
            </button>
            <button
              type="button"
              className={`${styles.copyBtn} ${isCopied ? styles.copyBtnCopied : ""}`}
              onClick={() => void copy()}
              disabled={isBusy}
              data-testid={`${testId}-copy-btn`}
            >
              {isCopied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
              <span>{isCopied ? "Copied" : "Copy Link"}</span>
            </button>
            {typeof navigator !== "undefined" && typeof navigator.share === "function" && (
              <button
                type="button"
                className={styles.nativeShareBtn}
                onClick={() => void shareNatively()}
                disabled={isBusy}
                data-testid={`${testId}-native-share-btn`}
              >
                <Share2 size={15} aria-hidden="true" />
                <span>Share</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {openWindow === "items" && (
        <SelectShareItemsModal
          profile={profile}
          initialSelection={selection}
          savedPreferences={shareLinks.preferences}
          onCancel={() => setOpenWindow(null)}
          onApply={(next, savePreferences) => void applyItems(next, savePreferences)}
        />
      )}
      {openWindow === "links" && (
        <ManageShareLinksModal
          links={knownLinks}
          onRevoke={shareLinks.revoke}
          onRevoked={(shareId) => {
            if (!shareId || shareId === newLink?.shareId) setAllowPublicNotes(false);
            if (!shareId) setOpenWindow(null);
          }}
          onClose={() => setOpenWindow(null)}
          testId={testId}
        />
      )}
    </>
  );
}
