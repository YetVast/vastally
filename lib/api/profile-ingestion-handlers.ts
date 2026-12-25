import { NextRequest, NextResponse } from "next/server";
import { assertSameOriginMutation, CsrfValidationError } from "@/lib/auth/csrf";
import { isUnitAdminRole } from "@/lib/auth/rbac";
import type { VastRole } from "@/types/user";
import {
  profileIngestionService,
  type IngestionFileInput,
} from "@/services/profile-ingestion.service";
import { resolveUnitSeekerApi } from "./unit-auth";

const NO_STORE = { "Cache-Control": "no-store" } as const;

function errorResponse(error: unknown) {
  if (error instanceof CsrfValidationError) {
    return NextResponse.json(
      { error: error.message, code: "CSRF_INVALID" },
      { status: 403, headers: NO_STORE }
    );
  }
  const err = error as Error & {
    status?: number;
    code?: string;
    needsClientOcr?: boolean;
  };
  return NextResponse.json(
    {
      error: err.message || "Request failed.",
      ...(err.code ? { code: err.code } : {}),
      ...(err.needsClientOcr ? { needsClientOcr: true } : {}),
    },
    { status: err.status || 500, headers: NO_STORE }
  );
}

function assertAddProfileAllowed(
  unit: { features: { addProfileEnabled?: boolean } },
  role: VastRole | null | undefined
): NextResponse | null {
  if (unit.features.addProfileEnabled === false && !isUnitAdminRole(role)) {
    return NextResponse.json(
      { error: "Profile creation is currently disabled for this unit." },
      { status: 403, headers: NO_STORE }
    );
  }
  return null;
}

/**
 * POST /api/profiles/paste (and /api/units/[unitSlug]/profiles/paste)
 * Single Profile — Paste Text extraction and creation.
 */
export async function handleProfilePastePost(
  request: NextRequest,
  unitSlug: string | null
) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  const blocked = assertAddProfileAllowed(resolved.unit, resolved.ctx.user.role);
  if (blocked) return blocked;

  try {
    assertSameOriginMutation(request);
  } catch (err) {
    return errorResponse(err);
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
    // Strictly ignore any client-supplied ownerUserId, role, unitId, status, or tags.
    const result = await profileIngestionService.createProfileFromPasteText(
      resolved.ctx.user,
      {
        profileType: body?.profileType,
        text: body?.text,
        visibility: body?.visibility === "PRIVATE" ? "PRIVATE" : "PUBLIC",
        idempotencyKey:
          typeof body?.idempotencyKey === "string"
            ? body.idempotencyKey
            : undefined,
      },
      { unit: resolved.unit }
    );
    return NextResponse.json(result, {
      status: result.deduplicated ? 200 : 201,
      headers: NO_STORE,
    });
  } catch (err) {
    return errorResponse(err);
  }
}

/**
 * POST /api/profiles/single-file (and /api/units/[unitSlug]/profiles/single-file)
 * Single Profile — Upload exactly ONE image/PDF/DOCX file, extract, persist, return record.
 */
export async function handleProfileSingleFilePost(
  request: NextRequest,
  unitSlug: string | null
) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  const blocked = assertAddProfileAllowed(resolved.unit, resolved.ctx.user.role);
  if (blocked) return blocked;

  try {
    assertSameOriginMutation(request);
  } catch (err) {
    return errorResponse(err);
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Invalid multipart/form-data upload payload." },
      { status: 400, headers: NO_STORE }
    );
  }

  const allFiles = [
    ...formData.getAll("file"),
    ...formData.getAll("files[]"),
  ].filter((v): v is File => v instanceof File);

  if (allFiles.length === 0) {
    return NextResponse.json(
      { error: "Please select exactly one file to upload." },
      { status: 400, headers: NO_STORE }
    );
  }
  if (allFiles.length > 1) {
    return NextResponse.json(
      {
        error:
          "Single-profile upload accepts exactly ONE file. Use Add Multiple Profiles for bulk upload.",
      },
      { status: 400, headers: NO_STORE }
    );
  }

  const file = allFiles[0];
  const profileType = formData.get("profileType");
  const visibilityRaw = formData.get("visibility");
  const clientScannedPdfText = formData.get("scannedPdfOcrText");
  const idempotencyKey = formData.get("idempotencyKey");

  try {
    const fileInput: IngestionFileInput = {
      name: file.name,
      mimeType: file.type,
      size: file.size,
      buffer: Buffer.from(await file.arrayBuffer()),
    };

    const result = await profileIngestionService.createProfileFromSingleFile(
      resolved.ctx.user,
      {
        profileType,
        file: fileInput,
        visibility: visibilityRaw === "PRIVATE" ? "PRIVATE" : "PUBLIC",
        clientScannedPdfText:
          typeof clientScannedPdfText === "string"
            ? clientScannedPdfText
            : undefined,
        idempotencyKey:
          typeof idempotencyKey === "string" ? idempotencyKey : undefined,
      },
      { unit: resolved.unit }
    );
    return NextResponse.json(result, {
      status: result.deduplicated ? 200 : 201,
      headers: NO_STORE,
    });
  } catch (err) {
    return errorResponse(err);
  }
}

