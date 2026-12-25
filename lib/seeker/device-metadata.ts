import type {
  AnonymousNoteClientMetadata,
  AnonymousNoteDeviceMetadata,
} from "@/types/profile-share";

export const NOT_AVAILABLE_LABEL = "Not available" as const;

const MAX_USER_AGENT_LENGTH = 512;
const MAX_FIELD_LENGTH = 120;

function stripControlChars(value: string): string {
  return value.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim();
}

function normalizeBoundedString(
  raw: unknown,
  maxLength = MAX_FIELD_LENGTH
): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = stripControlChars(raw);
  if (!cleaned) return null;
  return cleaned.length > maxLength ? cleaned.slice(0, maxLength) : cleaned;
}

function normalizeDimensionString(raw: unknown): string | null {
  const str = normalizeBoundedString(raw, 40);
  if (!str) return null;
  const match = str.match(/^(\d{2,5})\s*[x×]\s*(\d{2,5})$/i);
  if (!match) return null;
  const w = parseInt(match[1], 10);
  const h = parseInt(match[2], 10);
  if (w <= 0 || h <= 0 || w > 20000 || h > 20000) return null;
  return `${w} x ${h}`;
}

function normalizeLanguage(raw: unknown): string | null {
  const str = normalizeBoundedString(raw, 40);
  if (!str) return null;
  if (!/^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/.test(str)) return null;
  return str;
}

function normalizeTimeZone(raw: unknown): string | null {
  const str = normalizeBoundedString(raw, 64);
  if (!str) return null;
  if (!/^[A-Za-z0-9_+\-/]+$/.test(str)) return null;
  return str;
}

function normalizeTouchSupport(raw: unknown): string {
  if (typeof raw === "boolean") {
    return raw ? "Supported" : "Not supported";
  }
  const str = normalizeBoundedString(raw, 24);
  if (!str) return NOT_AVAILABLE_LABEL;
  if (/^(true|yes|supported)$/i.test(str)) return "Supported";
  if (/^(false|no|not\s+supported)$/i.test(str)) return "Not supported";
  return NOT_AVAILABLE_LABEL;
}

/**
 * Extracts strictly the bare hostname from a referrer value (never path, query, or fragment).
 */
export function extractReferrerDomain(raw: unknown): string {
  const str = normalizeBoundedString(raw, 512);
  if (!str) return NOT_AVAILABLE_LABEL;
  try {
    const withScheme = /^https?:\/\//i.test(str) ? str : `https://${str}`;
    const parsed = new URL(withScheme);
    const host = parsed.hostname.trim().toLowerCase();
    if (!host || !/^[a-z0-9.-]+$/.test(host) || host.includes("..")) {
      return NOT_AVAILABLE_LABEL;
    }
    return host.slice(0, MAX_FIELD_LENGTH);
  } catch {
    return NOT_AVAILABLE_LABEL;
  }
}

export interface ParsedUserAgentDetails {
  deviceCategory: string;
  osNameVersion: string;
  browserNameVersion: string;
  userAgent: string;
}

/**
 * Zero-dependency, bounded User-Agent parser extracting only coarse device category,
 * OS name/version, and browser name/version without fingerprinting.
 */
