import { matchLocations, parseRoster, publishedRoster, rinkLocations, validateRoster, type MatchLocation, type RinkLocation } from "../../../../lib/team-roster";
import { clubToday, isClubDate } from "../../../../lib/club-date";
import { playingMemberSql } from "../../../../lib/empire-membership";
import { ensureFixtureWorkflow, removedTeamFixture, teamFixtureId } from "../../../../lib/fixture-workflow";
import {
  apiError,
  cleanText,
  getEmpireDatabase,
  hasEmpireAccess,
  readJson,
  sameOrigin,
  unauthorized,
} from "../_server";

const formats = {
  Singles: ["Player"],
  Pairs: ["Lead", "Skip"],
  Triples: ["Lead", "Second", "Skip"],
  Fours: ["Lead", "Second", "Third", "Skip"],
} as const;

type TeamFormat = keyof typeof formats;
type RinkDraft = { format: TeamFormat; memberIds: number[]; venue?: RinkLocation; venueName?: string };
type TeamSheetRow = {
  id: number;
  opponent: string;
  competition: string;
  match_date: string;
  rink_count: number;
  rinks_json: string;
  created_at: string;
  archived?: number;
  fixture_removed?: number;
  fixture_cancelled?: number;
  fixture_time?: string;
  fixture_venue?: string;
};
type MemberRow = { id: number; name: string };

function readRinks(value: unknown): RinkDraft[] {
  if (!Array.isArray(value)) return [];
  return value.map((rink) => {
    const record = rink && typeof rink === "object" ? rink as Record<string, unknown> : {};
    const format = typeof record.format === "string" && Object.hasOwn(formats, record.format)
      ? record.format as TeamFormat
      : "Fours";
    const memberIds = Array.isArray(record.memberIds)
      ? record.memberIds.map(Number)
      : [];
    return { format, memberIds, venue: rinkLocations.find(venue => venue === record.venue), ...(typeof record.venueName==='string'?{venueName:cleanText(record.venueName,160)}:{}) };
  });
}

function readDetails(input: Record<string, unknown>) {
  return {
    fixtureId: input.fixtureId ? Number(input.fixtureId) : null,
    draft: input.draft === true,
    startTime: cleanText(input.startTime, 5),
    venue: matchLocations.find(venue => venue === input.venue) as MatchLocation | undefined,
    opponent: cleanText(input.opponent, 160),
    competition: cleanText(input.competition, 160),
    matchDate: cleanText(input.matchDate, 10),
    rinkCount: Number(input.rinkCount),
    rinks: readRinks(input.rinks),
    reserveIds: Array.isArray(input.reserveIds) ? input.reserveIds.map(Number) : [],
  };
}

function validateDetails(details: ReturnType<typeof readDetails>) {
  if (
    !details.opponent ||
    !details.competition ||
    !isClubDate(details.matchDate) ||
    !Number.isInteger(details.rinkCount) ||
    details.rinkCount < 1 ||
    details.rinkCount > 6 ||
    details.rinks.length !== details.rinkCount
  ) {
    return "Add the opponent, competition, match date and every rink.";
  }
  if (details.venue === "Home & Away" && details.rinks.some(rink => !rink.venue)) return "Choose a venue for every rink.";
  if (details.startTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(details.startTime)) return "Choose a valid start time.";
  for (const rink of details.rinks) {
    if (rink.memberIds.length !== formats[rink.format].length || (!details.draft && rink.memberIds.includes(0))) {
      return "Choose a member for every position in each rink.";
    }
  }
  if (!validateRoster(details.rinks.map(rink => ({ ...rink, memberIds: rink.memberIds.filter(id => id !== 0) })), details.reserveIds)) {
    return "A member can only be selected once in the same team sheet.";
  }
  return "";
}

