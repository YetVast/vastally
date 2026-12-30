import { HomePage, type HomeEntry } from "@/components/home/HomePage";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { readSeekerContextCookie } from "@/lib/auth/seeker-context";
import { unitPaths } from "@/lib/vmv/unit-paths";

/** The start page still opens when the database cannot be reached; it then offers sign-in. */
async function findEntry(): Promise<HomeEntry | null> {
  const ctx = await resolveServerAuthContext()
    .then(({ context }) => context)
    .catch(() => null);
  if (!ctx) return { href: "/api/auth/signin", label: "Sign in with Google", isSignIn: true };
  if (ctx.platformRole === "VMV_ADMIN") return { href: "/vmv-admin", label: "Open Units" };
  if (ctx.platformRole === "UNIT_ADMIN") {
    return { href: "/unitadmin", label: "Open Unit Dashboard" };
  }
  const { payload } = await readSeekerContextCookie(ctx.user);
  return payload ? { href: unitPaths(payload.unitSlug).matches, label: "Go to Matches" } : null;
}

export default async function StartPage() {
  return <HomePage entry={await findEntry()} />;
}
