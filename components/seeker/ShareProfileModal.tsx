"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Check, ChevronRight, Copy, Images, ListChecks, Lock, Share2 } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { useNotification } from "@/components/ui/NotificationToast";
import { Spinner } from "@/components/ui/Spinner";
import { Switch } from "@/components/ui/Switch";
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
  /** Some browsers do not let a page copy; the text is shown then. */
  const [isCopyBlocked, setIsCopyBlocked] = useState(false);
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
    // The switch moves at once, and back again when the link could not be made.
    setAllowPublicNotes(isAllowed);
    if (!newLink && !isAllowed && selectedCount === 0) return;
    const created = await shareLinks.create(isAllowed, { selection, expiresInDays });
    if (!created) return setAllowPublicNotes(!isAllowed);
    notify({
      type: "success",
      message: isAllowed
        ? "Anyone with this link can now see it and leave you notes."
        : "People now have to sign in before they see this link.",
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
      ? "The link now shows your new choice. Its address is the same."
      : "The link shows what you chose.";
    notify({
      type: "success",
      message: savePreferences
        ? "The link shows what you chose, and we remember it for next time."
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
        message:
          "Nothing is saved for this yet. Choose with “Add More”, and tick “Always Add These Items If Available”.",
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

  const askToCopy = () => {
    setIsCopyBlocked(true);
    messageRef.current?.select();
  };

  const copy = async () => {
    const url = await prepareUrl();
    if (!url) return;
    if (await copyShareTextToClipboard(buildProfileShareMessage(metadata, url, details))) {
      showCopied(`Text and link for ${metadata.profileName} copied.`);
    } else {
      askToCopy();
      notify({ type: "warning", message: "This browser did not let us copy the text." });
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
        message: `Shared ${metadata.profileName}${wasCopied ? " and copied the link" : ""}.`,
      });
    } else if (wasCopied) {
      showCopied(
        `This device cannot share directly, so the text and link for ${metadata.profileName} are copied.`
      );
    } else {
      askToCopy();
      notify({ type: "warning", message: "This device could not share or copy the text." });
    }
  };

  const canShareNatively =
    typeof navigator !== "undefined" && typeof navigator.share === "function";
  const isPrivateProfile =
    profile.isPrivateProfile || profile.status === "PRIVATE" || profile.visibility === "PRIVATE";

  return (
    <>
      <Modal
        title="Share Profile"
        icon={<Share2 size={18} aria-hidden="true" />}
        closeLabel="Close share dialog"
        onClose={onClose}
        maxWidth={500}
        testId={testId}
      >
        <div className={styles.scrollBody} data-testid={`${testId}-scroll-body`}>
          {allowPublicNotesOption && (
            <div className={styles.rows} data-testid={`${testId}-action-row`}>
              <Switch
                label="Anyone Can Add Notes"
                hint={
                  allowPublicNotes
                    ? "Everybody with this link sees it, and can leave you notes."
                    : "People sign in before they see anything."
                }
                isOn={allowPublicNotes}
                isDisabled={isBusy}
                onChange={(isAllowed) => void changePublicNotes(isAllowed)}
                testId={`${testId}-public-notes-checkbox`}
              />

              {needsLink && (
                <label className={styles.expiry}>
                  <span>Link works for</span>
                  <select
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

              {knownLinks.length > 0 && (
                <button
                  type="button"
                  className={styles.linksRow}
                  disabled={isBusy}
                  onClick={() => {
                    void shareLinks.reload();
                    setOpenWindow("links");
                  }}
                  data-testid={`${testId}-revoke-links-btn`}
                >
                  <span>Revoke Link/s</span>
                  <span className={styles.linksCount}>
                    {knownLinks.length === 1 ? "1 link works" : `${knownLinks.length} links work`}
                  </span>
                  <ChevronRight size={18} aria-hidden="true" />
                </button>
              )}
            </div>
          )}

          {shareLinks.error && (
            <p
              className={styles.errorText}
              role="alert"
              data-testid={`${testId}-share-link-error`}
            >
              {shareLinks.error}
            </p>
          )}

          <div className={styles.message} data-testid={`${testId}-metadata`}>
            <span className={styles.messageHeading}>They receive</span>
            <div className={styles.bubble}>
              <strong data-testid={`${testId}-title-line`}>{formatSharePreviewTitle(metadata)}</strong>
              <span data-testid={`${testId}-dob`}>{formatShareSecondaryLine(metadata, details)}</span>
              {photoCount > 0 && (
                <span
                  className={styles.photoCount}
                  data-testid={`${testId}-selected-photo-count`}
                >
                  <Images size={15} aria-hidden="true" /> {photoCount} photo
                  {photoCount === 1 ? "" : "s"} selected
                </span>
              )}
            </div>

            {allowPublicNotesOption && (
              <>
                <Switch
                  label="Add My Preferred Info"
                  hint="What you always share, as far as this profile has it."
                  isOn={isPreferredApplied}
                  isDisabled={isBusy}
                  onChange={(isWanted) => void changePreferred(isWanted)}
                  testId={`${testId}-add-preferred-checkbox`}
                />
                <div className={styles.choose}>
                  <button
                    type="button"
                    className={styles.addMoreBtn}
                    disabled={isBusy}
                    onClick={() => setOpenWindow("items")}
                    data-testid={`${testId}-add-more-btn`}
                  >
                    <ListChecks size={16} aria-hidden="true" />
                    Add More{selectedCount > 0 && ` (${selectedCount})`}
                  </button>
                  <button
                    type="button"
                    className={styles.clearBtn}
                    disabled={isBusy || selectedCount === 0}
                    onClick={clearSelection}
                    data-testid={`${testId}-clear-selected-btn`}
                  >
                    Clear
                  </button>
                </div>
              </>
            )}
          </div>

          {isPrivateProfile && !needsLink && (
            <div className={styles.privateNotice} data-testid={`${testId}-private-notice`}>
              <Lock size={17} aria-hidden="true" />
              <span>
                This profile is private, so this link opens for you only. Choose with “Add More”
                what others may see.
              </span>
            </div>
          )}

          <label className={styles.field}>
            Shareable Profile URL
            <input
              type="text"
              readOnly
              value={shareUrl}
              onFocus={(event) => event.currentTarget.select()}
              data-testid={`${testId}-url-input`}
            />
          </label>

          {isCopyBlocked && (
            <label className={styles.field}>
              Please copy this text yourself
              <textarea
                ref={messageRef}
                readOnly
                autoFocus
                rows={Math.min(12, shareMessage.split("\n").length + 1)}
                value={shareMessage}
                onFocus={(event) => event.currentTarget.select()}
                data-testid={`${testId}-message-input`}
              />
            </label>
          )}
        </div>

        <div className={styles.actions}>
          <button
            type="button"
            className={`${canShareNatively ? styles.secondBtn : styles.mainBtn} ${
              isCopied ? styles.isCopied : ""
            }`}
            onClick={() => void copy()}
            disabled={isBusy}
            data-testid={`${testId}-copy-btn`}
          >
            {isBusy ? (
              <Spinner size={17} />
            ) : isCopied ? (
              <Check size={17} aria-hidden="true" />
            ) : (
              <Copy size={17} aria-hidden="true" />
            )}
            {isCopied ? "Copied" : "Copy Link"}
          </button>
          {canShareNatively && (
            <button
              type="button"
              className={styles.mainBtn}
              onClick={() => void shareNatively()}
              disabled={isBusy}
              data-testid={`${testId}-native-share-btn`}
            >
              <Share2 size={17} aria-hidden="true" />
              Share
            </button>
          )}
        </div>
      </Modal>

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
