"use client";

import { useState } from "react";

export function BookingNotes({ booking, description, save, buttonClass }: {
  booking?: string;
  description: string;
  save: (note: string, previous: string) => Promise<unknown>;
  buttonClass?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [previous, setPrevious] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  return <div>
    {booking && <p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{booking}</p>}
    {!editing && <button type="button" className={buttonClass} aria-label={`Edit notes for ${description}`} onClick={() => {
      setPrevious(booking || "");
      setDraft(booking || "");
      setError("");
      setNotice("");
      setEditing(true);
    }}>Edit notes</button>}
    {editing && <form onSubmit={async event => {
      event.preventDefault();
      if (busy) return;
      setBusy(true);
      setError("");
      try {
        if (await save(draft, previous) === false) throw new Error("Unable to save booking notes.");
        setEditing(false);
        setNotice("Booking notes saved.");
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : "Unable to save booking notes.");
      } finally {
        setBusy(false);
      }
    }}>
      <label>Booking notes for {description}<textarea value={draft} maxLength={400} disabled={busy}
        onChange={event => setDraft(event.target.value)} rows={3}/></label>
      <button type="submit" className={buttonClass} disabled={busy}>{busy ? "Saving…" : "Save notes"}</button>
      <button type="button" className={buttonClass} disabled={busy} onClick={() => {setError("");setEditing(false);}}>Cancel</button>
    </form>}
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
  </div>;
}
