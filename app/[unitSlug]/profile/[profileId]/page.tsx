import type { Metadata } from "next";
import {
  buildSharedProfilePageMetadata,
  renderSharedProfilePage,
} from "@/lib/vmv/unit-pages";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ unitSlug: string; profileId: string }>;
}): Promise<Metadata> {
  const { unitSlug, profileId } = await params;
  return buildSharedProfilePageMetadata({ unitSlug, profileId });
}

export default async function SharedUnitProfilePage({
  params,
}: {
  params: Promise<{ unitSlug: string; profileId: string }>;
}) {
  const { unitSlug, profileId } = await params;
  return renderSharedProfilePage({ unitSlug, profileId });
}
