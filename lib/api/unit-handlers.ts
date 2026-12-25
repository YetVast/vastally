import { NextRequest, NextResponse } from "next/server";
import { assertProtectedMutation } from "@/lib/auth/csrf";
import { parseModerationStatusParam } from "@/lib/seeker/status";
import { isUnitAdminRole } from "@/lib/auth/rbac";
import { getUnitDataPlane } from "@/lib/db";
import { detectDocumentType } from "@/lib/document-processing/extraction/documentExtractor";
import {
  deleteSeekerDocumentFromGitHub,
  fetchGitHubFileContent,
  getUnitAppDataPrefix,
  isPathWithinSeekerFolder,
  isPathWithinUnitBoundary,
  isUnitPublicSelectionImagePath,
  uploadSeekerDocumentsToGitHub,
} from "@/lib/github/github-storage";
import {
  buildCentralGitHubConnectErrorPayload,
  checkGitHubConnectionStatus,
  classifyGitHubStorageError,
  DATA_REPO_NAME,
  disconnectAdminGitHub,
  provisionVmvRepository,
} from "@/lib/github/github-storage-auth";
import { discoverVmvIdentity } from "@/lib/auth/oauth";
import { getDocumentStorage } from "@/lib/storage";
import {
  assertSafeTestDataEnvironment,
  TestDataEnvironmentError,
} from "@/lib/test-data/environment";
import { isValidTestDataModuleId } from "@/lib/test-data/modules";
import { adminConfigService } from "@/services/admin-config.service";
import { adminProfilesService } from "@/services/admin-profiles.service";
import { moderationService } from "@/services/moderation.service";
import { notificationService } from "@/services/notification.service";
import { profileService } from "@/services/profile.service";
import { seekerFileService } from "@/services/seeker-file.service";
import { seekerSubmissionService } from "@/services/seeker-submission.service";
import { SeekerDuplicateError, seekerService } from "@/services/seeker.service";
import { sanitizeSeekerForClient } from "@/services/profile-ingestion.service";
import { submissionService } from "@/services/submission.service";
import { testSeedService } from "@/services/test-seed.service";
import { CreationSource, ProfileStatus } from "@/types/profile";
import { SeekerDocumentFile, SeekerSubmissionStatus } from "@/types/seeker";
import { SubmissionStatus } from "@/types/submission";
import { requireVmvAdminApi } from "./vmv-auth";
import {
  resolveUnitAdminApi,
  resolveUnitForPublicApi,
  resolveUnitSeekerApi,
} from "./unit-auth";

const MAX_LEGACY_UPLOAD_BYTES = 15 * 1024 * 1024;
const MAX_SEEKER_FILES = 7;
const MAX_SEEKER_FILE_BYTES = 15 * 1024 * 1024;
const MAX_SEEKER_TOTAL_BYTES = 50 * 1024 * 1024;
const ALLOWED_SEEKER_MIMES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
]);

function getErrorStatus(error: unknown, fallback = 500): number {
  return (
    (error as { status?: number; httpStatus?: number })?.status ||
    (error as { httpStatus?: number })?.httpStatus ||
    fallback
  );
}

