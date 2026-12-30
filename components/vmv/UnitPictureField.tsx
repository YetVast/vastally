"use client";

import { useRef } from "react";
import { RotateCcw, Trash2, Upload } from "lucide-react";
import { DefaultProfileImage } from "@/components/seeker/DefaultProfileImage";
import type { UnitSelectionImageAction } from "@/types/vmv";
import styles from "./UnitEditor.module.css";

export interface UnitPicture {
  action: UnitSelectionImageAction;
  /** Address of the picture that is stored now. */
  storedUrl?: string;
  /** A picture that was chosen but not saved yet. */
  upload?: { dataUrl: string; base64: string; mimeType: string };
}

/** The bureau's own picture, or nothing where the standard picture is used. */
export const shownPictureUrl = ({ action, storedUrl, upload }: UnitPicture) =>
  action === "REMOVE" ? undefined : (upload?.dataUrl ?? storedUrl);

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
  const { action, storedUrl } = picture;
  const label = slot === "bride" ? "Bride" : "Groom";
  const isRemoved = action === "REMOVE";
  const shownUrl = shownPictureUrl(picture);

  return (
    <div className={styles.pictureCard}>
      <DefaultProfileImage
        // A new picture starts afresh, also when the one before it could not be shown.
        key={shownUrl ?? "standard"}
        profileType={slot === "bride" ? "BRIDE" : "GROOM"}
        src={shownUrl}
        alt={shownUrl ? `${label} selection preview` : `Standard picture of a ${slot}`}
        className={styles.picture}
      />
      <div className={styles.pictureText}>
        <h3>{label} Selection Image</h3>
        <p className={styles.hint}>
          {shownUrl
            ? "Your own picture."
            : isRemoved
              ? "Your picture is removed when you save."
              : "The standard picture."}
        </p>
        <div className={styles.pictureActions}>
          <button
            type="button"
            className={styles.smallButton}
            onClick={() => inputRef.current?.click()}
            disabled={disabled}
            aria-label={`${shownUrl ? "Replace" : "Upload"} ${label} Image`}
          >
            <Upload size={15} aria-hidden="true" />
            {shownUrl ? "Replace" : "Upload"}
          </button>
          {shownUrl && (
            <button
              type="button"
              className={styles.smallDangerButton}
              onClick={() => onChange({ action: storedUrl ? "REMOVE" : "KEEP", storedUrl })}
              disabled={disabled}
              aria-label={`Remove ${label} Image`}
            >
              <Trash2 size={15} aria-hidden="true" />
              Remove
            </button>
          )}
          {isRemoved && (
            <button
              type="button"
              className={styles.smallButton}
              onClick={() => onChange({ action: "KEEP", storedUrl })}
              disabled={disabled}
            >
              <RotateCcw size={15} aria-hidden="true" />
              Keep Existing
            </button>
          )}
        </div>
      </div>
      <input
        ref={inputRef}
        id={`${slot}-image-upload`}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        disabled={disabled}
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Lets the same file be chosen again later.
          event.target.value = "";
          if (file) onPick(file);
        }}
      />
    </div>
  );
}
