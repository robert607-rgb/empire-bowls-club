"use client";

import { AdminNotices, MemberUpdates } from "./club-notices";
import { SponsorStrip, usePublishedSponsors } from "./sponsor-strip";
import { TeamSheetScorecardButton } from "./team-sheet-scorecards";
import "./gallery.css";
import "./gallery-admin.css";
import "./member-overview.css";
import "./competition.css";
import "./member-workflows.css";
import { AvailabilityCalendar } from "./availability-calendar";
import { matchLocations, rinkLocations, type MatchLocation, type RinkLocation } from "../lib/team-roster";
import ClubChampions from "./club-champions";
import ManualFixture from "./manual-fixture";
import {clubToday,millisecondsUntilNextClubDay} from "../lib/club-date";
import {loadMemberHome} from "../lib/member-home-data";
import CompetitionTool from "./competition-tool";
import RinkUsage from "./rink-usage";
import EmpireIntro from "./empire-intro";
import AdminAccessTool from "./admin-access-tool";
import type { AdminSection } from "../lib/empire-admin-access";
import { ADMIN_SECTIONS } from "../lib/empire-admin-sections";
import DirectoryEmail from "./directory-email";
import { MemberHandoverActions, MemberRecovery } from "./member-credentials";
import { membershipTypes, playerDirectorySections, type MembershipType } from "../lib/empire-membership";
import { directorySearch as matchesDirectorySearch } from "../lib/directory-search";
import { pagePaths } from "./site-pages";
import type { GalleryAlbum, GalleryPhoto } from "./api/empire/gallery/gallery-data";

import {
  FormEvent,
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";

type Access = "member" | "admin";
type AdminTab =
  | "members"
  | "competitions"
  | "bookings"
  | "committee"
  | "team-sheets"
  | "fixtures"
  | "player-signups"
  | "news"
  | "gallery"
  | "sponsors"
  | "documents"
  | "notices"
  | "security"
  | "admin-access"
  | "champions";
export type Page =
  | "Home"
  | "About the Club"
  | "News"
  | "Gallery"
  | "Sponsors"
  | "Fixtures"
  | "Play bowls"
  | "Contact";
type Booking = {
  id: number | null;
  rinkNumber: number;
  timeSlot: string;
  bookingName: string;
  fixtureKey?: string | null;
  canCancel?: boolean;
};
type Fixture = {
  id: number;
  date: string;
  time: string;
  opponent: string;
  competition: string;
  rinkCount: number;
  rinks: number[];
  result: string;
};
type FixtureImportRow = {
  date: string;
  time: string;
  opponent: string;
  competition: string;
  rinks: number | number[];
};
type PlayerMember = { id: number; name: string };
type MemberContact = PlayerMember & { phone: string; email: string };
type Member = MemberContact & {
  dateOfBirth?: string;
  address?: string;
  membershipType: MembershipType;
  accountStatus: "active" | "inactive";
  gender?: string;
  createdAt: string;
  adminLocked?: boolean;
  loginCode?: string;
  loginCodeStatus?: "available" | "unavailable" | "not-issued";
};
type CommitteeMember = {
  id: number;
  role: string;
  name: string;
  phone: string;
  sortOrder: number;
  createdAt: string;
};
type ClubFile = {
  id: number;
  category: "team_sheet" | "club_document" | "players_required";
  title: string;
  description: string;
  fileName: string;
  createdAt: string;
};
const teamFormats = {
  Singles: ["Player"],
  Pairs: ["Lead", "Skip"],
  Triples: ["Lead", "Second", "Skip"],
  Fours: ["Lead", "Second", "Third", "Skip"],
} as const;
type TeamFormat = keyof typeof teamFormats;
type TeamSheetPlayer = {
  memberId: number;
  name: string;
  position: string;
};
type TeamSheetRink = {
  rink: number;
  venue?: RinkLocation;
  format: TeamFormat;
  players: TeamSheetPlayer[];
};
type TeamSheet = {
  id: number;
  opponent: string;
  competition: string;
  matchDate: string;
  startTime?: string;
  venue?: MatchLocation;
  fixtureId?: number;
  draft?: boolean;
  revision?: string;
  rinkCount: number;
  createdAt: string;
  rinks: TeamSheetRink[];
  reserves?: { memberId: number; name: string }[];
  archived?: boolean;
};
type TeamSheetDraftRink = {
  format: TeamFormat;
  venue?: RinkLocation;
  memberIds: Array<number | null>;
};
type NewsItem = {
  id: number;
  title: string;
  summary: string;
  body: string;
  category: string;
  accent: string;
  imageUrl: string;
  publishedAt: string;
};
const nav: Page[] = [
  "Home",
  "About the Club",
  "News",
  "Gallery",
  "Sponsors",
  "Fixtures",
  "Play bowls",
  "Contact",
];
const timeSlots = [
  "10:00–12:00",
  "12:00–14:00",
  "14:00–16:00",
  "16:00–18:00",
  "18:00–21:00",
];
const displayDate = (value: string) =>
  new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(`${value}T12:00:00`));
const today = () => new Date().toISOString().slice(0, 10);
const EMPIRE_CONTACT_EMAIL = "Secretary@empirebowlsclub.co.uk";
const EMPIRE_CLUB_NAME = "Empire Bowls Club";
const EMPIRE_DATA_UPDATED_EVENT = "empire-data-updated";
const EMPIRE_ADMIN_FLASH_MESSAGE_KEY = "empire-admin-flash-message";
const EMPIRE_ADMIN_ACTIVE_TAB_KEY = "empire-admin-active-tab";

function notifyEmpireDataUpdated() {
  window.dispatchEvent(new Event(EMPIRE_DATA_UPDATED_EVENT));
}

function refreshAdminWorkspace(tab: AdminTab, message: string) {
  try {
    window.sessionStorage.setItem(EMPIRE_ADMIN_ACTIVE_TAB_KEY, tab);
    window.sessionStorage.setItem(EMPIRE_ADMIN_FLASH_MESSAGE_KEY, message);
  } catch {
    // The admin action has already succeeded. Reloading still makes the new
    // record visible if storage is unavailable in the visitor's browser.
  }
  window.location.reload();
}

