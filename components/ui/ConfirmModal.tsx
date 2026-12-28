"use client";

import { Loader2, X } from "lucide-react";
import { useEscapeKey } from "@/lib/ui/useDismiss";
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
  useEscapeKey(open, () => {
    if (!busy) onCancel();
  });

  if (!open) return null;

  return (
    <div
      className={styles.backdrop}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={`${testId}-title`}
      aria-describedby={`${testId}-message`}
      data-testid={testId}
      onClick={(e) => {
        e.stopPropagation();
        if (!busy) onCancel();
      }}
    >
      <div className={styles.dialog} onClick={(e) => e.stopPropagation()}>
        <div className={styles.header}>
          <h2 id={`${testId}-title`} className={styles.title}>
            {title}
          </h2>
          <button
            type="button"
            className={styles.closeBtn}
            onClick={onCancel}
            disabled={busy}
            aria-label="Close confirmation dialog"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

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
                <Loader2 size={14} className={styles.spin} aria-hidden="true" />
                <span>Processing...</span>
              </>
            ) : (
              confirmLabel
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
