"use client";

import { Clock, Globe, Info, Monitor, Shield, X } from "lucide-react";
import { NOT_AVAILABLE_LABEL } from "@/lib/seeker/device-metadata";
import { formatDateTime } from "@/lib/ui/format-date";
import { useEscapeKey } from "@/lib/ui/useDismiss";
import type { AnonymousNoteDeviceMetadata } from "@/types/profile-share";
import styles from "./AnonymousNoteInfoModal.module.css";

type Field = keyof AnonymousNoteDeviceMetadata;

/** Who observed it matters: anything a browser reports can be made up. */
const SECTIONS: Array<{
  id: string;
  title: string;
  isServerObserved: boolean;
  Icon: typeof Clock;
  fields: Array<[Field, string]>;
}> = [
  {
    id: "submission",
    title: "Submission Information",
    isServerObserved: true,
    Icon: Clock,
    fields: [["submittedAt", "Submission Timestamp"]],
  },
  {
    id: "device",
    title: "Device Information",
    isServerObserved: false,
    Icon: Monitor,
    fields: [
      ["deviceCategory", "Device Category"],
      ["deviceManufacturer", "Device Manufacturer"],
      ["deviceModel", "Device Model"],
      ["deviceName", "Device Name"],
      ["osNameVersion", "Operating System"],
      ["screenDimensions", "Screen Width × Height"],
      ["screenPixelRatio", "Screen Pixel Ratio"],
      ["orientation", "Device Orientation"],
      ["touchSupport", "Touch Input"],
      ["pointerType", "Pointer Type"],
      ["colorSchemePreference", "Color Scheme Preference"],
    ],
  },
  {
    id: "browser",
    title: "Browser Information",
    isServerObserved: false,
    Icon: Globe,
    fields: [
      ["browserNameVersion", "Browser"],
      ["userAgent", "User Agent"],
      ["viewportDimensions", "Viewport Width × Height"],
      ["language", "Device Language"],
      ["languages", "Available Languages"],
      ["timeZone", "Time Zone"],
      ["platform", "Browser Platform"],
      ["referrerDomain", "Referrer Domain"],
    ],
  },
  {
    id: "network",
    title: "Network Information",
    isServerObserved: true,
    Icon: Shield,
    fields: [["observedIpAddress", "Part of the Connection IP"]],
  },
];

const MONOSPACED: Field[] = ["userAgent", "observedIpAddress"];

interface AnonymousNoteInfoModalProps {
  open: boolean;
  metadata?: AnonymousNoteDeviceMetadata | null;
  fallbackSubmittedAt?: string | null;
  onClose: () => void;
}

/** When, from where and with what kind of device a visitor wrote a note through a share link. */
export function AnonymousNoteInfoModal({
  open,
  metadata,
  fallbackSubmittedAt,
  onClose,
}: AnonymousNoteInfoModalProps) {
  useEscapeKey(open, onClose);
  if (!open) return null;
  const testId = "anonymous-note-info-modal";

  const show = (field: Field): string => {
    if (field === "submittedAt") {
      const submittedAt = metadata?.submittedAt || fallbackSubmittedAt;
      return submittedAt ? formatDateTime(submittedAt, { second: "2-digit" }) : NOT_AVAILABLE_LABEL;
    }
    return String(metadata?.[field] ?? "").trim() || NOT_AVAILABLE_LABEL;
  };

  return (
    <div
      className={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby={`${testId}-title`}
      data-testid={testId}
      onClick={(event) => {
        event.stopPropagation();
        onClose();
      }}
    >
      <div className={styles.dialog} onClick={(event) => event.stopPropagation()}>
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
            onClick={onClose}
            aria-label="Close note information dialog"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <p className={styles.disclaimer}>
          The server records the time and part of the connection IP. Device and browser details are
          reported by the visitor&apos;s browser and are not verified. Hardware identifiers (MAC,
          IMEI, serial numbers, UUIDs) are never collected.
        </p>

        <div className={styles.sectionsStack}>
          {SECTIONS.map(({ id, title, isServerObserved, Icon, fields }) => (
            <section
              key={id}
              className={styles.sectionCard}
              data-testid={`${testId}-section-${id}`}
            >
              <div className={styles.sectionHeader}>
                <span className={styles.sectionTitleGroup}>
                  <Icon size={14} aria-hidden="true" />
                  <h3 className={styles.sectionTitle}>{title}</h3>
                </span>
                <span
                  className={`${styles.sourceBadge} ${
                    isServerObserved ? styles.sourceServer : styles.sourceBrowser
                  }`}
                >
                  {isServerObserved ? "Server-observed" : "Browser-reported"}
                </span>
              </div>
              <dl className={styles.detailsList}>
                {fields.map(([field, label]) => (
                  <div key={field} className={styles.detailRow}>
                    <dt className={styles.detailLabel}>{label}</dt>
                    <dd className={styles.detailValueWrap}>
                      <span
                        className={`${styles.detailValue} ${
                          MONOSPACED.includes(field) ? styles.monoValue : ""
                        }`}
                        data-testid={`${testId}-${field}`}
                      >
                        {show(field)}
                      </span>
                      {field === "observedIpAddress" && (
                        <span className={styles.detailHint}>
                          Where the note came from, without the last part. This is not a verified
                          device identity.
                        </span>
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>

        <div className={styles.actions}>
          <button type="button" className={styles.closeBtn} onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
