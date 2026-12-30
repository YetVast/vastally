import { renderUnitEditBioDataPage } from "@/lib/vmv/unit-pages/edit-bio-data";

export const dynamic = "force-dynamic";

export const metadata = { title: "Edit Bio-Data" };

export default async function UnitEditBioDataPage({
  params,
  searchParams,
}: {
  params: Promise<{ unitSlug: string; seekerUniqueId: string }>;
  searchParams?: Promise<{ from?: string }>;
}) {
  const [{ unitSlug, seekerUniqueId }, sp] = await Promise.all([
    params,
    searchParams ? searchParams : Promise.resolve({} as { from?: string }),
  ]);
  return renderUnitEditBioDataPage({
    unitSlug,
    seekerUniqueId,
    from: sp?.from ?? null,
  });
}
