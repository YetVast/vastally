import { getUnitDataPlane, type UnitDataScope } from "@/lib/db";
import type { PublicUnitConfig } from "@/types/seeker";

/** The bureau's phone number and selection pictures, which every member may see. */
export async function getPublicUnitConfig(
  unit: UnitDataScope & { displayName?: string }
): Promise<PublicUnitConfig> {
  const config = await getUnitDataPlane(unit).config.getConfig();
  return {
    brideSelectionImageUrl: config?.brideSelectionImageUrl ?? null,
    groomSelectionImageUrl: config?.groomSelectionImageUrl ?? null,
    adminContactPhone: config?.adminContactPhone?.trim() || null,
    displayName: config?.displayName ?? unit.displayName ?? "VastAlliance",
  };
}
