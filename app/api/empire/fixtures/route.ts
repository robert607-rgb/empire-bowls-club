import { clubToday, isClubDate } from "../../../../lib/club-date";
import { ensureFixtureWorkflow, teamFixtureId } from "../../../../lib/fixture-workflow";
import { ensureSignupDetails } from "../../../../lib/signup-details";
import { apiError, cleanText, getEmpireDatabase, hasEmpireAccess, readJson, sameOrigin, unauthorized } from "../_server";
import { ensureMemberOwnership } from "../member-ownership";

const timeSlots = [
  { label: "10:00–12:00", start: 10 * 60, end: 12 * 60 },
  { label: "12:00–14:00", start: 12 * 60, end: 14 * 60 },
  { label: "14:00–16:00", start: 14 * 60, end: 16 * 60 },
  { label: "16:00–18:00", start: 16 * 60, end: 18 * 60 },
  { label: "18:00–21:00", start: 18 * 60, end: 21 * 60 },
] as const;

type FixtureRow = {
  id: number;
  fixture_date: string;
  start_time: string;
  opponent: string;
  competition: string;
  rink_count: number;
  rinks_json: string;
  time_slot: string;
  booking_key: string;
  result_text: string | null;
  venue: string;
  cancelled: number;
  revision: string;
};

type FixtureDetails = {
  date: string;
  time: string;
  opponent: string;
  competition: string;
  rinks: number | number[];
  venue: string;
  slot: string;
  result: string;
};

function problem(error: string, status: number) {
  return Response.json({ error }, { status, headers: { "cache-control": "no-store" } });
}

function readRinks(value: unknown): number | number[] | null {
  if (Array.isArray(value)) {
    const rinks = [...new Set(value.map(Number))].sort((a, b) => a - b);
    return rinks.length && rinks.every(rink => Number.isInteger(rink) && rink >= 1 && rink <= 6) ? rinks : null;
  }
  const count = Number(value);
  return Number.isInteger(count) && count >= 1 && count <= 6 ? count : null;
}

function fixtureSlot(time: string) {
  const [hours, minutes] = time.split(":").map(Number);
  const total = hours * 60 + minutes;
  return timeSlots.find(slot => total >= slot.start && total < slot.end)?.label ?? "";
}

function isMaintenanceSlot(date: string, timeSlot: string) {
  return timeSlot === "10:00–12:00" && new Date(`${date}T12:00:00Z`).getUTCDay() === 5;
}

function storedRinks(value: string): number[] {
  try {
    const parsed: unknown = JSON.parse(value);
    if (Array.isArray(parsed)) return parsed.map(Number).filter(rink => Number.isInteger(rink) && rink >= 1 && rink <= 6);
  } catch {
    // Older records remain visible even if their rink list is unreadable.
  }
  return [];
}

function mapFixture(row: FixtureRow, admin = false) {
  return {
    id: row.id,
    date: row.fixture_date,
    time: row.start_time,
    opponent: row.opponent,
    competition: row.competition,
    rinkCount: row.rink_count,
    rinks: storedRinks(row.rinks_json),
    venue: row.venue,
    cancelled: Boolean(row.cancelled),
    result: row.result_text ?? "",
    ...(admin ? { revision: row.revision } : {}),
  };
}

