import { HttpError } from "@/lib/errors";

interface Limit {
  max: number;
  minutes: number;
}

/** Far more than anybody needs by hand, except for visitors' notes, which are easy to abuse. */
const LIMITS = {
  signIn: { max: 100, minutes: 10 },
  import: { max: 300, minutes: 10 },
  upload: { max: 150, minutes: 10 },
  shareLink: { max: 60, minutes: 10 },
  connectionCheck: { max: 30, minutes: 10 },
  visitorNote: { max: 15, minutes: 60 },
  visitorNoteOnOneLink: { max: 5, minutes: 10 },
} satisfies Record<string, Limit>;

const MAX_CALLERS = 10_000;
/** When each caller made their latest requests. The caller who was quiet the longest is first. */
const requests = new Map<string, number[]>();

/**
 * Refuses a request when the same caller made too many of its kind lately. It counts in the
 * memory of one server, so with several servers a caller can make more. That is enough against a
 * flood, which is what this is for.
 */
export function limitRequests(
  kind: keyof typeof LIMITS,
  caller: string,
  message = "Too many requests. Please wait a few minutes and try again.",
  now = Date.now()
): void {
  const { max, minutes } = LIMITS[kind];
  const period = minutes * 60_000;
  const key = `${kind}:${caller}`;
  const recent = (requests.get(key) ?? []).filter((time) => time > now - period);
  if (recent.length >= max) {
    throw new HttpError(429, message, "RATE_LIMITED", {
      retryAfterSeconds: Math.max(1, Math.ceil((recent[0] + period - now) / 1000)),
    });
  }
  requests.delete(key);
  requests.set(key, [...recent, now]);
  if (requests.size > MAX_CALLERS) requests.delete(requests.keys().next().value!);
}

export function resetRequestLimitsForTesting(): void {
  requests.clear();
}