function openEmpireEnquiry(data: FormData) {
  const body = [
    `Name: ${String(data.get("name") ?? "").trim()}`,
    `Email: ${String(data.get("email") ?? "").trim()}`,
    `Telephone: ${String(data.get("phone") ?? "").trim()}`,
    "",
    "Message:",
    String(data.get("message") ?? "").trim(),
    "",
    `Sent via the ${EMPIRE_CLUB_NAME} website.`,
  ].join("\n");
  const subject = String(data.get("subject") ?? "").replace(/[\r\n]+/g, " ").trim() || `Website Enquiry – ${EMPIRE_CLUB_NAME}`;
  (window as Window & { websiteUsageTrackGoal?: (goalName: string) => void })
    .websiteUsageTrackGoal?.("email-handoff");
  window.location.href = `mailto:${EMPIRE_CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

const fixtureMessage =
  "The fixtures are taking a winter break — we’ll see you next summer with a full schedule of games!";
const fixtureHighlights: Array<{ date: string; event: string; type: string }> = [];
const starterNews: NewsItem[] = [
  {
    id: -1,
    title: "Welcome to the Empire noticeboard",
    summary:
      "A new home for club moments, match-day stories and the little updates that make our green feel like home.",
    body: "The Empire News page is where we will share the people, fixtures, celebrations and behind-the-scenes moments that keep our club connected.",
    category: "Club life",
    accent: "gold",
    imageUrl: "",
    publishedAt: "2025-01-01T09:00:00.000Z",
  },
  {
    id: -2,
    title: "New bowlers are always welcome",
    summary:
      "Never played before? Come and have a go with friendly members, loan equipment and a relaxed introduction.",
    body: "Bowls is a game for all ages and abilities. Contact the club secretary to arrange a first visit and discover the Empire welcome for yourself.",
    category: "Welcome",
    accent: "green",
    imageUrl: "",
    publishedAt: "2024-12-01T09:00:00.000Z",
  },
  {
    id: -3,
    title: "Good bowls, good company",
    summary:
      "From Monday practice afternoons to competitive fixtures, there is always a reason to step onto the green.",
    body: "Keep an eye on the fixtures page and the members area for the latest sessions, team sheets and club updates.",
    category: "On the green",
    accent: "navy",
    imageUrl: "",
    publishedAt: "2024-11-01T09:00:00.000Z",
  },
];

function apiHeaders(_access: Access, _password: string): Record<string,string> {
  // Browser credentials are now held in a short-lived HttpOnly cookie, so no
  // password or bearer token is exposed to the page or sent in request headers.
  void _access;
  void _password;
  return _access === "admin" ? {"x-empire-admin":"1"} : {};
}
function Status({
  message,
  type = "success",
}: {
  message: string;
  type?: "success" | "error";
}) {
  return <p className={`status ${type}`}>{message}</p>;
}

type ZipEntry = { compression: number; compressed: Uint8Array };

function zipEntries(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  let directory = -1;
  for (let index = bytes.length - 22; index >= Math.max(0, bytes.length - 65557); index -= 1) {
    if (view.getUint32(index, true) === 0x06054b50) {
      directory = view.getUint32(index + 16, true);
      break;
    }
  }
  if (directory < 0) throw new Error("This does not look like a valid .xlsx file.");
  const entries = new Map<string, ZipEntry>();
  for (let offset = directory; offset + 46 <= bytes.length && view.getUint32(offset, true) === 0x02014b50;) {
    const compression = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = new TextDecoder().decode(bytes.slice(offset + 46, offset + 46 + nameLength));
    if (view.getUint32(localOffset, true) !== 0x04034b50) throw new Error("The spreadsheet contains an unreadable file entry.");
    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    const start = localOffset + 30 + localNameLength + localExtraLength;
    entries.set(name, { compression, compressed: bytes.slice(start, start + compressedSize) });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

async function unzipText(entries: Map<string, ZipEntry>, name: string) {
  const entry = entries.get(name);
  if (!entry) throw new Error("The spreadsheet is missing a required worksheet.");
  let content: Uint8Array;
  if (entry.compression === 0) {
    content = entry.compressed;
  } else if (entry.compression === 8 && "DecompressionStream" in window) {
    const stream = new Blob([new Uint8Array(entry.compressed)])
      .stream()
      .pipeThrough(new DecompressionStream("deflate-raw"));
    content = new Uint8Array(await new Response(stream).arrayBuffer());
  } else {
    throw new Error("This browser cannot read the compression used by this spreadsheet.");
  }
  return new TextDecoder().decode(content);
}

function childText(element: Element, name: string) {
  return Array.from(element.children).find((child) => child.localName === name)?.textContent ?? "";
}

function columnNumber(reference: string) {
  const letters = /^([A-Z]+)/i.exec(reference)?.[1] ?? "A";
  return [...letters.toUpperCase()].reduce((result, letter) => result * 26 + letter.charCodeAt(0) - 64, 0) - 1;
}

async function readXlsxRows(file: File): Promise<Array<Array<string | number>>> {
  const entries = zipEntries(await file.arrayBuffer());
  const decoder = new DOMParser();
  const sharedStrings = entries.has("xl/sharedStrings.xml")
    ? Array.from(decoder.parseFromString(await unzipText(entries, "xl/sharedStrings.xml"), "application/xml").getElementsByTagName("si"), (item) => item.textContent ?? "")
    : [];
  const workbook = decoder.parseFromString(await unzipText(entries, "xl/workbook.xml"), "application/xml");
  const firstSheet = workbook.getElementsByTagName("sheet")[0];
  const relationId = firstSheet?.getAttribute("r:id") ?? "";
  const relationships = decoder.parseFromString(await unzipText(entries, "xl/_rels/workbook.xml.rels"), "application/xml");
  const target = Array.from(relationships.getElementsByTagName("Relationship")).find((relationship) => relationship.getAttribute("Id") === relationId)?.getAttribute("Target") ?? "worksheets/sheet1.xml";
  const worksheetName = `xl/${target.replace(/^\/+/, "").replace(/^\.\//, "")}`;
  const sheet = decoder.parseFromString(await unzipText(entries, worksheetName), "application/xml");
  return Array.from(sheet.getElementsByTagName("row"), (row) => {
    const values: Array<string | number> = [];
    Array.from(row.getElementsByTagName("c")).forEach((cell) => {
      const value = childText(cell, "v");
      const inline = childText(cell, "is");
      const type = cell.getAttribute("t");
      const column = columnNumber(cell.getAttribute("r") ?? "A1");
      if (type === "s") values[column] = sharedStrings[Number(value)] ?? "";
      else if (type === "inlineStr") values[column] = inline;
      else if (type === "b") values[column] = value === "1" ? "Yes" : "No";
      else values[column] = value !== "" && Number.isFinite(Number(value)) ? Number(value) : value;
    });
    return values;
  });
}

function headerName(value: unknown) {
  return String(value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function spreadsheetDate(value: string | number) {
  if (typeof value === "number" && value > 1) {
    return new Date(Date.UTC(1899, 11, 30) + Math.round(value) * 86400000).toISOString().slice(0, 10);
  }
  const text = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const parts = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/.exec(text);
  if (parts) return `${parts[3]}-${parts[2].padStart(2, "0")}-${parts[1].padStart(2, "0")}`;
  return "";
}

function spreadsheetTime(value: string | number) {
  if (typeof value === "number" && value >= 0 && value < 1) {
    const minutes = Math.round(value * 1440);
    return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  }
  const text = String(value).trim().toLowerCase().replace(".", ":");
  const match = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/.exec(text);
  if (!match) return "";
  let hour = Number(match[1]);
  const minutes = Number(match[2] ?? "0");
  if (match[3] === "pm" && hour < 12) hour += 12;
  if (match[3] === "am" && hour === 12) hour = 0;
  return hour < 24 && minutes < 60 ? `${String(hour).padStart(2, "0")}:${String(minutes).padStart(2, "0")}` : "";
}

function spreadsheetRinks(value: string | number) {
  const text = String(value).trim();
  if (/^\d+$/.test(text)) return Number(text);
  const range = /^(?:rinks?\s*)?(\d)\s*-\s*(\d)$/i.exec(text);
  if (range) return Array.from({ length: Number(range[2]) - Number(range[1]) + 1 }, (_, index) => Number(range[1]) + index);
  const listed = text.match(/\d+/g)?.map(Number) ?? [];
  return listed.length ? [...new Set(listed)] : null;
}

async function parseFixtureSpreadsheet(file: File): Promise<FixtureImportRow[]> {
  if (!file.name.toLowerCase().endsWith(".xlsx")) throw new Error("Please choose an Excel .xlsx workbook.");
  const rows = await readXlsxRows(file);
  const headers = rows[0] ?? [];
  const indexFor = (...names: string[]) => headers.findIndex((header) => names.includes(headerName(header)));
  const columns = {
    date: indexFor("date"),
    time: indexFor("time"),
    opponent: indexFor("opponent"),
    competition: indexFor("league", "competition", "leagueorcompetition", "whichleagueofcompetition"),
    rinks: indexFor("rinks", "rinksneeded", "whichrinksneeded", "rinkneeded"),
  };
  if (Object.values(columns).some((index) => index < 0)) {
    throw new Error("The first row must contain: Date, Time, Opponent, Which League of competition, and Which rinks needed.");
  }
  const fixtures: FixtureImportRow[] = [];
  for (let index = 1; index < rows.length; index += 1) {
    const row = rows[index];
    if (!row.some((value) => String(value ?? "").trim())) continue;
    const date = spreadsheetDate(row[columns.date] ?? "");
    const time = spreadsheetTime(row[columns.time] ?? "");
    const opponent = String(row[columns.opponent] ?? "").trim();
    const competition = String(row[columns.competition] ?? "").trim();
    const rinks = spreadsheetRinks(row[columns.rinks] ?? "");
    if (!date || !time || !opponent || !competition || rinks === null || (Array.isArray(rinks) ? rinks.some((rink) => rink < 1 || rink > 6) : rinks < 1 || rinks > 6)) {
      throw new Error(`Row ${index + 1} is incomplete or has an invalid date, time or rink value.`);
    }
    fixtures.push({ date, time, opponent, competition, rinks });
  }
  if (!fixtures.length) throw new Error("There are no fixture rows below the headings.");
  return fixtures;
}

export default function ClubPage({ initialPage = "Home", initialGallery = null }: { initialPage?: Page; initialGallery?: GalleryAlbum[] | null }) {
  const [page, setPage] = useState<Page>(initialPage);
  const [portalOpen, setPortalOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [access, setAccess] = useState<Access | null>(null);
  const [password, setPassword] = useState("");
  const openPage = (next: Page) => {
    window.location.assign(pagePaths[next]);
    setPage(next);
    setAccess(null);
    setPassword("");
    setPortalOpen(false);
    setMenuOpen(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const openPortal = () => {
    setAccess(null);
    setPassword("");
    setPortalOpen(true);
    setMenuOpen(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  return (
    <>
      <header className={`site-header${menuOpen ? " menu-open" : ""}`}>
        <button
          className="brand"
          onClick={() => openPage("Home")}
          aria-label="Empire Bowls Club home"
        >
          <img
            src="/optimized/empire-crest.webp"
            srcSet="/optimized/empire-crest-256.webp 256w, /optimized/empire-crest.webp 512w"
            alt="Empire Bowls Club crest"
            width={512}
            height={512}
            sizes="52px"
            decoding="async"
          />
          <span>
            Empire Bowls Club<small>Greenhithe · Kent</small>
          </span>
        </button>
        <button
          className="menu-toggle"
          type="button"
          aria-expanded={menuOpen}
          aria-controls="main-navigation"
          onClick={() => setMenuOpen((open) => !open)}
        >
          <span>{menuOpen ? "Close" : "Menu"}</span>
          <i aria-hidden="true" />
        </button>
        <nav id="main-navigation" aria-label="Main navigation">
          {nav.map((item) => (
            <a
              href={pagePaths[item]}
              key={item}
              className={!portalOpen && page === item ? "active" : ""}
            >
              {item}
            </a>
          ))}
        </nav>
        <button className="portal-button" onClick={openPortal}>
          <img src="/optimized/empire-crest-256.webp" alt="" width={20} height={20} />
          Member Zone
        </button>
      </header>
      {portalOpen ? (
        <Portal
          access={access}
          password={password}
          setAccess={setAccess}
          setPassword={setPassword}
        />
      ) : (
        <main>{renderPage(page, openPage, openPortal, initialGallery)}</main>
      )}
      <footer>
        <img
          src="/optimized/empire-crest.webp"
          srcSet="/optimized/empire-crest-256.webp 256w, /optimized/empire-crest.webp 512w"
          alt=""
          width={512}
          height={512}
          sizes="52px"
          loading="lazy"
          decoding="async"
        />
        <div>
          <b>Empire Bowls Club</b>
          <span>Norton Lane, Greenhithe, Kent, DA9 9XY</span>
        </div>
        <a
          className="site-credit"
          href="https://bowlsclubdigital.com"
          target="_blank"
          rel="noreferrer"
        >
          Created for bowlers by a bowler – bowlsclubdigital.com
        </a>
      </footer>
    </>
  );
}

function NewsPage() {
  const [items, setItems] = useState<NewsItem[]>([]);
  const [loadError, setLoadError] = useState("");
  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/empire/news", {
        cache: "no-store",
      });
      if (!response.ok) throw new Error("News request failed");
      const result = await response.json();
      setItems(result.news ?? []);
      setLoadError("");
    } catch {
      setLoadError("The latest stories could not be loaded right now.");
    }
  }, []);
  useEffect(() => {
    const handleUpdate = () => void refresh();
    const timer = window.setTimeout(handleUpdate, 0);
    window.addEventListener(EMPIRE_DATA_UPDATED_EVENT, handleUpdate);
    window.addEventListener("focus", handleUpdate);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(EMPIRE_DATA_UPDATED_EVENT, handleUpdate);
      window.removeEventListener("focus", handleUpdate);
    };
  }, [refresh]);
  const displayItems = items.length ? items : starterNews;
  const featured = displayItems[0];
  return (
    <section className="news-page">
      <div className="wrap news-intro">
        <p className="eyebrow">The Empire noticeboard</p>
        <h1>News from the green.</h1>
        <p className="lead">
          Club moments, match-day stories and little updates that keep our
          community connected.
        </p>
        {loadError && <p className="news-load-error">{loadError}</p>}
      </div>
      {featured ? (
        <div className={`wrap news-feature news-accent-${featured.accent}`}>
          <div className="news-feature-art">
            <span className="news-stamp">Latest</span>
            {featured.imageUrl ? (
              <img
                src={featured.imageUrl}
                alt={featured.title}
                loading="eager"
                fetchPriority="high"
                decoding="async"
              />
            ) : (
              <div className="news-art-mark" aria-hidden="true">
                <span>EB</span>
              </div>
            )}
            <i>
              EMPIRE
              <br />
              ON THE GREEN
            </i>
          </div>
          <div className="news-feature-copy">
            <span className="news-category">
              {featured.category} · {displayNewsDate(featured.publishedAt)}
            </span>
            <h2>{featured.title}</h2>
            <p>{featured.summary}</p>
            <details>
              <summary>
                Read the full story <span>+</span>
              </summary>
              <p>{featured.body}</p>
            </details>
          </div>
        </div>
      ) : (
        <div className="wrap news-empty">
          <span aria-hidden="true">EB</span>
          <h2>The noticeboard is ready.</h2>
          <p>Our latest club stories will appear here soon.</p>
        </div>
      )}
      <section className="wrap news-stream">
        <div className="news-stream-heading">
          <div>
            <p className="eyebrow">Fresh from Empire</p>
            <h2>Stories worth sharing</h2>
          </div>
          <span className="news-count">{displayItems.length} updates</span>
        </div>
        {displayItems.length > 1 ? (
          <div className="news-grid">
            {displayItems.slice(1).map((item, index) => (
              <article
                className={`news-card news-accent-${item.accent}`}
                key={item.id}
              >
                <div className="news-card-art">
                  {item.imageUrl ? (
                    <img
                      src={item.imageUrl}
                      alt={item.title}
                      loading="lazy"
                      decoding="async"
                    />
                  ) : (
                    <span aria-hidden="true">EB</span>
                  )}
                  <b>{String(index + 2).padStart(2, "0")}</b>
                </div>
                <div className="news-card-body">
                  <span className="news-category">
                    {item.category} · {displayNewsDate(item.publishedAt)}
                  </span>
                  <h3>{item.title}</h3>
                  <p>{item.summary}</p>
                  <details>
                    <summary>
                      Open story <span>→</span>
                    </summary>
                    <p>{item.body}</p>
                  </details>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <p className="news-empty-inline">
            No older stories yet — check back after the next club update.
          </p>
        )}
      </section>
      <section className="news-ribbon">
        <div className="wrap">
          <span>Empire energy</span>
          <b>Good bowls, good company, good news.</b>
          <span>♢</span>
          <span>Est. 1910</span>
        </div>
      </section>
    </section>
  );
}
function displayNewsDate(value: string) {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? value
    : new Intl.DateTimeFormat("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      }).format(parsed);
}

function GalleryPage({ initialGallery }: { initialGallery: GalleryAlbum[] | null }) {
  const [albums, setAlbums] = useState<GalleryAlbum[] | null>(initialGallery);
  const [loadError, setLoadError] = useState("");
  const [selectedAlbumId,setSelectedAlbumId]=useState<number|null>(null);
  const selectedAlbum=albums?.find(album=>album.id===selectedAlbumId);
  const [selectedPhoto, setSelectedPhoto] = useState<{
    album: GalleryAlbum;
    photo: GalleryPhoto;
  } | null>(null);
  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/empire/gallery", { cache: "no-store" });
      if (!response.ok) throw new Error("Gallery request failed");
      const result = await response.json();
      setAlbums(result.albums ?? []);
      setLoadError("");
    } catch {
      setLoadError("The gallery could not be loaded right now.");
    }
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => void refresh(), 0);
    window.addEventListener(EMPIRE_DATA_UPDATED_EVENT, refresh);

  return () => {
      window.clearTimeout(timer);
      window.removeEventListener(EMPIRE_DATA_UPDATED_EVENT, refresh);
    };
  }, [refresh]);
  useEffect(()=>{
    if(!selectedPhoto)return;
    const previous=document.activeElement as HTMLElement|null;
    const close=document.querySelector<HTMLButtonElement>('.gallery-lightbox-close');close?.focus();
    const key=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();setSelectedPhoto(null)}if(event.key==='Tab'){event.preventDefault();close?.focus()}};
    document.addEventListener('keydown',key);const overflow=document.body.style.overflow;document.body.style.overflow='hidden';
    return()=>{document.removeEventListener('keydown',key);document.body.style.overflow=overflow;previous?.focus()};
  },[selectedPhoto]);
  return (
    <section className="gallery-page">
      <div className="wrap gallery-intro">
        <p className="eyebrow">Empire in pictures</p>
        <h1>Life on and around the green.</h1>
        <p className="lead">Match days, club occasions and the moments that make Empire our club.</p>
        {loadError && <p className="news-load-error">{loadError}</p>}
      </div>
      <div className="wrap gallery-album-list">
        {selectedAlbum ? <section className="opened-gallery-album"><button className="outline" type="button" onClick={()=>setSelectedAlbumId(null)}>← All albums</button><h2>{selectedAlbum.title}</h2>{selectedAlbum.eventDate && <p><time dateTime={selectedAlbum.eventDate}>{displayDate(selectedAlbum.eventDate)}</time></p>}{selectedAlbum.description&&<p>{selectedAlbum.description}</p>}<div className="gallery-photo-grid">{selectedAlbum.photos.map(photo=><button className="gallery-photo" key={photo.id} type="button" onClick={()=>setSelectedPhoto({album:selectedAlbum,photo})} aria-label={`Open ${photo.fileName} from ${selectedAlbum.title}`}><img src={photo.imageUrl} alt={`${selectedAlbum.title} – Empire Bowls Club`} loading="lazy" decoding="async"/></button>)}</div>{!selectedAlbum.photos.length&&<p>No photos in this album yet.</p>}</section> : albums?.length ? <div className="gallery-cover-grid">{albums.map(album=><button type="button" className="gallery-cover-card" key={album.id} onClick={()=>setSelectedAlbumId(album.id)} aria-label={`View ${album.title}, ${album.photos.length} photos`}>{album.photos[0]?<img src={album.photos[0].imageUrl} alt={`${album.title} – Empire Bowls Club`} loading="lazy" decoding="async"/>:<span className="gallery-cover-placeholder">Photos coming soon</span>}<span className="gallery-cover-copy"><b>{album.title}</b>{album.eventDate && <time dateTime={album.eventDate}>{displayDate(album.eventDate)}</time>}{album.description&&<span>{album.description}</span>}<small>{album.photos.length} {album.photos.length===1?'photo':'photos'} · View album →</small></span></button>)}</div> : albums!==null ? <div className="gallery-empty"><h2>The gallery is ready.</h2><p>Photos from the club will be shared here soon.</p></div> : !loadError?<p>Loading the gallery…</p>:null}
      </div>
      {selectedPhoto && (
        <div className="gallery-lightbox" role="dialog" aria-modal="true" aria-label={`${selectedPhoto.album.title} photo`} onClick={() => setSelectedPhoto(null)}>
          <button className="gallery-lightbox-close" type="button" onClick={() => setSelectedPhoto(null)} aria-label="Close photo">×</button>
          <img src={selectedPhoto.photo.imageUrl} alt={`${selectedPhoto.album.title} – Empire Bowls Club`} onClick={(event) => event.stopPropagation()} />
        </div>
      )}
    </section>
  );
}

function renderPage(
  page: Page,
  openPage: (page: Page) => void,
  openPortal: () => void,
  initialGallery: GalleryAlbum[] | null,
) {
  if (page === "Home")
    return <HomePage openPage={openPage} />;
  if (page === "About the Club") return <AboutPage />;
  if (page === "News") return <NewsPage />;
  if (page === "Gallery") return <GalleryPage initialGallery={initialGallery} />;
  if (page === "Sponsors") return <SponsorsPage />;
  if (page === "Fixtures") return <FixturesPage />;
  if (page === "Play bowls") return <PlayBowlsPage openPortal={openPortal} />;
  return <ContactPage />;
}
function HomePage({
  openPage,
}: {
  openPage: (page: Page) => void;
}) {
  return (
    <>
      <EmpireIntro />
      <section className="hero empire-hero">
        <div className="hero-copy">
          <p className="eyebrow">Established in 1910 · Greenhithe, Kent</p>
          <h1>
            Bowls with heart,
            <br />
            <em>for everyone.</em>
          </h1>
          <p>
            Empire is a welcoming mixed lawn bowls club where good competition,
            friendship and a beautiful green belong together.
          </p>
          <div className="button-row">
            <button className="primary" onClick={() => openPage("Play bowls")}>
              Come and try bowls
            </button>
            <button
              className="text-button hero-secondary"
              onClick={() => openPage("About the Club")}
            >
              Explore our story <span>→</span>
            </button>
          </div>
        </div>
      </section>
      <section className="quick-facts wrap single home-facts">
        <article>
          <strong>Established 1910</strong>
          <span>A proud Greenhithe sporting tradition</span>
        </article>
        <article>
          <strong>Greenhithe, Kent</strong>
          <span>A community club with a local heart</span>
        </article>
        <article>
          <strong>Six-rink green</strong>
          <span>Space for roll-ups, fixtures and events</span>
        </article>
        <article>
          <strong>April–September</strong>
          <span>Our outdoor playing season</span>
        </article>
        <article>
          <strong>New bowlers welcome</strong>
          <span>A friendly first step into the game</span>
        </article>
      </section>
      <section className="intro-grid wrap home-intro">
        <div>
          <p className="eyebrow">The Empire welcome</p>
          <h2>A club for the game — and the people who make it.</h2>
          <p>
            Whether you are looking for a new sport, returning after a break, or
            hoping to play competitive bowls, you will find a friendly
            introduction at Empire. Our mixed club welcomes adults of all
            experience levels.
          </p>
          <button
            className="outline"
            onClick={() => openPage("About the Club")}
          >
            Discover our club
          </button>
        </div>
        <div className="green-card club-green-card">
          <img
            className="club-green-image"
            src="/optimized/club/empire-players.webp"
            alt="Empire Bowls Club members gathered on the green"
            width={1200}
            height={900}
            loading="lazy"
            decoding="async"
          />
          <div className="club-green-copy">
            <p>
              “A warm welcome, a superb green, and a real sense of belonging.”
            </p>
            <span>Empire Bowls Club</span>
          </div>
        </div>
      </section>
      <section className="upcoming-section home-upcoming">
        <div className="wrap">
          <div className="section-heading">
            <div>
              <p className="eyebrow">On the green</p>
              <h2>Coming up at Empire</h2>
            </div>
            <button
              className="text-button"
              onClick={() => openPage("Fixtures")}
            >
              View fixtures <span>→</span>
            </button>
          </div>
          <div className="fixture-grid">
            {fixtureHighlights.length > 0 ? (
              fixtureHighlights.map((fixture) => (
                <article key={fixture.event}>
                  <span>{fixture.type}</span>
                  <b>{fixture.date}</b>
                  <h3>{fixture.event}</h3>
                  <button onClick={() => openPage("Fixtures")}>
                    Details <span>→</span>
                  </button>
                </article>
              ))
            ) : (
              <article className="fixture-empty-card">
                <span>Fixtures taking a winter break</span>
                <h3>{fixtureMessage}</h3>
                <button onClick={() => openPage("Fixtures")}>
                  Visit the fixtures page <span>→</span>
                </button>
              </article>
            )}
          </div>
        </div>
      </section>
      <SponsorStrip />
    </>
  );
}
function SponsorsPage() {
  const allSponsors = usePublishedSponsors();
  return (
    <section className="sponsors-page">
      <span className="peacock-tail-pattern peacock-tail-pattern-sponsors" aria-hidden="true" />
      <div className="wrap sponsors-intro">
        <div>
          <p className="eyebrow">Proudly supported</p>
          <h1>The businesses behind Empire.</h1>
          <p className="lead">
            Our sponsors help keep the green thriving. Please support the
            businesses that support our club.
          </p>
        </div>
        <div className="sponsors-intro-seal" aria-hidden="true">
          <img
            src="/optimized/empire-crest.webp"
            srcSet="/optimized/empire-crest-256.webp 256w, /optimized/empire-crest.webp 512w"
            alt=""
            width={512}
            height={512}
            sizes="180px"
            decoding="async"
          />
          <span>Community partners</span>
        </div>
      </div>
      <div className="wrap sponsor-grid">
        {allSponsors.map((sponsor) => {
          const logo = sponsor.logoUrl && (
            <img
              src={sponsor.logoUrl}
              srcSet={sponsor.logoUrl.startsWith("/optimized/sponsors/") ? `${sponsor.logoUrl.replace(".webp", "-640.webp")} 640w, ${sponsor.logoUrl} 1200w` : undefined}
              alt={`${sponsor.title} logo`}
              sizes="(max-width: 680px) 80vw, 360px"
              loading="lazy"
              decoding="async"
            />
          );
          return (
            <article className="sponsor-card" key={sponsor.id}>
              {logo && (sponsor.website ? (
                <a href={sponsor.website} target="_blank" rel="noopener noreferrer"
                  aria-label={`${sponsor.title} website (opens in a new tab)`}>
                  {logo}<span>Visit website <b>↗</b></span>
                </a>
              ) : <div className="sponsor-unlinked-logo">{logo}</div>)}
              <div className="sponsor-card-copy">
                <h2>{sponsor.title}</h2>
                <p>{sponsor.description}</p>
                {sponsor.website && (
                  <a className="sponsor-link" href={sponsor.website} target="_blank" rel="noopener noreferrer">
                    Visit website <span>↗</span>
                  </a>
                )}
              </div>
            </article>
          );
        })}
      </div>
      <div className="sponsors-thanks">
        <div className="wrap">
          <span>COMMUNITY PARTNERS</span>
          <b>Every sponsor makes a difference.</b>
          <i>Thank you for backing Empire.</i>
        </div>
      </div>
    </section>
  );
}
function AboutPage() {
  return (
    <section className="page wrap empire-about-page">
      <p className="eyebrow">About the club</p>
      <h1>A century of community on the green.</h1>
      <p className="lead">
        Explore the story and proud moments that make Empire Bowls Club
        what it is.
      </p>
      <div className="about-layout">
        <div className="accordion-list">
          <details name="empire-about" open>
            <summary>
              <span>01</span>
              <b>The Empire story</b>
              <i>+</i>
            </summary>
            <div className="heritage-story">
              <div className="heritage-hero-collage">
                <img
                  src="/optimized/club/empire-players.webp"
                  srcSet="/optimized/club/empire-players-768.webp 768w, /optimized/club/empire-players.webp 1200w"
                  alt="Empire Bowls Club members gathered on the green"
                  width={1200}
                  height={900}
                  sizes="(max-width: 680px) 90vw, 520px"
                  loading="lazy"
                  decoding="async"
                />
                <div>
                  <span>1910 · Greenhithe</span>
                  <strong>More than a century on the green.</strong>
                </div>
              </div>
              <div className="heritage-lead-grid">
                <div className="heritage-year-mark">
                  <strong>1910</strong>
                  <span>Where the story begins</span>
                </div>
                <div>
                  <p className="heritage-kicker">A Greenhithe story</p>
                  <blockquote>
                    “Long before Empire Bowls Club became the club we know
                    today, it began as part of a community built around one of
                    Greenhithe’s great industries.”
                  </blockquote>
                  <p>
                    Empire Bowls Club was founded in 1910 as the lawn bowls
                    section of the works social club connected with the large
                    paper mill at Greenhithe. At that time, the factory site
                    was known as the Ingress Abbey Paper Mill. The Empire name
                    came later: after Associated Newspapers acquired the
                    complex in 1919, it became known as Empire Paper Mills.
                    That later identity is the source of the club’s Empire
                    name.
                  </p>
                </div>
              </div>

              <h3>Born from a mill community</h3>
              <p>
                Paper production at the Greenhithe site had begun in 1908. The
                mill became one of the area’s significant employers, shaping
                everyday life as well as the skyline. Housing was created for
                workers, while the company provided gardens, recreation
                grounds and social facilities for its workforce.
              </p>
              <p>
                The bowling green formed part of that wider culture of
                recreation and community. Generations of local people had
                connections with the paper mill and its sporting facilities,
                helping the bowls club grow from a works section into a lasting
                part of Greenhithe life.
              </p>

              <div className="heritage-timeline" aria-label="Empire heritage timeline">
                <article className="heritage-event heritage-era-wood">
                  <time dateTime="1908">
                    <span className="era-bowl" aria-hidden="true" />
                    <span className="heritage-date">1908</span>
                  </time>
                  <div>
                    <h4>Paper production begins</h4>
                    <p>
                      The Greenhithe site begins producing paper and becomes an
                      increasingly important local employer.
                    </p>
                  </div>
                </article>
                <article className="heritage-event heritage-era-early">
                  <time dateTime="1910">
                    <span className="era-bowl" aria-hidden="true" />
                    <span className="heritage-date">1910</span>
                  </time>
                  <div>
                    <h4>The lawn bowls section is formed</h4>
                    <p>
                      People connected with the mill establish a lawn bowls
                      section within the works social club — the beginning of
                      the club we know today.
                    </p>
                  </div>
                </article>
                <article className="heritage-event heritage-era-painted">
                  <time dateTime="1919">
                    <span className="era-bowl" aria-hidden="true" />
                    <span className="heritage-date">1919</span>
                  </time>
                  <div>
                    <h4>The Empire name is adopted</h4>
                    <p>
                      Associated Newspapers acquires the complex and changes
                      its name to Empire Paper Mills. The Empire name is now
                      associated with the site; it was not the name used when
                      the bowls section began in 1910.
                    </p>
                  </div>
                </article>
                <article className="heritage-event heritage-era-midcentury">
                  <time dateTime="1952">
                    <span className="era-bowl" aria-hidden="true" />
                    <span className="heritage-date">1952</span>
                  </time>
                  <div>
                    <h4>A changing paper industry</h4>
                    <p>
                      Empire Paper Mills becomes part of the Reed Group, while
                      the sporting and social life around the green continues.
                    </p>
                  </div>
                </article>
                <article className="heritage-event heritage-era-late">
                  <time>
                    <span className="era-bowl" aria-hidden="true" />
                    <span className="heritage-date">Early 1990s</span>
                  </time>
                  <div>
                    <h4>The mill closes — but the bowls club survives</h4>
                    <p>
                      By the early 1990s, the great paper mill that had shaped
                      this part of Greenhithe was in decline and closure had
                      become inevitable. Historical sources differ slightly
                      between 1992 and 1993 for the final closure, so the
                      timeline uses the broader early-1990s wording. The
                      industry disappeared, but the club carried its community
                      tradition forward.
                    </p>
                  </div>
                </article>
                <article className="heritage-event heritage-era-early-modern">
                  <time dateTime="2005-04-25">
                    <span className="era-bowl" aria-hidden="true" />
                    <span className="heritage-date">2005</span>
                  </time>
                  <div>
                    <h4>Empire Bowls Club Limited</h4>
                    <p>
                      Empire Bowls Club Limited is incorporated on 25 April as
                      a company limited by guarantee. This is the incorporation
                      date of the present legal organisation — not the founding
                      date of the bowls club, which dates back to 1910.{" "}
                      <a
                        href="https://find-and-update.company-information.service.gov.uk/company/05434583"
                        target="_blank"
                        rel="noreferrer"
                      >
                        View the Companies House record ↗
                      </a>
                    </p>
                  </div>
                </article>
                <article className="heritage-event heritage-era-contemporary">
                  <time dateTime="2016">
                    <span className="era-bowl" aria-hidden="true" />
                    <span className="heritage-date">2016</span>
                  </time>
                  <div>
                    <h4>The sports ground changes around it</h4>
                    <p>
                      Dartford Borough Council documents still referred to the
                      area as the “Empire Paper Mills Sports Ground” during
                      plans for surrounding development. Much of the former
                      sports-ground land was redeveloped, particularly for
                      housing, while the bowling club remained.
                    </p>
                  </div>
                </article>
                <article className="heritage-event heritage-era-modern">
                  <time>
                    <span className="era-bowl" aria-hidden="true" />
                    <span className="heritage-date">Today</span>
                  </time>
                  <div>
                    <h4>The Empire story continues</h4>
                    <p>
                      More than 115 years after its beginnings, Empire Bowls
                      Club remains at Greenhithe and continues to take an active
                      part in Kent bowls.
                    </p>
                  </div>
                </article>
              </div>

              <div className="heritage-pullquote">
                <strong>The mill disappeared. The Empire remained.</strong>
                <span>
                  A works bowls section became an independent community club,
                  carrying a sporting tradition through industrial change and
                  generations of Greenhithe history.
                </span>
              </div>

              <div className="heritage-two-column">
                <section className="heritage-panel">
                  <p className="heritage-kicker">The old sports ground</p>
                  <h3>A green that stayed</h3>
                  <p>
                    The area around the club was historically known as the
                    Empire Paper Mills Sports Ground. When road names were being
                    considered for the surrounding development, Empire Bowls
                    Club suggested “Bowling Green Lane” — a nod to how long a
                    bowling club had existed at the location.
                  </p>
                  <p>
                    The eventual surrounding road names included Norton Lane,
                    Parkwood Hill and Peacock Close. There is no confirmed
                    evidence that Peacock Close explains the peacock in the
                    club’s identity, but the names remain part of the modern
                    landscape around the green.
                  </p>
                </section>
                <section className="heritage-panel heritage-panel-navy">
                  <p className="heritage-kicker">Empire today</p>
                  <h3>Still writing the story</h3>
                  <p>
                    Empire has survived industrial change, the closure of the
                    paper mill, redevelopment of the former sports ground and
                    more than a century of change in Greenhithe.
                  </p>
                  <p>
                    The surroundings may have changed, but bowls has been part
                    of this corner of Greenhithe since 1910. More than a century
                    later, the Empire story is still being written.
                  </p>
                </section>
              </div>

              <div className="heritage-archive">
                <div>
                  <p className="heritage-kicker">Historical photographs</p>
                  <h3>The world Empire came from</h3>
                  <p>
                    These contextual photographs come from established heritage
                    collections. They show the paper mill and the surrounding
                    Greenhithe setting in the period around the club’s early
                    years. They are not presented as photographs of Empire
                    Bowls Club itself. The club’s own archive photographs can
                    be added here later when they are available and verified.
                  </p>
                </div>
                <div className="heritage-photo-grid">
                  <figure className="heritage-photo-card">
                    <a
                      className="heritage-photo-link"
                      href="https://www.britainfromabove.org.uk/image/epw017657"
                      target="_blank"
                      rel="noreferrer"
                    >
                      <img
                        src="https://www.britainfromabove.org.uk/sites/all/libraries/aerofilms-images/public/580w/EPW/017/EPW017657.jpg"
                        alt="Aerial view of Empire Paper Mills and Ingress Abbey Wharf, Greenhithe, in 1927"
                        width={580}
                        height={480}
                        loading="lazy"
                        decoding="async"
                      />
                    </a>
                    <figcaption>
                      <b>Empire Paper Mills, Greenhithe · 1927</b>
                      <p>
                        The mill, wharf and surrounding landscape in the era
                        when the Empire identity was developing.{" "}
                        <a
                          href="https://www.britainfromabove.org.uk/image/epw017657"
                          target="_blank"
                          rel="noreferrer"
                        >
                          View the Britain from Above record ↗
                        </a>
                      </p>
                    </figcaption>
                  </figure>
                  <figure className="heritage-photo-card">
                    <a
                      className="heritage-photo-link"
                      href="https://www.britainfromabove.org.uk/en/image/EPW006257"
                      target="_blank"
                      rel="noreferrer"
                    >
                      <img
                        src="https://www.britainfromabove.org.uk/sites/all/libraries/aerofilms-images/public/580w/EPW/006/EPW006257.jpg"
                        alt="Aerial view of Ingress Abbey Wharf and Swanscombe Marshes, Greenhithe, in 1921"
                        width={580}
                        height={493}
                        loading="lazy"
                        decoding="async"
                      />
                    </a>
                    <figcaption>
                      <b>Ingress Abbey Wharf and the marshes · 1921</b>
                      <p>
                        The wider Greenhithe landscape during the first decade
                        of the bowls club’s story.{" "}
                        <a
                          href="https://www.britainfromabove.org.uk/en/image/EPW006257"
                          target="_blank"
                          rel="noreferrer"
                        >
                          View the Britain from Above record ↗
                        </a>
                      </p>
                    </figcaption>
                  </figure>
                  <figure className="heritage-photo-card">
                    <a
                      className="heritage-photo-link"
                      href="https://www.britainfromabove.org.uk/en/image/EPW017656"
                      target="_blank"
                      rel="noreferrer"
                    >
                      <img
                        src="https://www.britainfromabove.org.uk/sites/all/libraries/aerofilms-images/public/580w/EPW/017/EPW017656.jpg"
                        alt="Aerial view of Empire Paper Mills and Ingress Abbey Wharf, Greenhithe, in 1927"
                        width={580}
                        height={482}
                        loading="lazy"
                        decoding="async"
                      />
                    </a>
                    <figcaption>
                      <b>Empire Paper Mills and the wharf · 1927</b>
                      <p>
                        A second archival view of the mill and wharf during the
                        paper-mill era.{" "}
                        <a
                          href="https://www.britainfromabove.org.uk/en/image/EPW017656"
                          target="_blank"
                          rel="noreferrer"
                        >
                          View the Britain from Above record ↗
                        </a>
                      </p>
                    </figcaption>
                  </figure>
                </div>
                <p className="heritage-source-note">
                  Historical reference:{" "}
                  <a
                    href="https://heritage.kent.gov.uk/Monument/MWX17331/"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Kent Historic Environment Record
                  </a>
                  . Company details:{" "}
                  <a
                    href="https://find-and-update.company-information.service.gov.uk/company/05434583"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Companies House
                  </a>
                  .
                </p>
              </div>
            </div>
          </details>

          <details name="empire-about">
            <summary>
              <span>02</span>
              <b>Achievements</b>
              <i>+</i>
            </summary>
            <div className="achievement-record">
              <p className="achievement-intro">
                Empire’s recent record reaches from local district titles to
                Kent County finals and the Bowls England national stage. These
                highlights combine the club’s published achievement archive
                with county and national competition records, and are shown by
                season so the successes of Empire bowlers are easy to follow.
              </p>

              <section className="achievement-year">
                <div className="achievement-year-head">
                  <span>2026</span>
                  <div>
                    <p className="achievement-kicker">County & national highlights</p>
                    <h3>Empire on the biggest stages</h3>
                  </div>
                </div>
                <ul className="achievement-list">
                  <li>
                    <strong>Kent County Ladies Singles — champion:</strong> Jan
                    Munday defeated Emily Ferguson 21–10 in the county final.
                  </li>
                  <li>
                    <strong>Kent County Ladies Pairs — champions:</strong> Nicky
                    Gausby & Gill Searing defeated Emily Ferguson & Paige Dennis
                    16–14.
                  </li>
                  <li>
                    <strong>Bowls England National Championships:</strong> Jan
                    Munday reached the Women’s Singles National Finals at Royal
                    Leamington Spa, while Nicky Gausby & Gill Searing reached the
                    Women’s Pairs National Finals after winning their Kent title.
                  </li>
                  <li>
                    <strong>All-England Champion of Champions:</strong> Max
                    Fisher reached the national last 16, defeating Alan Morton
                    of Lenham in the last-32 stage.
                  </li>
                </ul>
              </section>

              <section className="achievement-year">
                <div className="achievement-year-head">
                  <span>2025</span>
                  <div>
                    <p className="achievement-kicker">Kent & district success</p>
                    <h3>A season of titles across the region</h3>
                  </div>
                </div>
                <ul className="achievement-list">
                  <li>
                    <strong>Kent County Cox Cup — finalists:</strong> Empire’s
                    ten-player side reached the county final. Jan Munday was a
                    Ladies Singles semi-finalist and Ann Norris a Maude Woods
                    semi-finalist.
                  </li>
                  <li>
                    <strong>Dartford & District champions:</strong> Terry
                    Whiteman, Max Fisher, Richard Gausby & Gary Carpenter won the
                    Men’s Fours; Bruce Woodington & Max Fisher won the Men’s
                    Pairs; Jan Munday won the Ladies Champion of Champions; and
                    Gill Searing & Bruce Woodington won the Mixed Pairs.
                  </li>
                  <li>
                    <strong>Gravesend & District champions:</strong> Terry
                    Whiteman, Sam Turner, Gary Carpenter & Richard Gausby won the
                    Men’s Fours, with Max Fisher also reaching the Men’s Singles
                    and Champion of Champions finals.
                  </li>
                  <li>
                    <strong>North Kent champions:</strong> Bruce Woodington & Max
                    Fisher won the Men’s Pairs; Sam Turner, Richard Gausby & Gary
                    Carpenter won the Men’s Triples; and Sam Turner, Colin
                    Quinton, Gary Carpenter & Richard Gausby won the Men’s Fours.
                  </li>
                  <li>
                    <strong>Bexley Borough Men’s Singles — champion:</strong>{" "}
                    Richard Gausby.
                  </li>
                </ul>
              </section>

              <section className="achievement-year">
                <div className="achievement-year-head">
                  <span>2024</span>
                  <div>
                    <p className="achievement-kicker">District champions</p>
                    <h3>Winning combinations in every section</h3>
                  </div>
                </div>
                <ul className="achievement-list">
                  <li>
                    <strong>Dartford & District:</strong> Bruce Woodington won
                    the Men’s Singles; Ray Norris, Terry Whiteman & Bruce
                    Woodington won the Secretary’s Triples; and Max Fisher was a
                    Men’s Champion of Champions finalist.
                  </li>
                  <li>
                    <strong>Gravesend & District:</strong> Aggie Woodington & Max
                    Fisher won the Mixed Pairs; Max Fisher, Gary Carpenter & Bruce
                    Woodington won the Men’s Triples; Eileen McKinnon, Aggie
                    Woodington & Jan Munday won the Ladies Triples; and Max
                    Fisher, Sam Turner, Gary Carpenter & Bruce Woodington won the
                    Men’s Fours.
                  </li>
                  <li>
                    <strong>Bexley Borough Men’s Pairs — champions:</strong> Bruce
                    Woodington & Max Fisher.
                  </li>
                </ul>
              </section>

              <section className="achievement-year">
                <div className="achievement-year-head">
                  <span>2022</span>
                  <div>
                    <p className="achievement-kicker">National, county & district success</p>
                    <h3>A landmark year for Empire</h3>
                  </div>
                </div>
                <ul className="achievement-list">
                  <li>
                    <strong>Bowls England Family Pairs — area champions:</strong>{" "}
                    Aggie & Bruce Woodington. Aggie Woodington was also a Ladies
                    Champion of Champions area finalist, while Jan Munday was a
                    Ladies Senior Singles area finalist.
                  </li>
                  <li>
                    <strong>Kent County:</strong> Aggie Woodington reached the
                    Ladies Two Bowl Singles semi-final; Max Fisher reached the
                    Men’s Singles quarter-final; and Martin Groombridge & Gary
                    Carpenter reached the Men’s Pairs quarter-final.
                  </li>
                  <li>
                    <strong>Dartford & District champions:</strong> Myrtle
                    Saunders, Aggie Woodington & Jan Munday won the Ladies
                    Triples, while Jan Munday, Dave Munday & Gary Carpenter won
                    the Secretary’s Triples.
                  </li>
                  <li>
                    <strong>Gravesend & District:</strong> Bruce Woodington won
                    the Champion of Champions; and Jan Munday, Dave Munday & Gary
                    Carpenter won the Secretary’s Triples.
                  </li>
                  <li>
                    <strong>Bexley Borough champions:</strong> Bruce Woodington
                    won the Men’s Singles, while Max Fisher, Gary Carpenter &
                    Bruce Woodington won the Men’s Triples.
                  </li>
                  <li>
                    <strong>Team competitions:</strong> Empire reached the
                    divisional final of the Cox Cup and the final of the RACS
                    Knockout Cup.
                  </li>
                </ul>
              </section>

              <p className="achievement-sources">
                <strong>Competition records checked:</strong>{" "}
                <a
                  href="https://www.empirebowlsclub.co.uk/community/empire-bowls-club-14829/2022-club-achievements/"
                  target="_blank"
                  rel="noreferrer"
                >
                  Empire’s published achievement archive
                </a>
                ,{" "}
                <a
                  href="https://www.empirebowlsclub.co.uk/community/empire-bowls-club-14829/2024-club-achievements/"
                  target="_blank"
                  rel="noreferrer"
                >
                  2024 club record
                </a>
                ,{" "}
                <a
                  href="https://www.empirebowlsclub.co.uk/community/empire-bowls-club-14829/2025-club-achievements/"
                  target="_blank"
                  rel="noreferrer"
                >
                  2025 club record
                </a>
                ,{" "}
                <a
                  href="https://www.kcwba.org.uk/index.php/results"
                  target="_blank"
                  rel="noreferrer"
                >
                  Kent County Women’s Bowling Association results
                </a>
                ,{" "}
                <a
                  href="https://www.bowlsenglandcomps.com/competition/fixture/450"
                  target="_blank"
                  rel="noreferrer"
                >
                  Bowls England Women’s Singles finals
                </a>
                , and{" "}
                <a
                  href="https://www.bowlsenglandcomps.com/competition/fixture/451"
                  target="_blank"
                  rel="noreferrer"
                >
                  Women’s Pairs finals
                </a>
                . The Max Fisher national result is recorded by{" "}
                <a
                  href="https://www.lenhambowlingclub.org.uk/Nationals.html"
                  target="_blank"
                  rel="noreferrer"
                >
                  Lenham Bowling Club’s 2026 national competition record
                </a>
                .
              </p>
            </div>
          </details>
          <details name="empire-about"><summary><span>03</span><b>Club champions</b><i>+</i></summary><ClubChampions /></details>
        </div>

      </div>
    </section>
  );
}
function FixturesPage() {
  const [fixtures, setFixtures] = useState<Fixture[]>([]);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    void fetch("/api/empire/fixtures")
      .then((response) => (response.ok ? response.json() : { fixtures: [] }))
      .then((result) => setFixtures(result.fixtures ?? []))
      .finally(() => setLoaded(true));
  }, []);
  return (
    <section className="page wrap">
      <p className="eyebrow">Fixtures & results</p>
      <h1>Good bowls. Good company.</h1>
      <p className="lead">
        Club sessions, friendlies and competitions are all part of the Empire
        calendar.
      </p>
      {fixtures.length > 0 ? (
        <div className="fixture-list">
          {fixtures.map((fixture) => (
            <article key={fixture.id}>
              <div>
                <span>{fixture.competition}</span>
                <b>{displayDate(fixture.date)} · {fixture.time}</b>
              </div>
              <h2>Empire v {fixture.opponent}</h2>
              <p>
                {fixture.rinkCount} {fixture.rinkCount === 1 ? "rink" : "rinks"} reserved · Please check the members area and club noticeboard for team details and any late changes.
              </p>
              {fixture.result && <p className="fixture-result"><b>Result:</b> {fixture.result}</p>}
            </article>
          ))}
        </div>
      ) : (
        <div className="fixture-empty" role="status">
          <span>{loaded ? "Seasonal update" : "Loading fixtures"}</span>
          <h2>{loaded ? "No fixtures have been published yet." : "Checking the fixture list…"}</h2>
          <p>{loaded ? fixtureMessage : ""}</p>
        </div>
      )}
      <div className="notice-banner">
        <b>Keep an eye out</b>
        <p>
          When the new season is announced, the full schedule will appear here
          first, with team sheets and availability in the members area.
        </p>
      </div>
    </section>
  );
}
function PlayBowlsPage({ openPortal }: { openPortal: () => void }) {
  const [sent, setSent] = useState(false);
  const submitEnquiry = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    openEmpireEnquiry(new FormData(event.currentTarget));
    setSent(true);
  };
  return (
    <section className="play-page">
      <section className="play-hero">
        <img
          className="play-hero-image"
          src="/optimized/club/empire-bowl-action.webp"
          srcSet="/optimized/club/empire-bowl-action-768.webp 768w, /optimized/club/empire-bowl-action.webp 1200w"
          alt="An Empire Bowls Club member delivering a bowl during a match"
          width={1200}
          height={794}
          sizes="100vw"
          fetchPriority="high"
          decoding="async"
        />
        <div className="wrap">
          <p className="eyebrow">Play bowls at Empire</p>
          <h1>
            A great game.
            <br />
            <em>A better welcome.</em>
          </h1>
          <p>
            Step onto one of Kent’s friendliest greens. You do not need
            experience, equipment or anyone to come with — just a little
            curiosity.
          </p>
        </div>
      </section>
      <section className="wrap play-content">
        <div className="play-intro">
          <div>
            <p className="eyebrow">Why try bowls?</p>
            <h2>
              Fresh air, friendly faces and a game you can enjoy for life.
            </h2>
          </div>
          <p>
            Bowls is easy to pick up, but full of rewarding challenges as your
            confidence grows. At Empire, new players can learn at their own pace
            and decide how much they want to get involved.
          </p>
        </div>
        <div className="benefit-grid">
          <article>
            <b>01</b>
            <h3>Beginner friendly</h3>
            <p>
              We will explain the basics, lend you what you need and give you
              time to settle in.
            </p>
          </article>
          <article>
            <b>02</b>
            <h3>Play your way</h3>
            <p>
              Enjoy a relaxed roll-up, our practice sessions, social events or
              competitive fixtures.
            </p>
          </article>
          <article>
            <b>03</b>
            <h3>Part of the club</h3>
            <p>
              Meet people, enjoy the social side and become part of a welcoming
              mixed club.
            </p>
          </article>
        </div>
        <figure className="play-action-feature">
          <img
            src="/optimized/club/empire-bowl-action-crowd.webp"
            srcSet="/optimized/club/empire-bowl-action-crowd-768.webp 768w, /optimized/club/empire-bowl-action-crowd.webp 1200w"
            alt="An Empire Bowls Club player sending a bowl down the green, with fellow members watching"
            width={1200}
            height={794}
            sizes="(max-width: 680px) 90vw, 1180px"
            loading="lazy"
            decoding="async"
          />
          <figcaption>
            <span>Empire in action</span>
            <strong>There is always someone nearby to help you find your line.</strong>
          </figcaption>
        </figure>
        <div className="first-visit">
          <div>
            <p className="eyebrow">Your first session</p>
            <h2>Simple from the moment you arrive.</h2>
            <ol>
              <li>
                <b>Say hello</b>
                <span>We will arrange a convenient, relaxed visit.</span>
              </li>
              <li>
                <b>Have a go</b>
                <span>Try a few bowls with a friendly member beside you.</span>
              </li>
              <li>
                <b>Discover the game</b>
                <span>
                  Learn the mat, delivery and basics at your own pace.
                </span>
              </li>
            </ol>
          </div>
          <aside>
            <p className="eyebrow">Membership</p>
            <h3>Join the Empire family</h3>
            <p>
              <b>Full membership</b>
              <br />
              £90 per year
            </p>
            <p>
              <b>Social membership</b>
              <br />
              £25 per year
            </p>
          </aside>
        </div>
        <div className="enquiry-section">
          <div>
            <p className="eyebrow">Ready when you are</p>
            <h2>Come and try it for yourself.</h2>
            <p>
              Send a short message and the club secretary will get back to you
              to arrange a friendly introduction.
            </p>
            <a className="email-link" href={`mailto:${EMPIRE_CONTACT_EMAIL}`}>
              {EMPIRE_CONTACT_EMAIL}
            </a>
          </div>
          <form onSubmit={submitEnquiry} data-usage-goal="email-handoff" data-usage-ignore="true">
            <label>
              Name
              <input required name="name" />
            </label>
            <label>
              Email
              <input required name="email" type="email" />
            </label>
            <label>
              Phone
              <input name="phone" type="tel" />
            </label>
            <label>
              What would you like to know?
              <textarea
                name="message"
                required
                placeholder="I would like to arrange a first visit…"
              />
            </label>
            <button className="primary" type="submit">Send Enquiry</button>
            <small className="enquiry-help">This will open your email app with your enquiry ready to send.</small>
            {sent && (
              <Status message="Your email app should now be ready to send the enquiry." />
            )}
          </form>
        </div>
        <div className="member-prompt">
          <div>
            <p className="eyebrow">Already a member?</p>
            <h2>Book one of our six rinks online.</h2>
            <p>
              Use the members area to see availability, book a rink, find team
              sheets and view club documents.
            </p>
          </div>
          <button className="primary" onClick={openPortal}>
            Open members area
          </button>
        </div>
      </section>
    </section>
  );
}
function ContactPage() {
  const [committeeMembers,setCommitteeMembers]=useState<CommitteeMember[]>([]);
  const [committeeLoading,setCommitteeLoading]=useState(true);
  const [committeeError,setCommitteeError]=useState('');
  useEffect(()=>{
    let active=true;
    const load=async()=>{try{
      const response=await fetch('/api/empire/committee',{cache:'no-store'});
      if(!response.ok)throw new Error('Could not load the committee.');
      const data=await response.json();
      if(active){setCommitteeMembers(data.members??[]);setCommitteeError('')}
    }catch{if(active)setCommitteeError('The committee list is temporarily unavailable. Please contact the club secretary.')}
    finally{if(active)setCommitteeLoading(false)}};
    void load();window.addEventListener(EMPIRE_DATA_UPDATED_EVENT,load);window.addEventListener('focus',load);
    return()=>{active=false;window.removeEventListener(EMPIRE_DATA_UPDATED_EVENT,load);window.removeEventListener('focus',load)};
  },[]);

  const [sent, setSent] = useState(false);
  const submitContact = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    for (const name of ["name", "subject", "message"]) {
      if (String(data.get(name) ?? "").trim()) continue;
      const field = form.elements.namedItem(name);
      if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
        field.setCustomValidity("Enter a value for this field.");
        field.reportValidity();
      }
      return;
    }
    openEmpireEnquiry(data);
    form.reset();
    setSent(true);
  };
  return (
    <section className="page wrap">
      <p className="eyebrow">Contact & visit</p>
      <h1>Come and see the green.</h1>
      <div className="contact-grid">
        <div className="contact-details">
          <h2>Empire Bowls Club</h2>
          <p>
            Norton Lane (off Knockhall Road)
            <br />
            Greenhithe
            <br />
            Kent
            <br />
            DA9 9XY
          </p>
          <p>
            Car park access is via Parkhill Road, entered at the side of 25
            Knockhall Road. Then turn right into Norton Lane.
          </p>
          <div className="contact-cards">
            <a href="tel:07872111577">
              <span>Phone</span>
              <b>Club secretary</b>
              <small>07872 111577</small>
            </a>
            <a href={`mailto:${EMPIRE_CONTACT_EMAIL}`}>
              <span>Email</span>
              <b>Club secretary</b>
              <small>{EMPIRE_CONTACT_EMAIL}</small>
            </a>
          </div>
        </div>
        <form className="contact-form" onSubmit={submitContact} onInput={(event) => {
          if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
            event.target.setCustomValidity("");
          }
        }} data-usage-goal="email-handoff" data-usage-ignore="true">
          <p className="eyebrow">Send an enquiry</p>
          <h2>Talk to the club.</h2>
          <p className="form-intro">
            Complete the form and your email app will open with the enquiry
            ready to send to the club secretary.
          </p>
          <label>
            Name
            <input name="name" required maxLength={120} />
          </label>
          <label>
            Email
            <input name="email" type="email" required maxLength={160} />
          </label>
          <label>
            Phone <span>(optional)</span>
            <input name="phone" type="tel" maxLength={40} />
          </label>
          <label>
            Subject
            <input name="subject" required maxLength={160} />
          </label>
          <label>
            How can we help?
            <textarea
              name="message"
              required
              maxLength={2000}
              placeholder="Ask about visiting, membership or club sessions…"
            />
          </label>
          <button className="primary" type="submit">
            Send Enquiry
          </button>
          <small className="enquiry-help">This will open your email app with your enquiry ready to send.</small>
          {sent && (
            <Status message="Your email app should now be ready to send the enquiry." />
          )}
        </form>
      </div>
      <div className="contact-map">
        <div className="contact-map-heading">
          <div>
            <p className="eyebrow">Find the green</p>
            <h2>Plan your visit to Norton Lane.</h2>
          </div>
          <a
            className="map-link"
            href="https://www.google.com/maps/search/?api=1&query=Empire+Bowls+Club+Norton+Lane+Greenhithe+DA9+9XY"
            target="_blank"
            rel="noreferrer"
          >
            Open in Google Maps <span>↗</span>
          </a>
        </div>
        <div className="map-frame">
          <iframe
            title="Map showing Empire Bowls Club in Greenhithe"
            src="https://www.google.com/maps?q=Empire%20Bowls%20Club%20Norton%20Lane%20Greenhithe%20DA9%209XY&output=embed"
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
          />
        </div>
        <p className="map-note">
          Car park access is via Parkhill Road, entered at the side of 25
          Knockhall Road. Turn right into Norton Lane.
        </p>
      </div>
      <section className="contact-committee" aria-labelledby="contact-committee-heading">
        <p className="eyebrow">The people of Empire</p>
        <h2 id="contact-committee-heading">Club committee</h2>
        <p>Meet the volunteers who help run Empire Bowls Club.</p>
        {committeeLoading?<p role="status">Loading the committee…</p>:committeeError?<p role="status">{committeeError}</p>:committeeMembers.length?<div className="contact-committee-grid">{committeeMembers.map(member=><article key={member.id}><h3>{member.role}</h3><p>{member.name}</p>{member.phone&&<a href={`tel:${member.phone.replaceAll(' ','')}`}>{member.phone}</a>}</article>)}</div>:<p>The committee list will be published here soon.</p>}
      </section>
    </section>
  );
}

