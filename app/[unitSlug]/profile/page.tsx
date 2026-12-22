import { renderUnitHomePage } from "@/lib/vmv/unit-pages";

export const dynamic = "force-dynamic";

export default async function UnitProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ unitSlug: string }>;
  searchParams: Promise<{ auth_error?: string; seeker_error?: string; unit_error?: string }>;
}) {
  const [{ unitSlug }, { auth_error, seeker_error, unit_error }] = await Promise.all([
    params,
    searchParams,
  ]);
  return renderUnitHomePage({
    unitSlug,
    authError: auth_error,
    seekerError: seeker_error,
    unitError: unit_error,
  });
}
