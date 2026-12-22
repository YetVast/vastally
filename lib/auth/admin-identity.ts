import type { CanonicalVastRole } from "@/types/user";

/**
 * Pure server-side VMV Admin identity resolver.
 *
 * Security & isolation invariants:
 * - Zero database, Firestore, or Firebase Admin SDK imports.
 * - Reads strictly ONE server-side environment variable: `YETVAST_VMV_ADMIN_USER_ID`.
 * - Fails closed (returns null / SEEKER) if missing, blank, or multi-valued.
 * - Never determines VMV Admin privileges from email matching or browser input.
 */
export function getConfiguredVmvAdminUserId(): string | null {
  const raw = process.env.YETVAST_VMV_ADMIN_USER_ID;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/[,[\]\s]/.test(trimmed)) {
    return null;
  }
  return trimmed.toLowerCase();
}

export function isVmvAdminUserId(yvUserId: string | null | undefined): boolean {
  if (!yvUserId || typeof yvUserId !== "string") return false;
  const configured = getConfiguredVmvAdminUserId();
  if (!configured) return false;
  return yvUserId.trim().toLowerCase() === configured;
}

/**
 * Pure synchronous role resolution from the configured single VMV Admin identity.
 * Used by authentication callback paths so login never depends on VMV Firestore.
 */
export function resolveUserRole(yvUserId: string): CanonicalVastRole {
  if (!yvUserId) return "SEEKER";
  return isVmvAdminUserId(yvUserId) ? "VMV_ADMIN" : "SEEKER";
}
