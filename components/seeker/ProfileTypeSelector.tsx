"use client";

import React from "react";
import { CheckCircle2 } from "lucide-react";
import {
  PROFILE_TYPE_SELECTION_LABELS,
  getDefaultProfileImageAlt,
} from "@/lib/seeker/default-profile-images";
import type { SeekerProfileType } from "@/types/seeker";
import { DefaultProfileImage } from "./DefaultProfileImage";
import styles from "./ProfileTypeSelector.module.css";

export interface ProfileTypeSelectorProps {
  selectedType: SeekerProfileType | null;
  onSelect: (type: SeekerProfileType) => void;
  disabled?: boolean;
  /** Optional unit-configured image overrides; gracefully fall back to canonical defaults. */
  brideImageUrl?: string | null;
  groomImageUrl?: string | null;
  /** Accessible group label for the selection grid. */
  ariaLabel?: string;
  /** Optional test ID prefix; produces `${testIdPrefix}-BRIDE` / `${testIdPrefix}-GROOM`. */
  testIdPrefix?: string;
  /** Optional CSS class for the outer grid wrapper. */
  className?: string;
}

const PROFILE_TYPE_OPTIONS: readonly SeekerProfileType[] = ["BRIDE", "GROOM"];

/**
 * Reusable side-by-side square photographic selection cards for Bride / Groom profile types.
 * Uses the canonical VMV default Bride & Groom images with `1:1` aspect ratio containers,
 * `object-fit: cover` framing, and clear labels placed strictly BELOW each image.
 */
export function ProfileTypeSelector({
  selectedType,
  onSelect,
  disabled = false,
  brideImageUrl = null,
  groomImageUrl = null,
  ariaLabel = "Select Bride or Groom",
  testIdPrefix = "profile-type-option",
  className,
}: ProfileTypeSelectorProps) {
  const imageByType: Record<SeekerProfileType, string | null> = {
    BRIDE: brideImageUrl,
    GROOM: groomImageUrl,
  };

  return (
    <div
      className={className ? `${styles.container} ${className}` : styles.container}
    >
      <div className={styles.grid} role="group" aria-label={ariaLabel}>
        {PROFILE_TYPE_OPTIONS.map((type) => {
          const isSelected = selectedType === type;
          const label = PROFILE_TYPE_SELECTION_LABELS[type];
          return (
            <button
              key={type}
              type="button"
              className={`${styles.card} ${isSelected ? styles.cardSelected : ""}`}
              disabled={disabled}
              aria-pressed={isSelected}
              data-testid={`${testIdPrefix}-${type}`}
              data-selected={isSelected ? "true" : "false"}
              onClick={() => onSelect(type)}
            >
              <DefaultProfileImage
                profileType={type}
                src={imageByType[type]}
                alt={getDefaultProfileImageAlt(type)}
                className={styles.imageContainer}
                imgClassName={styles.cardImage}
                fallbackLabel={label}
                loading="eager"
                testId={`${testIdPrefix}-image-${type}`}
              />
              <span className={styles.labelArea}>
                <span className={styles.labelText}>{label}</span>
                {isSelected && (
                  <span
                    className={styles.selectedIndicator}
                    data-testid={`${testIdPrefix}-selected-${type}`}
                  >
                    <CheckCircle2 size={13} aria-hidden="true" />
                    Selected
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