function readFixture(value: unknown, previous?: FixtureRow): FixtureDetails | null {
  const input = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const date = input.date === undefined ? previous?.fixture_date ?? "" : cleanText(input.date, 40);
  const time = input.time === undefined ? previous?.start_time ?? "" : cleanText(input.time, 40);
  const opponent = input.opponent === undefined ? previous?.opponent ?? "" : cleanText(input.opponent, 160);
  const competition = input.competition === undefined ? previous?.competition ?? "" : cleanText(input.competition, 160);
  const venueInput = input.venue === undefined ? previous?.venue ?? "" : cleanText(input.venue, 80);
  const venue = ["Home", "Away", "Home & Away"].find(location => location.toLowerCase() === venueInput.toLowerCase()) ?? venueInput;
  const requested = input.rinks === undefined && previous ? storedRinks(previous.rinks_json) : input.rinks;
  const unreservedEvent = competition === "Club event" && (venue === "Away" || (Array.isArray(requested) && requested.length === 0));
  const rinks = venue === "Away" || unreservedEvent ? [] : readRinks(requested);
  const result = input.result === undefined ? previous?.result_text ?? "" : cleanText(input.result, 120);
  const slot = venue === "Away" || unreservedEvent ? "" : fixtureSlot(time);
  if (!isClubDate(date) || (!(unreservedEvent && !time) && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) ||
      (!slot && venue !== "Away" && !unreservedEvent) || !opponent || !competition || rinks === null) return null;
  return { date, time, opponent, competition, venue, rinks, slot, result };
}

function matchKey(fixture: Pick<FixtureDetails, "date" | "time" | "opponent" | "competition">) {
  return [fixture.date, fixture.time, fixture.opponent.trim().toLowerCase(), fixture.competition.trim().toLowerCase()].join("\u0000");
}

function bookingConflict(error: unknown) {
  if (String(error).toLowerCase().includes("unique")) {
    return problem("A fixture or required rink slot is already booked. Nothing was changed.", 409);
  }
  return apiError(error);
}

export async function GET(request?: Request) {
  try {
    const db = await getEmpireDatabase();
    await ensureFixtureWorkflow(db);
    const admin = request?.headers.get("x-empire-admin") === "1" && await hasEmpireAccess(request, true);
    const result = await db.prepare("SELECT * FROM empire_fixtures ORDER BY fixture_date, start_time, opponent").all<FixtureRow>();
    return Response.json(
      { fixtures: result.results.map(row => mapFixture(row, admin)) },
      { headers: admin ? { "cache-control": "private, no-store", vary: "Cookie", "x-robots-tag": "noindex" } : { "cache-control": "no-store" } },
    );
  } catch (error) {
    return apiError(error);
  }
}

