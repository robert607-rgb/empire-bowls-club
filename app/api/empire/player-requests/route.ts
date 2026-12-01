import { clubToday, isClubDate } from "../../../../lib/club-date";
import { playingMemberSql } from "../../../../lib/empire-membership";
import { ensureFixtureWorkflow } from "../../../../lib/fixture-workflow";
import { actionableSignup, ensureSignupDetails, legacySignupCount, registeredSignupCount, signupLimit } from "../../../../lib/signup-details";
import {
  apiError, cleanText, getEmpireDatabase, getEmpireSession, hasEmpireAccess, readJson, sameOrigin, unauthorized,
} from "../_server";
import { ensureMemberOwnership } from "../member-ownership";

type PlayerRequestRow = {
  id: number;
  match_name: string;
  match_date: string;
  signup_limit: number | null;
  names_json: string;
  start_time: string;
  venue: string;
  instructions: string;
  fixture_id: number | null;
  fixture_cancelled: number | null;
  closed: number;
  archived_at: string | null;
  revision: string;
};

type Signup = { request_id: number; member_id: number; member_name: string };
type Database = Awaited<ReturnType<typeof getEmpireDatabase>>;

const privateHeaders = { "cache-control": "private, no-store", vary: "Cookie", "x-robots-tag": "noindex" };
const fixtureTitle = "'Empire v ' || f.opponent";
const requestDetails = `FROM empire_player_requests p
  LEFT JOIN empire_fixtures f ON p.fixture_id = f.id
  LEFT JOIN empire_signup_details d ON p.id = d.request_id`;
const requestFields = `p.id, COALESCE(${fixtureTitle}, p.match_name) AS match_name,
  COALESCE(f.fixture_date, p.match_date) AS match_date, ${signupLimit} AS signup_limit, p.names_json,
  COALESCE(f.start_time, p.start_time, d.start_time, '') AS start_time,
  COALESCE(NULLIF(f.venue, ''), p.venue, d.venue, '') AS venue,
  p.instructions, p.fixture_id, f.cancelled AS fixture_cancelled, p.closed, p.archived_at, p.revision`;

function problem(error: string, status: number) {
  return Response.json({ error }, { status, headers: privateHeaders });
}

function readNames(value: string) {
  try {
    const parsed: unknown = JSON.parse(value || "[]");
    return Array.isArray(parsed) ? parsed.map(name => cleanText(name, 120)).filter(Boolean) : [];
  } catch {
    return [];
  }
}

function mapRequest(row: PlayerRequestRow, signups: Signup[], today: string, memberId: number | null, admin: boolean) {
  const legacyNames = readNames(row.names_json);
  const names = [...legacyNames, ...signups.map(signup => signup.member_name)];
  const expired = row.match_date < today;
  const archived = Boolean(row.archived_at);
  const cancelled = row.fixture_id !== null && row.fixture_cancelled !== 0;
  return {
    id: row.id, match: row.match_name, date: row.match_date, playersRequired: row.signup_limit,
    time: row.start_time, venue: row.venue, instructions: row.instructions, fixtureId: row.fixture_id,
    names, count: names.length, expired, archived, cancelled,
    closed: Boolean(row.closed) || expired || archived || cancelled,
    joined: memberId !== null && signups.some(signup => signup.member_id === memberId),
    ...(admin ? {
      revision: row.revision, legacyNames,
      registered: signups.map(signup => ({ memberId: signup.member_id, name: signup.member_name })),
    } : {}),
  };
}

function parseCapacity(input: unknown): number | null | undefined {
  if (input === null || (typeof input === "string" && !input.trim())) return null;
  if (typeof input !== "number" && (typeof input !== "string" || !/^\d+$/.test(input.trim()))) return undefined;
  const number = Number(input);
  return Number.isSafeInteger(number) && number > 0 ? number : undefined;
}

