import { HttpError } from "@/lib/errors";
import type { UnitRecord } from "@/types/vmv";

/** Members may add profiles unless their bureau turned that off; admins always may. */
export function assertAddProfileAllowed(
  unit: Pick<UnitRecord, "features">,
  isAdmin: boolean
): void {
  if (unit.features.addProfileEnabled === false && !isAdmin) {
    throw new HttpError(403, "Profile creation is currently disabled for this unit.");
  }
}
