"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { useEscapeKey } from "@/lib/ui/useDismiss";
import styles from "./Modal.module.css";

interface ModalProps {
  onClose: () => void;
  /** Nobody can close the window while this is true, because something is still running. */
  isLocked?: boolean;
  /** Shown at the top, next to a button that closes the window. */
  title?: ReactNode;
  icon?: ReactNode;
  /** More about what the window is for, below the title. */
  subtitle?: ReactNode;
  closeLabel?: string;
  /** Names the window for screen readers when it has no `title`. */
  label?: string;
  labelledBy?: string;
  describedBy?: string;
  role?: "dialog" | "alertdialog";
  /** Questions lie above windows, and errors above everything. */
  layer?: "window" | "question" | "error";
  /** One padded column that scrolls as a whole. Otherwise the content brings its own layout. */
  isCompact?: boolean;
  maxWidth?: number;
  className?: string;
  testId?: string;
  children: ReactNode;
}

/**
 * A window over the page. Escape, the close button and a click beside it close it, and the
 * keyboard returns to where it was before.
 */
export function Modal({
  onClose,
  isLocked = false,
  title,
  icon,
  subtitle,
  closeLabel = "Close",
  label,
  labelledBy,
  describedBy,
  role = "dialog",
  layer = "window",
  isCompact = false,
  maxWidth = 440,
  className = "",
  testId = "modal",
  children,
}: ModalProps) {
  const frameRef = useRef<HTMLDivElement>(null);
  const [openedFrom] = useState(() =>
    typeof document === "undefined" ? null : document.activeElement
  );
  // Selecting text and letting go beside the window must not close it.
  const pressedBeside = useRef(false);

  const close = () => {
    if (!isLocked) onClose();
  };
  useEscapeKey(true, close);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame?.contains(document.activeElement)) frame?.focus({ preventScroll: true });
    return () => {
      if (openedFrom instanceof HTMLElement && openedFrom.isConnected) {
        openedFrom.focus({ preventScroll: true });
      }
    };
  }, [openedFrom]);

  const titleId = `${testId}-title`;
  return (
    <div
      className={`${styles.backdrop} ${styles[layer]}`}
      role={role}
      aria-modal="true"
      aria-label={label}
      aria-labelledby={labelledBy ?? (title ? titleId : undefined)}
      aria-describedby={describedBy}
      data-testid={testId}
      onPointerDown={(event) => {
        pressedBeside.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        event.stopPropagation();
        if (event.target === event.currentTarget && pressedBeside.current) close();
      }}
    >
      <div
        ref={frameRef}
        tabIndex={-1}
        className={`${styles.frame} ${isCompact ? styles.compact : ""} ${className}`}
        style={{ maxWidth }}
      >
        {title && (
          <div className={styles.header}>
            <div className={styles.heading}>
              <div className={styles.titleRow}>
                {icon}
                <h2 id={titleId} className={styles.title}>
                  {title}
                </h2>
              </div>
              {subtitle && <div className={styles.subtitle}>{subtitle}</div>}
            </div>
            <button
              type="button"
              className={styles.closeBtn}
              onClick={close}
              disabled={isLocked}
              aria-label={closeLabel}
              data-testid={`${testId}-close`}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        )}
        {children}
      </div>
    </div>
  );
}
