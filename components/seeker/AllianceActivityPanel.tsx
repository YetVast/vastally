"use client";

import { useMemo, useState } from "react";
import { Check, Info, Lock, Loader2, Pencil, Send, Share2, Trash2, X } from "lucide-react";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { useLoadingOverlay } from "@/components/ui/LoadingOverlay";
import { useNotification } from "@/components/ui/NotificationToast";
import { collectBrowserDeviceMetadata } from "@/lib/seeker/device-metadata";
import type { AllianceTimelineEntry, AllianceViewerDto } from "@/types/alliance";
import { AnonymousNoteInfoModal } from "./AnonymousNoteInfoModal";
import styles from "./AllianceActivityPanel.module.css";

interface AllianceNoteComposerProps {
  allianceId?: string | null;
  targetProfileId?: string;
  apiBasePath: string;
  commentCsrfToken: string;
  currentPrivateEntries: AllianceTimelineEntry[];
  onCommentsUpdated?: (allianceId: string, nextPrivateEntries: AllianceTimelineEntry[]) => void;
  onAllianceUpdated?: (
    alliance: AllianceViewerDto,
    nextPrivateEntries: AllianceTimelineEntry[],
    autoSaved: boolean
  ) => void;
  onNoteAdded?: () => void;
  variant?: "inline" | "sticky-footer";
}

/**
 * Reusable author-private note composer.
 * Mounted inside the static Profile View modal footer whenever Private Notes is enabled
 * so the input + Send button remain permanently visible above the mobile keyboard and safe area.
 *
 * Automatically saves the profile for the authenticated user on submit when not already saved.
 */
