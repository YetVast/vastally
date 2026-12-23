import { renderUnitMatchesPage } from "@/lib/vmv/unit-pages";

export const dynamic = "force-dynamic";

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
