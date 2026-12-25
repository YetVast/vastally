import type {
  BirthYearMonthFilter,
  CutoffDirection,
} from "@/types/alliance";
import type { SeekerProfileType } from "@/types/seeker";

const TITLE_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export interface ParsedBirthYearMonth {
  year: number;
  month: number; // 1..12
  /** Monotonic integer comparing ONLY year and month (day & time ignored) */
  numericKey: number;
  /** ISO key YYYY-MM */
  isoKey: string;
  /** Display format YYYY-Mmm (e.g. "1991-Jan") */
  display: string;
}

/**
 * Parses YYYY-MM or YYYY-MM-DD strictly as calendar year + month without any UTC conversion.
 * Ignores birth day and birth time entirely.
 */
export function parseBirthYearMonth(
  rawDate?: string | null
): ParsedBirthYearMonth | null {
  if (!rawDate || typeof rawDate !== "string") return null;
  const trimmed = rawDate.trim();
  const match = trimmed.match(/^(\d{4})-(\d{2})(?:-\d{2})?$/);
  if (!match) return null;

  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  if (year < 1900 || year > 2100 || month < 1 || month > 12) return null;

  const monthAbbr = TITLE_MONTHS[month - 1];
  const monthPadded = String(month).padStart(2, "0");

  return {
    year,
    month,
    numericKey: year * 12 + (month - 1),
    isoKey: `${year}-${monthPadded}`,
    display: `${year}-${monthAbbr}`,
  };
}

/**
 * Formats YYYY-MM-DD into YYYY-Mmm (e.g. "1991-01-01" -> "1991-Jan").
 */
export function formatBirthYearMonth(rawDate?: string | null): string {
  return parseBirthYearMonth(rawDate)?.display ?? "";
}

/**
 * Formats a full date string as `YYYY-Mmm-DD` (e.g. "1998-07-23" -> "1998-Jul-23")
 * without UTC conversion. Falls back to `YYYY-Mmm` when only year/month are available.
 */
export function formatFullBirthDate(rawDate?: string | null): string {
  if (!rawDate || typeof rawDate !== "string") return "";
  const trimmed = rawDate.trim();
  const isoDay = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/);
  if (isoDay) {
    const year = parseInt(isoDay[1], 10);
    const month = parseInt(isoDay[2], 10);
    const day = parseInt(isoDay[3], 10);
    if (year >= 1900 && year <= 2100 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const check = new Date(Date.UTC(year, month - 1, day));
      if (
        check.getUTCFullYear() === year &&
        check.getUTCMonth() === month - 1 &&
        check.getUTCDate() === day
      ) {
        return `${isoDay[1]}-${TITLE_MONTHS[month - 1]}-${isoDay[3]}`;
      }
    }
  }
  const formattedDay = trimmed.match(/^(\d{4})-([A-Za-z]{3})-(\d{2})(?:\s.*)?$/);
  if (formattedDay) {
    const monthIdx = TITLE_MONTHS.findIndex(
      (m) => m.toLowerCase() === formattedDay[2].toLowerCase()
    );
    if (monthIdx !== -1) {
      return `${formattedDay[1]}-${TITLE_MONTHS[monthIdx]}-${formattedDay[3]}`;
    }
  }
  return formatBirthYearMonth(trimmed);
}

/**
 * Formats structured YYYY-MM-DD and 24-hour HH:MM strictly as:
 * `YYYY-mmm-DD HH:MM AM/PM` (e.g. "1991-01-01", "07:47" -> "1991-Jan-01 07:47 AM").
 * Never converts through UTC.
 */
export function formatBirthDateTimeDisplay(
  dateOfBirth?: string | null,
  timeOfBirth?: string | null
): string {
  const rawDate = (dateOfBirth || "").trim();
  const rawTime = (timeOfBirth || "").trim();

  let formattedDate = "";
  const dobMatch = rawDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dobMatch) {
    const year = dobMatch[1];
    const monthIdx = parseInt(dobMatch[2], 10) - 1;
    const day = dobMatch[3];
    const monthAbbr = TITLE_MONTHS[monthIdx];
    if (monthAbbr) {
      formattedDate = `${year}-${monthAbbr}-${day}`;
    }
  }

  let formattedTime = "";
  const tobMatch = rawTime.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (tobMatch) {
    const hour24 = parseInt(tobMatch[1], 10);
    const minute = tobMatch[2];
    const meridiem = hour24 >= 12 ? "PM" : "AM";
    const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
    formattedTime = `${String(hour12).padStart(2, "0")}:${minute} ${meridiem}`;
  }

  if (formattedDate && formattedTime) return `${formattedDate} ${formattedTime}`;
  return formattedDate || formattedTime || "";
}

/**
 * Returns the dynamic maximum selectable birth year/month (`YYYY-MM`) enforcing
 * the 18-year minimum age relative to `referenceDate` (never hardcodes the year).
 * Example: December 2026 -> "2008-12".
 */
export function getMaxSelectableBirthYearMonth(
  referenceDate: Date = new Date()
): string {
  const maxYear = referenceDate.getFullYear() - 18;
  const month = String(referenceDate.getMonth() + 1).padStart(2, "0");
  return `${maxYear}-${month}`;
}

/**
 * Default birth year/month filter is ALWAYS Show All (`{ mode: "all" }`).
 * Automatic Born Before / Born After cutoffs are no longer applied by default.
 */
