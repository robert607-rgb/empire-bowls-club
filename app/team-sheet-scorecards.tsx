"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal, flushSync } from "react-dom";
import "./team-scorecards-print.css";

let closePrintSheet: (() => void) | undefined;

function PrintButton({ children, className }: { children: ReactNode; className: string }) {
  const [sheet, setSheet] = useState<{ content: ReactNode } | null>(null);
  const closeRef = useRef<(() => void) | undefined>(undefined);
  const printRef = useRef<HTMLDivElement>(null);
  useEffect(() => () => closeRef.current?.(), []);

  async function print() {
    closePrintSheet?.();
    const close = () => {
      window.removeEventListener("afterprint", close);
      document.body.classList.remove("team-scorecards-printing");
      closePrintSheet = undefined;
      closeRef.current = undefined;
      setSheet(null);
    };

    closePrintSheet = close;
    closeRef.current = close;
    document.body.classList.add("team-scorecards-printing");
    window.addEventListener("afterprint", close);
    try {
      flushSync(() => setSheet({ content: children }));
      const images = Array.from(printRef.current?.querySelectorAll("img") ?? []);
      await Promise.all(images.map(image => image.decode().catch(() => undefined)));
      if (closeRef.current === close) window.print();
    } catch (error) {
      close();
      throw error;
    }
  }

  return <>
    <button type="button" className={className} onClick={print}>Print Scorecards</button>
    {sheet && createPortal(<div ref={printRef} className="team-scorecards-print-sheet">{sheet.content}</div>, document.body)}
  </>;
}

type Match = {
  competition?: string;
  date: string;
  start_time?: string;
  opponent: string;
  venue?: string;
  venueName?: string;
  homeAway?: string;
};
type ScorecardCrest = { src: string; alt: string };
type Rink = {
  rink: number;
  venue?: string;
  location?: string;
  players?: { position?: string; name: string }[];
};

function homeOrAway(value?: string) {
  const side = value?.trim().toLowerCase();
  if (side === "home") return "Home";
  if (side === "away") return "Away";
  return "";
}

function namedVenue(value?: string) {
  const venue = value?.trim() ?? "";
  return /^(home|away|home\s*(?:&|and|\/)\s*away)$/i.test(venue) ? "" : venue;
}

const lineupRows = [
  { label: "1", positions: ["Lead", "Player"] },
  { label: "2", positions: ["Second"] },
  { label: "3", positions: ["Third"] },
  { label: "Skip", positions: ["Skip"] },
];
const ends = Array.from({ length: 24 }, (_, index) => index + 1);
const cardsPerPage = 4;

export function TeamSheetScorecardButton({ match, rinks, crest, className = "button secondary" }: { match: Match; rinks: Rink[]; crest: ScorecardCrest; className?: string }) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(match.date) ? match.date.split("-").reverse().join("/") : match.date;
  return <PrintButton className={className}>
    {Array.from({ length: Math.ceil(rinks.length / cardsPerPage) }, (_, page) => (
      <div className="team-scorecard-page" key={page}>
        {rinks.slice(page * cardsPerPage, (page + 1) * cardsPerPage).map(rink => (
          <article className="team-scorecard" key={rink.rink} aria-label="Match scorecard">
            <header>
              <img src={crest.src} alt={crest.alt}/>
              <h2>Scorecard</h2>
            </header>
            <dl className="team-scorecard-match">
              <div><dt>Fixture</dt><dd>{match.competition?.trim() || "Fixture"}</dd></div>
              <div className="team-scorecard-date"><dt>Date</dt><dd>{[date, match.start_time].filter(Boolean).join(" · ")}</dd></div>
              <div className="team-scorecard-rink"><dt>Rink</dt><dd/></div>
              <div><dt>Opponent</dt><dd>{match.opponent}</dd></div>
              <div><dt>Venue</dt><dd>{namedVenue(rink.venue) || namedVenue(match.venueName) || namedVenue(match.venue)}</dd></div>
              <div><dt>Home/Away</dt><dd>{homeOrAway(rink.location) || homeOrAway(rink.venue) || homeOrAway(match.homeAway) || homeOrAway(match.venue)}</dd></div>
            </dl>
            <table className="team-scorecard-lineup" aria-label="Players">
              <thead><tr><th scope="col">Our team</th><td/><th scope="col">Opposing team</th></tr></thead>
              <tbody>{lineupRows.map(({ label, positions }) => <tr key={label}>
                <td>{rink.players?.find(player => positions.includes(player.position ?? ""))?.name}</td>
                <th scope="row">{label}</th>
                <td/>
              </tr>)}</tbody>
            </table>
            <table className="team-scorecard-ends" aria-label="Scores by end">
              <thead><tr>
                <th scope="col">Shots</th><th scope="col">Total</th><th scope="col">Ends</th><th scope="col">Shots</th><th scope="col">Total</th>
              </tr></thead>
              <tbody>{ends.map(end => <tr key={end}><td/><td/><th scope="row">{end}</th><td/><td/></tr>)}</tbody>
            </table>
          </article>
        ))}
      </div>
    ))}
  </PrintButton>;
}
