import { accessReady, validSections } from "../../../../lib/empire-admin-access";
import { activeMemberSql, normalizeMembershipType, playingMemberSql } from "../../../../lib/empire-membership";
import {
  apiError,
  cleanText,
  createMemberWithLogin,
  getEmpireDatabase,
  getEmpireSession,
  hasEmpireAccess,
  memberDeactivationStatements,
  reactivateEmpireMember,
  readJson,
  readMemberLoginCodes,
  sameOrigin,
  unauthorized,
} from "../_server";

const headers = { "cache-control": "private, no-store", vary: "Cookie" };

type MemberRow = {
  id: number;
  name: string;
  date_of_birth: string | null;
  address: string;
  phone: string;
  home_phone: string;
  mobile_phone: string;
  email: string;
  membership_type: string;
  gender: string | null;
  created_at: string;
  active: number;
};

const adminFields = `m.id, m.name, m.date_of_birth, m.address, m.phone, m.home_phone, m.mobile_phone, m.email, m.membership_type, m.gender, m.created_at,
  CASE WHEN ${activeMemberSql("m")} THEN 1 ELSE 0 END AS active`;

function mapMember(member: MemberRow) {
  return {
    id: member.id,
    name: member.name,
    address: member.address,
    dateOfBirth: member.date_of_birth ?? "",
    gender: member.gender ?? "",
    phone: member.phone,
    homePhone: member.home_phone,
    mobilePhone: member.mobile_phone,
    email: member.email,
    membershipType: normalizeMembershipType(member.membership_type) ?? member.membership_type,
    accountStatus: member.active ? "active" : "inactive",
    createdAt: member.created_at,
  };
}

function readMember(input: Record<string, unknown>) {
  return {
    name: cleanText(input.name, 120),
    dateOfBirth: cleanText(input.dateOfBirth, 10),
    address: cleanText(input.address, 500),
    phone: cleanText(input.phone, 40),
    homePhone: cleanText(input.homePhone,40),
    mobilePhone: cleanText(input.mobilePhone,40),
    email: cleanText(input.email, 160),
    membershipType: normalizeMembershipType(input.membershipType) ?? "",
    gender: input.gender === "Male" || input.gender === "Female" ? input.gender : "",
  };
}

