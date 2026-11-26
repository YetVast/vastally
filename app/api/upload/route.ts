import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import { getDocumentStorage } from "@/lib/storage";
import { detectDocumentType } from "@/lib/document-processing/extraction/documentExtractor";

const MAX_FILE_SIZE = 15 * 1024 * 1024; // 15MB

export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  try {
    const formData = await request.formData();
    const file = formData.get("file") as File | null;

    if (!file) {
      return NextResponse.json({ error: "No file uploaded." }, { status: 400 });
    }

    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json({ error: "File exceeds 15MB limit." }, { status: 400 });
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    // Verify true magic bytes
    const docType = detectDocumentType(new Uint8Array(buffer), file.type, file.name);
    if (docType === "unknown") {
      return NextResponse.json(
        { error: "Invalid document format. Only PDF, JPEG, and PNG files are allowed." },
        { status: 400 }
      );
    }

    const storage = getDocumentStorage();
    const storagePath = await storage.saveDocument(
      buffer,
      file.name,
      file.type || "application/octet-stream",
      user.yvUserId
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
    console.error("Upload error:", error);
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}
