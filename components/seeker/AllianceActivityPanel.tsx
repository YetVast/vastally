"use client";

import { useState } from "react";
import { Check, Info, Lock, Pencil, Share2, Trash2, X } from "lucide-react";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { useLoadingOverlay } from "@/components/ui/LoadingOverlay";
import { useNotification } from "@/components/ui/NotificationToast";
import { apiJson } from "@/lib/client/api";
import { errorMessage } from "@/lib/errors";
import { formatDateTime } from "@/lib/ui/format-date";
import { unitPaths } from "@/lib/vmv/unit-paths";
import type { AllianceTimelineEntry, AllianceViewerDto } from "@/types/alliance";
import { AnonymousNoteInfoModal } from "./AnonymousNoteInfoModal";
import styles from "./AllianceActivityPanel.module.css";

interface AllianceActivityPanelProps {
  alliance: AllianceViewerDto;
  unitSlug: string;
  onChange?: (alliance: AllianceViewerDto) => void;
}

/** What both families can see happened, together with the notes only this member can see. */
export function AllianceActivityPanel({ alliance, unitSlug, onChange }: AllianceActivityPanelProps) {
  const { notify } = useNotification();
  const { runWithLoading } = useLoadingOverlay();
  const [editing, setEditing] = useState<{ entryId: string; text: string } | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState("");
  const [infoEntry, setInfoEntry] = useState<AllianceTimelineEntry | null>(null);

  const isPrivateRecord = alliance.recordKind === "PRIVATE_PROFILE";
  const entries = [
    ...(isPrivateRecord ? [] : alliance.sharedEvents.filter((e) => e.visibility === "SHARED")),
    ...alliance.myPrivateEntries.filter((e) => e.visibility === "PRIVATE"),
  ].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));

  const changeNote = async (
    entryId: string,
    request: { method: "PATCH"; body: { message: string } } | { method: "DELETE" },
    texts: { progress: string; done: string; failed: string }
  ) => {
    if (isBusy) return;
    setIsBusy(true);
    setError("");
    try {
      await runWithLoading(
        texts.progress,
        async () => {
          const { comments } = await apiJson<{ comments: AllianceTimelineEntry[] }>(
            `${unitPaths(unitSlug).api}/alliances/${encodeURIComponent(alliance.allianceId)}/comments/${encodeURIComponent(entryId)}`,
            { ...request, errorMessage: `${texts.failed}.` }
          );
          onChange?.({ ...alliance, myPrivateEntries: comments });
          setEditing(null);
          setDeletingId(null);
          notify({ type: "success", message: texts.done });
        },
        { errorTitle: texts.failed }
      );
    } catch (problem) {
      setError(errorMessage(problem, `${texts.failed}.`));
    } finally {
      setIsBusy(false);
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

      {entries.length === 0 && <p className={styles.emptyNote}>No activity recorded yet.</p>}
      <ul className={styles.timelineList}>
        {entries.map((entry) => {
          const { entryId } = entry;
          const isShared = entry.visibility === "SHARED";
          const isFromVisitor =
            !isShared &&
            (entry.eventType === "ANONYMOUS_PRIVATE_COMMENT" || Boolean(entry.isAnonymous));
          const isOwnNote = !isShared && !isFromVisitor && entry.eventType === "PRIVATE_COMMENT";
          const isEditing = editing?.entryId === entryId;
          return (
            <li
              key={entryId}
              className={`${styles.entryItem} ${isShared ? styles.entryShared : styles.entryPrivate}`}
              data-visibility={entry.visibility}
              data-anonymous={isFromVisitor || undefined}
            >
              <div className={styles.entryMetaRow}>
                <span className={styles.metaBadgeGroup}>
                  <span
                    className={`${styles.visibilityTag} ${
                      isShared ? styles.tagShared : styles.tagPrivate
                    }`}
                  >
                    {isShared ? (
                      <Share2 size={10} aria-hidden="true" />
                    ) : (
                      <Lock size={10} aria-hidden="true" />
                    )}
                    {isShared ? "Shared Event" : "Private Note"}
                  </span>
                  {isFromVisitor && (
                    <strong className={styles.contributorAuthor} data-testid="anonymous-note-author">
                      {entry.contributorLabel || "Someone"}
                    </strong>
                  )}
                </span>
                <span className={styles.entryActions}>
                  <span className={styles.timestamp}>{formatDateTime(entry.createdAt)}</span>
                  {isFromVisitor && (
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
                  {isOwnNote && !isEditing && (
                    <button
                      type="button"
                      className={styles.inlineIconBtn}
                      disabled={isBusy}
                      aria-label="Edit private note"
                      title="Edit note"
                      onClick={() => {
                        setError("");
                        setEditing({ entryId, text: entry.message });
                      }}
                    >
                      <Pencil size={12} aria-hidden="true" />
                    </button>
                  )}
                  {(isOwnNote || isFromVisitor) && !isEditing && (
                    <button
                      type="button"
                      className={`${styles.inlineIconBtn} ${styles.inlineDeleteBtn}`}
                      disabled={isBusy}
                      aria-label="Delete private note"
                      title="Delete note"
                      onClick={() => {
                        setError("");
                        setDeletingId(entryId);
                      }}
                    >
                      <Trash2 size={12} aria-hidden="true" />
                    </button>
                  )}
                </span>
              </div>

              {isEditing ? (
                <form
                  className={styles.composerForm}
                  onSubmit={(event) => {
                    event.preventDefault();
                    const message = editing.text.trim();
                    if (!message) return;
                    void changeNote(
                      entryId,
                      { method: "PATCH", body: { message } },
                      {
                        progress: "Updating private note...",
                        done: "Private note updated.",
                        failed: "Unable to Update Note",
                      }
                    );
                  }}
                >
                  <input
                    type="text"
                    className={styles.commentInput}
                    maxLength={1000}
                    value={editing.text}
                    disabled={isBusy}
                    aria-label="Edit private note text"
                    onChange={(event) => setEditing({ entryId, text: event.target.value })}
                  />
                  <button
                    type="submit"
                    className={styles.submitBtn}
                    disabled={isBusy || !editing.text.trim()}
                  >
                    <Check size={13} aria-hidden="true" />
                    <span>Save</span>
                  </button>
                  <button
                    type="button"
                    className={styles.cancelBtn}
                    disabled={isBusy}
                    onClick={() => setEditing(null)}
                  >
                    <X size={13} aria-hidden="true" />
                    <span>Cancel</span>
                  </button>
                </form>
              ) : (
                <p className={styles.entryMessage}>{entry.message}</p>
              )}
            </li>
          );
        })}
      </ul>

      {error && !deletingId && (
        <p className={styles.errorText} role="alert">
          {error}
        </p>
      )}

      <ConfirmModal
        open={deletingId !== null}
        title="Delete Note?"
        message="This private note will be permanently deleted and cannot be recovered."
        confirmLabel="Confirm Delete"
        variant="danger"
        busy={isBusy}
        errorMessage={error}
        onConfirm={() =>
          deletingId &&
          changeNote(
            deletingId,
            { method: "DELETE" },
            {
              progress: "Deleting private note...",
              done: "Private note deleted.",
              failed: "Unable to Delete Note",
            }
          )
        }
        onCancel={() => {
          setDeletingId(null);
          setError("");
        }}
        testId="delete-note-confirm-modal"
      />
      <AnonymousNoteInfoModal
        open={infoEntry !== null}
        metadata={infoEntry?.deviceMetadata}
        fallbackSubmittedAt={infoEntry?.createdAt}
        onClose={() => setInfoEntry(null)}
      />
    </section>
  );
}
