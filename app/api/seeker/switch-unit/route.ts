import { json } from "@/lib/api/responses";
import { readJson, signedInRoute, text } from "@/lib/api/route";
import { resolveServerAuthContext } from "@/lib/auth/context";
import {
  clearSeekerContextCookie,
  setSeekerContextCookie,
  signSeekerContextToken,
} from "@/lib/auth/seeker-context";
import { HttpError } from "@/lib/errors";
import { normalizeUnitSlug } from "@/lib/vmv/slug";
import { unitPaths } from "@/lib/vmv/unit-paths";
import { hasAdminPrecedenceForUnit, vmvSeekerService } from "@/services/vmv-seeker.service";

/**
 * Moves a member to another unit. The current unit cookie is replaced only after the other unit
 * has accepted them, so a refusal leaves them where they were.
 */
export const POST = signedInRoute(async ({ request }) => {
  const targetSlug = normalizeUnitSlug(text((await readJson(request)).targetUnitSlug) ?? "");
  if (!targetSlug) throw new HttpError(400, "targetUnitSlug is required.");

  const { context, unit } = await resolveServerAuthContext({ unitSlug: targetSlug });
  if (!context) throw new HttpError(401, "Authentication required");
  if (!unit) throw new HttpError(404, "Target unit not found.");
  if (unit.status !== "ACTIVE") {
    throw new HttpError(
      403,
      `Unit "${unit.slug}" is currently ${unit.status.toLowerCase()}.`,
      "UNIT_INACTIVE"
    );
  }

  const redirectTo = unitPaths(unit.slug).home;
  if (hasAdminPrecedenceForUnit(context, unit)) {
    const response = json({
      switched: true,
      role: context.platformRole,
      unitContext: null,
      redirectTo,
    });
    clearSeekerContextCookie(response);
    return response;
  }

  const { seeker, selfDto, unitContext, created, linked } =
    await vmvSeekerService.resolveOrRegisterSeekerForUnit(context, unit);
  const cookie = signSeekerContextToken({ seeker, sessionUser: context.user });
  const response = json({
    switched: true,
    seeker: selfDto,
    unitContext,
    created,
    linked,
    redirectTo,
  });
  setSeekerContextCookie(response, cookie.token, cookie.maxAgeSeconds);
  return response;
});
