import { NextResponse } from "next/server";
import { errorStatus, HttpError } from "@/lib/errors";
import { CentralStorageError } from "@/lib/github/yetvast-central-storage-client";

const NO_STORE = { "Cache-Control": "no-store" } as const;

/** JSON response that browsers and proxies never keep a copy of. */
export function json(data: unknown, status = 200): NextResponse {
  return NextResponse.json(data, { status, headers: NO_STORE });
}

/**
 * Turns any error into a response. Only {@link HttpError}s were written for users; anything else
 * is logged and answered with a generic message so internal details never leave the server.
 */
export function errorResponse(error: unknown): NextResponse {
  if (error instanceof CentralStorageError) {
    console.error(`File storage failed (${error.code}):`, error.message, error.cause ?? "");
    return json(
      {
        error:
          "File storage is temporarily unavailable. Please try again or contact your administrator.",
        code: error.code,
      },
      503
    );
  }
  if (!(error instanceof HttpError)) {
    console.error("Unexpected error while handling a request:", error);
    const status = errorStatus(error);
    return json(
      { error: "Something went wrong on our side. Please try again." },
      status >= 500 && status < 600 ? status : 500
    );
  }

  const { status, message, code, details } = error;
  if (status >= 500) console.error(`Request failed (${code ?? status}):`, message);
  const response = json({ error: message, ...(code ? { code } : {}), ...details }, status);
  if (typeof details?.retryAfterSeconds === "number") {
    response.headers.set("Retry-After", String(details.retryAfterSeconds));
  }
  return response;
}

/** Sends a private file for viewing in the browser, never sniffed or framed by other sites. */
export function fileResponse(
  file: { buffer: Uint8Array; contentType: string; fileName: string },
  options: { cacheSeconds?: number } = {}
): NextResponse {
  return new NextResponse(new Uint8Array(file.buffer), {
    headers: {
      "Content-Type": file.contentType,
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "SAMEORIGIN",
      "Content-Security-Policy": "frame-ancestors 'self'",
      "Referrer-Policy": "no-referrer",
      "Cache-Control": options.cacheSeconds
        ? `private, max-age=${options.cacheSeconds}`
        : "private, no-store",
    },
  });
}
