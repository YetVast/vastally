import { HttpError } from "@/lib/errors";
import { formatBirthYearMonth, formatFullBirthDate } from "@/lib/seeker/match-filters";
import { formatSelectedDetailsLines } from "@/lib/seeker/share-items";
import type { CandidateProfileCardDto } from "@/types/alliance";
import type { ShareSelectedDetailItem } from "@/types/profile-share";

/** How long a link can work, for people who do not want it to work until they revoke it. */
export const SHARE_LINK_DAYS = [7, 30, 90];

/** Nothing sent means no change; `null` means that the link works until it is revoked. */
export function readExpiry(value: unknown): number | null | undefined {
  if (value === undefined || value === null) return value;
  if (SHARE_LINK_DAYS.includes(value as number)) return value as number;
  throw new HttpError(400, `A link can work for ${SHARE_LINK_DAYS.join(", ")} days.`);
}

export interface ShareUnitContext {
  unitSlug: string;
  unitDisplayName: string;
}

export interface ProfileShareMetadata {
  profileName: string;
  /** Full date of birth formatted as `YYYY-Mmm-DD` when available, otherwise `YYYY-Mmm` or `—`. */
  birthDateDisplay: string;
  unitName: string;
  relativePath: string;
}

/**
 * Builds the canonical shareable relative URL path for a VMV profile.
 * Normal links contain strictly the public unit slug and stable immutable profile ID.
 * Optional `shareToken` appends only the opaque HMAC-signed capability token —
 * never credentials, session tokens, user IDs, or internal database identifiers.
 */
export function buildShareProfilePath(
  unitSlug: string,
  profileId: string,
  shareToken?: string | null
): string {
  const cleanSlug = unitSlug.trim().toLowerCase();
  const cleanProfileId = profileId.trim();
  const basePath = `/${encodeURIComponent(cleanSlug)}/profile/${encodeURIComponent(cleanProfileId)}`;
  const cleanToken = (shareToken || "").trim();
  if (!cleanToken) return basePath;
  return `${basePath}?share=${encodeURIComponent(cleanToken)}`;
}

/**
 * Builds an absolute shareable profile URL when an origin is supplied.
 */
export function buildShareProfileUrl(
  unitSlug: string,
  profileId: string,
  origin?: string | null,
  shareToken?: string | null
): string {
  const relativePath = buildShareProfilePath(unitSlug, profileId, shareToken);
  const cleanOrigin = (origin || "").trim().replace(/\/+$/, "");
  if (!cleanOrigin) return relativePath;
  return `${cleanOrigin}${relativePath}`;
}

/**
 * Formats the first line of the simplified shared profile preview (`Full Name (unit)`).
 */
export function formatSharePreviewTitle(
  meta: Pick<ProfileShareMetadata, "profileName" | "unitName">
): string {
  return meta.unitName
    ? `${meta.profileName} (${meta.unitName})`
    : meta.profileName;
}

/**
 * Projects minimal display metadata for the Share Profile popup, generated share message,
 * and native sharing. Strictly two lines:
 *   Line 1: Full Name (unit)
 *   Line 2: Full Date of Birth (YYYY-Mmm-DD when available)
 */
export function buildProfileShareMetadata(
  profile: Pick<
    CandidateProfileCardDto,
    | "fullName"
    | "birthYearMonthDisplay"
    | "dateOfBirth"
    | "shareDateOfBirth"
    | "formattedBirthDateTime"
    | "profileId"
  >,
  unit: ShareUnitContext,
  shareToken?: string | null
): ProfileShareMetadata {
  const fullDateCandidates = [
    formatFullBirthDate(profile.dateOfBirth),
    formatFullBirthDate(profile.shareDateOfBirth),
    formatFullBirthDate(profile.formattedBirthDateTime),
  ];
  // Prefer a full date including the day (`YYYY-Mmm-DD`) before falling back to `YYYY-Mmm`.
  const birthDateDisplay =
    fullDateCandidates.find((d) => /^\d{4}-[A-Za-z]{3}-\d{2}$/.test(d)) ||
    fullDateCandidates.find(Boolean) ||
    profile.birthYearMonthDisplay?.trim() ||
    formatBirthYearMonth(profile.dateOfBirth) ||
    "—";

  const unitName = unit.unitDisplayName?.trim() || unit.unitSlug.trim();
  return {
    profileName: profile.fullName.trim(),
    birthDateDisplay,
    unitName,
    relativePath: buildShareProfilePath(unit.unitSlug, profile.profileId, shareToken),
  };
}

