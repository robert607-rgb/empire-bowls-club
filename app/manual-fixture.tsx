"use client";

import { useState, type FormEvent } from "react";

type FixtureDraft = {
  id: number;
  opponent: string;
  competition: string;
  date: string;
  time: string;
  rinks: number[];
  venue?: string;
  cancelled?: boolean;
  revision?: string;
};

export default function ManualFixture({ fixture, onSaved, onCancel }: {
  fixture?: FixtureDraft;
  onSaved: () => void | Promise<void>;
  onCancel?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const [rinks, setRinks] = useState<number[]>(fixture?.venue === "Away" ? [] : fixture?.rinks ?? [1]);
  const [venue, setVenue] = useState(fixture?.venue ?? "Home");
  const [cancelled, setCancelled] = useState(Boolean(fixture?.cancelled));
  const [kind, setKind] = useState(fixture?.competition === "Club event" ? "Club event" :
    !fixture || /^Friendly(?: · |$)/.test(fixture.competition) ? "Friendly" : "Other");
  const eventOnly = kind === "Club event";
  const reserveRinks = venue !== "Away" && !cancelled && (!eventOnly || rinks.length > 0);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!eventOnly && venue !== "Away" && !rinks.length) {
      setMessage("Select at least one rink.");
      setError(true);
      return;
    }
    const form = event.currentTarget;
    const fields = new FormData(form);
    const format = String(fields.get("format") || "").trim();
    fields.delete("format");
    if (kind !== "Other") fields.set("competition", kind === "Friendly" && format ? `Friendly · ${format}` : kind);
    const values = { ...Object.fromEntries(fields), rinks: venue === "Away" ? [] : rinks, venue };
    setBusy(true);
    setMessage("");
    setError(false);
    try {
      const response = await fetch("/api/empire/fixtures", {
        method: fixture ? "PUT" : "POST",
        headers: { "content-type": "application/json", "x-empire-admin": "1" },
        body: JSON.stringify(fixture
          ? { ...values, id: fixture.id, revision: fixture.revision, cancelled }
          : { fixtures: [values] }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not save this fixture.");
      if (!fixture) {
        form.reset();
        setKind("Friendly");
        setRinks([1]);
        setVenue("Home");
      }
      await onSaved();
      setMessage(fixture ? "Fixture updated." : reserveRinks ? "Fixture published and its rinks reserved." : "Fixture published.");
    } catch (failure) {
      setError(true);
      setMessage(failure instanceof Error ? failure.message : "Could not save this fixture.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="manual-fixture">
    <h2>{fixture ? "Edit fixture" : "Add fixture"}</h2>
    <form onSubmit={save}>
      <fieldset disabled={busy}>
        <legend>Match details</legend>
        <div className="form-columns">
          <label>Fixture type
            <select value={kind} onChange={e => {
              const next = e.target.value;
              if (next === "Club event") setRinks([]);
              setKind(next);
            }}>
              <option>Friendly</option>
              <option value="Other">League or competition</option>
              <option>Club event</option>
            </select>
          </label>
          <label>{eventOnly ? "Event name" : "Opponent"}<input name="opponent" required maxLength={160} defaultValue={fixture?.opponent} /></label>
          {kind === "Other" && <label>League or competition name<input key="league" name="competition" required maxLength={160} defaultValue={fixture?.competition && !/^(Friendly(?: · .*)?|Club event)$/.test(fixture.competition) ? fixture.competition : ""} /></label>}
          {kind === "Friendly" && <label>Match format (optional)<input key="format" name="format" maxLength={80} placeholder="e.g. 5 triples or 4 rinks" defaultValue={fixture?.competition.split(" · ")[1] ?? ""} /></label>}
          <label>Date<input name="date" type="date" required defaultValue={fixture?.date} /></label>
          <label>Start time<input name="time" type="time" required={!eventOnly || reserveRinks} defaultValue={fixture?.time} /></label>
          <label>Match venue
            <select value={venue} onChange={event => setVenue(event.target.value)}>
              <option value="">Home / venue not recorded</option>
              <option>Home</option><option>Away</option><option>Home &amp; Away</option>
              {fixture?.venue && !["Home", "Away", "Home & Away"].includes(fixture.venue) && <option>{fixture.venue}</option>}
            </select>
          </label>
          {fixture && <label>Fixture status
            <select value={cancelled ? "cancelled" : "scheduled"} onChange={event => setCancelled(event.target.value === "cancelled")}>
              <option value="scheduled">Scheduled</option><option value="cancelled">Cancelled</option>
            </select>
          </label>}
        </div>
        {venue === "Away" ? <p>Away fixture · No rinks will be reserved at Empire.</p> : <fieldset className="fixture-rink-options">
          <legend>{eventOnly ? "Rinks to reserve (optional)" : reserveRinks ? "Rinks to reserve" : "Match rinks"}</legend>
          {[1, 2, 3, 4, 5, 6].map(rink => <label key={rink}>
            <input type="checkbox" checked={rinks.includes(rink)} onChange={event => setRinks(previous =>
              event.target.checked ? [...previous, rink].sort((a, b) => a - b) : previous.filter(number => number !== rink)
            )} />Rink {rink}
          </label>)}
        </fieldset>}
        {reserveRinks && <p>Rinks are reserved in the session containing the start time. Friday 10am maintenance and occupied rinks are unavailable.</p>}
        {cancelled && <p>Saving as cancelled releases the rinks, closes member sign-ups and removes team selection alerts.</p>}
        <div className="fixture-admin-actions">
          <button type="submit" className="primary">{busy ? "Saving…" : fixture ? "Save fixture" : reserveRinks ? "Create fixture and reserve rinks" : "Create fixture"}</button>
          {onCancel && <button type="button" className="outline" onClick={onCancel}>Cancel editing</button>}
        </div>
      </fieldset>
    </form>
    {message && <p role={error ? "alert" : "status"}>{message}</p>}
  </section>;
}
