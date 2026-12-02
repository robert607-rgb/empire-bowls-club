import {
  bookingKey,
  bookingResponseHeaders,
  compareBookingSelections,
  defaultBookingColours,
  describeBooking,
  formatBookingSelection,
  isBookingType,
  closedForMaintenance,
  type MaintenanceOverride,
  parseBookingColours,
  rinkNumbers,
  rinkSessions,
  type Booking,
  type BookingSelection,
} from "../../../../lib/empire-bookings";
import { isClubDate } from "../../../../lib/club-date";
import { playingMemberSql } from "../../../../lib/empire-membership";
import { apiError, cleanText, getEmpireDatabase, getEmpireSession, readJson, sameOrigin, unauthorized } from "../_server";
import { ensureMemberOwnership } from "../member-ownership";

type BookingRow = { id: number; rink_number: number; time_slot: string; booking_name: string; fixture_key: string | null; owner_id: number | null; notes: string };
type OccupiedSlot = Pick<BookingRow, "rink_number" | "time_slot">;

function json(value: unknown, status = 200) {
  return Response.json(value, { status, headers: bookingResponseHeaders });
}

async function bookingColours(db: D1Database) {
  const table = await db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name = 'empire_booking_colours'").first();
  if (!table) return defaultBookingColours;
  const row = await db.prepare("SELECT colours FROM empire_booking_colours WHERE id = 1").first<{ colours: string }>();
  try {
    return row ? parseBookingColours(JSON.parse(row.colours)) ?? defaultBookingColours : defaultBookingColours;
  } catch {
    return defaultBookingColours;
  }
}

function parseSelections(input: Record<string, unknown>): BookingSelection[] | null {
  const legacySlots = Array.isArray(input.timeSlots) ? input.timeSlots : [input.timeSlot];
  const submitted = Object.hasOwn(input, "selections") ? input.selections : legacySlots.map(timeSlot => ({
    rinkNumber: typeof input.rinkNumber === "string" ? Number(input.rinkNumber) : input.rinkNumber,
    timeSlot,
  }));
  if (!Array.isArray(submitted) || !submitted.length || submitted.length > rinkNumbers.length * rinkSessions.length) return null;
  const selections: BookingSelection[] = [];
  for (const value of submitted) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const rinkNumber = value.rinkNumber;
    const timeSlot = typeof value.timeSlot === "string" ? value.timeSlot.trim() : "";
    if (typeof rinkNumber !== "number" || !rinkNumbers.includes(rinkNumber) || !rinkSessions.includes(timeSlot)) return null;
    selections.push({ rinkNumber, timeSlot });
  }
  return new Set(selections.map(bookingKey)).size === selections.length ? selections.sort(compareBookingSelections) : null;
}

export async function GET(request: Request) {
  const session = await getEmpireSession(request);
  if (!session) return unauthorized();
  const date = new URL(request.url).searchParams.get("date");
  if (!isClubDate(date)) return json({ error: "Choose a valid booking date." }, 400);
  try {
    const db = await getEmpireDatabase();
    await ensureMemberOwnership(db);
    const [result, colours, rows] = await Promise.all([
      db.prepare("SELECT b.id, b.rink_number, b.time_slot, b.booking_name, b.fixture_key, b.notes, o.member_id AS owner_id FROM empire_bookings b LEFT JOIN empire_booking_owners o ON o.booking_id = b.id WHERE b.booking_date = ? ORDER BY b.rink_number, b.time_slot").bind(date).all<BookingRow>(),
      bookingColours(db),
      db.prepare('SELECT * FROM empire_maintenance_slots WHERE booking_date=?').bind(date).all<MaintenanceOverride>(),
    ]);
    const bookings: Booking[] = (result.results ?? [])
      .filter(booking => !closedForMaintenance(date,booking.rink_number,booking.time_slot,rows.results))
      .map(booking => ({
        id: booking.id,
        rinkNumber: booking.rink_number,
        timeSlot: booking.time_slot,
        bookingName: booking.booking_name,
        ...describeBooking(booking.booking_name, booking.fixture_key),
        fixtureKey: booking.fixture_key,
        notes: session.access === "admin" || session.member_id === booking.owner_id && booking.owner_id !== null ? booking.notes : undefined,
        canCancel: !booking.fixture_key && (session.access === "admin" || (session.member_id !== null && session.member_id === booking.owner_id)),
      }));
    for (const rinkNumber of rinkNumbers) for (const timeSlot of rinkSessions) {
      if (closedForMaintenance(date,rinkNumber,timeSlot,rows.results)) bookings.push({
        id:null,rinkNumber,timeSlot,bookingName:"Green maintenance",bookingLabel:"Closed for maintenance",bookingType:"Maintenance",
      });
    }
    return json({ bookings, colours });
  } catch (error) { return apiError(error); }
}

