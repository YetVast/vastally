/** An error that is safe to show to the person who caused it, with the HTTP status to send. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
    /** Extra fields for the client, such as `fieldErrors` or `retryAfterSeconds`. */
    readonly details?: Readonly<Record<string, unknown>>
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export function errorStatus(error: unknown, fallback = 500): number {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === "number" ? status : fallback;
}

export function errorCode(error: unknown, fallback: string): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && code ? code : fallback;
}

export function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}
