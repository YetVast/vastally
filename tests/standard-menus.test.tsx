import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Navbar } from "@/components/layout/Navbar";
import type { CanonicalVastRole } from "@/types/user";
import nextConfig from "../next.config.js";
import { makeUser } from "./helpers/fixtures";

const address = { pathname: "/" };
vi.mock("next/navigation", () => ({
  usePathname: () => address.pathname,
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

const ALPHA = { unitId: "unit_alpha", slug: "alpha", displayName: "Alpha Bureau" };
const BETA = { unitId: "unit_beta", slug: "beta", displayName: "Beta Bureau" };
const PAGES = [
  "/",
  "/alpha",
  "/alpha/addprofile",
  "/alpha/settings",
  "/beta",
  "/unitadmin",
  "/vmv-admin",
  "/vmv-admin/editunit",
  "/vmv-admin/editunit/unit_alpha",
  "/yetvastauth",
];

/** The options of the menu, and the one that is marked as the open page. */
function menuOn(pathname: string, role: CanonicalVastRole | null) {
  address.pathname = pathname;
  const html = renderToStaticMarkup(
    <Navbar
      user={role && makeUser("yv_somebody", { role })}
      platformRole={role}
      assignedUnits={role === "UNIT_ADMIN" ? [ALPHA] : []}
      activeUnits={[ALPHA, BETA]}
      memberUnitSlug={role === "SEEKER" ? "alpha" : undefined}
    />
  );
  const nav = html.match(/<nav.*?<\/nav>/s)?.[0] ?? "";
  const links = [...nav.matchAll(/<a([^>]*)>(.*?)<\/a>/gs)].map(([, attributes, content]) => ({
    text: content!.replace(/<[^>]+>/g, "").trim(),
    href: attributes!.match(/href="([^"]*)"/)![1],
    isOpen: attributes!.includes('aria-current="page"'),
  }));
  return {
    options: links.map(({ text, href }) => `${text}: ${href}`),
    open: links.filter(({ isOpen }) => isOpen).map(({ text }) => text),
  };
}

describe("The menu", () => {
  it.each([
    ["VMV_ADMIN", ["Units: /vmv-admin", "Add Unit: /vmv-admin/editunit"]],
    [
      "UNIT_ADMIN",
      [
        "Unit Dashboard: /alpha",
        "Add Profile: /alpha/addprofile",
        "Unit Settings: /alpha/settings",
      ],
    ],
    [null, []],
  ] as const)("is the same on every page for %s", (role, options) => {
    for (const page of PAGES) expect(menuOn(page, role).options, page).toEqual(options);
  });

  it("offers members the sections of the Matches page, wherever they are", () => {
    for (const page of ["/", "/alpha", "/alpha/profile", "/alpha/settings", "/yetvastauth"]) {
      expect(menuOn(page, "SEEKER").options, page).toEqual([
        "Matches: /alpha/matches?tab=open",
        "Contacted: /alpha/matches?tab=contacted",
        "Saved: /alpha/matches?tab=saved",
        "Hidden Profiles: /alpha/matches?tab=hidden",
      ]);
    }
  });

  it("marks one option as open, and none on pages that belong to no option", () => {
    expect(menuOn("/vmv-admin", "VMV_ADMIN").open).toEqual(["Units"]);
    expect(menuOn("/vmv-admin/editunit", "VMV_ADMIN").open).toEqual(["Add Unit"]);
    expect(menuOn("/vmv-admin/editunit/unit_alpha", "VMV_ADMIN").open).toEqual(["Units"]);
    expect(menuOn("/alpha", "VMV_ADMIN").open).toEqual(["Units"]);
    expect(menuOn("/", "VMV_ADMIN").open).toEqual([]);
    expect(menuOn("/unitadmin", "UNIT_ADMIN").open).toEqual(["Unit Dashboard"]);
    expect(menuOn("/alpha/settings", "UNIT_ADMIN").open).toEqual(["Unit Settings"]);
    expect(menuOn("/alpha/matches", "SEEKER").open).toEqual(["Matches"]);
    expect(menuOn("/alpha/matches/saved", "SEEKER").open).toEqual(["Saved"]);
    expect(menuOn("/alpha/profile", "SEEKER").open).toEqual([]);
  });

  it("leads the addresses of the former public feed to the bureau", async () => {
    const redirects = await nextConfig.redirects!();
    expect(redirects).toContainEqual({
      source: "/:unit/feed",
      destination: "/:unit",
      permanent: false,
    });
    expect(redirects).toContainEqual({
      source: "/feed",
      destination: "/vastalliance",
      permanent: false,
    });
  });
});