export async function POST(request: Request) {
  const session = await getEmpireSession(request);
  if (!session) return unauthorized();
  if (!sameOrigin(request)) return json({ error: "Invalid request origin." }, 403);
  try {
    const input = await readJson(request);
    const bookingDate = typeof input.bookingDate === "string" ? input.bookingDate.trim() : "";
    const selections = parseSelections(input);
    const bookingType = cleanText(input.bookingType, 20);
    const bookingNameInput = cleanText(input.bookingName, 100);
    if (!isClubDate(bookingDate) || !selections || (bookingType && !isBookingType(bookingType))
      || (session.access === "admin" && !bookingNameInput && input.memberId === undefined)) {
      return json({ error: "Please choose a valid date, rinks, sessions and booking details." }, 400);
    }
    if (session.access === "member" && session.member_id === null) {
      return json({ error: "Sign in with your own member details to book a rink." }, 403);
    }
    const db = await getEmpireDatabase();
    await ensureMemberOwnership(db);
    const member = session.access === "member" ? await db.prepare("SELECT name FROM empire_members WHERE id = ?").bind(session.member_id).first<{ name: string }>() : null;
    if (session.access === "member" && !member) return unauthorized();
    const submittedMemberId = input.memberId;
    const adminMemberId = session.access === "admin" && submittedMemberId !== undefined
      ? (typeof submittedMemberId === "number" || typeof submittedMemberId === "string" ? Number(submittedMemberId) : NaN)
      : null;
    if (adminMemberId !== null && (!Number.isSafeInteger(adminMemberId) || adminMemberId < 1)) return json({ error: "Choose a valid member." }, 400);
    const adminMember = adminMemberId
      ? await db.prepare(`SELECT m.name FROM empire_members m WHERE m.id = ? AND ${playingMemberSql("m")}`).bind(adminMemberId).first<{ name: string }>()
      : null;
    if (adminMemberId && !adminMember) return json({ error: "Choose an active playing member." }, 400);
    const ownerId = session.access === "member" ? session.member_id : adminMemberId;
    const name = member?.name || adminMember?.name || bookingNameInput;
    const bookingName = bookingType ? `${name} · ${bookingType}` : name;
    const payload = JSON.stringify(selections.map(selection => ({
      ...selection,
      id: Array.from(crypto.getRandomValues(new Uint8Array(6))).reduce((number, byte) => number * 256 + byte, 0) + 1,
    })));

    // Read conflicts and write every slot in one D1 transaction. A competing
    // reservation sees the winner's slots and skips every insert.
    const statements = [
      db.prepare("SELECT rink_number, time_slot FROM empire_bookings WHERE booking_date = ?").bind(bookingDate),
      db.prepare(`WITH requested AS (
        SELECT json_extract(value, '$.id') AS id, json_extract(value, '$.rinkNumber') AS rink, json_extract(value, '$.timeSlot') AS slot FROM json_each(?)
      ), details AS (
        SELECT ? AS day, ? AS name, ? AS created
      )
      INSERT INTO empire_bookings (id, booking_date, rink_number, time_slot, booking_name, created_at)
      SELECT id, day, rink, slot, name, created FROM requested CROSS JOIN details
      WHERE NOT EXISTS (
        SELECT 1 FROM requested r LEFT JOIN empire_maintenance_slots o ON o.booking_date=details.day AND o.rink_number=r.rink AND o.time_slot=r.slot
        WHERE COALESCE(o.closed, CASE WHEN strftime('%w',details.day)='5' AND r.slot=? THEN 1 ELSE 0 END)=1
      )
        AND (? IS NULL OR EXISTS (SELECT 1 FROM empire_members m WHERE m.id = ? AND ${playingMemberSql("m")}))
        AND NOT EXISTS (
        SELECT 1 FROM empire_bookings b JOIN requested r ON r.rink = b.rink_number AND r.slot = b.time_slot WHERE b.booking_date = details.day
      )`).bind(payload, bookingDate, bookingName, new Date().toISOString(), rinkSessions[0], ownerId, ownerId),
    ];
    if (ownerId !== null) {
      statements.push(db.prepare(`INSERT INTO empire_booking_owners (booking_id, member_id)
        SELECT json_extract(value, '$.id'), ? FROM json_each(?) WHERE changes() > 0`).bind(ownerId, payload));
    }
    const [found, saved] = await db.batch<OccupiedSlot>(statements);
    if (!saved.meta.changes) {
      const overrides=await db.prepare('SELECT * FROM empire_maintenance_slots WHERE booking_date=?').bind(bookingDate).all<MaintenanceOverride>();
      const occupied = new Set((found.results ?? []).map(row => bookingKey({ rinkNumber: row.rink_number, timeSlot: row.time_slot })));
      const conflicts = selections.flatMap(selection => {
        const key = bookingKey(selection);
        if (closedForMaintenance(bookingDate,selection.rinkNumber,selection.timeSlot,overrides.results)) return [{ ...selection, reason: "maintenance" }];
        if (occupied.has(key)) return [{ ...selection, reason: "booked" }];
        return [];
      });
      if (!conflicts.length) return json({ error: "The booking owner is no longer eligible to play." }, 403);
      const details = conflicts.map(conflict => `${formatBookingSelection(conflict)} (${conflict.reason})`).join(", ");
      return json({ error: `Sessions unavailable: ${details}. No bookings were saved.`, conflicts }, 409);
    }
    return json({ bookings: selections.map(selection => ({ ...selection, bookingDate, bookingName })) }, 201);
  } catch (error) { return apiError(error); }
}

