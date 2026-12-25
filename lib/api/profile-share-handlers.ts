import { NextRequest, NextResponse } from "next/server";
import {
  assertProtectedMutation,
  assertSameOriginMutation,
  CsrfValidationError,
  issueCsrfToken,
} from "@/lib/auth/csrf";
import { extractObservedClientIp } from "@/lib/seeker/network-ip";
import { deriveEphemeralIpBucketKey } from "@/lib/seeker/share-token";
import { resolveDefaultLegacyUnit, resolveUnitBySlug } from "@/lib/vmv/unit-resolver";
import { profileShareService } from "@/services/profile-share.service";
import type { AnonymousNoteClientMetadata } from "@/types/profile-share";
import { resolveUnitSeekerApi } from "./unit-auth";

const SHARE_LINK_CSRF_SCOPE = "profile-share-link" as const;

const FORBIDDEN_SPOOF_FIELDS = [
  "senderId",
  "receiverId",
  "authorId",
  "authorUserId",
  "ownerUserId",
  "unitId",
  "yvUserId",
  "isAnonymous",
  "contributorLabel",
  "source",
  "deviceMetadata",
  "status",
  "scope",
  "tokenHash",
] as const;

function detectSpoofedField(body: Record<string, unknown>): string | null {
  for (const key of FORBIDDEN_SPOOF_FIELDS) {
    if (key in body && body[key] !== undefined) {
      return key;
    }
  }
  return null;
}

function getErrorResponse(error: unknown): NextResponse {
  if (error instanceof CsrfValidationError) {
    return NextResponse.json(
      { error: error.message, code: "CSRF_INVALID" },
      { status: 403 }
    );
  }
  const err = error as Error & {
    status?: number;
    code?: string;
    retryAfterSeconds?: number;
  };
  const status = err.status || 500;
  const headers = new Headers();
  if (status === 429 && err.retryAfterSeconds) {
    headers.set("Retry-After", String(err.retryAfterSeconds));
  }
  return NextResponse.json(
    {
      error: err.message || "Unexpected server error.",
      ...(err.code ? { code: err.code } : {}),
    },
    { status, headers }
  );
}

/**
 * Lists active public-note share links for the authenticated author on `profileId`,
 * along with a scoped CSRF token for creating or revoking links.
 * Never returns raw tokens or token hashes.
 */
export async function handleShareLinksGet(
  unitSlug: string | null,
  profileId: string
) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    const [activeLinks, savedPreferences] = await Promise.all([
      profileShareService.listActiveShareLinks(resolved.ctx, resolved.unit, profileId),
      profileShareService.getSavedSharePreferences(resolved.ctx, resolved.unit),
    ]);
    return NextResponse.json(
      {
        activeLinks,
        activeCount: activeLinks.length,
        shareProfilePreferences: savedPreferences,
        csrfToken: issueCsrfToken(resolved.ctx.user, SHARE_LINK_CSRF_SCOPE),
      },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      }
    );
  } catch (error) {
    return getErrorResponse(error);
  }
}

/**
 * Creates a new cryptographically secure, HMAC-signed public-note share link.
 */
