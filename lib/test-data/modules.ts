export type TestDataModuleId =
  | "profiles"
  | "seekers"
  | "settings";

export interface TestDataModuleDescriptor {
  id: TestDataModuleId;
  title: string;
  shortLabel: string;
  description: string;
  moduleRoute: string;
  testRoute: string;
  collections: string[];
  scenarios: string[];
}

export const TEST_DATA_MODULES: Record<TestDataModuleId, TestDataModuleDescriptor> = {
  profiles: {
    id: "profiles",
    title: "Candidate Profiles",
    shortLabel: "Candidate Profiles",
    description:
      "Populates the profiles collection across all valid moderation statuses (NOT_VERIFIED, VERIFIED, IGNORED), creation sources (ADMIN, MATCH_SEEKER), sparse and full 5-section details, and audit history.",
    moduleRoute: "/unitadmin?tab=profiles",
    testRoute: "/unitadmin/test?module=profiles",
    collections: ["profiles"],
    scenarios: [
      "VERIFIED seeker-created populated profile with contact details (stripped on Public Feed)",
      "VERIFIED admin-created populated profile with Added by Admin & Verified by Admin tags",
      "NOT_VERIFIED seeker-created populated profile ready for moderation",
      "NOT_VERIFIED admin-created sparse profile (name-only minimal details)",
      "IGNORED profile with multi-step moderation audit trail",
    ],
  },
  seekers: {
    id: "seekers",
    title: "Seeker Profiles",
    shortLabel: "Seeker Profiles",
    description:
      "Populates the seekers collection with Bride & Groom records across sparse initial biodata and populated 5-section biodata ready for /editBioData.",
    moduleRoute: "/unitadmin?tab=seekers",
    testRoute: "/unitadmin/test?module=seekers",
    collections: ["seekers"],
    scenarios: [
      "VERIFIED admin-created Bride profile with populated 5-section biodata and unlinked ownerEmail",
      "NOT_VERIFIED seeker-owned Groom profile with populated 5-section biodata",
      "NOT_VERIFIED seeker-owned Bride profile with sparse initial biodata",
      "IGNORED admin-created Groom profile with sparse biodata and moderation audit entry",
    ],
  },
  settings: {
    id: "settings",
    title: "UnitAdmin Settings (Unit Config)",
    shortLabel: "UnitAdmin Settings",
    description:
      "Seeds unit configuration in app_config/vastalliance_config with a synthetic UnitAdmin contact phone number and valid Bride/Groom selection preview PNG assets while preserving any user-customized settings and displayName.",
    moduleRoute: "/editunit",
    testRoute: "/unitadmin/test?module=settings",
    collections: ["app_config"],
    scenarios: [
      "Synthetic UnitAdmin Contact Phone Number (+91 90000 12345) when unset",
      "Synthetic Bride & Groom selection preview PNG assets served via /api/config/image when unset",
      "Preserves managed unit displayName and never overwrites custom user settings",
    ],
  },
};

export const TEST_DATA_MODULE_ORDER: TestDataModuleId[] = [
  "profiles",
  "seekers",
  "settings",
];

export const DASHBOARD_TEST_DATA_MODULES: TestDataModuleId[] = [
  "profiles",
  "seekers",
];

export function isValidTestDataModuleId(value: string | null | undefined): value is TestDataModuleId {
  return Boolean(value && Object.prototype.hasOwnProperty.call(TEST_DATA_MODULES, value));
}
