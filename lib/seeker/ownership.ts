import type { SeekerRecord } from "@/types/seeker";
import type { VastSessionUser } from "@/types/user";

type EmailIdentity = Pick<VastSessionUser, "email" | "emailVerified">;

/**
 * The email that may link somebody to records made for them. Only an address that the sign-in
 * service has verified counts: anybody could type in another person's address.
 */
export function verifiedEmail(user: EmailIdentity): string | null {
  return (user.emailVerified === true && user.email?.trim().toLowerCase()) || null;
}

/** Whether a candidate belongs to the account, or is not linked yet but carries its email. */
export function isSeekerOwner(
  seeker: Pick<SeekerRecord, "ownerUserId" | "ownerEmail">,
  user: EmailIdentity & Pick<VastSessionUser, "yvUserId">
): boolean {
  if (seeker.ownerUserId) return seeker.ownerUserId === user.yvUserId;
  const email = verifiedEmail(user);
  return email !== null && seeker.ownerEmail?.trim().toLowerCase() === email;
}
