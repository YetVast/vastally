import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ShareLinkProfileClient, SharedProfileClient } from "@/components/seeker/SharedProfileClient";
import { UnitWelcome } from "@/components/unit/UnitWelcome";
import { renderSeekerErrorCard } from "@/lib/vmv/unit-page-shell";
import type { CandidateProfileCardDto } from "@/types/alliance";

vi.mock("next/navigation", () => ({
  usePathname: () => "/alpha/profile/ASHA1998",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  redirect: vi.fn(),
  notFound: vi.fn(),
}));

const profile = {
  birthYearMonthKey: "",
  profileId: "ASHA1998",
  fullName: "Asha Rao",
  candidateIdentity: "BRIDE",
  photos: [],
  candidateDetails: [],
  employment: [],
  familyDetails: [],
  education: [],
  contactDetails: [],
  contactDetailsVisible: false,
} as unknown as CandidateProfileCardDto;
const shareUnit = { unitSlug: "alpha", unitDisplayName: "Alpha Bureau" };

describe("What visitors see", () => {
  it("greets signed-out visitors of a bureau with one way in", () => {
    const html = renderToStaticMarkup(
      <UnitWelcome
        unitDisplayName="Vivaha Maha Vedika"
        title="Alpha Bureau"
        returnTo="/api/units/alpha/seeker/enter"
        errorMessage="Sign-in was cancelled."
        showsJoining
      >
        Trusted by families since 1987.
      </UnitWelcome>
    );
    for (const text of ["Alpha Bureau", "Trusted by families", "Sign-in was cancelled.", "Get approved"]) {
      expect(html).toContain(text);
    }
    expect(html.match(/<a /g)).toHaveLength(1);
    expect(html).toContain(
      `href="/api/auth/signin?returnTo=${encodeURIComponent("/api/units/alpha/seeker/enter")}"`
    );
  });

  it("shows waiting for approval as a normal step, and offers no useless second try", () => {
    const waiting = renderToStaticMarkup(renderSeekerErrorCard("SEEKER_PENDING_APPROVAL", "/again"));
    expect(waiting).toContain("Waiting for Approval");
    expect(waiting).not.toContain("/again");
    expect(renderToStaticMarkup(renderSeekerErrorCard("SOMETHING_NEW", "/again"))).toContain("/again");
  });

  it("shows a shared profile as a page that names the bureau", () => {
    const shared = renderToStaticMarkup(
      <ShareLinkProfileClient
        profile={profile}
        shareUnit={shareUnit}
        shareToken="token"
        allowNotes={false}
        hasSelectedContacts={false}
      />
    );
    expect(shared).toContain("Alpha Bureau");
    expect(shared).toContain("Asha Rao");
    // Somebody with only a link gets nothing to close, to share further or to go back to.
    for (const text of ['role="dialog"', "Close profile view", "profile-option-share-btn", "/alpha/matches"]) {
      expect(shared).not.toContain(text);
    }

    const forMember = renderToStaticMarkup(
      <SharedProfileClient
        initialProfile={profile}
        initialAlliance={null}
        viewerRole="SEEKER"
        isPrivateProfile={false}
        editHref={null}
        actorProfileId={null}
        returnHref="/alpha/matches?tab=open"
        returnLabel="Matches"
        shareUnit={shareUnit}
      />
    );
    expect(forMember).toContain('href="/alpha/matches?tab=open"');
    expect(forMember).toContain("profile-option-share-btn");
    expect(forMember).toContain("profile-option-contact-btn");
  });
});