function mapSheet(row: TeamSheetRow, names: Map<number, string>, admin = false) {
  const stored = parseRoster(row.rinks_json);
  const rinks = readRinks(stored.rinks);
  const expired = row.match_date < clubToday();
  const nameFor = (id: number) => ((row.archived || expired) ? stored.names?.[id] : undefined)
    ?? names.get(id) ?? stored.names?.[id] ?? "Former member";
  return {
    id: row.id,
    opponent: row.opponent,
    competition: row.competition,
    matchDate: row.match_date,
    rinkCount: row.rink_count,
    draft: stored.draft ?? false,
    ...(admin ? { revision: row.rinks_json } : {}),
    startTime: row.fixture_time ?? stored.startTime,
    venue: row.fixture_venue || stored.venue,
    fixtureId: stored.fixtureId,
    createdAt: row.created_at,
    archived: Boolean(row.archived),
    expired,
    fixtureRemoved: Boolean(row.fixture_removed),
    fixtureCancelled: Boolean(row.fixture_cancelled),
    reserves: stored.reserveIds.map((memberId) => ({ memberId, name: nameFor(memberId) })),
    rinks: rinks.map((rink, index) => ({
      rink: index + 1,
      format: rink.format,
      venue: rink.venue,
      venueName: rink.venueName,
      players: rink.memberIds.flatMap((memberId, position) => memberId > 0 ? [{
        memberId,
        name: nameFor(memberId),
        position: formats[rink.format][position],
      }] : []),
    })),
  };
}

export async function GET(request: Request) {
  if (!(await hasEmpireAccess(request))) return unauthorized();
  try {
    const db = await getEmpireDatabase();
    await ensureFixtureWorkflow(db);
    const admin = await hasEmpireAccess(request, true);
    const result = await db
      .prepare(
        `SELECT s.id, COALESCE(f.opponent, s.opponent) AS opponent,
          COALESCE(f.competition, s.competition) AS competition, COALESCE(f.fixture_date, s.match_date) AS match_date,
          f.start_time AS fixture_time, f.venue AS fixture_venue, f.cancelled AS fixture_cancelled,
          ${removedTeamFixture} AS fixture_removed, s.rink_count, s.rinks_json, s.created_at, (a.sheet_id IS NOT NULL) AS archived
          FROM empire_team_sheets s LEFT JOIN empire_team_sheet_archives a ON a.sheet_id = s.id
          LEFT JOIN empire_fixtures f ON f.id = ${teamFixtureId}
          ${admin ? "" : `WHERE ${publishedRoster} AND ${removedTeamFixture} = 0
            AND (${teamFixtureId} IS NULL OR (f.id IS NOT NULL AND f.cancelled = 0))
            AND (a.sheet_id IS NULL OR COALESCE(f.fixture_date, s.match_date) < ?)`}
          ORDER BY match_date DESC, s.id DESC`,
      )
      .bind(...(admin ? [] : [clubToday()])).all<TeamSheetRow>();
    const ids = new Set<number>();
    for (const row of result.results) {
      const roster = parseRoster(row.rinks_json);
      for (const rink of readRinks(roster.rinks)) {
        for (const id of rink.memberIds) if (id > 0) ids.add(id);
      }
      for (const id of roster.reserveIds) if (id > 0) ids.add(id);
    }
    const members = ids.size ? (await db.prepare("SELECT id, name FROM empire_members WHERE id IN (SELECT value FROM json_each(?))")
      .bind(JSON.stringify([...ids])).all<MemberRow>()).results : [];
    const names = new Map(members.map(member => [member.id, member.name]));
    return Response.json(
      { sheets: result.results.map(row => mapSheet(row, names, admin)) },
      { headers: { "cache-control": "private, no-store", vary: "Cookie", "x-robots-tag": "noindex" } },
    );
  } catch (error) {
    return apiError(error);
  }
}

