import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AdminDashboard } from "@/components/admin/AdminDashboard";
import { UnitEditorForm } from "@/components/vmv/UnitEditorForm";
import { shownPictureUrl } from "@/components/vmv/UnitPictureField";
import { UnitPreview } from "@/components/vmv/UnitPreview";
import { VmvUnitsListClient } from "@/components/vmv/VmvUnitsListClient";
import type { GitHubConnectionStatusDto } from "@/lib/github/github-storage-auth";
import { needsSetup, NEXT_UNIT_STATUSES, UNIT_STATUS_LABELS } from "@/lib/vmv/unit-status";
import type { UnifiedAdminProfileDto } from "@/services/admin-profiles.service";
import type { EmbeddedUnitAdminRecord, UnitRecord, UnitStatus } from "@/types/vmv";
import { makeCard, makeUnit } from "./helpers/fixtures";

(globalThis as unknown as { React: typeof React }).React = React;

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/alpha",
  useSearchParams: () => new URLSearchParams(),
}));

const html = renderToStaticMarkup;
const count = (text: string, part: string | RegExp) =>
  text.match(new RegExp(part, "g"))?.length ?? 0;
/** What somebody reads on the screen. */
const words = (markup: string) => markup.replace(/<[^>]+>/g, "\n");

const RAW_WORDS = /PENDING_SETUP|PROVISIONING|REVOKED|NOT_VERIFIED|\bACTIVE\b|SUSPENDED|ARCHIVED/;

const makeAdmin = (email: string, overrides: Partial<EmbeddedUnitAdminRecord> = {}) => ({
  yvUserId: null,
  email,
  displayName: email,
  status: "ACTIVE" as const,
  assignedAt: "2026-12-01T00:00:00.000Z",
  assignedByYvUserId: "usr_vmv",
  updatedAt: "2026-12-01T00:00:00.000Z",
  ...overrides,
});

describe("the dashboard of a bureau", () => {
  const profile = (
    profileName: string,
    overrides: Partial<UnifiedAdminProfileDto>
  ): UnifiedAdminProfileDto => ({
    profileId: `ID_${profileName}`,
    sourceCollection: "seekers",
    profileName,
    profileType: "Bride",
    dateOfBirthDisplay: "1997-Mar-14",
    ownerDisplay: "owner@example.test",
    createdByLabel: "Seeker",
    status: "NOT_VERIFIED",
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    cardDto: makeCard({ fullName: profileName }),
    ...overrides,
  });
  const dashboard = (props: Partial<React.ComponentProps<typeof AdminDashboard>> = {}) =>
    html(<AdminDashboard unitId="unit_a" unitSlug="alpha" unitDisplayName="Alpha" {...props} />);

  it("says how many people are waiting", () => {
    expect(dashboard()).toContain("Nobody is waiting for an answer.");
    expect(dashboard({ initialWaiting: { members: 1, contacts: 0 } })).toContain(
      "1 person is waiting for an answer."
    );
    expect(dashboard({ initialWaiting: { members: 2, contacts: 3 } })).toContain(
      "5 people are waiting for an answer."
    );
  });

  it("lists each profile once, with a status that can be changed where it stands", () => {
    const list = dashboard({
      initialProfiles: [
        profile("Riya", {}),
        profile("Arjun", { profileType: "Groom", createdByLabel: "UnitAdmin", status: "VERIFIED" }),
      ],
      initialStats: {
        totalProfiles: 12,
        pendingProfiles: 1,
        verifiedProfiles: 11,
        ignoredProfiles: 0,
      },
    });
    for (const name of ["Riya", "Arjun"]) {
      expect(count(list, `aria-label="View profile for ${name}"`)).toBe(1);
      expect(count(list, `aria-label="Status of ${name}"`)).toBe(1);
    }
    expect(words(list)).toMatch(/\bMember\b/);
    expect(words(list)).toMatch(/\bBureau\b/);
    expect(words(list)).not.toMatch(/\bSeeker\b|\bUnitAdmin\b/);
    expect(words(list)).not.toMatch(RAW_WORDS);
    // A second page is there, and the first one has nothing before it.
    expect(list).toMatch(/<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Previous/);
    expect(list).toMatch(/<button(?![^>]*disabled)[^>]*>Next/);
  });

  it("says what to do while there is no profile", () => {
    const empty = dashboard({ initialProfiles: [] });
    expect(empty).toContain("No Profiles Yet");
    expect(empty).not.toContain("<table");
    expect(empty).not.toContain("Previous");
  });
});

