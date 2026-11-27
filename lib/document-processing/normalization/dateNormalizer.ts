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

export interface ExtractedDateAndTimeResult {
  date: NormalizedDateResult;
  birthTime?: string;
  rawTime?: string;
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

/**
 * Normalizes a time expression (e.g. "10:43pm", "10.43 p.m.", "22:43") into "HH:MM AM/PM"
 * when meridiem or 24-hour unambiguous range is present, or preserves unambiguous "HH:MM".
 */
export function normalizeTime(timeStr: string): string | undefined {
  const trimmed = timeStr.trim();
  if (!trimmed) return undefined;

  const match = trimmed.match(
    /\b(\d{1,2})(?:[:.](\d{2}))?(?:[:.](\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?\b/i
  );
  if (!match) return undefined;

  const hasMeridiem = Boolean(match[4]);
  const hasColon = trimmed.includes(":");
  // Require either AM/PM or a colon to avoid treating bare numbers/dates as times
  if (!hasMeridiem && !hasColon) return undefined;

  let hour = parseInt(match[1], 10);
  const minute = match[2] !== undefined ? parseInt(match[2], 10) : 0;

  if (minute < 0 || minute > 59) return undefined;

  if (hasMeridiem) {
    if (hour < 1 || hour > 12) return undefined;
    const meridiem = match[4].toLowerCase().startsWith("p") ? "PM" : "AM";
    return `${hour}:${String(minute).padStart(2, "0")} ${meridiem}`;
  }

  // 24-hour clock without AM/PM
  if (hour < 0 || hour > 23) return undefined;
  if (hour === 0) {
    return `12:${String(minute).padStart(2, "0")} AM`;
  }
  if (hour > 12) {
    return `${hour - 12}:${String(minute).padStart(2, "0")} PM`;
  }
  // Hour 1..12 without AM/PM: preserve verbatim HH:MM rather than guessing AM vs PM
  return `${hour}:${String(minute).padStart(2, "0")}`;
}

/**
 * Separates combined "Birth Date and Time" values (e.g. "27th July 1997, 10:43pm")
 * into normalized date and normalized time while preserving source text.
 */
export function extractDateAndTime(rawInput: string): ExtractedDateAndTimeResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      date: { raw: rawInput, isAmbiguous: false },
    };
  }

  let workingDatePart = trimmed;
  let extractedRawTime: string | undefined;
  let normalizedTime: string | undefined;

  // 1. Time with explicit AM/PM (supports ":" or ".")
  const meridiemTimeRegex =
    /(?:,|\bat\b|&|-|\s)*\b(1[0-2]|0?[1-9])(?:[:.](\d{2}))?(?:[:.]\d{2})?\s*(a\.?m\.?|p\.?m\.?)\b/i;
  const meridiemMatch = workingDatePart.match(meridiemTimeRegex);

