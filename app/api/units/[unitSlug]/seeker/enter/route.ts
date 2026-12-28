import { NextResponse } from "next/server";
import { publicRoute } from "@/lib/api/route";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { resolveAppOrigin, sanitizeRelativeReturnTo } from "@/lib/auth/oauth";
import {
  readSeekerContextCookie,
  setSeekerContextCookie,
  signSeekerContextToken,
} from "@/lib/auth/seeker-context";
import { errorCode, HttpError } from "@/lib/errors";
import { unitPaths } from "@/lib/vmv/unit-paths";
import { hasAdminPrecedenceForUnit, vmvSeekerService } from "@/services/vmv-seeker.service";

/** Only pages of the unit being entered are valid destinations. */
function readDestination(next: string | null, unitHome: string): string {
  const path = sanitizeRelativeReturnTo(next);
  const isInsideUnit =
    path === unitHome || path?.startsWith(`${unitHome}/`) || path?.startsWith(`${unitHome}?`);
  return path && isInsideUnit ? path : unitHome;
}

function readAppOrigin(requestOrigin: string): string {
  try {
    return resolveAppOrigin(requestOrigin);
  } catch {
    return requestOrigin;
  }
}

/**
 * Where the browser lands after signing in for one unit: finds or creates the registration, sets
 * the unit cookie and continues to the page that was asked for. It never replaces the cookie of
 * another unit; switching units is a separate, deliberate action.
 */
export const GET = publicRoute<{ unitSlug: string }>(async ({ request, params }) => {
  const { origin: requestOrigin, searchParams } = request.nextUrl;
  const origin = readAppOrigin(requestOrigin);
  const redirect = (path: string) => NextResponse.redirect(new URL(path, origin));
  const home = unitPaths(params.unitSlug).home;
  const refuse = (code: string) => redirect(`${home}?seeker_error=${encodeURIComponent(code)}`);

  try {
    const { context, unit } = await resolveServerAuthContext({ unitSlug: params.unitSlug });
    if (!unit) throw new HttpError(404, "Unit not found.");

    const destination = readDestination(searchParams.get("next"), home);
    if (!context) {
      const returnTo = unitPaths(unit.slug).enter(destination === home ? undefined : destination);
      return redirect(`/api/auth/signin?returnTo=${encodeURIComponent(returnTo)}`);
    }
    if (unit.status !== "ACTIVE") return refuse("UNIT_INACTIVE");
    if (hasAdminPrecedenceForUnit(context, unit)) return redirect(destination);
    if (context.platformRole === "UNIT_ADMIN") return refuse("CROSS_UNIT_ACCESS_DENIED");

    const { payload } = await readSeekerContextCookie(context.user);
    if (payload && payload.unitId !== unit.unitId) {
      const activeUnit = encodeURIComponent(payload.unitSlug);
      return redirect(`${home}?unit_error=active_unit_bound&activeUnit=${activeUnit}`);
    }

    const { seeker } = await vmvSeekerService.resolveOrRegisterSeekerForUnit(context, unit);
    const cookie = signSeekerContextToken({ seeker, sessionUser: context.user });
    const response = redirect(destination);
    setSeekerContextCookie(response, cookie.token, cookie.maxAgeSeconds);
    return response;
  } catch (error) {
    if (error instanceof HttpError && error.status === 404) throw error;
    if (!(error instanceof HttpError)) console.error("Entering a unit failed:", error);
    return refuse(errorCode(error, "SEEKER_REGISTRATION_FAILED"));
  }
});
