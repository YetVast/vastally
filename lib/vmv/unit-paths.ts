/** Every page and API address of one unit, derived from its slug. Safe for client components. */
export function unitPaths(unitSlug: string) {
  const slug = encodeURIComponent(unitSlug.trim().toLowerCase());
  const home = `/${slug}`;
  const api = `/api/units/${slug}`;
  return {
    home,
    api,
    feed: `${home}/feed`,
    myProfile: `${home}/profile`,
    matches: `${home}/matches`,
    addProfile: `${home}/addprofile`,
    settings: `${home}/settings`,
    editBioData: (profileId: string) => `${home}/editBioData/${encodeURIComponent(profileId)}`,
    sharedProfile: (profileId: string) => `${home}/profile/${encodeURIComponent(profileId)}`,
    /** Registers/links the signed-in member, sets the unit cookie, then continues to `next`. */
    enter: (next?: string) =>
      next ? `${api}/seeker/enter?next=${encodeURIComponent(next)}` : `${api}/seeker/enter`,
  };
}

export type UnitPaths = ReturnType<typeof unitPaths>;

export function signInHref(returnTo: string): string {
  return `/api/auth/signin?returnTo=${encodeURIComponent(returnTo)}`;
}
