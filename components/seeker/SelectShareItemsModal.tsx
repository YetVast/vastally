"use client";

import { useEffect, useMemo, useState } from "react";
import { Image as ImageIcon, ListChecks, Lock, X } from "lucide-react";
import {
  applySharePreferencesToProfile,
  extractSelectableShareItems,
} from "@/lib/seeker/share-items";
import { formatProfileStatusLabel, normalizeProfileStatus } from "@/lib/seeker/status";
import { useBodyScrollLock } from "@/lib/ui/useBodyScrollLock";
import type { CandidateProfileCardDto } from "@/types/alliance";
import type { ShareSelectedDetailItem, ShareSelectedItems } from "@/types/profile-share";
import type { ShareProfilePreferences } from "@/types/vmv-seeker";
import styles from "./SelectShareItemsModal.module.css";

interface SelectShareItemsModalProps {
  open: boolean;
  profile: CandidateProfileCardDto | null;
  initialSelection: ShareSelectedItems | null;
  /** Account-level saved default preferences used to preselect items when no active selection exists. */
  savedPreferences?: ShareProfilePreferences | null;
  onCancel: () => void;
  onApply: (
    selection: ShareSelectedItems | null,
    options?: { savePreferences: boolean }
  ) => void;
  testId?: string;
}

function SectionSelectCheckbox({
  checked,
  indeterminate,
  onChange,
  label,
  testId,
}: {
  checked: boolean;
  indeterminate: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  testId?: string;
}) {
  return (
    <input
      type="checkbox"
      className={styles.checkbox}
      checked={checked}
      aria-label={label}
      data-testid={testId}
      ref={(el) => {
        if (el) {
          el.indeterminate = indeterminate;
        }
      }}
      onChange={(e) => {
        e.stopPropagation();
        onChange(e.target.checked);
      }}
    />
  );
}

/**
 * Dedicated selective-sharing picker modal launched from "Add Info Items" inside ShareProfileModal.
 * Reuses the VMV Profile View header and section hierarchy while strictly omitting
 * Contact, Save, Hide, Share, Edit, Delete, Private Notes, and Activity controls.
 *
 * Footer displays `X items selected` on the left and `Always Add These Items If Available`
 * on the right in the SAME horizontal row, visible without scrolling.
 */
