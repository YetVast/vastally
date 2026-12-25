"use client";

import { useEffect } from "react";
import { Info, Monitor, Globe, Clock, Shield, X } from "lucide-react";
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

interface InfoRowItem {
  key: string;
  label: string;
  value: string;
  mono?: boolean;
  note?: string;
}

interface InfoSectionGroup {
  id: string;
  title: string;
  sourceLabel: string;
  sourceVariant: "server" | "browser";
  icon: React.ReactNode;
  rows: InfoRowItem[];
}

/**
 * Reusable application modal displaying organized key-value submission, device, browser,
 * and network details for a note submitted via an anonymous public-note share link.
 *
 * Clearly distinguishes server-observed information from browser-reported information.
 * Never displays MAC/IMEI/serial/UUID hardware identifiers and never uses browser alerts.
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

  const sections: InfoSectionGroup[] = [
    {
      id: "submission",
      title: "Submission Information",
      sourceLabel: "Server-observed",
      sourceVariant: "server",
      icon: <Clock size={14} aria-hidden="true" />,
      rows: [
        {
          key: "submittedAt",
          label: "Submission Timestamp",
          value: formatSubmissionDateTime(metadata?.submittedAt || fallbackSubmittedAt),
        },
      ],
    },
    {
      id: "device",
      title: "Device Information",
      sourceLabel: "Browser-reported",
      sourceVariant: "browser",
      icon: <Monitor size={14} aria-hidden="true" />,
      rows: [
        {
          key: "deviceCategory",
          label: "Device Category",
          value: displayValue(metadata?.deviceCategory),
        },
        {
          key: "deviceManufacturer",
          label: "Device Manufacturer",
          value: displayValue(metadata?.deviceManufacturer),
        },
        {
          key: "deviceModel",
          label: "Device Model",
          value: displayValue(metadata?.deviceModel),
        },
        {
          key: "deviceName",
          label: "Device Name",
          value: displayValue(metadata?.deviceName),
        },
        {
          key: "osNameVersion",
          label: "Operating System",
          value: displayValue(metadata?.osNameVersion),
        },
        {
          key: "screenDimensions",
          label: "Screen Width × Height",
          value: displayValue(metadata?.screenDimensions),
        },
        {
          key: "screenPixelRatio",
          label: "Screen Pixel Ratio",
          value: displayValue(metadata?.screenPixelRatio),
        },
        {
          key: "orientation",
          label: "Device Orientation",
          value: displayValue(metadata?.orientation),
        },
        {
          key: "touchSupport",
          label: "Touch Input",
          value: displayValue(metadata?.touchSupport),
        },
        {
          key: "pointerType",
          label: "Pointer Type",
          value: displayValue(metadata?.pointerType),
        },
        {
          key: "colorSchemePreference",
          label: "Color Scheme Preference",
          value: displayValue(metadata?.colorSchemePreference),
        },
      ],
    },
    {
      id: "browser",
      title: "Browser Information",
      sourceLabel: "Browser-reported",
      sourceVariant: "browser",
      icon: <Globe size={14} aria-hidden="true" />,
      rows: [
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
          key: "viewportDimensions",
          label: "Viewport Width × Height",
          value: displayValue(metadata?.viewportDimensions),
        },
        {
          key: "language",
          label: "Device Language",
          value: displayValue(metadata?.language),
        },
        {
          key: "languages",
          label: "Available Languages",
          value: displayValue(metadata?.languages),
        },
        {
          key: "timeZone",
          label: "Time Zone",
          value: displayValue(metadata?.timeZone),
        },
        {
          key: "platform",
          label: "Browser Platform",
          value: displayValue(metadata?.platform),
        },
        {
          key: "referrerDomain",
          label: "Referrer Domain",
          value: displayValue(metadata?.referrerDomain),
        },
      ],
    },
    {
      id: "network",
      title: "Network Information",
      sourceLabel: "Server-observed",
      sourceVariant: "server",
      icon: <Shield size={14} aria-hidden="true" />,
      rows: [
        {
          key: "observedIpAddress",
          label: "Observed Connection IP",
          value: displayValue(metadata?.observedIpAddress),
          mono: true,
          note: "Observed connection IP at submission time, not a verified device identity.",
        },
      ],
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
          Server-observed fields (timestamp and observed connection IP) are recorded by the
          server. Device and browser details are reported by the submitting browser and are
          not independently verified. Hardware identifiers (MAC, IMEI, serial numbers, UUIDs)
          are never collected.
        </p>

        <div className={styles.sectionsStack} data-testid={`${testId}-fields`}>
          {sections.map((section) => (
            <section
              key={section.id}
              className={styles.sectionCard}
              data-testid={`${testId}-section-${section.id}`}
            >
              <div className={styles.sectionHeader}>
                <span className={styles.sectionTitleGroup}>
                  {section.icon}
                  <h3 className={styles.sectionTitle}>{section.title}</h3>
                </span>
                <span
                  className={`${styles.sourceBadge} ${
                    section.sourceVariant === "server"
                      ? styles.sourceServer
                      : styles.sourceBrowser
                  }`}
                >
                  {section.sourceLabel}
                </span>
              </div>
              <dl className={styles.detailsList}>
                {section.rows.map((row) => (
                  <div key={row.key} className={styles.detailRow}>
                    <dt className={styles.detailLabel}>{row.label}</dt>
                    <dd className={styles.detailValueWrap}>
                      <span
                        className={`${styles.detailValue} ${row.mono ? styles.monoValue : ""}`}
                        data-testid={`${testId}-${row.key}`}
                      >
                        {row.value}
                      </span>
                      {row.note && (
                        <span className={styles.detailHint}>{row.note}</span>
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>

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