export async function PATCH(request: Request) {
  if (!(await hasEmpireAccess(request, true))) return unauthorized();
  if (!sameOrigin(request)) return Response.json({ error: "Invalid request origin." }, { status: 403 });
  try {
    const input=await readJson(request),id=Number(input.id);
    if (!Number.isInteger(id) || id < 1) return Response.json({error:'Choose a valid team sheet.'},{status:400});
    const db=await getEmpireDatabase();
    const sheet = await db.prepare("SELECT rinks_json FROM empire_team_sheets WHERE id = ?").bind(id).first<{ rinks_json: string }>();
    if (!sheet) return Response.json({ error: "Team sheet not found." }, { status: 404 });
    if (input.restore === true) {
      const restored = await db.prepare(`DELETE FROM empire_team_sheet_archives WHERE sheet_id = ? AND EXISTS
        (SELECT 1 FROM empire_team_sheets s WHERE s.id = ? AND ${removedTeamFixture} = 0)`).bind(id, id).run();
      if (!restored.meta.changes) return Response.json({ error: "This sheet cannot be restored." }, { status: 409 });
    } else if (input.action === "unpublish") {
      const result = await db.prepare(`UPDATE empire_team_sheets SET rinks_json = json_set(
        CASE WHEN json_type(rinks_json) = 'array' THEN json_object('rinks', json(rinks_json)) ELSE rinks_json END,
        '$.draft', json('true'), '$.revision', ?) WHERE id = ? AND rinks_json = ?
        AND NOT EXISTS (SELECT 1 FROM empire_team_sheet_archives WHERE sheet_id = ?)`)
        .bind(crypto.randomUUID(), id, typeof input.revision === "string" ? input.revision : sheet.rinks_json, id).run();
      if (!result.meta.changes) return Response.json({ error: "This sheet changed. Reload it before unpublishing." }, { status: 409 });
    } else {
      await db.prepare(`INSERT OR IGNORE INTO empire_team_sheet_archives (sheet_id, archived_at)
        SELECT id, ? FROM empire_team_sheets WHERE id = ?`).bind(new Date().toISOString(), id).run();
    }
    return Response.json({ok:true});
  } catch(error) { return apiError(error); }
}