function Portal({
  access,
  password,
  setAccess,
  setPassword,
}: {
  access: Access | null;
  password: string;
  setAccess: (value: Access | null) => void;
  setPassword: (value: string) => void;
}) {
  const [sections,setSections]=useState<AdminSection[]>([]);
  const [delegateView,setDelegateView]=useState(false);
  const [delegated,setDelegated]=useState(false);
  useEffect(()=>{if(access!=="member"){setDelegateView(false);setDelegated(false);setSections([]);return;}void fetch('/api/empire/admin-access',{cache:'no-store'}).then(r=>r.json()).then(data=>{setDelegated(!!data.delegated);setDelegateView(!!data.delegated);setSections(data.sections||[])}).catch(()=>{setDelegated(false);setSections([])})},[access]);
  const [loginError, setLoginError] = useState("");
  const [loggingIn, setLoggingIn] = useState(false);
  const login = async (kind: Access, supplied: string, firstName = "", adminMember=false) => {
    setLoggingIn(true);
    setLoginError("");
    try {
      const response = await fetch("/api/empire/auth", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          kind === "member"
            ? { access: kind, firstName, code: supplied, adminMember }
            : { access: kind, password: supplied },
        ),
      });
      const result = await response.json();
      if (!response.ok) {
        setLoginError(result.error || "We could not sign you in. Please try again.");
        return;
      }
      setPassword("");
      setSections(result.sections||[]);
      setDelegated(adminMember);
      setDelegateView(adminMember);
      setAccess(kind);
    } catch {
      setLoginError("We could not sign you in. Please check your connection and try again.");
    } finally {
      setLoggingIn(false);
    }
  };
  const leave = () => {
    void fetch("/api/empire/auth", { method: "DELETE" });
    setPassword("");
    setAccess(null);
  };
  if (access === "member") return <>{delegated&&sections.length>0&&<div className="portal-shell" style={{paddingBlock:"16px",minHeight:0}}><button className="outline" onClick={()=>setDelegateView(value=>!value)}>{delegateView?"Back to Members Zone":"Volunteer admin tools"}</button></div>}{delegated&&delegateView&&sections.length>0?<AdminZone password={password} onLeave={leave} sections={sections}/>:<MemberZone password={password} onLeave={leave}/>}</>;
  if (access === "admin")
    return <AdminZone password={password} onLeave={leave} />;
  return (
    <main className="portal-shell">
      <section className="portal-intro">
        <p className="eyebrow">Empire online</p>
        <h1>Club access, made simple.</h1>
        <p>
          Members can book a rink, check the latest club information and find
          match availability sheets using the first name and four-digit code
          issued to them by the club. Committee members can securely manage
          these updates in the admin area.
        </p>
      </section>
      <section className="login-grid">
        <MemberLoginCard
          title="Members Zone"
          description="Book a rink, see club information and view the member directory."
          busy={loggingIn}
          onLogin={(firstName, code) => login("member", code, firstName)}
        />
        <div className="admin-login-options">
        <LoginCard
          title="Admin Zone"
          description="Add members and publish team sheets, club documents and player-request forms."
          busy={loggingIn}
          onLogin={(value) => login("admin", value)}
        />
          <MemberLoginCard title="Volunteer admin" description="Use your member details here if the main administrator has granted you admin access. Only your assigned sections will open." busy={loggingIn} onLogin={(firstName,code)=>login("member",code,firstName,true)} />
        </div>
      </section>
      {loginError && <Status type="error" message={loginError} />}
    </main>
  );
}
function MemberLoginCard({
  title,
  description,
  busy,
  onLogin,
}: {
  title: string;
  description: string;
  busy: boolean;
  onLogin: (firstName: string, code: string) => void | Promise<void>;
}) {
  const [firstName, setFirstName] = useState("");
  const [code, setCode] = useState("");
  return (
    <form
      className="login-card"
      onSubmit={(event) => {
        event.preventDefault();
        void onLogin(firstName.trim(), code);
      }}
    >
      <p className="eyebrow">Private area</p>
      <h2>{title}</h2>
      <p>{description}</p>
      <label>
        First name
        <input
          value={firstName}
          onChange={(event) => setFirstName(event.target.value)}
          type="text"
          autoComplete="given-name"
          maxLength={120}
          required
          disabled={busy}
        />
      </label>
      <label>
        Four-digit member code
        <input
          value={code}
          onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 4))}
          type="password"
          inputMode="numeric"
          pattern="[0-9]{4}"
          autoComplete="one-time-code"
          maxLength={4}
          required
          disabled={busy}
        />
      </label>
      <button className="primary" disabled={busy}>
        {busy ? "Checking access…" : `Enter ${title}`}
      </button>
    </form>
  );
}
function LoginCard({
  title,
  description,
  busy,
  onLogin,
}: {
  title: string;
  description: string;
  busy: boolean;
  onLogin: (value: string) => void | Promise<void>;
}) {
  const [value, setValue] = useState("");
  return (
    <form
      className="login-card"
      onSubmit={(event) => {
        event.preventDefault();
        void onLogin(value);
      }}
    >
      <p className="eyebrow">Private area</p>
      <h2>{title}</h2>
      <p>{description}</p>
      <label>
        Admin password
        <input
          value={value}
          onChange={(event) => setValue(event.target.value)}
          type="password"
          required
          autoComplete="current-password"
          disabled={busy}
        />
      </label>
      <button className="primary" disabled={busy}>{busy ? "Checking access…" : `Enter ${title}`}</button>
    </form>
  );
}

