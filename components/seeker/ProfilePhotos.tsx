"use client";

import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { useBodyScrollLock } from "@/lib/ui/useBodyScrollLock";
import { useEscapeKey } from "@/lib/ui/useDismiss";
import type { CandidateProfileCardDto } from "@/types/alliance";
import { DefaultProfileImage } from "./DefaultProfileImage";
import styles from "./SeekerProfileView.module.css";

function withRetry(url: string, attempt: number): string {
  return attempt ? `${url}${url.includes("?") ? "&" : "?"}retry=${attempt}` : url;
}

interface PhotoNavigationProps {
  index: number;
  count: number;
  onMove: (step: 1 | -1) => void;
  testIdPrefix: "carousel" | "fullscreen";
}

function PhotoNavigation({ index, count, onMove, testIdPrefix }: PhotoNavigationProps) {
  if (count < 2) return null;
  const size = testIdPrefix === "fullscreen" ? 24 : 20;
  const arrow = (step: 1 | -1) => (
    <button
      type="button"
      className={`${styles.carouselArrowBtn} ${
        step === 1 ? styles.carouselArrowRight : styles.carouselArrowLeft
      }`}
      onClick={(event) => {
        event.stopPropagation();
        onMove(step);
      }}
      aria-label={step === 1 ? "Next photo" : "Previous photo"}
      data-testid={`${testIdPrefix}-${step === 1 ? "next" : "prev"}-btn`}
    >
      {step === 1 ? (
        <ChevronRight size={size} aria-hidden="true" />
      ) : (
        <ChevronLeft size={size} aria-hidden="true" />
      )}
    </button>
  );
  return (
    <>
      {arrow(-1)}
      {arrow(1)}
      <span className={styles.carouselCounter} data-testid={`${testIdPrefix}-counter`}>
        {index + 1} / {count}
      </span>
    </>
  );
}

interface ProfilePhotosProps {
  profile: CandidateProfileCardDto;
  isWindow: boolean;
  /** On a card a click on the photo opens the profile; in the window it enlarges the photo. */
  onOpenProfile?: () => void;
  renderFullscreenHeader: (close: () => void) => ReactNode;
}

