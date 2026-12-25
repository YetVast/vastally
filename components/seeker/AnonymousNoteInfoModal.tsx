"use client";

import { useEffect } from "react";
import { Info, X } from "lucide-react";
import { NOT_AVAILABLE_LABEL } from "@/lib/seeker/device-metadata";
import type { AnonymousNoteDeviceMetadata } from "@/types/profile-share";
import styles from "./AnonymousNoteInfoModal.module.css";

interface AnonymousNoteInfoModalProps {
  open: boolean;
  metadata?: AnonymousNoteDeviceMetadata | null;
  fallbackSubmittedAt?: string | null;
  onClose: () => void;
  testId?: string;
}

function formatSubmissionDateTime(iso?: string | null): string {
  if (!iso) return NOT_AVAILABLE_LABEL;
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return NOT_AVAILABLE_LABEL;
  try {
    return new Intl.DateTimeFormat("en-IN", {
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).format(dt);
  } catch {
    return iso;
  }
}

function displayValue(val?: string | null): string {
  const clean = (val || "").trim();
  return clean || NOT_AVAILABLE_LABEL;
}

/**
 * Reusable application modal showing browser-reported, non-invasive technical metadata
 * for a note submitted through a public-note share link. Never displays IP addresses,
 * never claims values are verified, and never uses browser alerts.
 */
export function AnonymousNoteInfoModal({
  open,
  metadata,
  fallbackSubmittedAt,
  onClose,
  testId = "anonymous-note-info-modal",
}: AnonymousNoteInfoModalProps) {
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

  const rows: Array<{ key: string; label: string; value: string; mono?: boolean }> = [
    {
      key: "submittedAt",
      label: "Submission Date & Time",
      value: formatSubmissionDateTime(metadata?.submittedAt || fallbackSubmittedAt),
    },
    {
      key: "deviceCategory",
      label: "Device Category",
      value: displayValue(metadata?.deviceCategory),
    },
    {
      key: "osNameVersion",
      label: "Operating System",
      value: displayValue(metadata?.osNameVersion),
    },
    {
      key: "browserNameVersion",
      label: "Browser",
      value: displayValue(metadata?.browserNameVersion),
    },
    {
      key: "userAgent",
      label: "User Agent",
      value: displayValue(metadata?.userAgent),
      mono: true,
    },
    {
      key: "screenDimensions",
      label: "Screen Dimensions",
      value: displayValue(metadata?.screenDimensions),
    },
    {
      key: "viewportDimensions",
      label: "Viewport Dimensions",
      value: displayValue(metadata?.viewportDimensions),
    },
    {
      key: "language",
      label: "Device Language",
      value: displayValue(metadata?.language),
    },
    {
      key: "timeZone",
      label: "Time Zone",
      value: displayValue(metadata?.timeZone),
    },
    {
      key: "touchSupport",
      label: "Touch Input",
      value: displayValue(metadata?.touchSupport),
    },
    {
      key: "referrerDomain",
      label: "Referrer Domain",
      value: displayValue(metadata?.referrerDomain),
    },
  ];

  return (
    <div
      className={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby={`${testId}-title`}
      data-testid={testId}
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div className={styles.dialog} onClick={(e) => e.stopPropagation()}>
        <div className={styles.header}>
          <div className={styles.titleGroup}>
            <Info size={17} aria-hidden="true" />
            <h2 id={`${testId}-title`} className={styles.title}>
              Note Information
            </h2>
          </div>
          <button
            type="button"
            className={styles.closeIconBtn}
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            aria-label="Close note information dialog"
            data-testid={`${testId}-close-icon`}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <p className={styles.disclaimer} data-testid={`${testId}-disclaimer`}>
          Device information reported by the submitting browser. These values are
          self-reported and are not independently verified.
        </p>

        <dl className={styles.detailsList} data-testid={`${testId}-fields`}>
          {rows.map((row) => (
            <div key={row.key} className={styles.detailRow}>
              <dt className={styles.detailLabel}>{row.label}</dt>
              <dd
                className={`${styles.detailValue} ${row.mono ? styles.monoValue : ""}`}
                data-testid={`${testId}-${row.key}`}
              >
                {row.value}
              </dd>
            </div>
          ))}
        </dl>

        <div className={styles.actions}>
          <button
            type="button"
            className={styles.closeBtn}
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            data-testid={`${testId}-close-btn`}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