/**
 * Formats the second line of the shared profile preview: DOB followed by every
 * selected additional field on the SAME line separated by ` * `.
 * Never puts additional info on the first line and never truncates fields.
 */
export function formatShareSecondaryLine(
  meta: Pick<ProfileShareMetadata, "birthDateDisplay">,
  selectedDetails?: ShareSelectedDetailItem[] | null
): string {
  return [
    meta.birthDateDisplay,
    ...formatSelectedDetailsLines(selectedDetails),
  ]
    .filter(Boolean)
    .join(" * ");
}

/**
 * Builds the exact two-line shared profile preview text:
 *   Line 1: Full Name (unit)
 *   Line 2: DOB * Field 1: Value 1 * Field 2: Value 2
 * (never Bride/Groom, DOB:, Unit:, or marketing text).
 */
export function buildProfileShareText(
  meta: ProfileShareMetadata,
  selectedDetails?: ShareSelectedDetailItem[] | null
): string {
  return [
    formatSharePreviewTitle(meta),
    formatShareSecondaryLine(meta, selectedDetails),
  ].join("\n");
}

/**
 * Builds the complete share message: the exact two-line profile preview (plus any
 * explicitly selected key-value items) followed by the shareable profile URL on a separate line.
 */
export function buildProfileShareMessage(
  meta: ProfileShareMetadata,
  shareUrl: string,
  selectedDetails?: ShareSelectedDetailItem[] | null
): string {
  return `${buildProfileShareText(meta, selectedDetails)}\n${shareUrl}`;
}

/**
 * Copies text to the clipboard, also in browsers without the Clipboard API. Never throws.
 */
export async function copyShareTextToClipboard(text: string): Promise<boolean> {
  try {
    if (
      typeof navigator !== "undefined" &&
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === "function"
    ) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback
  }

  if (typeof document === "undefined") return false;
  try {
    const temp = document.createElement("textarea");
    temp.value = text;
    temp.setAttribute("readonly", "");
    temp.style.position = "fixed";
    temp.style.opacity = "0";
    temp.style.pointerEvents = "none";
    document.body.appendChild(temp);
    temp.focus();
    temp.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(temp);
    return ok;
  } catch {
    return false;
  }
}

export type NativeShareOutcome = "shared" | "cancelled" | "unavailable" | "failed";

/**
 * Invokes the device's native Web Share API share sheet so users pick WhatsApp,
 * Telegram, SMS, or another installed app. Never opens WhatsApp directly.
 */
export async function invokeNativeProfileShare(
  meta: ProfileShareMetadata,
  shareUrl: string,
  selectedDetails?: ShareSelectedDetailItem[] | null
): Promise<NativeShareOutcome> {
  if (typeof navigator === "undefined" || typeof navigator.share !== "function") {
    return "unavailable";
  }

  const shareData: ShareData = {
    title: formatSharePreviewTitle(meta),
    text: buildProfileShareText(meta, selectedDetails),
    url: shareUrl,
  };

  if (typeof navigator.canShare === "function") {
    try {
      if (!navigator.canShare(shareData)) {
        return "unavailable";
      }
    } catch {
      // Proceed and handle share() error gracefully
    }
  }

  try {
    await navigator.share(shareData);
    return "shared";
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      return "cancelled";
    }
    return "failed";
  }
}
