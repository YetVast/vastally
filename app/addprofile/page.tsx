import { renderUnitAddProfilePage } from "@/lib/vmv/unit-pages";

export const dynamic = "force-dynamic";

export default async function AddProfilePage() {
  return renderUnitAddProfilePage({ unitSlug: null });
}