export async function handleShareLinksPost(
  request: NextRequest,
  unitSlug: string | null,
  profileId: string
) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  let body: Record<string, unknown> = {};
  try {
    const rawText = await request.text();
    if (rawText.trim()) {
      body = JSON.parse(rawText) as Record<string, unknown>;
    }
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  try {
    assertProtectedMutation(
      request,
      resolved.ctx.user,
      SHARE_LINK_CSRF_SCOPE,
      typeof body?.csrfToken === "string" ? body.csrfToken : null
    );

    const spoofed = detectSpoofedField(body);
    if (spoofed) {
      return NextResponse.json(
        {
          error: `Client-supplied field "${spoofed}" is not permitted.`,
          code: "FORBIDDEN_IDENTITY_OVERRIDE",
        },
        { status: 400 }
      );
    }

    const mode = typeof body?.mode === "string" ? body.mode.trim().toLowerCase() : "";
    if (mode === "record_share") {
      const saved = await profileShareService.recordAuthorProfileShare(
        resolved.ctx,
        resolved.unit,
        profileId
      );
      return NextResponse.json(saved, {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      });
    }

    if (mode === "save_preferences") {
      const prefs = await profileShareService.saveSharePreferencesForAuthor(
        resolved.ctx,
        resolved.unit,
        profileId,
        body?.selectedItems
      );
      return NextResponse.json(
        { saved: Boolean(prefs), shareProfilePreferences: prefs },
        {
          status: 200,
          headers: { "Cache-Control": "no-store" },
        }
      );
    }

    const allowPublicNotes =
      typeof body?.allowPublicNotes === "boolean" ? body.allowPublicNotes : true;
    const selectedItems =
      body?.selectedItems && typeof body.selectedItems === "object"
        ? body.selectedItems
        : undefined;
    const replaceShareId =
      typeof body?.replaceShareId === "string" ? body.replaceShareId : null;
    const savePreferences = body?.savePreferences === true;

    const created = await profileShareService.createPublicNoteShareLink(
      resolved.ctx,
      resolved.unit,
      profileId,
      {
        allowPublicNotes,
        selectedItems,
        replaceShareId,
        savePreferences,
      }
    );
    return NextResponse.json(created, {
      status: 201,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return getErrorResponse(error);
  }
}

/**
 * Revokes all active public-note share links owned by the caller on `profileId`.
 */
export async function handleShareLinksDeleteAll(
  request: NextRequest,
  unitSlug: string | null,
  profileId: string
) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  let body: Record<string, unknown> = {};
  try {
    const rawText = await request.text();
    if (rawText.trim()) {
      body = JSON.parse(rawText) as Record<string, unknown>;
    }
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  try {
    assertProtectedMutation(
      request,
      resolved.ctx.user,
      SHARE_LINK_CSRF_SCOPE,
      typeof body?.csrfToken === "string" ? body.csrfToken : null
    );
    const result = await profileShareService.revokeAllShareLinks(
      resolved.ctx,
      resolved.unit,
      profileId
    );
    return NextResponse.json(result, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return getErrorResponse(error);
  }
}

/**
 * Updates selected info items and photos on an existing share link IN-PLACE without
 * changing its token, URL, or access permission mode.
 */
export async function handleShareLinkByIdPatch(
  request: NextRequest,
  unitSlug: string | null,
  profileId: string,
  shareId: string
) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  let body: Record<string, unknown> = {};
  try {
    const rawText = await request.text();
    if (rawText.trim()) {
      body = JSON.parse(rawText) as Record<string, unknown>;
    }
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  try {
    assertProtectedMutation(
      request,
      resolved.ctx.user,
      SHARE_LINK_CSRF_SCOPE,
      typeof body?.csrfToken === "string" ? body.csrfToken : null
    );

    const spoofed = detectSpoofedField(body);
    if (spoofed) {
      return NextResponse.json(
        {
          error: `Client-supplied field "${spoofed}" is not permitted.`,
          code: "FORBIDDEN_IDENTITY_OVERRIDE",
        },
        { status: 400 }
      );
    }

    const updated = await profileShareService.updateShareLinkContent(
      resolved.ctx,
      resolved.unit,
      profileId,
      shareId,
      {
        selectedItems: body?.selectedItems ?? null,
        savePreferences: body?.savePreferences === true,
      }
    );
    return NextResponse.json(updated, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return getErrorResponse(error);
  }
}

/**
 * Revokes a single public-note share link by opaque `shareId`.
 */
export async function handleShareLinkByIdDelete(
  request: NextRequest,
  unitSlug: string | null,
  profileId: string,
  shareId: string
) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    assertProtectedMutation(request, resolved.ctx.user, SHARE_LINK_CSRF_SCOPE);
    const result = await profileShareService.revokeShareLink(
      resolved.ctx,
      resolved.unit,
      profileId,
      shareId
    );
    return NextResponse.json(result, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return getErrorResponse(error);
  }
}

/**
 * Token-authorized anonymous note submission endpoint (no Yet Vast Auth account required).
 * Enforces same-origin validation, honeypot spam trap, rate limiting, token HMAC + hash
 * validation, sanitization, and zero leakage of existing notes or author identifiers.
 */
export async function handleAnonymousShareNotePost(
  request: NextRequest,
  unitSlug: string | null,
  profileId: string
) {
  try {
    assertSameOriginMutation(request);
  } catch (error) {
    return getErrorResponse(error);
  }

  const unit = unitSlug
    ? await resolveUnitBySlug(unitSlug)
    : await resolveDefaultLegacyUnit();
  if (!unit) {
    return NextResponse.json({ error: "Unit not found." }, { status: 404 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
  }

  const spoofed = detectSpoofedField(body);
  if (spoofed) {
    return NextResponse.json(
      {
        error: `Client-supplied field "${spoofed}" is not permitted.`,
        code: "FORBIDDEN_IDENTITY_OVERRIDE",
      },
      { status: 400 }
    );
  }

  const shareToken = typeof body.shareToken === "string" ? body.shareToken : "";
  const rawMessage = typeof body.message === "string" ? body.message : "";
  const clientMetadata =
    body.clientMetadata && typeof body.clientMetadata === "object"
      ? (body.clientMetadata as AnonymousNoteClientMetadata)
      : null;

  try {
    const observedIp = extractObservedClientIp(
      request.headers,
      (request as NextRequest & { ip?: string }).ip ?? null
    );
    const result = await profileShareService.submitAnonymousNote({
      unit,
      profileId,
      rawToken: shareToken,
      rawMessage,
      honeypot: body.honeypot,
      ipBucketKey: deriveEphemeralIpBucketKey(request.headers),
      observedIpAddress: observedIp.ipAddress,
      ipSource: observedIp.source,
      userAgentHeader: request.headers.get("user-agent"),
      refererHeader: request.headers.get("referer"),
      clientMetadata,
    });
    return NextResponse.json(result, {
      status: 201,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return getErrorResponse(error);
  }
}

/**
 * Token-authorized image photo streaming strictly for anonymous viewers holding an
 * active public-note share token bound to `(unit, profileId)`.
 */
export async function handleAnonymousSharePhotoGet(
  request: NextRequest,
  unitSlug: string | null,
  profileId: string,
  fileId: string
) {
  const unit = unitSlug
    ? await resolveUnitBySlug(unitSlug)
    : await resolveDefaultLegacyUnit();
  if (!unit) {
    return NextResponse.json({ error: "Unit not found." }, { status: 404 });
  }

  const rawToken = request.nextUrl.searchParams.get("share");
  try {
    const requestOrigin = new URL(request.url).origin;
    const { buffer, contentType, originalFileName } =
      await profileShareService.getSharedPhotoContentByToken(
        unit,
        profileId,
        fileId,
        rawToken,
        { requestOrigin }
      );

    const safeFileName = encodeURIComponent(originalFileName || "photo");
    const headers = new Headers();
    headers.set("Content-Type", contentType);
    headers.set("Content-Disposition", `inline; filename*=UTF-8''${safeFileName}`);
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Cache-Control", "private, no-store");
    headers.set("Referrer-Policy", "no-referrer");

    return new NextResponse(new Uint8Array(buffer), { status: 200, headers });
  } catch (error) {
    return getErrorResponse(error);
  }
}
