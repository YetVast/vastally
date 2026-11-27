import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import { seekerSubmissionService } from "@/services/seeker-submission.service";
import { uploadSeekerDocumentsToGitHub } from "@/lib/github/github-storage";
import type { SeekerDocumentFile } from "@/types/seeker";

const MAX_FILES = 7;
const MAX_FILE_SIZE = 15 * 1024 * 1024; // 15 MB per file
const MAX_TOTAL_SIZE = 50 * 1024 * 1024; // 50 MB total across all files
const ALLOWED_MIME_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
]);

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

/**
 * POST /api/seeker/upload
 * Uploads seeker biodata documents to `YVSApps_Data_VastAlliance` under `appData/{submissionId}/`
 * and finalizes the Firestore record to `PENDING_REVIEW`.
 */
export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  let lockedSubmissionId: string | null = null;

  try {
    const formData = await request.formData();
    const submissionId = formData.get("submissionId") as string | null;
    if (!submissionId) {
      return NextResponse.json({ error: "submissionId is required." }, { status: 400 });
    }

    // Verify ownership & lock status as UPLOADING to prevent duplicate concurrent submissions
    const submission = await seekerSubmissionService.getSubmissionById(submissionId, user);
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
    if (fileEntries.length > MAX_FILES) {
      return NextResponse.json(
        { error: `Maximum ${MAX_FILES} files allowed per submission.` },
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
      if (!ALLOWED_MIME_TYPES.has(file.type)) {
        return NextResponse.json(
          { error: `File "${file.name}" has an unsupported type: ${file.type}. Allowed: PDF, JPG, PNG, WebP.` },
          { status: 400 }
        );
      }
      if (file.size === 0) {
        return NextResponse.json(
          { error: `File "${file.name}" is empty.` },
          { status: 400 }
        );
      }
      if (file.size > MAX_FILE_SIZE) {
        return NextResponse.json(
          { error: `File "${file.name}" exceeds the 15MB per-file size limit.` },
          { status: 400 }
        );
      }
      totalSize += file.size;
      if (totalSize > MAX_TOTAL_SIZE) {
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

    await seekerSubmissionService.markUploading(submissionId, user);
    lockedSubmissionId = submissionId;

    // Upload to private YVSApps_Data_VastAlliance repository (verifies privacy & rolls back on partial failure)
    const uploadResult = await uploadSeekerDocumentsToGitHub(submissionId, filesForUpload, {
      isTest: submission.isTestSubmission,
      verifyPrivateRepo: true,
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
      user,
      documentPaths,
      uploadResult.repository
    );

    return NextResponse.json({ submission: finalized }, { status: 200 });
  } catch (error) {
    if (lockedSubmissionId) {
      await seekerSubmissionService.revertToDraft(lockedSubmissionId, user).catch(() => {});
    }
    console.error("Seeker upload error:", error);
    const status = (error as { status?: number }).status || 500;
    return NextResponse.json({ error: (error as Error).message }, { status });
  }
}
