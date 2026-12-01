"use client";

import { useEffect, useState } from "react";
import { clubToday, isClubDate } from "../lib/club-date";
import { rinkNumbers, type BookingColourType } from "../lib/empire-bookings";

type Total = { bookedMinutes: number; availableMinutes: number; percentage: number | null };
type Rink = Total & { rink: number };
type Breakdown = { rinks: Rink[]; total: Total };
type Detail = { id: number; date: string; rink: number; startTime: string; endTime: string; bookingLabel: string; bookingType: BookingColourType };
type PeriodUsage = Breakdown & { start: string; end: string; details: Detail[] };
type History = {
  daily: (Breakdown & { date: string })[];
  months: (Breakdown & { month: string })[];
  year: Breakdown & { year: string };
  through: string;
};

const periods = [
  ["day", "Day"],
  ["week", "Monday to Sunday"],
  ["month", "Calendar month"],
  ["recent", "Last 7 days"],
  ["months", "Year by month"],
  ["year", "Year to date"],
] as const;
type Period = typeof periods[number][0];
const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/London" });
const monthFormat = new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: "Europe/London" });
const numberFormat = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2 });
const showDate = (date: string) => dateFormat.format(new Date(date + "T12:00:00Z"));

export default function RinkUsage() {
  const [date, setDate] = useState(clubToday);
  const [period, setPeriod] = useState<Period>("day");
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ url: string; data?: PeriodUsage | History; error?: string } | null>(null);

  const detailed = period === "day" || period === "week" || period === "month";
  const url = detailed
    ? isClubDate(date) ? `/api/empire/rink-usage?period=${period}&date=${date}` : null
    : "/api/empire/rink-usage";

  useEffect(() => {
    const update = () => setAttempt(previous => previous + 1);
    window.addEventListener("empire-data-updated", update);
    return () => window.removeEventListener("empire-data-updated", update);
  }, []);

  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    fetch(url, { credentials: "same-origin", headers: { "x-empire-admin": "1" }, cache: "no-store", signal: controller.signal })
      .then(async response => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not load rink usage.");
        if (!controller.signal.aborted) setResult({ url, data: body });
      })
      .catch(failure => {
        if (!controller.signal.aborted) setResult({ url, error: failure instanceof Error ? failure.message : "Could not load rink usage." });
      });
    return () => controller.abort();
  }, [url, attempt]);

  const current = result?.url === url ? result : null;
  const data = current?.data;
  const selected = data && "details" in data ? data : null;
  const history = data && "through" in data ? data : null;
  const rows = selected ? [{
    label: selected.start === selected.end ? showDate(selected.start) : `${showDate(selected.start)} to ${showDate(selected.end)}`,
    rinks: selected.rinks,
    total: selected.total,
  }] : !history ? [] : period === "recent"
    ? history.daily.map(row => ({ ...row, label: showDate(row.date) }))
    : period === "months"
      ? history.months.map(row => ({ ...row, label: monthFormat.format(new Date(row.month + "-01T12:00:00Z")) }))
      : [{ ...history.year, label: history.year.year + " to date" }];

  return <section className="admin-card rink-usage">
    <h2>Green usage</h2>
    <p>Usage measures recorded bookings, including fixtures. Capacity follows the current timetable and excludes Friday morning maintenance.</p>
    <div className="hub-tabs" aria-label="Usage period">
      {periods.map(([key, label]) => <button type="button" key={key} aria-pressed={period === key} onClick={() => setPeriod(key)}>{label}</button>)}
    </div>
    {detailed && <label className="rink-usage-date">Date<input type="date" value={date} onChange={event => setDate(event.target.value)} /></label>}
    {!url ? <p>Choose a date to view usage.</p> : current?.error ? <div role="alert">
      <p className="status error">{current.error}</p>
      <button type="button" className="hub-secondary" onClick={() => {
        setResult(null);
        setAttempt(previous => previous + 1);
      }}>Try again</button>
    </div> : !data ? <p role="status">Loading usage…</p> : <>
      {history && <p>Through {showDate(history.through)}. Today includes every scheduled session.</p>}
      <div className="league-table-wrap" role="region" tabIndex={0} aria-label="Green usage by rink">
        <table className="league-table">
          <caption className="sr-only">Green usage by rink</caption>
          <thead><tr><th scope="col">Period</th><th scope="col">All rinks</th>{rinkNumbers.map(rink => <th scope="col" key={rink}>Rink {rink}</th>)}</tr></thead>
          <tbody>{rows.map(row => <tr key={row.label}>
            <th scope="row">{row.label}</th>
            <td><strong><UsageTotals total={row.total} showHours={!!selected} /></strong></td>
            {row.rinks.map(rink => <td key={rink.rink}><UsageTotals total={rink} showHours={!!selected} /></td>)}
          </tr>)}</tbody>
        </table>
      </div>
      {selected && <>
        <h3>Bookings in this period</h3>
        {selected.details.length ? <div className="league-table-wrap" role="region" tabIndex={0} aria-label="Detailed booking records">
          <table className="league-table">
            <caption className="sr-only">Detailed booking records</caption>
            <thead><tr><th scope="col">Booked for</th><th scope="col">Rink</th><th scope="col">Date</th><th scope="col">Start</th><th scope="col">End</th><th scope="col">Type</th></tr></thead>
            <tbody>{selected.details.map(row => <tr key={row.id}>
              <th scope="row">{row.bookingLabel}</th><td>{row.rink}</td><td>{showDate(row.date)}</td>
              <td>{row.startTime}</td><td>{row.endTime}</td><td>{row.bookingType}</td>
            </tr>)}</tbody>
          </table>
        </div> : <p>No bookings in this period.</p>}
      </>}
    </>}
  </section>;
}

function UsageTotals({ total, showHours }: { total: Total; showHours: boolean }) {
  return <>
    {total.percentage === null ? "—" : `${total.percentage}%`}
    {showHours && <small>{numberFormat.format(total.bookedMinutes / 60)} / {numberFormat.format(total.availableMinutes / 60)} hours</small>}
  </>;
}