export function SelectShareItemsModal({
  open,
  profile,
  initialSelection,
  savedPreferences = null,
  onCancel,
  onApply,
  testId = "select-share-items-modal",
}: SelectShareItemsModalProps) {
  useBodyScrollLock(open);

  const catalog = useMemo(
    () => (profile ? extractSelectableShareItems(profile) : null),
    [profile]
  );

  const [selectedDetailKeys, setSelectedDetailKeys] = useState<Set<string>>(new Set());
  const [selectedPhotoIds, setSelectedPhotoIds] = useState<Set<string>>(new Set());
  const [alwaysAddChecked, setAlwaysAddChecked] = useState(false);

  useEffect(() => {
    if (!open || !profile) return;
    const hasInitial = Boolean(
      initialSelection &&
        (initialSelection.details.length > 0 || initialSelection.photoFileIds.length > 0)
    );
    const seedSelection = hasInitial
      ? initialSelection
      : applySharePreferencesToProfile(profile, savedPreferences);

    setSelectedDetailKeys(
      new Set((seedSelection?.details || []).map((d) => d.key))
    );
    setSelectedPhotoIds(new Set(seedSelection?.photoFileIds || []));
    // Opt-in per Apply so opening the dialog never silently overwrites saved defaults.
    setAlwaysAddChecked(false);
  }, [open, initialSelection, savedPreferences, profile]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [open, onCancel]);

  if (!open || !profile || !catalog) return null;

  const isPrivateProfile = Boolean(
    profile.isPrivateProfile || profile.status === "PRIVATE"
  );
  const canonicalStatus = normalizeProfileStatus(profile.status, {
    isPrivate: isPrivateProfile,
  });

  const toggleDetail = (key: string, next: boolean) => {
    setSelectedDetailKeys((prev) => {
      const copy = new Set(prev);
      if (next) copy.add(key);
      else copy.delete(key);
      return copy;
    });
  };

  const toggleSection = (keys: string[], next: boolean) => {
    setSelectedDetailKeys((prev) => {
      const copy = new Set(prev);
      for (const k of keys) {
        if (next) copy.add(k);
        else copy.delete(k);
      }
      return copy;
    });
  };

  const togglePhoto = (fileId: string, next: boolean) => {
    setSelectedPhotoIds((prev) => {
      const copy = new Set(prev);
      if (next) copy.add(fileId);
      else copy.delete(fileId);
      return copy;
    });
  };

  const toggleAllPhotos = (next: boolean) => {
    setSelectedPhotoIds(
      next ? new Set(catalog.photos.map((p) => p.fileId)) : new Set()
    );
  };

  const selectedCount = selectedDetailKeys.size + selectedPhotoIds.size;

  const handleApply = (e: React.MouseEvent) => {
    e.stopPropagation();
    const details: ShareSelectedDetailItem[] = [];
    for (const sec of catalog.sections) {
      for (const item of sec.items) {
        if (selectedDetailKeys.has(item.key)) {
          details.push(item);
        }
      }
    }
    const photoFileIds = catalog.photos
      .filter((p) => selectedPhotoIds.has(p.fileId))
      .map((p) => p.fileId);

    if (details.length === 0 && photoFileIds.length === 0) {
      onApply(null, { savePreferences: false });
      return;
    }
    onApply({ details, photoFileIds }, { savePreferences: alwaysAddChecked });
  };

  const allPhotosSelected =
    catalog.photos.length > 0 && selectedPhotoIds.size === catalog.photos.length;
  const somePhotosSelected =
    selectedPhotoIds.size > 0 && selectedPhotoIds.size < catalog.photos.length;

  return (
    <div
      className={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby={`${testId}-title`}
      data-testid={testId}
      onClick={(e) => {
        e.stopPropagation();
        onCancel();
      }}
    >
      <div className={styles.dialog} onClick={(e) => e.stopPropagation()}>
        {/* Fixed Profile View Identity Header (no action buttons, no notes) */}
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
              <span className={styles.profileDob}>
                {profile.birthYearMonthDisplay || "—"}
              </span>
              <span className={styles.statusChip}>
                {isPrivateProfile && <Lock size={10} aria-hidden="true" />}
                {formatProfileStatusLabel(canonicalStatus)}
              </span>
            </div>
          </div>
          <button
            type="button"
            className={styles.closeIconBtn}
            onClick={(e) => {
              e.stopPropagation();
              onCancel();
            }}
            aria-label="Close item selection dialog"
            data-testid={`${testId}-close-icon`}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Selectable Sections & Photos */}
        <div className={styles.body}>
          {catalog.totalSelectableCount === 0 ? (
            <p className={styles.emptyNotice}>
              No additional profile details or photos are available to select yet.
            </p>
          ) : (
            <>
              {catalog.sections.map((section) => {
                const sectionKeys = section.items.map((i) => i.key);
                const selectedInSection = sectionKeys.filter((k) =>
                  selectedDetailKeys.has(k)
                ).length;
                const allSelected =
                  sectionKeys.length > 0 && selectedInSection === sectionKeys.length;
                const someSelected =
                  selectedInSection > 0 && selectedInSection < sectionKeys.length;

                return (
                  <section
                    key={section.id}
                    className={styles.sectionCard}
                    data-testid={`${testId}-section-${section.id}`}
                  >
                    <div className={styles.sectionHeader}>
                      <label className={styles.sectionCheckLabel}>
                        <SectionSelectCheckbox
                          checked={allSelected}
                          indeterminate={someSelected}
                          onChange={(checked) => toggleSection(sectionKeys, checked)}
                          label={`Select all ${section.title}`}
                          testId={`${testId}-section-toggle-${section.id}`}
                        />
                        <span className={styles.sectionTitle}>{section.title}</span>
                      </label>
                      <span className={styles.sectionCount}>
                        {selectedInSection}/{sectionKeys.length}
                      </span>
                    </div>
                    <ul className={styles.itemList}>
                      {section.items.map((item) => {
                        const checked = selectedDetailKeys.has(item.key);
                        return (
                          <li key={item.key} className={styles.itemRow}>
                            <label className={styles.itemCheckLabel}>
                              <input
                                type="checkbox"
                                className={styles.checkbox}
                                checked={checked}
                                onChange={(e) => {
                                  e.stopPropagation();
                                  toggleDetail(item.key, e.target.checked);
                                }}
                                data-testid={`${testId}-item-${item.key}`}
                              />
                              <span className={styles.itemContent}>
                                <span className={styles.itemLabel}>{item.label}</span>
                                <span className={styles.itemValue}>{item.value}</span>
                              </span>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                );
              })}

              {catalog.photos.length > 0 && (
                <section
                  className={styles.sectionCard}
                  data-testid={`${testId}-section-photos`}
                >
                  <div className={styles.sectionHeader}>
                    <label className={styles.sectionCheckLabel}>
                      <SectionSelectCheckbox
                        checked={allPhotosSelected}
                        indeterminate={somePhotosSelected}
                        onChange={toggleAllPhotos}
                        label="Select all Profile Photos"
                        testId={`${testId}-section-toggle-photos`}
                      />
                      <ImageIcon size={14} color="var(--primary)" aria-hidden="true" />
                      <span className={styles.sectionTitle}>Profile Photos</span>
                    </label>
                    <span className={styles.sectionCount}>
                      {selectedPhotoIds.size}/{catalog.photos.length}
                    </span>
                  </div>
                  <div className={styles.photoGrid}>
                    {profile.photos.map((photo, idx) => {
                      const checked = selectedPhotoIds.has(photo.fileId);
                      return (
                        <label
                          key={photo.fileId}
                          className={`${styles.photoTile} ${
                            checked ? styles.photoTileSelected : ""
                          }`}
                          data-testid={`${testId}-photo-${photo.fileId}`}
                        >
                          <span className={styles.photoCheckboxWrap}>
                            <input
                              type="checkbox"
                              className={styles.checkbox}
                              checked={checked}
                              aria-label={`Select photo ${idx + 1}: ${photo.originalFileName}`}
                              onChange={(e) => {
                                e.stopPropagation();
                                togglePhoto(photo.fileId, e.target.checked);
                              }}
                            />
                          </span>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={photo.previewUrl}
                            alt={photo.originalFileName || `Photo ${idx + 1}`}
                            className={styles.photoThumb}
                          />
                          <span className={styles.photoCaption}>
                            Photo {idx + 1}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </section>
              )}
            </>
          )}
        </div>

        {/* Fixed Footer: Same horizontal row for selected count (left) & Always Add checkbox (right) */}
        <div className={styles.footer}>
          <div
            className={styles.footerSummaryRow}
            data-testid={`${testId}-summary-row`}
          >
            <span
              className={styles.selectedCount}
              data-testid={`${testId}-selected-count`}
            >
              {selectedCount} item{selectedCount === 1 ? "" : "s"} selected
            </span>

            <label
              className={styles.alwaysAddLabel}
              data-testid={`${testId}-always-add-label`}
            >
              <input
                type="checkbox"
                className={styles.checkbox}
                checked={alwaysAddChecked}
                onChange={(e) => {
                  e.stopPropagation();
                  setAlwaysAddChecked(e.target.checked);
                }}
                data-testid={`${testId}-always-add-checkbox`}
              />
              <span>Always Add These Items If Available</span>
            </label>
          </div>

          <div className={styles.footerActions}>
            <button
              type="button"
              className={styles.cancelBtn}
              onClick={(e) => {
                e.stopPropagation();
                onCancel();
              }}
              data-testid={`${testId}-cancel-btn`}
            >
              Cancel
            </button>
            <button
              type="button"
              className={styles.applyBtn}
              onClick={handleApply}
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
