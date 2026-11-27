import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import { fetchGitHubFileContent } from "@/lib/github/github-storage";

/**
 * GET /api/github-content?path=appData/...
 *
 * Secure proxy for private GitHub repository content.
 * - Any authenticated user can read VastAlliance config images (appData/config/*).
 * - Only authenticated ADMIN users may access seeker biodata documents (appData/{docId}/*).
 * - GitHub credentials remain strictly server-side.
 */
export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const filePath = request.nextUrl.searchParams.get("path");
  if (!filePath) {
    return NextResponse.json({ error: "path parameter is required" }, { status: 400 });
  }

  // Prevent path traversal and restrict to appData/
  if (
    !filePath.startsWith("appData/") ||
    filePath.includes("..") ||
    filePath.includes("\\")
  ) {
    return NextResponse.json({ error: "Invalid path" }, { status: 400 });
  }

  const isConfigAsset = filePath.startsWith("appData/config/");
  if (!isConfigAsset && user.role !== "ADMIN") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const fileResult = await fetchGitHubFileContent(filePath);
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

    return new NextResponse(new Uint8Array(fileResult.buffer), {
      status: 200,
      headers,
    });
  } catch (error) {
    console.error("GitHub content proxy error:", error);
    const status = (error as { status?: number }).status || 500;
    return NextResponse.json({ error: (error as Error).message }, { status });
  }
}
