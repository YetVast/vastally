import { MatchesClient } from "@/components/seeker/MatchesClient";
import { UnitWelcome } from "@/components/unit/UnitWelcome";
import { MATCH_TABS } from "@/lib/seeker/match-tabs";
import { openUnitPage } from "@/lib/vmv/unit-page-shell";
import { listMatches } from "@/services/matches.service";

export async function renderUnitMatchesPage(options: { unitSlug: string; tab?: string | null }) {
  const requestedTab = options.tab?.trim().toLowerCase();
  const tab = MATCH_TABS.find((candidate) => candidate === requestedTab) ?? "open";
  const page = await openUnitPage({
    unitSlug: options.unitSlug,
    path: (paths) => `${paths.matches}?tab=${tab}`,
    signedOut: ({ unit, paths }, currentPath) => (
      <UnitWelcome
        unitDisplayName={unit.displayName}
        title="Sign in to see matches"
        returnTo={paths.enter(currentPath)}
      >
        Matches shows the profiles that fit yours. Only members of {unit.displayName} can see them.
      </UnitWelcome>
    ),
  });
  if (!page.ok) return page.node;

  const { unit, ctx } = page;
  const initialData = await listMatches(ctx, unit, {
    tab,
    filter: { mode: "default" },
  });
  return (
    <MatchesClient
      unitSlug={unit.slug}
      unitDisplayName={unit.displayName}
      initialData={initialData}
    />
  );
}
