"use client";

import { useRef } from "react";
import { Trash2, Upload } from "lucide-react";
import { DefaultProfileImage } from "@/components/seeker/DefaultProfileImage";
import type { UnitSelectionImageAction } from "@/types/vmv";
import styles from "./VmvAdmin.module.css";

export interface UnitPicture {
  action: UnitSelectionImageAction;
  /** Address of the picture that is stored now. */
  storedUrl?: string;
  /** A picture that was chosen but not saved yet. */
  upload?: { dataUrl: string; base64: string; mimeType: string };
}

interface UnitPictureFieldProps {
  slot: "bride" | "groom";
  picture: UnitPicture;
  disabled: boolean;
  onPick: (file: File) => void;
  onChange: (picture: UnitPicture) => void;
}

/** One of the two pictures people choose from when they add a profile. */
export function UnitPictureField({
  slot,
  picture,
  disabled,
  onPick,
  onChange,
}: UnitPictureFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const { action, storedUrl, upload } = picture;
  const label = slot === "bride" ? "Bride" : "Groom";
  const isRemoved = action === "REMOVE";
  const shownUrl = isRemoved ? undefined : (upload?.dataUrl ?? storedUrl);

  return (
    <div className={styles.imageCard}>
      <span className={styles.fieldLabel}>{label} Selection Image (optional)</span>
      <div className={styles.imagePreviewFrame}>
        {shownUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={shownUrl}
            alt={`${label} selection preview`}
            className={styles.imagePreviewImg}
          />
        ) : (
          <div className={styles.defaultImagePreviewStack}>
            <DefaultProfileImage
              profileType={slot === "bride" ? "BRIDE" : "GROOM"}
              alt={`Default VMV ${label} image`}
              className={styles.defaultImagePreviewThumb}
              imgClassName={styles.defaultImagePreviewImg}
            />
            <span className={styles.imagePlaceholder}>
              {isRemoved
                ? `Scheduled for removal — reverts to default ${label} image`
                : `Using default VMV ${label} image`}
            </span>
          </div>
        )}
      </div>
      <input
        ref={inputRef}
        id={`${slot}-image-upload`}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className={styles.hiddenFileInput}
        disabled={disabled}
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Lets the same file be chosen again later.
          event.target.value = "";
          if (file) onPick(file);
        }}
      />
      <div className={styles.imageActions}>
        <button
          type="button"
          className={styles.secondaryBtn}
          onClick={() => inputRef.current?.click()}
          disabled={disabled}
        >
          <Upload size={14} />
          {shownUrl ? `Replace ${label} Image` : `Upload ${label} Image`}
        </button>
        {shownUrl && (
          <button
            type="button"
            className={styles.dangerBtn}
            onClick={() => onChange({ action: storedUrl ? "REMOVE" : "KEEP", storedUrl })}
            disabled={disabled}
          >
            <Trash2 size={14} />
            Remove
          </button>
        )}
        {isRemoved && (
          <button
            type="button"
            className={styles.secondaryBtn}
            onClick={() => onChange({ action: "KEEP", storedUrl })}
            disabled={disabled}
          >
            Keep Existing
          </button>
        )}
      </div>
    </div>
  );
}
