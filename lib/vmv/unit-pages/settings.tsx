import { SeekerSettingsClient } from "@/components/seeker/SeekerSettingsClient";
import { UnitWelcome } from "@/components/unit/UnitWelcome";
import { UnitEditorForm } from "@/components/vmv/UnitEditorForm";
import { openUnitPage, renderSeekerErrorCard } from "@/lib/vmv/unit-page-shell";
import { vmvPlatformService } from "@/services/vmv-platform.service";
import { vmvSeekerService } from "@/services/vmv-seeker.service";

export async function renderUnitSettingsPage(options: { unitSlug: string }) {
  const page = await openUnitPage({
    unitSlug: options.unitSlug,
    path: (paths) => paths.settings,
    signedOut: ({ unit, paths }, currentPath) => (
      <UnitWelcome
        unitDisplayName={unit.displayName}
        title="Sign in to open your settings"
        returnTo={paths.enter(currentPath)}
      >
        Your settings belong to your membership in {unit.displayName}.
      </UnitWelcome>
    ),
  });
  if (!page.ok) return page.node;

  const { unit, paths, ctx, seeker } = page;
  if (page.isAdmin) {
    return (
      <UnitEditorForm
        mode="edit"
        actorRole={ctx.platformRole === "VMV_ADMIN" ? "VMV_ADMIN" : "UNIT_ADMIN"}
        submitApiUrl={`/api/unitadmin/units/${encodeURIComponent(unit.unitId)}`}
        backHref={paths.home}
        backLabel="Back to Unit Dashboard"
        initialUnit={unit}
      />
    );
  }
  if (!seeker) return renderSeekerErrorCard("SEEKER_REGISTRATION_REQUIRED", paths.enter());

  const activeUnits = await vmvPlatformService.listPublicActiveUnits().catch(() => []);
  return (
    <SeekerSettingsClient
      unitDisplayName={unit.displayName}
      unitSlug={unit.slug}
      seeker={vmvSeekerService.toSelfDto(seeker)}
      otherActiveUnits={activeUnits
        .filter((other) => other.unitId !== unit.unitId)
        .map(({ unitId, slug, displayName }) => ({ unitId, slug, displayName }))}
    />
  );
}
