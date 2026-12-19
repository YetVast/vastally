/**
 * Client-bundle alias shim for @yetvast/auth@0.4.0.
 *
 * Upstream @yetvast/auth@0.4.0's root barrel (`dist/index.js`) currently
 * re-exports server-only modules importing `node:crypto` and `node:dns/promises`,
 * causing Next.js webpack client compilation to fail when consuming
 * `@yetvast/auth-ui`.
 *
 * This shim is mapped strictly to `@yetvast/auth$` on client builds (`!isServer`)
 * in `next.config.js`; server bundles continue importing `@yetvast/auth` and
 * `@yetvast/auth/server` directly.
 *
 * Remove this shim and the alias in `next.config.js` once `@yetvast/auth`
 * publishes a browser-clean root entrypoint.
 */
export * from "../../node_modules/@yetvast/auth/dist/connection-centre/index.js";

// Required statically by @yetvast/auth-ui's ApplicationSummaryCard barrel export
// (not used on /yetvastauth). Matches @yetvast/auth@0.4.0 applications/schema.js.
export function resolveDomainOwnershipStatus(domainVerification) {
  if (!domainVerification) {
    return "UNVERIFIED";
  }
  const explicit = domainVerification.ownershipVerificationStatus;
  if (explicit === "VERIFIED" || explicit === "REVOKED" || explicit === "UNVERIFIED") {
    return explicit;
  }
  if (explicit === "NOT_VERIFIED") {
    return "UNVERIFIED";
  }
  if (
    domainVerification.verifiedAt ||
    domainVerification.lastVerificationSucceededAt ||
    domainVerification.status === "VERIFIED"
  ) {
    return "VERIFIED";
  }
  return "UNVERIFIED";
}

export function isDomainOwnershipVerified(domainVerification) {
  return resolveDomainOwnershipStatus(domainVerification) === "VERIFIED";
}
