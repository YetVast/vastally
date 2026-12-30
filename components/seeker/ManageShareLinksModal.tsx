"use client";

import { useState } from "react";
import { Globe, Link2, Link2Off, UserRoundCheck } from "lucide-react";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { EmptyState } from "@/components/ui/EmptyState";
import { Modal } from "@/components/ui/Modal";
import { useNotification } from "@/components/ui/NotificationToast";
import { errorMessage } from "@/lib/errors";
import { formatDateTime } from "@/lib/ui/format-date";
import type { ProfileShareLinkSummaryDto } from "@/types/profile-share";
import styles from "./ShareProfileModal.module.css";

const asksToSignIn = (link: ProfileShareLinkSummaryDto) => link.scope === "VIEW_SELECTED_PROFILE";

const counted = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;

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
        message: shareId ? "The link no longer works." : "Your links no longer work.",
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
      <Modal
        title="Links You Have Made"
        icon={<Link2 size={18} aria-hidden="true" />}
        closeLabel="Close manage share links dialog"
        onClose={onClose}
        maxWidth={500}
        testId={`${testId}-manage-links-modal`}
      >
        <div className={styles.scrollBody}>
          {links.length === 0 ? (
            <EmptyState icon={Link2} title="No links">
              A link you make for this profile appears here, so that you can stop it.
            </EmptyState>
          ) : (
            <ul className={styles.links}>
              {links.map((link) => {
                const Icon = asksToSignIn(link) ? UserRoundCheck : Globe;
                return (
                  <li
                    key={link.shareId}
                    className={styles.link}
                    data-testid={`${testId}-link-row-${link.shareId}`}
                  >
                    <span className={styles.linkIcon} aria-hidden="true">
                      <Icon size={20} />
                    </span>
                    <div className={styles.linkText}>
                      <strong>
                        {asksToSignIn(link) ? "For people who sign in" : "For anyone, with notes"}
                      </strong>
                      <span>
                        Shows {counted(link.selectedItemCount, "item")},{" "}
                        {counted(link.submissionCount, "note")} received
                      </span>
                      <span>Made {formatDateTime(link.createdAt)}</span>
                      <span>
                        {link.expiresAt
                          ? `Works until ${formatDateTime(link.expiresAt)}`
                          : "Works until you revoke it"}
                      </span>
                    </div>
                    <button
                      type="button"
                      className={styles.revokeBtn}
                      onClick={() => ask(link)}
                      data-testid={`${testId}-revoke-single-${link.shareId}`}
                    >
                      Revoke
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {links.length > 1 && (
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.dangerBtn}
              onClick={() => ask("all")}
              data-testid={`${testId}-revoke-all-btn`}
            >
              <Link2Off size={17} aria-hidden="true" />
              Revoke All
            </button>
          </div>
        )}
      </Modal>

      <ConfirmModal
        open={target !== null}
        title={target === "all" ? "Revoke all links?" : "Revoke this link?"}
        message={`${
          target === "all" ? "These links stop" : "This link stops"
        } working at once, for everybody. Notes that people left for you stay.`}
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
