"use client";

import { useState, type FormEvent } from "react";
import { datesInAvailabilityRange, validAvailabilityDate } from "../lib/availability-range";

const weekdays = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
const monthLabel = new Intl.DateTimeFormat("en-GB",{month:"long",year:"numeric",timeZone:"UTC"});
const dayLabel = new Intl.DateTimeFormat("en-GB",{weekday:"long",day:"numeric",month:"long",year:"numeric",timeZone:"UTC"});
const dateKey = (date: Date) => date.toISOString().slice(0,10);
const atDate = (key: string) => new Date(key + "T12:00:00Z");
type Change = { action: "memberAvailability"; unavailable: string[]; available: string[] };

export function AvailabilityCalendar({today, savedDates, save}: {
  today: string;
  savedDates: string[];
  save?: (change: Change) => Promise<unknown>;
}) {
  const currentMonth = today.slice(0,7);
  const [selectedMonth,setSelectedMonth] = useState(currentMonth);
  const [changes,setChanges] = useState<Record<string,boolean>>({});
  const [saving,setSaving] = useState(false);
  const [feedback,setFeedback] = useState<{ text: string; error?: boolean } | null>(null);
  const [mode,setMode] = useState<"range" | "days">("range");
  const [rangeStart,setRangeStart] = useState("");
  const [rangeEnd,setRangeEnd] = useState("");
  const saved = new Set(savedDates);
  const month = selectedMonth < currentMonth ? currentMonth : selectedMonth;
  const first = atDate(month + "-01");
  const offset = (first.getUTCDay() + 6) % 7;
  const end = new Date(first);
  end.setUTCMonth(end.getUTCMonth() + 1,0);
  let rangeDates: string[] = [];
  let rangeError = "";
  if (mode === "range" && rangeStart && rangeEnd) {
    try {
      rangeDates = datesInAvailabilityRange(rangeStart,rangeEnd,today);
    } catch (error) {
      rangeError = error instanceof Error ? error.message : "Choose a valid date range.";
    }
  }
  const range = new Set(rangeDates);
  const pending = Object.entries(changes).filter(([date,value]) => date >= today && value !== saved.has(date));
  const unavailable = mode === "range" ? rangeDates.filter(date => !saved.has(date)) : pending.filter(([,value]) => value).map(([date]) => date);
  const available = mode === "days" ? pending.filter(([,value]) => !value).map(([date]) => date) : [];

  const moveMonth = (direction: number) => {
    const next = new Date(first);
    next.setUTCMonth(next.getUTCMonth() + direction);
    setSelectedMonth(dateKey(next).slice(0,7));
  };
  function selectDay(date: string) {
    setFeedback(null);
    if (mode === "days") {
      setChanges(previous => ({...previous,[date]:!(previous[date] ?? saved.has(date))}));
    } else if (!rangeStart || rangeStart < today || rangeEnd) {
      setRangeStart(date);
      setRangeEnd("");
    } else if (date < rangeStart) {
      setRangeStart(date);
      setRangeEnd(rangeStart);
    } else {
      setRangeEnd(date);
    }
  }
  function chooseMode(next: typeof mode) {
    setMode(next);
    setFeedback(null);
  }
  async function saveDates(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!save || saving || !(unavailable.length || available.length)) return;
    setSaving(true);
    setFeedback(null);
    try {
      if (!await save({action:"memberAvailability",unavailable,available})) {
        throw new Error("Your dates could not be saved.");
      }
      if (mode === "range") {
        setRangeStart("");
        setRangeEnd("");
      } else {
        setChanges({});
      }
      setFeedback({text:"Your unavailable dates have been saved."});
    } catch {
      setFeedback({text:"Your dates could not be saved. Please try again.",error:true});
    } finally {
      setSaving(false);
    }
  }

  return <section className="availability-calendar">
    <h3>My unavailability</h3>
    <p>{save ? "Team managers will see “Not Available” for the dates you save here." : "Sign in with your own member account to save unavailable dates."}</p>
    <form className="card calendar-card" aria-label="Unavailable dates" noValidate onSubmit={saveDates}>
      {save && <div className="buttons availability-modes" role="group" aria-label="Date selection mode">
        <button type="button" className={mode === "range" ? "button" : "button secondary"} aria-pressed={mode === "range"} disabled={saving} onClick={() => chooseMode("range")}>Date range</button>
        <button type="button" className={mode === "days" ? "button" : "button secondary"} aria-pressed={mode === "days"} disabled={saving} onClick={() => chooseMode("days")}>Individual days</button>
      </div>}
      {save && mode === "range" && <div className="availability-range">
        <p>Tap the first and last day on the calendar, or use the date fields.</p>
        <div className="form-row">
          <label className="field">Start date<input type="date" required min={today} max="9999-12-31" value={rangeStart} disabled={saving}
            onChange={event => {
              const value = event.target.value;
              setRangeStart(value);
              if (validAvailabilityDate(value) && value >= today) setSelectedMonth(value.slice(0,7));
              setFeedback(null);
            }}/></label>
          <label className="field">End date<input type="date" required min={rangeStart > today ? rangeStart : today} max="9999-12-31" value={rangeEnd} disabled={saving}
            onChange={event => {setRangeEnd(event.target.value);setFeedback(null);}}/></label>
        </div>
        {rangeError && <p className="form-error" role="alert">{rangeError}</p>}
        <p className="small" role="status">
          {rangeDates.length > 0 && (unavailable.length ? `${rangeDates.length} ${rangeDates.length === 1 ? "day" : "days"} selected. Choose Save date range to confirm.` : "These dates are already marked unavailable.")}
          {rangeStart && !rangeEnd && "Start date selected. Choose the end date."}
          {!rangeStart && rangeEnd && "Choose the start date."}
        </p>
      </div>}
      <div className="calendar-month">
        <button type="button" className="button secondary" disabled={month === currentMonth} aria-label="Previous month" onClick={() => moveMonth(-1)}>‹</button>
        <h4 aria-live="polite">{monthLabel.format(first)}</h4>
        <button type="button" className="button secondary" disabled={month === "9999-12"} aria-label="Next month" onClick={() => moveMonth(1)}>›</button>
      </div>
      <div className="calendar-days">
        {weekdays.map(day => <span className="calendar-weekday" key={day}>{day}</span>)}
        {Array.from({length:offset},(_,index) => <span key={`empty-${index}`} aria-hidden="true"/>)}
        {Array.from({length:end.getUTCDate()},(_,index) => {
          const day = new Date(first);
          day.setUTCDate(index + 1);
          const date = dateKey(day);
          const inRange = save && mode === "range" && date >= today && (range.has(date) || date === rangeStart);
          const marked = mode === "days" ? changes[date] ?? saved.has(date) : saved.has(date);
          return <button type="button" key={date} disabled={!save || date < today || saving}
            aria-label={dayLabel.format(day)} aria-current={date === today ? "date" : undefined}
            aria-pressed={Boolean(inRange || marked)} data-range={inRange ? "true" : undefined} onClick={() => selectDay(date)}>{index + 1}</button>;
        })}
      </div>
      {save && <div className="buttons">
        <button type="submit" className="button" disabled={saving || !(unavailable.length || available.length)}>{saving ? "Saving dates…" : mode === "range" ? "Save date range" : "Save unavailable dates"}</button>
      </div>}
      {feedback && <p className={feedback.error ? "form-error" : undefined} role={feedback.error ? "alert" : "status"}>{feedback.text}</p>}
    </form>
  </section>;
}
