"use client";

import { useState, type ReactNode } from "react";
import { Image as ImageIcon, ListChecks, Lock, X } from "lucide-react";
import {
  applySharePreferencesToProfile,
  extractSelectableShareItems,
} from "@/lib/seeker/share-items";
import { formatProfileStatusLabel, normalizeProfileStatus } from "@/lib/seeker/status";
import { useEscapeKey } from "@/lib/ui/useDismiss";
import type { CandidateProfileCardDto } from "@/types/alliance";
import type { ShareSelectedItems } from "@/types/profile-share";
import type { ShareProfilePreferences } from "@/types/vmv-seeker";
import styles from "./SelectShareItemsModal.module.css";

interface SelectShareItemsModalProps {
  profile: CandidateProfileCardDto;
  initialSelection: ShareSelectedItems | null;
  /** Ticked at the start when nothing has been selected yet. */
  savedPreferences?: ShareProfilePreferences | null;
  onCancel: () => void;
  onApply: (selection: ShareSelectedItems | null, savePreferences: boolean) => void;
  testId?: string;
}

/** Lets a person tick which details and photos of a profile a link shows. */
export function SelectShareItemsModal({
  profile,
  initialSelection,
  savedPreferences = null,
  onCancel,
  onApply,
  testId = "select-share-items-modal",
}: SelectShareItemsModalProps) {
  const [catalog] = useState(() => extractSelectableShareItems(profile));
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => {
    const start = initialSelection ?? applySharePreferencesToProfile(profile, savedPreferences);
    return new Set([
      ...(start?.details ?? []).map((item) => item.key),
      ...(start?.photoFileIds ?? []),
    ]);
  });
  // Off at the start, so that opening this window never changes what is remembered.
  const [isRemembered, setIsRemembered] = useState(false);
  useEscapeKey(true, onCancel);

  const setAll = (keys: string[], isTicked: boolean) =>
    setTicked((current) => {
      const next = new Set(current);
      for (const key of keys) next[isTicked ? "add" : "delete"](key);
      return next;
    });

  const items = catalog.sections.flatMap((section) => section.items);
  const selection: ShareSelectedItems = {
    details: items.filter((item) => ticked.has(item.key)),
    photoFileIds: catalog.photos.map((photo) => photo.fileId).filter((id) => ticked.has(id)),
  };
  const selectedCount = selection.details.length + selection.photoFileIds.length;

  const checkbox = (key: string, label?: string, itemTestId?: string) => (
    <input
      type="checkbox"
      className={styles.checkbox}
      checked={ticked.has(key)}
      aria-label={label}
      onChange={(event) => setAll([key], event.target.checked)}
      data-testid={itemTestId}
    />
  );

  const section = (id: string, title: string, keys: string[], icon: ReactNode, content: ReactNode) => {
    const tickedCount = keys.filter((key) => ticked.has(key)).length;
    return (
      <section key={id} className={styles.sectionCard} data-testid={`${testId}-section-${id}`}>
        <div className={styles.sectionHeader}>
          <label className={styles.sectionCheckLabel}>
            <input
              type="checkbox"
              className={styles.checkbox}
              checked={tickedCount === keys.length}
              aria-label={`Select all ${title}`}
              ref={(input) => {
                if (input) input.indeterminate = tickedCount > 0 && tickedCount < keys.length;
              }}
              onChange={(event) => setAll(keys, event.target.checked)}
              data-testid={`${testId}-section-toggle-${id}`}
            />
            {icon}
            <span className={styles.sectionTitle}>{title}</span>
          </label>
          <span className={styles.sectionCount}>
            {tickedCount}/{keys.length}
          </span>
        </div>
        {content}
      </section>
    );
  };

  const isPrivate = Boolean(profile.isPrivateProfile || profile.status === "PRIVATE");
  return (
    <div
      className={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby={`${testId}-title`}
      data-testid={testId}
      onClick={(event) => {
        event.stopPropagation();
        onCancel();
      }}
    >
      <div className={styles.dialog} onClick={(event) => event.stopPropagation()}>
        <div className={styles.header}>
          <div className={styles.headerIdentity}>
            <div className={styles.titleRow}>
              <ListChecks size={18} color="var(--primary)" aria-hidden="true" />
              <h2 id={`${testId}-title`} className={styles.title}>
                Add Info Items
              </h2>
            </div>
            <div className={styles.profileMetaRow}>
              <span className={styles.profileName}>{profile.fullName}</span>
              <span className={styles.profileDob}>{profile.birthYearMonthDisplay || "—"}</span>
              <span className={styles.statusChip}>
                {isPrivate && <Lock size={10} aria-hidden="true" />}
                {formatProfileStatusLabel(normalizeProfileStatus(profile.status, { isPrivate }))}
              </span>
            </div>
          </div>
          <button
            type="button"
            className={styles.closeIconBtn}
            onClick={onCancel}
            aria-label="Close item selection dialog"
            data-testid={`${testId}-close-icon`}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className={styles.body}>
          {catalog.totalSelectableCount === 0 && (
            <p className={styles.emptyNotice}>
              No additional profile details or photos are available to select yet.
            </p>
          )}
          {catalog.sections.map(({ id, title, items: rows }) =>
            section(
              id,
              title,
              rows.map((item) => item.key),
              null,
              <ul className={styles.itemList}>
                {rows.map((item) => (
                  <li key={item.key} className={styles.itemRow}>
                    <label className={styles.itemCheckLabel}>
                      {checkbox(item.key, undefined, `${testId}-item-${item.key}`)}
                      <span className={styles.itemContent}>
                        <span className={styles.itemLabel}>{item.label}</span>
                        <span className={styles.itemValue}>{item.value}</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )
          )}
          {catalog.photos.length > 0 &&
            section(
              "photos",
              "Profile Photos",
              catalog.photos.map((photo) => photo.fileId),
              <ImageIcon size={14} color="var(--primary)" aria-hidden="true" />,
              <div className={styles.photoGrid}>
                {profile.photos.map((photo, index) => (
                  <label
                    key={photo.fileId}
                    className={`${styles.photoTile} ${
                      ticked.has(photo.fileId) ? styles.photoTileSelected : ""
                    }`}
                    data-testid={`${testId}-photo-${photo.fileId}`}
                  >
                    <span className={styles.photoCheckboxWrap}>
                      {checkbox(photo.fileId, `Select photo ${index + 1}: ${photo.originalFileName}`)}
                    </span>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={photo.previewUrl}
                      alt={photo.originalFileName || `Photo ${index + 1}`}
                      className={styles.photoThumb}
                    />
                    <span className={styles.photoCaption}>Photo {index + 1}</span>
                  </label>
                ))}
              </div>
            )}
        </div>

        <div className={styles.footer}>
          <div className={styles.footerSummaryRow} data-testid={`${testId}-summary-row`}>
            <span className={styles.selectedCount} data-testid={`${testId}-selected-count`}>
              {selectedCount} item{selectedCount === 1 ? "" : "s"} selected
            </span>
            <label className={styles.alwaysAddLabel} data-testid={`${testId}-always-add-label`}>
              <input
                type="checkbox"
                className={styles.checkbox}
                checked={isRemembered}
                onChange={(event) => setIsRemembered(event.target.checked)}
                data-testid={`${testId}-always-add-checkbox`}
              />
              <span>Always Add These Items If Available</span>
            </label>
          </div>
          <div className={styles.footerActions}>
            <button
              type="button"
              className={styles.cancelBtn}
              onClick={onCancel}
              data-testid={`${testId}-cancel-btn`}
            >
              Cancel
            </button>
            <button
              type="button"
              className={styles.applyBtn}
              onClick={() =>
                selectedCount > 0 ? onApply(selection, isRemembered) : onApply(null, false)
              }
              data-testid={`${testId}-apply-btn`}
            >
              Apply
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
