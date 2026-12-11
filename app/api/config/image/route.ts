import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import { getConfigStore } from "@/lib/db";
import { getDocumentStorage } from "@/lib/storage";

/**
 * GET /api/config/image?slot=bride|groom
 * Authenticated proxy serving configured Bride/Groom selection images stored in
 * Firebase Storage or local private storage.
 */
export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const slot = request.nextUrl.searchParams.get("slot");
  if (slot !== "bride" && slot !== "groom") {
    return NextResponse.json({ error: "Invalid image slot." }, { status: 400 });
  }

  try {
    const cfg = await getConfigStore().getConfig();
    const storagePath =
      slot === "bride"
        ? cfg?.brideSelectionImageStoragePath
        : cfg?.groomSelectionImageStoragePath;

    if (!storagePath) {
      return NextResponse.json({ error: "Image not configured." }, { status: 404 });
    }

    const storage = getDocumentStorage();
    const file = await storage.getDocument(storagePath);
    if (!file) {
      return NextResponse.json({ error: "Image file not found." }, { status: 404 });
    }

    const headers = new Headers();
    headers.set("Content-Type", file.mimeType || "image/png");
    headers.set("Content-Disposition", `inline; filename="${encodeURIComponent(file.fileName)}"`);
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Cache-Control", "private, max-age=300");

    return new NextResponse(new Uint8Array(file.buffer), {
      status: 200,
      headers,
    });
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}
