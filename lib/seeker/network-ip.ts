import { isIP } from "net";
import { NOT_AVAILABLE_LABEL } from "@/lib/seeker/device-metadata";

export interface ObservedClientIpResult {
  ipAddress: string;
  source: "TRUSTED_PROXY" | "DIRECT_CONNECTION" | "UNAVAILABLE";
}

function validateIpCandidate(raw?: string | null): string | null {
  if (!raw || typeof raw !== "string") return null;
  let candidate = raw.trim();
  // Strip IPv6 brackets if present (e.g. [::1])
  if (candidate.startsWith("[") && candidate.endsWith("]")) {
    candidate = candidate.slice(1, -1);
  }
  // Strip IPv4:port suffix if present
  if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(candidate)) {
    candidate = candidate.slice(0, candidate.lastIndexOf(":"));
  }
  // Normalize IPv4-mapped IPv6 prefix ::ffff:1.2.3.4
  if (candidate.toLowerCase().startsWith("::ffff:")) {
    const maybeV4 = candidate.slice(7);
    if (isIP(maybeV4) === 4) {
      return maybeV4;
    }
  }
  return isIP(candidate) !== 0 ? candidate : null;
}

function parseTrustedForwardedFor(headerValue: string, hopsFromRight: number): string | null {
  const parts = headerValue
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;
  const safeHops = Math.max(1, Math.min(hopsFromRight, parts.length));
  const candidate = parts[parts.length - safeHops];
  return validateIpCandidate(candidate);
}

/**
 * Extracts the connecting IP address strictly from trusted reverse-proxy headers
 * (never blindly trusting client-spoofable leftmost `X-Forwarded-For` values).
 *
 * Configuration:
 * - `TRUST_PROXY_HEADERS="false"`: disables all forwarded header inspection.
 * - `TRUST_PROXY_HEADERS="cf-connecting-ip,x-real-ip,x-forwarded-for"`: explicit allowlist.
 * - `TRUSTED_PROXY_HOPS` (default `1`): number of trusted proxy hops from the right of
 *   `x-forwarded-for` so spoofed leftmost entries injected by clients are ignored.
 * - Known managed platforms (`VERCEL=1` or Cloud Run `K_SERVICE`) automatically trust
 *   their platform-overwritten headers / rightmost hop.
 */
export function extractObservedClientIp(
  headers: { get(name: string): string | null },
  directConnectionIp?: string | null
): ObservedClientIpResult {
  const config = (process.env.TRUST_PROXY_HEADERS || "").trim().toLowerCase();
  const parsedHops = Number.parseInt((process.env.TRUSTED_PROXY_HOPS || "1").trim(), 10);
  const hopsFromRight = Number.isFinite(parsedHops) && parsedHops >= 1 ? parsedHops : 1;

  if (config !== "false") {
    let allowlist: string[] = [];

    if (config && config !== "true") {
      allowlist = config
        .split(",")
        .map((h) => h.trim().toLowerCase())
        .filter(Boolean);
    } else if (config === "true") {
      allowlist = ["x-vercel-forwarded-for", "cf-connecting-ip", "x-real-ip", "x-forwarded-for"];
    } else if (process.env.VERCEL === "1") {
      allowlist = ["x-vercel-forwarded-for", "x-real-ip", "x-forwarded-for"];
    } else if (process.env.K_SERVICE) {
      // Cloud Run / Google Front End appends connecting client IP to the rightmost trusted hop
      allowlist = ["x-forwarded-for"];
    }

    for (const headerName of allowlist) {
      const val = headers.get(headerName);
      if (!val) continue;
      if (headerName === "x-forwarded-for" || headerName === "x-vercel-forwarded-for") {
        const ip = parseTrustedForwardedFor(val, hopsFromRight);
        if (ip) {
          return { ipAddress: ip, source: "TRUSTED_PROXY" };
        }
      } else {
        const ip = validateIpCandidate(val);
        if (ip) {
          return { ipAddress: ip, source: "TRUSTED_PROXY" };
        }
      }
    }
  }

  const direct = validateIpCandidate(directConnectionIp);
  if (direct) {
    return { ipAddress: direct, source: "DIRECT_CONNECTION" };
  }

  return { ipAddress: NOT_AVAILABLE_LABEL, source: "UNAVAILABLE" };
}
