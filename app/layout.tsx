import type { Metadata } from "next";
import "@/lib/tokens/tokens.css";
import "./globals.css";
import { Navbar, type NavbarUnitSummary } from "@/components/layout/Navbar";
import { LoadingOverlayProvider } from "@/components/ui/LoadingOverlay";
import { NotificationProvider } from "@/components/ui/NotificationToast";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { DEFAULT_LEGACY_UNIT_ID } from "@/lib/vmv/slug";
import { resolveDefaultLegacyUnit, resolveUnitById } from "@/lib/vmv/unit-resolver";
import { vmvPlatformService } from "@/services/vmv-platform.service";

export const metadata: Metadata = {
  title: "Vivaha Maha Vedika (VastMatchesVerse) — Yet Vast Solutions",
  description:
    "Vivaha Maha Vedika (VastMatchesVerse) — Unified multi-unit matrimony coordination and bio-data administration platform by Yet Vast Solutions",
};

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

  const activeUnits: NavbarUnitSummary[] = publicUnits.map((u) => ({
    unitId: u.unitId,
    slug: u.slug,
    displayName: u.displayName,
  }));

  const assignedUnits: NavbarUnitSummary[] = [];
  if (authResolved.context?.assignedUnitIds.length) {
    for (const unitId of authResolved.context.assignedUnitIds) {
      const matched = activeUnits.find((u) => u.unitId === unitId);
      if (matched) {
        assignedUnits.push(matched);
      } else if (unitId === DEFAULT_LEGACY_UNIT_ID) {
        const legacy = await resolveDefaultLegacyUnit();
        assignedUnits.push({
          unitId: legacy.unitId,
          slug: legacy.slug,
          displayName: legacy.displayName,
        });
      } else {
        const found = await resolveUnitById(unitId).catch(() => null);
        if (found) {
          assignedUnits.push({
            unitId: found.unitId,
            slug: found.slug,
            displayName: found.displayName,
          });
        }
      }
    }
  }

  const themeBootScript = `try{var t=localStorage.getItem("vmv-theme");document.documentElement.setAttribute("data-theme",t==="dark"?"dark":"light");}catch(e){document.documentElement.setAttribute("data-theme","light");}`;

  return (
    <html lang="en" data-theme="light" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootScript }} />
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
              user={authResolved.context?.user ?? null}
              platformRole={authResolved.context?.platformRole ?? null}
              assignedUnits={assignedUnits}
              activeUnits={activeUnits}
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
