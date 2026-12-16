import { renderUnitAddProfilePage } from "@/lib/vmv/unit-pages";

export const dynamic = "force-dynamic";

export default async function UnitAddProfilePage({
  params,
}: {
  params: Promise<{ unitSlug: string }>;
}) {
  const { unitSlug } = await params;
  return renderUnitAddProfilePage({ unitSlug });
}
