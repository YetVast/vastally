import type {
  AnonymousNoteClientMetadata,
  AnonymousNoteDeviceMetadata,
} from "@/types/profile-share";

export const NOT_AVAILABLE_LABEL = "Not available" as const;

const MAX_USER_AGENT_LENGTH = 512;
const MAX_FIELD_LENGTH = 120;
const MAX_LANGUAGES_LENGTH = 200;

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

function normalizePixelRatio(raw: unknown): string | null {
  const num =
    typeof raw === "number"
      ? raw
      : typeof raw === "string"
        ? Number.parseFloat(raw.trim())
        : Number.NaN;
  if (!Number.isFinite(num) || num <= 0 || num > 10) return null;
  return `${Number(num.toFixed(2))}x`;
}

function normalizeLanguage(raw: unknown): string | null {
  const str = normalizeBoundedString(raw, 40);
  if (!str) return null;
  if (!/^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/.test(str)) return null;
  return str;
}

function normalizeLanguagesList(raw: unknown): string | null {
  const items: string[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw.slice(0, 12)) {
      const clean = normalizeLanguage(item);
      if (clean && !items.includes(clean)) items.push(clean);
    }
  } else if (typeof raw === "string") {
    for (const part of raw.split(",").slice(0, 12)) {
      const clean = normalizeLanguage(part);
      if (clean && !items.includes(clean)) items.push(clean);
    }
  }
  if (items.length === 0) return null;
  const joined = items.join(", ");
  return joined.length > MAX_LANGUAGES_LENGTH ? joined.slice(0, MAX_LANGUAGES_LENGTH) : joined;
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

function normalizeOrientation(raw: unknown): string | null {
  const str = normalizeBoundedString(raw, 48);
  if (!str) return null;
  const lower = str.toLowerCase();
  if (lower.includes("portrait")) return str.includes("(") ? str : `Portrait (${str})`;
  if (lower.includes("landscape")) return str.includes("(") ? str : `Landscape (${str})`;
  return null;
}

function normalizePointerType(raw: unknown): string | null {
  const str = normalizeBoundedString(raw, 40);
  if (!str) return null;
  const lower = str.toLowerCase();
  if (lower === "coarse" || lower.includes("coarse")) return "Coarse (touch)";
  if (lower === "fine" || lower.includes("fine")) return "Fine (mouse / trackpad)";
  if (lower === "none") return "None";
  return null;
}

function normalizeColorScheme(raw: unknown): string | null {
  const str = normalizeBoundedString(raw, 32);
  if (!str) return null;
  const lower = str.toLowerCase();
  if (lower === "dark") return "Dark";
  if (lower === "light") return "Light";
  if (lower === "no-preference" || lower === "no preference") return "No preference";
  return null;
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

function inferManufacturerFromModelOrUa(
  model: string | null,
  ua: string
): string | null {
  const candidate = `${model || ""} ${ua}`;
  if (/\b(iPhone|iPad|iPod|Macintosh)\b/i.test(candidate)) return "Apple";
  if (/\b(Pixel\s*\d*|Pixel\b)/i.test(candidate)) return "Google";
  if (/\b(SM-[A-Z0-9]+|GT-[A-Z0-9]+|Samsung)\b/i.test(candidate)) return "Samsung";
  if (/\b(OnePlus|CPH\d{4}|NE\d{4}|LE\d{4}|KB\d{4}|HD\d{4})\b/i.test(candidate)) return "OnePlus";
  if (/\b(Redmi|POCO|Mi\s+\d+|Xiaomi|M\d{4}[A-Z0-9]+)\b/i.test(candidate)) return "Xiaomi";
  if (/\b(moto\s+[a-z0-9]+|Motorola|XT\d{4})\b/i.test(candidate)) return "Motorola";
  if (/\b(RMX\d{4}|realme)\b/i.test(candidate)) return "Realme";
  if (/\b(vivo\s+[a-z0-9]+|V\d{4})\b/i.test(candidate)) return "vivo";
  if (/\b(OPPO|CPH\d{4})\b/i.test(candidate)) return "OPPO";
  if (/\b(Nokia)\b/i.test(candidate)) return "Nokia";
  if (/\b(HUAWEI|Honor)\b/i.test(candidate)) return "Huawei";
  if (/\b(Nothing\s+Phone|A06[35])\b/i.test(candidate)) return "Nothing";
  return null;
}

function parseDeviceModelFromUa(ua: string): string | null {
  if (/\biPhone\b/i.test(ua)) return "iPhone";
  if (/\biPad\b/i.test(ua)) return "iPad";
  if (/\biPod\b/i.test(ua)) return "iPod";
  const androidModel = ua.match(/Android\s+[\d.]+;\s*([^;)]+?)(?:\s+Build\/[^;)]+)?[;)]/i);
  if (androidModel) {
    const cleaned = normalizeBoundedString(androidModel[1], 64);
    if (cleaned && cleaned !== "K" && cleaned.toLowerCase() !== "wv" && cleaned.toLowerCase() !== "mobile") {
      return cleaned;
    }
  }
  return null;
}

