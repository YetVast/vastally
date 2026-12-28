/**
 * Browser-side access to VMV's own API. Every request that changes data carries the signed-in
 * user's CSRF token, which is fetched once and renewed when the server says it has expired.
 */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | undefined,
    readonly data: Record<string, unknown>
  ) {
    super(message);
    this.name = "ApiError";
  }
}

let tokenRequest: Promise<string> | null = null;

async function requestCsrfToken(): Promise<string> {
  const res = await fetch("/api/auth/csrf", { cache: "no-store" });
  const data = (await res.json().catch(() => ({}))) as { csrfToken?: string };
  return res.ok && data.csrfToken ? data.csrfToken : "";
}

function getCsrfToken(forceRefresh = false): Promise<string> {
  if (!tokenRequest || forceRefresh) {
    tokenRequest = requestCsrfToken().catch(() => "");
    void tokenRequest.then((token) => {
      if (!token) tokenRequest = null;
    });
  }
  return tokenRequest;
}

async function isCsrfRejection(res: Response): Promise<boolean> {
  if (res.status !== 403) return false;
  const data = (await res.clone().json().catch(() => ({}))) as { code?: string };
  return data.code === "CSRF_INVALID";
}

/** `fetch` for VMV API routes, with CSRF protection handled automatically. */
export async function apiFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const method = (init.method ?? "GET").toUpperCase();
  if (method === "GET" || method === "HEAD") {
    return fetch(url, { cache: "no-store", ...init });
  }

  const send = async (forceRefresh: boolean) => {
    const headers = new Headers(init.headers);
    headers.set("x-csrf-token", await getCsrfToken(forceRefresh));
    return fetch(url, { ...init, headers });
  };
  const res = await send(false);
  return (await isCsrfRejection(res)) ? send(true) : res;
}

interface ApiJsonOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** A plain object is sent as JSON; FormData is sent as an upload. */
  body?: object;
  signal?: AbortSignal;
  /** Shown when the server gives no reason of its own. */
  errorMessage?: string;
}

/** Answers of the hosting itself, which come without a message for people. */
const HOSTING_ERRORS: Record<number, string> = {
  413: "This file is too large to send.",
  504: "The server took too long to answer. Please try again.",
};

/** Calls a VMV API route and returns its JSON, throwing {@link ApiError} on any failure. */
export async function apiJson<T>(url: string, options: ApiJsonOptions = {}): Promise<T> {
  const { body, method = body ? "POST" : "GET", signal, errorMessage } = options;
  const isUpload = typeof FormData !== "undefined" && body instanceof FormData;
  const res = await apiFetch(url, {
    method,
    signal,
    ...(body
      ? isUpload
        ? { body: body as FormData }
        : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
      : {}),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiError(
      typeof data.error === "string" && data.error
        ? data.error
        : (HOSTING_ERRORS[res.status] ?? errorMessage ?? "Something went wrong. Please try again."),
      res.status,
      typeof data.code === "string" ? data.code : undefined,
      data
    );
  }
  return data as T;
}
