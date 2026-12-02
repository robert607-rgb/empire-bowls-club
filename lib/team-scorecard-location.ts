type Side = "Home" | "Away";

type Match = {
  venue?: string | null;
  venueName?: string | null;
  homeAway?: string | null;
  match_location?: string | null;
  homeVenue?: string | null;
  awayVenue?: string | null;
};
type Rink = { venue?: string | null; venueName?: string | null; location?: string | null };

function venueDetails(value?: string | null): { side?: Side; name?: string; mixed?: boolean } {
  const label = typeof value === "string" ? value.trim() : "";
  if (!label) return {};
  if (/^mixed$/i.test(label)) return { mixed: true };
  const parts = label.match(/^(home\s*(?:&|and|\/)\s*away|home|away)(?:\s*(?:·|:|[–—]|\s-\s)\s*(.+))?$/i);
  if (!parts) return { name: label };
  if (/^home$/i.test(parts[1])) return { side: "Home", name: parts[2]?.trim() };
  if (/^away$/i.test(parts[1])) return { side: "Away", name: parts[2]?.trim() };
  return { mixed: true };
}

export function teamScorecardLocation(rink: Rink, match: Match) {
  const rinkVenue = venueDetails(rink.venue);
  const rinkSide = venueDetails(rink.location).side ?? rinkVenue.side;
  const fixtureVenue = venueDetails(match.venue);
  const fixtureLocation = venueDetails(match.match_location || match.homeAway);
  const mixed = Boolean(fixtureLocation.mixed || fixtureVenue.mixed);
  const fixtureSide = fixtureLocation.side ?? fixtureVenue.side;
  const side = mixed ? rinkSide : fixtureSide ?? rinkSide;
  const rinkName = !rinkSide || rinkSide === side ? venueDetails(rink.venueName).name ?? rinkVenue.name : undefined;
  const sideName = side ? venueDetails(side === "Home" ? match.homeVenue : match.awayVenue).name : undefined;
  const fixtureName = mixed ? undefined : venueDetails(match.venueName).name ?? fixtureVenue.name;
  return { venue: rinkName ?? sideName ?? fixtureName ?? "", side: side ?? "" };
}
