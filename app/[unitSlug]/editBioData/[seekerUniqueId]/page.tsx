import { renderUnitEditBioDataPage } from "@/lib/vmv/unit-pages";

export const dynamic = "force-dynamic";

export default async function UnitEditBioDataPage({
  params,
}: {
  params: Promise<{ unitSlug: string; seekerUniqueId: string }>;
}) {
  const { unitSlug, seekerUniqueId } = await params;
  return renderUnitEditBioDataPage({ unitSlug, seekerUniqueId });
}
