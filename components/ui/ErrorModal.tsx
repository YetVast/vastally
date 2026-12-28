"use client";

import { AlertCircle } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import styles from "./ConfirmModal.module.css";

interface ErrorModalProps {
  open: boolean;
  title?: string;
  message: string;
  onClose: () => void;
  testId?: string;
}

/** Says that something failed, above everything else on the page. */
export function ErrorModal({
  open,
  title = "Something went wrong",
  message,
  onClose,
  testId = "global-error-modal",
}: ErrorModalProps) {
  if (!open) return null;
  return (
    <Modal
      title={title}
      icon={<AlertCircle size={19} aria-hidden="true" />}
      closeLabel="Close error dialog"
      onClose={onClose}
      role="alertdialog"
      layer="error"
      isCompact
      describedBy={`${testId}-message`}
      testId={testId}
    >
      <p id={`${testId}-message`} className={styles.message}>
        {message}
      </p>
      <div className={styles.actions}>
        <button
          type="button"
          className={styles.primaryBtn}
          onClick={onClose}
          data-testid={`${testId}-ok`}
        >
          OK
        </button>
      </div>
    </Modal>
  );
}
