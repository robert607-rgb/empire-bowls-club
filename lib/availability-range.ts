export function validAvailabilityDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === value;
}

export const availabilityChangeLimit = 366;

export function datesInAvailabilityRange(start: string, end: string, today: string): string[] {
  if (!validAvailabilityDate(start) || !validAvailabilityDate(end)) throw new Error("Choose valid start and end dates.");
  if (start < today) throw new Error("Choose a start date of today or later.");
  if (end < start) throw new Error("Choose an end date on or after the start date.");

  const firstDay = Date.parse(start + "T00:00:00Z");
  const lastDay = Date.parse(end + "T00:00:00Z");
  const millisecondsPerDay = 24 * 60 * 60 * 1000;
  const count = (lastDay - firstDay) / millisecondsPerDay + 1;
  if (count > availabilityChangeLimit) throw new Error(`Choose up to ${availabilityChangeLimit} days at a time.`);

  return Array.from({length:count}, (_,index) => new Date(firstDay + index * millisecondsPerDay).toISOString().slice(0,10));
}