export function AllianceNoteComposer({
  allianceId,
  targetProfileId,
  apiBasePath,
  commentCsrfToken,
  currentPrivateEntries,
  onCommentsUpdated,
  onAllianceUpdated,
  onNoteAdded,
  variant = "inline",
}: AllianceNoteComposerProps) {
  const { notify } = useNotification();
  const { runWithLoading } = useLoadingOverlay();
  const [message, setMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = message.trim();
    if (!trimmed || isSubmitting) return;
    if (!allianceId && !targetProfileId) {
      setError("Unable to determine target profile for this note.");
      return;
    }
    setIsSubmitting(true);
    setError("");
    const endpoint = allianceId
      ? `${apiBasePath}/alliances/${encodeURIComponent(allianceId)}/comments`
      : `${apiBasePath}/profiles/${encodeURIComponent(targetProfileId!)}/notes`;
    try {
      await runWithLoading(
        "Saving private note...",
        async () => {
          const res = await fetch(endpoint, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-csrf-token": commentCsrfToken,
            },
            body: JSON.stringify({
              message: trimmed,
              csrfToken: commentCsrfToken,
            }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            throw new Error(data?.error || "Unable to save private comment.");
          }
          const nextComments: AllianceTimelineEntry[] = Array.isArray(data.comments)
            ? data.comments
            : [...currentPrivateEntries, data.comment];
          const resolvedAllianceId =
            (typeof data.allianceId === "string" && data.allianceId) ||
            data.alliance?.allianceId ||
            allianceId ||
            "";
          const autoSaved = Boolean(data.autoSaved);
          if (data.alliance && onAllianceUpdated) {
            onAllianceUpdated(data.alliance as AllianceViewerDto, nextComments, autoSaved);
          } else if (resolvedAllianceId) {
            onCommentsUpdated?.(resolvedAllianceId, nextComments);
          }
          setMessage("");
          onNoteAdded?.();
          notify({
            type: "success",
            message: autoSaved
              ? "Private note saved and profile added to your Saved Profiles."
              : "Private note added.",
          });
        },
        {
          errorTitle: "Unable to Save Note",
          key: `note-add-${allianceId || targetProfileId}`,
        }
      );
    } catch (err) {
      const msg = (err as Error).message || "Unable to save private comment.";
      setError(msg);
      notify({ type: "error", message: msg });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className={variant === "sticky-footer" ? styles.stickyComposerWrap : styles.inlineComposerWrap}
      data-testid={variant === "sticky-footer" ? "profile-modal-notes-footer" : "alliance-note-composer"}
    >
      {error && (
        <p className={styles.errorText} role="alert">
          {error}
        </p>
      )}
      <form onSubmit={handleSubmit} className={styles.composerForm}>
        <input
          type="text"
          className={styles.commentInput}
          maxLength={1000}
          placeholder="Add a private note (only visible to you)..."
          aria-label="Add a private note"
          value={message}
          disabled={isSubmitting}
          onChange={(e) => setMessage(e.target.value)}
          data-testid="private-note-input"
        />
        <button
          type="submit"
          className={styles.submitBtn}
          disabled={isSubmitting || !message.trim()}
          aria-label="Send private note"
          data-testid="private-note-send-btn"
        >
          {isSubmitting ? (
            <Loader2 size={14} className={styles.spin} aria-hidden="true" />
          ) : (
            <Send size={14} aria-hidden="true" />
          )}
          <span>Send</span>
        </button>
      </form>
    </div>
  );
}

interface AnonymousNoteComposerProps {
  targetProfileId: string;
  apiBasePath: string;
  shareToken: string;
  onNoteSubmitted?: (submittedAt: string) => void;
  variant?: "inline" | "sticky-footer";
}

/**
 * Sticky note submission footer rendered strictly for anonymous visitors holding a
 * valid public-note capability link. Collects only permitted, non-invasive browser
 * metadata and never displays existing notes or account controls.
 */
export function AnonymousNoteComposer({
  targetProfileId,
  apiBasePath,
  shareToken,
  onNoteSubmitted,
  variant = "sticky-footer",
}: AnonymousNoteComposerProps) {
  const { notify } = useNotification();
  const { runWithLoading } = useLoadingOverlay();
  const [message, setMessage] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [submittedNotice, setSubmittedNotice] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = message.trim();
    if (!trimmed || isSubmitting) return;
    setIsSubmitting(true);
    setError("");
    setSubmittedNotice("");
    try {
      await runWithLoading(
        "Submitting note...",
        async () => {
          const clientMetadata = await collectBrowserDeviceMetadata();
          const res = await fetch(
            `${apiBasePath}/profiles/${encodeURIComponent(targetProfileId)}/share-notes`,
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                shareToken,
                message: trimmed,
                clientMetadata,
                honeypot,
              }),
            }
          );
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            throw new Error(data?.error || "Unable to submit note.");
          }
          setMessage("");
          const submittedAt =
            typeof data.submittedAt === "string"
              ? data.submittedAt
              : new Date().toISOString();
          setSubmittedNotice("Your note has been submitted privately.");
          onNoteSubmitted?.(submittedAt);
          notify({
            type: "success",
            message: "Your note has been submitted privately.",
          });
        },
        {
          errorTitle: "Unable to Submit Note",
          key: `anon-note-${targetProfileId}`,
        }
      );
    } catch (err) {
      const msg = (err as Error).message || "Unable to submit note.";
      setError(msg);
      notify({ type: "error", message: msg });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className={variant === "sticky-footer" ? styles.stickyComposerWrap : styles.inlineComposerWrap}
      data-testid="anonymous-note-composer-footer"
    >
      {error && (
        <p className={styles.errorText} role="alert" data-testid="anonymous-note-error">
          {error}
        </p>
      )}
      {submittedNotice && !error && (
        <p className={styles.successText} role="status" data-testid="anonymous-note-success">
          {submittedNotice}
        </p>
      )}
      <form onSubmit={handleSubmit} className={styles.composerForm}>
        <input
          type="text"
          name="website"
          value={honeypot}
          onChange={(e) => setHoneypot(e.target.value)}
          tabIndex={-1}
          autoComplete="off"
          aria-hidden="true"
          className={styles.honeypotField}
        />
        <input
          type="text"
          className={styles.commentInput}
          maxLength={1000}
          placeholder="Add a private note..."
          aria-label="Add a private note"
          value={message}
          disabled={isSubmitting}
          onChange={(e) => setMessage(e.target.value)}
          data-testid="anonymous-note-input"
        />
        <button
          type="submit"
          className={styles.submitBtn}
          disabled={isSubmitting || !message.trim()}
          aria-label="Send note"
          data-testid="anonymous-note-send-btn"
        >
          {isSubmitting ? (
            <Loader2 size={14} className={styles.spin} aria-hidden="true" />
          ) : (
            <Send size={14} aria-hidden="true" />
          )}
          <span>Send</span>
        </button>
      </form>
    </div>
  );
}

interface AllianceActivityPanelProps {
  alliance: AllianceViewerDto;
  apiBasePath: string;
  commentCsrfToken: string;
  onCommentsUpdated?: (allianceId: string, nextPrivateEntries: AllianceTimelineEntry[]) => void;
  /** When true, omits the inline composer because it is pinned in the static modal footer. */
  hideComposer?: boolean;
}

function formatEventTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat("en-IN", {
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(dt);
  } catch {
    return iso;
  }
}

/**
 * Displays backend-projected SHARED system events alongside ONLY the current user's
 * PRIVATE entries/comments (with author-only edit/delete on PRIVATE_COMMENT items).
 * For PRIVATE_PROFILE records, no shared events are ever shown.
 * Architecturally separate from future direct messaging.
 */
