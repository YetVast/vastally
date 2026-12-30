import fs from "fs";
import path from "path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AddProfileForm } from "@/components/add-profile/AddProfileForm";
import { AddProfileModal, type AddProfileModalStep } from "@/components/add-profile/AddProfileModal";
import { SquareFileUploader } from "@/components/biodata/SquareFileUploader";
import { BiodataReviewEditor } from "@/components/document/BiodataReviewEditor";
import { ManageShareLinksModal } from "@/components/seeker/ManageShareLinksModal";
import { SelectShareItemsModal } from "@/components/seeker/SelectShareItemsModal";
import { SeekerProfileView } from "@/components/seeker/SeekerProfileView";
import { Switch } from "@/components/ui/Switch";
import { parseBiodata } from "@/lib/document-processing/parsing/biodataParser";
import type { CandidateProfileCardDto } from "@/types/alliance";
import type { ProfileShareLinkSummaryDto } from "@/types/profile-share";
import type { SeekerUploadedFileDto } from "@/types/seeker";

(globalThis as unknown as { React: typeof React }).React = React;

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/alpha",
  useSearchParams: () => new URLSearchParams(),
}));

const nothing = () => {};
const html = renderToStaticMarkup;
const count = (text: string, part: string | RegExp) =>
  text.match(new RegExp(part, "g"))?.length ?? 0;

const profile = {
  profileId: "RIYAP1995Apr120830A",
  fullName: "Riya Patel",
  profileType: "BRIDE",
  candidateIdentity: "Bride",
  birthYearMonthDisplay: "1995-Apr",
  birthYearMonthKey: "1995-04",
  status: "VERIFIED",
  visibility: "PUBLIC",
  photos: [
    { fileId: "p1", originalFileName: "one.jpg", previewUrl: "/one" },
    { fileId: "p2", originalFileName: "two.jpg", previewUrl: "/two" },
  ],
  candidateDetails: [
    { id: "h", key: "candidate:h", label: "Height", value: "5 ft 4 in" },
    { id: "r", key: "candidate:r", label: "Religion", value: "Hindu" },
  ],
  employment: [],
  education: [],
  familyDetails: [{ id: "f", key: "family:f", label: "Father", value: "Suresh Patel" }],
  contactDetails: [],
} as unknown as CandidateProfileCardDto;

describe("the profile window", () => {
  const view = (variant: "card" | "modal") =>
    html(<SeekerProfileView profile={profile} variant={variant} />);

  it("shows the details at once, and names the person in its heading", () => {
    const opened = view("modal");
    expect(opened).toMatch(/<h2[^>]*>[\s\S]*?Riya Patel/);
    for (const text of ["Height", "5 ft 4 in", "Father", "Suresh Patel"]) {
      expect(opened).toContain(text);
    }
  });

  it("keeps the family and the other rows off the card", () => {
    expect(view("card")).toContain("Riya Patel");
    expect(view("card")).not.toContain("Suresh Patel");
  });
});

describe("adding a profile", () => {
  const modal = (initialStep: AddProfileModalStep) =>
    html(
      <AddProfileModal
        open
        unitSlug="alpha"
        initialStep={initialStep}
        onClose={nothing}
        onSelectManual={nothing}
      />
    );

  it("shows how far somebody is only where there are steps to take", () => {
    for (const step of ["root", "single", "bulk"] as const) {
      expect(modal(step)).not.toContain('data-testid="add-profile-progress"');
    }
    for (const step of ["paste", "single-file"] as const) {
      const text = modal(step);
      expect(text).toContain('data-testid="add-profile-progress"');
      expect(count(text, 'aria-current="step"')).toBe(1);
      // Nothing can be sent before the type is chosen.
      expect(text).toMatch(/<button[^>]* disabled=""[^>]*>[^<]*(Extract &amp; )?Continue/);
    }
  });

  it("offers a way back from every step but the first", () => {
    const back = 'data-testid="add-profile-modal-back"';
    expect(modal("root")).not.toContain(back);
    for (const step of ["single", "paste", "single-file", "bulk"] as const) {
      expect(modal(step)).toContain(back);
    }
  });

  it("tells a member in whose name a profile is made, without an account number", () => {
    const member = {
      yvUserId: "yv_0042",
      role: "SEEKER" as const,
      displayName: "Riya Patel",
      email: "riya@example.test",
      emailVerified: true,
      provider: "google" as const,
      authenticatedAt: "2026-12-30T00:00:00.000Z",
      sessionId: "s1",
    };
    const form = html(
      <AddProfileForm
        currentUser={member}
        unitSlug="alpha"
        initialProfileType="BRIDE"
        onBack={nothing}
      />
    );
    expect(form).toContain("This profile will belong to your account, Riya Patel (riya@example.test).");
    expect(form).not.toContain("yv_0042");
    expect(form).toContain('data-testid="add-profile-modal-back"');
  });
});

