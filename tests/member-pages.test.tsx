import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { MatchesClient } from "@/components/seeker/MatchesClient";
import { MyProfilesClient } from "@/components/seeker/MyProfilesClient";
import { MemberHome } from "@/components/unit/MemberHome";
import { getAge, listKeyFacts } from "@/lib/seeker/key-facts";
import { MATCH_TABS } from "@/lib/seeker/match-tabs";
import { unitPaths } from "@/lib/vmv/unit-paths";
import type {
  AllianceViewerDto,
  CandidateProfileCardDto,
  MatchesResponseDto,
  MatchSectionTab,
} from "@/types/alliance";

vi.mock("next/navigation", () => ({
  usePathname: () => "/alpha",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

const row = (label: string, value: string) => ({ id: label, label, value });
const makeProfile = (changes: Partial<CandidateProfileCardDto> = {}): CandidateProfileCardDto => ({
  profileId: "ASHA1998",
  profileType: "BRIDE",
  candidateIdentity: "Bride",
  fullName: "Asha Rao",
  dateOfBirth: "1998-04",
  birthYearMonthDisplay: "1998-Apr",
  birthYearMonthKey: "1998-04",
  status: "VERIFIED",
  photos: [],
  candidateDetails: [],
  employment: [],
  education: [],
  familyDetails: [],
  contactDetails: [],
  contactDetailsVisible: false,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  ...changes,
});
const counts = { open: 4, received: 1, contacted: 0, sent: 0, saved: 2, hidden: 0 };
const paths = unitPaths("alpha");
const unit = { slug: "alpha", displayName: "Alpha Bureau" };

describe("The few things a card says about a candidate", () => {
  it("counts full years, and stays silent without a birth month", () => {
    const now = new Date("2026-12-30T12:00:00Z");
    expect(getAge("1998-12", now)).toBe(28);
    expect(getAge("1999-01", now)).toBe(27);
    for (const unknown of ["", "1998", "soon"]) expect(getAge(unknown, now)).toBeNull();
  });

  it("takes work, studies, place and background from wherever a family wrote them", () => {
    const structured = makeProfile({
      employment: [{ id: "e1", designation: "Architect", employer: "Studio Veda", location: "Pune" }],
      education: [{ id: "d1", qualification: "B.Arch", specialization: "" }],
      candidateDetails: [row("Height", "5 ft 4 in"), row("Religion/Caste", "Hindu / Deshastha")],
    });
    expect(listKeyFacts(structured).map((fact) => fact.text)).toEqual([
      "Architect, Studio Veda",
      "B.Arch",
      "Pune",
      "5 ft 4 in · Hindu / Deshastha",
    ]);
    const typed = makeProfile({
      candidateDetails: [
        row("Occupation", "Doctor"),
        row("Native Place", "Guntur"),
        row("Current City", "Hyderabad"),
      ],
    });
    expect(listKeyFacts(typed)).toEqual([
      { kind: "job", text: "Doctor" },
      { kind: "place", text: "Hyderabad" },
    ]);
    expect(listKeyFacts(makeProfile())).toEqual([]);
  });
});

describe("What members see", () => {
  const renderHome = (changes: Partial<Parameters<typeof MemberHome>[0]> = {}) =>
    renderToStaticMarkup(
      <MemberHome
        unit={unit}
        paths={paths}
        memberName="Lakshmi Rao"
        profiles={[]}
        directoryProfile={null}
        counts={Promise.resolve(counts)}
        {...changes}
      />
    );

  it("greets a member and leads to matches and to their profiles", () => {
    const html = renderHome({ profiles: [makeProfile({ isPrimary: true })] });
    for (const text of [
      "Namaste, Lakshmi",
      "Welcome to Alpha Bureau",
      "See matches",
      `href="${paths.matches}?tab=received"`,
      `href="${paths.myProfile}"`,
      `href="${paths.editBioData("ASHA1998")}"`,
      "Add a photo",
    ]) {
      expect(html).toContain(text);
    }
  });

  it("helps a new member to a first profile", () => {
    const html = renderHome({ memberName: null });
    expect(html).toContain("Add your first profile");
    expect(html).not.toContain("See matches");
  });

  const renderMatches = (
    tab: MatchSectionTab,
    changes: Partial<MatchesResponseDto> = {}
  ) =>
    renderToStaticMarkup(
      <MatchesClient
        unitSlug="alpha"
        unitDisplayName="Alpha Bureau"
        initialData={{
          tab,
          primaryProfile: makeProfile(),
          allOwnProfilesCount: 1,
          defaultFilter: { mode: "all" },
          appliedFilter: { mode: "all" },
          items: [],
          totalItems: 0,
          counts,
          ...changes,
        }}
      />
    );

  it("says for every empty section what belongs there, and how to undo a filter", () => {
    for (const tab of MATCH_TABS) {
      expect(renderMatches(tab)).toContain(`data-testid="matches-empty-${tab}"`);
    }
    const filtered = renderMatches("open", {
      appliedFilter: { mode: "range", startYearMonth: "1990-01", endYearMonth: "1995-01" },
    });
    expect(filtered).toContain('data-testid="matches-empty-filtered"');
    expect(filtered).toContain("Show All");
  });

  it("puts the key facts on a card, and says when a profile is saved", () => {
    const html = renderMatches("open", {
      items: [
        {
          profile: makeProfile({ candidateDetails: [row("Current City", "Hyderabad")] }),
          alliance: { mySaved: true, interestState: "NONE" } as AllianceViewerDto,
        },
      ],
      totalItems: 1,
    });
    expect(html).toContain('data-testid="profile-key-facts"');
    expect(html).toContain("Hyderabad");
    expect(html).toContain('aria-label="Remove from Saved"');
  });

  it("explains the primary profile only to somebody with a choice", () => {
    const render = (profiles: CandidateProfileCardDto[]) =>
      renderToStaticMarkup(
        <MyProfilesClient
          unitSlug="alpha"
          unitDisplayName="Alpha Bureau"
          initialProfiles={profiles}
          initialPrimaryProfileId="ASHA1998"
        />
      );
    const other = makeProfile({ profileId: "RAVI1996", fullName: "Ravi Rao" });
    expect(render([makeProfile()])).not.toContain("primary-matching-context");
    const both = render([makeProfile(), other]);
    expect(both).toContain("primary-matching-context");
    expect(both).toContain("set-primary-btn-RAVI1996");
    expect(both).not.toContain("set-primary-btn-ASHA1998");
  });
});
