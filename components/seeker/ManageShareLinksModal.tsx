"use client";

import { useState } from "react";
import { ShieldOff, X } from "lucide-react";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { useNotification } from "@/components/ui/NotificationToast";
import { errorMessage } from "@/lib/errors";
import { formatDateTime } from "@/lib/ui/format-date";
import { useEscapeKey } from "@/lib/ui/useDismiss";
import type { ProfileShareLinkSummaryDto } from "@/types/profile-share";
import styles from "./ShareProfileModal.module.css";

const kindOf = (link: ProfileShareLinkSummaryDto) =>
  link.scope === "VIEW_SELECTED_PROFILE" ? "Authenticated + Selected Items" : "Anonymous + Notes";

interface ManageShareLinksModalProps {
  links: ProfileShareLinkSummaryDto[];
  /** With `null`, all links. */
  onRevoke: (shareId: string | null) => Promise<void>;
  onRevoked: (shareId: string | null) => void;
  onClose: () => void;
  testId: string;
}

/** Lists the links of a person for a profile that still work, to stop them. */
export function ManageShareLinksModal({
  links,
  onRevoke,
  onRevoked,
  onClose,
  testId,
}: ManageShareLinksModalProps) {
  const { notify } = useNotification();
  const [target, setTarget] = useState<ProfileShareLinkSummaryDto | "all" | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState("");
  useEscapeKey(true, onClose);

  const ask = (next: typeof target) => {
    setError("");
    setTarget(next);
  };

  const revoke = async () => {
    if (!target) return;
    const shareId = target === "all" ? null : target.shareId;
    setIsBusy(true);
    setError("");
    try {
      await onRevoke(shareId);
      notify({
        type: "success",
        message: shareId ? "Share link revoked." : "All active share links have been revoked.",
      });
      setTarget(null);
      onRevoked(shareId);
    } catch (caught) {
      setError(errorMessage(caught, "Unable to revoke share link."));
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <>
      <div
        className={styles.manageBackdrop}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${testId}-manage-title`}
        data-testid={`${testId}-manage-links-modal`}
        onClick={(event) => {
          event.stopPropagation();
          onClose();
        }}
      >
        <div className={styles.manageDialog} onClick={(event) => event.stopPropagation()}>
          <div className={styles.header}>
            <div className={styles.titleGroup}>
              <ShieldOff size={17} aria-hidden="true" />
              <h3 id={`${testId}-manage-title`} className={styles.title}>
                Manage Share Links
              </h3>
            </div>
            <button
              type="button"
              className={styles.closeIconBtn}
              onClick={onClose}
              aria-label="Close manage share links dialog"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>

          <div className={styles.manageBody}>
            {links.length === 0 && (
              <p className={styles.manageEmpty}>No active special share links.</p>
            )}
            {links.map((link) => (
              <div
                key={link.shareId}
                className={styles.manageLinkCard}
                data-testid={`${testId}-link-row-${link.shareId}`}
              >
                <div className={styles.manageLinkMeta}>
                  <div className={styles.manageLinkTop}>
                    <span className={styles.manageScopeBadge}>{kindOf(link)}</span>
                    <span className={styles.manageStatusBadge}>{link.status}</span>
                  </div>
                  <div className={styles.manageLinkSub}>
                    <span>Created: {formatDateTime(link.createdAt)}</span>
                    <span>
                      Works until: {link.expiresAt ? formatDateTime(link.expiresAt) : "you revoke it"}
                    </span>
                    <span>
                      Items: {link.selectedItemCount} · Notes: {link.submissionCount}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  className={styles.revokeBtn}
                  onClick={() => ask(link)}
                  data-testid={`${testId}-revoke-single-${link.shareId}`}
                >
                  <ShieldOff size={12} aria-hidden="true" />
                  <span>Revoke</span>
                </button>
              </div>
            ))}
          </div>

          <div className={styles.manageFooter}>
            <button type="button" className={styles.closeBtn} onClick={onClose}>
              Close
            </button>
            {links.length > 0 && (
              <button
                type="button"
                className={styles.revokeAllBtn}
                onClick={() => ask("all")}
                data-testid={`${testId}-revoke-all-btn`}
              >
                <ShieldOff size={13} aria-hidden="true" />
                <span>Revoke All</span>
              </button>
            )}
          </div>
        </div>
      </div>

      <ConfirmModal
        open={target !== null}
        title={target === "all" ? "Revoke All Special Share Links?" : "Revoke Share Link?"}
        message={`${
          target === "all"
            ? "All active special share links you created for this profile will immediately stop working."
            : `This ${target ? kindOf(target) : ""} link will immediately stop working for anyone who tries to open it or submit notes.`
        } Existing notes already submitted will remain in your Private Notes.`}
        confirmLabel="Revoke"
        variant="danger"
        busy={isBusy}
        errorMessage={error}
        onConfirm={() => void revoke()}
        onCancel={() => setTarget(null)}
        testId={`${testId}-revoke-confirm`}
      />
    </>
  );
}
