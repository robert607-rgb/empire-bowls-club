export const rinkNumbers = [1, 2, 3, 4, 5, 6];
export const rinkSessions = ["10:00–12:00", "12:00–14:00", "14:00–16:00", "16:00–18:00", "18:00–21:00"];
export const bookingTypes = ["Roll Up", "League", "Competition", "Neutral"] as const;
export const bookingColourTypes = [...bookingTypes, "Fixture", "Maintenance"] as const;

export type BookingType = (typeof bookingTypes)[number];
export type BookingColourType = (typeof bookingColourTypes)[number];
export type BookingColours = Record<BookingColourType, string>;
export type BookingSelection = { rinkNumber: number; timeSlot: string };
export type Booking = BookingSelection & {
  id: number | null;
  bookingName: string;
  bookingLabel?: string;
  bookingType?: BookingColourType;
  fixtureKey?: string | null;
  canCancel?: boolean;
  notes?: string;
};

export const bookingResponseHeaders = {
  "cache-control": "private, no-store",
  vary: "Cookie, X-Empire-Admin",
  "x-robots-tag": "noindex, nofollow, noarchive",
};

export const defaultBookingColours: BookingColours = {
  "Roll Up": "#fbe4e7",
  League: "#e1eefb",
  Competition: "#eee5f8",
  Neutral: "#e9ece8",
  Fixture: "#fcf0cf",
  Maintenance: "#dceee8",
};

export function isBookingType(value: unknown): value is BookingType {
  return bookingTypes.some(type => type === value);
}

export function bookingKey({ rinkNumber, timeSlot }: BookingSelection) {
  return `${rinkNumber}:${timeSlot}`;
}

export function formatBookingSelection({ rinkNumber, timeSlot }: BookingSelection) {
  return `Rink ${rinkNumber} · ${timeSlot}`;
}

export function compareBookingSelections(a: BookingSelection, b: BookingSelection) {
  return a.rinkNumber - b.rinkNumber || a.timeSlot.localeCompare(b.timeSlot);
}

export function isMaintenanceSlot(date: string, slot: string) {
  return slot === rinkSessions[0] && new Date(`${date}T12:00:00Z`).getUTCDay() === 5;
}

export type MaintenanceOverride = {booking_date:string;rink_number:number;time_slot:string;closed:number};

export function closedForMaintenance(date:string,rink:number,slot:string,overrides:MaintenanceOverride[]) {
  const override=overrides.find(entry=>entry.booking_date===date&&entry.rink_number===rink&&entry.time_slot===slot);
  return override ? Boolean(override.closed) : isMaintenanceSlot(date,slot);
}

export function describeBooking(name: string, fixtureKey?: string | null): { bookingLabel: string; bookingType: BookingColourType } {
  if (fixtureKey) return { bookingLabel: name, bookingType: "Fixture" };
  const separator = name.lastIndexOf(" · ");
  const suffix = separator >= 0 ? name.slice(separator + 3) : "";
  if (isBookingType(suffix)) return { bookingLabel: name.slice(0, separator), bookingType: suffix };
  return { bookingLabel: name, bookingType: "Neutral" };
}

export function parseBookingColours(value: unknown): BookingColours | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const entries = Object.entries(value);
  if (entries.length !== bookingColourTypes.length) return null;
  const colours = {} as BookingColours;
  for (const type of bookingColourTypes) {
    const colour = entries.find(([key]) => key === type)?.[1];
    if (typeof colour !== "string" || !isPaleHexColour(colour)) return null;
    colours[type] = colour.toLowerCase();
  }
  return new Set(Object.values(colours)).size === bookingColourTypes.length ? colours : null;
}

function isPaleHexColour(value: string) {
  if (!/^#[\da-f]{6}$/i.test(value)) return false;
  const [r, g, b] = [1, 3, 5].map(offset => {
    const channel = Number.parseInt(value.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b >= 0.72;
}
