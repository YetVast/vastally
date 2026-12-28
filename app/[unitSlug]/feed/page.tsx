import { notFound } from "next/navigation";
import { PublicFeedClient } from "@/components/feed/PublicFeedClient";
import { NoticeCard, NoticeLink } from "@/components/ui/NoticeCard";
import { unitPaths } from "@/lib/vmv/unit-paths";
import { resolveUnitBySlug } from "@/lib/vmv/unit-resolver";

export const dynamic = "force-dynamic";

export default async function UnitFeedPage({
  params,
}: {
  params: Promise<{ unitSlug: string }>;
}) {
  const { unitSlug } = await params;
  const unit = await resolveUnitBySlug(unitSlug);
  if (!unit) {
    notFound();
  }

  if (unit.features.publicFeedEnabled === false) {
    return (
      <NoticeCard
        title="Public Directory Disabled"
        actions={
          <NoticeLink href={unitPaths(unit.slug).home}>← Return to {unit.displayName}</NoticeLink>
        }
      >
        The public verified directory is currently disabled for {unit.displayName}.
      </NoticeCard>
    );
  }

  return (
    <PublicFeedClient
      unitSlug={unit.slug}
      unitDisplayName={unit.displayName}
    />
  );
}
