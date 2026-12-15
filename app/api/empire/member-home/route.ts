import { apiError, getEmpireDatabase, getEmpireSession, unauthorized, sameOrigin, readJson } from "../_server";
import { clubToday, selectedRole } from "../../../../lib/club-date";
import { ensureFixtureWorkflow, removedTeamFixture, teamFixtureId } from "../../../../lib/fixture-workflow";
import { parseRoster, publishedRoster } from "../../../../lib/team-roster";

const headers = { "cache-control": "private, no-store", vary: "Cookie", "x-robots-tag": "noindex" };

type SelectionRow = {
  id: number;
  opponent: string;
  competition: string;
  match_date: string;
  start_time: string | null;
  venue: string | null;
  rinks_json: string;
};

async function ensureReads(db: Awaited<ReturnType<typeof getEmpireDatabase>>) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS empire_selection_reads (
    member_id INTEGER NOT NULL, sheet_id INTEGER NOT NULL, version TEXT NOT NULL,
    PRIMARY KEY(member_id,sheet_id))`).run();
}

export async function POST(request: Request) {
  try {
    if (!sameOrigin(request)) return unauthorized();
    const session = await getEmpireSession(request);
    if (!session || !session.member_id) return unauthorized();
    const { seen } = await readJson(request);
    if (!Array.isArray(seen) || !seen.length || seen.length > 200 ||
        seen.some(item => !item || !Number.isSafeInteger(item.id) || typeof item.version !== "string" || item.version.length > 100))
      return Response.json({error:"Invalid selection."},{status:400});
    const db = await getEmpireDatabase();
    await ensureReads(db);
    await db.prepare(`INSERT INTO empire_selection_reads(member_id,sheet_id,version)
      SELECT ?,s.id,json_extract(j.value,'$.version') FROM json_each(?) j
      JOIN empire_team_sheets s ON s.id=json_extract(j.value,'$.id')
      WHERE COALESCE(json_extract(s.rinks_json,'$.revision'),'legacy')=json_extract(j.value,'$.version')
      ON CONFLICT(member_id,sheet_id) DO UPDATE SET version=excluded.version`)
      .bind(session.member_id,JSON.stringify(seen)).run();
    return Response.json({ok:true},{headers});
  } catch (error) { return apiError(error); }
}

export async function GET(request: Request) {
  try {
    const session = await getEmpireSession(request);
    if (!session || session.member_id === null) return unauthorized();
    const db = await getEmpireDatabase();
    const member = await db.prepare("SELECT id, name FROM empire_members WHERE id = ?")
      .bind(session.member_id).first<{ id: number; name: string }>();
    if (!member) return unauthorized();
    if ("playing" in session && session.playing === false) return Response.json({ member, alerts: [], playing: false }, { headers });
    await ensureFixtureWorkflow(db);
    await ensureReads(db);
    const rows = (await db.prepare(`SELECT s.id, COALESCE(f.opponent, s.opponent) AS opponent,
        COALESCE(f.competition, s.competition) AS competition, COALESCE(f.fixture_date, s.match_date) AS match_date,
        f.start_time, f.venue, s.rinks_json
      FROM empire_team_sheets s LEFT JOIN empire_team_sheet_archives a ON a.sheet_id = s.id
      LEFT JOIN empire_fixtures f ON f.id = ${teamFixtureId}
      WHERE COALESCE(f.fixture_date, s.match_date) >= ? AND a.sheet_id IS NULL AND ${publishedRoster}
        AND ${removedTeamFixture} = 0 AND (${teamFixtureId} IS NULL OR (f.id IS NOT NULL AND f.cancelled = 0))
      AND NOT EXISTS (SELECT 1 FROM empire_selection_reads r WHERE r.member_id=? AND r.sheet_id=s.id
          AND r.version=COALESCE(json_extract(s.rinks_json,'$.revision'),'legacy'))
      ORDER BY match_date, s.id`).bind(clubToday(),member.id).all<SelectionRow>()).results;
    const alerts = rows.flatMap(row => {
      const roster = parseRoster(row.rinks_json);
      const role = selectedRole(roster, member.id);
      if (!role) return [];
      const rink = roster.rinks.find(rink => rink.memberIds.includes(member.id));
      return [{
        id: row.id, version: JSON.parse(row.rinks_json)?.revision ?? "legacy", opponent: row.opponent, competition: row.competition, date: row.match_date, role,
        startTime: row.start_time ?? roster.startTime, venue: rink?.venue || row.venue || roster.venue,
      }];
    });
    return Response.json({ member, alerts, playing: true }, { headers });
  } catch (error) {
    return apiError(error);
  }
}
