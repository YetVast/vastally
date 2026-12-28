const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export interface NormalizedDateResult {
  raw: string;
  /** `YYYY-MM-DD`, when the text can only mean this one date. */
  normalized?: string;
  /** Day and month could be the other way around, as in 03/04/1995. */
  isAmbiguous: boolean;
}

const pad = (value: number | string) => String(value).padStart(2, "0");

function toIsoDate(year: number, month: number, day: number): string | undefined {
  if (year < 1900 || year > 2100) return undefined;
  const iso = `${year}-${pad(month)}-${pad(day)}`;
  const date = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(iso) ? iso : undefined;
}

/** Whether a text is a real date in the form `YYYY-MM-DD`; the 30th of February is none. */
export function isCalendarDate(text: string): boolean {
  const [, year, month, day] = text.match(/^(\d{4})-(\d{2})-(\d{2})$/) ?? [];
  return Boolean(year && toIsoDate(+year, +month, +day));
}

/** "Sep", "Sept" and "September" are month 9. Zero when it is no month. */
function monthNumber(name: string): number {
  const text = name.toLowerCase();
  if (text === "sept") return 9;
  return (
    MONTHS.findIndex((month) => [month, month.slice(0, 3)].some((m) => m.toLowerCase() === text)) + 1
  );
}

/** Reads a date in one of the usual notations. */
export function normalizeDate(dateText: string): NormalizedDateResult {
  const raw = dateText.trim();
  const found = (normalized?: string) => ({
    raw,
    ...(normalized ? { normalized } : {}),
    isAmbiguous: false,
  });

  const iso = raw.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (iso) return found(toIsoDate(+iso[1], +iso[2], +iso[3]));

  const dayFirst = raw.match(
    /^(\d{1,2})(?:st|nd|rd|th)?(?:\s+of\b)?[\s\-/.]+([a-z]+)[\s\-/,.]+(\d{4})$/i
  );
  if (dayFirst) return found(toIsoDate(+dayFirst[3], monthNumber(dayFirst[2]), +dayFirst[1]));

  const monthFirst = raw.match(/^([a-z]+)[\s\-/.]+(\d{1,2})(?:st|nd|rd|th)?[,\s\-/.]+(\d{4})$/i);
  if (monthFirst) {
    return found(toIsoDate(+monthFirst[3], monthNumber(monthFirst[1]), +monthFirst[2]));
  }

  const numeric = raw.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (numeric) {
    const [first, second, year] = numeric.slice(1).map(Number);
    if (first >= 1 && first <= 12 && second >= 1 && second <= 12 && first !== second) {
      return { raw, isAmbiguous: true };
    }
    return found(toIsoDate(year, second, first) ?? toIsoDate(year, first, second));
  }
  return found();
}

const TIME = /\b(\d{1,2})(?:[:.](\d{2}))?(?:[:.]\d{2})?\s*(a\.?m\.?|p\.?m\.?)?\b/i;

/** Hour and minute as written. Without AM or PM, only "10:43" is a time, and not "10.43". */
function readTime(text: string) {
  const match = text.match(TIME);
  if (!match || (!match[3] && !text.includes(":"))) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2] ?? 0);
  const meridiem = match[3] && (match[3].toLowerCase().startsWith("p") ? "PM" : "AM");
  const isValidHour = meridiem ? hour >= 1 && hour <= 12 : hour <= 23;
  return isValidHour && minute <= 59 ? { hour, minute: pad(minute), meridiem } : null;
}

/** "10:43pm" becomes "22:43", which is what a time field of a form needs. */
export function to24HourTime(text: string): string | undefined {
  const time = readTime(text);
  if (!time) return undefined;
  const { hour, minute, meridiem } = time;
  return `${pad(meridiem ? (hour % 12) + (meridiem === "PM" ? 12 : 0) : hour)}:${minute}`;
}

/** "10.43 p.m." becomes "10:43 PM". A time that can be in the morning or evening stays so. */
export function normalizeTime(text: string): string | undefined {
  const time = readTime(text);
  if (!time) return undefined;
  const { hour, minute, meridiem } = time;
  if (meridiem) return `${hour}:${minute} ${meridiem}`;
  if (hour === 0 || hour > 12) return format24HourTo12Hour(`${hour}:${minute}`);
  return `${hour}:${minute}`;
}

export function format24HourTo12Hour(time24: string): string {
  const match = time24.trim().match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (!match) return time24;
  const hour = Number(match[1]);
  return `${hour % 12 || 12}:${match[2]} ${hour >= 12 ? "PM" : "AM"}`;
}

/** A date and time to show to people, such as "27 July 1997, 10:43 PM". */
export function formatDateAndTimeDisplay(
  isoDate?: string,
  time24?: string,
  fallbackRawDate = ""
): string {
  let date = isoDate ?? fallbackRawDate.trim();
  if (isCalendarDate(date)) {
    const [year, month, day] = date.split("-").map(Number);
    date = `${day} ${MONTHS[month - 1]} ${year}`;
  }
  return [date, time24 && format24HourTo12Hour(time24)].filter(Boolean).join(", ");
}

const BEFORE_TIME = "(?:,|\\bat\\b|&|-|\\s)*";
const TIME_WITH_MERIDIEM = new RegExp(
  `${BEFORE_TIME}\\b((?:1[0-2]|0?[1-9])(?:[:.]\\d{2}){0,2}\\s*(?:a\\.?m\\.?|p\\.?m\\.?))\\b`,
  "i"
);
const TIME_WITH_COLON = new RegExp(
  `${BEFORE_TIME}\\b((?:[01]?\\d|2[0-3]):[0-5]\\d)(?::[0-5]\\d)?\\b`
);

/** Separates "27th July 1997, 10:43pm" into its date and its time. */
export function extractDateAndTime(rawInput: string): {
  date: NormalizedDateResult;
  time24?: string;
} {
  let dateText = rawInput.trim();
  const pattern = TIME_WITH_MERIDIEM.test(dateText) ? TIME_WITH_MERIDIEM : TIME_WITH_COLON;
  const time24 = to24HourTime(dateText.match(pattern)?.[1] ?? "");
  if (time24) {
    dateText = dateText
      .replace(pattern, " ")
      .replace(/^[\s,&\-]+|[\s,&\-]+$/g, "");
  }
  const withoutAgeAndWeekday = dateText
    .replace(/\((?:age|yrs?|years?)[^)]*\)/gi, "")
    .replace(/[,\s]+(?:sun|mon|tue|tues|wed|thu|thurs|fri|sat)(?:day)?\.?$/i, "")
    .replace(/^[,\s]+|[,\s]+$/g, "");
  return {
    date: normalizeDate(withoutAgeAndWeekday || dateText),
    ...(time24 ? { time24 } : {}),
  };
}
