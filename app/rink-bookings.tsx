"use client";

import { BookingNotes } from "./booking-notes";
import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { clubToday, isClubDate } from "../lib/club-date";
import {
  bookingColourTypes,
  bookingKey,
  bookingTypes,
  compareBookingSelections,
  defaultBookingColours,
  describeBooking,
  formatBookingSelection,
  isBookingType,
  rinkNumbers,
  rinkSessions,
  type Booking,
  type BookingColours,
  type BookingSelection,
  type BookingType,
} from "../lib/empire-bookings";

type Board = { date: string; bookings: Booking[]; colours: BookingColours };
type BookingsProps = {
  headers: Record<string, string>;
  updateEvent: string;
  memberName?: string;
  members?: { id: number; name: string }[];
};

const bookingURL = "/api/empire/bookings";
const dateFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "full", timeZone: "Europe/London" });
const colourStyle = (colour: string) => ({ "--booking-colour": colour }) as CSSProperties;

export default function RinkBookings({ headers, updateEvent, memberName, members }: BookingsProps) {
  const admin = members !== undefined;
  const [date, setDate] = useState(clubToday);
  const [board, setBoard] = useState<Board | null>(null);
  const [selected, setSelected] = useState<BookingSelection[]>([]);
  const [bookingType, setBookingType] = useState<BookingType | "Maintenance">("Roll Up");
  const [memberId, setMemberId] = useState("");
  const [pending, setPending] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const loadController = useRef<AbortController | null>(null);
  const memberLabel = useId();
  const typeLabel = useId();

  const refresh = useCallback(async () => {
    if (!isClubDate(date)) return;
    loadController.current?.abort();
    const controller = new AbortController();
    loadController.current = controller;
    try {
      const response = await fetch(`${bookingURL}?date=${date}`, { headers, cache: "no-store", signal: controller.signal });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not load rink bookings.");
      if (!controller.signal.aborted) {
        setBoard({ date, bookings: body.bookings ?? [], colours: body.colours ?? defaultBookingColours });
        setLoadError("");
      }
    } catch (failure) {
      if (!controller.signal.aborted) setLoadError(failure instanceof Error ? failure.message : "Could not load rink bookings.");
    }
  }, [date, headers]);

  useEffect(() => {
    const update = () => void refresh();
    const initial = window.setTimeout(update, 0);
    const timer = window.setInterval(update, 60000);
    window.addEventListener("focus", update);
    window.addEventListener(updateEvent, update);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(timer);
      window.removeEventListener("focus", update);
      window.removeEventListener(updateEvent, update);
      loadController.current?.abort();
    };
  }, [refresh, updateEvent]);

  const current = board?.date === date ? board : null;
  const occupied = new Map(current?.bookings.map(booking => [bookingKey(booking), booking]));
  const selectedKeys = new Set(selected.map(bookingKey));
  const displayDate = isClubDate(date) ? dateFormat.format(new Date(`${date}T12:00:00Z`)) : "";

  function clearSelection() {
    setBookingType("Roll Up");
    setSelected([]);
    setError("");
    setNotice("");
  }

  function toggle(selection: BookingSelection) {
    const key = bookingKey(selection);
    setSelected(previous => previous.some(value => bookingKey(value) === key)
      ? previous.filter(value => bookingKey(value) !== key)
      : [...previous, selection].sort(compareBookingSelections));
    setNotice("");
    setError("");
  }

  async function editBooking(method: "POST" | "DELETE", input: unknown) {
    setPending(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(bookingURL, {
        method,
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify(input),
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 409 || response.status === 404) await refresh();
        throw new Error(result.error || "Could not update rink bookings.");
      }
      if (method === "POST") {
        setSelected([]);
        setBookingType("Roll Up");
        setNotice(`${selected.length === 1 ? "One session" : `${selected.length} sessions`} booked for ${displayDate}.`);
      } else {
        setNotice("The rink booking has been removed.");
      }
      window.dispatchEvent(new Event(updateEvent));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not update rink bookings.");
    } finally {
      setPending(false);
    }
  }

  async function maintenance(slot: BookingSelection, closed: boolean) {
    setPending(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(bookingURL, {
        method:"PUT", headers:{...headers,"content-type":"application/json"},
        body:JSON.stringify({action:"maintenance",date,rinkNumber:slot.rinkNumber,timeSlot:slot.timeSlot,closed})
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not update maintenance.");
      clearSelection();
      setNotice(formatBookingSelection(slot) + (closed ? " closed for maintenance." : " reopened."));
      window.dispatchEvent(new Event(updateEvent));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not update maintenance.");
    } finally { setPending(false); }
  }

  function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !selected.length) return;
    if (admin && bookingType === "Maintenance") {
      if (selected.length !== 1) return setError("Choose one session for rink maintenance.");
      void maintenance(selected[0], true);
      return;
    }
    if (admin && !members.some(member => member.id === Number(memberId))) {
      setError("Choose a member.");
      return;
    }
    void editBooking("POST", { bookingDate: date, selections: selected, bookingType, ...(admin ? { memberId: Number(memberId) } : {}) });
  }

  function remove(booking: Booking) {
    if (booking.canCancel && window.confirm(`Remove ${booking.bookingName} from rink ${booking.rinkNumber}?`)) {
      clearSelection();
      void editBooking("DELETE", { id: booking.id });
    }
  }

  return (
    <section className={admin ? "admin-card rink-booking-tool" : "booking-panel rink-booking-tool"}
      id={admin ? undefined : "member-bookings"} role={admin ? undefined : "tabpanel"}>
      <div className="booking-head">
        <div>
          <p className="eyebrow">Rink bookings</p>
          <h2>{admin ? "Manage bookings" : "Choose your rinks and sessions"}</h2>
        </div>
        <label>Date
          <input type="date" min={admin ? undefined : clubToday()} value={date} disabled={pending} onChange={event => {
            setDate(event.target.value);
            clearSelection();
            setLoadError("");
          }} />
        </label>
      </div>
      {displayDate && <p className="booking-date">
        Availability for <b>{displayDate}</b>. {admin
          ? "Select any available sessions. Fixture reservations are managed under Fixtures."
          : "You can remove your own bookings. Club administrators manage older and fixture bookings."}
      </p>}
      {loadError && <div role="alert">
        <p className="status error">{loadError}</p>
        <button type="button" className="outline" onClick={() => void refresh()}>Try again</button>
      </div>}
      {displayDate && !current && !loadError && <p role="status">Loading rink availability…</p>}
      {current && <>
        <ul className="booking-key" aria-label="Booking types">
          {bookingColourTypes.map(type => <li key={type} style={colourStyle(current.colours[type])}>{type}</li>)}
        </ul>
        <div className="booking-scroll" role="region" tabIndex={0} aria-label="Rink availability table">
          <table>
            <thead><tr><th scope="col">Time</th>{rinkNumbers.map(rink => <th scope="col" key={rink}>Rink {rink}</th>)}</tr></thead>
            <tbody>{rinkSessions.map(timeSlot => <tr key={timeSlot}>
              <th scope="row">{timeSlot}</th>
              {rinkNumbers.map(rinkNumber => {
                const selection = { rinkNumber, timeSlot };
                const key = bookingKey(selection);
                const checked = selectedKeys.has(key);
                const booking = occupied.get(key);
                const label = formatBookingSelection(selection);
                if (booking && !checked) {
                  const fallback = describeBooking(booking.bookingName, booking.fixtureKey);
                  const type = booking.bookingType ?? (booking.id === null ? "Maintenance" : fallback.bookingType);
                  const reopen = admin && type === "Maintenance" && booking.id === null;
                  const state = reopen ? "Reopen" : booking.canCancel ? "Remove" : booking.id === null ? "Unavailable" : "Booked";
                  return <td key={rinkNumber}><button type="button" className="taken"
                    aria-label={`${label}, ${booking.bookingName}, ${state}`}
                    disabled={pending || (!booking.canCancel && !reopen)} style={colourStyle(current.colours[type])}
                    onClick={() => { if (!reopen) remove(booking); else if (window.confirm(`Reopen ${label} on ${displayDate}?`)) void maintenance(selection,false); }}>
                    <b>{booking.bookingLabel ?? fallback.bookingLabel}</b><span>{type} · {state}</span>
                  </button></td>;
                }
                return <td key={rinkNumber}><button type="button" className={checked ? "available selected-slot" : "available"}
                  aria-label={label} aria-pressed={checked} disabled={pending} onClick={() => toggle(selection)}>
                  {checked ? (booking ? "✓ Selected · Unavailable" : "✓ Selected") : "Available"}
                </button></td>;
              })}
            </tr>)}</tbody>
          </table>
        </div>
      </>}
      {current?.bookings.some(booking=>booking.canCancel||admin&&booking.id!==null)&&<details><summary>Notes on saved bookings</summary>
        {current.bookings.filter(booking=>booking.canCancel||admin&&booking.id!==null).map(booking=><article key={booking.id}>
          <h3>{booking.bookingName} · {formatBookingSelection(booking)}</h3>
          <BookingNotes buttonClass="outline" booking={booking.notes} description={formatBookingSelection(booking)} save={async(notes,previous)=>{
            const response=await fetch("/api/empire/bookings",{method:"PATCH",headers:{...headers,"content-type":"application/json"},body:JSON.stringify({id:booking.id,notes,previous})});
            const result=await response.json() as {error?:string};
            if(!response.ok)throw new Error(result.error||"Unable to save booking notes.");
            await refresh();
          }}/>
        </article>)}
      </details>}
      {!!selected.length && <form className="booking-form" onSubmit={confirm}>
        <div className="booking-selection">
          <b>Selected for {displayDate}</b>
          <ul aria-live="polite">{selected.map(selection =>
            <li key={bookingKey(selection)}>{formatBookingSelection(selection)}{occupied.has(bookingKey(selection)) && " · Unavailable"}</li>
          )}</ul>
        </div>
        {bookingType === "Maintenance" ? null : admin ? <label><span id={memberLabel}>Member</span>
          <select aria-labelledby={memberLabel} required value={memberId} disabled={pending} onChange={event => setMemberId(event.target.value)}>
            <option value="">Choose a member</option>
            {members.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}
          </select>
        </label> : <label>Booking for<input value={memberName ?? ""} readOnly /></label>}
        <label><span id={typeLabel}>Booking type</span>
          <select aria-labelledby={typeLabel} value={bookingType} disabled={pending} onChange={event => {
            if (admin && event.target.value === "Maintenance") setBookingType("Maintenance");
            else if (isBookingType(event.target.value)) setBookingType(event.target.value);
          }}>
            {bookingTypes.map(type => <option key={type}>{type}</option>)}
            {admin && <option value="Maintenance">Rink maintenance</option>}
          </select>
        </label>
        <button className="primary" disabled={pending}>{pending ? "Saving…" : bookingType === "Maintenance" ? "Confirm maintenance" : "Confirm booking"}</button>
        <button className="text-button" type="button" disabled={pending} onClick={clearSelection}>Clear selection</button>
      </form>}
      {notice && <p className="status success" role="status">{notice}</p>}
      {error && <p className="status error" role="alert">{error}</p>}
      {admin && current && <BookingColourSettings colours={current.colours} headers={headers} onSaved={colours => {
        setBoard(previous => previous ? { ...previous, colours } : null);
        window.dispatchEvent(new Event(updateEvent));
      }} />}
    </section>
  );
}

