const MONTH_MAP: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

export interface NormalizedDateResult {
  raw: string;
  normalized?: string; // YYYY-MM-DD
  isAmbiguous: boolean;
  computedAge?: number;
}

/**
 * Normalizes date strings when unambiguous.
 * If ambiguous (e.g., 03/04/1995 where day/month cannot be determined), flags isAmbiguous: true.
 */
export function normalizeDate(dateStr: string): NormalizedDateResult {
  const trimmed = dateStr.trim();
  if (!trimmed) {
    return { raw: dateStr, isAmbiguous: false };
  }

  // 1. Format: YYYY-MM-DD (e.g. 1995-08-15) - Unambiguous
  const isoMatch = trimmed.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (isoMatch) {
    const year = parseInt(isoMatch[1], 10);
    const month = parseInt(isoMatch[2], 10);
    const day = parseInt(isoMatch[3], 10);

    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const normalized = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      return {
        raw: trimmed,
        normalized,
        isAmbiguous: false,
        computedAge: calculateAge(year, month, day),
      };
    }
  }

  // 2. Format: DD Month YYYY (e.g. 15 August 1995 or 15-Aug-1995) - Unambiguous
  const textMonthMatch = trimmed.match(/^(\d{1,2})[\s\-/.]([a-zA-Z]+)[\s\-/,.]+(\d{4})$/);
  if (textMonthMatch) {
    const day = parseInt(textMonthMatch[1], 10);
    const monthName = textMonthMatch[2].toLowerCase();
    const year = parseInt(textMonthMatch[3], 10);
    const month = MONTH_MAP[monthName];

    if (month && day >= 1 && day <= 31) {
      const normalized = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      return {
        raw: trimmed,
        normalized,
        isAmbiguous: false,
        computedAge: calculateAge(year, month, day),
      };
    }
  }

  // 3. Format: Month DD, YYYY (e.g. August 15, 1995) - Unambiguous
  const monthFirstMatch = trimmed.match(/^([a-zA-Z]+)[\s\-/.]+(\d{1,2})[,\s\-/.]+(\d{4})$/);
  if (monthFirstMatch) {
    const monthName = monthFirstMatch[1].toLowerCase();
    const day = parseInt(monthFirstMatch[2], 10);
    const year = parseInt(monthFirstMatch[3], 10);
    const month = MONTH_MAP[monthName];

    if (month && day >= 1 && day <= 31) {
      const normalized = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      return {
        raw: trimmed,
        normalized,
        isAmbiguous: false,
        computedAge: calculateAge(year, month, day),
      };
    }
  }

  // 4. Numeric format: DD/MM/YYYY or MM/DD/YYYY
  const numericMatch = trimmed.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (numericMatch) {
    const part1 = parseInt(numericMatch[1], 10);
    const part2 = parseInt(numericMatch[2], 10);
    const year = parseInt(numericMatch[3], 10);

    // If part1 > 12, part1 MUST be day, part2 MUST be month (DD/MM/YYYY)
    if (part1 > 12 && part1 <= 31 && part2 >= 1 && part2 <= 12) {
      const normalized = `${year}-${String(part2).padStart(2, "0")}-${String(part1).padStart(2, "0")}`;
      return {
        raw: trimmed,
        normalized,
        isAmbiguous: false,
        computedAge: calculateAge(year, part2, part1),
      };
    }

    // If part2 > 12, part2 MUST be day, part1 MUST be month (MM/DD/YYYY)
    if (part2 > 12 && part2 <= 31 && part1 >= 1 && part1 <= 12) {
      const normalized = `${year}-${String(part1).padStart(2, "0")}-${String(part2).padStart(2, "0")}`;
      return {
        raw: trimmed,
        normalized,
        isAmbiguous: false,
        computedAge: calculateAge(year, part1, part2),
      };
    }

    // Both part1 and part2 are <= 12 (e.g. 03/04/1995) -> AMBIGUOUS!
    if (part1 >= 1 && part1 <= 12 && part2 >= 1 && part2 <= 12) {
      return {
        raw: trimmed,
        isAmbiguous: true,
      };
    }
  }

  return {
    raw: trimmed,
    isAmbiguous: false,
  };
}

function calculateAge(year: number, month: number, day: number): number | undefined {
  const today = new Date();
  let age = today.getFullYear() - year;
  const m = today.getMonth() + 1 - month;
  if (m < 0 || (m === 0 && today.getDate() < day)) {
    age--;
  }
  return age >= 0 && age <= 120 ? age : undefined;
}
