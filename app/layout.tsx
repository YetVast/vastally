import type { Metadata } from "next";
import { headers } from "next/headers";
import "@/lib/tokens/tokens.css";
import "./globals.css";
import { Navbar, type NavbarUnitSummary } from "@/components/layout/Navbar";
import { LoadingOverlayProvider } from "@/components/ui/LoadingOverlay";
import { NotificationProvider } from "@/components/ui/NotificationToast";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { readSeekerContextCookie } from "@/lib/auth/seeker-context";
import { resolveUnitById } from "@/lib/vmv/unit-resolver";
import { vmvPlatformService } from "@/services/vmv-platform.service";

export const metadata: Metadata = {
  title: "Vivaha Maha Vedika (VastMatchesVerse) — Yet Vast Solutions",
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
      <body
        style={{
          margin: 0,
          padding: 0,
          backgroundColor: "var(--background)",
          color: "var(--foreground)",
          fontFamily: "var(--font-sans)",
          minHeight: "100vh",
          display: "flex",
          flexDirection: "column",
        }}
      >
        <NotificationProvider>
          <LoadingOverlayProvider>
            <Navbar
              user={ctx?.user ?? null}
              platformRole={ctx?.platformRole ?? null}
              assignedUnits={assignedUnits}
              activeUnits={publicUnits.map(toNavbarUnit)}
              memberUnitSlug={activeMembership?.unitSlug}
            />
            <main className="vmvMainContent">{children}</main>
            <footer
              style={{
                borderTop: "1px solid var(--border)",
                padding: "1.5rem",
                textAlign: "center",
                fontSize: "0.8rem",
                color: "var(--muted-foreground)",
                backgroundColor: "var(--card)",
              }}
            >
              &copy; 2026 Yet Vast Solutions. Vivaha Maha Vedika · VastMatchesVerse Platform.
            </footer>
          </LoadingOverlayProvider>
        </NotificationProvider>
      </body>
    </html>
  );
}
