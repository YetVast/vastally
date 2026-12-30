"use client";

import { CheckCircle2 } from "lucide-react";
import {
  PROFILE_TYPE_SELECTION_LABELS,
  getDefaultProfileImageAlt,
} from "@/lib/seeker/default-profile-images";
import type { SeekerProfileType } from "@/types/seeker";
import { DefaultProfileImage } from "./DefaultProfileImage";
import styles from "./ProfileTypeSelector.module.css";

interface ProfileTypeSelectorProps {
  selectedType: SeekerProfileType | null;
  onSelect: (type: SeekerProfileType) => void;
  disabled?: boolean;
  /** Pictures of the bureau's own, instead of the usual ones. */
  brideImageUrl?: string | null;
  groomImageUrl?: string | null;
  /** Test ids are `${testIdPrefix}-BRIDE` and `${testIdPrefix}-GROOM`. */
  testIdPrefix?: string;
}

const PROFILE_TYPE_OPTIONS: readonly SeekerProfileType[] = ["BRIDE", "GROOM"];

/** Whose profile it is, chosen from two pictures. */
export function ProfileTypeSelector({
  selectedType,
  onSelect,
  disabled = false,
  brideImageUrl = null,
  groomImageUrl = null,
  testIdPrefix = "profile-type-option",
}: ProfileTypeSelectorProps) {
  const imageByType: Record<SeekerProfileType, string | null> = {
    BRIDE: brideImageUrl,
    GROOM: groomImageUrl,
  };

  return (
    <div className={styles.grid} role="group" aria-label="Select Bride or Groom">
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
              testId={`${testIdPrefix}-image-${type}`}
            />
            <span className={styles.labelArea}>
              {label}
              {isSelected && (
                <span
                  className={styles.selectedIndicator}
                  data-testid={`${testIdPrefix}-selected-${type}`}
                >
                  <CheckCircle2 size={15} aria-hidden="true" />
                  Selected
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}
