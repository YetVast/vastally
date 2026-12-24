import type { CSSProperties } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import { AdminUnauthorizedCard } from "@/components/admin/AdminUnauthorizedCard";
import { UnitSwitchNoticeCard } from "@/components/seeker/UnitSwitchNoticeCard";
import {
  isValidHexColor,
  normalizeUnitSlug,
  RESERVED_UNIT_SLUGS,
} from "@/lib/vmv/slug";
import { loadActiveUnitLayoutData } from "@/lib/vmv/unit-pages";

export const dynamic = "force-dynamic";

export default async function UnitLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ unitSlug: string }>;
}) {
  const { unitSlug } = await params;
  const normalized = normalizeUnitSlug(unitSlug);

  if (!normalized || RESERVED_UNIT_SLUGS.has(normalized)) {
    notFound();
  }

  const { unit, canBypassSuspended, crossUnitBlocked, unitAdminUnauthorized } =
    await loadActiveUnitLayoutData(normalized);
  if (!unit) {
    notFound();
  }

  if (unitAdminUnauthorized) {
    return (
      <AdminUnauthorizedCard
        yvUserId={unitAdminUnauthorized.yvUserId}
        routeLabel={`/${unit.slug}`}
        requiredRoleLabel={`authorized UnitAdmins assigned to ${unit.displayName}`}
        returnHref={unitAdminUnauthorized.returnHref}
        returnLabel="← Return to Assigned Unit"
      />
    );
  }

  if (crossUnitBlocked) {
    return (
      <UnitSwitchNoticeCard
        activeUnitSlug={crossUnitBlocked.activeUnitSlug}
        requestedUnitSlug={unit.slug}
        requestedUnitName={unit.displayName}
        csrfToken={crossUnitBlocked.csrfToken}
      />
    );
  }

  if (unit.status !== "ACTIVE" && !canBypassSuspended) {
    return (
      <div
        style={{
          maxWidth: "560px",
          margin: "4rem auto",
          backgroundColor: "var(--card)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius-lg)",
          padding: "2.5rem",
          textAlign: "center",
          boxShadow: "var(--shadow-sm)",
        }}
      >
        <ShieldAlert size={36} color="var(--warning)" style={{ margin: "0 auto 1rem" }} />
        <h1 style={{ fontSize: "1.45rem", fontWeight: 700, margin: "0 0 0.5rem 0" }}>
          Unit Unavailable
        </h1>
        <p style={{ color: "var(--muted-foreground)", lineHeight: 1.6, marginBottom: "1.5rem" }}>
          <strong>{unit.displayName}</strong> is currently <code>{unit.status}</code> and is not
          accepting visitor traffic.
        </p>
        <Link
          href="/"
          style={{
            display: "inline-block",
            padding: "0.65rem 1.25rem",
            backgroundColor: "var(--primary)",
            color: "var(--primary-foreground)",
            borderRadius: "var(--radius-md)",
            fontWeight: 600,
            textDecoration: "none",
          }}
        >
          ← Return to Vivaha Maha Vedika
        </Link>
      </div>
    );
  }

  const themeVars: Record<string, string> = {};
  if (unit.theme.primaryColor && isValidHexColor(unit.theme.primaryColor)) {
    themeVars["--primary"] = unit.theme.primaryColor.trim();
  }
  if (unit.theme.accentColor && isValidHexColor(unit.theme.accentColor)) {
    themeVars["--accent"] = unit.theme.accentColor.trim();
  }

  return <div style={themeVars as CSSProperties}>{children}</div>;
}