export async function PUT(request: Request) {
  const session = await getEmpireSession(request);
  if (!session) return unauthorized();
  if (session.access !== "admin") return json({ error: "Bookings administrator access required." }, 403);
  if (!sameOrigin(request)) return json({ error: "Invalid request origin." }, 403);
  try {
    const body=await readJson(request);
    if(body.action==="maintenance"){
      const date=body.date,rink=Number(body.rinkNumber),slot=body.timeSlot,closed=body.closed;
      if(!isClubDate(date)||!rinkNumbers.includes(rink)||typeof slot!=="string"||!rinkSessions.includes(slot)||typeof closed!=="boolean")return json({error:"Choose a valid rink, date and session."},400);
      const db=await getEmpireDatabase();
      const result=await db.prepare(`INSERT INTO empire_maintenance_slots(booking_date,rink_number,time_slot,closed)
        SELECT ?1,?2,?3,?4 WHERE ?4=0 OR NOT EXISTS(
          SELECT 1 FROM empire_bookings WHERE booking_date=?1 AND rink_number=?2 AND time_slot=?3
        ) ON CONFLICT(booking_date,rink_number,time_slot) DO UPDATE SET closed=excluded.closed`).bind(date,rink,slot,Number(closed)).run();
      return result.meta.changes ? json({ok:true}):json({error:"Cancel the existing booking before closing its slot."},409);
    }
    const { colours: input } = body;
    const colours = parseBookingColours(input);
    if (!colours) return json({ error: "Choose a different pale colour for each booking type." }, 400);
    const db = await getEmpireDatabase();
    await db.prepare("CREATE TABLE IF NOT EXISTS empire_booking_colours (id INTEGER PRIMARY KEY CHECK (id = 1), colours TEXT NOT NULL)").run();
    await db.prepare("INSERT INTO empire_booking_colours (id, colours) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET colours = excluded.colours").bind(JSON.stringify(colours)).run();
    return json({ colours });
  } catch (error) { return apiError(error); }
}