export async function PUT(request: Request) {
  if (!(await hasEmpireAccess(request, true))) return unauthorized();
  if (!sameOrigin(request)) return problem("Invalid request origin.", 403);
  try {
    const input = await readJson(request);
    const id = Number(input.id);
    if (!Number.isSafeInteger(id) || id < 1) return problem("Choose a valid fixture.", 400);
    const db = await getEmpireDatabase();
    await ensureFixtureWorkflow(db);
    const current = await db.prepare("SELECT * FROM empire_fixtures WHERE id = ?").bind(id).first<FixtureRow>();
    if (!current) return problem("Fixture not found.", 404);
    const previousRevision = typeof input.revision === "string" ? input.revision : current.revision;
    const revision = crypto.randomUUID();
    if (!["date", "time", "opponent", "competition", "rinks", "venue", "cancelled"].some(field => field in input)) {
      if (typeof input.result !== "string") return problem("Enter a result.", 400);
      const updated = await db.prepare("UPDATE empire_fixtures SET result_text = ?, revision = ? WHERE id = ? AND revision = ? RETURNING *")
        .bind(cleanText(input.result, 120) || null, revision, id, previousRevision).first<FixtureRow>();
      return updated ? Response.json({ fixture: mapFixture(updated, true) }) : problem("This fixture changed. Reload it before saving.", 409);
    }

    const fixture = readFixture(input, current);
    if (!fixture || !Array.isArray(fixture.rinks)) return problem("Enter the match details and select at least one rink for home games.", 400);
    if (input.cancelled !== undefined && typeof input.cancelled !== "boolean") return problem("Choose a valid fixture status.", 400);
    const cancelled = input.cancelled === undefined ? Boolean(current.cancelled) : input.cancelled;
    const matchCount = fixture.venue === "Away" ? current.rink_count : fixture.rinks.length;
    const reserveRinks = !cancelled && fixture.venue !== "Away";
    if (reserveRinks && isMaintenanceSlot(fixture.date, fixture.slot)) return problem("That time is in the protected Friday maintenance session.", 409);
    if (cancelled) await ensureSignupDetails(db);

    const updated = "EXISTS (SELECT 1 FROM empire_fixtures WHERE id = ? AND revision = ?)";
    const results = await db.batch([
      db.prepare(`UPDATE empire_fixtures SET fixture_date = ?, start_time = ?, opponent = ?, competition = ?,
        rink_count = ?, rinks_json = ?, time_slot = ?, venue = ?, cancelled = ?, result_text = ?, revision = ?
        WHERE id = ? AND revision = ? AND NOT EXISTS (SELECT 1 FROM empire_fixtures f
          WHERE f.id != ? AND f.fixture_date = ? AND f.start_time = ? AND lower(trim(f.opponent)) = lower(trim(?))
              AND lower(trim(f.competition)) = lower(trim(?)))`)
        .bind(fixture.date, fixture.time, fixture.opponent, fixture.competition, matchCount,
          JSON.stringify(fixture.rinks), fixture.slot, fixture.venue, Number(cancelled), fixture.result || null,
          revision, id, previousRevision, id, fixture.date, fixture.time, fixture.opponent, fixture.competition),
      db.prepare(`DELETE FROM empire_bookings WHERE fixture_key = ? AND ${updated}`).bind(current.booking_key, id, revision),
      ...(reserveRinks ? [db.prepare(`INSERT INTO empire_bookings (booking_date, rink_number, time_slot, booking_name, fixture_key, created_at)
        SELECT ?, value, ?, ?, ?, ? FROM json_each(?) WHERE ${updated}`).bind(fixture.date, fixture.slot,
        `${fixture.competition}: v ${fixture.opponent}`, current.booking_key, new Date().toISOString(), JSON.stringify(fixture.rinks), id, revision)] : []),
      ...(cancelled ? [db.prepare(`UPDATE empire_player_requests SET closed = 1, revision = ? WHERE fixture_id = ? AND ${updated}`)
        .bind(crypto.randomUUID(), id, id, revision)] : []),
    ]);
    if (!results[0].meta.changes) return problem("This fixture changed or a fixture with those details already exists. Nothing was changed.", 409);
    const saved: FixtureRow = {
      ...current, fixture_date: fixture.date, start_time: fixture.time, opponent: fixture.opponent, competition: fixture.competition,
      rink_count: matchCount, rinks_json: JSON.stringify(fixture.rinks), time_slot: fixture.slot, venue: fixture.venue,
      cancelled: Number(cancelled), result_text: fixture.result || null, revision,
    };
    return Response.json({ fixture: mapFixture(saved, true) });
  } catch (error) {
    return bookingConflict(error);
  }
}

