import { notFound } from "next/navigation";
import { renderUnitMatchesPage } from "@/lib/vmv/unit-pages";

const ALLOWED_SECTIONS = new Set(["open", "received", "contacted", "sent", "saved", "hidden"]);

export const dynamic = "force-dynamic";

export default async function UnitMatchesSectionPage({
  params,
}: {
  params: Promise<{ unitSlug: string; section: string }>;
}) {
  const { unitSlug, section } = await params;
  const normalized = section.trim().toLowerCase();
  if (!ALLOWED_SECTIONS.has(normalized)) {
    notFound();
  }
  return renderUnitMatchesPage({ unitSlug, tab: normalized });
}
