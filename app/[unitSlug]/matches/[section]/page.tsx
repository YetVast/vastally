import { notFound } from "next/navigation";
import { MATCH_TABS } from "@/lib/seeker/match-tabs";
import { renderUnitMatchesPage } from "@/lib/vmv/unit-pages";

export const dynamic = "force-dynamic";

export default async function UnitMatchesSectionPage({
  params,
}: {
  params: Promise<{ unitSlug: string; section: string }>;
}) {
  const { unitSlug, section } = await params;
  const normalized = section.trim().toLowerCase();
  if (!MATCH_TABS.some((tab) => tab === normalized)) {
    notFound();
  }
  return renderUnitMatchesPage({ unitSlug, tab: normalized });
}
