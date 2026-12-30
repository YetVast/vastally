"use client";

import { useState, type ReactNode } from "react";
import { Check, ListChecks } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import {
  applySharePreferencesToProfile,
  extractSelectableShareItems,
} from "@/lib/seeker/share-items";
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

  const section = (id: string, title: string, keys: string[], content: ReactNode) => {
    const tickedCount = keys.filter((key) => ticked.has(key)).length;
    return (
      <section key={id} data-testid={`${testId}-section-${id}`}>
        <label className={styles.sectionHeader}>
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
          <h3>{title}</h3>
          <span>
            {tickedCount} of {keys.length}
          </span>
        </label>
        {content}
      </section>
    );
  };

  return (
    <Modal
      title="Add Info Items"
      icon={<ListChecks size={18} aria-hidden="true" />}
      subtitle={`Tick what the link shows of ${profile.fullName}.`}
      closeLabel="Close item selection dialog"
      onClose={onCancel}
      maxWidth={560}
      className={styles.dialog}
      testId={testId}
    >
      <div className={styles.body}>
        {catalog.totalSelectableCount === 0 && (
          <p className={styles.emptyNotice}>
            This profile has no details or photos to choose from yet.
          </p>
        )}
        {catalog.sections.map(({ id, title, items: rows }) =>
          section(
            id,
            title,
            rows.map((item) => item.key),
            <ul className={styles.itemList}>
              {rows.map((item) => (
                <li key={item.key}>
                  <label className={styles.item}>
                    {checkbox(item.key, undefined, `${testId}-item-${item.key}`)}
                    <span className={styles.itemText}>
                      <span>{item.label}</span>
                      <strong>{item.value}</strong>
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
            <div className={styles.photoGrid}>
              {profile.photos.map((photo, index) => (
                <label
                  key={photo.fileId}
                  className={styles.photo}
                  data-testid={`${testId}-photo-${photo.fileId}`}
                >
                  {checkbox(photo.fileId, `Select photo ${index + 1}: ${photo.originalFileName}`)}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={photo.previewUrl} alt={photo.originalFileName || `Photo ${index + 1}`} />
                  <span className={styles.photoTick} aria-hidden="true">
                    <Check size={16} />
                  </span>
                </label>
              ))}
            </div>
          )}
      </div>

      <div className={styles.footer}>
        <span className={styles.selectedCount} data-testid={`${testId}-selected-count`}>
          {selectedCount} item{selectedCount === 1 ? "" : "s"} selected
        </span>
        <label className={styles.remember} data-testid={`${testId}-always-add-label`}>
          <input
            type="checkbox"
            className={styles.checkbox}
            checked={isRemembered}
            onChange={(event) => setIsRemembered(event.target.checked)}
            data-testid={`${testId}-always-add-checkbox`}
          />
          Always Add These Items If Available
        </label>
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
    </Modal>
  );
}
