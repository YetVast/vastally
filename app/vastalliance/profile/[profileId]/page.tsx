import type { Metadata } from "next";
import {
  buildSharedProfilePageMetadata,
  renderSharedProfilePage,
} from "@/lib/vmv/unit-pages";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ profileId: string }>;
  searchParams: Promise<{ share?: string }>;
}): Promise<Metadata> {
  const [{ profileId }, { share }] = await Promise.all([params, searchParams]);
  return buildSharedProfilePageMetadata({
    unitSlug: "vastalliance",
    profileId,
    isLegacyDefault: true,
    shareToken: share,
  });
}

export default async function SharedLegacyProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ profileId: string }>;
  searchParams: Promise<{ auth_error?: string; share?: string }>;
}) {
  const [{ profileId }, { auth_error, share }] = await Promise.all([
    params,
    searchParams,
  ]);
  return renderSharedProfilePage({
    unitSlug: "vastalliance",
    profileId,
    isLegacyDefault: true,
    authError: auth_error,
    shareToken: share,
  });
}
