import { NextRequest, NextResponse } from "next/server";
import { assertProtectedMutation, CsrfValidationError } from "@/lib/auth/csrf";
import { allianceService } from "@/services/alliance.service";
import type {
  AllianceActionType,
  BirthFilterMode,
  CutoffDirection,
  MatchSectionTab,
  MatchSortOption,
} from "@/types/alliance";
import { resolveUnitSeekerApi } from "./unit-auth";

const VALID_TABS = new Set<MatchSectionTab>([
  "open",
  "received",
  "contacted",
  "sent",
  "saved",
  "hidden",
]);

const VALID_ACTIONS = new Set<AllianceActionType>([
  "SEND_INTEREST",
  "ACCEPT_INTEREST",
  "CANCEL_INTEREST",
  "SAVE",
  "UNSAVE",
  "HIDE",
  "UNHIDE",
  "CONTACT",
]);

const FORBIDDEN_SPOOF_FIELDS = [
  "senderId",
  "receiverId",
  "authorId",
  "ownerUserId",
  "unitId",
  "yvUserId",
] as const;

function getErrorPayload(error: unknown): {
  status: number;
  body: Record<string, unknown>;
} {
  if (error instanceof CsrfValidationError) {
    return {
      status: 403,
      body: { error: error.message, code: "CSRF_INVALID" },
    };
  }
  const err = error as Error & { status?: number; code?: string };
  return {
    status: err.status || 500,
    body: {
      error: err.message || "Unexpected server error.",
      ...(err.code ? { code: err.code } : {}),
    },
  };
}

function detectSpoofedIdentityField(body: Record<string, unknown>): string | null {
  for (const key of FORBIDDEN_SPOOF_FIELDS) {
    if (key in body && body[key] !== undefined) {
      return key;
    }
  }
  return null;
}

export async function handleSeekerProfilesGet(unitSlug: string | null) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    const result = await allianceService.getOwnProfilesWithPrimary(
      resolved.ctx,
      resolved.unit
    );
    return NextResponse.json(
      {
        profiles: result.profiles,
        primaryProfileId: result.primaryProfileId,
        primaryProfile: result.primaryProfile,
        defaultFilter: result.defaultFilter,
      },
      { status: 200 }
    );
  } catch (error) {
    const { status, body } = getErrorPayload(error);
    return NextResponse.json(body, { status });
  }
}

export async function handlePrimaryProfilePatch(
  request: NextRequest,
  unitSlug: string | null
) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  try {
    assertProtectedMutation(
      request,
      resolved.ctx.user,
      "seeker-primary-profile",
      typeof body?.csrfToken === "string" ? body.csrfToken : null
    );

    const spoofed = detectSpoofedIdentityField(body);
    if (spoofed) {
      return NextResponse.json(
        {
          error: `Client-supplied identity field "${spoofed}" is not permitted.`,
          code: "FORBIDDEN_IDENTITY_OVERRIDE",
        },
        { status: 400 }
      );
    }

    const profileId = typeof body?.profileId === "string" ? body.profileId : "";
    const result = await allianceService.setPrimaryProfile(
      resolved.ctx,
      resolved.unit,
      profileId
    );
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    const { status, body: payload } = getErrorPayload(error);
    return NextResponse.json(payload, { status });
  }
}

