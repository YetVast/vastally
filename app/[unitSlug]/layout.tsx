import type { CSSProperties } from "react";
import { notFound } from "next/navigation";
import { resolveServerAuthContext } from "@/lib/auth/context";
import {
  isValidHexColor,
  normalizeUnitSlug,
  RESERVED_UNIT_SLUGS,
} from "@/lib/vmv/slug";
import { renderUnitBoundaryNotice, renderUnitUnavailableCard } from "@/lib/vmv/unit-page-shell";
import { unitPaths } from "@/lib/vmv/unit-paths";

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

  const { unit, context: ctx } = await resolveServerAuthContext({ unitSlug: normalized });
  if (!unit) {
    notFound();
  }

  const boundaryNotice = ctx && (await renderUnitBoundaryNotice(ctx, unit, unitPaths(unit.slug).home));
  if (boundaryNotice) return boundaryNotice;
  if (unit.status !== "ACTIVE" && ctx?.platformRole !== "VMV_ADMIN") {
    return renderUnitUnavailableCard(unit);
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
