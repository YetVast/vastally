"use client";

import { useEffect } from "react";
import { AlertCircle, X } from "lucide-react";
import styles from "./ErrorModal.module.css";

interface ErrorModalProps {
  open: boolean;
  title?: string;
  message: string;
  onClose: () => void;
  testId?: string;
}

/**
 * Reusable application-level error modal.
 * Used when async operations fail instead of browser-native `window.alert()`.
 */
export function ErrorModal({
  open,
  title = "Something went wrong",
  message,
  onClose,
  testId = "global-error-modal",
}: ErrorModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [open, onClose]);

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
        onClose();
      }}
    >
      <div className={styles.dialog} onClick={(e) => e.stopPropagation()}>
        <div className={styles.header}>
          <div className={styles.titleGroup}>
            <AlertCircle size={19} className={styles.iconError} aria-hidden="true" />
            <h2 id={`${testId}-title`} className={styles.title}>
              {title}
            </h2>
          </div>
          <button
            type="button"
            className={styles.closeBtn}
            onClick={onClose}
            aria-label="Close error dialog"
            data-testid={`${testId}-close`}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <p id={`${testId}-message`} className={styles.message}>
          {message}
        </p>
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.okBtn}
            onClick={onClose}
            data-testid={`${testId}-ok`}
          >
            OK
          </button>
        </div>
      </div>
    </div>
  );
}
