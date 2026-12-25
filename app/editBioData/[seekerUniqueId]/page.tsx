import { renderUnitEditBioDataPage } from "@/lib/vmv/unit-pages";

export const dynamic = "force-dynamic";

export default async function EditBioDataPage({
  params,
  searchParams,
}: {
  params: Promise<{ seekerUniqueId: string }>;
  searchParams?: Promise<{ from?: string }>;
}) {
  const [{ seekerUniqueId }, sp] = await Promise.all([
    params,
    searchParams ? searchParams : Promise.resolve({} as { from?: string }),
  ]);
  return renderUnitEditBioDataPage({
    unitSlug: null,
    seekerUniqueId,
    from: sp?.from ?? null,
  });
}
