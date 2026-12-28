import { isIP } from "net";

/** An address as proxies write it, which can be `[::1]`, `1.2.3.4:5678` or `::ffff:1.2.3.4`. */
function readIp(raw: string): string | null {
  const ip = raw
    .trim()
    .replace(/^\[(.*)\]$/, "$1")
    .replace(/^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/, "$1")
    .replace(/^::ffff:(?=\d{1,3}\.)/i, "");
  return isIP(ip) ? ip : null;
}

/** The headers that a proxy in front of the app is known to set itself. */
function trustedHeaders(): string[] {
  const setting = process.env.TRUST_PROXY_HEADERS?.trim().toLowerCase() ?? "";
  if (setting === "false") return [];
  if (setting === "true") {
    return ["x-vercel-forwarded-for", "cf-connecting-ip", "x-real-ip", "x-forwarded-for"];
  }
  if (setting) return setting.split(",").map((name) => name.trim()).filter(Boolean);
  if (process.env.VERCEL === "1") return ["x-vercel-forwarded-for", "x-real-ip", "x-forwarded-for"];
  return process.env.K_SERVICE ? ["x-forwarded-for"] : [];
}

/**
 * The internet address a request came from, or `null` when no trusted proxy says so. Visitors can
 * send such headers themselves, so only `TRUST_PROXY_HEADERS` ("true", "false" or a list of
 * names) or a hosting that is known to overwrite them makes them count. Each proxy adds to the
 * end of `x-forwarded-for`; `TRUSTED_PROXY_HOPS` says how many of the last entries are ours.
 */
export function getClientIp(headers: { get(name: string): string | null }): string | null {
  const hops = Math.max(1, Number.parseInt(process.env.TRUSTED_PROXY_HOPS ?? "", 10) || 1);
  for (const name of trustedHeaders()) {
    const entries = headers.get(name)?.split(",").filter((entry) => entry.trim()) ?? [];
    const entry = name.endsWith("forwarded-for") ? entries.at(-Math.min(hops, entries.length)) : entries[0];
    const ip = entry && readIp(entry);
    if (ip) return ip;
  }
  return null;
}

/** Leaves out the part of an address that points at one household. Other texts stay as they are. */
export function maskIp(ip: string): string {
  if (isIP(ip) === 4) return ip.replace(/\d+$/, "x");
  if (isIP(ip) !== 6) return ip;
  return [...ip.split("::")[0].split(":").filter(Boolean).slice(0, 3), "x"].join(":");
}
