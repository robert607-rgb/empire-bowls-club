import { clubToday, isClubDate } from "../../../../lib/club-date";
import { bookingResponseHeaders, describeBooking, closedForMaintenance, rinkNumbers, rinkSessions, type MaintenanceOverride } from "../../../../lib/empire-bookings";
import { rinkUsage, rinkUsageForPeriod, usagePeriods, usageRange } from "../../../../lib/rink-usage";
import { apiError, getEmpireDatabase, getEmpireSession, unauthorized } from "../_server";

type UsageBooking = {
  id: number;
  booking_date: string;
  rink_number: number;
  time_slot: string;
  booking_name: string;
  fixture_key: string | null;
};

function dateString(date: Date) {
  return date.toISOString().slice(0, 10);
}

function minutes(time: string) {
  const [hours, mins] = time.split(":").map(Number);
  return hours * 60 + mins;
}

export async function GET(request: Request) {
  try {
    const session = await getEmpireSession(request);
    if (!session) return unauthorized();
    if (session.access !== "admin") {
      return Response.json({ error: "Bookings administrator access required." }, { status: 403, headers: bookingResponseHeaders });
    }

    const parameters = new URL(request.url).searchParams;
    const requestedPeriod = parameters.get("period");
    const period = usagePeriods.find(value => value === requestedPeriod);
    const today = clubToday();
    const day = parameters.get("date") ?? today;
    if ((requestedPeriod !== null && !period) || !isClubDate(day)) {
      return Response.json({ error: "Choose a valid usage period and date." }, { status: 400, headers: bookingResponseHeaders });
    }

    const firstRecentDay = new Date(today + "T00:00:00Z");
    firstRecentDay.setUTCDate(firstRecentDay.getUTCDate() - 6);
    const range = period ? usageRange(day, period) : { start: [today.slice(0, 4) + "-01-01", dateString(firstRecentDay)].sort()[0], end: today };
    if (!isClubDate(range.start) || !isClubDate(range.end)) {
      return Response.json({ error: "Choose a date with a valid usage period." }, { status: 400, headers: bookingResponseHeaders });
    }
    const db = await getEmpireDatabase();
    const found = await db.prepare(`SELECT id, booking_date, rink_number, time_slot, booking_name, fixture_key
      FROM empire_bookings WHERE booking_date BETWEEN ? AND ? ORDER BY booking_date, time_slot, rink_number`)
      .bind(range.start, range.end).all<UsageBooking>();

    const overrides=await db.prepare('SELECT * FROM empire_maintenance_slots WHERE booking_date BETWEEN ? AND ?').bind(range.start,range.end).all<MaintenanceOverride>();
    const details = (found.results ?? []).flatMap(row => {
      if (closedForMaintenance(row.booking_date,row.rink_number,row.time_slot,overrides.results)) return [];
      const [startTime, endTime] = row.time_slot.split("–");
      if (!/^\d\d:\d\d$/.test(startTime) || !/^\d\d:\d\d$/.test(endTime ?? "") || minutes(endTime) <= minutes(startTime)) return [];
      return [{
        id: row.id,
        date: row.booking_date,
        rink: row.rink_number,
        startTime,
        endTime,
        ...describeBooking(row.booking_name, row.fixture_key),
      }];
    });
    const bookings = details.map(row => ({
      booking_date: row.date,
      rink: row.rink,
      booking_time: row.startTime,
      duration_minutes: minutes(row.endTime) - minutes(row.startTime),
    }));
    const closures = [];
    for (const date = new Date(range.start + "T00:00:00Z"); dateString(date) <= range.end; date.setUTCDate(date.getUTCDate() + 1)) {
      const booking_date=dateString(date);
      for(const rink of rinkNumbers)for(const slot of rinkSessions){
        if(!closedForMaintenance(booking_date,rink,slot,overrides.results))continue;
        const [start,end]=slot.split("–");
        closures.push({booking_date,rink,booking_time:start,duration_minutes:minutes(end)-minutes(start)});
      }
    }
    const result = period
      ? { ...range, ...rinkUsageForPeriod(range.start, range.end, rinkSessions, rinkNumbers.length, bookings, closures), details }
      : rinkUsage(today, rinkSessions, rinkNumbers.length, bookings, closures, []);
    return Response.json(result, { headers: bookingResponseHeaders });
  } catch (error) {
    return apiError(error);
  }
}