/**
 * GET /api/profiles/bulk-import (and /api/units/[unitSlug]/profiles/bulk-import)
 * Lists persisted DRAFT profiles accessible to the authenticated user within this unit.
 */
export async function handleBulkImportDraftsGet(unitSlug: string | null) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    const drafts = await profileIngestionService.listAccessibleDraftProfiles(
      resolved.ctx.user,
      resolved.unit
    );
    return NextResponse.json({ drafts }, { status: 200, headers: NO_STORE });
  } catch (err) {
    return errorResponse(err);
  }
}

/**
 * POST /api/profiles/bulk-import (and /api/units/[unitSlug]/profiles/bulk-import)
 * Batch sequential upload endpoint — processes each file and candidate record independently.
 */
export async function handleBulkImportBatchPost(
  request: NextRequest,
  unitSlug: string | null
) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  const blocked = assertAddProfileAllowed(resolved.unit, resolved.ctx.user.role);
  if (blocked) return blocked;

  try {
    assertSameOriginMutation(request);
  } catch (err) {
    return errorResponse(err);
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Invalid multipart/form-data upload payload." },
      { status: 400, headers: NO_STORE }
    );
  }

  const fileEntries = [
    ...formData.getAll("files[]"),
    ...formData.getAll("files"),
    ...formData.getAll("file"),
  ].filter((v): v is File => v instanceof File);

  if (fileEntries.length === 0) {
    return NextResponse.json(
      { error: "Please select one or more files for bulk import." },
      { status: 400, headers: NO_STORE }
    );
  }

  const batchIdRaw = formData.get("batchId");
  const batchId =
    typeof batchIdRaw === "string" && batchIdRaw.trim()
      ? batchIdRaw.trim().slice(0, 80)
      : undefined;

  try {
    const inputs: IngestionFileInput[] = await Promise.all(
      fileEntries.map(async (f) => ({
        name: f.name,
        mimeType: f.type,
        size: f.size,
        buffer: Buffer.from(await f.arrayBuffer()),
      }))
    );

    const summary = await profileIngestionService.processBulkImportBatch(
      resolved.ctx.user,
      inputs,
      { unit: resolved.unit, batchId }
    );
    return NextResponse.json(summary, { status: 200, headers: NO_STORE });
  } catch (err) {
    return errorResponse(err);
  }
}

/**
 * POST /api/profiles/bulk-import/item (and /api/units/[unitSlug]/profiles/bulk-import/item)
 * Processes ONE uploaded file sequentially from the bulk-import queue so the UI shows
 * live per-item progress and guarantees partial success across large batches.
 */
export async function handleBulkImportItemPost(
  request: NextRequest,
  unitSlug: string | null
) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  const blocked = assertAddProfileAllowed(resolved.unit, resolved.ctx.user.role);
  if (blocked) return blocked;

  try {
    assertSameOriginMutation(request);
  } catch (err) {
    return errorResponse(err);
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Invalid multipart/form-data upload payload." },
      { status: 400, headers: NO_STORE }
    );
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json(
      { error: "Missing file field in bulk import item request." },
      { status: 400, headers: NO_STORE }
    );
  }

  const batchIdRaw = formData.get("batchId");
  const scannedOcrRaw = formData.get("scannedPdfOcrText");

  try {
    const outcome = await profileIngestionService.processBulkImportFile(
      resolved.ctx.user,
      {
        file: {
          name: file.name,
          mimeType: file.type,
          size: file.size,
          buffer: Buffer.from(await file.arrayBuffer()),
        },
        batchId:
          typeof batchIdRaw === "string" && batchIdRaw.trim()
            ? batchIdRaw.trim().slice(0, 80)
            : undefined,
        clientScannedPdfText:
          typeof scannedOcrRaw === "string" ? scannedOcrRaw : undefined,
      },
      { unit: resolved.unit }
    );
    return NextResponse.json(outcome, { status: 200, headers: NO_STORE });
  } catch (err) {
    return errorResponse(err);
  }
}