export async function handleMatchesGet(
  request: NextRequest,
  unitSlug: string | null
) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  const sp = request.nextUrl.searchParams;
  const rawTab = (sp.get("tab") || "open").trim().toLowerCase() as MatchSectionTab;
  if (!VALID_TABS.has(rawTab)) {
    return NextResponse.json(
      { error: "Invalid matches tab. Expected open, received, contacted, sent, saved, or hidden." },
      { status: 400 }
    );
  }

  const rawMode = (sp.get("filterMode") || "default").trim().toLowerCase() as BirthFilterMode;
  const cutoffDir = (sp.get("cutoffDir") || "").trim().toLowerCase() as CutoffDirection;
  const cutoff = (sp.get("cutoff") || "").trim();
  const start = (sp.get("start") || "").trim();
  const end = (sp.get("end") || "").trim();
  const search = (sp.get("search") || "").trim();
  const rawEntryType = (sp.get("entryType") || "all").trim().toLowerCase();
  const entryType =
    rawEntryType === "private" || rawEntryType === "matches" ? rawEntryType : "all";
  const rawLinkage = (sp.get("linkage") || "all").trim().toLowerCase();
  const linkage =
    rawLinkage === "linked" || rawLinkage === "unlinked" ? rawLinkage : "all";
  const rawSort = (sp.get("sort") || "default").trim().toLowerCase();
  const sort: MatchSortOption =
    rawSort === "latest_private_note" ? "latest_private_note" : "default";

  try {
    const data = await allianceService.listMatches(resolved.ctx, resolved.unit, {
      tab: rawTab,
      filter: {
        mode: rawMode,
        ...(cutoffDir ? { direction: cutoffDir } : {}),
        ...(cutoff ? { cutoffYearMonth: cutoff } : {}),
        ...(start ? { startYearMonth: start } : {}),
        ...(end ? { endYearMonth: end } : {}),
      },
      ...(search ? { search } : {}),
      entryType,
      linkage,
      sort,
    });
    return NextResponse.json(data, { status: 200 });
  } catch (error) {
    const { status, body } = getErrorPayload(error);
    return NextResponse.json(body, { status });
  }
}

export async function handleMatchPhotoGet(
  request: NextRequest,
  unitSlug: string | null,
  candidateProfileId: string,
  fileId: string
) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    const requestOrigin = new URL(request.url).origin;
    const { buffer, contentType, originalFileName } =
      await allianceService.getMatchPhotoContent(
        resolved.ctx,
        resolved.unit,
        candidateProfileId,
        fileId,
        { requestOrigin }
      );

    const safeFileName = encodeURIComponent(originalFileName || "photo");
    const headers = new Headers();
    headers.set("Content-Type", contentType);
    headers.set("Content-Disposition", `inline; filename*=UTF-8''${safeFileName}`);
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Cache-Control", "private, max-age=300");

    return new NextResponse(new Uint8Array(buffer), { status: 200, headers });
  } catch (error) {
    const { status, body } = getErrorPayload(error);
    return NextResponse.json(body, { status });
  }
}

export async function handleAllianceActionPost(
  request: NextRequest,
  unitSlug: string | null
) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  try {
    assertProtectedMutation(
      request,
      resolved.ctx.user,
      "seeker-alliance-action",
      typeof body?.csrfToken === "string" ? body.csrfToken : null
    );

    const spoofed = detectSpoofedIdentityField(body);
    if (spoofed) {
      return NextResponse.json(
        {
          error: `Client-supplied identity field "${spoofed}" is not permitted.`,
          code: "FORBIDDEN_IDENTITY_OVERRIDE",
        },
        { status: 400 }
      );
    }

    const action = typeof body?.action === "string" ? (body.action.trim().toUpperCase() as AllianceActionType) : ("" as AllianceActionType);
    if (!VALID_ACTIONS.has(action)) {
      return NextResponse.json(
        { error: "Invalid Alliance action.", code: "INVALID_ACTION" },
        { status: 400 }
      );
    }

    const actorProfileId =
      typeof body?.actorProfileId === "string" ? body.actorProfileId : "";
    const targetProfileId =
      typeof body?.targetProfileId === "string" ? body.targetProfileId : "";

    const result = await allianceService.performAction(resolved.ctx, resolved.unit, {
      action,
      actorProfileId,
      targetProfileId,
    });
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    const { status, body: payload } = getErrorPayload(error);
    return NextResponse.json(payload, { status });
  }
}

