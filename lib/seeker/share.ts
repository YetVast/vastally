import { formatBirthYearMonth } from "@/lib/seeker/match-filters";
import type { CandidateProfileCardDto } from "@/types/alliance";

export interface ShareUnitContext {
  unitSlug: string;
  unitDisplayName: string;
}

export interface ProfileShareMetadata {
  profileName: string;
  candidateIdentity: "Bride" | "Groom";
  birthYearMonth: string;
  unitName: string;
  relativePath: string;
}

/**
 * Builds the canonical shareable relative URL path for a VMV profile.
 * Contains strictly the public unit slug and stable immutable profile ID —
 * never credentials, tokens, owner user IDs, or internal storage paths.
 */
export function buildShareProfilePath(unitSlug: string, profileId: string): string {
  const cleanSlug = unitSlug.trim().toLowerCase();
  const cleanProfileId = profileId.trim();
  return `/${encodeURIComponent(cleanSlug)}/profile/${encodeURIComponent(cleanProfileId)}`;
}

/**
 * Builds an absolute shareable profile URL when an origin is supplied.
 */
export function buildShareProfileUrl(
  unitSlug: string,
  profileId: string,
  origin?: string | null
): string {
  const relativePath = buildShareProfilePath(unitSlug, profileId);
  const cleanOrigin = (origin || "").trim().replace(/\/+$/, "");
  if (!cleanOrigin) return relativePath;
  return `${cleanOrigin}${relativePath}`;
}

/**
 * Projects safe display metadata for the Share Profile popup and native sharing.
 * Strictly contains: Full profile name, Bride/Groom, DOB (year and month), Unit name, and relative path.
 */
export function buildProfileShareMetadata(
  profile: Pick<
    CandidateProfileCardDto,
    "fullName" | "candidateIdentity" | "birthYearMonthDisplay" | "dateOfBirth" | "profileId"
  >,
  unit: ShareUnitContext
): ProfileShareMetadata {
  const birthYearMonth =
    profile.birthYearMonthDisplay?.trim() ||
    formatBirthYearMonth(profile.dateOfBirth) ||
    "—";
  return {
    profileName: profile.fullName,
    candidateIdentity: profile.candidateIdentity || "Bride",
    birthYearMonth,
    unitName: unit.unitDisplayName,
    relativePath: buildShareProfilePath(unit.unitSlug, profile.profileId),
  };
}

/**
 * Builds the Vivaha Maha Vedika share message body (without Yet Vast Auth branding).
 */
export function buildProfileShareText(meta: ProfileShareMetadata): string {
  return [
    `${meta.profileName} (${meta.candidateIdentity})`,
    `DOB: ${meta.birthYearMonth}`,
    `Unit: ${meta.unitName}`,
    "Shared via Vivaha Maha Vedika",
  ].join("\n");
}

/**
 * Builds the complete clipboard share payload including the direct profile URL.
 */
export function buildProfileShareMessage(
  meta: ProfileShareMetadata,
  shareUrl: string
): string {
  return `${buildProfileShareText(meta)}\n${shareUrl}`;
}

/**
 * Attempts to copy text to the clipboard using Clipboard API with textarea fallback.
 * Never throws or triggers browser alerts.
 */
export async function copyShareTextToClipboard(
  text: string,
  inputEl?: HTMLInputElement | HTMLTextAreaElement | null
): Promise<boolean> {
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
    if (inputEl) {
      inputEl.focus();
      inputEl.select();
      inputEl.setSelectionRange(0, text.length);
      return document.execCommand("copy");
    }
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
  shareUrl: string
): Promise<NativeShareOutcome> {
  if (typeof navigator === "undefined" || typeof navigator.share !== "function") {
    return "unavailable";
  }

  const shareData: ShareData = {
    title: `${meta.profileName} (${meta.candidateIdentity}) — Vivaha Maha Vedika`,
    text: buildProfileShareText(meta),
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
