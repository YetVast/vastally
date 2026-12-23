import { renderUnitMyProfilePage } from "@/lib/vmv/unit-pages";

export const dynamic = "force-dynamic";

export default async function UnitProfilePage({
  params,
}: {
  params: Promise<{ unitSlug: string }>;
}) {
  const { unitSlug } = await params;
  return renderUnitMyProfilePage({ unitSlug });
}
