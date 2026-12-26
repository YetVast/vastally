import { normalizeProfileTypeValue } from "@/lib/seeker/terminology";
import type { SeekerProfileType } from "@/types/seeker";

/**
 * Canonical application-wide default image paths for VMV Bride and Groom profiles.
 * These are the single source of truth shared across selection screens, profile cards,
 * profile previews, modals, and list views.
 */
export const DEFAULT_BRIDE_IMAGE_PATH = "/images/defaults/bride-default.jpg";
export const DEFAULT_GROOM_IMAGE_PATH = "/images/defaults/groom-default.jpg";

export const DEFAULT_PROFILE_IMAGE_PATHS: Readonly<Record<SeekerProfileType, string>> = {
  BRIDE: DEFAULT_BRIDE_IMAGE_PATH,
  GROOM: DEFAULT_GROOM_IMAGE_PATH,
};

export const PROFILE_TYPE_SELECTION_LABELS: Readonly<Record<SeekerProfileType, string>> = {
  BRIDE: "Bride's Profile",
  GROOM: "Groom's Profile",
};

export type ResolvableProfileType =
  | SeekerProfileType
  | "Bride"
  | "Groom"
  | string
  | null
  | undefined;

/**
 * Returns the canonical default image path for a Bride or Groom profile type,
 * or `null` when the profile type is unknown/unrecognized.
 */
export function getDefaultProfileImagePath(
  profileType: ResolvableProfileType
): string | null {
  const normalized = normalizeProfileTypeValue(profileType);
  if (!normalized) return null;
  return DEFAULT_PROFILE_IMAGE_PATHS[normalized];
}

/**
 * Returns accessible alt text for a Bride or Groom default portrait image.
 */
export function getDefaultProfileImageAlt(
  profileType: ResolvableProfileType,
  subjectName?: string | null
): string {
  const normalized = normalizeProfileTypeValue(profileType);
  const trimmedName = typeof subjectName === "string" ? subjectName.trim() : "";
  if (normalized === "BRIDE") {
    return trimmedName ? `Default Bride portrait for ${trimmedName}` : "Bride's Profile portrait";
  }
  if (normalized === "GROOM") {
    return trimmedName ? `Default Groom portrait for ${trimmedName}` : "Groom's Profile portrait";
  }
  return trimmedName ? `Profile portrait for ${trimmedName}` : "Profile portrait";
}

export interface ResolveProfileImageInput {
  profileType: ResolvableProfileType;
  uploadedImageUrl?: string | null;
  uploadedImageFailed?: boolean;
  defaultImageFailed?: boolean;
}

export interface ResolvedProfileImage {
  src: string | null;
  isDefault: boolean;
  defaultSrc: string | null;
}

/**
 * Resolves the effective image source for a Bride or Groom profile display.
 * Uploaded/configured images always take precedence over the canonical default image.
 */
export function resolveProfileImageSrc({
  profileType,
  uploadedImageUrl,
  uploadedImageFailed = false,
  defaultImageFailed = false,
}: ResolveProfileImageInput): ResolvedProfileImage {
  const defaultSrc = getDefaultProfileImagePath(profileType);
  const trimmedUploaded =
    typeof uploadedImageUrl === "string" ? uploadedImageUrl.trim() : "";

  if (trimmedUploaded && !uploadedImageFailed) {
    return {
      src: trimmedUploaded,
      isDefault: false,
      defaultSrc,
    };
  }

  if (defaultSrc && !defaultImageFailed) {
    return {
      src: defaultSrc,
      isDefault: true,
      defaultSrc,
    };
  }

  return {
    src: null,
    isDefault: true,
    defaultSrc,
  };
}
