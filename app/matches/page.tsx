import { renderUnitMatchesPage } from "@/lib/vmv/unit-pages";

export const dynamic = "force-dynamic";

export default async function LegacyMatchesPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { tab } = await searchParams;
  return renderUnitMatchesPage({ unitSlug: null, tab: tab ?? "open" });
}