export async function handleAllianceEventsGet(
  unitSlug: string | null,
  allianceId: string
) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    const result = await allianceService.getSharedEvents(
      resolved.ctx,
      resolved.unit,
      allianceId
    );
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    const { status, body } = getErrorPayload(error);
    return NextResponse.json(body, { status });
  }
}

export async function handleAllianceCommentsGet(
  unitSlug: string | null,
  allianceId: string
) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    const result = await allianceService.getPrivateComments(
      resolved.ctx,
      resolved.unit,
      allianceId
    );
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    const { status, body } = getErrorPayload(error);
    return NextResponse.json(body, { status });
  }
}

export async function handleAllianceCommentsPost(
  request: NextRequest,
  unitSlug: string | null,
  allianceId: string
) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  try {
    assertProtectedMutation(
      request,
      resolved.ctx.user,
      "seeker-alliance-comment",
      typeof body?.csrfToken === "string" ? body.csrfToken : null
    );

    const spoofed = detectSpoofedIdentityField(body);
    if (spoofed) {
      return NextResponse.json(
        {
          error: `Client-supplied identity field "${spoofed}" is not permitted.`,
          code: "FORBIDDEN_IDENTITY_OVERRIDE",
        },
        { status: 400 }
      );
    }

    const message = typeof body?.message === "string" ? body.message : "";
    const result = await allianceService.addPrivateComment(
      resolved.ctx,
      resolved.unit,
      allianceId,
      message
    );
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    const { status, body: payload } = getErrorPayload(error);
    return NextResponse.json(payload, { status });
  }
}

export async function handleAllianceCommentByIdPatch(
  request: NextRequest,
  unitSlug: string | null,
  allianceId: string,
  entryId: string
) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  try {
    assertProtectedMutation(
      request,
      resolved.ctx.user,
      "seeker-alliance-comment",
      typeof body?.csrfToken === "string" ? body.csrfToken : null
    );

    const spoofed = detectSpoofedIdentityField(body);
    if (spoofed) {
      return NextResponse.json(
        {
          error: `Client-supplied identity field "${spoofed}" is not permitted.`,
          code: "FORBIDDEN_IDENTITY_OVERRIDE",
        },
        { status: 400 }
      );
    }

    const message = typeof body?.message === "string" ? body.message : "";
    const result = await allianceService.updatePrivateComment(
      resolved.ctx,
      resolved.unit,
      allianceId,
      entryId,
      message
    );
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    const { status, body: payload } = getErrorPayload(error);
    return NextResponse.json(payload, { status });
  }
}

export async function handleAllianceCommentByIdDelete(
  request: NextRequest,
  unitSlug: string | null,
  allianceId: string,
  entryId: string
) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    assertProtectedMutation(request, resolved.ctx.user, "seeker-alliance-comment");
    const result = await allianceService.deletePrivateComment(
      resolved.ctx,
      resolved.unit,
      allianceId,
      entryId
    );
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    const { status, body: payload } = getErrorPayload(error);
    return NextResponse.json(payload, { status });
  }
}

export async function handleSharedProfileNotePost(
  request: NextRequest,
  unitSlug: string | null,
  profileId: string
) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  try {
    assertProtectedMutation(
      request,
      resolved.ctx.user,
      "seeker-alliance-comment",
      typeof body?.csrfToken === "string" ? body.csrfToken : null
    );

    const spoofed = detectSpoofedIdentityField(body);
    if (spoofed) {
      return NextResponse.json(
        {
          error: `Client-supplied identity field "${spoofed}" is not permitted.`,
          code: "FORBIDDEN_IDENTITY_OVERRIDE",
        },
        { status: 400 }
      );
    }

    const message = typeof body?.message === "string" ? body.message : "";
    const result = await allianceService.addPrivateNoteForProfile(
      resolved.ctx,
      resolved.unit,
      profileId,
      message
    );
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    const { status, body: payload } = getErrorPayload(error);
    return NextResponse.json(payload, { status });
  }
}
