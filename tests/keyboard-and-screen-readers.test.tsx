import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AccountMenu } from "@/components/layout/AccountMenu";
import { MatchesClient } from "@/components/seeker/MatchesClient";
import { MyProfilesClient } from "@/components/seeker/MyProfilesClient";
import { ProfileViewModal } from "@/components/seeker/ProfileViewModal";
import { SeekerProfileView } from "@/components/seeker/SeekerProfileView";
import { Modal } from "@/components/ui/Modal";
import { UnitWelcome } from "@/components/unit/UnitWelcome";
import { makeCard } from "./helpers/fixtures";

vi.mock("next/navigation", () => ({
  usePathname: () => "/alpha",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const html = renderToStaticMarkup;
const headings = (markup: string) => [...markup.matchAll(/<h([1-6])/g)].map(([, level]) => +level);

describe("for people who use the keyboard or a screen reader", () => {
  it("gives every member page one main heading, and leaves out no level below it", () => {
    const profile = makeCard({ fullName: "Asha Rao" });
    const matches = html(
      <MatchesClient
        unitSlug="alpha"
        unitDisplayName="Alpha Bureau"
        initialData={{
          tab: "open",
          primaryProfile: profile,
          allOwnProfilesCount: 1,
          defaultFilter: { mode: "all" },
          appliedFilter: { mode: "all" },
          items: [],
          totalItems: 0,
          counts: { open: 0, received: 0, contacted: 0, sent: 0, saved: 0, hidden: 0 },
        }}
      />
    );
    const own = html(
      <MyProfilesClient
        unitSlug="alpha"
        unitDisplayName="Alpha Bureau"
        initialProfiles={[profile]}
        initialPrimaryProfileId={profile.profileId}
      />
    );
    const welcome = html(
      <UnitWelcome unitDisplayName="Alpha Bureau" title="Welcome" returnTo="/alpha" showsJoining>
        A home for bio-data.
      </UnitWelcome>
    );
    for (const page of [matches, own, welcome]) {
      const levels = headings(page);
      expect(levels.filter((level) => level === 1)).toHaveLength(1);
      levels.forEach((level, index) => expect(level - (levels[index - 1] ?? 0)).toBeLessThan(2));
    }
  });

  it("lets every window take the keyboard", () => {
    const profile = makeCard({ fullName: "Asha Rao" });
    const windows = [
      html(
        <Modal title="A question" onClose={() => {}}>
          Text
        </Modal>
      ),
      html(<ProfileViewModal profile={profile} onClose={() => {}} />),
    ];
    for (const markup of windows) {
      expect(markup).toContain('role="dialog"');
      expect(markup).toContain('tabindex="-1"');
    }
    expect(html(<ProfileViewModal profile={null} onClose={() => {}} />)).toBe("");
  });

  it("reads aloud what can be seen on a control", () => {
    const card = html(
      <SeekerProfileView profile={makeCard({ fullName: "Asha Rao" })} onNameClick={() => {}} />
    );
    expect(card).toContain('aria-label="No photos added yet. Open profile view for Asha Rao"');

    const menu = html(
      <AccountMenu
        user={{ yvUserId: "u1", email: "asha@example.test", displayName: "Asha Rao" } as never}
        role="SEEKER"
        pathname="/alpha"
        memberPaths={null}
        onAddProfile={() => {}}
      />
    );
    expect(menu).toContain("Asha Rao, account menu");
  });

  it("names every page on the tab of the browser", () => {
    const pages = readdirSync("app", { recursive: true, encoding: "utf8" }).filter((file) =>
      /page\.tsx$/.test(file)
    );
    const unnamed = pages.filter((file) => {
      const source = readFileSync(join("app", file), "utf8");
      return !/export const metadata|generateMetadata/.test(source);
    });
    // The start page and the first page of a bureau carry the name that their layout gives them.
    expect(unnamed.map((file) => file.replaceAll("\\", "/")).sort()).toEqual([
      "[unitSlug]/page.tsx",
      "page.tsx",
    ]);
  });
});
