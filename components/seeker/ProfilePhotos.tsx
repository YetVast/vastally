"use client";

import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  RefreshCw,
  X,
} from "lucide-react";
import { Spinner } from "@/components/ui/Spinner";
import { useBodyScrollLock } from "@/lib/ui/useBodyScrollLock";
import { useEscapeKey } from "@/lib/ui/useDismiss";
import { useWindowFocus } from "@/lib/ui/useWindowFocus";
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

const NO_PHOTOS = "No photos added yet.";

interface FullScreenPhotoProps {
  name: string;
  onClose: () => void;
  children: ReactNode;
}

function FullScreenPhoto({ name, onClose, children }: FullScreenPhotoProps) {
  const windowRef = useRef<HTMLDivElement>(null);
  useBodyScrollLock(true);
  useEscapeKey(true, onClose);
  useWindowFocus(windowRef);
  return (
    <div
      className={styles.lightboxBackdrop}
      role="dialog"
      aria-modal="true"
      aria-label={`${name} — Photo preview`}
      data-testid="fullscreen-photo-preview"
      onClick={(event) => {
        event.stopPropagation();
        onClose();
      }}
    >
      <div
        ref={windowRef}
        tabIndex={-1}
        className={styles.lightboxFullscreen}
        onClick={(event) => event.stopPropagation()}
      >
        <div className={styles.lightboxHeader}>
          <strong>{name}</strong>
          <button
            type="button"
            className={styles.lightboxClose}
            onClick={onClose}
            aria-label="Close photo preview"
            data-testid="fullscreen-photo-close"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

interface ProfilePhotosProps {
  profile: CandidateProfileCardDto;
  isWindow: boolean;
  /** On a card a click on the photo opens the profile; in the window it enlarges the photo. */
  onOpenProfile?: () => void;
}

/** The candidate's photos one at a time, or the default portrait when there are none. */
export function ProfilePhotos({ profile, isWindow, onOpenProfile }: ProfilePhotosProps) {
  const { photos } = profile;
  const count = photos.length;
  const [position, setPosition] = useState(0);
  const [status, setStatus] = useState<Record<string, "loaded" | "failed">>({});
  const [attempts, setAttempts] = useState<Record<string, number>>({});
  const [isFullscreen, setIsFullscreen] = useState(false);
  const imageRef = useRef<HTMLImageElement>(null);
  const touchStart = useRef<{ x: number; y: number } | null>(null);

  const index = Math.min(position, Math.max(0, count - 1));
  const photo = photos[index];
  const attempt = photo ? (attempts[photo.fileId] ?? 0) : 0;
  const move = (step: 1 | -1) => setPosition((index + step + count) % count);
  /** On a phone the photos also change with a swipe to the side. */
  const swipe = {
    onTouchStart: ({ touches }: React.TouchEvent) => {
      touchStart.current =
        touches.length === 1 ? { x: touches[0].clientX, y: touches[0].clientY } : null;
    },
    onTouchEnd: ({ changedTouches }: React.TouchEvent) => {
      const from = touchStart.current;
      touchStart.current = null;
      if (!from || count < 2) return;
      const x = changedTouches[0].clientX - from.x;
      const y = changedTouches[0].clientY - from.y;
      if (Math.abs(x) > 40 && Math.abs(x) > 1.5 * Math.abs(y)) move(x < 0 ? 1 : -1);
    },
  };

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
        <span className={styles.defaultPhotoCaption}>{NO_PHOTOS}</span>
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
          aria-label={`${NO_PHOTOS} Open profile view for ${profile.fullName}`}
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
        {...swipe}
      >
        {/* The photo is never cut in the window; a blurred copy of it fills the sides. */}
        {isWindow && isLoaded && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={withRetry(previewUrl, attempt)}
            alt=""
            aria-hidden="true"
            className={styles.carouselBackdrop}
          />
        )}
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
                <Spinner size={isWindow ? 28 : 22} color="var(--primary)" />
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
        <FullScreenPhoto name={profile.fullName} onClose={() => setIsFullscreen(false)}>
          <div className={styles.lightboxBodyFullscreen} {...swipe}>
            {hasFailed ? (
              <ImageIcon size={40} color="var(--muted-foreground)" aria-hidden="true" />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={fileId}
                src={withRetry(previewUrl, attempt)}
                alt={originalFileName}
                className={styles.lightboxImgFullscreen}
              />
            )}
            <PhotoNavigation index={index} count={count} onMove={move} testIdPrefix="fullscreen" />
          </div>
        </FullScreenPhoto>
      )}
    </>
  );
}
