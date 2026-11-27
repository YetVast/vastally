import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import { seekerSubmissionService } from "@/services/seeker-submission.service";
import {
  getGitHubConfig,
  uploadSeekerDocumentsToGitHub,
} from "@/lib/github/github-storage";
import type { GitHubRepositoryInfo, SeekerDocumentFile } from "@/types/seeker";

const MAX_FILES = 7;
const MAX_FILE_SIZE = 15 * 1024 * 1024; // 15 MB per file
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
  // PDF: %PDF
  if (mimeType === "application/pdf") {
    return bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
  }
  // JPEG: FF D8 FF
  if (mimeType === "image/jpeg" || mimeType === "image/jpg") {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  // PNG: 89 50 4E 47
  if (mimeType === "image/png") {
    return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  }
  // GIF: GIF8
  if (mimeType === "image/gif") {
    return bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38;
  }
  // WEBP: RIFF....WEBP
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
 * Uploads seeker biodata documents to GitHub and finalizes the Firestore record.
 *
 * Body: multipart/form-data
 *   submissionId: string
 *   files[]: File (1–7 files)
 */
export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  try {
    const formData = await request.formData();
    const submissionId = formData.get("submissionId") as string | null;
    if (!submissionId) {
      return NextResponse.json({ error: "submissionId is required." }, { status: 400 });
    }

    // Verify submission ownership before upload
    const submission = await seekerSubmissionService.getSubmissionById(submissionId, user);

    if (submission.profileStatus !== "DRAFT" && submission.profileStatus !== "UPLOADING") {
      return NextResponse.json(
        { error: `Cannot upload to submission in status: ${submission.profileStatus}` },
        { status: 409 }
      );
    }

    // Extract all files from form data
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

    const filesForUpload: Array<{
      name: string;
      mimeType: string;
      size: number;
      base64Content: string;
    }> = [];

    // Validate each file (MIME type, size, and magic bytes)
    for (const file of fileEntries) {
      if (!ALLOWED_MIME_TYPES.has(file.type)) {
        return NextResponse.json(
          { error: `File "${file.name}" has an unsupported type: ${file.type}. Allowed: PDF, JPG, PNG, WebP.` },
          { status: 400 }
        );
      }
      if (file.size > MAX_FILE_SIZE) {
        return NextResponse.json(
          { error: `File "${file.name}" exceeds the 15MB size limit.` },
          { status: 400 }
        );
      }
      if (file.size === 0) {
        return NextResponse.json(
          { error: `File "${file.name}" is empty.` },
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

    // Upload to GitHub (server-side only, isolated folder for test submissions)
    const uploadedFiles = await uploadSeekerDocumentsToGitHub(submissionId, filesForUpload, {
      isTest: submission.isTestSubmission,
    });

    // Build GitHub repository info
    const ghConfig = getGitHubConfig();
    const githubRepository: GitHubRepositoryInfo = {
      owner: ghConfig.owner,
      repo: ghConfig.repo,
      branch: ghConfig.branch,
      folderPath: submission.isTestSubmission
        ? `appData/test/${submissionId}`
        : `appData/${submissionId}`,
    };

    // Map to Firestore document paths
    const documentPaths: SeekerDocumentFile[] = uploadedFiles.map((f) => ({
      originalFileName: f.originalFileName,
      storedFileName: f.storedFileName,
      githubPath: f.githubPath,
      mimeType: f.mimeType,
      fileSize: f.fileSize,
      fileIndex: f.fileIndex,
    }));

    // Finalize Firestore record (sets status to PENDING_REVIEW)
    const finalized = await seekerSubmissionService.finalizeSubmission(
      submissionId,
      user,
      documentPaths,
      githubRepository
    );

    return NextResponse.json({ submission: finalized }, { status: 200 });
  } catch (error) {
    console.error("Seeker upload error:", error);
    const status = (error as { status?: number }).status || 500;
    return NextResponse.json({ error: (error as Error).message }, { status });
  }
}
