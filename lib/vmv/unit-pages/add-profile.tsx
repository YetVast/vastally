import { redirect } from "next/navigation";
import { UserRoundX } from "lucide-react";
import { AddProfilePageClient } from "@/components/add-profile/AddProfilePageClient";
import { NoticeCard, NoticeLink } from "@/components/ui/NoticeCard";
import { openUnitPage } from "@/lib/vmv/unit-page-shell";
import { getPublicUnitConfig } from "@/lib/vmv/unit-config";

export async function renderUnitAddProfilePage(options: {
  unitSlug: string;
  mode?: string | null;
  method?: string | null;
}) {
  // Coming back from the join step must not turn a private profile into a public one.
  const query = new URLSearchParams();
  if (options.mode) query.set("mode", options.mode);
  if (options.method) query.set("method", options.method);
  const page = await openUnitPage({
    unitSlug: options.unitSlug,
    path: (paths) => (query.size > 0 ? `${paths.addProfile}?${query}` : paths.addProfile),
    signedOut: ({ paths }) => redirect(`${paths.home}?auth_error=Please+sign+in+to+add+a+profile.`),
  });
  if (!page.ok) return page.node;

  const { unit, paths, ctx } = page;
  if (unit.features.addProfileEnabled === false && !page.isAdmin) {
    return (
      <NoticeCard
        title="Adding Profiles Is Switched Off"
        icon={<UserRoundX aria-hidden="true" />}
        actions={<NoticeLink href={paths.home}>Go to {unit.displayName}</NoticeLink>}
      >
        {unit.displayName} adds profiles for its members itself. Please contact the bureau.
      </NoticeCard>
    );
  }

  const config = await getPublicUnitConfig(unit);
  return (
    <AddProfilePageClient
      currentUser={ctx.user}
      initialBrideImageUrl={config.brideSelectionImageUrl}
      initialGroomImageUrl={config.groomSelectionImageUrl}
      initialAdminContactPhone={config.adminContactPhone}
      unitSlug={unit.slug}
      isPrivateMode={options.mode?.trim().toLowerCase() === "private"}
      initialMethod={options.method ?? null}
    />
  );
}
