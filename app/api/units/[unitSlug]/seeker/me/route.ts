import { NextRequest, NextResponse } from "next/server";
import { resolveUnitSeekerApi } from "@/lib/api/unit-auth";
import { assertProtectedMutation } from "@/lib/auth/csrf";
import { issueCsrfToken } from "@/lib/auth/csrf";
import { getVmvSeekerStore } from "@/lib/db";
import { toPublicUnitSummary } from "@/lib/vmv/unit-resolver";
import { vmvSeekerService, VmvSeekerError } from "@/services/vmv-seeker.service";
import type { ShareProfilePreferences } from "@/types/vmv-seeker";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" } as const;

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string }> }
) {
  const { unitSlug } = await params;
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  if (!resolved.seeker || !resolved.unitContext) {
    return NextResponse.json(
      {
        seeker: null,
        unitContext: null,
        unitRole: resolved.ctx.unitRole,
        unit: toPublicUnitSummary(resolved.unit),
        csrfToken: issueCsrfToken(resolved.ctx.user, "seeker-profile"),
      },
      { status: 200, headers: NO_STORE }
    );
  }

  return NextResponse.json(
    {
      seeker: vmvSeekerService.toSelfDto(resolved.seeker),
      unitContext: resolved.unitContext,
      unitRole: "SEEKER",
      unit: toPublicUnitSummary(resolved.unit),
      csrfToken: issueCsrfToken(resolved.ctx.user, "seeker-profile"),
    },
    { status: 200, headers: NO_STORE }
  );
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string }> }
) {
  const { unitSlug } = await params;
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  if (!resolved.seeker || !resolved.unitContext) {
    return NextResponse.json(
      { error: "No active Seeker registration context in this unit." },
      { status: 403, headers: NO_STORE }
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON payload." },
      { status: 400, headers: NO_STORE }
    );
  }

  try {
    assertProtectedMutation(
      request,
      resolved.ctx.user,
      "seeker-profile",
      typeof body.csrfToken === "string" ? body.csrfToken : null
    );
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: 403, headers: NO_STORE }
    );
  }

  try {
    // Allow updating displayName and/or shareProfilePreferences independently without
    // overwriting unrelated settings. Never clear preferences unless explicitly passed null.
    const hasDisplayName = "displayName" in body;
    const hasPrefs = "shareProfilePreferences" in body;
    let updated = vmvSeekerService.toSelfDto(resolved.seeker);

    if (hasDisplayName || !hasPrefs) {
      updated = await vmvSeekerService.updateOwnSeekerProfile(
        resolved.ctx,
        resolved.unit,
        resolved.seeker.seekerId,
        { displayName: typeof body.displayName === "string" ? body.displayName : null }
      );
    }

    if (hasPrefs) {
      let nextPrefs: ShareProfilePreferences | null = null;
      if (body.shareProfilePreferences && typeof body.shareProfilePreferences === "object") {
        const raw = body.shareProfilePreferences as Partial<ShareProfilePreferences>;
        const selectedFields = Array.isArray(raw.selectedFields)
          ? raw.selectedFields.filter((s): s is string => typeof s === "string").slice(0, 120)
          : [];
        const selectedPhotoIds = Array.isArray(raw.selectedPhotoIds)
          ? raw.selectedPhotoIds.filter((s): s is string => typeof s === "string").slice(0, 20)
          : [];
        if (selectedFields.length > 0 || selectedPhotoIds.length > 0) {
          nextPrefs = {
            selectedFields,
            selectedPhotoIds,
            updatedAt: new Date().toISOString(),
          };
        }
      } else if (body.shareProfilePreferences !== null) {
        return NextResponse.json(
          { error: "Invalid shareProfilePreferences value." },
          { status: 400, headers: NO_STORE }
        );
      }

      const prefRes = await getVmvSeekerStore().updateSharePreferencesInUnitAtomic({
        seekerId: resolved.seeker.seekerId,
        unitId: resolved.unit.unitId,
        yvUserId: resolved.ctx.userId,
        preferences: nextPrefs,
        now: new Date(),
      });
      if (!prefRes.ok) {
        return NextResponse.json(
          { error: prefRes.message, code: prefRes.code },
          { status: prefRes.status, headers: NO_STORE }
        );
      }
      updated = vmvSeekerService.toSelfDto(prefRes.seeker);
    }

    return NextResponse.json({ seeker: updated }, { status: 200, headers: NO_STORE });
  } catch (error) {
    if (error instanceof VmvSeekerError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status, headers: NO_STORE }
      );
    }
    const err = error as Error & { status?: number };
    return NextResponse.json(
      { error: err.message || "Update failed." },
      { status: err.status || 500, headers: NO_STORE }
    );
  }
}
