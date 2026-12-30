import { renderUnitAddProfilePage } from "@/lib/vmv/unit-pages/add-profile";

export const dynamic = "force-dynamic";

export const metadata = { title: "Add Profile" };

export default async function UnitAddProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ unitSlug: string }>;
  searchParams: Promise<{ mode?: string; method?: string }>;
}) {
  const [{ unitSlug }, resolved] = await Promise.all([params, searchParams]);
  return renderUnitAddProfilePage({
    unitSlug,
    mode: resolved?.mode ?? null,
    method: resolved?.method ?? null,
  });
}
