import { isClubDate } from "../../../../lib/club-date";
import { apiError, cleanText, getEmpireDatabase, hasEmpireAccess, readJson, sameOrigin, unauthorized } from "../_server";

type Notice = { id: number; title: string; body: string; notice_date: string };

async function noticeDatabase() {
  const db = await getEmpireDatabase();
  await db.prepare(
    "CREATE TABLE IF NOT EXISTS empire_notices (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, body TEXT NOT NULL, notice_date TEXT NOT NULL)",
  ).run();
  return db;
}

export async function GET(request: Request) {
  const admin = request.headers.get("x-empire-admin") === "1";
  if (!(await hasEmpireAccess(request, admin))) return unauthorized();
  try {
    const db = await noticeDatabase();
    const { results } = await db.prepare(
      "SELECT id, title, body, notice_date FROM empire_notices ORDER BY notice_date DESC, id DESC",
    ).all<Notice>();
    return Response.json({ notices: results }, { headers: { "cache-control": "private, no-store", vary: "Cookie, x-empire-admin" } });
  } catch (error) {
    return apiError(error);
  }
}

async function changeNotice(request: Request, action: "add" | "edit" | "delete") {
  if (!(await hasEmpireAccess(request, true))) return unauthorized();
  if (!sameOrigin(request)) {
    return Response.json({ error: "Invalid request origin." }, { status: 403 });
  }
  try {
    const input = await readJson(request);
    const id = Number(input.id);
    if (action !== "add" && (!Number.isSafeInteger(id) || id < 1)) {
      return Response.json({ error: "Choose a valid notice." }, { status: 400 });
    }
    const db = await noticeDatabase();
    if (action === "delete") {
      const result = await db.prepare("DELETE FROM empire_notices WHERE id = ?").bind(id).run();
      return result.meta.changes
        ? Response.json({ removed: true })
        : Response.json({ error: "Notice not found." }, { status: 404 });
    }
    const title = cleanText(input.title, 160);
    const body = cleanText(input.body, 3000);
    const date = input.date;
    if (!title || !body || !isClubDate(date)) {
      return Response.json({ error: "Enter a headline, date and notice text." }, { status: 400 });
    }
    if (action === "add") {
      const result = await db.prepare("INSERT INTO empire_notices (title, body, notice_date) VALUES (?, ?, ?)").bind(title, body, date).run();
      return Response.json({ id: Number(result.meta.last_row_id) }, { status: 201 });
    }
    const result = await db.prepare("UPDATE empire_notices SET title = ?, body = ?, notice_date = ? WHERE id = ?").bind(title, body, date, id).run();
    return result.meta.changes
      ? Response.json({ id })
      : Response.json({ error: "Notice not found." }, { status: 404 });
  } catch (error) {
    return apiError(error);
  }
}

export function POST(request: Request) { return changeNotice(request, "add"); }
export function PUT(request: Request) { return changeNotice(request, "edit"); }
export function DELETE(request: Request) { return changeNotice(request, "delete"); }
