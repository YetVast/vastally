import { renderUnitMatchesPage } from "@/lib/vmv/unit-pages/matches";

export const dynamic = "force-dynamic";

export const metadata = { title: "Matches" };

export default async function UnitMatchesPage({
  params,
  searchParams,
}: {
  params: Promise<{ unitSlug: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const [{ unitSlug }, { tab }] = await Promise.all([params, searchParams]);
  return renderUnitMatchesPage({ unitSlug, tab: tab ?? "open" });
}