export async function POST(request: Request) {
  if (!(await hasEmpireAccess(request, true))) return unauthorized();
  if (!sameOrigin(request)) return problem("Invalid request origin.", 403);
  try {
    const input = await readJson(request);
    if (Array.isArray(input.fixtures) && input.fixtures.length > 1) return problem("Seasonal fixture lists are managed by Bowls Club Digital. Add individual fixtures here.", 403);
    if (!Array.isArray(input.fixtures) || !input.fixtures.length) {
      return problem("Enter one fixture at a time.", 400);
    }
    const fixtures = input.fixtures.map(value => readFixture(value));
    const invalid = fixtures.findIndex(fixture => !fixture);
    if (invalid >= 0) return problem(`Row ${invalid + 2} needs a valid date, time, opponent, competition and, for home games, 1–6 rinks.`, 400);
    const validFixtures = fixtures as FixtureDetails[];
    const duplicateRows = new Set<string>();
    for (const fixture of validFixtures) {
      const key = matchKey(fixture);
      if (duplicateRows.has(key)) return problem(`The spreadsheet includes the same fixture more than once (${fixture.opponent} on ${fixture.date}).`, 400);
      duplicateRows.add(key);
    }

    const db = await getEmpireDatabase();
    await ensureFixtureWorkflow(db);
    const dates = JSON.stringify([...new Set(validFixtures.map(fixture => fixture.date))]);
    const [existingBookings, existingFixtures] = await Promise.all([
      db.prepare("SELECT booking_date, rink_number, time_slot FROM empire_bookings WHERE booking_date IN (SELECT value FROM json_each(?))")
        .bind(dates).all<{ booking_date: string; rink_number: number; time_slot: string }>(),
      db.prepare("SELECT fixture_date, start_time, opponent, competition FROM empire_fixtures WHERE fixture_date IN (SELECT value FROM json_each(?))")
        .bind(dates).all<Pick<FixtureRow, "fixture_date" | "start_time" | "opponent" | "competition">>(),
    ]);
    const occupied = new Map<string, Set<number>>();
    for (const booking of existingBookings.results) {
      const key = `${booking.booking_date}\u0000${booking.time_slot}`;
      const rinks = occupied.get(key) ?? new Set<number>();
      rinks.add(booking.rink_number);
      occupied.set(key, rinks);
    }
    const savedKeys = new Set(existingFixtures.results.map(fixture => matchKey({ ...fixture, date: fixture.fixture_date, time: fixture.start_time })));
    const prepared: Array<FixtureDetails & { rinks: number[]; bookingKey: string }> = [];
    for (const fixture of validFixtures) {
      if (isMaintenanceSlot(fixture.date, fixture.slot)) return problem(`${fixture.opponent} on ${fixture.date} falls in the protected Friday maintenance session.`, 409);
      if (savedKeys.has(matchKey(fixture))) return problem(`${fixture.opponent} on ${fixture.date} is already in the fixture list.`, 409);
      const key = `${fixture.date}\u0000${fixture.slot}`;
      const occupiedRinks = occupied.get(key) ?? new Set<number>();
      const rinks = Array.isArray(fixture.rinks)
        ? fixture.rinks : [1, 2, 3, 4, 5, 6].filter(rink => !occupiedRinks.has(rink)).slice(0, fixture.rinks);
      if (fixture.venue !== "Away") {
        if (rinks.length !== (Array.isArray(fixture.rinks) ? fixture.rinks.length : fixture.rinks) || rinks.some(rink => occupiedRinks.has(rink))) {
          return problem(`There are not enough free rinks for ${fixture.opponent} on ${fixture.date} at ${fixture.time}. No fixtures were added.`, 409);
        }
        rinks.forEach(rink => occupiedRinks.add(rink));
        occupied.set(key, occupiedRinks);
      }
      prepared.push({ ...fixture, rinks, bookingKey: crypto.randomUUID() });
    }

    const createdAt = new Date().toISOString();
    const rows = JSON.stringify(prepared);
    await db.batch([
      db.prepare(`INSERT INTO empire_fixtures (fixture_date, start_time, opponent, competition, rink_count, rinks_json, time_slot, booking_key, created_at, venue, result_text)
        SELECT json_extract(value, '$.date'), json_extract(value, '$.time'), json_extract(value, '$.opponent'), json_extract(value, '$.competition'),
          json_array_length(value, '$.rinks'), json_extract(value, '$.rinks'), json_extract(value, '$.slot'), json_extract(value, '$.bookingKey'),
          ?, json_extract(value, '$.venue'), NULLIF(json_extract(value, '$.result'), '') FROM json_each(?)`).bind(createdAt, rows),
      db.prepare(`INSERT INTO empire_bookings (booking_date, rink_number, time_slot, booking_name, fixture_key, created_at)
        SELECT json_extract(row.value, '$.date'), rink.value, json_extract(row.value, '$.slot'),
          json_extract(row.value, '$.competition') || ': v ' || json_extract(row.value, '$.opponent'),
          json_extract(row.value, '$.bookingKey'), ?
        FROM json_each(?) row JOIN json_each(row.value, '$.rinks') rink WHERE json_extract(row.value, '$.venue') != 'Away'`).bind(createdAt, rows),
    ]);
    return Response.json({ imported: prepared.length }, { status: 201 });
  } catch (error) {
    return bookingConflict(error);
  }
}