function hasValidMagicBytes(bytes: Uint8Array, mimeType: string): boolean {
  if (bytes.length < 4) return false;
  if (mimeType === "application/pdf") {
    return bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
  }
  if (mimeType === "image/jpeg" || mimeType === "image/jpg") {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mimeType === "image/png") {
    return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  }
  if (mimeType === "image/gif") {
    return bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38;
  }
  if (mimeType === "image/webp" && bytes.length >= 12) {
    return (
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }
  return false;
}

function isDeploymentProduction(): boolean {
  return (
    process.env.NODE_ENV === "production" ||
    process.env.VERCEL_ENV === "production" ||
    process.env.APP_ENV === "production" ||
    process.env.VASTALLY_ENV === "production"
  );
}

// ---------- Public Unit Feed & Config ----------

export async function handleFeedGet(request: NextRequest, unitSlug: string | null) {
  const resolved = await resolveUnitForPublicApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  if (resolved.unit.features.publicFeedEnabled === false) {
    return NextResponse.json(
      { error: "Public feed is currently disabled for this unit." },
      { status: 403 }
    );
  }

  try {
    const searchParams = request.nextUrl.searchParams;
    const search = searchParams.get("search") || undefined;
    const page = parseInt(searchParams.get("page") || "1", 10);
    const limit = parseInt(searchParams.get("limit") || "12", 10);

    const store = getUnitDataPlane(resolved.unit).profiles;
    const result = await store.listPublicProfiles({ search, page, limit });
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}

export async function handleConfigGet(unitSlug: string | null) {
  const resolved = await resolveUnitForPublicApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    const config = await adminConfigService.getPublicConfig(resolved.unit);
    return NextResponse.json({ config }, { status: 200 });
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}

export async function handleConfigImageGet(request: NextRequest, unitSlug: string | null) {
  const resolved = await resolveUnitSeekerApi(unitSlug, { allowSuspendedForVmvAdmin: true });
  if (!resolved.ok) return resolved.response;

  const slot = request.nextUrl.searchParams.get("slot");
  if (slot !== "bride" && slot !== "groom") {
    return NextResponse.json({ error: "Invalid image slot." }, { status: 400 });
  }

  try {
    const cfg = await getUnitDataPlane(resolved.unit).config.getConfig();
    const storagePath =
      slot === "bride"
        ? cfg?.brideSelectionImageStoragePath
        : cfg?.groomSelectionImageStoragePath;

    if (!storagePath) {
      return NextResponse.json({ error: "Image not configured." }, { status: 404 });
    }

    const storage = getDocumentStorage(resolved.unit);
    const file = await storage.getDocument(storagePath);
    if (!file) {
      return NextResponse.json({ error: "Image file not found." }, { status: 404 });
    }

    const headers = new Headers();
    headers.set("Content-Type", file.mimeType || "image/png");
    headers.set("Content-Disposition", `inline; filename="${encodeURIComponent(file.fileName)}"`);
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Cache-Control", "private, max-age=300");

    return new NextResponse(new Uint8Array(file.buffer), { status: 200, headers });
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}

// ---------- Seeker & User Workflows ----------

export async function handleNotificationsGet(unitSlug: string | null) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    const notifications = await notificationService.listUserNotifications(
      resolved.ctx.user,
      resolved.unit
    );
    return NextResponse.json({ notifications }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleNotificationsPost(request: NextRequest, unitSlug: string | null) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    const body = await request.json();
    const { notificationId } = body;
    if (!notificationId) {
      return NextResponse.json({ error: "notificationId is required" }, { status: 400 });
    }
    await notificationService.markUserNotificationAsRead(
      resolved.ctx.user,
      notificationId,
      resolved.unit
    );
    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleProfilesGet(unitSlug: string | null) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    const profile = await profileService.getOwnProfile(resolved.ctx.user, resolved.unit);
    return NextResponse.json({ profile }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleProfilesPost(request: NextRequest, unitSlug: string | null) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    const body = await request.json();
    const profile = await profileService.createProfile(resolved.ctx.user, body, resolved.unit);
    return NextResponse.json({ profile }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleProfileByIdGet(unitSlug: string | null, profileId: string) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    const profile = await profileService.getProfileById(
      profileId,
      resolved.ctx.user,
      resolved.unit
    );
    return NextResponse.json({ profile }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleProfileByIdPut(
  request: NextRequest,
  unitSlug: string | null,
  profileId: string
) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    const body = await request.json();
    const profile = await profileService.updateProfile(
      profileId,
      resolved.ctx.user,
      body,
      resolved.unit
    );
    return NextResponse.json({ profile }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleProfileByIdDelete(unitSlug: string | null, profileId: string) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    await profileService.deleteProfile(profileId, resolved.ctx.user, resolved.unit);
    return NextResponse.json(
      { success: true, message: "Profile deleted successfully" },
      { status: 200 }
    );
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleSeekersGet(unitSlug: string | null) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    const seekers = isUnitAdminRole(resolved.ctx.user.role)
      ? await seekerService.listSeekers(resolved.ctx.user, resolved.unit)
      : await seekerService.listOwnSeekers(resolved.ctx.user, resolved.unit);
    return NextResponse.json({ seekers }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleSeekersPost(request: NextRequest, unitSlug: string | null) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  if (
    resolved.unit.features.addProfileEnabled === false &&
    !isUnitAdminRole(resolved.ctx.user.role)
  ) {
    return NextResponse.json(
      { error: "Profile creation is currently disabled for this unit." },
      { status: 403 }
    );
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  try {
    const requestedVisibility =
      body?.visibility === "PRIVATE" ? ("PRIVATE" as const) : ("PUBLIC" as const);
    const result = await seekerService.createSeeker(
      resolved.ctx.user,
      {
        profileType: body?.profileType as "BRIDE" | "GROOM",
        firstName: body?.firstName as string,
        surname: body?.surname as string,
        dateOfBirth: body?.dateOfBirth as string,
        timeOfBirth: body?.timeOfBirth as string,
        seekerEmail: body?.seekerEmail as string | undefined,
        visibility: requestedVisibility,
        idempotencyKey:
          typeof body?.idempotencyKey === "string"
            ? body.idempotencyKey
            : undefined,
      },
      { unit: resolved.unit }
    );

    const { deduplicated, ...seeker } = result;
    return NextResponse.json(
      { seeker, ...(deduplicated ? { deduplicated: true } : {}) },
      { status: deduplicated ? 200 : 201 }
    );
  } catch (error) {
    if (error instanceof SeekerDuplicateError) {
      return NextResponse.json(error.payload, { status: 409 });
    }
    const err = error as Error & {
      status?: number;
      code?: string;
      fieldErrors?: Record<string, string>;
    };
    return NextResponse.json(
      {
        error: err.message,
        ...(err.code ? { code: err.code } : {}),
        ...(err.fieldErrors ? { fieldErrors: err.fieldErrors } : {}),
      },
      { status: err.status || 500 }
    );
  }
}

export async function handleSeekerByIdGet(unitSlug: string | null, seekerUniqueId: string) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    const seeker = await seekerService.getSeekerForEdit(
      seekerUniqueId,
      resolved.ctx.user,
      resolved.unit
    );
    return NextResponse.json({ seeker: sanitizeSeekerForClient(seeker) }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleSeekerByIdPut(
  request: NextRequest,
  unitSlug: string | null,
  seekerUniqueId: string
) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  let body: {
    biodata?: Parameters<typeof seekerService.updateSeekerBiodata>[2];
    profileType?: unknown;
    dateOfBirth?: unknown;
    timeOfBirth?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  if (!body?.biodata) {
    return NextResponse.json({ error: "biodata payload is required." }, { status: 400 });
  }

  try {
    const seeker = await seekerService.updateSeekerBiodata(
      seekerUniqueId,
      resolved.ctx.user,
      body.biodata,
      resolved.unit,
      {
        ...(body.profileType !== undefined ? { profileType: body.profileType } : {}),
        ...(body.dateOfBirth !== undefined ? { dateOfBirth: body.dateOfBirth } : {}),
        ...(body.timeOfBirth !== undefined ? { timeOfBirth: body.timeOfBirth } : {}),
      }
    );
    return NextResponse.json({ seeker: sanitizeSeekerForClient(seeker) }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleSeekerByIdPatch(
  request: NextRequest,
  unitSlug: string | null,
  seekerUniqueId: string
) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  let body: { status?: unknown; csrfToken?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  try {
    assertProtectedMutation(
      request,
      resolved.ctx.user,
      "seeker-profile-status",
      typeof body?.csrfToken === "string" ? body.csrfToken : null
    );
    const statusVal = parseModerationStatusParam(body?.status);
    if (!statusVal) {
      return NextResponse.json(
        { error: 'status must be "NOT_VERIFIED", "VERIFIED", or "IGNORED".' },
        { status: 400 }
      );
    }
    const result = await seekerService.updateSeekerStatus(
      seekerUniqueId,
      resolved.ctx.user,
      statusVal,
      resolved.unit
    );
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleSeekerByIdDelete(
  request: NextRequest,
  unitSlug: string | null,
  seekerUniqueId: string
) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    assertProtectedMutation(request, resolved.ctx.user, "seeker-profile-status");
    const result = await seekerService.softDeleteSeeker(
      seekerUniqueId,
      resolved.ctx.user,
      resolved.unit
    );
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleSeekerFilesGet(
  request: NextRequest,
  unitSlug: string | null,
  seekerUniqueId: string
) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    const requestOrigin = new URL(request.url).origin;
    const result = await seekerFileService.listFiles(
      seekerUniqueId,
      resolved.ctx,
      resolved.unit,
      { requestOrigin }
    );
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      {
        error: (error as Error).message,
        ...((error as { code?: string }).code
          ? { code: (error as { code?: string }).code }
          : {}),
      },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleSeekerFilesPost(
  request: NextRequest,
  unitSlug: string | null,
  seekerUniqueId: string
) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    const formData = await request.formData();
    // Security invariant: ignore any client-supplied seekerId, unitId, repo, owner, or githubPath.
    const multiFiles = formData.getAll("files[]").filter((v): v is File => v instanceof File);
    const singleFile = formData.get("file");
    const fileEntries =
      multiFiles.length > 0
        ? multiFiles
        : singleFile instanceof File
          ? [singleFile]
          : [];

    if (fileEntries.length === 0) {
      return NextResponse.json(
        { error: "Please select at least one file to upload." },
        { status: 400 }
      );
    }

    const incoming = await Promise.all(
      fileEntries.map(async (file) => ({
        name: file.name,
        mimeType: file.type,
        size: file.size,
        buffer: Buffer.from(await file.arrayBuffer()),
      }))
    );

    const requestOrigin = new URL(request.url).origin;
    const result = await seekerFileService.uploadFiles(
      seekerUniqueId,
      incoming,
      resolved.ctx,
      resolved.unit,
      { requestOrigin }
    );
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      {
        error: (error as Error).message,
        ...((error as { code?: string }).code
          ? { code: (error as { code?: string }).code }
          : {}),
      },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleSeekerFileByIdGet(
  request: NextRequest,
  unitSlug: string | null,
  seekerUniqueId: string,
  fileId: string
) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    const requestOrigin = new URL(request.url).origin;
    const { buffer, contentType, file } = await seekerFileService.getFileContentForPreview(
      seekerUniqueId,
      fileId,
      resolved.ctx,
      resolved.unit,
      { requestOrigin }
    );

    const safeFileName = encodeURIComponent(file.originalFileName || file.storedFileName);
    const headers = new Headers();
    headers.set("Content-Type", contentType);
    headers.set("Content-Disposition", `inline; filename*=UTF-8''${safeFileName}`);
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("X-Frame-Options", "SAMEORIGIN");
    headers.set("Content-Security-Policy", "frame-ancestors 'self'");
    headers.set("Cache-Control", "private, no-cache, no-store, must-revalidate");

    return new NextResponse(new Uint8Array(buffer), { status: 200, headers });
  } catch (error) {
    return NextResponse.json(
      {
        error: (error as Error).message,
        ...((error as { code?: string }).code
          ? { code: (error as { code?: string }).code }
          : {}),
      },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleSeekerFileByIdDelete(
  request: NextRequest,
  unitSlug: string | null,
  seekerUniqueId: string,
  fileId: string
) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    const requestOrigin = new URL(request.url).origin;
    const result = await seekerFileService.deleteFile(
      seekerUniqueId,
      fileId,
      resolved.ctx,
      resolved.unit,
      { requestOrigin }
    );
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      {
        error: (error as Error).message,
        ...((error as { code?: string }).code
          ? { code: (error as { code?: string }).code }
          : {}),
      },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleSeekerSubmissionsGet(unitSlug: string | null) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    const submission = await seekerSubmissionService.getOwnSubmission(
      resolved.ctx.user,
      resolved.unit
    );
    return NextResponse.json({ submission }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleSeekerSubmissionsPost(
  request: NextRequest,
  unitSlug: string | null
) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  if (
    resolved.unit.features.seekerOnboardingEnabled === false &&
    !isUnitAdminRole(resolved.ctx.user.role)
  ) {
    return NextResponse.json(
      { error: "Seeker onboarding is currently disabled for this unit." },
      { status: 403 }
    );
  }

  try {
    const body = await request.json();
    const { selection, candidateName, isTestSubmission } = body;

    if (!selection || !candidateName) {
      return NextResponse.json(
        { error: "selection and candidateName are required." },
        { status: 400 }
      );
    }

    if (!["LOOKING_FOR_BRIDE", "LOOKING_FOR_GROOM"].includes(selection)) {
      return NextResponse.json({ error: "Invalid selection value." }, { status: 400 });
    }

    const allowedTestFlag =
      isUnitAdminRole(resolved.ctx.user.role) && Boolean(isTestSubmission);

    const submission = await seekerSubmissionService.createSubmission(
      resolved.ctx.user,
      {
        selection,
        candidateName,
        isTestSubmission: allowedTestFlag,
      },
      resolved.unit
    );

    return NextResponse.json({ submission }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleSeekerSubmissionByIdGet(
  unitSlug: string | null,
  submissionId: string
) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    const submission = await seekerSubmissionService.getSubmissionById(
      submissionId,
      resolved.ctx.user,
      resolved.unit
    );
    return NextResponse.json({ submission }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleSeekerUploadPost(request: NextRequest, unitSlug: string | null) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  if (
    resolved.unit.features.seekerOnboardingEnabled === false &&
    !isUnitAdminRole(resolved.ctx.user.role)
  ) {
    return NextResponse.json(
      { error: "Seeker onboarding is currently disabled for this unit." },
      { status: 403 }
    );
  }

  let lockedSubmissionId: string | null = null;

  try {
    const formData = await request.formData();
    const submissionId = formData.get("submissionId") as string | null;
    if (!submissionId) {
      return NextResponse.json({ error: "submissionId is required." }, { status: 400 });
    }

    const submission = await seekerSubmissionService.getSubmissionById(
      submissionId,
      resolved.ctx.user,
      resolved.unit
    );
    if (submission.profileStatus !== "DRAFT") {
      return NextResponse.json(
        { error: `Cannot upload to submission in status: ${submission.profileStatus}` },
        { status: 409 }
      );
    }

    const fileEntries = formData.getAll("files[]") as File[];
    if (fileEntries.length === 0) {
      return NextResponse.json({ error: "At least one file is required." }, { status: 400 });
    }
    if (fileEntries.length > MAX_SEEKER_FILES) {
      return NextResponse.json(
        { error: `Maximum ${MAX_SEEKER_FILES} files allowed per submission.` },
        { status: 400 }
      );
    }

    let totalSize = 0;
    const filesForUpload: Array<{
      name: string;
      mimeType: string;
      size: number;
      base64Content: string;
    }> = [];

    for (const file of fileEntries) {
      if (!ALLOWED_SEEKER_MIMES.has(file.type)) {
        return NextResponse.json(
          {
            error: `File "${file.name}" has an unsupported type: ${file.type}. Allowed: PDF, JPG, PNG, WebP.`,
          },
          { status: 400 }
        );
      }
      if (file.size === 0) {
        return NextResponse.json({ error: `File "${file.name}" is empty.` }, { status: 400 });
      }
      if (file.size > MAX_SEEKER_FILE_BYTES) {
        return NextResponse.json(
          { error: `File "${file.name}" exceeds the 15MB per-file size limit.` },
          { status: 400 }
        );
      }
      totalSize += file.size;
      if (totalSize > MAX_SEEKER_TOTAL_BYTES) {
        return NextResponse.json(
          { error: "Total upload size across all files exceeds the 50MB limit." },
          { status: 400 }
        );
      }

      const arrayBuffer = await file.arrayBuffer();
      const bytes = new Uint8Array(arrayBuffer);
      if (!hasValidMagicBytes(bytes, file.type)) {
        return NextResponse.json(
          { error: `File "${file.name}" contents do not match declared type ${file.type}.` },
          { status: 400 }
        );
      }

      filesForUpload.push({
        name: file.name,
        mimeType: file.type,
        size: file.size,
        base64Content: Buffer.from(arrayBuffer).toString("base64"),
      });
    }

    await seekerSubmissionService.markUploading(submissionId, resolved.ctx.user, resolved.unit);
    lockedSubmissionId = submissionId;

    const uploadResult = await uploadSeekerDocumentsToGitHub(submissionId, filesForUpload, {
      isTest: submission.isTestSubmission,
      verifyPrivateRepo: true,
      unit: resolved.unit,
    });

    const documentPaths: SeekerDocumentFile[] = uploadResult.files.map((f) => ({
      originalFileName: f.originalFileName,
      storedFileName: f.storedFileName,
      githubPath: f.githubPath,
      mimeType: f.mimeType,
      fileSize: f.fileSize,
      fileIndex: f.fileIndex,
      uploadedAt: f.uploadedAt,
    }));

    const finalized = await seekerSubmissionService.finalizeSubmission(
      submissionId,
      resolved.ctx.user,
      documentPaths,
      uploadResult.repository,
      resolved.unit
    );

    return NextResponse.json({ submission: finalized }, { status: 200 });
  } catch (error) {
    if (lockedSubmissionId) {
      await seekerSubmissionService
        .revertToDraft(lockedSubmissionId, resolved.ctx.user, resolved.unit)
        .catch(() => {});
    }
    return NextResponse.json(
      { error: (error as Error).message },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleSubmissionsGet(unitSlug: string | null) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    const submissions = await submissionService.listUserSubmissions(
      resolved.ctx.user,
      resolved.unit
    );
    return NextResponse.json({ submissions }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleSubmissionsPost(request: NextRequest, unitSlug: string | null) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  if (
    resolved.unit.features.documentSubmissionsEnabled === false &&
    !isUnitAdminRole(resolved.ctx.user.role)
  ) {
    return NextResponse.json(
      { error: "Document submissions are currently disabled for this unit." },
      { status: 403 }
    );
  }

  try {
    const body = await request.json();
    const submission = await submissionService.createSubmission(
      resolved.ctx.user,
      body,
      resolved.unit
    );
    return NextResponse.json({ submission }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleSubmissionByIdGet(
  unitSlug: string | null,
  submissionId: string
) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    const submission = await submissionService.getSubmissionById(
      submissionId,
      resolved.ctx.user,
      resolved.unit
    );
    return NextResponse.json({ submission }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleSubmissionDocumentGet(
  unitSlug: string | null,
  submissionId: string
) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    const submission = await submissionService.getSubmissionById(
      submissionId,
      resolved.ctx.user,
      resolved.unit
    );

    if (!submission.documentStoragePath) {
      return NextResponse.json(
        { error: "No document stored for this submission" },
        { status: 404 }
      );
    }

    const storage = getDocumentStorage(resolved.unit);
    const doc = await storage.getDocument(submission.documentStoragePath);
    if (!doc) {
      return NextResponse.json({ error: "Stored document file not found" }, { status: 404 });
    }

    const headers = new Headers();
    headers.set("Content-Type", doc.mimeType || "application/octet-stream");
    headers.set(
      "Content-Disposition",
      `inline; filename="${encodeURIComponent(doc.fileName || "document")}"`
    );
    headers.set("Cache-Control", "private, no-cache, no-store, must-revalidate");
    headers.set("X-Content-Type-Options", "nosniff");

    return new NextResponse(new Uint8Array(doc.buffer), { status: 200, headers });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleUploadPost(request: NextRequest, unitSlug: string | null) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  if (
    resolved.unit.features.documentSubmissionsEnabled === false &&
    !isUnitAdminRole(resolved.ctx.user.role)
  ) {
    return NextResponse.json(
      { error: "Document uploads are currently disabled for this unit." },
      { status: 403 }
    );
  }

  try {
    const formData = await request.formData();
    const file = formData.get("file") as File | null;
    if (!file) {
      return NextResponse.json({ error: "No file uploaded." }, { status: 400 });
    }
    if (file.size > MAX_LEGACY_UPLOAD_BYTES) {
      return NextResponse.json({ error: "File exceeds 15MB limit." }, { status: 400 });
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const docType = detectDocumentType(new Uint8Array(buffer), file.type, file.name);
    if (docType === "unknown") {
      return NextResponse.json(
        { error: "Invalid document format. Only PDF, JPEG, and PNG files are allowed." },
        { status: 400 }
      );
    }

    const storage = getDocumentStorage(resolved.unit);
    const storagePath = await storage.saveDocument(
      buffer,
      file.name,
      file.type || "application/octet-stream",
      resolved.ctx.userId
    );

    return NextResponse.json(
      {
        storagePath,
        fileName: file.name,
        fileSize: file.size,
        mimeType: file.type,
      },
      { status: 201 }
    );
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}

export async function handleGitHubContentGet(request: NextRequest, unitSlug: string | null) {
  const resolved = await resolveUnitSeekerApi(unitSlug, { allowSuspendedForVmvAdmin: true });
  if (!resolved.ok) return resolved.response;

  const filePath = request.nextUrl.searchParams.get("path");
  if (!filePath) {
    return NextResponse.json({ error: "path parameter is required" }, { status: 400 });
  }

  if (!filePath.startsWith("appData/") || filePath.includes("..") || filePath.includes("\\")) {
    return NextResponse.json({ error: "Invalid path" }, { status: 400 });
  }

  const unitPrefix = getUnitAppDataPrefix(resolved.unit);
  if (unitPrefix === "appData") {
    if (filePath.startsWith("appData/units/")) {
      return NextResponse.json(
        { error: "Forbidden: Cross-unit file access denied." },
        { status: 403 }
      );
    }
  } else if (!filePath.startsWith(`${unitPrefix}/`)) {
    return NextResponse.json(
      { error: "Forbidden: Cross-unit file access denied." },
      { status: 403 }
    );
  }

  const isConfigAsset = isUnitPublicSelectionImagePath(filePath, resolved.unit);
  const isVmvOrAssignedUnitAdmin =
    resolved.ctx.platformRole === "VMV_ADMIN" ||
    (resolved.ctx.platformRole === "UNIT_ADMIN" &&
      resolved.ctx.assignedUnitIds.includes(resolved.unit.unitId));

  let isSeekerOwner = false;
  if (!isConfigAsset && !isVmvOrAssignedUnitAdmin) {
    // Allow a seeker to read strictly their own seeker folder (canonical or linked pending ID) or submitted document.
    const candidateFolderIds = new Set<string>([resolved.ctx.userId]);
    if (resolved.seeker?.seekerId) candidateFolderIds.add(resolved.seeker.seekerId);
    if (resolved.seeker?.previousPendingSeekerId) {
      candidateFolderIds.add(resolved.seeker.previousPendingSeekerId);
    }

    for (const folderId of candidateFolderIds) {
      if (isPathWithinSeekerFolder(filePath, folderId, resolved.unit)) {
        isSeekerOwner = true;
        break;
      }
    }

    if (!isSeekerOwner && isPathWithinUnitBoundary(filePath, resolved.unit)) {
      const ownSubmission = await seekerSubmissionService
        .getOwnSubmission(resolved.ctx.user, resolved.unit)
        .catch(() => null);
      if (
        ownSubmission &&
        ownSubmission.uid === resolved.ctx.userId &&
        ownSubmission.documentPaths.some((doc) => doc.githubPath === filePath)
      ) {
        isSeekerOwner = true;
      }
    }
  }

  if (!isConfigAsset && !isVmvOrAssignedUnitAdmin && !isSeekerOwner) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const fileResult = await fetchGitHubFileContent(filePath, resolved.unit);
    if (!fileResult) {
      return NextResponse.json({ error: "File not found" }, { status: 404 });
    }

    const fileName = encodeURIComponent(filePath.split("/").pop() || "document");
    const headers = new Headers();
    headers.set("Content-Type", fileResult.contentType);
    headers.set("Content-Disposition", `inline; filename="${fileName}"`);
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set(
      "Cache-Control",
      isConfigAsset ? "private, max-age=300" : "private, no-cache, no-store, must-revalidate"
    );

    return new NextResponse(new Uint8Array(fileResult.buffer), { status: 200, headers });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: getErrorStatus(error) }
    );
  }
}

/**
 * Deletes a single permitted document belonging to a seeker's own submission
 * (or performed by VMV_ADMIN / assigned UNIT_ADMIN). Never trusts client paths outside
 * the verified submission's recorded `documentPaths`.
 */
export async function handleSeekerSubmissionDelete(
  request: NextRequest,
  unitSlug: string | null,
  submissionId: string,
) {
  const resolved = await resolveUnitSeekerApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    const submission = await seekerSubmissionService.getSubmissionById(
      submissionId,
      resolved.ctx.user,
      resolved.unit,
    );
    const targetPath = request.nextUrl.searchParams.get("path");
    if (!targetPath) {
      return NextResponse.json(
        { error: "path query parameter is required to delete a document." },
        { status: 400 },
      );
    }

    const match = submission.documentPaths.find((doc) => doc.githubPath === targetPath);
    if (!match) {
      return NextResponse.json(
        { error: "Forbidden: document does not belong to this submission." },
        { status: 403 },
      );
    }

    if (!isPathWithinUnitBoundary(match.githubPath, resolved.unit)) {
      return NextResponse.json(
        { error: "Forbidden: cross-unit document deletion denied." },
        { status: 403 },
      );
    }

    await deleteSeekerDocumentFromGitHub(match.githubPath, resolved.unit);

    const remainingDocs = submission.documentPaths.filter(
      (doc) => doc.githubPath !== match.githubPath,
    );
    const store = getUnitDataPlane(resolved.unit).seekerSubmissions;
    const updated = {
      ...submission,
      documentPaths: remainingDocs,
      documentCount: remainingDocs.length,
      updatedAt: new Date().toISOString(),
    };
    await store.saveSubmission(updated);

    return NextResponse.json({ deleted: true, submission: updated }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: getErrorStatus(error) },
    );
  }
}

// ---------- VMVAdmin Central Storage Status & Provisioning ----------

export async function handleGitHubConnectGet(request: NextRequest, _unitSlug: string | null) {
  const auth = await requireVmvAdminApi();
  if (!auth.ok) return auth.response;

  const requestOrigin = new URL(request.url).origin;
  let applicationId: string | undefined;
  try {
    applicationId = (await discoverVmvIdentity({ requestOrigin })).identity.applicationId;
  } catch {
    applicationId = undefined;
  }

  return NextResponse.json(
    {
      error:
        "VMV uses Yet Vast-Owned central storage managed by Yet Vast Auth. Individual GitHub account connections are not required.",
      code: "CENTRAL_PAT_MODE_ACTIVE",
      category: "CONFIGURATION_ERROR",
      ...(applicationId ? { applicationId } : {}),
      remediation:
        "Ensure YETVAST_AUTH_CLIENT_SECRET is set on VMV and YVSApps_Data_VastMatchesVerse is assigned to this application in Yet Vast Auth Admin.",
    },
    { status: 409 },
  );
}

export async function handleGitHubConnectionGet(_unitSlug: string | null, request?: NextRequest) {
  const auth = await requireVmvAdminApi();
  if (!auth.ok) return auth.response;

  try {
    const requestOrigin = request ? new URL(request.url).origin : undefined;
    const status = await checkGitHubConnectionStatus(requestOrigin, undefined, auth.ctx.userId);
    return NextResponse.json(status, { status: 200 });
  } catch (error) {
    const classified = classifyGitHubStorageError(error);
    return NextResponse.json(
      buildCentralGitHubConnectErrorPayload(classified, {
        yvUserId: auth.ctx.userId,
        repoName: DATA_REPO_NAME,
      }),
      { status: classified.httpStatus },
    );
  }
}

export async function handleGitHubConnectionDelete(_unitSlug: string | null) {
  const auth = await requireVmvAdminApi();
  if (!auth.ok) return auth.response;

  try {
    await disconnectAdminGitHub();
    return NextResponse.json({ disconnected: true }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleGitHubRepoCreatePost(_unitSlug: string | null, request?: NextRequest) {
  const auth = await requireVmvAdminApi();
  if (!auth.ok) return auth.response;

  try {
    const requestOrigin = request ? new URL(request.url).origin : undefined;
    const result = await provisionVmvRepository(requestOrigin);
    const status = await checkGitHubConnectionStatus(requestOrigin, undefined, auth.ctx.userId);
    return NextResponse.json(
      {
        success: true,
        alreadyExists: result.alreadyExists,
        status,
        repository: {
          id: result.repository.id,
          name: result.repository.name,
          private: result.repository.private,
          defaultBranch: result.repository.defaultBranch,
        },
      },
      { status: 200 }
    );
  } catch (error) {
    const classified = classifyGitHubStorageError(error);
    return NextResponse.json(
      buildCentralGitHubConnectErrorPayload(classified, {
        yvUserId: auth.ctx.userId,
        repoName: DATA_REPO_NAME,
      }),
      { status: classified.httpStatus },
    );
  }
}

export async function handleAdminStatsGet(request: NextRequest, unitSlug: string | null) {
  const resolved = await resolveUnitAdminApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    const includeTest = request.nextUrl.searchParams.get("includeTest") === "true";
    const stats = await profileService.getAdminStats(
      resolved.ctx.user,
      includeTest,
      resolved.unit
    );
    return NextResponse.json(stats, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleAdminProfilesGet(request: NextRequest, unitSlug: string | null) {
  const resolved = await resolveUnitAdminApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  const { searchParams } = new URL(request.url);
  const status = (searchParams.get("status") || undefined) as ProfileStatus | undefined;
  const creationSource = (searchParams.get("creationSource") || undefined) as
    | CreationSource
    | undefined;
  const search = searchParams.get("search") || undefined;
  const page = parseInt(searchParams.get("page") || "1", 10);
  const limit = parseInt(searchParams.get("limit") || "10", 10);
  const includeTest = searchParams.get("includeTest") === "true";

  try {
    const result = await profileService.listProfiles(
      resolved.ctx.user,
      { status, creationSource, search, page, limit, includeTest },
      resolved.unit
    );
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleAdminProfilesPost(request: NextRequest, unitSlug: string | null) {
  const resolved = await resolveUnitAdminApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    const body = await request.json();
    const profile = await profileService.createProfile(
      resolved.ctx.user,
      body,
      resolved.unit
    );
    return NextResponse.json({ profile }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleAdminSeekersGet(unitSlug: string | null) {
  const resolved = await resolveUnitAdminApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    const seekers = await seekerService.listSeekers(resolved.ctx.user, resolved.unit);
    return NextResponse.json({ seekers }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleAdminUnifiedProfilesGet(
  request: NextRequest,
  unitSlug: string | null
) {
  const resolved = await resolveUnitAdminApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  const sp = request.nextUrl.searchParams;
  const rawStatus = sp.get("status") || "";
  const status = parseModerationStatusParam(rawStatus) || "";
  const rawProfileType = (sp.get("profileType") || "").trim().toLowerCase();
  const profileType =
    rawProfileType === "bride"
      ? "Bride"
      : rawProfileType === "groom"
        ? "Groom"
        : "";
  const rawCreatedBy = (sp.get("createdBy") || "").trim().toLowerCase();
  const createdBy =
    rawCreatedBy === "unitadmin" || rawCreatedBy === "admin"
      ? "UnitAdmin"
      : rawCreatedBy === "seeker"
        ? "Seeker"
        : "";
  const search = sp.get("search") || "";
  const page = parseInt(sp.get("page") || "1", 10) || 1;
  const limit = parseInt(sp.get("limit") || "10", 10) || 10;

  try {
    const result = await adminProfilesService.listUnifiedProfiles(
      resolved.ctx.user,
      resolved.unit,
      { status, profileType, createdBy, search, page, limit }
    );
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleAdminUnifiedProfileStatusPatch(
  request: NextRequest,
  unitSlug: string | null,
  profileId: string
) {
  const resolved = await resolveUnitAdminApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  let body: { status?: unknown; reason?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const nextStatus = parseModerationStatusParam(body?.status);
  if (!nextStatus) {
    return NextResponse.json(
      { error: 'status must be "NOT_VERIFIED", "VERIFIED", or "IGNORED".' },
      { status: 400 }
    );
  }
  const reason = typeof body?.reason === "string" ? body.reason : undefined;

  try {
    const result = await adminProfilesService.updateUnifiedProfileStatus(
      resolved.ctx.user,
      resolved.unit,
      profileId,
      nextStatus as ProfileStatus,
      reason
    );
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleAdminSubmissionsGet(
  request: NextRequest,
  unitSlug: string | null
) {
  const resolved = await resolveUnitAdminApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    const status = request.nextUrl.searchParams.get("status") as SubmissionStatus | null;
    const submissions = await submissionService.listAllSubmissions(
      resolved.ctx.user,
      status || undefined,
      resolved.unit
    );
    return NextResponse.json({ submissions }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleAdminSubmissionsPost(
  request: NextRequest,
  unitSlug: string | null
) {
  const resolved = await resolveUnitAdminApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    const body = await request.json();
    const { submissionId, action, remarks } = body;
    if (!submissionId || !action) {
      return NextResponse.json(
        { error: "submissionId and action are required." },
        { status: 400 }
      );
    }
    const updated = await submissionService.reviewSubmission(
      submissionId,
      resolved.ctx.user,
      { action, remarks },
      resolved.unit
    );
    return NextResponse.json({ submission: updated }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleAdminSeekerSubmissionsGet(
  request: NextRequest,
  unitSlug: string | null
) {
  const resolved = await resolveUnitAdminApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    const searchParams = request.nextUrl.searchParams;
    const status = searchParams.get("status") as SeekerSubmissionStatus | null;
    const includeTest = searchParams.get("includeTest") === "true";

    const submissions = await seekerSubmissionService.listAllSubmissions(
      resolved.ctx.user,
      status || undefined,
      includeTest,
      resolved.unit
    );
    return NextResponse.json({ submissions }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleAdminSeekerSubmissionsPost(
  request: NextRequest,
  unitSlug: string | null
) {
  const resolved = await resolveUnitAdminApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    const body = await request.json();
    const { submissionId, action, remarks } = body;
    if (!submissionId || !action) {
      return NextResponse.json(
        { error: "submissionId and action are required." },
        { status: 400 }
      );
    }

    const updated = await seekerSubmissionService.reviewSubmission(
      submissionId,
      resolved.ctx.user,
      { action, remarks },
      resolved.unit
    );
    return NextResponse.json({ submission: updated }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleAdminSeekerSubmissionsDelete(unitSlug: string | null) {
  const resolved = await resolveUnitAdminApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    assertSafeTestDataEnvironment();
    await seekerSubmissionService.cleanupTestSubmissions(resolved.ctx.user, resolved.unit);
    return NextResponse.json({ message: "Test submissions deleted." }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleAdminModerationPost(
  request: NextRequest,
  unitSlug: string | null
) {
  const resolved = await resolveUnitAdminApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    const body = await request.json();
    const { profileId, action, reason, newStatus } = body;

    if (!profileId || !action) {
      return NextResponse.json(
        { error: "profileId and action are required." },
        { status: 400 }
      );
    }

    let updated;
    if (action === "VERIFY") {
      updated = await moderationService.verifyProfile(
        profileId,
        resolved.ctx.user,
        reason,
        resolved.unit
      );
    } else if (action === "IGNORE") {
      updated = await moderationService.ignoreProfile(
        profileId,
        resolved.ctx.user,
        reason,
        resolved.unit
      );
    } else if (action === "STATUS_CHANGE") {
      const parsedNewStatus = parseModerationStatusParam(newStatus);
      if (!parsedNewStatus) {
        return NextResponse.json(
          { error: "Valid newStatus is required for STATUS_CHANGE." },
          { status: 400 }
        );
      }
      updated = await moderationService.changeStatus(
        profileId,
        resolved.ctx.user,
        parsedNewStatus,
        reason,
        resolved.unit
      );
    } else {
      return NextResponse.json({ error: `Unknown action: ${action}` }, { status: 400 });
    }

    return NextResponse.json({ profile: updated }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleAdminNotificationsGet(unitSlug: string | null) {
  const resolved = await resolveUnitAdminApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    const notifications = await notificationService.listAdminNotifications(
      resolved.ctx.user,
      resolved.unit
    );
    return NextResponse.json({ notifications }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleAdminNotificationsPost(
  request: NextRequest,
  unitSlug: string | null
) {
  const resolved = await resolveUnitAdminApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    const body = await request.json();
    const { notificationId } = body;
    if (!notificationId) {
      return NextResponse.json({ error: "notificationId is required" }, { status: 400 });
    }

    await notificationService.markNotificationAsRead(
      resolved.ctx.user,
      notificationId,
      resolved.unit
    );
    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleAdminSettingsGet(unitSlug: string | null) {
  const resolved = await resolveUnitAdminApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    const config = await adminConfigService.getConfig(resolved.ctx.user, resolved.unit);
    return NextResponse.json({ config }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleAdminSettingsPost(request: NextRequest, unitSlug: string | null) {
  const resolved = await resolveUnitAdminApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    const body = await request.json();
    if (body && body.displayName !== undefined) {
      return NextResponse.json(
        { error: "Unit Display Name is managed by VMVAdmin and cannot be modified here." },
        { status: 400 }
      );
    }
    const config = await adminConfigService.updateConfig(
      resolved.ctx.user,
      body,
      resolved.unit
    );
    return NextResponse.json({ config }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleAdminTestDataGet(request: NextRequest, unitSlug: string | null) {
  if (isDeploymentProduction()) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const resolved = await resolveUnitAdminApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    assertSafeTestDataEnvironment();
    const moduleId = request.nextUrl.searchParams.get("module");
    if (!isValidTestDataModuleId(moduleId)) {
      return NextResponse.json(
        { error: "Valid module query parameter is required." },
        { status: 400 }
      );
    }
    const status = await testSeedService.getModuleStatus(
      moduleId,
      resolved.ctx.user,
      resolved.unit
    );
    return NextResponse.json({ status }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: getErrorStatus(error) }
    );
  }
}

export async function handleAdminTestDataPost(request: NextRequest, unitSlug: string | null) {
  if (isDeploymentProduction()) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const resolved = await resolveUnitAdminApi(unitSlug);
  if (!resolved.ok) return resolved.response;

  try {
    assertSafeTestDataEnvironment();

    const contentType = request.headers.get("content-type") || "";
    let moduleRaw: string | null = null;
    let actionRaw: string | null = null;
    let bodyToken: string | null = null;

    if (
      contentType.includes("application/x-www-form-urlencoded") ||
      contentType.includes("multipart/form-data")
    ) {
      const formData = await request.formData();
      moduleRaw = (formData.get("module") as string | null) ?? null;
      actionRaw = (formData.get("action") as string | null) ?? null;
      bodyToken = (formData.get("csrfToken") as string | null) ?? null;
    } else {
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
      if (!body || typeof body !== "object") {
        return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
      }
      moduleRaw = typeof body.module === "string" ? body.module : null;
      actionRaw = typeof body.action === "string" ? body.action : null;
      bodyToken = typeof body.csrfToken === "string" ? body.csrfToken : null;
    }

    assertProtectedMutation(request, resolved.ctx.user, "admin-test-data", bodyToken);

    if (!isValidTestDataModuleId(moduleRaw)) {
      return NextResponse.json(
        { error: "Unknown or missing test-data module." },
        { status: 400 }
      );
    }

    if (actionRaw !== "seed" && actionRaw !== "cleanup") {
      return NextResponse.json(
        { error: 'Unsupported action. Expected "seed" or "cleanup".' },
        { status: 400 }
      );
    }

    const result =
      actionRaw === "seed"
        ? await testSeedService.seedModuleAsAdmin(moduleRaw, resolved.ctx.user, resolved.unit)
        : await testSeedService.cleanupModuleAsAdmin(
            moduleRaw,
            resolved.ctx.user,
            resolved.unit
          );
    const status = await testSeedService.getModuleStatus(
      moduleRaw,
      resolved.ctx.user,
      resolved.unit
    );

    return NextResponse.json({ result, status }, { status: 200 });
  } catch (error) {
    if (error instanceof TestDataEnvironmentError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: (error as Error).message },
      { status: getErrorStatus(error) }
    );
  }
}
