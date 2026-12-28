import { beforeEach, vi } from "vitest";
import { requestCookies } from "./helpers/cookies";

// Outside a running server Next.js has no request, so tests say which cookies there are.
vi.mock("next/headers", async () => {
  const { requestCookies: cookies } = await import("./helpers/cookies");
  return {
    cookies: async () => ({
      get: (name: string) =>
        cookies.has(name) ? { name, value: cookies.get(name)! } : undefined,
    }),
    headers: async () => new Headers(),
  };
});

beforeEach(() => requestCookies.clear());
