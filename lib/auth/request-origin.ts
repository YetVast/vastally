import { headers } from "next/headers";

/** The address this page was requested on, for Server Components that have no request object. */
export async function getRequestOrigin(): Promise<string | undefined> {
  const incoming = await headers();
  const first = (name: string) => incoming.get(name)?.split(",")[0]?.trim();
  const host = first("x-forwarded-host") || first("host");
  return host ? `${first("x-forwarded-proto") || "https"}://${host}` : undefined;
}
