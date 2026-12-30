import type { Metadata } from "next";
import { headers } from "next/headers";
import "@fontsource-variable/plus-jakarta-sans";
import "@/lib/tokens/tokens.css";
import "./globals.css";
import { Navbar, type NavbarUnitSummary } from "@/components/layout/Navbar";
import { PageFrame } from "@/components/layout/PageFrame";
import { LoadingOverlayProvider } from "@/components/ui/LoadingOverlay";
import { NotificationProvider } from "@/components/ui/NotificationToast";
import { PressRipple } from "@/components/ui/PressRipple";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { readSeekerContextCookie } from "@/lib/auth/seeker-context";
import { resolveUnitById } from "@/lib/vmv/unit-resolver";
import { vmvPlatformService } from "@/services/vmv-platform.service";

export const metadata: Metadata = {
  title: {
    default: "Vivaha Maha Vedika (VastMatchesVerse) — Yet Vast Solutions",
    template: "%s — Vivaha Maha Vedika",
  },
  description:
    "Vivaha Maha Vedika (VastMatchesVerse) — Unified multi-unit matrimony coordination and bio-data administration platform by Yet Vast Solutions",
};

function toNavbarUnit({ unitId, slug, displayName }: NavbarUnitSummary): NavbarUnitSummary {
  return { unitId, slug, displayName };
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [authResolved, publicUnits] = await Promise.all([
    resolveServerAuthContext().catch(() => ({
      context: null,
      unit: null,
      unitNotFound: false,
      sessionRevoked: false,
    })),
    vmvPlatformService.listPublicActiveUnits().catch(() => []),
  ]);

  const ctx = authResolved.context;
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const assignedUnits = (
    await Promise.all((ctx?.assignedUnitIds ?? []).map((id) => resolveUnitById(id).catch(() => null)))
  )
    .filter((unit) => unit !== null)
    .map(toNavbarUnit);
  const activeMembership = ctx ? (await readSeekerContextCookie(ctx.user)).payload : null;

  const themeBootScript = `try{var t=localStorage.getItem("vmv-theme");document.documentElement.setAttribute("data-theme",t==="dark"?"dark":"light");}catch(e){document.documentElement.setAttribute("data-theme","light");}`;

  return (
    <html lang="en" data-theme="light" suppressHydrationWarning>
      <head>
        <script
          nonce={nonce}
          // The browser hides the number from scripts, so it looks different there.
          suppressHydrationWarning
          dangerouslySetInnerHTML={{ __html: themeBootScript }}
        />
      </head>
      <body>
        <NotificationProvider>
          <LoadingOverlayProvider>
            <a href="#content" className="vmvSkipLink">
              Skip to the content
            </a>
            <Navbar
              user={ctx?.user ?? null}
              platformRole={ctx?.platformRole ?? null}
              assignedUnits={assignedUnits}
              activeUnits={publicUnits.map(toNavbarUnit)}
              memberUnitSlug={activeMembership?.unitSlug}
            />
            <PageFrame>{children}</PageFrame>
            <footer className="vmvFooter">
              &copy; 2026 Yet Vast Solutions. Vivaha Maha Vedika · VastMatchesVerse Platform.
            </footer>
          </LoadingOverlayProvider>
        </NotificationProvider>
        <PressRipple />
      </body>
    </html>
  );
}