describe("editing a profile", () => {
  const editor = (text: string) =>
    html(
      <BiodataReviewEditor
        initialBiodata={parseBiodata(text)}
        profileType="GROOM"
        onProfileTypeChange={nothing}
        initialDateOfBirth="1994-02-02"
        initialTimeOfBirth=""
        isSubmitting={false}
        submitLabel="Save Bio-Data"
        onSubmit={nothing}
      />
    );

  it("gives a long text room to be read, and a short one a single line", () => {
    const about = "Enjoys classical music, long walks and cooking for the whole family";
    const text = editor(`Name: Arjun Rao\nHeight: 5 ft 9 in\nHobbies: ${about}`);
    expect(text).toMatch(new RegExp(`<textarea[^>]*aria-label="Hobbies"[^>]*>${about}</textarea>`));
    expect(text).toMatch(/<input[^>]*aria-label="Height"/);
  });

  it("does not speak of unsaved changes before there are any", () => {
    expect(editor("Name: Arjun Rao")).not.toContain("not saved yet");
    expect(editor("Height: 5 ft 9 in")).toContain("Add the name first.");
  });

  it("has every field of the first section labelled", () => {
    const text = editor("Name: Arjun Rao");
    for (const id of ["candidate-name-input", "profile-type-select"]) {
      expect(text).toContain(`for="${id}"`);
    }
    for (const label of ["Date of Birth", "Time of Birth, if known"]) expect(text).toContain(label);
  });
});

describe("photos and files of a profile", () => {
  const file = (fileIndex: number, originalFileName: string, mimeType: string) =>
    ({
      fileId: `f${fileIndex}`,
      fileIndex,
      originalFileName,
      mimeType,
      fileSize: 1024,
      previewUrl: `/f${fileIndex}`,
    }) as SeekerUploadedFileDto;
  const uploader = (files: SeekerUploadedFileDto[], maxFiles = 7) =>
    html(
      <SquareFileUploader
        files={files}
        uploadCount={files.length}
        maxFiles={maxFiles}
        totalBytes={2048}
        isUploading={false}
        onFilesSelected={nothing}
        onDeleteFile={async () => {}}
      />
    );

  it("shows a picture of each photo, and lets every file be opened and deleted", () => {
    const text = uploader([file(1, "me.jpg", "image/jpeg"), file(2, "bio.pdf", "application/pdf")]);
    expect(count(text, "<img")).toBe(1);
    for (const name of ["me.jpg", "bio.pdf"]) {
      expect(text).toContain(`aria-label="Preview ${name}"`);
      expect(text).toContain(`aria-label="Delete ${name}"`);
    }
    expect(text).toContain("Add more");
    expect(text).toContain("2 / 7 files");
  });

  it("takes no more files once it is full", () => {
    const box = /<button[^>]*disabled=""[^>]*data-testid="square-upload-box"/;
    expect(uploader([file(1, "me.jpg", "image/jpeg")], 1)).toMatch(box);
    expect(uploader([])).not.toMatch(box);
  });
});

describe("sharing a profile", () => {
  it("ticks what was chosen before, and counts it", () => {
    const text = html(
      <SelectShareItemsModal
        profile={profile}
        initialSelection={{
          details: [{ key: "candidate:h", label: "Height", value: "5 ft 4 in" }] as never,
          photoFileIds: ["p2"],
        }}
        onCancel={nothing}
        onApply={nothing}
      />
    );
    expect(text).toContain("2 items selected");
    expect(text).toMatch(/<input[^>]*aria-label="Select photo 2: two.jpg"[^>]*checked=""/);
    expect(text).not.toMatch(/<input[^>]*aria-label="Select photo 1: one.jpg"[^>]*checked=""/);
  });

  it("says in plain words who can open each link, and offers to stop all only if there are more", () => {
    const link = (shareId: string, scope: ProfileShareLinkSummaryDto["scope"]) =>
      ({
        shareId,
        scope,
        status: "ACTIVE",
        createdAt: "2026-12-30T00:00:00.000Z",
        expiresAt: null,
        selectedItemCount: 1,
        submissionCount: 2,
        lastUsedAt: null,
      }) as ProfileShareLinkSummaryDto;
    const list = (links: ProfileShareLinkSummaryDto[]) =>
      html(
        <ManageShareLinksModal
          links={links}
          onRevoke={async () => {}}
          onRevoked={nothing}
          onClose={nothing}
          testId="share"
        />
      );
    const signIn = link("a", "VIEW_SELECTED_PROFILE");
    const anyone = link("b", "PUBLIC_NOTE_SUBMISSION" as ProfileShareLinkSummaryDto["scope"]);
    const both = list([signIn, anyone]);
    for (const text of [
      "For people who sign in",
      "For anyone, with notes",
      "Shows 1 item, 2 notes received",
      "Works until you revoke it",
      "Revoke All",
    ]) {
      expect(both).toContain(text);
    }
    expect(list([signIn])).not.toContain("Revoke All");
    expect(list([])).toContain("No links");
  });
});

describe("shared parts", () => {
  it("has a switch that screen readers know as one", () => {
    const text = html(<Switch label="Notes" hint="Off" isOn onChange={nothing} testId="s" />);
    expect(text).toMatch(/^<label[^>]*>[\s\S]*Notes[\s\S]*<input type="checkbox" role="switch"[^>]*checked=""/);
  });

  it("lets the class that a screen passes in win over the shared look, in every build", () => {
    for (const file of ["components/seeker/DefaultProfileImage", "components/ui/Modal"]) {
      const css = fs.readFileSync(path.resolve(`${file}.module.css`), "utf-8");
      expect(css).toMatch(/@layer controls \{\s*\.frame \{/);
    }
  });

  it("never lets a message cover the buttons of an open window on a phone", () => {
    const css = fs.readFileSync(path.resolve("components/ui/NotificationToast.module.css"), "utf-8");
    expect(css).toMatch(/:has\(\[aria-modal="true"\]\) \.toast \{\s*top:[^}]*bottom: auto;/);
  });
});
