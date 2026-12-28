import { json } from "@/lib/api/responses";
import { unitMemberRoute } from "@/lib/api/route";
import { HttpError } from "@/lib/errors";
import { MATCH_TABS } from "@/lib/seeker/match-tabs";
import { listMatches } from "@/services/matches.service";
import type { BirthFilterMode, CutoffDirection } from "@/types/alliance";

export const GET = unitMemberRoute(async ({ request, ctx, unit }) => {
  const query = request.nextUrl.searchParams;
  const param = (name: string) => query.get(name)?.trim() || undefined;
  const option = <const T extends string>(name: string, allowed: readonly T[]): T =>
    allowed.find((value) => value === param(name)?.toLowerCase()) ?? allowed[0]!;

  const requestedTab = (param("tab") ?? "open").toLowerCase();
  const tab = MATCH_TABS.find((candidate) => candidate === requestedTab);
  if (!tab) {
    throw new HttpError(
      400,
      "Invalid matches tab. Expected open, received, contacted, sent, saved, or hidden."
    );
  }

  return json(
    await listMatches(ctx, unit, {
      tab,
      filter: {
        mode: (param("filterMode") ?? "default").toLowerCase() as BirthFilterMode,
        direction: param("cutoffDir")?.toLowerCase() as CutoffDirection | undefined,
        cutoffYearMonth: param("cutoff"),
        startYearMonth: param("start"),
        endYearMonth: param("end"),
      },
      search: param("search"),
      entryType: option("entryType", ["all", "private", "matches"]),
      linkage: option("linkage", ["all", "linked", "unlinked"]),
      sort: option("sort", ["default", "latest_private_note"]),
      limit: Math.min(Number(param("limit")) || 50, 1000),
    })
  );
});
