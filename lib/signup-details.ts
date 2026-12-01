import { additiveColumns } from "./additive-columns";

const ensureColumns = additiveColumns("empire_player_requests", [
  ["fixture_id", "INTEGER"],
  ["signup_limit", "INTEGER CHECK (signup_limit IS NULL OR signup_limit > 0)"],
  ["start_time", "TEXT"],
  ["venue", "TEXT"],
  ["instructions", "TEXT NOT NULL DEFAULT ''"],
  ["closed", "INTEGER NOT NULL DEFAULT 0"],
  ["archived_at", "TEXT"],
  ["revision", "TEXT NOT NULL DEFAULT ''"],
]);

export async function ensureSignupDetails(db: D1Database) {
  await ensureColumns(db);
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS empire_signup_details (request_id INTEGER PRIMARY KEY, start_time TEXT NOT NULL DEFAULT '', venue TEXT NOT NULL DEFAULT '')"),
    db.prepare("CREATE UNIQUE INDEX IF NOT EXISTS empire_signup_fixture_unique ON empire_player_requests (fixture_id)"),
  ]);
}

export const signupLimit = "COALESCE(p.signup_limit, NULLIF(p.players_required, 0))";
export const legacySignupCount = "CASE WHEN json_valid(p.names_json) THEN COALESCE(json_array_length(p.names_json), 0) ELSE 0 END";
export const registeredSignupCount = "(SELECT COUNT(*) FROM empire_player_signups WHERE request_id = p.id)";
export const actionableSignup = `p.closed = 0 AND p.archived_at IS NULL AND COALESCE(f.fixture_date, p.match_date) >= ?
  AND (p.fixture_id IS NULL OR (f.id IS NOT NULL AND f.cancelled = 0))`;