export function AllianceActivityPanel({
  alliance,
  apiBasePath,
  commentCsrfToken,
  onCommentsUpdated,
  hideComposer = false,
}: AllianceActivityPanelProps) {
  const { notify } = useNotification();
  const { runWithLoading } = useLoadingOverlay();
  const isPrivateRecord = alliance.recordKind === "PRIVATE_PROFILE";
  const [error, setError] = useState("");
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState("");
  const [busyEntryId, setBusyEntryId] = useState<string | null>(null);
  const [pendingDeleteEntryId, setPendingDeleteEntryId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [infoEntry, setInfoEntry] = useState<AllianceTimelineEntry | null>(null);

  const effectivePrivateEntries = alliance.myPrivateEntries;

  const combinedTimeline = useMemo(() => {
    const merged = [
      ...(isPrivateRecord ? [] : alliance.sharedEvents.filter((e) => e.visibility === "SHARED")),
      ...effectivePrivateEntries.filter((e) => e.visibility === "PRIVATE"),
    ];
    return merged.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  }, [alliance.sharedEvents, effectivePrivateEntries, isPrivateRecord]);

  const handleSaveEdit = async (entryId: string) => {
    const trimmed = editingText.trim();
    if (!trimmed || busyEntryId) return;
    setBusyEntryId(entryId);
    setError("");
    try {
      await runWithLoading(
        "Updating private note...",
        async () => {
          const res = await fetch(
            `${apiBasePath}/alliances/${encodeURIComponent(alliance.allianceId)}/comments/${encodeURIComponent(entryId)}`,
            {
              method: "PATCH",
              headers: {
                "Content-Type": "application/json",
                "x-csrf-token": commentCsrfToken,
              },
              body: JSON.stringify({
                message: trimmed,
                csrfToken: commentCsrfToken,
              }),
            }
          );
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            throw new Error(data?.error || "Unable to update private comment.");
          }
          if (Array.isArray(data.comments)) {
            onCommentsUpdated?.(alliance.allianceId, data.comments);
          }
          setEditingEntryId(null);
          setEditingText("");
          notify({ type: "success", message: "Private note updated." });
        },
        {
          errorTitle: "Unable to Update Note",
          key: `note-edit-${entryId}`,
        }
      );
    } catch (err) {
      const msg = (err as Error).message || "Unable to update private comment.";
      setError(msg);
      notify({ type: "error", message: msg });
    } finally {
      setBusyEntryId(null);
    }
  };

  const handleConfirmDeleteEntry = async () => {
    const entryId = pendingDeleteEntryId;
    if (!entryId || busyEntryId) return;
    setBusyEntryId(entryId);
    setDeleteError("");
    setError("");
    try {
      await runWithLoading(
        "Deleting private note...",
        async () => {
          const res = await fetch(
            `${apiBasePath}/alliances/${encodeURIComponent(alliance.allianceId)}/comments/${encodeURIComponent(entryId)}`,
            {
              method: "DELETE",
              headers: {
                "x-csrf-token": commentCsrfToken,
              },
            }
          );
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            throw new Error(data?.error || "Unable to delete private note.");
          }
          if (Array.isArray(data.comments)) {
            onCommentsUpdated?.(alliance.allianceId, data.comments);
          }
          setPendingDeleteEntryId(null);
          notify({ type: "success", message: "Private note deleted." });
        },
        {
          errorTitle: "Unable to Delete Note",
          key: `note-delete-${entryId}`,
        }
      );
    } catch (err) {
      const msg = (err as Error).message || "Unable to delete private note.";
      setDeleteError(msg);
      notify({ type: "error", message: msg });
    } finally {
      setBusyEntryId(null);
    }
  };

  return (
    <section
      className={styles.panel}
      aria-label={isPrivateRecord ? "Private comments" : "Activity and private notes"}
      data-testid="alliance-activity-panel"
    >
      <div className={styles.headerRow}>
        <h4 className={styles.title}>
          {isPrivateRecord ? "Private Comments" : "Activity & Private Notes"}
        </h4>
        <span className={styles.privacyNote}>
          <Lock size={12} aria-hidden="true" />
          Private notes are visible only to you
        </span>
      </div>

      {combinedTimeline.length === 0 ? (
        <p className={styles.emptyNote}>No activity recorded yet.</p>
      ) : (
        <ul className={styles.timelineList}>
          {combinedTimeline.map((entry) => {
            const isShared = entry.visibility === "SHARED";
            const isAnonymousNote =
              !isShared &&
              (entry.eventType === "ANONYMOUS_PRIVATE_COMMENT" || Boolean(entry.isAnonymous));
            const isEditableComment =
              !isShared && !isAnonymousNote && entry.eventType === "PRIVATE_COMMENT";
            const isDeletableComment = isEditableComment || isAnonymousNote;
            const isEditing = editingEntryId === entry.entryId;
            const isBusy = busyEntryId === entry.entryId;

            return (
              <li
                key={entry.entryId}
                className={`${styles.entryItem} ${
                  isShared ? styles.entryShared : styles.entryPrivate
                }`}
                data-visibility={entry.visibility}
                data-anonymous={isAnonymousNote ? "true" : undefined}
              >
                <div className={styles.entryMetaRow}>
                  <span className={styles.metaBadgeGroup}>
                    <span
                      className={`${styles.visibilityTag} ${
                        isShared ? styles.tagShared : styles.tagPrivate
                      }`}
                    >
                      {isShared ? (
                        <>
                          <Share2 size={10} aria-hidden="true" />
                          Shared Event
                        </>
                      ) : (
                        <>
                          <Lock size={10} aria-hidden="true" />
                          Private Note
                        </>
                      )}
                    </span>
                    {isAnonymousNote && (
                      <strong
                        className={styles.contributorAuthor}
                        data-testid="anonymous-note-author"
                      >
                        {entry.contributorLabel || "Someone"}
                      </strong>
                    )}
                  </span>
                  <div style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem" }}>
                    <span className={styles.timestamp}>
                      {formatEventTime(entry.createdAt)}
                    </span>
                    {isAnonymousNote && (
                      <button
                        type="button"
                        className={styles.infoActionBtn}
                        aria-label="View note submission information"
                        title="Info"
                        onClick={() => setInfoEntry(entry)}
                        data-testid="anonymous-note-info-btn"
                      >
                        <Info size={12} aria-hidden="true" />
                        <span>Info</span>
                      </button>
                    )}
                    {isEditableComment && !isEditing && (
                      <button
                        type="button"
                        className={styles.inlineIconBtn}
                        disabled={Boolean(busyEntryId)}
                        aria-label="Edit private note"
                        title="Edit note"
                        onClick={() => {
                          setEditingEntryId(entry.entryId);
                          setEditingText(entry.message);
                          setError("");
                        }}
                      >
                        <Pencil size={12} aria-hidden="true" />
                      </button>
                    )}
                    {isDeletableComment && !isEditing && (
                      <button
                        type="button"
                        className={`${styles.inlineIconBtn} ${styles.inlineDeleteBtn}`}
                        disabled={Boolean(busyEntryId)}
                        aria-label="Delete private note"
                        title="Delete note"
                        onClick={() => {
                          setDeleteError("");
                          setPendingDeleteEntryId(entry.entryId);
                        }}
                      >
                        <Trash2 size={12} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                {isEditing ? (
                  <div className={styles.composerForm}>
                    <input
                      type="text"
                      className={styles.commentInput}
                      maxLength={1000}
                      value={editingText}
                      disabled={isBusy}
                      aria-label="Edit private note text"
                      onChange={(e) => setEditingText(e.target.value)}
                    />
                    <button
                      type="button"
                      className={styles.submitBtn}
                      disabled={isBusy || !editingText.trim()}
                      onClick={() => handleSaveEdit(entry.entryId)}
                    >
                      <Check size={13} aria-hidden="true" />
                      <span>Save</span>
                    </button>
                    <button
                      type="button"
                      className={styles.cancelBtn}
                      disabled={isBusy}
                      onClick={() => {
                        setEditingEntryId(null);
                        setEditingText("");
                      }}
                    >
                      <X size={13} aria-hidden="true" />
                      <span>Cancel</span>
                    </button>
                  </div>
                ) : (
                  <p className={styles.entryMessage}>{entry.message}</p>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {error && (
        <p className={styles.errorText} role="alert">
          {error}
        </p>
      )}

      {!hideComposer && (
        <AllianceNoteComposer
          allianceId={alliance.allianceId}
          apiBasePath={apiBasePath}
          commentCsrfToken={commentCsrfToken}
          currentPrivateEntries={effectivePrivateEntries}
          onCommentsUpdated={onCommentsUpdated}
          variant="inline"
        />
      )}

      <ConfirmModal
        open={Boolean(pendingDeleteEntryId)}
        title="Delete Note?"
        message="This private note will be permanently deleted and cannot be recovered."
        confirmLabel="Confirm Delete"
        cancelLabel="Cancel"
        variant="danger"
        busy={Boolean(pendingDeleteEntryId && busyEntryId === pendingDeleteEntryId)}
        errorMessage={deleteError}
        onConfirm={handleConfirmDeleteEntry}
        onCancel={() => {
          if (!busyEntryId) {
            setPendingDeleteEntryId(null);
            setDeleteError("");
          }
        }}
        testId="delete-note-confirm-modal"
      />

      <AnonymousNoteInfoModal
        open={Boolean(infoEntry)}
        metadata={infoEntry?.deviceMetadata}
        fallbackSubmittedAt={infoEntry?.createdAt}
        onClose={() => setInfoEntry(null)}
      />
    </section>
  );
}
