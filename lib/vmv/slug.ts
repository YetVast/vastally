export const DEFAULT_LEGACY_UNIT_ID = "vastalliance" as const;
export const DEFAULT_LEGACY_UNIT_SLUG = "vastalliance" as const;

export const RESERVED_UNIT_SLUGS = new Set([
  "api",
  "admin",
  "admindahsboard",
  "admindashboard",
  "vmv",
  "vmv-admin",
  "vmvadmin",
  "apply",
  "auth",
  "login",
  "logout",
  "signin",
  "signout",
  "feed",
  "matches",
  "profile",
  "addprofile",
  "editbiodata",
  "settings",
  "onboarding",
  "units",
  "unit",
  "unit-admin",
  "unitadmin",
  "editunit",
  "yetvastauth",
  "seeker",
  "seekers",
  "assets",
  "static",
  "public",
  "_next",
  "favicon.ico",
  "robots.txt",
  "sitemap.xml",
  "health",
]);

const UNIT_SLUG_REGEX = /^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])?$/;

export function normalizeUnitSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function validateUnitSlug(
  raw: string,
  options?: { allowLegacyDefaultSlug?: boolean }
): { valid: boolean; slug: string; error?: string } {
  const normalized = normalizeUnitSlug(raw);
  if (!normalized) {
    return { valid: false, slug: "", error: "Unit slug is required." };
  }
  if (normalized.length < 3 || normalized.length > 48) {
    return {
      valid: false,
      slug: normalized,
      error: "Unit slug must be between 3 and 48 characters.",
    };
  }
  if (!UNIT_SLUG_REGEX.test(normalized)) {
    return {
      valid: false,
      slug: normalized,
      error: "Unit slug may only contain lowercase letters, numbers, and hyphens.",
    };
  }
  const isUnavailable =
    RESERVED_UNIT_SLUGS.has(normalized) ||
    (normalized === DEFAULT_LEGACY_UNIT_SLUG && !options?.allowLegacyDefaultSlug);
  if (isUnavailable) {
    return {
      valid: false,
      slug: normalized,
      error: `The slug "${normalized}" is reserved by the platform and cannot be allocated.`,
    };
  }
  return { valid: true, slug: normalized };
}

export function isValidHexColor(value: string | undefined): boolean {
  if (!value) return false;
  return /^#[0-9a-fA-F]{6}$/.test(value.trim());
}
