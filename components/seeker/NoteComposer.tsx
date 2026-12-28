"use client";

import { useState, type ReactNode } from "react";
import { Loader2, Send } from "lucide-react";
import { useLoadingOverlay } from "@/components/ui/LoadingOverlay";
import { useNotification } from "@/components/ui/NotificationToast";
import { apiJson } from "@/lib/client/api";
import { errorMessage } from "@/lib/errors";
import { collectBrowserDeviceMetadata } from "@/lib/seeker/device-metadata";
import { unitPaths } from "@/lib/vmv/unit-paths";
import type { AllianceTimelineEntry, AllianceViewerDto } from "@/types/alliance";
import styles from "./AllianceActivityPanel.module.css";

interface NoteFormProps {
  placeholder: string;
  progress: string;
  errorTitle: string;
  /** Saves the note and answers what to tell the writer. */
  onSend: (message: string) => Promise<string>;
  /** Keeps the success message in view, for visitors who have no list of notes to see it in. */
  keepsNotice?: boolean;
  testId: string;
  testIdPrefix: "private-note" | "anonymous-note";
  /** Shown under the field. */
  hint?: string;
  children?: ReactNode;
}

function NoteForm({
  placeholder,
  progress,
  errorTitle,
  onSend,
  keepsNotice = false,
  testId,
  testIdPrefix,
  hint,
  children,
}: NoteFormProps) {
  const { notify } = useNotification();
  const { runWithLoading } = useLoadingOverlay();
  const [message, setMessage] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const text = message.trim();

  const send = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!text || isSending) return;
    setIsSending(true);
    setError("");
    setNotice("");
    try {
      await runWithLoading(
        progress,
        async () => {
          const done = await onSend(text);
          setMessage("");
          if (keepsNotice) setNotice(done);
          notify({ type: "success", message: done });
        },
        { errorTitle }
      );
    } catch (problem) {
      setError(errorMessage(problem, `${errorTitle}.`));
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className={styles.stickyComposerWrap} data-testid={testId}>
      {error && (
        <p className={styles.errorText} role="alert" data-testid={`${testIdPrefix}-error`}>
          {error}
        </p>
      )}
      {notice && (
        <p className={styles.successText} role="status" data-testid={`${testIdPrefix}-success`}>
          {notice}
        </p>
      )}
      <form onSubmit={send} className={styles.composerForm}>
        {children}
        <input
          type="text"
          className={styles.commentInput}
          maxLength={1000}
          placeholder={placeholder}
          aria-label="Add a private note"
          value={message}
          disabled={isSending}
          onChange={(event) => setMessage(event.target.value)}
          data-testid={`${testIdPrefix}-input`}
        />
        <button
          type="submit"
          className={styles.submitBtn}
          disabled={isSending || !text}
          aria-label="Send note"
          data-testid={`${testIdPrefix}-send-btn`}
        >
          {isSending ? (
            <Loader2 size={14} className={styles.spin} aria-hidden="true" />
          ) : (
            <Send size={14} aria-hidden="true" />
          )}
          <span>Send</span>
        </button>
      </form>
      {hint && <p className={styles.composerHint}>{hint}</p>}
    </div>
  );
}

interface AllianceNoteComposerProps {
  unitSlug: string;
  targetProfileId: string;
  allianceId?: string | null;
  /** `autoSaved` is true when writing the first note also saved the profile. */
  onNoteAdded: (alliance: AllianceViewerDto, autoSaved: boolean) => void;
}

/** Where a member writes notes that only they can see. */
export function AllianceNoteComposer({
  unitSlug,
  targetProfileId,
  allianceId,
  onNoteAdded,
}: AllianceNoteComposerProps) {
  const send = async (message: string) => {
    const { api } = unitPaths(unitSlug);
    const { alliance, comments, autoSaved } = await apiJson<{
      alliance: AllianceViewerDto;
      comments: AllianceTimelineEntry[];
      autoSaved?: boolean;
    }>(
      allianceId
        ? `${api}/alliances/${encodeURIComponent(allianceId)}/comments`
        : `${api}/profiles/${encodeURIComponent(targetProfileId)}/notes`,
      { body: { message }, errorMessage: "Unable to save private note." }
    );
    onNoteAdded({ ...alliance, myPrivateEntries: comments }, Boolean(autoSaved));
    return autoSaved
      ? "Private note saved and profile added to your Saved Profiles."
      : "Private note added.";
  };
  return (
    <NoteForm
      placeholder="Add a private note (only visible to you)..."
      progress="Saving private note..."
      errorTitle="Unable to Save Note"
      onSend={send}
      testId="profile-modal-notes-footer"
      testIdPrefix="private-note"
    />
  );
}

interface AnonymousNoteComposerProps {
  unitSlug: string;
  targetProfileId: string;
  shareToken: string;
}

/** Where a visitor without an account writes a note to the person who shared the link. */
export function AnonymousNoteComposer({
  unitSlug,
  targetProfileId,
  shareToken,
}: AnonymousNoteComposerProps) {
  const [honeypot, setHoneypot] = useState("");
  const send = async (message: string) => {
    // Deliberately plain fetch: visitors have no account, so there is no CSRF token to send.
    const response = await fetch(
      `${unitPaths(unitSlug).api}/profiles/${encodeURIComponent(targetProfileId)}/share-notes`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          shareToken,
          message,
          clientMetadata: await collectBrowserDeviceMetadata(),
          honeypot,
        }),
      }
    );
    if (!response.ok) {
      const answer = await response.json().catch(() => null);
      throw new Error(answer?.error || "Unable to submit note.");
    }
    return "Your note has been submitted privately.";
  };
  return (
    <NoteForm
      placeholder="Add a private note..."
      progress="Submitting note..."
      errorTitle="Unable to Submit Note"
      onSend={send}
      keepsNotice
      testId="anonymous-note-composer-footer"
      testIdPrefix="anonymous-note"
      hint="Only the person who shared this profile sees your note, together with the time and the kind of device, browser and connection you use."
    >
      {/* People do not see this field; programs that fill in every field give themselves away. */}
      <input
        type="text"
        name="website"
        value={honeypot}
        onChange={(event) => setHoneypot(event.target.value)}
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
        className={styles.honeypotField}
      />
    </NoteForm>
  );
}
