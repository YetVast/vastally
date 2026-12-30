import type { Metadata } from "next";
import type { CSSProperties } from "react";
import { notFound } from "next/navigation";
import { resolveServerAuthContext } from "@/lib/auth/context";
import {
  isValidHexColor,
  normalizeUnitSlug,
  RESERVED_UNIT_SLUGS,
} from "@/lib/vmv/slug";
import { renderUnitBoundaryNotice, renderUnitUnavailableCard } from "@/lib/vmv/unit-page-shell";
import { resolveUnitBySlug } from "@/lib/vmv/unit-resolver";

export const dynamic = "force-dynamic";

type UnitParams = Promise<{ unitSlug: string }>;

/** The name of the bureau, and that of the page before it, on the tab of the browser. */
export async function generateMetadata({ params }: { params: UnitParams }): Promise<Metadata> {
  const unit = await resolveUnitBySlug((await params).unitSlug);
  return unit
    ? { title: { default: unit.displayName, template: `%s — ${unit.displayName}` } }
    : {};
}

export default async function UnitLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: UnitParams;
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

  const boundaryNotice = ctx && (await renderUnitBoundaryNotice(ctx, unit));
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
