import os from "node:os";
import path from "node:path";
import { beforeEach, vi } from "vitest";
import { requestCookies } from "./helpers/cookies";

// Whatever a test does, even one that is cut off halfway, the project's own data stays as it is.
process.env.VASTALLY_DB_MODE = "memory";
process.env.VASTALLY_TEST_DB_PATH = path.join(
  os.tmpdir(),
  `vastally-tests-${process.pid}`,
  "test-db",
  "vastally-test.json"
);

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
