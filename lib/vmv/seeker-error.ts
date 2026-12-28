import { HttpError } from "@/lib/errors";
import type { VmvSeekerErrorCode } from "@/types/vmv-seeker";

/** Why somebody cannot join, enter or change a bureau membership. Safe to show to the person. */
export class VmvSeekerError extends HttpError {
  declare readonly code: VmvSeekerErrorCode;

  constructor(code: VmvSeekerErrorCode, message: string, status: number) {
    super(status, message, code);
    this.name = "VmvSeekerError";
  }
}
