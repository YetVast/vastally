"use client";

import React, { useState } from "react";
import {
  getDefaultProfileImageAlt,
  getDefaultProfileImagePath,
  resolveProfileImageSrc,
  type ResolvableProfileType,
} from "@/lib/seeker/default-profile-images";
import styles from "./DefaultProfileImage.module.css";

export interface DefaultProfileImageProps {
  profileType: ResolvableProfileType;
  /** Optional uploaded photograph or configured override URL. Always takes precedence over default. */
  src?: string | null;
  alt?: string;
  /** Optional wrapper class name (overrides frame sizing/borders via CSS Module). */
  className?: string;
  /** Optional `<img>` class name. */
  imgClassName?: string;
  /** Subject name used to construct accessible alt text when `alt` is omitted. */
  subjectName?: string | null;
  /** Optional text shown only if both the provided image and canonical default fail to load. */
  fallbackLabel?: string;
  /** Image loading hint; defaults to `"eager"`. */
  loading?: "eager" | "lazy";
  /** Optional test ID applied to the outer container. */
  testId?: string;
}

/**
 * Single shared component for displaying a Bride/Groom photograph with graceful
 * fallback to the canonical VMV default image (and a neutral text fallback if
 * image loading fails completely). Uses no emojis or generic gender icons.
 */
export function DefaultProfileImage({
  profileType,
  src = null,
  alt,
  className,
  imgClassName,
  subjectName,
  fallbackLabel,
  loading = "eager",
  testId,
}: DefaultProfileImageProps) {
  const [failedUrls, setFailedUrls] = useState<Record<string, boolean>>({});

  const trimmedSrc = typeof src === "string" ? src.trim() : "";
  const defaultPath = getDefaultProfileImagePath(profileType);

  const resolved = resolveProfileImageSrc({
    profileType,
    uploadedImageUrl: trimmedSrc || null,
    uploadedImageFailed: Boolean(trimmedSrc && failedUrls[trimmedSrc]),
    defaultImageFailed: Boolean(defaultPath && failedUrls[defaultPath]),
  });

  const resolvedAlt = alt ?? getDefaultProfileImageAlt(profileType, subjectName);
  const frameClass = className ? `${styles.frame} ${className}` : styles.frame;
  const imageClass = imgClassName ? `${styles.image} ${imgClassName}` : styles.image;

  if (!resolved.src) {
    return (
      <div
        className={frameClass}
        data-testid={testId}
        data-default-image="fallback"
        role="img"
        aria-label={resolvedAlt}
      >
        <span className={styles.fallback}>
          {fallbackLabel || "Image unavailable"}
        </span>
      </div>
    );
  }

  return (
    <div
      className={frameClass}
      data-testid={testId}
      data-default-image={resolved.isDefault ? "true" : "false"}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={resolved.src}
        alt={resolvedAlt}
        className={imageClass}
        loading={loading}
        onError={() => {
          const failedUrl = resolved.src!;
          setFailedUrls((prev) =>
            prev[failedUrl] ? prev : { ...prev, [failedUrl]: true }
          );
        }}
      />
    </div>
  );
}
