import { renderUnitOnboardingPage } from "@/lib/vmv/unit-pages";

export const dynamic = "force-dynamic";

export default async function UnitBiodataPage({
  params,
}: {
  params: Promise<{ unitSlug: string }>;
}) {
  const { unitSlug } = await params;
  return renderUnitOnboardingPage({ unitSlug });
}
