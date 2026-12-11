export type TestDataModuleId =
  | "profiles"
  | "seekers"
  | "submissions"
  | "seeker-submissions"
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
      "Populates the profiles collection across all valid moderation statuses (PENDING, VERIFIED, IGNORED), creation sources (ADMIN, MATCH_SEEKER), sparse and full 5-section details, and audit history.",
    moduleRoute: "/adminDahsboard?tab=profiles",
    testRoute: "/adminDahsboard/test?module=profiles",
    collections: ["profiles"],
    scenarios: [
      "VERIFIED seeker-created populated profile with contact details (stripped on Public Feed)",
      "VERIFIED admin-created populated profile with Added by Admin & Verified by Admin tags",
      "PENDING seeker-created populated profile ready for moderation",
      "PENDING admin-created sparse profile (name-only minimal details)",
      "IGNORED profile with multi-step moderation audit trail",
    ],
  },
  seekers: {
    id: "seekers",
    title: "Seeker Profiles",
    shortLabel: "Seeker Profiles",
    description:
      "Populates the seekers and seeker_name_index collections via atomic creation for Bride & Groom records across sparse initial biodata and populated 5-section biodata ready for /editBioData.",
    moduleRoute: "/adminDahsboard?tab=seekers",
    testRoute: "/adminDahsboard/test?module=seekers",
    collections: ["seekers", "seeker_name_index"],
    scenarios: [
      "VERIFIED admin-created Bride profile with populated 5-section biodata and unlinked ownerEmail",
      "PENDING seeker-owned Groom profile with populated 5-section biodata",
      "PENDING seeker-owned Bride profile with sparse initial biodata",
      "IGNORED admin-created Groom profile with sparse biodata and moderation audit entry",
    ],
  },
  submissions: {
    id: "submissions",
    title: "Document Submissions",
    shortLabel: "Document Submissions",
    description:
      "Populates document_submissions across all valid statuses (PENDING_REVIEW, APPROVED, REJECTED, DRAFT) along with linked admin notifications, user notifications, synthetic private PDF stub, and approved profile.",
    moduleRoute: "/adminDahsboard?tab=submissions",
    testRoute: "/adminDahsboard/test?module=submissions",
    collections: ["document_submissions", "profiles", "admin_notifications", "user_notifications"],
    scenarios: [
      "PENDING_REVIEW populated submission with private local PDF stub and unread admin notification",
      "APPROVED submission linked to a published VERIFIED profile and user approval notification",
      "REJECTED sparse submission with reviewer remarks and user rejection notification",
      "DRAFT sparse pre-upload submission",
    ],
  },
  "seeker-submissions": {
    id: "seeker-submissions",
    title: "Seeker Biodata",
    shortLabel: "Seeker Biodata",
    description:
      "Populates seeker_submissions for both Looking for Bride and Looking for Groom across PENDING_REVIEW, APPROVED, REJECTED, and DRAFT statuses with linked notifications and approved profile.",
    moduleRoute: "/adminDahsboard?tab=seeker-submissions",
    testRoute: "/adminDahsboard/test?module=seeker-submissions",
    collections: ["seeker_submissions", "profiles", "admin_notifications", "user_notifications"],
    scenarios: [
      "PENDING_REVIEW Looking for Bride submission (2 documents) with unread admin notification",
      "PENDING_REVIEW Looking for Groom submission (1 document) with unread admin notification",
      "APPROVED Looking for Bride submission linked to a VERIFIED profile and user notification",
      "REJECTED Looking for Groom submission with review remarks and user notification",
      "DRAFT sparse pre-upload submission (0 documents)",
    ],
  },
  settings: {
    id: "settings",
    title: "Admin Settings (VastAlliance Config)",
    shortLabel: "Admin Settings",
    description:
      "Seeds VastAlliance configuration in app_config/vastalliance_config with a synthetic admin contact phone number and valid Bride/Groom selection preview PNG assets while preserving any user-customized settings and displayName.",
    moduleRoute: "/admin/settings",
    testRoute: "/admin/settings/test",
    collections: ["app_config"],
    scenarios: [
      "Synthetic Admin Contact Phone Number (+91 90000 12345) when unset",
      "Synthetic Bride & Groom selection preview PNG assets served via /api/config/image when unset",
      "Preserves locked displayName ('VastAlliance') and never overwrites custom user settings",
    ],
  },
};

export const TEST_DATA_MODULE_ORDER: TestDataModuleId[] = [
  "profiles",
  "seekers",
  "submissions",
  "seeker-submissions",
  "settings",
];

export const DASHBOARD_TEST_DATA_MODULES: TestDataModuleId[] = [
  "profiles",
  "seekers",
  "submissions",
  "seeker-submissions",
];

export function isValidTestDataModuleId(value: string | null | undefined): value is TestDataModuleId {
  return Boolean(value && Object.prototype.hasOwnProperty.call(TEST_DATA_MODULES, value));
}