export async function DELETE(request: Request) {
  if (!(await hasEmpireAccess(request, true))) return unauthorized();
  if (!sameOrigin(request)) return problem("Invalid request origin.", 403);
  try {
    const input = await readJson(request);
    const id = Number(input.id);
    if (!Number.isSafeInteger(id) || id < 1) return problem("Choose a valid fixture.", 400);
    const db = await getEmpireDatabase();
    await ensureFixtureWorkflow(db);
    await ensureSignupDetails(db);
    await ensureMemberOwnership(db);
    const fixture = await db.prepare("SELECT * FROM empire_fixtures WHERE id = ?").bind(id).first<FixtureRow>();
    if (!fixture) return problem("Fixture not found.", 404);
    const revision = typeof input.revision === "string" ? input.revision : fixture.revision;
    const current = "EXISTS (SELECT 1 FROM empire_fixtures WHERE id = ? AND revision = ?)";
    const now = new Date();
    const results = await db.batch([
      db.prepare(`DELETE FROM empire_bookings WHERE fixture_key = ? AND ${current}`).bind(fixture.booking_key, id, revision),
      db.prepare(`INSERT OR IGNORE INTO empire_team_sheet_archives (sheet_id, archived_at)
        SELECT s.id, ? FROM empire_team_sheets s WHERE ${teamFixtureId} = ? AND ${current}`).bind(now.toISOString(), id, id, revision),
      db.prepare(`UPDATE empire_team_sheets AS s SET opponent = ?, competition = ?, match_date = ?,
        rinks_json = json_remove(json_set(s.rinks_json, '$.fixtureRemoved', 1, '$.startTime', ?,
          '$.venue', COALESCE(NULLIF(?, ''), json_extract(s.rinks_json, '$.venue'))), '$.fixtureId')
        WHERE ${teamFixtureId} = ? AND ${current}`).bind(fixture.opponent, fixture.competition, fixture.fixture_date, fixture.start_time, fixture.venue, id, id, revision),
      db.prepare(`UPDATE empire_player_requests SET fixture_id = NULL, match_name = ?, match_date = ?, start_time = ?,
        venue = COALESCE(NULLIF(?, ''), venue), closed = 1, archived_at = COALESCE(archived_at, ?), revision = ?
        WHERE fixture_id = ? AND (archived_at IS NOT NULL OR ? < ?) AND ${current}`)
        .bind(`Empire v ${fixture.opponent}`, fixture.fixture_date, fixture.start_time, fixture.venue, now.toISOString(), crypto.randomUUID(), id,
          fixture.fixture_date, clubToday(now), id, revision),
      db.prepare(`DELETE FROM empire_player_signups WHERE request_id IN
        (SELECT id FROM empire_player_requests WHERE fixture_id = ?) AND ${current}`).bind(id, id, revision),
      db.prepare(`DELETE FROM empire_signup_details WHERE request_id IN
        (SELECT id FROM empire_player_requests WHERE fixture_id = ?) AND ${current}`).bind(id, id, revision),
      db.prepare(`DELETE FROM empire_player_requests WHERE fixture_id = ? AND ${current}`).bind(id, id, revision),
      db.prepare("DELETE FROM empire_fixtures WHERE id = ? AND revision = ?").bind(id, revision),
    ]);
    return results.at(-1)?.meta.changes
      ? Response.json({ removed: true })
      : problem("This fixture changed. Reload it before deleting.", 409);
  } catch (error) {
    return apiError(error);
  }
}
