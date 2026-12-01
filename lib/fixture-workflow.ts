import { additiveColumns } from "./additive-columns";

export const ensureFixtureWorkflow = additiveColumns("empire_fixtures", [
  ["venue", "TEXT NOT NULL DEFAULT ''"],
  ["revision", "TEXT NOT NULL DEFAULT ''"],
  ["cancelled", "INTEGER NOT NULL DEFAULT 0"],
]);

export const teamFixtureId = "CASE WHEN json_valid(s.rinks_json) THEN json_extract(s.rinks_json, '$.fixtureId') END";
export const removedTeamFixture = "CASE WHEN json_valid(s.rinks_json) THEN COALESCE(json_extract(s.rinks_json, '$.fixtureRemoved'), 0) ELSE 0 END";