export async function POST(request: Request) {
  if (!(await hasEmpireAccess(request, true))) return unauthorized();
  if (!sameOrigin(request)) {
    return Response.json({ error: "Invalid request origin." }, { status: 403 });
  }
  try {
    const input = await readJson(request);
    const details = readDetails(input);
    const db = await getEmpireDatabase();
    let fixtureRevision: string | null = null;
    if (details.fixtureId !== null) {
      await ensureFixtureWorkflow(db);
      if (!Number.isSafeInteger(details.fixtureId) || details.fixtureId < 1) return Response.json({ error: "Choose a valid fixture." }, { status: 400 });
      const fixture = await db.prepare("SELECT opponent, competition, fixture_date, start_time, venue, revision FROM empire_fixtures WHERE id = ? AND cancelled = 0")
        .bind(details.fixtureId).first<{ opponent: string; competition: string; fixture_date: string; start_time: string; venue: string; revision: string }>();
      if (!fixture) return Response.json({ error: "This fixture is no longer available for team selection." }, { status: 409 });
      fixtureRevision = fixture.revision;
      details.venue = matchLocations.find(venue => venue === fixture.venue) ?? details.venue;
      details.opponent = fixture.opponent;
      details.competition = fixture.competition;
      details.matchDate = fixture.fixture_date;
      details.startTime = fixture.start_time;
    }
    const validationError = validateDetails(details);
    if (validationError) return Response.json({ error: validationError }, { status: 400 });
    const memberIds = [...details.rinks.flatMap(rink => rink.memberIds.filter(id => id > 0)), ...details.reserveIds];
    const names = new Map<number, string>();
    if (memberIds.length) {
      const members = await db
        .prepare(`SELECT m.id, m.name FROM empire_members m WHERE m.id IN (${memberIds.map(() => "?").join(", ")}) AND ${playingMemberSql("m")}`)
        .bind(...memberIds)
        .all<MemberRow>();
      if ((members.results ?? []).length !== memberIds.length) {
        return Response.json({ error: "One or more selected members are no longer in the directory." }, { status: 400 });
      }
      for (const member of members.results) names.set(member.id, member.name);
    }
    const { opponent, competition, matchDate, rinkCount, rinks, reserveIds, startTime, venue, fixtureId, draft } = details;
    const roster = JSON.stringify({ rinks, reserveIds, startTime, venue, fixtureId, draft, names: Object.fromEntries(names), revision: crypto.randomUUID() });
    const fixtureGuard = fixtureId === null ? "1 = 1" : "EXISTS (SELECT 1 FROM empire_fixtures WHERE id = ? AND revision = ? AND cancelled = 0)";
    const fixtureBindings = fixtureId === null ? [] : [fixtureId, fixtureRevision];
    const rosterGuard = `(SELECT COUNT(*) FROM empire_members m WHERE m.id IN (SELECT value FROM json_each(?))
      AND ${playingMemberSql("m")}) = ?`;
    const rosterBindings = [JSON.stringify(memberIds), memberIds.length];
    const fields = [opponent, competition, matchDate, rinkCount, roster];
    if (input.id !== undefined) {
      const id = Number(input.id);
      if (!Number.isSafeInteger(id) || id < 1 || typeof input.revision !== "string") return Response.json({ error: "Reload this team sheet before editing." }, { status: 400 });
      const previous = await db.prepare("SELECT created_at, rinks_json FROM empire_team_sheets WHERE id = ?").bind(id).first<{ created_at: string; rinks_json: string }>();
      if (!previous) return Response.json({ error: "Team sheet not found." }, { status: 404 });
      const priorRoster = parseRoster(previous.rinks_json);
      if ((priorRoster.fixtureId ?? null) !== fixtureId || priorRoster.fixtureRemoved) return Response.json({ error: "A saved sheet keeps its original fixture." }, { status: 409 });
      if (draft && !priorRoster.draft) return Response.json({ error: "This team sheet is already published." }, { status: 409 });
      const result = await db.prepare(`UPDATE empire_team_sheets SET opponent = ?, competition = ?, match_date = ?, rink_count = ?, rinks_json = ? WHERE id = ? AND rinks_json = ?
        AND NOT EXISTS (SELECT 1 FROM empire_team_sheet_archives WHERE sheet_id = ?) AND ${fixtureGuard} AND ${rosterGuard}`)
        .bind(...fields, id, input.revision, id, ...fixtureBindings, ...rosterBindings).run();
      if (!result.meta.changes) return Response.json({ error: "The team sheet changed. Reload it before saving." }, { status: 409 });
      const row: TeamSheetRow = { id, opponent, competition, match_date: matchDate, rink_count: rinkCount, rinks_json: roster, created_at: previous.created_at };
      return Response.json({ sheet: mapSheet(row, names, true) });
    }
    const createdAt = new Date().toISOString();
    const result = await db
      .prepare(`INSERT INTO empire_team_sheets (opponent, competition, match_date, rink_count, rinks_json, created_at)
        SELECT ?, ?, ?, ?, ?, ? WHERE ${fixtureGuard} AND ${rosterGuard}`)
      .bind(...fields, createdAt, ...fixtureBindings, ...rosterBindings)
      .run();
    if (!result.meta.changes) return Response.json({ error: "The fixture changed. Reload it before saving." }, { status: 409 });
    const row: TeamSheetRow = { id: Number(result.meta.last_row_id), opponent, competition, match_date: matchDate, rink_count: rinkCount, rinks_json: roster, created_at: createdAt };
    return Response.json({ sheet: mapSheet(row, names, true) }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}

export async function DELETE(request: Request) {
  if (!(await hasEmpireAccess(request, true))) return unauthorized();
  if (!sameOrigin(request)) {
    return Response.json({ error: "Invalid request origin." }, { status: 403 });
  }
  try {
    const input = await readJson(request);
    const id = Number(input.id);
    if (!Number.isInteger(id)) {
      return Response.json({ error: "Choose a valid team sheet." }, { status: 400 });
    }
    const db = await getEmpireDatabase();
    await db.batch([
      db.prepare("DELETE FROM empire_team_sheet_archives WHERE sheet_id = ?").bind(id),
      db.prepare("DELETE FROM empire_team_sheets WHERE id = ?").bind(id),
    ]);
    return Response.json({ removed: true });
  } catch (error) {
    return apiError(error);
  }
}