export function deriveDefaultBirthFilter(
  _primaryProfile?: { profileType: SeekerProfileType; dateOfBirth: string } | null
): BirthYearMonthFilter | null {
  return { mode: "all" };
}

export interface BirthFilterValidationResult {
  valid: boolean;
  error?: string;
  normalized: BirthYearMonthFilter;
}

/**
 * Validates and normalizes a birth year/month filter against the primary profile default.
 * Boundary rules (consistent across UI & backend):
 * - Cutoff "before": EXCLUSIVE (`candidateKey < cutoffKey`)
 * - Cutoff "after": EXCLUSIVE (`candidateKey > cutoffKey`)
 * - Custom range: INCLUSIVE (`startKey <= candidateKey && candidateKey <= endKey`)
 */
export function validateBirthYearMonthFilter(
  requested: Partial<BirthYearMonthFilter> | null | undefined,
  defaultFilter: BirthYearMonthFilter | null,
  referenceDate: Date = new Date()
): BirthFilterValidationResult {
  const maxYm = parseBirthYearMonth(getMaxSelectableBirthYearMonth(referenceDate));

  if (!requested || !requested.mode || requested.mode === "default" || requested.mode === "all") {
    return { valid: true, normalized: { mode: "all" } };
  }

  if (requested.mode === "cutoff") {
    const dir = requested.direction;
    if (dir !== "before" && dir !== "after") {
      return {
        valid: false,
        error: 'Cutoff direction must be "before" or "after".',
        normalized: defaultFilter ? { ...defaultFilter } : { mode: "all" },
      };
    }
    const parsed = parseBirthYearMonth(requested.cutoffYearMonth);
    if (!parsed) {
      return {
        valid: false,
        error: "Please enter a valid cutoff birth year/month (YYYY-MM).",
        normalized: defaultFilter ? { ...defaultFilter } : { mode: "all" },
      };
    }
    return {
      valid: true,
      normalized: {
        mode: "cutoff",
        direction: dir,
        cutoffYearMonth: parsed.isoKey,
      },
    };
  }

  if (requested.mode === "range") {
    const startParsed = parseBirthYearMonth(requested.startYearMonth);
    const endParsed = parseBirthYearMonth(requested.endYearMonth);
    if (!startParsed || !endParsed) {
      return {
        valid: false,
        error: "Custom range requires valid start and end birth year/month values (YYYY-MM).",
        normalized: defaultFilter ? { ...defaultFilter } : { mode: "all" },
      };
    }
    if (startParsed.numericKey > endParsed.numericKey) {
      return {
        valid: false,
        error: "Custom range start year/month must be earlier than or equal to the end year/month.",
        normalized: defaultFilter ? { ...defaultFilter } : { mode: "all" },
      };
    }
    if (maxYm && (startParsed.numericKey > maxYm.numericKey || endParsed.numericKey > maxYm.numericKey)) {
      return {
        valid: false,
        error: `Birth year/month cannot be later than ${maxYm.display} (minimum age 18).`,
        normalized: { mode: "all" },
      };
    }
    return {
      valid: true,
      normalized: {
        mode: "range",
        startYearMonth: startParsed.isoKey,
        endYearMonth: endParsed.isoKey,
      },
    };
  }

  return {
    valid: false,
    error: "Invalid birth year/month filter mode.",
    normalized: defaultFilter ? { ...defaultFilter } : { mode: "all" },
  };
}

/**
 * Evaluates whether a candidate's birth year/month satisfies the validated filter.
 * Compares strictly year and month (ignoring day and time).
 */
export function matchesBirthYearMonthFilter(
  candidateDateOfBirth: string | null | undefined,
  filter: BirthYearMonthFilter
): boolean {
  if (filter.mode === "all") return true;

  const candidateYm = parseBirthYearMonth(candidateDateOfBirth);
  if (!candidateYm) return false;

  if (filter.mode === "cutoff") {
    const cutoffYm = parseBirthYearMonth(filter.cutoffYearMonth);
    if (!cutoffYm) return true;
    if (filter.direction === "before") {
      return candidateYm.numericKey < cutoffYm.numericKey;
    }
    if (filter.direction === "after") {
      return candidateYm.numericKey > cutoffYm.numericKey;
    }
    return true;
  }

  if (filter.mode === "range") {
    const startYm = parseBirthYearMonth(filter.startYearMonth);
    const endYm = parseBirthYearMonth(filter.endYearMonth);
    if (!startYm || !endYm) return true;
    return (
      candidateYm.numericKey >= startYm.numericKey &&
      candidateYm.numericKey <= endYm.numericKey
    );
  }

  return true;
}

export function describeBirthFilter(filter: BirthYearMonthFilter): string {
  if (filter.mode === "all" || filter.mode === "default") return "Show All";
  if (filter.mode === "cutoff") {
    const ym = parseBirthYearMonth(filter.cutoffYearMonth);
    if (!ym) return "Cutoff filter";
    return filter.direction === "before"
      ? `Born before ${ym.display}`
      : `Born after ${ym.display}`;
  }
  if (filter.mode === "range") {
    const s = parseBirthYearMonth(filter.startYearMonth);
    const e = parseBirthYearMonth(filter.endYearMonth);
    if (!s || !e) return "Custom range";
    return `${s.display} to ${e.display} (inclusive)`;
  }
  return "Show All";
}
