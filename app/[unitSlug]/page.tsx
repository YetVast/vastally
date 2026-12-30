import { renderUnitHomePage } from "@/lib/vmv/unit-pages/home";

export const dynamic = "force-dynamic";

export default async function UnitHomePage({
  params,
  searchParams,
}: {
  params: Promise<{ unitSlug: string }>;
  searchParams: Promise<{ auth_error?: string; seeker_error?: string }>;
}) {
  const [{ unitSlug }, { auth_error, seeker_error }] = await Promise.all([
    params,
    searchParams,
  ]);
  return renderUnitHomePage({
    unitSlug,
    authError: auth_error,
    seekerError: seeker_error,
  });
}
