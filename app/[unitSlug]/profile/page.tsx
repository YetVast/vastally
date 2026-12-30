import { renderUnitMyProfilePage } from "@/lib/vmv/unit-pages/my-profile";

export const dynamic = "force-dynamic";

export const metadata = { title: "My Profile" };

export default async function UnitProfilePage({
  params,
}: {
  params: Promise<{ unitSlug: string }>;
}) {
  const { unitSlug } = await params;
  return renderUnitMyProfilePage({ unitSlug });
}
