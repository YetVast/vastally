import { PublicFeedClient } from "@/components/feed/PublicFeedClient";
import { UnitSwitchNoticeCard } from "@/components/seeker/UnitSwitchNoticeCard";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { issueCsrfToken } from "@/lib/auth/csrf";
import { readSeekerContextCookie } from "@/lib/auth/seeker-context";
import { DEFAULT_LEGACY_UNIT_ID } from "@/lib/vmv/slug";
import { hasAdminPrecedenceForUnit } from "@/services/vmv-seeker.service";

export const dynamic = "force-dynamic";

export default async function PublicFeedPage() {
  const cookieState = await readSeekerContextCookie();
  if (
    cookieState.present &&
    cookieState.payload &&
    cookieState.payload.unitId !== DEFAULT_LEGACY_UNIT_ID
  ) {
    const resolved = await resolveServerAuthContext({ defaultToLegacyUnit: true });
    if (
      resolved.context &&
      resolved.unit &&
      !hasAdminPrecedenceForUnit(resolved.context, resolved.unit) &&
      cookieState.payload.yvUserId.toLowerCase() === resolved.context.userId.toLowerCase()
    ) {
      return (
        <UnitSwitchNoticeCard
          activeUnitSlug={cookieState.payload.unitSlug}
          requestedUnitSlug={resolved.unit.slug}
          requestedUnitName={resolved.unit.displayName}
          csrfToken={issueCsrfToken(resolved.context.user, "seeker-switch-unit")}
        />
      );
    }
  }

  return (
    <PublicFeedClient
      unitSlug="vastalliance"
      unitDisplayName="VMV"
      apiBasePath="/api"
    />
  );
}
