import { redirect } from "next/navigation";
import { MyProfilesClient } from "@/components/seeker/MyProfilesClient";
import { UnitWelcome } from "@/components/unit/UnitWelcome";
import { openUnitPage } from "@/lib/vmv/unit-page-shell";
import { getOwnProfileCards } from "@/services/own-profiles.service";

export async function renderUnitMyProfilePage(options: { unitSlug: string }) {
  const page = await openUnitPage({
    unitSlug: options.unitSlug,
    path: (paths) => paths.myProfile,
    signedOut: ({ unit, paths }, currentPath) => (
      <UnitWelcome
        unitDisplayName={unit.displayName}
        title="Sign in to see your profile"
        returnTo={paths.enter(currentPath)}
      >
        My Profile is where you look after the bio-data that you have added.
      </UnitWelcome>
    ),
  });
  if (!page.ok) return page.node;
  const { unit, paths, ctx } = page;
  if (page.isAdmin) redirect(paths.home);

  const own = await getOwnProfileCards(ctx, unit);
  return (
    <MyProfilesClient
      unitSlug={unit.slug}
      unitDisplayName={unit.displayName}
      initialProfiles={own.profiles}
      initialPrimaryProfileId={own.primaryProfileId}
      initialVisitorNotes={own.visitorNotes}
    />
  );
}