export interface ParsedUserAgentDetails {
  deviceCategory: string;
  deviceManufacturer: string;
  deviceModel: string;
  osNameVersion: string;
  browserNameVersion: string;
  userAgent: string;
}

/**
 * Zero-dependency, bounded User-Agent parser extracting coarse device category,
 * reliable manufacturer/model when present, OS name/version, and browser name/version
 * without fingerprinting.
 */
export function parseUserAgentDetails(rawUserAgent?: string | null): ParsedUserAgentDetails {
  const ua = normalizeBoundedString(rawUserAgent, MAX_USER_AGENT_LENGTH);
  if (!ua) {
    return {
      deviceCategory: NOT_AVAILABLE_LABEL,
      deviceManufacturer: NOT_AVAILABLE_LABEL,
      deviceModel: NOT_AVAILABLE_LABEL,
      osNameVersion: NOT_AVAILABLE_LABEL,
      browserNameVersion: NOT_AVAILABLE_LABEL,
      userAgent: NOT_AVAILABLE_LABEL,
    };
  }

  const lower = ua.toLowerCase();

  let deviceCategory = "Desktop";
  if (/ipad|tablet|playbook|silk|(android(?!.*mobile))/i.test(ua)) {
    deviceCategory = "Tablet";
  } else if (
    /mobile|iphone|ipod|android.*mobile|blackberry|iemobile|opera mini|windows phone/i.test(ua)
  ) {
    deviceCategory = "Mobile";
  } else if (
    !/(windows|macintosh|mac os x|linux|cros|x11|firefox|chrome|safari|edg)/i.test(lower)
  ) {
    deviceCategory = NOT_AVAILABLE_LABEL;
  }

  const parsedModel = parseDeviceModelFromUa(ua);
  const parsedManufacturer = inferManufacturerFromModelOrUa(parsedModel, ua);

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
    deviceManufacturer: parsedManufacturer ?? NOT_AVAILABLE_LABEL,
    deviceModel: parsedModel ?? NOT_AVAILABLE_LABEL,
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
 * Server-side sanitizer combining request headers, server-observed IP (from trusted proxy
 * only), and optional non-invasive browser-reported metadata.
 * Never records MAC addresses, IMEI, serial numbers, or hardware UUIDs.
 */
export function buildSanitizedDeviceMetadata(params: {
  submittedAt: string;
  userAgentHeader?: string | null;
  refererHeader?: string | null;
  observedIpAddress?: string | null;
  ipSource?: "TRUSTED_PROXY" | "DIRECT_CONNECTION" | "UNAVAILABLE";
  clientMetadata?: AnonymousNoteClientMetadata | null;
}): AnonymousNoteDeviceMetadata {
  const ua = parseUserAgentDetails(params.userAgentHeader);
  const client =
    params.clientMetadata && typeof params.clientMetadata === "object"
      ? params.clientMetadata
      : null;

  const clientModel = normalizeBoundedString(client?.deviceModel, 64);
  const resolvedModel =
    clientModel && clientModel.toLowerCase() !== "unknown"
      ? clientModel
      : ua.deviceModel;
  const resolvedManufacturer =
    ua.deviceManufacturer !== NOT_AVAILABLE_LABEL
      ? ua.deviceManufacturer
      : inferManufacturerFromModelOrUa(
          resolvedModel !== NOT_AVAILABLE_LABEL ? resolvedModel : null,
          ua.userAgent
        ) ?? NOT_AVAILABLE_LABEL;

  const clientDeviceName = normalizeBoundedString(client?.deviceName, 64);
  const referrerFromClient = client?.referrerDomain
    ? extractReferrerDomain(client.referrerDomain)
    : NOT_AVAILABLE_LABEL;
  const referrerDomain =
    referrerFromClient !== NOT_AVAILABLE_LABEL
      ? referrerFromClient
      : extractReferrerDomain(params.refererHeader);

  const normalizedIp = normalizeBoundedString(params.observedIpAddress, 64);
  const hasIp = Boolean(normalizedIp && normalizedIp !== NOT_AVAILABLE_LABEL);

  return {
    submittedAt: params.submittedAt,
    deviceCategory: ua.deviceCategory,
    deviceManufacturer: resolvedManufacturer,
    deviceModel: resolvedModel,
    deviceName: clientDeviceName ?? NOT_AVAILABLE_LABEL,
    osNameVersion: ua.osNameVersion,
    screenDimensions:
      normalizeDimensionString(client?.screenDimensions) ?? NOT_AVAILABLE_LABEL,
    screenPixelRatio:
      normalizePixelRatio(client?.screenPixelRatio) ?? NOT_AVAILABLE_LABEL,
    orientation: normalizeOrientation(client?.orientation) ?? NOT_AVAILABLE_LABEL,
    touchSupport: normalizeTouchSupport(client?.touchSupport),
    pointerType: normalizePointerType(client?.pointerType) ?? NOT_AVAILABLE_LABEL,
    colorSchemePreference:
      normalizeColorScheme(client?.colorSchemePreference) ?? NOT_AVAILABLE_LABEL,
    browserNameVersion: ua.browserNameVersion,
    userAgent: ua.userAgent,
    viewportDimensions:
      normalizeDimensionString(client?.viewportDimensions) ?? NOT_AVAILABLE_LABEL,
    language: normalizeLanguage(client?.language) ?? NOT_AVAILABLE_LABEL,
    languages: normalizeLanguagesList(client?.languages) ?? NOT_AVAILABLE_LABEL,
    timeZone: normalizeTimeZone(client?.timeZone) ?? NOT_AVAILABLE_LABEL,
    platform: normalizeBoundedString(client?.platform, 64) ?? NOT_AVAILABLE_LABEL,
    referrerDomain,
    observedIpAddress: hasIp ? normalizedIp! : NOT_AVAILABLE_LABEL,
    ipSource: hasIp ? (params.ipSource ?? "TRUSTED_PROXY") : "UNAVAILABLE",
    reportedByBrowser: true,
  };
}

/**
 * Collects strictly permitted, non-invasive technical metadata reported by the browser.
 * Never requests permissions, hardware identifiers, MAC addresses, IMEI, serial numbers,
 * UUIDs, contacts, camera, microphone, or location.
 */
export async function collectBrowserDeviceMetadata(): Promise<AnonymousNoteClientMetadata> {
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
    if (window.screen?.orientation?.type) {
      out.orientation = window.screen.orientation.type;
    } else if (Number.isFinite(window.innerWidth) && Number.isFinite(window.innerHeight)) {
      out.orientation =
        window.innerHeight >= window.innerWidth ? "portrait-primary" : "landscape-primary";
    }
  } catch {
    // Ignore unavailable screen API
  }

  try {
    if (Number.isFinite(window.devicePixelRatio) && window.devicePixelRatio > 0) {
      out.screenPixelRatio = Number(window.devicePixelRatio.toFixed(2));
    }
  } catch {
    // Ignore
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
    // Ignore
  }

  try {
    if (typeof window.matchMedia === "function") {
      if (window.matchMedia("(pointer: coarse)").matches) {
        out.pointerType = "coarse";
      } else if (window.matchMedia("(pointer: fine)").matches) {
        out.pointerType = "fine";
      } else if (window.matchMedia("(pointer: none)").matches) {
        out.pointerType = "none";
      }

      if (window.matchMedia("(prefers-color-scheme: dark)").matches) {
        out.colorSchemePreference = "dark";
      } else if (window.matchMedia("(prefers-color-scheme: light)").matches) {
        out.colorSchemePreference = "light";
      } else {
        out.colorSchemePreference = "no-preference";
      }
    }
  } catch {
    // Ignore
  }

  try {
    if (typeof navigator !== "undefined") {
      if (navigator.language) {
        out.language = navigator.language;
      }
      if (Array.isArray(navigator.languages) && navigator.languages.length > 0) {
        out.languages = [...navigator.languages].slice(0, 12);
      }
      if (navigator.platform) {
        out.platform = navigator.platform;
      }
      const uaData = (
        navigator as Navigator & {
          userAgentData?: {
            platform?: string;
            getHighEntropyValues?: (
              hints: string[]
            ) => Promise<{ model?: string; platform?: string; platformVersion?: string }>;
          };
        }
      ).userAgentData;
      if (uaData?.platform) {
        out.platform = uaData.platform;
      }
      // Permission-free Chromium Client Hints (model / platform only when exposed)
      if (uaData && typeof uaData.getHighEntropyValues === "function") {
        try {
          const hints = await uaData.getHighEntropyValues(["model", "platform"]);
          if (hints.model && hints.model.trim()) {
            out.deviceModel = hints.model.trim();
          }
          if (hints.platform && hints.platform.trim()) {
            out.platform = hints.platform.trim();
          }
        } catch {
          // Ignore unavailable client hints
        }
      }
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
