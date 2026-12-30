import { MemberHome } from "@/components/unit/MemberHome";
import { UnitWelcome } from "@/components/unit/UnitWelcome";
import { renderUnitAdminDashboard } from "@/lib/vmv/unit-admin-pages";
import { openUnitPage } from "@/lib/vmv/unit-page-shell";
import { countMatches } from "@/services/matches.service";
import { listOwnProfileCards } from "@/services/own-profiles.service";
import { profileService } from "@/services/profile.service";

export async function renderUnitHomePage(options: {
  unitSlug: string;
  authError?: string;
  seekerError?: string;
}) {
  const page = await openUnitPage({
    unitSlug: options.unitSlug,
    path: (paths) => paths.home,
    seekerError: options.seekerError,
    signedOut: ({ unit, paths }) => (
      <UnitWelcome
        unitDisplayName="Vivaha Maha Vedika"
        title={unit.displayName}
        returnTo={paths.enter()}
        errorMessage={options.authError}
        showsJoining
      >
        {unit.theme.tagline ||
          "Welcome to our marriage bureau. Sign in to look after your bio-data and to meet matching profiles."}
      </UnitWelcome>
    ),
  });
  if (!page.ok) return page.node;

  const { unit, paths, ctx } = page;
  if (page.isAdmin) {
    return renderUnitAdminDashboard({
      ctx,
      unit,
      authError: options.authError,
    });
  }

  // Counting goes through every profile of the bureau, so the page does not wait for it.
  const counts = countMatches(ctx, unit).catch((error: unknown) => {
    console.warn("Could not count the matches for the member's home.", error);
    return null;
  });
  const [directoryProfile, profiles] = await Promise.all([
    profileService.getOwnProfile(ctx.user, unit),
    listOwnProfileCards(ctx, unit),
  ]);
  return (
    <MemberHome
      unit={{ slug: unit.slug, displayName: unit.displayName, tagline: unit.theme.tagline }}
      paths={paths}
      memberName={page.seeker?.displayName || ctx.user.displayName}
      profiles={profiles}
      directoryProfile={directoryProfile}
      counts={counts}
      errorMessage={options.authError}
    />
  );
}
