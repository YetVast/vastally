"use client";

import { useState } from "react";
import { DefaultProfileImage } from "@/components/seeker/DefaultProfileImage";
import { ProfileTypeSelector } from "@/components/seeker/ProfileTypeSelector";
import { PROFILE_TYPE_SELECTION_LABELS } from "@/lib/seeker/default-profile-images";
import type { SeekerProfileType } from "@/types/seeker";
import styles from "./AddProfile.module.css";

interface ProfileTypeFieldProps {
  label: string;
  value: SeekerProfileType | null;
  onChange: (type: SeekerProfileType) => void;
  disabled: boolean;
  brideImageUrl: string | null;
  groomImageUrl: string | null;
  isInitiallyOpen?: boolean;
  error?: string;
  testIdPrefix: string;
  /** Of the line that shows what was chosen. */
  selectedTestId: string;
}

/** Bride or Groom: two pictures to choose from, which make way for one line afterwards. */
export function ProfileTypeField({
  label,
  value,
  onChange,
  disabled,
  brideImageUrl,
  groomImageUrl,
  isInitiallyOpen,
  error,
  testIdPrefix,
  selectedTestId,
}: ProfileTypeFieldProps) {
  const [isOpen, setIsOpen] = useState(isInitiallyOpen ?? !value);

  if (value && !isOpen) {
    const name = PROFILE_TYPE_SELECTION_LABELS[value];
    return (
      <div className={styles.selectedType} data-testid={selectedTestId}>
        <DefaultProfileImage
          profileType={value}
          src={value === "BRIDE" ? brideImageUrl : groomImageUrl}
          alt={name}
          className={styles.selectedTypeThumb}
          fallbackLabel={name}
        />
        <strong>{name}</strong>
        <button
          type="button"
          className={styles.changeBtn}
          disabled={disabled}
          onClick={() => setIsOpen(true)}
        >
          Change
        </button>
      </div>
    );
  }
  return (
    <div className={styles.typeField}>
      <h2 className={styles.stepLabel}>
        {label} <span className={styles.requiredMark}>*</span>
      </h2>
      <ProfileTypeSelector
        selectedType={value}
        disabled={disabled}
        brideImageUrl={brideImageUrl}
        groomImageUrl={groomImageUrl}
        testIdPrefix={testIdPrefix}
        onSelect={(type) => {
          onChange(type);
          setIsOpen(false);
        }}
      />
      {error && (
        <p className={styles.fieldError} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