describe("the list of units", () => {
  const CONNECTED: GitHubConnectionStatusDto = {
    connected: true,
    centralStatusLabel: "Central Storage: Connected",
    repoName: "data",
    connectionStatus: "READY",
  };
  const list = (units: UnitRecord[]) =>
    html(<VmvUnitsListClient initialUnits={units} initialGitHubStatus={CONNECTED} />);

  it("describes units in plain words", () => {
    const page = list([
      makeUnit("alpha", { name: "Alpha", unitAdminEmails: ["a@example.test", "b@example.test"] }),
      makeUnit("beta", { name: "Beta", status: "SUSPENDED", unitAdminEmails: [] }),
    ]);
    for (const text of [
      "Active",
      "Suspended",
      "a@example.test",
      "and 1 more",
      "No administrator yet",
    ]) {
      expect(page).toContain(text);
    }
    expect(page).toContain('title="b@example.test"');
    expect(words(page)).not.toMatch(RAW_WORDS);
    // Only statuses that a unit has are offered as a filter.
    expect(page).not.toContain("Archived");
    expect(page).not.toContain("Finish Setup");
  });

  it("shows which unit is not set up yet, why, and how to finish it", () => {
    const page = list([
      makeUnit("gamma", {
        status: "PENDING_SETUP",
        dataStoreConfig: { provisioningStatus: "PROVISIONING_PENDING" },
        provisioningState: {
          stage: "STORAGE_FAILED",
          attempts: 1,
          updatedAt: "2026-12-01T00:00:00.000Z",
          lastError: "The storage did not answer.",
        },
      }),
    ]);
    expect(page).toContain("Waiting for Setup");
    expect(page).toContain("The storage did not answer.");
    expect(page).toContain("Finish Setup");
  });

  it("offers to finish the setup only where that opens the unit", () => {
    const dataStoreConfig = { provisioningStatus: "PROVISIONING_PENDING" as const };
    const waits = (status: UnitStatus) =>
      needsSetup(makeUnit("gamma", { status, dataStoreConfig }));
    expect(["PENDING_SETUP", "ACTIVE", "SUSPENDED"].every((s) => waits(s as UnitStatus))).toBe(
      true
    );
    expect(["REJECTED", "ARCHIVED"].some((s) => waits(s as UnitStatus))).toBe(false);
    expect(needsSetup(makeUnit("gamma"))).toBe(false);
  });

  it("explains what a unit is while there is none", () => {
    expect(list([])).toContain("Add the First Unit");
  });
});

describe("the settings of a unit", () => {
  const editor = (props: Partial<React.ComponentProps<typeof UnitEditorForm>> = {}) =>
    html(
      <UnitEditorForm
        mode="edit"
        actorRole="VMV_ADMIN"
        submitApiUrl="/api/vmv-admin/units/unit_a"
        initialUnit={makeUnit("alpha", {
          name: "Alpha",
          unitAdminEmails: ["lead@example.test"],
          unitAdmins: [
            makeAdmin("lead@example.test", { displayName: "Lead", yvUserId: "usr_lead" }),
            makeAdmin("new@example.test", { status: "SUSPENDED" }),
          ],
        })}
        {...props}
      />
    );

  it("lets a bureau change its own list of email addresses, and nothing about its status", () => {
    const page = editor({ actorRole: "UNIT_ADMIN" });
    expect(page).toContain("UnitAdmin Email Addresses");
    expect(page).toContain('value="lead@example.test"');
    // The last address has no button that removes it.
    expect(page).not.toContain('aria-label="Remove lead@example.test"');
    expect(page).not.toContain("Open or Close the Unit");
    expect(page).not.toContain("Suspend Unit");
  });

  it("gives the VMV admin one place for administrators", () => {
    const page = editor();
    expect(page).not.toContain("UnitAdmin Email Addresses");
    expect(count(page, "lead@example.test")).toBe(1);
    expect(page).toContain("Has not signed in yet");
    expect(count(page, />Edit</)).toBe(2);
    expect(count(page, />Suspend</)).toBe(1);
    expect(count(page, />Reactivate</)).toBe(1);
    expect(words(page.replace(/<details[\s\S]*<\/details>/, ""))).not.toMatch(RAW_WORDS);
  });

  it("offers only the steps that the status allows", () => {
    const steps: Record<UnitStatus, string> = {
      ACTIVE: "Reactivate Unit",
      PENDING_SETUP: "Reopen Unit",
      SUSPENDED: "Suspend Unit",
      REJECTED: "Reject Unit",
      ARCHIVED: "Archive Unit",
    };
    for (const status of Object.keys(NEXT_UNIT_STATUSES) as UnitStatus[]) {
      const page = editor({ initialUnit: makeUnit("alpha", { status }) });
      expect(page).toContain(UNIT_STATUS_LABELS[status]);
      for (const next of Object.keys(steps) as UnitStatus[]) {
        const label =
          status === "PENDING_SETUP" && next === "ACTIVE" ? "Activate Unit" : steps[next];
        expect(page.includes(`>${label}<`), `${status} to ${next}`).toBe(
          NEXT_UNIT_STATUSES[status].includes(next)
        );
      }
    }
  });

  it("has nothing to save before something was changed", () => {
    const saveButton = /<button type="submit"[^>]*>/;
    expect(editor().match(saveButton)![0]).toContain("disabled");
    const page = editor({ mode: "create", initialUnit: undefined });
    expect(page.match(saveButton)![0]).not.toContain("disabled");
    expect(page).toContain("Create Unit");
    expect(page).not.toContain("For support");
  });

  it("shows the picture that will be there after saving", () => {
    const upload = { dataUrl: "data:image/png;base64,AAAA", base64: "AAAA", mimeType: "image/png" };
    expect(shownPictureUrl({ action: "KEEP" })).toBeUndefined();
    expect(shownPictureUrl({ action: "KEEP", storedUrl: "/stored" })).toBe("/stored");
    expect(shownPictureUrl({ action: "UPLOAD", storedUrl: "/stored", upload })).toBe(
      upload.dataUrl
    );
    expect(shownPictureUrl({ action: "REMOVE", storedUrl: "/stored" })).toBeUndefined();

    const preview = html(
      <UnitPreview
        draft={{
          name: "Alpha",
          slug: "alpha",
          description: "Since 1990.",
          emails: ["lead@example.test"],
          phone: "",
          bride: { action: "KEEP", storedUrl: "/stored" },
          groom: { action: "KEEP" },
        }}
      />
    );
    for (const text of ["/alpha", "Since 1990.", "lead@example.test", "None", 'src="/stored"']) {
      expect(preview).toContain(text);
    }
  });
});
