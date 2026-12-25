import type { Metadata } from "next";
import {
  buildSharedProfilePageMetadata,
  renderSharedProfilePage,
} from "@/lib/vmv/unit-pages";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ profileId: string }>;
}): Promise<Metadata> {
  const { profileId } = await params;
  return buildSharedProfilePageMetadata({
    unitSlug: "vastalliance",
    profileId,
    isLegacyDefault: true,
  });
}

export default async function SharedLegacyProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ profileId: string }>;
  searchParams: Promise<{ auth_error?: string }>;
}) {
  const [{ profileId }, { auth_error }] = await Promise.all([params, searchParams]);
  return renderSharedProfilePage({
    unitSlug: "vastalliance",
    profileId,
    isLegacyDefault: true,
    authError: auth_error,
  });
}