  if (meridiemMatch && meridiemMatch[0]) {
    const candidateTime = `${meridiemMatch[1]}${meridiemMatch[2] ? `:${meridiemMatch[2]}` : ""} ${meridiemMatch[3]}`;
    const normT = normalizeTime(candidateTime);
    if (normT) {
      normalizedTime = normT;
      extractedRawTime = candidateTime.trim();
      workingDatePart = workingDatePart
        .replace(meridiemTimeRegex, " ")
        .replace(/[\s,&\-]+$/g, "")
        .replace(/^[\s,&\-]+/g, "")
        .trim();
    }
  } else {
    // 2. 24-hour colon-based time (e.g. "1997-07-27 22:43" or "27/07/1997, 14:30")
    const colonTimeRegex = /(?:,|\bat\b|&|-|\s)*\b([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?\b/;
    const colonMatch = workingDatePart.match(colonTimeRegex);
    if (colonMatch && colonMatch[0]) {
      const candidateTime = `${colonMatch[1]}:${colonMatch[2]}`;
      const normT = normalizeTime(candidateTime);
      if (normT) {
        normalizedTime = normT;
        extractedRawTime = candidateTime.trim();
        workingDatePart = workingDatePart
          .replace(colonTimeRegex, " ")
          .replace(/[\s,&\-]+$/g, "")
          .replace(/^[\s,&\-]+/g, "")
          .trim();
      }
    }
  }

  // Strip trailing weekday names or parenthetical age annotations, e.g. "(Age 29)" or ", Sunday"
  const cleanedDatePart = workingDatePart
    .replace(/\((?:age|yrs?|years?)[^)]*\)/gi, "")
    .replace(/[,\s]+(?:sun|mon|tue|tues|wed|thu|thurs|fri|sat)(?:day)?\.?$/i, "")
    .replace(/^[,\s]+|[,\s]+$/g, "")
    .trim();

  const dateResult = normalizeDate(cleanedDatePart || workingDatePart);

  return {
    date: dateResult,
    birthTime: normalizedTime,
    rawTime: extractedRawTime,
  };
}

/**
 * Normalizes date strings when unambiguous.
 * Supports ordinal days (e.g., "27th July 1997") and validates calendar bounds.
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

    if (isValidCalendarDate(year, month, day)) {
      const normalized = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      return {
        raw: trimmed,
        normalized,
        isAmbiguous: false,
        computedAge: calculateAge(year, month, day),
      };
    }
  }

  // 2. Format: DD(st|nd|rd|th) [of] Month YYYY (e.g. "27th July 1997", "15 August 1995", "15-Aug-1995") - Unambiguous
  const textMonthMatch = trimmed.match(
    /^(\d{1,2})(?:st|nd|rd|th)?(?:\s+of\b)?[\s\-/.]+([a-zA-Z]+)[\s\-/,.]+(\d{4})$/i
  );
  if (textMonthMatch) {
    const day = parseInt(textMonthMatch[1], 10);
    const monthName = textMonthMatch[2].toLowerCase();
    const year = parseInt(textMonthMatch[3], 10);
    const month = MONTH_MAP[monthName];

    if (month && isValidCalendarDate(year, month, day)) {
      const normalized = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      return {
        raw: trimmed,
        normalized,
        isAmbiguous: false,
        computedAge: calculateAge(year, month, day),
      };
    }
  }

  // 3. Format: Month DD(st|nd|rd|th), YYYY (e.g. "July 27th, 1997", "August 15, 1995") - Unambiguous
  const monthFirstMatch = trimmed.match(
    /^([a-zA-Z]+)[\s\-/.]+(\d{1,2})(?:st|nd|rd|th)?[,\s\-/.]+(\d{4})$/i
  );
  if (monthFirstMatch) {
    const monthName = monthFirstMatch[1].toLowerCase();
    const day = parseInt(monthFirstMatch[2], 10);
    const year = parseInt(monthFirstMatch[3], 10);
    const month = MONTH_MAP[monthName];

    if (month && isValidCalendarDate(year, month, day)) {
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
    if (part1 > 12 && isValidCalendarDate(year, part2, part1)) {
      const normalized = `${year}-${String(part2).padStart(2, "0")}-${String(part1).padStart(2, "0")}`;
      return {
        raw: trimmed,
        normalized,
        isAmbiguous: false,
        computedAge: calculateAge(year, part2, part1),
      };
    }

    // If part2 > 12, part2 MUST be day, part1 MUST be month (MM/DD/YYYY)
    if (part2 > 12 && isValidCalendarDate(year, part1, part2)) {
      const normalized = `${year}-${String(part1).padStart(2, "0")}-${String(part2).padStart(2, "0")}`;
      return {
        raw: trimmed,
        normalized,
        isAmbiguous: false,
        computedAge: calculateAge(year, part1, part2),
      };
    }

    // Both part1 and part2 are <= 12 (e.g. 03/04/1995) -> AMBIGUOUS unless part1 === part2
    if (part1 >= 1 && part1 <= 12 && part2 >= 1 && part2 <= 12) {
      if (part1 === part2 && isValidCalendarDate(year, part1, part2)) {
        const normalized = `${year}-${String(part1).padStart(2, "0")}-${String(part2).padStart(2, "0")}`;
        return {
          raw: trimmed,
          normalized,
          isAmbiguous: false,
          computedAge: calculateAge(year, part1, part2),
        };
      }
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