function MemberZone({
  password,
  onLeave,
}: {
  password: string;
  onLeave: () => void;
}) {
  const [date, setDate] = useState(today());
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [members, setMembers] = useState<MemberContact[]>([]);
  const [playerMembers, setPlayerMembers] = useState<PlayerMember[]>([]);
  const [playing, setPlaying] = useState(false);
  const [files, setFiles] = useState<ClubFile[]>([]);
  const [teamSheets, setTeamSheets] = useState<TeamSheet[]>([]);
  const [selected, setSelected] = useState<{
    rink: number;
    slots: string[];
  } | null>(null);
  const [identity,setIdentity]=useState<{id:number;name:string}|null>(null);
  const [alerts,setAlerts]=useState<{id:number;opponent:string;competition:string;date:string;role:string;startTime?:string;venue?:string}[]>([]);
  const [bookingType, setBookingType] = useState("Roll Up");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const tabs = [
    { id: "bookings", panel: "bookings", label: "Rink Booking", playing: true },
    { id: "directory", panel: "directory", label: "Members directory" },
    { id: "competitions", panel: "competitions", label: "Competitions", playing: true },
    { id: "players", panel: "player-requests", label: "Sign Up", playing: true },
    { id: "unavailability", panel: "unavailability", label: "My Unavailability", playing: true },
    { id: "team", panel: "team-sheets", label: "Team Sheets", playing: true },
    { id: "documents", panel: "documents", label: "Documents" },
    { id: "updates", panel: "updates", label: "Updates" },
  ] as const;
  const availableTabs = tabs.filter((tab) => !("playing" in tab) || playing);
  const [selectedTab, setMemberTab] = useState<(typeof tabs)[number]["id"] | null>(null);
  const memberTab = availableTabs.find((tab) => tab.id === selectedTab)?.id ?? availableTabs[0].id;
  const [directorySearch, setDirectorySearch] = useState("");
  const headers = useMemo(() => apiHeaders("member", password), [password]);
  const refresh = useCallback(async () => {
    try {
      const data=await loadMemberHome(date,headers);
      setIdentity(data.member);setAlerts(data.alerts);
      setPlaying("playing" in data ? data.playing === true : true);
      setPlayerMembers("playerMembers" in data && Array.isArray(data.playerMembers) ? data.playerMembers : []);
      setBookings(data.bookings);setMembers(data.members);setFiles(data.files);setTeamSheets(data.sheets);
      setError("");
    } catch {
      setPlaying(false);
      setIdentity(null);
      setAlerts([]);
      setMembers([]);
      setPlayerMembers([]);
      setFiles([]);
      setTeamSheets([]);
      setError("We could not refresh the members area. Please try again.");
    }
  }, [date, headers]);
  useEffect(() => {
    const handleUpdate = () => void refresh();
    const timer = window.setTimeout(handleUpdate, 0);
    let midnightTimer:number;
    const scheduleMidnight=()=>{midnightTimer=window.setTimeout(()=>{setAlerts(current=>current.filter(alert=>alert.date>=clubToday()));scheduleMidnight()},millisecondsUntilNextClubDay()+5)};
    scheduleMidnight();
    window.addEventListener(EMPIRE_DATA_UPDATED_EVENT, handleUpdate);
    window.addEventListener("focus", handleUpdate);
    const poll=window.setInterval(handleUpdate,60000);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(midnightTimer);
      window.clearInterval(poll);
      window.removeEventListener(EMPIRE_DATA_UPDATED_EVENT, handleUpdate);
      window.removeEventListener("focus", handleUpdate);
    };
  }, [refresh]);
  const submitBooking = async (event: FormEvent) => {
    event.preventDefault();
    if (!selected) return;
    setNotice("");
    setError("");
    try {
      const response = await fetch("/api/empire/bookings", {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({
          bookingDate: date,
          rinkNumber: selected.rink,
          timeSlots: selected.slots,
          bookingType,

        }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error || "We could not save that booking.");
        return;
      }
      setNotice(
        `Rink ${selected.rink} is booked for ${selected.slots.join(", ")} on ${displayDate(date)}.`,
      );
      setSelected(null);

      setBookingType("Roll Up");
      void refresh();
    } catch {
      setError("We could not save that booking. Please try again.");
    }
  };
  const removeBooking = async (booking: Booking) => {
    if (!window.confirm(`Remove ${booking.bookingName} from this rink?`))
      return;
    setNotice("");
    setError("");
    try {
      const response = await fetch("/api/empire/bookings", {
        method: "DELETE",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ id: booking.id }),
      });
      if (!response.ok) {
        setError("We could not remove that booking.");
        return;
      }
      setNotice("The rink booking has been removed.");
      void refresh();
    } catch {
      setError("We could not remove that booking. Please try again.");
    }
  };
  const bookingFor = (rink: number, slot: string) =>
    bookings.find(
      (booking) => booking.rinkNumber === rink && booking.timeSlot === slot,
    );
  const visibleMembers = members.filter((member) => matchesDirectorySearch(member,directorySearch));
  const group = (category: ClubFile["category"]) =>
    files.filter((file) => file.category === category);
  return (
    <main className="portal-shell zone-shell">
      <div className="zone-head">
        <div>
          <p className="eyebrow">Members Zone</p>
          <h1>{identity ? `Hello ${identity.name}.` : "Welcome to the club."}</h1>
          <p>
            {playing ? "Book a rink, check team selections and find key club information." : "Find club updates, documents and member contacts."}
          </p>
        </div>
        <button className="outline" type="button" onClick={onLeave}>
          Leave area
        </button>
      </div>
      {playing&&!!alerts.length&&<section className="member-selection-alerts" aria-label="Your match selections">{alerts.filter(alert=>alert.date>=clubToday()).map(alert=><div key={alert.id}><b>{alert.role==='reserve'?'You are a reserve':'You have been selected'} for Empire v {alert.opponent}</b><span>{displayDate(alert.date)} · {alert.competition}{alert.startTime ? ` · ${alert.startTime}` : ''}{alert.venue ? ` · ${alert.venue}` : ''}</span><button type="button" className="outline" onClick={()=>setMemberTab('team')}>View team sheets</button></div>)}</section>}
      <div
        className="member-area-tabs"
        role="tablist"
        aria-label="Members area sections"
      >
        {availableTabs.map((tab) => (
          <button key={tab.id} className={memberTab === tab.id ? "active" : ""} type="button" role="tab"
            aria-selected={memberTab === tab.id} aria-controls={`member-${tab.panel}`} onClick={() => setMemberTab(tab.id)}>
            {tab.label}
          </button>
        ))}
      </div>
      {error && memberTab !== "bookings" && <Status type="error" message={error} />}
      {memberTab === "bookings" && <section className="booking-panel" id="member-bookings" role="tabpanel">
        <div className="booking-head">
          <div>
            <p className="eyebrow">Six-rink booking</p>
            <h2>Choose a free rink and session.</h2>
          </div>
          <label>
            Date
            <input
              type="date"
              min={today()}
              value={date}
              onChange={(event) => { setDate(event.target.value); setSelected(null); }}
            />
          </label>
        </div>
        <p className="booking-date">
          Availability for <b>{displayDate(date)}</b>. You can remove your own bookings; older bookings and fixture rinks are managed by an administrator. Friday green maintenance is protected.
        </p>
        <div className="booking-scroll">
          <table>
            <thead>
              <tr>
                <th>Time</th>
                {[1, 2, 3, 4, 5, 6].map((rink) => (
                  <th key={rink}>Rink {rink}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {timeSlots.map((slot) => (
                <tr key={slot}>
                  <th>{slot}</th>
                  {[1, 2, 3, 4, 5, 6].map((rink) => {
                    const booking = bookingFor(rink, slot);
                    return (
                      <td key={rink}>
                        <button
                          className={booking ? "taken" : selected?.rink === rink && selected.slots.includes(slot) ? "available selected-slot" : "available"}
                          aria-pressed={!booking ? selected?.rink === rink && selected.slots.includes(slot) : undefined}
                          disabled={Boolean(booking) && !booking?.canCancel}
                          onClick={() => {
                            if (booking && booking.id !== null && booking.canCancel) {
                              void removeBooking(booking);
                            } else {
                              setSelected((previous) => {
                                if (!previous || previous.rink !== rink) return { rink, slots: [slot] };
                                const slots = previous.slots.includes(slot) ? previous.slots.filter((item) => item !== slot) : [...previous.slots, slot];
                                return slots.length ? { rink, slots } : null;
                              });
                              setNotice("");
                              setError("");
                            }
                          }}
                        >
                          {booking ? (
                            <>
                              <b>{booking.bookingName.split(" · ")[0]}</b>
                              <span>
                                {booking.bookingName.split(" · ")[1] ||
                                  "Booked"}{" "}
                                {booking.id === null ? "· Unavailable" : booking.fixtureKey ? "· Fixture booking" : booking.canCancel ? "· Remove" : "· Booked"}
                              </span>
                            </>
                          ) : (
                            selected?.rink === rink && selected.slots.includes(slot) ? "✓ Selected" : "Available"
                          )}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {selected && (
          <form className="booking-form" onSubmit={submitBooking}>
            <div>
              <b>Rink {selected.rink}</b>
              <span>
                {selected.slots.join(", ")} · {displayDate(date)}
              </span>
            </div>
            <label>
              Booking for
              <input value={identity?.name??""} readOnly aria-readonly="true" />
            </label>
            <label>
              Booking type
              <select
                value={bookingType}
                onChange={(event) => setBookingType(event.target.value)}
              >
                <option>Roll Up</option>
                <option>League</option>
                <option>Competition</option>
                <option>Neutral</option>
              </select>
            </label>
            <button className="primary">Confirm booking</button>
            <button
              className="text-button"
              type="button"
              onClick={() => setSelected(null)}
            >
              Cancel
            </button>
          </form>
        )}
        {notice && <Status message={notice} />}
        {error && <Status type="error" message={error} />}
      </section>}
      {memberTab === "bookings" ? null : memberTab === "competitions" ? (
        <section className="member-content" id="member-competitions">
          <CompetitionTool members={playerMembers} />
        </section>
      ) : memberTab === "team" ? (
        <section className="member-content" id="member-team-sheets">
          <TeamSheetsPanel
            sheets={teamSheets}
            legacyFiles={group("team_sheet")}
          />
        </section>
      ) : memberTab === "players" ? (
        <section className="member-content" id="member-player-requests">
          <PlayerRequestBoard password={password} />
        </section>
      ) : memberTab === "unavailability" ? (
        <section className="member-content" id="member-unavailability" role="tabpanel">
          <MemberAvailability />
        </section>
      ) : memberTab === "documents" ? (
        <section className="member-content" id="member-documents">
          <InfoList
            title="Club documents"
            description="Policies, notices and other club information."
            files={group("club_document")}
            password={password}
          />
        </section>
      ) : (
        memberTab === "updates" ? (
          <section className="member-updates" id="member-updates" role="tabpanel">
            <MemberUpdates />
          </section>
        ) : <section className="directory" id="member-directory" role="tabpanel">
          <div className="directory-head">
            <p className="eyebrow">Member directory</p>
            <h2>Club contact details</h2>
            <p>For members’ use only. Please treat these details with care.</p>
            <label className="directory-search">
              Search by name, email or phone
              <input
                type="search"
                placeholder="Search contact details…"
                value={directorySearch}
                onChange={(event) => setDirectorySearch(event.target.value)}
              />
            </label>
          </div>
          <div className="directory-list member-contact-rows">
            {visibleMembers.length ? (
              visibleMembers.map((member) => (
                <article key={member.id}>
                  <b>{member.name}</b>
                  <div>{member.email && <a href={`mailto:${encodeURIComponent(member.email)}`}>{member.email}</a>}</div>
                  <div>{member.phone && <a href={`tel:${member.phone.replaceAll(" ", "")}`}>{member.phone}</a>}</div>
                </article>
              ))
            ) : members.length ? (
              <p className="empty">No members match that search.</p>
            ) : (
              <p className="empty">
                The directory will appear here as members are added by the club
                administrator.
              </p>
            )}
          </div>
        </section>
      )}
    </main>
  );
}
type PlayerRequest = {
  time?:string;
  venue?:string;
  expired?:boolean;
  id: number;
  match: string;
  date: string;
  playersRequired: number;
  names: string[];
  joined?: boolean;
  legacyNames?: string[];
  registered?: { memberId: number; name: string }[];
};
function PlayerRequestBoard({ password }: { password: string }) {
  const [requests, setRequests] = useState<PlayerRequest[]>([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [printRequest, setPrintRequest] = useState<PlayerRequest | null>(null);
  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/empire/player-requests", {
        headers: apiHeaders("member", password),
      });
      if (!response.ok) throw new Error("Player request request failed");
      const result = await response.json();
      setRequests(result.requests ?? []);
      setError("");
    } catch {
      setError("We could not load the player requests. Please try again.");
    }
  }, [password]);
  useEffect(() => {
    const handleUpdate = () => void refresh();
    const timer = window.setTimeout(handleUpdate, 0);
    window.addEventListener(EMPIRE_DATA_UPDATED_EVENT, handleUpdate);
    window.addEventListener("focus", handleUpdate);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(EMPIRE_DATA_UPDATED_EVENT, handleUpdate);
      window.removeEventListener("focus", handleUpdate);
    };
  }, [refresh]);
  useEffect(() => {
    const clearPrintRequest = () => setPrintRequest(null);
    window.addEventListener("afterprint", clearPrintRequest);
    return () => window.removeEventListener("afterprint", clearPrintRequest);
  }, []);
  const save = async (id: number, joined: boolean) => {
    setMessage("");
    setError("");
    try {
      const response = await fetch("/api/empire/player-requests", {
        method: "PUT",
        headers: {
          ...apiHeaders("member", password),
          "content-type": "application/json",
        },
        body: JSON.stringify({
          id,
          action: joined ? "leave" : "join",
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error || "We could not save those names.");
        return;
      }
      if (result.request) {
        setRequests((current) =>
          current.map((request) =>
            request.id === id ? result.request : request,
          ),
        );
      }
      setMessage("Your availability has been saved.");
    } catch {
      setError("We could not save those names. Please try again.");
    }
  };
  return (
    <article className="info-list player-board">
      <h2>Players required</h2>
      <p>Join or leave a sign-up sheet using your own member account. If your name is already on an earlier sheet, ask an administrator to update that entry rather than adding it again.</p>
      {requests.some(r=>!r.expired) ? (
        requests.filter(r=>!r.expired).map((r) => {
          const names = r.names;
          return (
            <div className="request-card" key={r.id}>
              <div className="request-card-head">
                <div>
                  <span className="request-card-kicker">Player sign-up</span>
                  <b>{r.match}</b>
                </div>
                <span className="request-card-meta">
                  {displayDate(r.date)}{r.time&&` · ${r.time}`}{r.venue&&` · ${r.venue}`} · {r.playersRequired} player
                  {r.playersRequired === 1 ? "" : "s"} required
                </span>
              </div>
              <p className="request-card-help">
                {names.length}/{r.playersRequired} places filled.
              </p>
              <div className="player-slots">
                {Array.from({ length: r.playersRequired }, (_, i) => (
                  <div className="player-slot" key={i}>
                    <span>{String(i + 1).padStart(2, "0")}</span>
                    <span>{names[i] || "Available"}</span>
                  </div>
                ))}
              </div>
              <button
                className="primary"
                type="button"
                disabled={!r.joined && names.length >= r.playersRequired}
                onClick={() => void save(r.id, Boolean(r.joined))}
              >
                {r.joined ? "Withdraw availability" : "I’m available"}
              </button>
              <button
                className="outline print-signup"
                type="button"
                onClick={() => {
                  setPrintRequest({ ...r, names });
                  window.setTimeout(() => window.print(), 0);
                }}
              >
                Print / save as PDF
              </button>
            </div>
          );
        })
      ) : (
        <p className="empty">There are no player requests at the moment.</p>
      )}
      {requests.some(r=>r.expired)&&<details className="signup-history"><summary>Past sign-up sheets</summary>{requests.filter(r=>r.expired).map(r=><article key={r.id}><h3>{r.match}</h3><p>{displayDate(r.date)} · {r.time} · {r.venue}</p><p>{r.names.join(', ')||'No names recorded.'}</p></article>)}</details>}
      {message && <Status message={message} />}
      {error && <Status type="error" message={error} />}
      {printRequest && (
        <section className="player-signup-print" aria-hidden="true">
          <p>Empire Bowls Club</p>
          <h1>{printRequest.match}</h1>
          <p>{displayDate(printRequest.date)} · {printRequest.time} · {printRequest.venue} · Player sign-up sheet</p>
          <ol>
            {Array.from({ length: printRequest.playersRequired }, (_, index) => (
              <li key={index}>{printRequest.names[index] || "____________________________"}</li>
            ))}
          </ol>
        </section>
      )}
    </article>
  );
}

function MemberAvailability() {
  const [dates, setDates] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/empire/team-sheets/availability", { cache: "no-store", signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error("Could not load your unavailable dates.");
        const data = await response.json() as { dates: string[] };
        setDates(data.dates);
        setReady(true);
      })
      .catch(() => { if (!controller.signal.aborted) setError("Could not load your unavailable dates."); });
    return () => controller.abort();
  }, []);

  async function save(change: { available: string[]; unavailable: string[] }) {
    setError("");
    try {
      const response = await fetch("/api/empire/team-sheets/availability", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(change),
      });
      const data = await response.json() as { dates: string[]; error?: string };
      if (!response.ok) throw new Error(data.error || "Could not save your unavailable dates.");
      setDates(data.dates);
      notifyEmpireDataUpdated();
      return true;
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not save your unavailable dates.");
      return false;
    }
  }

  return <>{error && <Status type="error" message={error} />}{ready
    ? <AvailabilityCalendar today={clubToday()} savedDates={dates} save={save} />
    : !error && <p role="status">Loading your unavailable dates…</p>}</>;
}

function TeamSheetsPanel({
  sheets,
  legacyFiles,
}: {
  sheets: TeamSheet[];
  legacyFiles: ClubFile[];
}) {
  const [selectedId, setSelectedId] = useState<number | null>(null);
  return (
    <article className="info-list team-sheets-panel">
      <h2>Team sheets</h2>
      <p>
        Match selections from the captains. Open a match to check the teams and
        see whether you are playing.
      </p>
      {sheets.length ? (
        <div className="team-sheet-list">
          {sheets.map((sheet) => {
            const open = selectedId === sheet.id;
            return (
              <section className="team-sheet-item" key={sheet.id}>
                <button
                  className="team-sheet-card"
                  type="button"
                  aria-expanded={open}
                  onClick={() => setSelectedId(open ? null : sheet.id)}
                >
                  <span className="team-sheet-card-kicker">{sheet.competition}</span>
                  <b>Empire v {sheet.opponent}</b>
                  <span>
                    {displayDate(sheet.matchDate)}{sheet.startTime && ` · ${sheet.startTime}`}{sheet.venue && ` · ${sheet.venue}`} · {sheet.rinkCount} rink
                    {sheet.rinkCount === 1 ? "" : "s"}
                  </span>
                  <small>{open ? "Hide team" : "View team"}</small>
                </button>
                {open && (
                  <div className="team-sheet-detail">
                    <h3>Selected teams</h3>
                    <div className="team-sheet-rink-list">
                      {sheet.rinks.map((rink) => (
                        <section className="team-sheet-rink" key={rink.rink}>
                          <div className="team-sheet-rink-head">
                            <b>Rink {rink.rink}</b>
                            <span>{rink.format}{rink.venue && ` · ${rink.venue}`}</span>
                          </div>
                          <ul>
                            {rink.players.map((player) => (
                              <li key={`${rink.rink}-${player.position}`}>
                                <span>{player.position}</span>
                                <b>{player.name}</b>
                              </li>
                            ))}
                          </ul>
                        </section>
                      ))}
                    </div>
                    {!!sheet.reserves?.length && <p><b>Reserves:</b> {sheet.reserves.map((member) => member.name).join(", ")}</p>}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      ) : (
        <p className="empty">No match team sheets have been published yet.</p>
      )}
      {legacyFiles.length ? (
        <div className="legacy-team-sheets">
          <b>Earlier uploaded team sheets</b>
          <ul>
            {legacyFiles.map((file) => (
              <li key={file.id}>
                <div>
                  <b>{file.title}</b>
                  <span>{file.description || file.fileName}</span>
                </div>
                <a
                  className="open-file"
                  href={`/api/empire/uploads/${file.id}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </article>
  );
}

function InfoList({
  title,
  description,
  files,
  password,
}: {
  title: string;
  description: string;
  files: ClubFile[];
  password: string;
}) {
  if (title === "Players required")
    return <PlayerRequestBoard password={password} />;
  return (
    <article className="info-list">
      <h2>{title}</h2>
      <p>{description}</p>
      {files.length ? (
        <ul>
          {files.map((file) => (
            <li key={file.id}>
              <div>
                <b>{file.title}</b>
                <span>{file.description || file.fileName}</span>
              </div>
              <a
                className="open-file"
                href={`/api/empire/uploads/${file.id}`}
                target="_blank"
                rel="noreferrer"
              >
                Open
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty">Nothing has been uploaded here yet.</p>
      )}
    </article>
  );
}

function AdminMemberOverview({
  members,
  teamSheets,
  password,
  onChange,
  onMessage,
}: {
  members: Member[];
  teamSheets: TeamSheet[];
  password: string;
  onChange: (members: Member[]) => void;
  onMessage: (message: string) => void;
}) {
  const [sort, setSort] = useState<"name" | "membershipType" | "createdAt">(
    "name",
  );
  const [editing, setEditing] = useState<Member | null>(null);
  const [editError, setEditError] = useState("");
  const selectionYear = new Date().getFullYear();
  const gamesByMember = new Map<number, number>();
  for (const sheet of teamSheets) {
    if (!sheet.matchDate.startsWith(`${selectionYear}-`)) continue;
    const selectedIds = new Set(
      sheet.rinks.flatMap((rink) => rink.players.map((player) => player.memberId)),
    );
    for (const memberId of selectedIds) {
      gamesByMember.set(memberId, (gamesByMember.get(memberId) ?? 0) + 1);
    }
  }
  const [memberSearch,setMemberSearch]=useState("");
  const [categoryFilter,setCategoryFilter]=useState("all");
  const [statusFilter,setStatusFilter]=useState("all");
  const [ripMembers, setRipMembers] = useState<Member[]>([]);
  const [ripError, setRipError] = useState("");
  const [loadingRip, setLoadingRip] = useState(false);
  const viewingRip = categoryFilter === "RIP";
  useEffect(() => {
    if (!viewingRip) return;
    const controller = new AbortController();
    const load = async () => {
      setLoadingRip(true);
      setRipError("");
      try {
        const response = await fetch("/api/empire/members?view=rip", {
          headers: apiHeaders("admin", password), cache: "no-store", signal: controller.signal,
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error);
        if (!controller.signal.aborted) setRipMembers(result.members);
      } catch {
        if (!controller.signal.aborted) setRipError("We could not load the RIP directory.");
      } finally {
        if (!controller.signal.aborted) setLoadingRip(false);
      }
    };
    const timer = window.setTimeout(() => void load(), 0);
    const reload = () => void load();
    window.addEventListener(EMPIRE_DATA_UPDATED_EVENT, reload);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      window.removeEventListener(EMPIRE_DATA_UPDATED_EVENT, reload);
    };
  }, [password, viewingRip]);
  const ordered = (viewingRip ? ripMembers : members).filter(member => matchesDirectorySearch(member,memberSearch) && (categoryFilter === "all" || member.membershipType === categoryFilter) && (viewingRip || statusFilter === "all" || member.accountStatus === statusFilter)).sort((a, b) => {
    if (sort === "membershipType")
      return (
        a.membershipType.localeCompare(b.membershipType) ||
        a.name.localeCompare(b.name)
      );
    if (sort === "createdAt")
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    return a.name.localeCompare(b.name);
  });
  const remove = async (member: Member) => {
    if (!window.confirm(`Deactivate ${member.name}’s login? Their record and playing history will be retained.`))
      return;
    try {
      const response = await fetch("/api/empire/members", {
        method: "DELETE",
        headers: { ...apiHeaders("admin", password), "content-type": "application/json" },
        body: JSON.stringify({ id: member.id }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      onChange(members.map((item) => item.id === member.id
        ? { ...item, accountStatus: "inactive", loginCode: "", loginCodeStatus: "not-issued" }
        : item));
      if (editing?.id === member.id) setEditing(null);
      onMessage(`${member.name}’s login has been deactivated. Their record has been retained.`);
      notifyEmpireDataUpdated();
    } catch (failure) {
      onMessage(failure instanceof Error ? failure.message : "We could not deactivate that membership.");
    }
  };
  const update = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editing) return;
    setEditError("");
    try {
      const values = Object.fromEntries(new FormData(event.currentTarget));
      const response = await fetch("/api/empire/members", {
        method: "PUT",
        headers: {
          ...apiHeaders("admin", password),
          "content-type": "application/json",
        },
        body: JSON.stringify({ id: editing.id, ...values }),
      });
      const result = await response.json();
      if (!response.ok) {
        setEditError(result.error || "We could not update that member.");
        return;
      }
      const saved: Member = {
        ...editing,
        ...result.member,
        loginCode: result.member.accountStatus === "active" ? editing.loginCode : "",
        loginCodeStatus: result.member.accountStatus === "active" ? editing.loginCodeStatus : "not-issued",
      };
      if (saved.membershipType === "RIP") {
        onChange(members.filter((item) => item.id !== saved.id));
      } else {
        onChange([...members.filter((item) => item.id !== saved.id), saved]);
        setRipMembers((current) => current.filter((item) => item.id !== saved.id));
      }
      setEditing(null);
      onMessage(`${result.member.name} has been updated in the member directory.`);
      notifyEmpireDataUpdated();
    } catch {
      setEditError("We could not update that member. Please try again.");
    }
  };
  const reactivate = async (member: Member) => {
    try {
      const response = await fetch("/api/empire/members", {
        method: "PATCH",
        headers: { ...apiHeaders("admin", password), "content-type": "application/json" },
        body: JSON.stringify({ id: member.id, action: "reactivate" }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      onChange(members.map((item) => item.id === member.id
        ? { ...item, accountStatus: "active", loginCode: result.loginCode, loginCodeStatus: result.loginCodeStatus }
        : item));
      onMessage(`${member.name}’s membership has been reactivated.`);
      notifyEmpireDataUpdated();
    } catch (failure) {
      onMessage(failure instanceof Error ? failure.message : "We could not reactivate that membership.");
    }
  };
  return (
    <details className="admin-members-tab" open>
      <summary>
        <span className="eyebrow">Member records</span>
        <b>Members overview</b>
        <span className="members-count">{viewingRip ? `${ripMembers.length} RIP records` : `${members.filter((member) => member.accountStatus === "active").length} active members`}</span>
      </summary>
      <div className="admin-members-panel">
        <div className="admin-members-toolbar">
          <p>
            Review the club directory, see each member’s login code, edit details or deactivate access while retaining history.
          </p>
          <div className="admin-members-controls">
            <label>Search members<input type="search" value={memberSearch} onChange={event=>setMemberSearch(event.target.value)} placeholder="Name, email or phone" /></label>
            <label>Membership<select value={categoryFilter} onChange={event=>setCategoryFilter(event.target.value)}><option value="all">All memberships</option>{membershipTypes.filter((type) => type !== "RIP").map((type) => <option key={type}>{type}</option>)}<option value="RIP">RIP directory</option></select></label>
            <label>Login status<select disabled={viewingRip} value={statusFilter} onChange={event=>setStatusFilter(event.target.value)}><option value="all">All records</option><option value="active">Active logins</option><option value="inactive">Inactive logins</option></select></label>

            <label>
              Sort by
              <select
                value={sort}
                onChange={(event) => setSort(event.target.value as typeof sort)}
              >
                <option value="name">Name</option>
                <option value="membershipType">Membership type</option>
                <option value="createdAt">Date joined</option>
              </select>
            </label>
          </div>
        </div>
        {ripError && viewingRip ? <Status type="error" message={ripError} /> : loadingRip && viewingRip ? <p role="status">Loading RIP records…</p> : ordered.length ? (
          <div className="empire-member-cards">
            {ordered.map(member => <article className="empire-member-card" key={member.id}>
              <div className="empire-member-heading"><div><h3>{member.name}</h3><span className="member-badge">{member.membershipType}</span></div><div className="empire-member-code"><span>Login code</span><code>{member.adminLocked ? "Main admin only" : member.loginCode || (member.loginCodeStatus === "unavailable" ? "Unavailable" : "—")}</code><small>{member.adminLocked ? "Protected admin account" : member.accountStatus === "inactive" ? "Inactive login" : "Active login"}</small></div></div>
              <div className="empire-member-contact">{member.email && <a href={`mailto:${encodeURIComponent(member.email)}`}>{member.email}</a>}{member.phone && <a href={`tel:${member.phone.replaceAll(" ", "")}`}>{member.phone}</a>}</div>
              <dl className="empire-member-facts"><div><dt>{selectionYear} games</dt><dd>{gamesByMember.get(member.id) ?? 0}</dd></div><div><dt>Date of birth</dt><dd>{formatDateOfBirth(member.dateOfBirth)}</dd></div><div><dt>Date joined</dt><dd>{formatJoinedDate(member.createdAt)}</dd></div></dl>
              {member.loginCodeStatus === "unavailable" && <p className="empire-code-note">The current code cannot be displayed. The member can continue using their code or contact the main administrator for recovery.</p>}
              <div className="empire-member-actions">
                <button disabled={member.adminLocked} type="button" onClick={()=>{setEditing({...member,address:member.address??""});setEditError("")}}>Edit details</button>
                {!member.adminLocked && member.accountStatus === "active" && member.loginCode &&
                  <MemberHandoverActions key={member.loginCode} member={{ ...member, loginCode: member.loginCode }} />}
                {member.membershipType !== "RIP" && (member.accountStatus === "inactive"
                  ? <button disabled={member.adminLocked} type="button" onClick={() => void reactivate(member)}>Reactivate</button>
                  : <button disabled={member.adminLocked} className="empire-deactivate" type="button" onClick={() => void remove(member)}>Deactivate</button>)}
              </div>
              {editing?.id===member.id && <div className="empire-member-edit">                          <form onSubmit={update}>
                            <div className="member-edit-heading">
                              <b>Edit {member.name}</b>
                              <button
                                type="button"
                                className="text-button"
                                onClick={() => setEditing(null)}
                              >
                                Cancel
                              </button>
                            </div>
                            <div className="form-columns">
                              <label>
                                Full name
                                <input
                                  name="name"
                                  value={editing.name}
                                  onChange={(event) =>
                                    setEditing({ ...editing, name: event.target.value })
                                  }
                                  required
                                  maxLength={120}
                                />
                              </label>
                              <label>
                                Membership type
                                <select
                                  name="membershipType"
                                  value={editing.membershipType}
                                  onChange={(event) =>
                                    setEditing({
                                      ...editing,
                                      membershipType: event.target.value as Member["membershipType"],
                                    })
                                  }
                                >
                                  {membershipTypes.map((type) => <option key={type}>{type}</option>)}
                                </select>
                              </label>
                              <label>
                                Male / Female
                                <select name="gender" value={editing.gender ?? ""} onChange={event=>setEditing({...editing,gender:event.target.value})}><option value="">Not specified</option><option>Male</option><option>Female</option></select>
                              </label>
                              <label>
                                Date of birth
                                <input
                                  name="dateOfBirth"
                                  type="date"
                                  value={editing.dateOfBirth ?? ""}
                                  onChange={(event) =>
                                    setEditing({ ...editing, dateOfBirth: event.target.value })
                                  }
                                  max={today()}
                                />
                              </label>
                            </div>
                            <label>
                              Home address
                              <textarea
                                name="address"
                                value={editing.address ?? ""}
                                onChange={(event) =>
                                  setEditing({ ...editing, address: event.target.value })
                                }
                                required={editing.membershipType !== "RIP"}
                                maxLength={500}
                              />
                            </label>
                            <div className="form-columns">
                              <label>
                                Phone number
                                <input
                                  name="phone"
                                  type="tel"
                                  value={editing.phone}
                                  onChange={(event) =>
                                    setEditing({ ...editing, phone: event.target.value })
                                  }
                                  required={editing.membershipType !== "RIP"}
                                  maxLength={40}
                                />
                              </label>
                              <label>
                                Email address
                                <input
                                  name="email"
                                  type="email"
                                  value={editing.email}
                                  onChange={(event) =>
                                    setEditing({ ...editing, email: event.target.value })
                                  }
                                  maxLength={160}
                                />
                              </label>
                            </div>
                            {editError && <Status type="error" message={editError} />}
                            <button className="primary" type="submit">
                              Save member changes
                            </button>
                          </form></div>}
            </article>)}
          </div>
        ) : (
          <p className="empty">{viewingRip ? "No RIP records match the current search." : "No members match the current filters."}</p>
        )}
      </div>
    </details>
  );
}

function AdminTeamSheetManager({
  members,
  sheets,
  password,
  onChange,
  onMessage,
}: {
  members: PlayerMember[];
  sheets: TeamSheet[];
  password: string;
  onChange: (sheets: TeamSheet[]) => void;
  onMessage: (message: string) => void;
}) {
  const blankRink = (format: TeamFormat = "Fours"): TeamSheetDraftRink => ({
    format,
    memberIds: Array.from({ length: teamFormats[format].length }, () => null),
  });
  const [opponent, setOpponent] = useState("");
  const [competition, setCompetition] = useState("");
  const [matchDate, setMatchDate] = useState(today());
  const [startTime, setStartTime] = useState("");
  const [venue, setVenue] = useState<MatchLocation>("Home");
  const [fixtureId, setFixtureId] = useState<number | null>(null);
  const [fixtures, setFixtures] = useState<Fixture[]>([]);
  const [editing, setEditing] = useState<TeamSheet | null>(null);
  const [unavailable, setUnavailable] = useState<{ date: string; memberIds: number[] }>({ date: "", memberIds: [] });
  const [availabilityError, setAvailabilityError] = useState(false);
  const [rinkCount, setRinkCount] = useState(1);
  const [rinks, setRinks] = useState<TeamSheetDraftRink[]>([blankRink()]);
  const [reserveIds, setReserveIds] = useState<number[]>([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/empire/fixtures", { signal: controller.signal })
      .then(async response => {
        if (response.ok) setFixtures((await response.json()).fixtures ?? []);
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);
  useEffect(() => {
    setAvailabilityError(false);
    if (!matchDate) return;
    const controller = new AbortController();
    void fetch(`/api/empire/team-sheets/availability?date=${encodeURIComponent(matchDate)}`, {
      cache: "no-store", headers: apiHeaders("admin", password), signal: controller.signal,
    }).then(async response => {
      if (!response.ok) throw new Error("Could not check availability");
      setUnavailable({ date: matchDate, memberIds: (await response.json()).memberIds });
    }).catch(() => { if (!controller.signal.aborted) setAvailabilityError(true); });
    return () => controller.abort();
  }, [matchDate, password]);
  const unavailableIds = new Set(unavailable.date === matchDate ? unavailable.memberIds : []);
  const labelMember = (member: PlayerMember) => member.name + (unavailableIds.has(member.id) ? " — Not Available" : "");
  const orderedMembers = [...members].sort((a, b) => a.name.localeCompare(b.name));
  const assignedMemberIds = new Set(
    [...rinks.flatMap((rink) => rink.memberIds).filter((id): id is number => id !== null), ...reserveIds],
  );
  const reset = () => {
    setOpponent("");
    setCompetition("");
    setMatchDate(today());
    setStartTime("");
    setVenue("Home");
    setFixtureId(null);
    setEditing(null);
    setRinkCount(1);
    setRinks([blankRink()]);
    setReserveIds([]);
  };
  const changeRinkCount = (nextCount: number) => {
    setRinkCount(nextCount);
    setRinks((current) =>
      Array.from({ length: nextCount }, (_, index) => current[index] ?? blankRink()),
    );
  };
  const chooseFixture = (value: string) => {
    const fixture = fixtures.find(item => item.id === Number(value));
    setFixtureId(fixture?.id ?? null);
    if (!fixture) return;
    setOpponent(fixture.opponent);
    setCompetition(fixture.competition);
    setMatchDate(fixture.date);
    setStartTime(fixture.time);
    setVenue("Home");
    setRinks(current => current.map(rink => ({ ...rink, venue: "Home" })));
    changeRinkCount(fixture.rinkCount);
  };
  const edit = (sheet: TeamSheet) => {
    setEditing(sheet);
    setFixtureId(sheet.fixtureId ?? null);
    setOpponent(sheet.opponent);
    setCompetition(sheet.competition);
    setMatchDate(sheet.matchDate);
    setStartTime(sheet.startTime ?? "");
    setVenue(sheet.venue ?? "Home");
    setRinkCount(sheet.rinkCount);
    setRinks(sheet.rinks.map(rink => ({
      format: rink.format,
      venue: rink.venue,
      memberIds: teamFormats[rink.format].map(position => rink.players.find(player => player.position === position)?.memberId ?? null),
    })));
    setReserveIds(sheet.reserves?.map(member => member.memberId) ?? []);
  };
  const changeFormat = (rinkIndex: number, format: TeamFormat) => {
    setRinks((current) =>
      current.map((rink, index) =>
        index === rinkIndex
          ? {
              ...rink,
              format,
              memberIds: Array.from(
                { length: teamFormats[format].length },
                (_, position) => rink.memberIds[position] ?? null,
              ),
            }
          : rink,
      ),
    );
  };
  const changePlayer = (rinkIndex: number, position: number, value: string) => {
    setRinks((current) =>
      current.map((rink, index) => {
        if (index !== rinkIndex) return rink;
        const memberIds = [...rink.memberIds];
        memberIds[position] = value ? Number(value) : null;
        return { ...rink, memberIds };
      }),
    );
  };
  const publish = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const draft = submitter instanceof HTMLButtonElement && submitter.value === "draft";
    if (venue === "Home & Away" && rinks.some(rink => !rink.venue)) {
      setError("Choose Home or Away for every rink.");
      return;
    }
    setError("");
    setSaving(true);
    try {
      const response = await fetch("/api/empire/team-sheets", {
        method: "POST",
        headers: {
          ...apiHeaders("admin", password),
          "content-type": "application/json",
        },
        body: JSON.stringify({
          id: editing?.id,
          revision: editing?.revision,
          draft,
          fixtureId,
          startTime,
          venue,
          opponent,
          competition,
          matchDate,
          rinkCount,
          reserveIds: draft ? reserveIds.filter(Boolean) : reserveIds,
          rinks: rinks.map((rink) => ({
            format: rink.format,
            venue: venue === "Home & Away" ? rink.venue : venue,
            memberIds: rink.memberIds.map((memberId) => memberId ?? 0),
          })),
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error || "The team sheet could not be published.");
        return;
      }
      onChange(
        [...sheets.filter(sheet => sheet.id !== result.sheet.id), result.sheet].sort(
          (a, b) =>
            new Date(b.matchDate).getTime() - new Date(a.matchDate).getTime(),
        ),
      );
      reset();
      refreshAdminWorkspace(
        "team-sheets",
        `Team sheet for Empire v ${result.sheet.opponent} ${draft ? "saved as a draft" : "published for members"}.`,
      );
      return;
    } catch {
      setError("The team sheet could not be published. Please try again.");
    } finally {
      setSaving(false);
    }
  };
  const remove = async (sheet: TeamSheet) => {
    if (!window.confirm(`Remove the team sheet for Empire v ${sheet.opponent}?`)) return;
    setError("");
    try {
      const response = await fetch("/api/empire/team-sheets", {
        method: "DELETE",
        headers: {
          ...apiHeaders("admin", password),
          "content-type": "application/json",
        },
        body: JSON.stringify({ id: sheet.id }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error || "The team sheet could not be removed.");
        return;
      }
      onChange(sheets.filter((item) => item.id !== sheet.id));
      onMessage(`Team sheet for Empire v ${sheet.opponent} has been removed.`);
      notifyEmpireDataUpdated();
    } catch {
      setError("The team sheet could not be removed. Please try again.");
    }
  };
  const archive = async (sheet: TeamSheet, restore=false) => {
    setError("");
    try {
      const response=await fetch('/api/empire/team-sheets',{method:'PATCH',headers:{...apiHeaders('admin',password),'content-type':'application/json'},body:JSON.stringify({id:sheet.id,restore})});
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||'The team sheet could not be updated.');
      onChange(sheets.map(item=>item.id===sheet.id?{...item,archived:!restore}:item));
      onMessage(`Team sheet for Empire v ${sheet.opponent} ${restore?'restored':'archived'}.`);
      notifyEmpireDataUpdated();
    } catch(error) {setError(error instanceof Error?error.message:'The team sheet could not be updated.');}
  };
  return (
    <section className="team-sheet-admin">
      <div className="admin-section-heading">
        <div>
          <p className="eyebrow">Match selection</p>
          <h2>{editing ? "Edit team sheet" : "Create a team sheet"}</h2>
          <p>
            Choose the match and use the member directory to place players in
            every rink.
          </p>
        </div>
        <span className="members-count">{sheets.filter(sheet => !sheet.draft && !sheet.archived).length} published</span>
      </div>
      <form className="team-sheet-builder" onSubmit={publish}>
        <label>Fixture
          <select value={fixtureId ?? ""} onChange={event => chooseFixture(event.target.value)}>
            <option value="">Standalone match</option>
            {fixtureId && !fixtures.some(fixture => fixture.id === fixtureId) && <option value={fixtureId}>Linked fixture unavailable</option>}
            {fixtures.map(fixture => <option value={fixture.id} key={fixture.id}>{displayDate(fixture.date)} · {fixture.opponent} · {fixture.competition}</option>)}
          </select>
        </label>
        <div className="form-columns">
          <label>
            Opponent
            <input
              value={opponent}
              readOnly={fixtureId !== null}
              onChange={(event) => setOpponent(event.target.value)}
              placeholder="e.g. Greenhithe BC"
              required
              maxLength={160}
            />
          </label>
          <label>
            League or competition
            <input
              value={competition}
              readOnly={fixtureId !== null}
              onChange={(event) => setCompetition(event.target.value)}
              placeholder="e.g. North West Kent League"
              required
              maxLength={160}
            />
          </label>
          <label>
            Match date
            <input
              type="date"
              value={matchDate}
              readOnly={fixtureId !== null}
              onChange={(event) => setMatchDate(event.target.value)}
              required
            />
          </label>
          <label>Start time
            <input type="time" value={startTime} onChange={event => setStartTime(event.target.value)} readOnly={fixtureId !== null} />
          </label>
          <label>Match venue
            <select value={venue} onChange={event => setVenue(event.target.value as MatchLocation)}>
              {matchLocations.map(location => <option key={location}>{location}</option>)}
            </select>
          </label>
          <label>
            Number of rinks
            <select
              value={rinkCount}
              onChange={(event) => changeRinkCount(Number(event.target.value))}
            >
              {[1, 2, 3, 4, 5, 6].map((count) => (
                <option key={count} value={count}>
                  {count}
                </option>
              ))}
            </select>
          </label>
        </div>
        {availabilityError && <p role="status">Could not check player availability for this date.</p>}
        {Array.from(assignedMemberIds).some(id => unavailableIds.has(id)) && <p role="status">At least one selected player or reserve has marked this date as Not Available.</p>}
        <div className="team-sheet-rinks">
          {rinks.map((rink, rinkIndex) => (
            <section className="team-sheet-rink" key={rinkIndex}>
              <div className="team-sheet-rink-head">
                <b>Rink {rinkIndex + 1}</b>
                <label>
                  Format
                  <select
                    value={rink.format}
                    onChange={(event) =>
                      changeFormat(rinkIndex, event.target.value as TeamFormat)
                    }
                  >
                    {Object.keys(teamFormats).map((format) => (
                      <option key={format}>{format}</option>
                    ))}
                  </select>
                </label>
                {venue === "Home & Away" && <label>Rink venue
                  <select value={rink.venue ?? ""} onChange={event => setRinks(current => current.map((item, index) => index === rinkIndex ? { ...item, venue: event.target.value as RinkLocation || undefined } : item))}>
                    <option value="">Choose venue</option>
                    {rinkLocations.map(location => <option key={location}>{location}</option>)}
                  </select>
                </label>}
              </div>
              <div className="team-sheet-player-grid">
                {teamFormats[rink.format].map((position, positionIndex) => (
                  <label key={position}>
                    {position}
                    <select
                      value={rink.memberIds[positionIndex] ?? ""}
                      onChange={(event) =>
                        changePlayer(rinkIndex, positionIndex, event.target.value)
                      }
                    >
                      <option value="">Choose a member</option>
                      {orderedMembers.map((member) => (
                        <option
                          key={member.id}
                          value={member.id}
                          disabled={
                            assignedMemberIds.has(member.id) &&
                            rink.memberIds[positionIndex] !== member.id
                          }
                        >
                          {labelMember(member)}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            </section>
          ))}
        </div>
        <fieldset><legend>Reserves</legend>
          {reserveIds.map((id, index) => <div key={index}><label>Reserve {index + 1} <select value={id || ""} onChange={event => setReserveIds(current => current.map((value, i) => i === index ? Number(event.target.value) : value))}><option value="">Choose a member</option>{orderedMembers.map(member => <option key={member.id} value={member.id} disabled={assignedMemberIds.has(member.id) && member.id !== id}>{labelMember(member)}</option>)}</select></label><button type="button" onClick={() => setReserveIds(current => current.filter((_, i) => i !== index))}>Remove reserve</button></div>)}
          <button type="button" disabled={reserveIds.length >= 40 || reserveIds.includes(0)} onClick={() => setReserveIds(current => [...current, 0])}>Add reserve</button>
        </fieldset>
        {!members.length && (
          <p className="form-note">
            Add members to the directory before building a team sheet.
          </p>
        )}
        {error && <Status type="error" message={error} />}
        <button className="primary" type="submit" disabled={saving || !members.length}>
          {saving ? "Saving team sheet…" : editing && !editing.draft ? "Update published team sheet" : "Publish team sheet"}
        </button>
        {(!editing || editing.draft) && <button type="submit" value="draft" className="outline" disabled={saving}>Save draft</button>}
        {editing && <button type="button" className="outline" onClick={reset}>Cancel editing</button>}
      </form>
      {sheets.length ? (
        <div className="published-team-sheets">
          {sheets.filter(sheet=>!sheet.archived).map((sheet) => {
            const fixture = fixtures.find(item => item.id === sheet.fixtureId);
            return <article key={sheet.id}>
              <div>
                <b>Empire v {sheet.opponent}</b>
                <span>
                  {sheet.competition} · {displayDate(sheet.matchDate)}
                </span>
              </div>
              {sheet.draft && <span>Draft</span>}
              {!!sheet.rinks.length && (
                <TeamSheetScorecardButton className="button" match={{ competition: fixture?.competition || sheet.competition, date: fixture?.date ?? sheet.matchDate,
                    start_time: fixture?.time ?? sheet.startTime, opponent: fixture?.opponent ?? sheet.opponent, venue: sheet.venue }}
                  rinks={sheet.rinks} crest={{ src: "/optimized/empire-crest.webp", alt: "Empire Bowls Club crest" }}/>
              )}
              <button type="button" onClick={() => edit(sheet)}>{sheet.draft ? "Edit or publish draft" : "Edit line-up"}</button>
              {!sheet.draft && <TeamSheetEmail sheet={sheet} />}
              <button type="button" onClick={()=>void archive(sheet)}>Archive</button>
              <button
                className="remove-member"
                type="button"
                onClick={() => void remove(sheet)}
              >
                Delete
              </button>
            </article>;
          })}
        </div>
      ) : null}
      {sheets.some(sheet=>sheet.archived) && <details><summary>Archived team sheets</summary>{sheets.filter(sheet=>sheet.archived).map(sheet=><article key={sheet.id}><b>Empire v {sheet.opponent}</b> · {sheet.competition} · {displayDate(sheet.matchDate)} <button type="button" onClick={()=>void archive(sheet,true)}>Restore</button> <button type="button" onClick={()=>void remove(sheet)}>Delete</button></article>)}</details>}
    </section>
  );
}

function TeamSheetEmail({ sheet }: { sheet: TeamSheet }) {
  const [addresses,setAddresses]=useState<string[]>([]);
  const [missing,setMissing]=useState(0);
  const [status,setStatus]=useState("");
  const [loaded,setLoaded]=useState(false);
  async function load() {
    setLoaded(false);setStatus("Loading current email addresses…");
    try {const response=await fetch(`/api/empire/team-sheets/recipients?sheetId=${sheet.id}`,{cache:"no-store",headers:{"x-empire-admin":"1"}}); const result=await response.json();if(!response.ok)throw new Error(result.error||"Could not load email addresses.");setAddresses(result.addresses);setMissing(result.missing);setStatus("");setLoaded(true);}catch(error){setStatus(error instanceof Error?error.message:"Could not load email addresses.");}
  }
  const team = [`Empire v ${sheet.opponent}`, sheet.competition, [displayDate(sheet.matchDate), sheet.startTime, sheet.venue].filter(Boolean).join(" · "), ...sheet.rinks.flatMap(rink => [`\nRink ${rink.rink} – ${rink.format}${rink.venue ? ` · ${rink.venue}` : ""}`, ...rink.players.map(player => `${player.position}: ${player.name}`)]), ...(sheet.reserves?.length ? [`\nReserves: ${sheet.reserves.map(member => member.name).join(", ")}`] : [])].join("\n");
  const link = `mailto:?bcc=${encodeURIComponent(addresses.join(","))}&subject=${encodeURIComponent(`Team selection: Empire v ${sheet.opponent}`)}&body=${encodeURIComponent(team)}`;
  return <details onToggle={event=>{if(event.currentTarget.open)void load()}}><summary>Email selected players</summary>{status&&<p role="status">{status}</p>}{loaded&&<><p>{addresses.length} unique addresses; {missing} player(s) without a usable address. Review your draft before sending.</p>{addresses.length > 0 && link.length <= 1800 && <a href={link}>Open BCC email</a>}<label>BCC addresses<textarea readOnly rows={2} value={addresses.join(", ")} onFocus={event => event.currentTarget.select()} /></label><label>Team selection<textarea readOnly rows={6} value={team} onFocus={event => event.currentTarget.select()} /></label><p>Copy the addresses into BCC and the selection into your message if your email app does not open.</p></>}</details>;
}

function AdminDocumentOverview({
  files,
  password,
  onChange,
  onMessage,
}: {
  files: ClubFile[];
  password: string;
  onChange: (files: ClubFile[]) => void;
  onMessage: (message: string) => void;
}) {
  const [editing, setEditing] = useState<ClubFile | null>(null);
  const [error, setError] = useState("");
  const ordered = [...files].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editing) return;
    setError("");
    try {
      const data = new FormData(event.currentTarget);
      data.set("id", String(editing.id));
      const response = await fetch("/api/empire/uploads", {
        method: "PUT",
        headers: apiHeaders("admin", password),
        body: data,
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error || "The file could not be updated.");
        return;
      }
      onChange(
        files.map((file) => (file.id === editing.id ? result.file : file)),
      );
      setEditing(null);
      onMessage(`${result.file.title} is now updated in the members area.`);
      notifyEmpireDataUpdated();
    } catch {
      setError("The file could not be updated. Please try again.");
    }
  };
  const remove = async (file: ClubFile) => {
    if (!window.confirm(`Remove ${file.title} from the members area?`)) return;
    setError("");
    try {
      const response = await fetch("/api/empire/uploads", {
        method: "DELETE",
        headers: {
          ...apiHeaders("admin", password),
          "content-type": "application/json",
        },
        body: JSON.stringify({ id: file.id }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error || "The file could not be removed.");
        return;
      }
      onChange(files.filter((item) => item.id !== file.id));
      if (editing?.id === file.id) setEditing(null);
      onMessage(`${file.title} has been removed from the members area.`);
      notifyEmpireDataUpdated();
    } catch {
      setError("The file could not be removed. Please try again.");
    }
  };
  return (
    <details className="admin-files-tab" open>
      <summary>
        <span className="eyebrow">Club documents</span>
        <b>Published documents</b>
        <span className="members-count">{files.length} documents</span>
      </summary>
      <div className="admin-files-panel">
        <p className="admin-panel-help">
          Edit a title or replace a club document and the members area will use
          the new version immediately.
        </p>
        {editing && (
          <form className="file-edit-form" onSubmit={save}>
            <div className="member-edit-heading">
              <b>Edit {editing.title}</b>
              <button
                type="button"
                className="text-button"
                onClick={() => setEditing(null)}
              >
                Cancel
              </button>
            </div>
            <input type="hidden" name="category" value="club_document" />
            <label>
              Title
              <input
                name="title"
                value={editing.title}
                onChange={(event) =>
                  setEditing({ ...editing, title: event.target.value })
                }
                required
                maxLength={160}
              />
            </label>
            <label>
              Short description
              <textarea
                name="description"
                value={editing.description}
                onChange={(event) =>
                  setEditing({ ...editing, description: event.target.value })
                }
                maxLength={500}
              />
            </label>
            <label>
              Replace file <span className="optional-label">(optional)</span>
              <input
                name="file"
                type="file"
                accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png"
              />
              <small>Leave this empty to keep the current file.</small>
            </label>
            {error && <Status type="error" message={error} />}
            <button className="primary" type="submit">
              Save file changes
            </button>
          </form>
        )}
        {ordered.length ? (
          <div className="admin-files-list">
            {ordered.map((file) => (
              <article key={file.id}>
                <div>
                  <b>{file.title}</b>
                  <span>
                    {file.fileName}
                  </span>
                  {file.description && <small>{file.description}</small>}
                </div>
                <button
                  className="edit-member"
                  type="button"
                  onClick={() => {
                    setEditing({ ...file });
                    setError("");
                  }}
                >
                  Edit
                </button>
                <button
                  className="remove-member"
                  type="button"
                  onClick={() => void remove(file)}
                >
                  Remove
                </button>
              </article>
            ))}
          </div>
        ) : (
          <p className="empty">No club documents have been published yet.</p>
        )}
      </div>
    </details>
  );
}

// The hosted upload gateway has a much smaller effective request limit than
// the storage limit.  Keep the browser-prepared file comfortably below it so
// even a detailed phone photo is accepted when it is sent on its own.
const MAX_GALLERY_UPLOAD_PHOTO_BYTES = 900 * 1024;

async function convertToGalleryWebp(file: File) {
  if (file.type === "image/webp" && file.name.toLowerCase().endsWith(".webp") && file.size <= MAX_GALLERY_UPLOAD_PHOTO_BYTES) return file;
  if (!(file.type === "image/jpeg" || file.type === "image/png" || file.type === "image/webp")) {
    throw new Error(`${file.name} is not a JPG, PNG or WebP image.`);
  }
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const longestEdge = Math.max(bitmap.width, bitmap.height);
    let targetLongestEdge = Math.min(1, 2560 / longestEdge) * longestEdge;
    const canvas = document.createElement("canvas");
    const name = `${file.name.replace(/\.[^.]+$/, "") || "gallery-photo"}.webp`;
    const qualitySteps = [0.9, 0.82, 0.74, 0.66, 0.58];
    for (let resizeAttempt = 0; resizeAttempt < 4; resizeAttempt += 1) {
      const scale = targetLongestEdge / longestEdge;
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Your browser could not prepare this image.");
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of qualitySteps) {
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", quality));
        if (!blob) continue;
        if (blob.size <= MAX_GALLERY_UPLOAD_PHOTO_BYTES) {
          return new File([blob], name, { type: "image/webp", lastModified: file.lastModified });
        }
      }
      if (targetLongestEdge <= 1400) break;
      targetLongestEdge = Math.max(1400, Math.round(targetLongestEdge * 0.8));
    }
    throw new Error(`${file.name} could not be prepared for upload. Please choose a smaller image.`);
  } finally {
    bitmap.close();
  }
}

// Send one compact photo at a time. This avoids the custom-domain gateway's
// multipart request limit entirely; the uploaded images remain sharp WebP.
const GALLERY_UPLOAD_BATCH_BYTES = 1024 * 1024;

function splitGalleryPhotos(photos: File[]) {
  const batches: File[][] = [];
  let batch: File[] = [];
  let batchBytes = 0;
  for (const photo of photos) {
    if (batch.length && batchBytes + photo.size > GALLERY_UPLOAD_BATCH_BYTES) {
      batches.push(batch);
      batch = [];
      batchBytes = 0;
    }
    batch.push(photo);
    batchBytes += photo.size;
  }
  if (batch.length) batches.push(batch);
  return batches;
}

async function readGalleryResponse(response: Response) {
  const raw = await response.text();
  let result: { album?: GalleryAlbum; error?: string } = {};
  try {
    result = raw ? JSON.parse(raw) as typeof result : {};
  } catch {
    // Cloudflare can return a plain response when a request is rejected before
    // it reaches the gallery Worker route.
  }
  if (!response.ok) {
    if (response.status === 413) {
      throw new Error("This upload was too large for the server. The album uploader will split photos into smaller batches automatically; please try again.");
    }
    throw new Error(result.error || "The album could not be published.");
  }
  return result;
}

function AdminGalleryPanel({
  albums,
  password,
  onChange,
  onMessage,
}: {
  albums: GalleryAlbum[];
  password: string;
  onChange: (albums: GalleryAlbum[]) => void;
  onMessage: (message: string) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const upload = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const originals = Array.from(new FormData(form).getAll("photos")).filter(
      (value): value is File => value instanceof File && value.size > 0,
    );
    if (originals.length > 24) {
      setError("Please upload up to 24 photos at a time.");
      return;
    }
    setSaving(true);
    setError("");
    let albumId: number | null = null;
    try {
      const converted: File[] = [];
      for (const original of originals) converted.push(await convertToGalleryWebp(original));
      const batches = converted.length ? splitGalleryPhotos(converted) : [[]];
      const sourceData = new FormData(form);
      const title = String(sourceData.get("title") ?? "");
      const description = String(sourceData.get("description") ?? "");
      let publishedAlbum: GalleryAlbum | undefined;
      for (const [batchIndex, batch] of batches.entries()) {
        const data = new FormData();
        if (batchIndex === 0) {
          data.set("title", title);
          data.set("description", description);
          data.set("eventDate", String(sourceData.get("eventDate") ?? ""));
        } else if (albumId !== null) {
          data.set("albumId", String(albumId));
        }
        batch.forEach((photo) => data.append("photos", photo));
        const response = await fetch("/api/empire/gallery", {
          method: "POST",
          headers: apiHeaders("admin", password),
          body: data,
        });
        const result = await readGalleryResponse(response);
        if (!result.album) throw new Error("The gallery did not return the published album.");
        publishedAlbum = result.album;
        albumId = result.album.id;
      }
      form.reset();
      if (!publishedAlbum) throw new Error("No photos were prepared for upload.");
      onChange([publishedAlbum, ...albums]);
      notifyEmpireDataUpdated();
      refreshAdminWorkspace("gallery", `${publishedAlbum.title} has been added to the public gallery.`);
    } catch (uploadError) {
      if (albumId !== null) {
        await fetch("/api/empire/gallery", {
          method: "DELETE",
          headers: { ...apiHeaders("admin", password), "content-type": "application/json" },
          body: JSON.stringify({ id: albumId }),
        }).catch(() => undefined);
      }
      setError(uploadError instanceof Error ? uploadError.message : "The album could not be published. Please try again.");
    } finally {
      setSaving(false);
    }
  };
  const remove = async (album: GalleryAlbum) => {
    if (!window.confirm(`Remove the album “${album.title}” and all ${album.photos.length} photos?`)) return;
    setError("");
    setRemovingId(`album-${album.id}`);
    try {
      const response = await fetch("/api/empire/gallery", {
        method: "DELETE",
        headers: { ...apiHeaders("admin", password), "content-type": "application/json" },
        body: JSON.stringify({ albumId: album.id }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "The album could not be removed.");
      onChange(albums.filter((item) => item.id !== album.id));
      notifyEmpireDataUpdated();
      onMessage(`${album.title} has been removed from the public gallery.`);
    } catch (removeError) {
      setError(removeError instanceof Error ? removeError.message : "The album could not be removed. Please try again.");
    } finally {
      setRemovingId(null);
    }
  };
  const removePhoto = async (album: GalleryAlbum, photo: GalleryPhoto) => {
    if (!window.confirm(`Remove “${photo.fileName}” from the “${album.title}” album?`)) return;
    setError("");
    setRemovingId(`photo-${photo.id}`);
    try {
      const response = await fetch("/api/empire/gallery", {
        method: "DELETE",
        headers: { ...apiHeaders("admin", password), "content-type": "application/json" },
        body: JSON.stringify({ photoId: photo.id }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || "The photo could not be removed.");
      const remainingPhotos = album.photos.filter((item) => item.id !== photo.id);
      onChange(remainingPhotos.length
        ? albums.map((item) => item.id === album.id ? { ...item, photos: remainingPhotos } : item)
        : albums.filter((item) => item.id !== album.id));
      notifyEmpireDataUpdated();
      onMessage(remainingPhotos.length
        ? `${photo.fileName} has been removed from ${album.title}.`
        : `${photo.fileName} has been removed and the empty ${album.title} album has been deleted.`);
    } catch (removeError) {
      setError(removeError instanceof Error ? removeError.message : "The photo could not be removed. Please try again.");
    } finally {
      setRemovingId(null);
    }
  };
  const updateAlbum = async (album: GalleryAlbum, body: Record<string, unknown>) => {
    setError(""); setSaving(true);
    try {
      const response=await fetch("/api/empire/gallery",{method:"PATCH",headers:{...apiHeaders("admin",password),"content-type":"application/json"},body:JSON.stringify({albumId:album.id,...body})});
      const result=await response.json() as {album?:GalleryAlbum;error?:string};
      if(!response.ok||!result.album)throw new Error(result.error||"The album could not be updated.");
      onChange(albums.map(item=>item.id===album.id?result.album!:item));notifyEmpireDataUpdated();onMessage("Gallery updated.");
    } catch(e) {setError(e instanceof Error?e.message:"The album could not be updated.");} finally {setSaving(false);}
  };
  const addPhotos = async (album:GalleryAlbum, event:React.ChangeEvent<HTMLInputElement>) => {
    const input=event.currentTarget, originals=Array.from(input.files||[]);if(!originals.length)return;
    if(originals.length>24){setError("Please add no more than 24 photos at a time.");input.value="";return;}
    setError("");setSaving(true);let updated=album;
    try {const converted:File[]=[];for(const file of originals)converted.push(await convertToGalleryWebp(file));
      for(const batch of splitGalleryPhotos(converted)){const data=new FormData();data.set("albumId",String(album.id));batch.forEach(photo=>data.append("photos",photo));const response=await fetch("/api/empire/gallery",{method:"POST",headers:apiHeaders("admin",password),body:data});const result=await readGalleryResponse(response);if(!result.album)throw new Error("The album could not be refreshed.");updated=result.album;onChange(albums.map(item=>item.id===album.id?updated:item));}
      notifyEmpireDataUpdated();onMessage("Photos added to the gallery.");
    }catch(e){setError(e instanceof Error?e.message:"The photos could not be added.");}finally{input.value="";setSaving(false);}
  };
  const moveAlbum = async (index: number, offset: number) => {
    const previousAlbumIds = albums.map((album) => album.id);
    const albumIds = [...previousAlbumIds];
    [albumIds[index], albumIds[index + offset]] = [albumIds[index + offset], albumIds[index]];
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/empire/gallery", {
        method: "PATCH",
        headers: { ...apiHeaders("admin", password), "content-type": "application/json" },
        body: JSON.stringify({ action: "album-order", albumIds, previousAlbumIds }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "The album order could not be saved.");
      onChange(data.albums);
      onMessage("The public gallery album order has been saved.");
      notifyEmpireDataUpdated();
    } catch (error) {
      setError(error instanceof Error ? error.message : "The album order could not be saved.");
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="gallery-admin-stack">
      <form className="admin-card gallery-upload-form" onSubmit={upload}>
        <p className="eyebrow">Public gallery</p>
        <h2>Create a photo album</h2>
        <p className="admin-panel-help">JPG and PNG photos are converted to high-quality WebP before upload. Large photos are sized for fast viewing while keeping a crisp image. Bigger albums are uploaded in safe batches automatically.</p>
        <label>Album title<input name="title" required maxLength={160} placeholder="e.g. 2026 Open Day" /></label>
        <label>Short description <span className="optional-label">(optional)</span><textarea name="description" maxLength={500} placeholder="A little about the day or occasion" /></label>
        <label>Event date <span>(optional)</span><input name="eventDate" type="date" /></label>
        <label>Choose photos <span>(optional)</span><input name="photos" type="file" multiple accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" /><small>Up to 24 photos at a time. Each photo is converted to WebP before upload and can be up to 15MB.</small></label>
        {error && <Status type="error" message={error} />}
        <button className="primary" type="submit" disabled={saving}>{saving ? "Preparing and publishing photos…" : "Publish photo album"}</button>
      </form>
      <section className="admin-card gallery-admin-albums">
        <p className="eyebrow">Published albums</p>
        <h2>Gallery management</h2>
        {albums.length ? <div className="admin-files-list">{albums.map((album, albumIndex) => (
          <article className="gallery-admin-album" key={album.id}>
            <div className="gallery-admin-album-heading">
              <div><b>{album.title}</b><span>{album.photos.length} {album.photos.length === 1 ? "photo" : "photos"}</span>{album.description && <small>{album.description}</small>}</div>
              <div className="album-order-controls" aria-label={`Order for ${album.title}`}>
                <button type="button" disabled={saving || albumIndex === 0} onClick={() => void moveAlbum(albumIndex, -1)}>Move album earlier</button>
                <button type="button" disabled={saving || albumIndex === albums.length - 1} onClick={() => void moveAlbum(albumIndex, 1)}>Move album later</button>
              </div>
              <details className="album-details-editor">
                <summary>Edit album</summary>
                <form onSubmit={(event) => {
                  event.preventDefault();
                  const data = Object.fromEntries(new FormData(event.currentTarget));
                  void updateAlbum(album, { action: "edit", ...data });
                }}>
                  <label>Album title<input name="title" defaultValue={album.title} required maxLength={160} /></label>
                  <label>Description<textarea name="description" defaultValue={album.description} maxLength={500} /></label>
                  <label>Event date<input name="eventDate" type="date" defaultValue={album.eventDate} /></label>
                  <button type="submit" disabled={saving}>Save album details</button>
                </form>
              </details>
              <label>Add photos<input type="file" multiple accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" disabled={saving} onChange={event=>void addPhotos(album,event)}/></label><button className="remove-member" type="button" disabled={removingId !== null} onClick={() => void remove(album)}>{removingId === `album-${album.id}` ? "Deleting…" : "Delete album"}</button>
            </div>
            <div className="gallery-admin-photo-grid" aria-label={`${album.title} photos`}>
              {album.photos.map((photo, index) => (
                <figure className="gallery-admin-photo" key={photo.id}>
                  <img src={photo.imageUrl} alt={photo.fileName} />
                  <figcaption>
                    <span title={photo.fileName}>{photo.fileName}</span>
                    <button type="button" disabled={saving || index === 0} onClick={() => { const ids=album.photos.map(item=>item.id); [ids[index-1],ids[index]]=[ids[index],ids[index-1]]; void updateAlbum(album,{action:"order",photoIds:ids}); }}>Move earlier</button>
                    <button type="button" disabled={saving || index === album.photos.length-1} onClick={() => { const ids=album.photos.map(item=>item.id); [ids[index],ids[index+1]]=[ids[index+1],ids[index]]; void updateAlbum(album,{action:"order",photoIds:ids}); }}>Move later</button>
                    <button type="button" disabled={saving || album.photos[0]?.id === photo.id} onClick={()=>void updateAlbum(album,{action:"cover",photoId:photo.id})}>{album.photos[0]?.id === photo.id ? "Main photo" : "Use as main photo"}</button>
                    <button className="remove-member" type="button" disabled={removingId !== null} onClick={() => void removePhoto(album, photo)}>{removingId === `photo-${photo.id}` ? "Deleting…" : "Delete photo"}</button>
                  </figcaption>
                </figure>
              ))}
            </div>
          </article>
        ))}</div> : <p className="empty">No photo albums have been published yet.</p>}
      </section>
    </div>
  );
}

function AdminBookings({ password, members }: { password: string; members: PlayerMember[] }) {
  const [date, setDate] = useState(today());
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [selected, setSelected] = useState<{rink:number; slots:string[]}|null>(null);
  const [memberId, setMemberId] = useState("");
  const [bookingType, setBookingType] = useState("Roll Up");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    try {
      const response = await fetch(`/api/empire/bookings?date=${date}`, { headers: apiHeaders("admin", password) });
      if (!response.ok) throw new Error();
      setBookings((await response.json()).bookings ?? []);
      setError("");
    } catch { setError("Bookings could not be loaded."); }
  }, [date, password]);
  useEffect(() => { const timer = window.setTimeout(() => void refresh(), 0); return () => window.clearTimeout(timer); }, [refresh]);
  const remove = async (booking: Booking) => {
    if (!window.confirm(`Remove ${booking.bookingName} from rink ${booking.rinkNumber}?`)) return;
    try {
      const response = await fetch("/api/empire/bookings", { method: "DELETE", headers: { ...apiHeaders("admin", password), "content-type": "application/json" }, body: JSON.stringify({ id: booking.id }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Booking could not be removed.");
      await refresh();
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Booking could not be removed."); }
  };
  async function book(event:FormEvent<HTMLFormElement>) {
    event.preventDefault(); if(!selected) return;
    const member=members.find(m=>m.id===Number(memberId)); if(!member){setError("Choose a member.");return;}
    try {const response=await fetch("/api/empire/bookings",{method:"POST",headers:{...apiHeaders("admin",password),"content-type":"application/json"},body:JSON.stringify({bookingDate:date,rinkNumber:selected.rink,timeSlots:selected.slots,memberId:member.id,bookingName:member.name,bookingType})});const result=await response.json();if(!response.ok)throw new Error(result.error||"Could not save bookings.");setMessage(`Booked rink ${selected.rink}: ${selected.slots.join(", ")}.`);setSelected(null);setError("");await refresh();}catch(e){setError(e instanceof Error?e.message:"Could not save bookings.");}
  }
  return <section className="admin-card"><p className="eyebrow">Rink bookings</p><h2>Manage bookings</h2><p>Select one or more sessions on a rink, or remove an existing booking. Fixtures are managed in Fixtures.</p><label>Date <input type="date" value={date} onChange={event=>{setDate(event.target.value);setSelected(null)}} /></label>{error&&<Status type="error" message={error}/ >}{message&&<Status message={message}/ >}
  <div className="booking-scroll"><table><thead><tr><th>Time</th>{[1,2,3,4,5,6].map(rink=><th key={rink}>Rink {rink}</th>)}</tr></thead><tbody>{timeSlots.map(slot=><tr key={slot}><th>{slot}</th>{[1,2,3,4,5,6].map(rink=>{const booking=bookings.find(item=>item.rinkNumber===rink&&item.timeSlot===slot);const checked=selected?.rink===rink&&selected.slots.includes(slot);return <td key={rink}><button type="button" className={booking?'taken':checked?'available selected-slot':'available'} aria-pressed={booking?undefined:checked} disabled={!!booking&&!booking.canCancel} onClick={()=>{if(booking){if(booking.canCancel)void remove(booking);return}setMessage("");setSelected(current=>{if(!current||current.rink!==rink)return {rink,slots:[slot]};const slots=current.slots.includes(slot)?current.slots.filter(value=>value!==slot):[...current.slots,slot];return slots.length?{rink,slots}:null})}}>{booking?<><b>{booking.bookingName}</b><span>{booking.canCancel?'Remove':'Unavailable'}</span></>:checked?'✓ Selected':'Available'}</button></td>})}</tr>)}</tbody></table></div>
  {selected&&<form className="booking-form" onSubmit={book}><div><b>Rink {selected.rink}</b><span>{selected.slots.join(', ')} · {displayDate(date)}</span></div><label>Member<select required value={memberId} onChange={event=>setMemberId(event.target.value)}><option value="">Choose a member</option>{members.map(member=><option key={member.id} value={member.id}>{member.name}</option>)}</select></label><label>Booking type<select value={bookingType} onChange={event=>setBookingType(event.target.value)}><option>Roll Up</option><option>League</option><option>Competition</option><option>Neutral</option></select></label><button className="primary">Confirm booking</button><button type="button" onClick={()=>setSelected(null)}>Clear selection</button></form>}</section>;
}

function AdminPlayerRequestOverview({
  password,
  onMessage,
}: {
  password: string;
  onMessage: (message: string) => void;
}) {
  const [requests, setRequests] = useState<PlayerRequest[]>([]);
  const [editing, setEditing] = useState<PlayerRequest | null>(null);
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/empire/player-requests", {
        headers: apiHeaders("admin", password),
      });
      if (!response.ok) throw new Error("Player request request failed");
      const result = await response.json();
      setRequests(result.requests ?? []);
      setError("");
    } catch {
      setError("We could not load the player sign-up sheets.");
    }
  }, [password]);
  useEffect(() => {
    const handleUpdate = () => void refresh();
    const timer = window.setTimeout(handleUpdate, 0);
    window.addEventListener(EMPIRE_DATA_UPDATED_EVENT, handleUpdate);
    window.addEventListener("focus", handleUpdate);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(EMPIRE_DATA_UPDATED_EVENT, handleUpdate);
      window.removeEventListener("focus", handleUpdate);
    };
  }, [refresh]);
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editing) return;
    setError("");
    try {
      const values = Object.fromEntries(new FormData(event.currentTarget));
      const response = await fetch("/api/empire/player-requests", {
        method: "PUT",
        headers: {
          ...apiHeaders("admin", password),
          "content-type": "application/json",
        },
        body: JSON.stringify({ id: editing.id, ...values }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error || "The player sign-up sheet could not be updated.");
        return;
      }
      setRequests((current) =>
        current.map((request) =>
          request.id === editing.id ? result.request : request,
        ),
      );
      setEditing(null);
      onMessage(`${result.request.match} has been updated for members.`);
      notifyEmpireDataUpdated();
    } catch {
      setError("The player sign-up sheet could not be updated. Please try again.");
    }
  };
  const remove = async (request: PlayerRequest) => {
    if (!window.confirm(`Remove ${request.match} from the members area?`)) return;
    setError("");
    try {
      const response = await fetch("/api/empire/player-requests", {
        method: "DELETE",
        headers: {
          ...apiHeaders("admin", password),
          "content-type": "application/json",
        },
        body: JSON.stringify({ id: request.id }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error || "The player sign-up sheet could not be removed.");
        return;
      }
      setRequests((current) => current.filter((item) => item.id !== request.id));
      if (editing?.id === request.id) setEditing(null);
      onMessage(`${request.match} has been removed from the members area.`);
      notifyEmpireDataUpdated();
    } catch {
      setError("The player sign-up sheet could not be removed. Please try again.");
    }
  };
  const removeName = async (request: PlayerRequest, name: string, memberId?: number, index?: number) => {
    if (!window.confirm(`Remove ${name} from ${request.match}?`)) return;
    try {
      const response = await fetch("/api/empire/player-requests", { method: "PUT", headers: { ...apiHeaders("admin", password), "content-type": "application/json" }, body: JSON.stringify(memberId === undefined ? { id: request.id, action: "removeLegacy", index, name } : { id: request.id, action: "removeSignup", memberId }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "The name could not be removed.");
      setRequests((current) => current.map((item) => item.id === request.id ? result.request : item));
      notifyEmpireDataUpdated();
    } catch (failure) { setError(failure instanceof Error ? failure.message : "The name could not be removed."); }
  };
  return (
    <details className="admin-files-tab admin-requests-tab" open>
      <summary>
        <span className="eyebrow">Player availability</span>
        <b>Member sign-up sheets</b>
        <span className="members-count">{requests.length} sheets</span>
      </summary>
      <div className="admin-files-panel">
        <p className="admin-panel-help">
          Changes here are reflected in the Players required section of the
          members area.
        </p>
        {error && !editing && <Status type="error" message={error} />}
        {editing && (
          <form className="file-edit-form" onSubmit={save}>
            <div className="member-edit-heading">
              <b>Edit {editing.match}</b>
              <button
                type="button"
                className="text-button"
                onClick={() => setEditing(null)}
              >
                Cancel
              </button>
            </div>
            <label>
              Match
              <input
                name="match"
                value={editing.match}
                onChange={(event) =>
                  setEditing({ ...editing, match: event.target.value })
                }
                required
                maxLength={160}
              />
            </label>
            <div className="form-columns">
              <label>
                Match date
                <input
                  name="date"
                  type="date"
                  value={editing.date}
                  onChange={(event) =>
                    setEditing({ ...editing, date: event.target.value })
                  }
                  required
                />
              </label>
              <label>
                Players required
                <input
                  name="playersRequired"
                  type="number"
                  min="1"
                  max="40"
                  value={editing.playersRequired}
                  onChange={(event) =>
                    setEditing({
                      ...editing,
                      playersRequired: Number(event.target.value),
                    })
                  }
                  required
                />
              </label>
            </div>
            <div className="form-columns"><label>Start time<input name="time" type="time" value={editing.time??''} onChange={event=>setEditing({...editing,time:event.target.value})} /></label><label>Home / away<select name="venue" value={editing.venue??''} onChange={event=>setEditing({...editing,venue:event.target.value})}><option value="">Not recorded</option><option>Home</option><option>Away</option><option>Split</option></select></label></div>
            {error && <Status type="error" message={error} />}
            <button className="primary" type="submit">
              Save sign-up changes
            </button>
          </form>
        )}
        {requests.length ? (
          <div className="admin-files-list">
            {requests.map((request) => (
              <article key={request.id}>
                <div>
                  <b>{request.match}</b>
                  <span>
                    {displayDate(request.date)} · {request.time} · {request.venue} · {request.names.length}/{request.playersRequired} names
                  </span>
                  {request.legacyNames?.map((name, index) => <div key={`legacy-${index}`}><span>{name} (earlier entry) </span><button className="text-button" type="button" onClick={() => void removeName(request, name, undefined, index)}>Remove name</button></div>)}
                  {request.registered?.map((entry) => <div key={entry.memberId}><span>{entry.name} </span><button className="text-button" type="button" onClick={() => void removeName(request, entry.name, entry.memberId)}>Remove name</button></div>)}
                </div>
                <button
                  className="edit-member"
                  type="button"
                  onClick={() => {
                    setEditing({ ...request });
                    setError("");
                  }}
                >
                  Edit
                </button>
                <button
                  className="remove-member"
                  type="button"
                  onClick={() => void remove(request)}
                >
                  Remove
                </button>
              </article>
            ))}
          </div>
        ) : (
          <p className="empty">No player sign-up sheets have been created yet.</p>
        )}
      </div>
    </details>
  );
}

function formatJoinedDate(value: string) {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? "—"
    : new Intl.DateTimeFormat("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      }).format(parsed);
}

function formatDateOfBirth(value?: string) {
  if (!value) return "—";
  const parsed = new Date(`${value}T12:00:00`);
  return Number.isNaN(parsed.getTime())
    ? "—"
    : new Intl.DateTimeFormat("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      }).format(parsed);
}

function SecuritySettings({
  onMessage,
  onAccessRevoked,
}: {
  onMessage: (message: string) => void;
  onAccessRevoked: () => void;
}) {
  const [access] = useState<Access>("admin");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const updatePassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    if (password.length < 12) {
      setError("Use at least 12 characters for the new password.");
      return;
    }
    if (password !== confirmPassword) {
      setError("The two new passwords do not match.");
      return;
    }
    setSaving(true);
    try {
      const response = await fetch("/api/empire/auth", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ access, password }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error || "We could not update that password.");
        return;
      }
      setPassword("");
      setConfirmPassword("");
      onMessage("Admin password updated. The admin area will need to sign in again.");
      onAccessRevoked();
    } catch {
      setError("We could not update that password. Please try again.");
    } finally {
      setSaving(false);
    }
  };
  return (
    <form className="admin-card security-card" onSubmit={updatePassword}>
      <p className="eyebrow">Security</p>
      <h2>Update the admin password</h2>
      <p>Members now use their own four-digit codes. Use a unique admin password of at least 12 characters; changing it signs the admin area out on other devices.</p>
      <label>
        New password
        <input value={password} onChange={(event) => setPassword(event.target.value)} type="password" minLength={12} maxLength={256} autoComplete="new-password" required />
      </label>
      <label>
        Confirm new password
        <input value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} type="password" minLength={12} maxLength={256} autoComplete="new-password" required />
      </label>
      {error && <Status type="error" message={error} />}
      <button className="primary" disabled={saving}>{saving ? "Updating…" : "Update password"}</button>
    </form>
  );
}
function NewsAdminPanel({
  password,
  onMessage,
}: {
  password: string;
  onMessage: (message: string) => void;
}) {
  const [items, setItems] = useState<NewsItem[]>([]);
  const [editing, setEditing] = useState<NewsItem | null>(null);
  const [error, setError] = useState("");
  const headers = useMemo(() => apiHeaders("admin", password), [password]);
  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/empire/news", { headers });
      if (!response.ok) throw new Error("News request failed");
      setItems((await response.json()).news ?? []);
      setError("");
    } catch {
      setError("We could not load the live stories. Please try again.");
    }
  }, [headers]);
  useEffect(() => {
    const handleUpdate = () => void refresh();
    const timer = window.setTimeout(handleUpdate, 0);
    window.addEventListener(EMPIRE_DATA_UPDATED_EVENT, handleUpdate);
    window.addEventListener("focus", handleUpdate);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(EMPIRE_DATA_UPDATED_EVENT, handleUpdate);
      window.removeEventListener("focus", handleUpdate);
    };
  }, [refresh]);
  const saveStory = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    setError("");
    const form = new FormData(formElement);
    const isEditing = Boolean(editing);
    if (editing) form.set("id", String(editing.id));
    try {
      const response = await fetch("/api/empire/news", {
        method: isEditing ? "PUT" : "POST",
        headers,
        body: form,
      });
      const result = await response.json();
      if (!response.ok) {
        setError(
          result.error ||
            `The news story could not be ${isEditing ? "updated" : "published"}.`,
        );
        return;
      }
      formElement.reset();
      refreshAdminWorkspace(
        "news",
        isEditing
          ? `“${result.news.title}” is updated on the News page.`
          : `“${result.news.title}” is now live on the News page.`,
      );
      return;
    } catch {
      setError(
        `The news story could not be ${isEditing ? "updated" : "published"}. Please try again.`,
      );
    }
  };
  const remove = async (id: number) => {
    if (!window.confirm("Remove this story from the News page?")) return;
    try {
      const response = await fetch("/api/empire/news", {
        method: "DELETE",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ id }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error || "The news story could not be removed.");
        return;
      }
      setItems((current) => current.filter((item) => item.id !== id));
      if (editing?.id === id) setEditing(null);
      onMessage("The news story has been removed from the website.");
      notifyEmpireDataUpdated();
    } catch {
      setError("The news story could not be removed. Please try again.");
    }
  };
  return (
    <section className="news-admin">
      <form key={editing?.id ?? "new"} onSubmit={saveStory}>
        <p className="eyebrow">Newsroom</p>
        <div className="news-form-heading">
          <h2>{editing ? "Edit a story" : "Publish a story"}</h2>
          {editing && (
            <button
              type="button"
              className="text-button"
              onClick={() => setEditing(null)}
            >
              Cancel
            </button>
          )}
        </div>
        <p className="form-help">
          {editing
            ? "Update the story and the public News page will use the new version."
            : "Give members and visitors something memorable to discover."}
        </p>
        <label>
          Headline
          <input
            name="title"
            required
            maxLength={160}
            defaultValue={editing?.title ?? ""}
            placeholder="e.g. Empire pair reach the county final"
          />
        </label>
        <div className="form-columns">
          <label>
            News style
            <select
              name="category"
              defaultValue={editing?.category ?? "Club life"}
            >
              <option>Club life</option>
              <option>On the green</option>
              <option>Match day</option>
              <option>Welcome</option>
              <option>Celebration</option>
            </select>
          </label>
          <label>
            Colour mood
            <select name="accent" defaultValue={editing?.accent ?? "gold"}>
              <option value="gold">Empire gold</option>
              <option value="green">Green day</option>
              <option value="red">Club red</option>
              <option value="navy">Navy night</option>
            </select>
          </label>
        </div>
        <label className="news-image-field">
          {editing ? "Replace story image" : "Story image"}
          <input
            name="image"
            type="file"
            accept="image/jpeg,image/png,image/webp"
          />
          <small>
            {editing
              ? "Leave this empty to keep the current image."
              : "Upload a sharp, high-quality image — avoid blurry, dark or pixelated photos. Landscape images work best."}
          </small>
        </label>
        {editing?.imageUrl && (
          <label className="checkbox-field">
            <input name="removeImage" type="checkbox" />
            Remove the current image
          </label>
        )}
        <label>
          Short introduction
          <textarea
            name="summary"
            required
            maxLength={320}
            defaultValue={editing?.summary ?? ""}
            placeholder="A punchy two-line introduction for the story card."
          />
        </label>
        <label>
          Full story
          <textarea
            name="body"
            required
            maxLength={2000}
            defaultValue={editing?.body ?? ""}
            placeholder="Share the detail, names, score or invitation."
          />
        </label>
        <button className="primary" type="submit">
          {editing ? "Save story changes" : "Publish to News"}
        </button>
        {error && <Status type="error" message={error} />}
      </form>
      <div className="news-admin-list">
        <div className="news-admin-list-head">
          <div>
            <p className="eyebrow">Live stories</p>
            <h3>On the website now</h3>
          </div>
          <span>{items.length}</span>
        </div>
        {items.length ? (
          items.map((item) => (
            <article key={item.id}>
              <span className={`news-admin-icon news-accent-${item.accent}`}>
                {item.imageUrl ? (
                  <img
                    src={item.imageUrl}
                    alt={item.title}
                    sizes="(max-width: 680px) 90vw, 360px"
                    loading="lazy"
                    decoding="async"
                  />
                ) : (
                  "EB"
                )}
              </span>
              <div>
                <b>{item.title}</b>
                <small>
                  {item.category} · {displayNewsDate(item.publishedAt)}
                </small>
              </div>
              <button
                type="button"
                className="edit-member"
                onClick={() => {
                  setEditing(item);
                  setError("");
                }}
              >
                Edit
              </button>
              <button
                type="button"
                onClick={() => void remove(item.id)}
                aria-label={`Remove ${item.title}`}
              >
                Remove
              </button>
            </article>
          ))
        ) : (
          <p className="empty">No stories published yet.</p>
        )}
      </div>
    </section>
  );
}
function SponsorAdminPanel({
  password,
  onMessage,
}: {
  password: string;
  onMessage: (message: string) => void;
}) {
  const [sponsors, setSponsors] = useState<Array<{
    id: number;
    title: string;
    description: string;
    website: string;
    logoUrl: string;
  }>>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const headers = useMemo(() => apiHeaders("admin", password), [password]);
  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/empire/sponsors", { headers });
      if (!response.ok) throw new Error("Sponsor request failed");
      setSponsors((await response.json()).sponsors ?? []);
      setError("");
    } catch {
      setError("We could not load the sponsor list.");
    }
  }, [headers]);
  useEffect(() => {
    const timer = window.setTimeout(() => void refresh(), 0);
    return () => window.clearTimeout(timer);
  }, [refresh]);
  const addSponsor = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    setError("");
    setBusy(true);
    try {
      const response = await fetch("/api/empire/sponsors", {
        method: "POST",
        headers,
        body: new FormData(formElement),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error || "The sponsor could not be added.");
        return;
      }
      formElement.reset();
      refreshAdminWorkspace("sponsors", `${result.sponsor.title} has been added to the Sponsors page.`);
      return;
    } catch {
      setError("The sponsor could not be added. Please try again.");
    } finally {
      setBusy(false);
    }
  };
  const removeSponsor = async (sponsor: { id: number; title: string }) => {
    if (!window.confirm(`Remove ${sponsor.title} from the Sponsors page?`)) return;
    setError("");
    try {
      const response = await fetch("/api/empire/sponsors", {
        method: "DELETE",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ id: sponsor.id }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error || "The sponsor could not be removed.");
        return;
      }
      onMessage(`${sponsor.title} has been removed from the Sponsors page.`);
      refreshAdminWorkspace("sponsors", `${sponsor.title} has been removed from the Sponsors page.`);
    } catch {
      setError("The sponsor could not be removed. Please try again.");
    }
  };
  return (
    <section className="admin-card sponsor-admin" aria-labelledby="sponsor-admin-heading">
      <p className="eyebrow">Sponsors</p>
      <h2 id="sponsor-admin-heading">Add a sponsor</h2>
      <p className="form-help">Add a sponsor name and short description. A logo and website are optional. Sponsors appear on the public site as soon as they are saved.</p>
      <form onSubmit={addSponsor}>
        <label>
          Sponsor name
          <input name="title" required maxLength={160} disabled={busy} />
        </label>
        <label>
          Short description
          <textarea name="description" required maxLength={500} disabled={busy} />
        </label>
        <label>
          Website address <span>(optional)</span>
          <input name="website" type="url" placeholder="https://example.com" maxLength={300} disabled={busy} />
        </label>
        <label>
          Sponsor logo <span>(optional)</span>
          <input name="logo" type="file" accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" disabled={busy} />
        </label>
        <button className="primary" type="submit" disabled={busy}>{busy ? "Adding sponsor…" : "Add sponsor"}</button>
      </form>
      {error && <Status type="error" message={error} />}
      <div className="sponsor-admin-list">
        <h3>{sponsors.length ? "All club sponsors" : "No sponsors yet"}</h3>
        {sponsors.map((sponsor) => (
          <article key={sponsor.id}>
            {sponsor.logoUrl ? <img src={sponsor.logoUrl} alt="" /> : <span aria-hidden="true" />}
            <div>
              <b>{sponsor.title}</b>
              <span>{sponsor.description}</span>
              {sponsor.website && <a href={sponsor.website} target="_blank" rel="noopener noreferrer">Open website ↗</a>}
            </div>
            <button type="button" onClick={() => void removeSponsor(sponsor)}>Delete sponsor</button>
          </article>
        ))}
      </div>
    </section>
  );
}

function FixtureImportPanel({
  password,
  onMessage,
}: {
  password: string;
  onMessage: (message: string) => void;
}) {
  const [fixtures, setFixtures] = useState<Fixture[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [editingResult, setEditingResult] = useState<number | null>(null);
  const [resultDraft, setResultDraft] = useState("");
  const headers = useMemo(() => apiHeaders("admin", password), [password]);
  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/empire/fixtures", { headers });
      if (!response.ok) throw new Error("Fixture request failed");
      setFixtures((await response.json()).fixtures ?? []);
    } catch {
      setError("We could not load the fixture list.");
    }
  }, [headers]);
  useEffect(() => {
    const timer = window.setTimeout(() => void refresh(), 0);
    return () => window.clearTimeout(timer);
  }, [refresh]);
  const upload = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    setError("");
    const file = new FormData(formElement).get("fixtureFile");
    if (!(file instanceof File) || !file.size) {
      setError("Choose the fixture spreadsheet first.");
      return;
    }
    setBusy(true);
    try {
      const fixtureRows = await parseFixtureSpreadsheet(file);
      const response = await fetch("/api/empire/fixtures", {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ fixtures: fixtureRows }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error || "The fixture spreadsheet could not be imported.");
        return;
      }
      formElement.reset();
      refreshAdminWorkspace(
        "fixtures",
        `${result.imported} ${result.imported === 1 ? "fixture has" : "fixtures have"} been published and the required rinks are reserved.`,
      );
      return;
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "The fixture spreadsheet could not be read.");
    } finally {
      setBusy(false);
    }
  };
  const remove = async (fixture: Fixture) => {
    if (!window.confirm(`Remove Empire v ${fixture.opponent} on ${displayDate(fixture.date)} and release its rinks?`)) return;
    setError("");
    try {
      const response = await fetch("/api/empire/fixtures", {
        method: "DELETE",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ id: fixture.id }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error || "The fixture could not be removed.");
        return;
      }
      onMessage(`Empire v ${fixture.opponent} has been removed and its rinks are available again.`);
      notifyEmpireDataUpdated();
      await refresh();
    } catch {
      setError("The fixture could not be removed.");
    }
  };
  const saveResult = async (fixture: Fixture) => {
    setError("");
    try {
      const response = await fetch("/api/empire/fixtures", {
        method: "PUT",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ id: fixture.id, result: resultDraft }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error || "The fixture result could not be saved.");
        return;
      }
      setFixtures((current) =>
        current.map((item) => (item.id === fixture.id ? result.fixture : item)),
      );
      setEditingResult(null);
      refreshAdminWorkspace(
        "fixtures",
        result.fixture.result
          ? `Result for Empire v ${fixture.opponent} has been published.`
          : `Result for Empire v ${fixture.opponent} has been cleared.`,
      );
      return;
    } catch {
      setError("The fixture result could not be saved. Please try again.");
    }
  };
  return (
    <section className="fixture-import-panel" aria-labelledby="fixture-import-heading">
      <ManualFixture onSaved={async()=>{await refresh();notifyEmpireDataUpdated()}} />
      <div className="fixture-import-copy">
        <p className="eyebrow">Fixtures</p>
        <h2 id="fixture-import-heading">Import league fixtures</h2>
        <p>Upload one Excel workbook. Every row is checked before anything is added, then the listed rinks are reserved automatically.</p>
      </div>
      <form onSubmit={upload} className="fixture-import-form">
        <label>
          Excel fixture sheet
          <input name="fixtureFile" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" required disabled={busy} />
        </label>
        <p className="fixture-import-help">Headings: Date, Time, Opponent, Which League of competition, Which rinks needed. Use a number (for example, 4) for any four free rinks, or a list such as 1, 3, 5 for specific rinks.</p>
        <button className="primary" type="submit" disabled={busy}>{busy ? "Checking fixture sheet…" : "Import fixtures and reserve rinks"}</button>
      </form>
      {error && <Status type="error" message={error} />}
      <div className="fixture-admin-list">
        <div>
          <p className="eyebrow">Published fixtures</p>
          <h3>{fixtures.length ? `${fixtures.length} in the list` : "No fixtures published yet"}</h3>
        </div>
        {fixtures.length ? (
          <ul>
            {fixtures.map((fixture) => (
              <li key={fixture.id}>
                <div>
                  <b>Empire v {fixture.opponent}</b>
                  <span>{displayDate(fixture.date)} · {fixture.time} · {fixture.competition} · {fixture.rinkCount} {fixture.rinkCount === 1 ? "rink" : "rinks"}</span>
                  {fixture.result && <span className="fixture-admin-result">Result: {fixture.result}</span>}
                </div>
                <div className="fixture-admin-actions">
                  <button
                    type="button"
                    className="edit-member"
                    onClick={() => {
                      setEditingResult(fixture.id);
                      setResultDraft(fixture.result);
                    }}
                  >
                    {fixture.result ? "Edit result" : "Add result"}
                  </button>
                  <button type="button" onClick={() => void remove(fixture)}>Remove</button>
                </div>
                {editingResult === fixture.id && (
                  <form className="fixture-result-form" onSubmit={(event) => {
                    event.preventDefault();
                    void saveResult(fixture);
                  }}>
                    <label>
                      Result
                      <input
                        value={resultDraft}
                        onChange={(event) => setResultDraft(event.target.value)}
                        maxLength={120}
                        placeholder="e.g. Won 64–51"
                        autoFocus
                      />
                    </label>
                    <button className="primary" type="submit">Publish result</button>
                    <button className="text-button" type="button" onClick={() => setEditingResult(null)}>Cancel</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  );
}

function AdminCommitteePanel({
  members,
  password,
}: {
  members: CommitteeMember[];
  password: string;
}) {
  const [editing, setEditing] = useState<number | null>(null);
  const newOrder = Math.min(members.length + 1, 20);
  const [draft, setDraft] = useState({ role: "", name: "", phone: "", sortOrder: newOrder });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const headers = useMemo(() => apiHeaders("admin", password), [password]);

  const beginEdit = (member: CommitteeMember) => {
    setEditing(member.id);
    setDraft({ role: member.role, name: member.name, phone: member.phone, sortOrder: member.sortOrder });
    setError("");
  };

  const save = async (event: FormEvent<HTMLFormElement>, id?: number) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const response = await fetch("/api/empire/committee", {
        method: id ? "PUT" : "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify(id ? { id, ...draft } : draft),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error || "The committee record could not be saved.");
        return;
      }
      refreshAdminWorkspace(
        "committee",
        id
          ? `${result.member.name} has been updated on the Contact page.`
          : `${result.member.name} has been added to the committee list.`,
      );
    } catch {
      setError("The committee record could not be saved. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (member: CommitteeMember) => {
    if (!window.confirm(`Remove ${member.name} from the committee list?`)) return;
    setError("");
    setBusy(true);
    try {
      const response = await fetch("/api/empire/committee", {
        method: "DELETE",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ id: member.id }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error || "The committee record could not be removed.");
        return;
      }
      refreshAdminWorkspace("committee", `${member.name} has been removed from the committee list.`);
    } catch {
      setError("The committee record could not be removed. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="committee-admin-panel">
      <div className="committee-admin-intro">
        <p className="eyebrow">Contact · Club committee</p>
        <h2>Manage committee members</h2>
        <p>
          These saved records feed the committee list shown at the bottom of the public Contact page.
          Update a role, name, public contact number or display order. The lowest order appears first.
        </p>
      </div>
      <form className="admin-card committee-admin-form" onSubmit={(event) => void save(event)}>
        <p className="eyebrow">Committee management</p>
        <h2>Add a committee member</h2>
        <div className="form-columns">
          <label>
            Role
            <input
              value={editing === null ? draft.role : ""}
              onChange={(event) => setDraft({ ...draft, role: event.target.value })}
              placeholder="e.g. Chairman"
              required
              maxLength={160}
              disabled={editing !== null || busy}
            />
          </label>
          <label>
            Name
            <input
              value={editing === null ? draft.name : ""}
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              placeholder="Full name"
              required
              maxLength={120}
              disabled={editing !== null || busy}
            />
          </label>
        </div>
        <label>
          Public contact number <span>(optional)</span>
          <input
            value={editing === null ? draft.phone : ""}
            onChange={(event) => setDraft({ ...draft, phone: event.target.value })}
            type="tel"
            placeholder="e.g. 07872 111577"
            maxLength={40}
            disabled={editing !== null || busy}
          />
        </label>
        <label>
          Display order (1 is first)
          <select value={editing === null ? draft.sortOrder : newOrder} disabled={editing !== null || busy} onChange={(event) => setDraft({ ...draft, sortOrder: Number(event.target.value) })}>
            {Array.from({ length: 20 }, (_, index) => <option key={index + 1}>{index + 1}</option>)}
          </select>
        </label>
        <button className="primary" type="submit" disabled={editing !== null || busy}>
          Add to committee
        </button>
      </form>
      {error && <Status type="error" message={error} />}
      <div className="committee-admin-list">
        <div className="committee-admin-list-heading">
          <div>
            <p className="eyebrow">Currently shown on Contact</p>
            <h3>{members.length ? `${members.length} committee records` : "No committee members yet"}</h3>
          </div>
          <span>Changes are saved to the public committee list.</span>
        </div>
        {members.length ? (
          <div className="committee-admin-grid">
            {members.map((member) => (
              <article key={member.id}>
                {editing === member.id ? (
                  <form onSubmit={(event) => void save(event, member.id)}>
                    <label>
                      Role
                      <input value={draft.role} onChange={(event) => setDraft({ ...draft, role: event.target.value })} required maxLength={160} disabled={busy} />
                    </label>
                    <label>
                      Name
                      <input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} required maxLength={120} disabled={busy} />
                    </label>
                    <label>
                      Public contact number <span>(optional)</span>
                      <input value={draft.phone} onChange={(event) => setDraft({ ...draft, phone: event.target.value })} type="tel" maxLength={40} disabled={busy} />
                    </label>
                    <label>
                      Display order (1 is first)
                      <select value={draft.sortOrder} disabled={busy} onChange={(event) => setDraft({ ...draft, sortOrder: Number(event.target.value) })}>
                        {(member.sortOrder < 1 || member.sortOrder > 20) &&
                          <option value={member.sortOrder}>Keep existing order ({member.sortOrder})</option>}
                        {Array.from({ length: 20 }, (_, index) => <option key={index + 1}>{index + 1}</option>)}
                      </select>
                    </label>
                    <div className="committee-admin-actions">
                      <button className="primary" type="submit" disabled={busy}>Save changes</button>
                      <button className="text-button" type="button" onClick={() => { setEditing(null); setDraft({ role: "", name: "", phone: "", sortOrder: newOrder }); }} disabled={busy}>Cancel</button>
                    </div>
                  </form>
                ) : (
                  <>
                    <b>{member.role}</b>
                    <strong>{member.name}</strong>
                    {member.phone && <a href={`tel:${member.phone.replaceAll(" ", "")}`}>{member.phone}</a>}
                    <small>Display order {member.sortOrder}</small>
                    <div className="committee-admin-actions">
                      <button className="edit-member" type="button" onClick={() => beginEdit(member)} disabled={busy}>Edit</button>
                      <button className="remove-member" type="button" onClick={() => void remove(member)} disabled={busy}>Remove</button>
                    </div>
                  </>
                )}
              </article>
            ))}
          </div>
        ) : (
          <p className="empty">Add the first committee member above.</p>
        )}
      </div>
    </section>
  );
}

function AdminZone({
  password,
  onLeave,
  sections,
}: {
  password: string;
  onLeave: () => void;
  sections?: AdminSection[];
}) {
  const [members, setMembers] = useState<Member[]>([]);
  const [playerMembers, setPlayerMembers] = useState<PlayerMember[]>([]);
  const [newMembershipType, setNewMembershipType] = useState<MembershipType>("Full member");
  const [committeeMembers, setCommitteeMembers] = useState<CommitteeMember[]>([]);
  const [files, setFiles] = useState<ClubFile[]>([]);
  const [galleryAlbums, setGalleryAlbums] = useState<GalleryAlbum[]>([]);
  const [teamSheets, setTeamSheets] = useState<TeamSheet[]>([]);
  const [activeTab, setActiveTab] = useState<AdminTab>(sections?.[0] || "members");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [newMemberLogin, setNewMemberLogin] = useState<{
    name: string;
    email: string;
    loginCode: string;
    membershipType: MembershipType;
  } | null>(null);
  const headers = useMemo(() => apiHeaders("admin", password), [password]);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const storedTab = window.sessionStorage.getItem(EMPIRE_ADMIN_ACTIVE_TAB_KEY);
      const storedMessage = window.sessionStorage.getItem(
        EMPIRE_ADMIN_FLASH_MESSAGE_KEY,
      );
      if (
        storedTab === "members" ||
        storedTab === "competitions" ||
        storedTab === "bookings" ||
        storedTab === "committee" ||
        storedTab === "team-sheets" ||
        storedTab === "fixtures" ||
        storedTab === "player-signups" ||
        storedTab === "news" ||
        storedTab === "gallery" ||
        storedTab === "sponsors" ||
        storedTab === "documents" ||
        storedTab === "notices" ||
        storedTab === "security"
      ) {
        setActiveTab(storedTab);
        window.sessionStorage.removeItem(EMPIRE_ADMIN_ACTIVE_TAB_KEY);
      }
      if (storedMessage && !/login code|passcode/i.test(storedMessage)) {
        setMessage(storedMessage);
      }
      window.sessionStorage.removeItem(EMPIRE_ADMIN_FLASH_MESSAGE_KEY);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(()=>{setMessage("");setError("")},[activeTab]);
  const refresh = useCallback(async () => {
    const results = await Promise.allSettled([
      (!sections || sections.includes("members") ? fetch("/api/empire/members", { headers }) : Promise.resolve(Response.json({members:[]}))),
      fetch("/api/empire/committee", { headers }),
      (!sections || sections.includes("documents") ? fetch("/api/empire/uploads", { headers }) : Promise.resolve(Response.json({files:[]}))),
      (!sections || sections.includes("team-sheets") ? fetch("/api/empire/team-sheets", { headers }) : Promise.resolve(Response.json({sheets:[]}))),
      fetch("/api/empire/gallery", { headers }),
      (!sections || playerDirectorySections.some((section) => sections.includes(section)) ? fetch("/api/empire/members?view=players", { headers }) : Promise.resolve(Response.json({ members: [] }))),
    ]);
    const failed: string[] = [];
    const read = async <T,>(
      result: PromiseSettledResult<Response>,
      label: string,
    ): Promise<T | null> => {
      if (result.status !== "fulfilled" || !result.value.ok) {
        failed.push(label);
        return null;
      }
      try {
        return (await result.value.json()) as T;
      } catch {
        failed.push(label);
        return null;
      }
    };
    const [memberResult, committeeResult, fileResult, teamSheetResult, galleryResult, playerResult] = results;
    const memberData = await read<{ members?: Member[] }>(memberResult, "members");
    const committeeData = await read<{ members?: CommitteeMember[] }>(committeeResult, "committee");
    const fileData = await read<{ files?: ClubFile[] }>(fileResult, "documents");
    const teamSheetData = await read<{ sheets?: TeamSheet[] }>(teamSheetResult, "team sheets");
    const galleryData = await read<{ albums?: GalleryAlbum[] }>(galleryResult, "gallery");
    const playerData = await read<{ members?: PlayerMember[] }>(playerResult, "playing members");
    if (memberData) setMembers(memberData.members ?? []);
    if (playerData) setPlayerMembers(playerData.members ?? []);
    if (committeeData) setCommitteeMembers(committeeData.members ?? []);
    if (fileData) setFiles(fileData.files ?? []);
    if (teamSheetData) setTeamSheets(teamSheetData.sheets ?? []);
    if (galleryData) setGalleryAlbums(galleryData.albums ?? []);
    setError(
      failed.length
        ? `Some admin records could not be loaded (${failed.join(", ")}). Please try again.`
        : "",
    );
  }, [headers,sections]);
  const sectionCounts: Partial<Record<AdminSection, number>> = {
    members: members.filter((member) => member.accountStatus === "active").length,
    committee: committeeMembers.length,
    "team-sheets": teamSheets.length,
    gallery: galleryAlbums.length,
    documents: files.filter((file) => file.category === "club_document").length,
  };
  const adminTabs: Array<{ id: AdminTab; label: string; count?: number }> = ADMIN_SECTIONS
    .filter(([id]) => !sections || sections.includes(id))
    .map(([id, label]) => ({ id, label, count: sectionCounts[id] }));
  if (!sections) {
    adminTabs.push({ id: "security", label: "Security" }, { id: "admin-access", label: "Admin Access" });
  }
  useEffect(()=>{if(sections?.length && !sections.includes(activeTab as AdminSection)){const timer=window.setTimeout(()=>setActiveTab(sections[0]),0);return()=>window.clearTimeout(timer)}},[activeTab,sections]);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void refresh();
    }, 0);
    const onUpdate = () => void refresh();
    window.addEventListener(EMPIRE_DATA_UPDATED_EVENT, onUpdate);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(EMPIRE_DATA_UPDATED_EVENT, onUpdate);
    };
  }, [refresh]);
  const addMember = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    setMessage("");
    setError("");
    try {
      const values = Object.fromEntries(new FormData(formElement));
      const response = await fetch("/api/empire/members", {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify(values),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error || "The member could not be added.");
        return;
      }
      const createdMember: Member = {
        ...result.member,
        loginCode: result.loginCode,
      };
      if (createdMember.membershipType !== "RIP") {
        setMembers((current) =>
          [...current.filter((member) => member.id !== createdMember.id), createdMember].sort(
            (a, b) => a.name.localeCompare(b.name),
          ),
        );
      }
      setNewMemberLogin(createdMember.loginCode ? {
        name: createdMember.name,
        email: createdMember.email,
        membershipType: createdMember.membershipType,
        loginCode: createdMember.loginCode,
      } : null);
      formElement.reset();
      setNewMembershipType("Full member");
      setMessage(`${createdMember.name} has been added.`);
      notifyEmpireDataUpdated();
      return;
    } catch {
      setError("The member could not be added. Please try again.");
    }
  };
  const upload = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    setMessage("");
    setError("");
    try {
      const data = new FormData(formElement);
      const response = await fetch("/api/empire/uploads", {
        method: "POST",
        headers,
        body: data,
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error || "The file could not be uploaded.");
        return;
      }
      formElement.reset();
      refreshAdminWorkspace(
        "documents",
        `${result.file.title} has been published for members.`,
      );
      return;
    } catch {
      setError("The file could not be uploaded. Please try again.");
    }
  };
  const createPlayerRequest = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    setMessage("");
    setError("");
    try {
      const values = Object.fromEntries(new FormData(formElement));
      const response = await fetch("/api/empire/player-requests", {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify(values),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error || "The player request could not be created.");
        return;
      }
      formElement.reset();
      refreshAdminWorkspace(
        "player-signups",
        `${result.request.match} is ready for members to add their names.`,
      );
      return;
    } catch {
      setError("The player request could not be created. Please try again.");
    }
  };
  return (
    <main className="portal-shell zone-shell admin-zone">
      <div className="zone-head">
        <div>
          <p className="eyebrow">Admin Zone</p>
          <h1>Keep the club informed.</h1>
          <p>
            Add members, publish team selections and keep club documents up to
            date.
          </p>
        </div>
        <button className="outline" type="button" onClick={onLeave}>
          Leave area
        </button>
      </div>
      {(!sections || sections.includes("members")) && (
        <section className="admin-summary" aria-label="Membership totals">
          {[
            ["Active members", sectionCounts.members],
            ["Full members", members.filter((member) => member.accountStatus === "active" && member.membershipType === "Full member").length],
            ["Junior members", members.filter((member) => member.accountStatus === "active" && member.membershipType === "Junior member").length],
            ["Social members", members.filter((member) => member.accountStatus === "active" && member.membershipType === "Social member").length],
          ].map(([label, total]) => (
            <article key={label}><span>{label}</span><b>{total}</b></article>
          ))}
        </section>
      )}
      {activeTab === "admin-access" && !sections && <AdminAccessTool />}
      {activeTab === "champions" && (!sections || sections.includes("champions")) && <ClubChampions admin />}
      <div className="admin-tabs">
        <div className="admin-tab-list" role="tablist" aria-label="Admin sections">
          {adminTabs.map((tab) => (
            <button
              key={tab.id}
              id={`admin-tab-${tab.id}`}
              className={`admin-tab${activeTab === tab.id ? " active" : ""}`}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              aria-controls={`admin-panel-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
            >
              <span>{tab.label}</span>
              {typeof tab.count === "number" && <b>{tab.count}</b>}
            </button>
          ))}
        </div>

        {activeTab === "members" && (
        <section
          className="admin-tab-panel"
          id="admin-panel-members"
          role="tabpanel"
          aria-labelledby="admin-tab-members"
          hidden={activeTab !== "members"}
        >
          <div className="empire-members-email"><DirectoryEmail members={members.filter((member) => member.accountStatus === "active")} /></div>
          <div className="empire-members-layout">
            <div className="empire-members-create">
          <form className="admin-card admin-card-members admin-add-member" onSubmit={addMember}>
            <p className="eyebrow">Member management</p>
            <h2>Add a member</h2>
            <label>
              Full name
              <input name="name" required maxLength={120} />
            </label>
            <label>
              Home address
              <textarea name="address" required={newMembershipType !== "RIP"} maxLength={500} />
            </label>
            <div className="form-columns">
              <label>
                Date of birth
                <input name="dateOfBirth" type="date" required={newMembershipType !== "RIP"} max={today()} />
              </label>
              <label>
                Phone number
                <input name="phone" type="tel" required={newMembershipType !== "RIP"} maxLength={40} />
              </label>
              <label>
                Email address (optional)
                <input name="email" type="email" maxLength={160} />
              </label>
            </div>
            <label>
              Male / Female
              <select name="gender" defaultValue=""><option value="">Not specified</option><option>Male</option><option>Female</option></select>
            </label>
            <label>
              Membership type
              <select name="membershipType" value={newMembershipType} onChange={(event) => setNewMembershipType(event.target.value as MembershipType)}>
                {membershipTypes.map((type) => <option key={type}>{type}</option>)}
              </select>
            </label>
            <button className="primary" type="submit">
              Add member
            </button>
          </form>
          {newMemberLogin && (
            <section className="admin-card member-login-email-card">
              <h2>Sign-in details for {newMemberLogin.name}</h2>
              <div className="empire-member-actions">
                <MemberHandoverActions key={newMemberLogin.loginCode} member={newMemberLogin} />
                <button type="button" onClick={() => setNewMemberLogin(null)}>Dismiss</button>
              </div>
            </section>
          )}
            </div>
            <div className="empire-members-directory">
          <AdminMemberOverview
            members={members}
            teamSheets={teamSheets}
            password={password}
            onChange={setMembers}
            onMessage={(nextMessage) => {
              setError("");
              setMessage(nextMessage);
            }}
          />
            </div>
          </div>
        </section>
        )}

        {activeTab === "competitions" && (
        <section
          className="admin-tab-panel"
          id="admin-panel-competitions"
          role="tabpanel"
          aria-labelledby="admin-tab-competitions"
          hidden={activeTab !== "competitions"}
        >
          {activeTab === "competitions" && <CompetitionTool members={playerMembers} admin />}
        </section>
        )}

        {activeTab === "bookings" && (
        <section className="admin-tab-panel" id="admin-panel-bookings" role="tabpanel" aria-labelledby="admin-tab-bookings" hidden={activeTab !== "bookings"}>
          {activeTab === "bookings" && <><AdminBookings password={password} members={playerMembers} /><RinkUsage /></>}
        </section>
        )}

        {activeTab === "team-sheets" && (
        <section
          className="admin-tab-panel"
          id="admin-panel-team-sheets"
          role="tabpanel"
          aria-labelledby="admin-tab-team-sheets"
          hidden={activeTab !== "team-sheets"}
        >
          <AdminTeamSheetManager
            members={playerMembers}
            sheets={teamSheets}
            password={password}
            onChange={setTeamSheets}
            onMessage={(nextMessage) => {
              setError("");
              setMessage(nextMessage);
            }}
          />
        </section>
        )}

        {activeTab === "committee" && (
        <section
          className="admin-tab-panel"
          id="admin-panel-committee"
          role="tabpanel"
          aria-labelledby="admin-tab-committee"
          hidden={activeTab !== "committee"}
        >
          <AdminCommitteePanel members={committeeMembers} password={password} />
        </section>
        )}

        {activeTab === "fixtures" && (
        <section
          className="admin-tab-panel"
          id="admin-panel-fixtures"
          role="tabpanel"
          aria-labelledby="admin-tab-fixtures"
          hidden={activeTab !== "fixtures"}
        >
          <FixtureImportPanel
            password={password}
            onMessage={(nextMessage) => {
              setError("");
              setMessage(nextMessage);
            }}
          />
        </section>
        )}

        {activeTab === "player-signups" && (
        <section
          className="admin-tab-panel"
          id="admin-panel-player-signups"
          role="tabpanel"
          aria-labelledby="admin-tab-player-signups"
          hidden={activeTab !== "player-signups"}
        >
          <AdminPlayerRequestOverview
            password={password}
            onMessage={(nextMessage) => {
              setError("");
              setMessage(nextMessage);
            }}
          />
          <form className="admin-card admin-card-players admin-create-signup" onSubmit={createPlayerRequest}>
            <p className="eyebrow">Player availability</p>
            <h2>Create a player sign-up sheet</h2>
            <label>
              Match
              <input
                name="match"
                placeholder="e.g. League v Greenhithe"
                required
                maxLength={160}
              />
            </label>
            <div className="form-columns">
              <label>
                Match date
                <input name="date" type="date" required />
              </label>
              <label>
                Players required
                <input
                  name="playersRequired"
                  type="number"
                  min="1"
                  max="40"
                  required
                />
              </label>
            </div>
            <div className="form-columns"><label>Start time<input name="time" type="time" required /></label><label>Home / away<select name="venue" defaultValue="Home"><option>Home</option><option>Away</option><option>Split</option></select></label></div>
            <button className="primary" type="submit">
              Create sign-up sheet
            </button>
          </form>
        </section>
        )}

        {activeTab === "news" && (
        <section
          className="admin-tab-panel"
          id="admin-panel-news"
          role="tabpanel"
          aria-labelledby="admin-tab-news"
          hidden={activeTab !== "news"}
        >
          <NewsAdminPanel
            password={password}
            onMessage={(nextMessage) => {
              setError("");
              setMessage(nextMessage);
            }}
          />
        </section>
        )}

        {activeTab === "gallery" && (
        <section
          className="admin-tab-panel"
          id="admin-panel-gallery"
          role="tabpanel"
          aria-labelledby="admin-tab-gallery"
          hidden={activeTab !== "gallery"}
        >
          <AdminGalleryPanel
            albums={galleryAlbums}
            password={password}
            onChange={setGalleryAlbums}
            onMessage={(nextMessage) => {
              setError("");
              setMessage(nextMessage);
            }}
          />
        </section>
        )}

        {activeTab === "sponsors" && (
        <section
          className="admin-tab-panel"
          id="admin-panel-sponsors"
          role="tabpanel"
          aria-labelledby="admin-tab-sponsors"
          hidden={activeTab !== "sponsors"}
        >
          <SponsorAdminPanel
            password={password}
            onMessage={(nextMessage) => {
              setError("");
              setMessage(nextMessage);
            }}
          />
        </section>
        )}

        {activeTab === "notices" && (
          <section className="admin-tab-panel" id="admin-panel-notices" role="tabpanel" aria-labelledby="admin-tab-notices">
            <AdminNotices />
          </section>
        )}

        {activeTab === "documents" && (
        <section
          className="admin-tab-panel"
          id="admin-panel-documents"
          role="tabpanel"
          aria-labelledby="admin-tab-documents"
          hidden={activeTab !== "documents"}
        >
          <AdminDocumentOverview
            files={files.filter((file) => file.category === "club_document")}
            password={password}
            onChange={(documents) =>
              setFiles((current) => [
                ...current.filter((file) => file.category !== "club_document"),
                ...documents,
              ])
            }
            onMessage={(nextMessage) => {
              setError("");
              setMessage(nextMessage);
            }}
          />
          <form className="admin-card admin-card-upload admin-upload-document" onSubmit={upload}>
            <p className="eyebrow">Club documents</p>
            <h2>Upload a club document</h2>
            <input type="hidden" name="category" value="club_document" />
            <label>
              Title
              <input name="title" required maxLength={160} />
            </label>
            <label>
              Short description
              <textarea name="description" maxLength={500} />
            </label>
            <label>
              Choose file
              <input
                name="file"
                type="file"
                required
                accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png"
              />
            </label>
            <button className="primary" type="submit">
              Publish to members area
            </button>
          </form>
        </section>
        )}

        {activeTab === "security" && (
        <section
          className="admin-tab-panel"
          id="admin-panel-security"
          role="tabpanel"
          aria-labelledby="admin-tab-security"
          hidden={activeTab !== "security"}
        >
          <SecuritySettings
            onAccessRevoked={onLeave}
            onMessage={(nextMessage) => {
              setError("");
              setMessage(nextMessage);
            }}
          />
          {!sections && <MemberRecovery onRecovered={notifyEmpireDataUpdated} />}
        </section>
        )}
      </div>
      {message && <Status message={message} />}
      {error && <Status type="error" message={error} />}
    </main>
  );
}

