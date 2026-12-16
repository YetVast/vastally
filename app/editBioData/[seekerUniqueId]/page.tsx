import { renderUnitEditBioDataPage } from "@/lib/vmv/unit-pages";

export const dynamic = "force-dynamic";

export default async function EditBioDataPage({
  params,
}: {
  params: Promise<{ seekerUniqueId: string }>;
}) {
  const { seekerUniqueId } = await params;
  return renderUnitEditBioDataPage({ unitSlug: null, seekerUniqueId });
}