export function parseUserAgentDetails(rawUserAgent?: string | null): ParsedUserAgentDetails {
  const ua = normalizeBoundedString(rawUserAgent, MAX_USER_AGENT_LENGTH);
  if (!ua) {
    return {
      deviceCategory: NOT_AVAILABLE_LABEL,
      osNameVersion: NOT_AVAILABLE_LABEL,
      browserNameVersion: NOT_AVAILABLE_LABEL,
      userAgent: NOT_AVAILABLE_LABEL,
    };
  }

  const lower = ua.toLowerCase();

  // Device category
  let deviceCategory = "Desktop";
  if (
    /ipad|tablet|playbook|silk|(android(?!.*mobile))/i.test(ua)
  ) {
    deviceCategory = "Tablet";
  } else if (
    /mobile|iphone|ipod|android.*mobile|blackberry|iemobile|opera mini|windows phone/i.test(
      ua
    )
  ) {
    deviceCategory = "Mobile";
  } else if (!/(windows|macintosh|mac os x|linux|cros|x11|firefox|chrome|safari|edg)/i.test(lower)) {
    deviceCategory = NOT_AVAILABLE_LABEL;
  }

  // OS name and version
  let osNameVersion: string = NOT_AVAILABLE_LABEL;
  const iosMatch = ua.match(/(?:iPhone|iPad|iPod).*?OS\s+(\d+[_\.]\d+(?:[_\.]\d+)?)/i);
  const androidMatch = ua.match(/Android\s+(\d+(?:\.\d+)*)/i);
  const winMatch = ua.match(/Windows NT\s+(\d+\.\d+)/i);
  const macMatch = ua.match(/Mac OS X\s+(\d+[_\.]\d+(?:[_\.]\d+)?)/i);
  const crosMatch = ua.match(/CrOS\s+\S+\s+(\d+(?:\.\d+)*)/i);

  if (iosMatch) {
    osNameVersion = `iOS ${iosMatch[1].replace(/_/g, ".")}`;
  } else if (androidMatch) {
    osNameVersion = `Android ${androidMatch[1]}`;
  } else if (winMatch) {
    const nt = winMatch[1];
    osNameVersion =
      nt === "10.0"
        ? "Windows 10/11"
        : nt === "6.3"
          ? "Windows 8.1"
          : nt === "6.2"
            ? "Windows 8"
            : nt === "6.1"
              ? "Windows 7"
              : `Windows NT ${nt}`;
  } else if (crosMatch) {
    osNameVersion = `ChromeOS ${crosMatch[1]}`;
  } else if (macMatch) {
    osNameVersion = `macOS ${macMatch[1].replace(/_/g, ".")}`;
  } else if (/Linux/i.test(ua)) {
    osNameVersion = "Linux";
  }

  // Browser name and version (order matters: check specific Chromium forks before Chrome/Safari)
  let browserNameVersion: string = NOT_AVAILABLE_LABEL;
  const edgeMatch = ua.match(/Edg[A-Za-z]*\/(\d+(?:\.\d+)*)/);
  const operaMatch = ua.match(/(?:OPR|Opera)\/(\d+(?:\.\d+)*)/);
  const samsungMatch = ua.match(/SamsungBrowser\/(\d+(?:\.\d+)*)/);
  const firefoxMatch = ua.match(/(?:Firefox|FxiOS)\/(\d+(?:\.\d+)*)/);
  const chromeMatch = ua.match(/(?:Chrome|CriOS)\/(\d+(?:\.\d+)*)/);
  const safariMatch = ua.match(/Version\/(\d+(?:\.\d+)*).*Safari\//i);

  if (edgeMatch) {
    browserNameVersion = `Edge ${edgeMatch[1]}`;
  } else if (operaMatch) {
    browserNameVersion = `Opera ${operaMatch[1]}`;
  } else if (samsungMatch) {
    browserNameVersion = `Samsung Internet ${samsungMatch[1]}`;
  } else if (firefoxMatch) {
    browserNameVersion = `Firefox ${firefoxMatch[1]}`;
  } else if (chromeMatch) {
    browserNameVersion = `Chrome ${chromeMatch[1]}`;
  } else if (safariMatch) {
    browserNameVersion = `Safari ${safariMatch[1]}`;
  }

  return {
    deviceCategory,
    osNameVersion:
      osNameVersion.length > MAX_FIELD_LENGTH
        ? osNameVersion.slice(0, MAX_FIELD_LENGTH)
        : osNameVersion,
    browserNameVersion:
      browserNameVersion.length > MAX_FIELD_LENGTH
        ? browserNameVersion.slice(0, MAX_FIELD_LENGTH)
        : browserNameVersion,
    userAgent: ua,
  };
}

/**
 * Server-side sanitizer combining request headers and optional browser-reported metadata.
 * Never records IP addresses or sensitive headers.
 */
export function buildSanitizedDeviceMetadata(params: {
  submittedAt: string;
  userAgentHeader?: string | null;
  refererHeader?: string | null;
  clientMetadata?: AnonymousNoteClientMetadata | null;
}): AnonymousNoteDeviceMetadata {
  const ua = parseUserAgentDetails(params.userAgentHeader);
  const client = params.clientMetadata && typeof params.clientMetadata === "object"
    ? params.clientMetadata
    : null;

  const referrerFromClient = client?.referrerDomain
    ? extractReferrerDomain(client.referrerDomain)
    : NOT_AVAILABLE_LABEL;
  const referrerDomain =
    referrerFromClient !== NOT_AVAILABLE_LABEL
      ? referrerFromClient
      : extractReferrerDomain(params.refererHeader);

  return {
    submittedAt: params.submittedAt,
    deviceCategory: ua.deviceCategory,
    osNameVersion: ua.osNameVersion,
    browserNameVersion: ua.browserNameVersion,
    userAgent: ua.userAgent,
    screenDimensions:
      normalizeDimensionString(client?.screenDimensions) ?? NOT_AVAILABLE_LABEL,
    viewportDimensions:
      normalizeDimensionString(client?.viewportDimensions) ?? NOT_AVAILABLE_LABEL,
    language: normalizeLanguage(client?.language) ?? NOT_AVAILABLE_LABEL,
    timeZone: normalizeTimeZone(client?.timeZone) ?? NOT_AVAILABLE_LABEL,
    touchSupport: normalizeTouchSupport(client?.touchSupport),
    referrerDomain,
    reportedByBrowser: true,
  };
}

/**
 * Collects strictly permitted, non-invasive technical metadata reported by the browser.
 * Never requests permissions, hardware IDs, location, contacts, camera, or microphone.
 */
export function collectBrowserDeviceMetadata(): AnonymousNoteClientMetadata {
  if (typeof window === "undefined") {
    return {};
  }

  const out: AnonymousNoteClientMetadata = {};

  try {
    if (
      window.screen &&
      Number.isFinite(window.screen.width) &&
      Number.isFinite(window.screen.height) &&
      window.screen.width > 0 &&
      window.screen.height > 0
    ) {
      out.screenDimensions = `${Math.round(window.screen.width)} x ${Math.round(window.screen.height)}`;
    }
  } catch {
    // Ignore unavailable screen API
  }

  try {
    if (
      Number.isFinite(window.innerWidth) &&
      Number.isFinite(window.innerHeight) &&
      window.innerWidth > 0 &&
      window.innerHeight > 0
    ) {
      out.viewportDimensions = `${Math.round(window.innerWidth)} x ${Math.round(window.innerHeight)}`;
    }
  } catch {
    // Ignore unavailable viewport API
  }

  try {
    if (typeof navigator !== "undefined" && navigator.language) {
      out.language = navigator.language;
    }
  } catch {
    // Ignore
  }

  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz) {
      out.timeZone = tz;
    }
  } catch {
    // Ignore
  }

  try {
    const hasTouch =
      "ontouchstart" in window ||
      (typeof navigator !== "undefined" &&
        typeof navigator.maxTouchPoints === "number" &&
        navigator.maxTouchPoints > 0);
    out.touchSupport = hasTouch;
  } catch {
    // Ignore
  }

  try {
    if (typeof document !== "undefined" && document.referrer) {
      const refHost = extractReferrerDomain(document.referrer);
      if (refHost !== NOT_AVAILABLE_LABEL) {
        out.referrerDomain = refHost;
      }
    }
  } catch {
    // Ignore
  }

  return out;
}