/** The candidate's photos one at a time, or the default portrait when there are none. */
export function ProfilePhotos({
  profile,
  isWindow,
  onOpenProfile,
  renderFullscreenHeader,
}: ProfilePhotosProps) {
  const { photos } = profile;
  const count = photos.length;
  const [position, setPosition] = useState(0);
  const [status, setStatus] = useState<Record<string, "loaded" | "failed">>({});
  const [attempts, setAttempts] = useState<Record<string, number>>({});
  const [isFullscreen, setIsFullscreen] = useState(false);
  const imageRef = useRef<HTMLImageElement>(null);
  useBodyScrollLock(isFullscreen);
  useEscapeKey(isFullscreen, () => setIsFullscreen(false));

  const index = Math.min(position, Math.max(0, count - 1));
  const photo = photos[index];
  const attempt = photo ? (attempts[photo.fileId] ?? 0) : 0;
  const move = (step: 1 | -1) => setPosition((index + step + count) % count);

  // A photo from the browser's cache can be complete before React listens for its load event.
  useEffect(() => {
    const image = imageRef.current;
    if (photo && image?.complete && image.naturalWidth > 0) {
      setStatus((current) => ({ ...current, [photo.fileId]: "loaded" }));
    }
  }, [photo, attempt]);

  const onArrowKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    move(event.key === "ArrowRight" ? 1 : -1);
    event.preventDefault();
    event.stopPropagation();
  });
  useEffect(() => {
    if (!isFullscreen) return;
    const onKeyDown = (event: KeyboardEvent) => onArrowKey(event);
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [isFullscreen]);

  if (!photo) {
    const portrait = (
      <>
        <DefaultProfileImage
          profileType={profile.profileType}
          subjectName={profile.fullName}
          className={isWindow ? styles.defaultPhotoFrameModal : styles.defaultPhotoFrameCard}
          imgClassName={styles.defaultPhotoImg}
          testId="profile-default-image"
        />
        <span className={styles.defaultPhotoCaption}>No photos added yet.</span>
      </>
    );
    if (onOpenProfile) {
      return (
        <button
          type="button"
          className={styles.defaultPhotoButtonCard}
          onClick={(event) => {
            event.stopPropagation();
            onOpenProfile();
          }}
          aria-label={`Open profile view for ${profile.fullName}`}
          data-testid="card-photo-profile-trigger"
        >
          <div className={styles.defaultPhotoStack} data-testid="photos-empty-centered">
            {portrait}
          </div>
        </button>
      );
    }
    return (
      <div
        className={isWindow ? styles.defaultPhotoWrapModal : styles.defaultPhotoWrapCard}
        data-testid="photos-empty-centered"
      >
        {portrait}
      </div>
    );
  }

  const { fileId, originalFileName, previewUrl } = photo;
  const isLoaded = status[fileId] === "loaded";
  const hasFailed = status[fileId] === "failed";
  const retry = (event: React.MouseEvent) => {
    event.stopPropagation();
    setStatus(({ [fileId]: _failed, ...others }) => others);
    setAttempts((current) => ({ ...current, [fileId]: attempt + 1 }));
  };

  return (
    <>
      <div
        className={isWindow ? styles.carouselModal : styles.carouselCard}
        data-testid="photo-carousel"
        role="region"
        aria-label={`${profile.fullName} photos (${index + 1} of ${count})`}
      >
        {hasFailed ? (
          <div className={styles.photoErrorState} data-testid="photos-error-state" role="alert">
            <AlertCircle size={24} aria-hidden="true" />
            <span>Unable to load photo.</span>
            <button
              type="button"
              className={styles.photoRetryBtn}
              onClick={retry}
              data-testid="photo-retry-btn"
            >
              <RefreshCw size={13} aria-hidden="true" />
              Retry
            </button>
          </div>
        ) : (
          <button
            type="button"
            className={styles.carouselImageButton}
            onClick={(event) => {
              if (!isWindow && !onOpenProfile) return;
              event.stopPropagation();
              if (isWindow) setIsFullscreen(true);
              else onOpenProfile?.();
            }}
            aria-label={
              isWindow
                ? `Open full-screen preview of ${originalFileName}`
                : `Open profile view for ${profile.fullName}`
            }
            data-testid={isWindow ? "carousel-photo-trigger" : "card-photo-profile-trigger"}
          >
            {!isLoaded && (
              <div
                className={styles.photoLoadingOverlay}
                role="status"
                aria-live="polite"
                data-testid="photos-loading-indicator"
              >
                <Loader2
                  size={isWindow ? 28 : 22}
                  className={styles.photoLoadingSpinner}
                  aria-hidden="true"
                />
                <span>Loading photos...</span>
              </div>
            )}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              ref={imageRef}
              key={`${fileId}-${attempt}`}
              src={withRetry(previewUrl, attempt)}
              alt={originalFileName}
              className={`${styles.carouselImg} ${isLoaded ? "" : styles.carouselImgLoading}`}
              onLoad={() => setStatus((current) => ({ ...current, [fileId]: "loaded" }))}
              onError={() => setStatus((current) => ({ ...current, [fileId]: "failed" }))}
            />
          </button>
        )}
        <PhotoNavigation index={index} count={count} onMove={move} testIdPrefix="carousel" />
      </div>

      {isFullscreen && (
        <div
          className={styles.lightboxBackdrop}
          role="dialog"
          aria-modal="true"
          aria-label={`${profile.fullName} — Photo preview`}
          data-testid="fullscreen-photo-preview"
          onClick={(event) => {
            event.stopPropagation();
            setIsFullscreen(false);
          }}
        >
          <div className={styles.lightboxFullscreen} onClick={(event) => event.stopPropagation()}>
            {renderFullscreenHeader(() => setIsFullscreen(false))}
            <div className={styles.lightboxBodyFullscreen}>
              {hasFailed ? (
                <ImageIcon size={40} color="var(--muted-foreground)" aria-hidden="true" />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={withRetry(previewUrl, attempt)}
                  alt={originalFileName}
                  className={styles.lightboxImgFullscreen}
                />
              )}
              <PhotoNavigation index={index} count={count} onMove={move} testIdPrefix="fullscreen" />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
