import type { CanonicalVastRole, VastRole } from "@/types/user";

/**
 * Pure, client-safe role helpers shared across server and browser boundaries.
 * Contains no database, filesystem, or secret environment dependencies.
 */
export function normalizeRole(role: VastRole | undefined | null): CanonicalVastRole {
  if (role === "VMV_ADMIN") return "VMV_ADMIN";
  if (role === "UNIT_ADMIN" || role === "ADMIN") return "UNIT_ADMIN";
  return "SEEKER";
}

export function isVmvAdminRole(role: VastRole | undefined | null): boolean {
  return role === "VMV_ADMIN";
}

export function isUnitAdminRole(role: VastRole | undefined | null): boolean {
  return role === "UNIT_ADMIN" || role === "ADMIN" || role === "VMV_ADMIN";
}

export function isSeekerRole(role: VastRole | undefined | null): boolean {
  return role === "SEEKER" || role === "MATCH_SEEKER";
}

export function formatRoleLabel(role: VastRole | undefined | null): string {
  const canonical = normalizeRole(role);
  if (canonical === "VMV_ADMIN") return "VMVAdmin";
  if (canonical === "UNIT_ADMIN") return "UnitAdmin";
  return "Seeker";
}