function editDetails(input: Record<string, unknown>, previous?: PlayerRequestRow) {
  const match = input.match === undefined ? previous?.match_name ?? "" : cleanText(input.match, 160);
  const date = input.date === undefined ? previous?.match_date ?? "" : cleanText(input.date, 40);
  const time = input.time === undefined ? previous?.start_time ?? "" : cleanText(input.time, 40);
  const venue = input.venue === undefined ? previous?.venue ?? "" : cleanText(input.venue, 80);
  const instructions = input.instructions === undefined ? previous?.instructions ?? "" : cleanText(input.instructions, 1000);
  const fixtureId = input.fixtureId === undefined || input.fixtureId === "" || input.fixtureId === null
    ? previous?.fixture_id ?? null
    : Number(input.fixtureId);
  const limit = input.playersRequired === undefined ? previous?.signup_limit ?? null : parseCapacity(input.playersRequired);
  if (limit === undefined || (fixtureId !== null && (!Number.isSafeInteger(fixtureId) || fixtureId < 1))) return null;
  if (fixtureId === null && (!match || !isClubDate(date) || (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)))) return null;
  return { match, date, time, venue, instructions, fixtureId, limit };
}

async function readRequest(db: Database, id: number) {
  return db.prepare(`SELECT ${requestFields} ${requestDetails} WHERE p.id = ?`).bind(id).first<PlayerRequestRow>();
}

async function requestResponse(db: Database, id: number, memberId: number | null, admin: boolean, status = 200) {
  const row = await readRequest(db, id);
  if (!row) return problem("Sign-up sheet not found.", 404);
  const signups = (await db.prepare("SELECT request_id, member_id, member_name FROM empire_player_signups WHERE request_id = ? ORDER BY rowid").bind(id).all<Signup>()).results;
  return Response.json({ request: mapRequest(row, signups, clubToday(), memberId, admin) }, { status, headers: privateHeaders });
}

async function signupDatabase() {
  const db = await getEmpireDatabase();
  await ensureSignupDetails(db);
  await ensureFixtureWorkflow(db);
  await ensureMemberOwnership(db);
  return db;
}

