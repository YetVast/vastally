"use client";

import { Modal } from "@/components/ui/Modal";
import { Spinner } from "@/components/ui/Spinner";
import styles from "./ConfirmModal.module.css";

interface ConfirmModalProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  variant?: "primary" | "danger";
  busy?: boolean;
  errorMessage?: string;
  onConfirm: () => void;
  onCancel: () => void;
  testId?: string;
}

/**
 * Reusable in-app confirmation modal used across all VMV data-modifying actions.
 * Replaces browser-native `window.confirm()` / `window.alert()`.
 */
export function ConfirmModal({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel = "Cancel",
  variant = "primary",
  busy = false,
  errorMessage,
  onConfirm,
  onCancel,
  testId = "confirm-modal",
}: ConfirmModalProps) {
  if (!open) return null;
  return (
    <Modal
      title={title}
      closeLabel="Close confirmation dialog"
      onClose={onCancel}
      isLocked={busy}
      role="alertdialog"
      layer="question"
      isCompact
      describedBy={`${testId}-message`}
      testId={testId}
    >
      <p id={`${testId}-message`} className={styles.message}>
        {message}
      </p>
      {errorMessage && (
        <p className={styles.errorText} role="alert" data-testid={`${testId}-error`}>
          {errorMessage}
        </p>
      )}
      <div className={styles.actions}>
        <button
          type="button"
          className={styles.cancelBtn}
          onClick={onCancel}
          disabled={busy}
          data-testid={`${testId}-cancel`}
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          className={variant === "danger" ? styles.dangerBtn : styles.primaryBtn}
          onClick={onConfirm}
          disabled={busy}
          data-testid={`${testId}-confirm`}
        >
          {busy ? (
            <>
              <Spinner />
              <span>Processing...</span>
            </>
          ) : (
            confirmLabel
          )}
        </button>
      </div>
    </Modal>
  );
}