function BookingColourSettings({ colours, headers, onSaved }: { colours: BookingColours; headers: Record<string, string>; onSaved: (colours: BookingColours) => void }) {
  const [edits, setEdits] = useState<BookingColours | null>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const values = edits ?? colours;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setMessage("");
    setError("");
    try {
      const response = await fetch(bookingURL, {
        method: "PUT",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ colours: values }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not save booking colours.");
      setEdits(null);
      setMessage("Booking colours saved.");
      onSaved(body.colours);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save booking colours.");
    } finally {
      setPending(false);
    }
  }

  return <details className="booking-colour-settings">
    <summary>Booking colours</summary>
    <form onSubmit={save}>
      <p>Choose a different pale colour for each booking type.</p>
      <div className="booking-colour-options">
        {bookingColourTypes.map(type => <label key={type}>{type}
          <input type="color" value={values[type]} disabled={pending} onChange={event => setEdits({ ...values, [type]: event.target.value })} />
        </label>)}
      </div>
      <button className="primary" disabled={pending}>{pending ? "Saving…" : "Save colours"}</button>
      <button className="outline" type="button" disabled={pending} onClick={() => setEdits(defaultBookingColours)}>Use default colours</button>
      {message && <p className="status success" role="status">{message}</p>}
      {error && <p className="status error" role="alert">{error}</p>}
    </form>
  </details>;
}