export async function GET(request: Request) {
  const session = await getEmpireSession(request);
  if (!session || (session.access === "member" && "playing" in session && session.playing === false)) return unauthorized();
  try {
    const db = await signupDatabase();
    const today = clubToday();
    const admin = session.access === "admin";
    const rows = (await db.prepare(`SELECT ${requestFields} ${requestDetails}
      ${admin ? "" : "WHERE p.archived_at IS NULL AND COALESCE(f.fixture_date, p.match_date) >= ? AND (p.fixture_id IS NULL OR (f.id IS NOT NULL AND f.cancelled = 0))"}
      ORDER BY COALESCE(f.fixture_date, p.match_date), p.id`).bind(...(admin ? [] : [today])).all<PlayerRequestRow>()).results;
    const byRequest = new Map<number, Signup[]>();
    const signups = rows.length ? (await db.prepare(
      "SELECT request_id, member_id, member_name FROM empire_player_signups WHERE request_id IN (SELECT value FROM json_each(?)) ORDER BY rowid"
    ).bind(JSON.stringify(rows.map(row => row.id))).all<Signup>()).results : [];
    for (const signup of signups) {
      const list = byRequest.get(signup.request_id) ?? [];
      list.push(signup);
      byRequest.set(signup.request_id, list);
    }
    return Response.json({
      requests: rows.map(row => mapRequest(row, byRequest.get(row.id) ?? [], today, session.member_id, admin)),
    }, { headers: privateHeaders });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request) {
  if (!(await hasEmpireAccess(request, true))) return unauthorized();
  if (!sameOrigin(request)) return problem("Invalid request origin.", 403);
  try {
    const input = await readJson(request);
    const details = editDetails(input);
    if (!details) return problem("Enter valid match details and leave capacity blank or use a positive whole number.", 400);
    const db = await signupDatabase();
    const { match, date, time, venue, limit, instructions, fixtureId } = details;
    const now = new Date();
    const fields = "match_name, match_date, players_required, signup_limit, names_json, created_at, start_time, venue, instructions, fixture_id";
    const result = fixtureId === null
      ? await db.prepare(`INSERT INTO empire_player_requests (${fields})
          SELECT ?, ?, ?, ?, '[]', ?, ?, ?, ?, NULL WHERE NOT EXISTS (
            SELECT 1 FROM empire_player_requests p WHERE p.fixture_id IS NULL AND lower(trim(p.match_name)) = lower(trim(?)) AND p.match_date = ?
          )`).bind(match, date, limit ?? 0, limit, now.toISOString(), time, venue, instructions, match, date).run()
      : await db.prepare(`INSERT INTO empire_player_requests (${fields})
          SELECT ${fixtureTitle}, f.fixture_date, ?, ?, '[]', ?, f.start_time, f.venue, ?, f.id
          FROM empire_fixtures f WHERE f.id = ? AND f.fixture_date >= ? AND f.cancelled = 0
          ON CONFLICT(fixture_id) DO NOTHING`).bind(limit ?? 0, limit, now.toISOString(), instructions, fixtureId, clubToday(now)).run();
    if (!result.meta.changes) {
      return problem(fixtureId === null
        ? "A sign-up sheet for that match and date already exists."
        : "This fixture is unavailable for sign-ups or already has a sheet.", 409);
    }
    return requestResponse(db, Number(result.meta.last_row_id), null, true, 201);
  } catch (error) {
    return apiError(error);
  }
}

export async function PUT(request: Request) {
  const session = await getEmpireSession(request);
  if (!session || (session.access === "member" && "playing" in session && session.playing === false)) return unauthorized();
  if (!sameOrigin(request)) return problem("Invalid request origin.", 403);
  try {
    const input = await readJson(request);
    const id = Number(input.id);
    if (!Number.isSafeInteger(id) || id < 1) return problem("Choose a valid sign-up sheet.", 400);
    const db = await signupDatabase();
    const today = clubToday();
    const current = await readRequest(db, id);
    if (!current) return problem("Sign-up sheet not found.", 404);

    if (session.access === "member") {
      const memberId = session.member_id;
      if (memberId === null || (input.action !== "join" && input.action !== "leave") ||
          ["names", "match", "date", "playersRequired", "time", "venue", "fixtureId", "instructions"].some(field => field in input)) {
        return problem("Choose only your own availability.", 403);
      }
      const canAct = await db.prepare(`SELECT p.id ${requestDetails} WHERE p.id = ? AND ${actionableSignup}`)
        .bind(id, today).first();
      if (!canAct) return problem("This sign-up sheet is closed.", 409);
      if (input.action === "join") {
        const result = await db.prepare(`INSERT INTO empire_player_signups (request_id, member_id, member_name)
          SELECT p.id, m.id, m.name ${requestDetails} JOIN empire_members m ON m.id = ?
          WHERE p.id = ? AND ${actionableSignup} AND ${playingMemberSql("m")} AND
            (${signupLimit} IS NULL OR ${legacySignupCount} + ${registeredSignupCount} < ${signupLimit})
          ON CONFLICT(request_id, member_id) DO NOTHING`).bind(memberId, id, clubToday()).run();
        if (!result.meta.changes) return problem("You have already signed up or this sheet is closed or full.", 409);
      } else {
        const result = await db.prepare(`DELETE FROM empire_player_signups WHERE member_id = ? AND request_id IN
          (SELECT p.id ${requestDetails} WHERE p.id = ? AND ${actionableSignup})`).bind(memberId, id, clubToday()).run();
        if (!result.meta.changes) return problem("This sign-up is already withdrawn or the sheet is closed.", 409);
      }
      return requestResponse(db, id, memberId, false);
    }

    if (input.action === "archive") {
      const result = await db.prepare(`UPDATE empire_player_requests SET closed = 1, archived_at = ?
        WHERE archived_at IS NULL AND id IN (SELECT p.id ${requestDetails}
          WHERE p.id = ? AND COALESCE(f.fixture_date, p.match_date) < ?)`)
        .bind(new Date().toISOString(), id, today).run();
      if (!result.meta.changes) return problem("Only a past sign-up sheet can be archived.", 409);
      return requestResponse(db, id, null, true);
    }

    if (current.archived_at) return problem("This sign-up sheet is archived.", 409);
    if (input.action === "removeSignup") {
      const memberId = Number(input.memberId);
      if (!Number.isSafeInteger(memberId) || memberId < 1) return problem("Choose a valid member.", 400);
      await db.prepare(`DELETE FROM empire_player_signups WHERE request_id = ? AND member_id = ? AND EXISTS
        (SELECT 1 FROM empire_player_requests WHERE id = ? AND archived_at IS NULL)`).bind(id, memberId, id).run();
      return requestResponse(db, id, null, true);
    }

    const names = readNames(current.names_json);
    if (input.action === "removeLegacy") {
      const index = Number(input.index);
      if (!Number.isInteger(index) || index < 0 || index >= names.length || names[index] !== input.name) {
        return problem("The sign-up sheet changed. Refresh and try again.", 409);
      }
      names.splice(index, 1);
      const result = await db.prepare("UPDATE empire_player_requests SET names_json = ?, revision = ? WHERE id = ? AND revision = ? AND archived_at IS NULL")
        .bind(JSON.stringify(names), crypto.randomUUID(), id, current.revision).run();
      if (!result.meta.changes) return problem("The sign-up sheet changed. Refresh and try again.", 409);
      return requestResponse(db, id, null, true);
    }

    if (input.action !== undefined && input.action !== "close" && input.action !== "open") return problem("Unknown sign-up action.", 400);
    if (input.action === "open" && (current.match_date < today || (current.fixture_id !== null && current.fixture_cancelled !== 0))) {
      return problem("Sign-ups can only open for a current match.", 409);
    }
    if (input.action === "open" || input.action === "close") {
      const result = await db.prepare(`UPDATE empire_player_requests SET closed = ?, revision = ? WHERE id IN (
        SELECT p.id ${requestDetails} WHERE p.id = ? AND p.revision = ? AND p.archived_at IS NULL
          AND (? = 1 OR (COALESCE(f.fixture_date, p.match_date) >= ? AND (p.fixture_id IS NULL OR f.cancelled = 0)))
        )`).bind(input.action === "close" ? 1 : 0, crypto.randomUUID(), id, current.revision, input.action === "close" ? 1 : 0, clubToday()).run();
      if (!result.meta.changes) return problem("The sign-up sheet changed. Refresh and try again.", 409);
      return requestResponse(db, id, null, true);
    }

    const details = editDetails(input, current);
    if (!details || (current.fixture_id !== null && details.fixtureId !== current.fixture_id)) {
      return problem("Enter valid match details and leave capacity blank or use a positive whole number.", 400);
    }
    const { match, date, time, venue, limit, instructions, fixtureId } = details;
    const updated = await db.prepare(`UPDATE empire_player_requests AS p
      SET match_name = COALESCE((SELECT 'Empire v ' || opponent FROM empire_fixtures WHERE id = ?), ?),
          match_date = COALESCE((SELECT fixture_date FROM empire_fixtures WHERE id = ?), ?),
          start_time = ?, venue = ?, players_required = ?, signup_limit = ?, instructions = ?, fixture_id = ?, revision = ?
      WHERE p.id = ? AND p.revision = ? AND p.archived_at IS NULL
          AND (? IS NULL OR ${legacySignupCount} + ${registeredSignupCount} <= ?)
          AND (? IS NULL OR p.fixture_id = ? OR EXISTS (SELECT 1 FROM empire_fixtures WHERE id = ? AND fixture_date >= ? AND cancelled = 0))
          AND NOT EXISTS (SELECT 1 FROM empire_player_requests other WHERE other.id != p.id AND other.fixture_id = ?)`)
      .bind(fixtureId, match, fixtureId, date, time, venue, limit ?? 0, limit, instructions, fixtureId,
        crypto.randomUUID(), id, typeof input.revision === "string" ? input.revision : current.revision,
        limit, limit, fixtureId, fixtureId, fixtureId, today, fixtureId).run();
    if (!updated.meta.changes) return problem("The sheet changed, the linked fixture is unavailable, or the capacity is below the existing sign-up count.", 409);
    return requestResponse(db, id, null, true);
  } catch (error) {
    return apiError(error);
  }
}

export async function DELETE(request: Request) {
  if (!(await hasEmpireAccess(request, true))) return unauthorized();
  if (!sameOrigin(request)) return problem("Invalid request origin.", 403);
  try {
    const input = await readJson(request);
    const id = Number(input.id);
    if (!Number.isSafeInteger(id) || id < 1) return problem("Choose a valid sign-up sheet.", 400);
    const db = await signupDatabase();
    await db.batch([
      db.prepare("DELETE FROM empire_signup_details WHERE request_id = ?").bind(id),
      db.prepare("DELETE FROM empire_player_signups WHERE request_id = ?").bind(id),
      db.prepare("DELETE FROM empire_player_requests WHERE id = ?").bind(id),
    ]);
    return Response.json({ removed: true }, { headers: privateHeaders });
  } catch (error) {
    return apiError(error);
  }
}
