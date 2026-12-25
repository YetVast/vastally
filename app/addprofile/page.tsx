import { renderUnitAddProfilePage } from "@/lib/vmv/unit-pages";

export const dynamic = "force-dynamic";

export default async function AddProfilePage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string; method?: string }>;
}) {
  const resolved = searchParams ? await searchParams : {};
  return renderUnitAddProfilePage({
    unitSlug: null,
    mode: resolved?.mode ?? null,
    method: resolved?.method ?? null,
  });
}
