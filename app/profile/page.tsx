import { renderUnitMyProfilePage } from "@/lib/vmv/unit-pages";

export const dynamic = "force-dynamic";

export default async function LegacyMyProfilePage() {
  return renderUnitMyProfilePage({ unitSlug: null });
}