function isValidDateOfBirth(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T12:00:00`);
  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value &&
    value <= new Date().toISOString().slice(0, 10)
  );
}

function validateMember(member: ReturnType<typeof readMember>, creating = false) {
  if (!member.name || !member.membershipType) return "Enter a name and choose a membership type.";
  if (member.membershipType !== "RIP" && !member.address) return "Enter a home address.";
  if (member.email && !/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(member.email)) return "Please enter a valid email address.";
  if ((creating && member.membershipType !== "RIP" && !member.dateOfBirth) || (member.dateOfBirth && !isValidDateOfBirth(member.dateOfBirth))) {
    return "Please enter a valid date of birth.";
  }
  return "";
}

async function protectedTargets(request: Request, ids: number[]) {
  const protectedIds = new Set<number>();
  if (!ids.length || request.headers.get("x-empire-admin") !== "1") return protectedIds;
  const session = await getEmpireSession(request);
  if (!session?.member_id) return protectedIds;
  const db = await getEmpireDatabase();
  if (!await accessReady(db)) return protectedIds;
  const grants = await db.prepare(`SELECT member_id, sections FROM empire_admin_access
    WHERE member_id <> ? AND member_id IN (SELECT value FROM json_each(?))`)
    .bind(session.member_id, JSON.stringify(ids)).all<{ member_id: number; sections: string }>();
  for (const grant of grants.results ?? []) {
    try {
      const sections = JSON.parse(grant.sections) as unknown;
      if (validSections(sections) && sections.length) protectedIds.add(grant.member_id);
    } catch {
      protectedIds.add(grant.member_id);
    }
  }
  return protectedIds;
}

async function listMembers(request: Request) {
  const session = await getEmpireSession(request);
  if (!session) return unauthorized();
  const view = new URL(request.url).searchParams.get("view");
  const db = await getEmpireDatabase();
  if (view === "players") {
    if (session.access !== "admin" && session.playing === false) return unauthorized();
    const players = await db.prepare(`SELECT m.id, m.name FROM empire_members m
      WHERE ${playingMemberSql("m")} ORDER BY m.name COLLATE NOCASE`).all();
    return Response.json({ members: players.results ?? [] }, { headers });
  }
  if (view === "rip" && session.access !== "admin") return unauthorized();
  if (session.access !== "admin") {
    const contacts = await db.prepare(`SELECT m.id, m.name, m.email, m.phone, m.home_phone homePhone, m.mobile_phone mobilePhone FROM empire_members m
      WHERE ${activeMemberSql("m")} ORDER BY m.name COLLATE NOCASE`).all();
    return Response.json({ members: contacts.results ?? [] }, { headers });
  }

  const result = await db.prepare(`SELECT ${adminFields} FROM empire_members m
    WHERE upper(trim(m.membership_type)) ${view === "rip" ? "=" : "<>"} 'RIP' ORDER BY m.name COLLATE NOCASE`).all<MemberRow>();
  const rows = result.results ?? [];
  const activeIds = rows.filter((member) => member.active).map((member) => member.id);
  const locked = await protectedTargets(request, activeIds);
  const loginCodes = await readMemberLoginCodes(activeIds.filter((id) => !locked.has(id)));
  const codesByMemberId = new Map(loginCodes.map((item) => [item.memberId, item]));
  const members = rows.map((row) => ({
    ...mapMember(row),
    adminLocked: locked.has(row.id),
    loginCode: codesByMemberId.get(row.id)?.code ?? "",
    loginCodeStatus: codesByMemberId.get(row.id)?.status ?? "not-issued",
  }));
  return Response.json({ members }, { headers });
}

export async function GET(request: Request) {
  try {
    return await listMembers(request);
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request) {
  try {
    if (!(await hasEmpireAccess(request, true))) return unauthorized();
    if (!sameOrigin(request)) return Response.json({ error: "Invalid request origin." }, { status: 403, headers });
    const member = readMember(await readJson(request));
    const validationError = validateMember(member, true);
    if (validationError) return Response.json({ error: validationError }, { status: 400, headers });
    const created = await createMemberWithLogin(member);
    const mapped = mapMember({
      id: created.id,
      name: member.name,
      date_of_birth: member.dateOfBirth,
      address: member.address,
      phone: member.phone,
      home_phone: member.homePhone,
      mobile_phone: member.mobilePhone,
      email: member.email,
      membership_type: member.membershipType,
      gender: member.gender || null,
      created_at: new Date().toISOString(),
      active: created.code ? 1 : 0,
    });
    return Response.json({
      member: { ...mapped, loginCode: created.code, loginCodeStatus: created.code ? "available" : "not-issued" },
      loginCode: created.code,
    }, { status: 201, headers });
  } catch (error) {
    return apiError(error);
  }
}

async function accessMember(request: Request, mutate: (db: D1Database, member: MemberRow, input: Record<string, unknown>) => Promise<Response>) {
  try {
    if (!(await hasEmpireAccess(request, true))) return unauthorized();
    if (!sameOrigin(request)) return Response.json({ error: "Invalid request origin." }, { status: 403, headers });
    const input = await readJson(request);
    const id = Number(input.id);
    if (!Number.isSafeInteger(id) || id < 1) return Response.json({ error: "Choose a valid member." }, { status: 400, headers });
    if ((await protectedTargets(request, [id])).has(id)) {
      return Response.json({ error: "Only the main administrator can change another admin account." }, { status: 403, headers });
    }
    const db = await getEmpireDatabase();
    const member = await db.prepare(`SELECT ${adminFields} FROM empire_members m WHERE m.id = ?`).bind(id).first<MemberRow>();
    if (!member) return Response.json({ error: "That member no longer exists." }, { status: 404, headers });
    return await mutate(db, member, input);
  } catch (error) {
    return apiError(error);
  }
}

export async function PUT(request: Request) {
  return accessMember(request, async (db, current, input) => {
    const member = readMember(input);
    const validationError = validateMember(member);
    if (validationError) return Response.json({ error: validationError }, { status: 400, headers });
    const dateOfBirth = member.dateOfBirth || current.date_of_birth || null;
    const update = db.prepare(`UPDATE empire_members SET name = ?, date_of_birth = ?, address = ?, phone = ?, home_phone = ?, mobile_phone = ?,
      email = ?, membership_type = ?, gender = ? WHERE id = ?`)
      .bind(member.name, dateOfBirth, member.address, member.phone, member.homePhone, member.mobilePhone, member.email, member.membershipType, member.gender || null, current.id);
    if (member.membershipType === "RIP" || normalizeMembershipType(current.membership_type) === "RIP") {
      await db.batch([update, ...await memberDeactivationStatements(db, current.id)]);
    } else {
      await update.run();
    }
    const row = await db.prepare(`SELECT ${adminFields} FROM empire_members m WHERE m.id = ?`).bind(current.id).first<MemberRow>();
    return Response.json({ member: row ? mapMember(row) : undefined }, { headers });
  });
}

export async function DELETE(request: Request) {
  return accessMember(request, async (db, member) => {
    await db.batch(await memberDeactivationStatements(db, member.id));
    return Response.json({ deactivated: true }, { headers });
  });
}

export async function PATCH(request: Request) {
  return accessMember(request, async (db, member, input) => {
    if (input.action !== "reactivate") return Response.json({ error: "Choose Reactivate to enable a member’s existing access." }, { status: 400, headers });
    if (!(await reactivateEmpireMember(db, member.id))) {
      return Response.json({ error: "Choose a non-RIP membership type before reactivating this member." }, { status: 409, headers });
    }
    const [credential] = await readMemberLoginCodes([member.id]);
    return Response.json({
      reactivated: true,
      loginCode: credential?.code ?? "",
      loginCodeStatus: credential?.status ?? "not-issued",
    }, { headers });
  });
}
