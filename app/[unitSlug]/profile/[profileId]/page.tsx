import type { Metadata } from "next";
import {
  buildSharedProfilePageMetadata,
  renderSharedProfilePage,
} from "@/lib/vmv/shared-profile-page";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ unitSlug: string; profileId: string }>;
  searchParams: Promise<{ share?: string }>;
}): Promise<Metadata> {
  const [{ unitSlug, profileId }, { share }] = await Promise.all([params, searchParams]);
  return buildSharedProfilePageMetadata({ unitSlug, profileId, shareToken: share });
}

export default async function SharedUnitProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ unitSlug: string; profileId: string }>;
  searchParams: Promise<{ auth_error?: string; share?: string }>;
}) {
  const [{ unitSlug, profileId }, { auth_error, share }] = await Promise.all([
    params,
    searchParams,
  ]);
  return renderSharedProfilePage({
    unitSlug,
    profileId,
    authError: auth_error,
    shareToken: share,
  });
}
