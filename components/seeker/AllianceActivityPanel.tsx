"use client";

import { useMemo, useState } from "react";
import { Lock, Loader2, Send, Share2 } from "lucide-react";
import type { AllianceTimelineEntry, AllianceViewerDto } from "@/types/alliance";
import styles from "./AllianceActivityPanel.module.css";

interface AllianceActivityPanelProps {
  alliance: AllianceViewerDto;
  apiBasePath: string;
  commentCsrfToken: string;
  onCommentsUpdated?: (allianceId: string, nextPrivateEntries: AllianceTimelineEntry[]) => void;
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
 * PRIVATE entries/comments. Architecturally separate from future direct messaging.
 */
export function AllianceActivityPanel({
  alliance,
  apiBasePath,
  commentCsrfToken,
  onCommentsUpdated,
}: AllianceActivityPanelProps) {
  const [message, setMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [localPrivateEntries, setLocalPrivateEntries] = useState<AllianceTimelineEntry[]>(
    alliance.myPrivateEntries
  );

  // Keep synced when parent refreshes alliance object
  const effectivePrivateEntries =
    alliance.myPrivateEntries.length >= localPrivateEntries.length
      ? alliance.myPrivateEntries
      : localPrivateEntries;

  const combinedTimeline = useMemo(() => {
    const merged = [
      ...alliance.sharedEvents.filter((e) => e.visibility === "SHARED"),
      ...effectivePrivateEntries.filter((e) => e.visibility === "PRIVATE"),
    ];
    return merged.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  }, [alliance.sharedEvents, effectivePrivateEntries]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = message.trim();
    if (!trimmed || isSubmitting) return;
    setIsSubmitting(true);
    setError("");
    try {
      const res = await fetch(
        `${apiBasePath}/alliances/${encodeURIComponent(alliance.allianceId)}/comments`,
        {
          method: "POST",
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
        throw new Error(data?.error || "Unable to save private comment.");
      }
      const nextComments: AllianceTimelineEntry[] = Array.isArray(data.comments)
        ? data.comments
        : [...effectivePrivateEntries, data.comment];
      setLocalPrivateEntries(nextComments);
      onCommentsUpdated?.(alliance.allianceId, nextComments);
      setMessage("");
    } catch (err) {
      setError((err as Error).message || "Unable to save private comment.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section
      className={styles.panel}
      aria-label="Activity and private notes"
      data-testid="alliance-activity-panel"
    >
      <div className={styles.headerRow}>
        <h4 className={styles.title}>Activity &amp; Private Notes</h4>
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
            return (
              <li
                key={entry.entryId}
                className={`${styles.entryItem} ${
                  isShared ? styles.entryShared : styles.entryPrivate
                }`}
                data-visibility={entry.visibility}
              >
                <div className={styles.entryMetaRow}>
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
                  <span className={styles.timestamp}>
                    {formatEventTime(entry.createdAt)}
                  </span>
                </div>
                <p className={styles.entryMessage}>{entry.message}</p>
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
        />
        <button
          type="submit"
          className={styles.submitBtn}
          disabled={isSubmitting || !message.trim()}
        >
          {isSubmitting ? (
            <Loader2 size={14} aria-hidden="true" />
          ) : (
            <Send size={14} aria-hidden="true" />
          )}
          <span>Save Note</span>
        </button>
      </form>
    </section>
  );
}