export async function DELETE(request: Request) {
  const session = await getEmpireSession(request);
  if (!session) return unauthorized();
  if (!sameOrigin(request)) return json({ error: "Invalid request origin." }, 403);
  try {
    const input = await readJson(request);
    const id = Number(input.id);
    if (!Number.isSafeInteger(id) || id < 1) return json({ error: "Choose a valid booking to remove." }, 400);
    const db = await getEmpireDatabase();
    await ensureMemberOwnership(db);
    const booking = await db.prepare("SELECT b.fixture_key, o.member_id AS owner_id FROM empire_bookings b LEFT JOIN empire_booking_owners o ON o.booking_id = b.id WHERE b.id = ?").bind(id).first<{ fixture_key: string | null; owner_id: number | null }>();
    if (!booking) return json({ error: "That booking no longer exists." }, 404);
    if (booking.fixture_key) {
      return json({ error: "This rink is reserved by a fixture. Remove the fixture from the Admin Zone to release its rinks." }, 409);
    }
    if (session.access !== "admin" && (session.member_id === null || session.member_id !== booking.owner_id)) return json({ error: "Only the member who made this booking or an administrator can remove it." }, 403);
    const result = await db.batch([
      db.prepare("DELETE FROM empire_bookings WHERE id = ? AND fixture_key IS NULL AND (? = 'admin' OR EXISTS (SELECT 1 FROM empire_booking_owners WHERE booking_id = ? AND member_id = ?))").bind(id, session.access, id, session.member_id),
      db.prepare("DELETE FROM empire_booking_owners WHERE booking_id = ? AND NOT EXISTS (SELECT 1 FROM empire_bookings WHERE id = ?)").bind(id, id),
    ]);
    if (!result[0].meta.changes) return json({ error: "The booking changed. Refresh and try again." }, 409);
    return json({ removed: true });
  } catch (error) { return apiError(error); }
}

export async function PATCH(request: Request) {
  if (!sameOrigin(request)) return json({ error: "Invalid request origin." }, 403);
  const session = await getEmpireSession(request);
  if (!session) return unauthorized();
  try {
    const input = await readJson(request);
    const id = Number(input.id);
    if (!Number.isSafeInteger(id) || id < 1 || typeof input.notes !== "string" || input.notes.length > 400
      || typeof input.previous !== "string" || input.previous.length > 400) return json({ error: "Choose a booking and enter up to 400 characters." }, 400);
    const db = await getEmpireDatabase();
    await ensureMemberOwnership(db);
    const result = await db.prepare(`UPDATE empire_bookings SET notes = ? WHERE id = ? AND notes = ?
      AND (? = 'admin' OR (fixture_key IS NULL AND EXISTS (
        SELECT 1 FROM empire_booking_owners o JOIN empire_members m ON m.id = o.member_id
        WHERE o.booking_id = empire_bookings.id AND o.member_id = ? AND ${playingMemberSql("m")}
      )))`).bind(input.notes.trim(), id, input.previous, session.access, session.member_id).run();
    return result.meta.changes ? json({ ok: true }) : json({ error: "The booking changed or you do not have permission to edit it. Refresh and try again." }, 409);
  } catch (error) { return apiError(error); }
}
