const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

/**
 * Fixed ID of a made-up test candidate, such as `RIYAPAT1991Jan010747A`, so that seeding twice
 * finds the first copy again. Real candidates get a random ID: this one gives away name and date
 * of birth.
 */
export function syntheticProfileId(candidate: {
  firstName: string;
  surname: string;
  dateOfBirth: string;
  timeOfBirth: string;
}): string {
  const name = `${candidate.firstName}${candidate.surname}`
    .normalize("NFKD")
    .replace(/[^a-zA-Z]/g, "")
    .toUpperCase()
    .slice(0, 7);
  const [year, month, day] = candidate.dateOfBirth.split("-");
  const [hour, minute] = candidate.timeOfBirth.split(":");
  const hour12 = String(Number(hour) % 12 || 12).padStart(2, "0");
  const half = Number(hour) >= 12 ? "P" : "A";
  return `${name}${year}${MONTHS[Number(month) - 1]}${day}${hour12}${minute}${half}`;
}
