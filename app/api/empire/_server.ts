import {createMemberAndCredential,type NewMember} from "./member-create";
import { accessReady, memberSections, requestSection } from "../../../lib/empire-admin-access";
import { activeMemberSql, playingMembership, playerDirectorySections, type RecoveryReason } from "../../../lib/empire-membership";
import { decodeMemberLoginCodes } from "./member-code-display";

export type EmpireAccess = "member" | "admin";

let ready: Promise<void> | null = null;
const encoder = new TextEncoder();
const SESSION_DURATION_MS = 8 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_ATTEMPT_LIMIT = 8;
const PASSWORD_HASH_ITERATIONS = 100_000;
const JSON_BODY_LIMIT_BYTES = 128 * 1024;
export const MULTIPART_BODY_LIMIT_BYTES = 48 * 1024 * 1024;

export class RequestBodyTooLargeError extends Error {
  constructor() {
    super("Request body is too large.");
    this.name = "RequestBodyTooLargeError";
  }
}

export class InvalidRequestBodyError extends Error {
  constructor() {
    super("Request body is not valid JSON.");
    this.name = "InvalidRequestBodyError";
  }
}

// These one-way hashes keep the original club access codes working without
// retaining a readable password in the client bundle or database. The
// iteration count is the highest value supported by Cloudflare Workers.
// legacyHash lets the first secure deployment migrate the earlier hashes that
// were generated with an unsupported iteration count without overwriting any
// password that an administrator has since chosen.
const initialAccounts: Array<{ access: EmpireAccess; salt: string; hash: string; legacyHash: string }> = [
  {
    access: "admin",
    salt: "7940822b5d17baf44aabf7cf04784a233245",
    hash: "093a25f0c79deb9af5bf413b71f5aad4efe036f6c30294aa3c1097108ab8e21e",
    legacyHash: "cdd0183505e559201772e9f0860840893963904157583b649a5efd9a4a3378cd",
  },
];
const initialCommittee = [
  ["Chairman", "Steve Webster", "07872 111577"],
  ["Secretary", "Ann Norris", "07852 975351"],
  ["Treasurer & Competition Secretary", "Steve Webster", "07872 111577"],
  ["Weekend Captain, Fixtures Secretary & NWK Representative", "Ray Norris", "07706 084755"],
  ["Midweek Captain, Bar Manager & County Representative", "Dave Munday", "07890 853525"],
  ["Head Greenkeeper", "Chris Read", "07976 329351"],
  ["Safeguarding Officer", "Richard Stone", "07980 389398"],
] as const;

type AccountRow = { access: EmpireAccess; salt: string; password_hash: string };
type MemberCredentialRow = {
  member_id: number;
  salt: string;
  code_hash: string;
  encrypted_code: string;
  code_fingerprint: string;
};
type MemberCodeKeyRow = { secret: string };
type SessionRow = { access: EmpireAccess; expires_at: string; member_id: number | null; delegated?: boolean; playing?: boolean };

const playingRoutes = new Set(["bookings", "rink-usage", "competitions", "player-requests", "team-sheets"]);

function hex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function passwordHash(password: string, salt: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: encoder.encode(salt), iterations: PASSWORD_HASH_ITERATIONS },
    key,
    256,
  );
  return hex(new Uint8Array(bits));
}

function memberFirstName(name: string) {
  return name.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
}

function newMemberLoginCode() {
  const random = new Uint32Array(1);
  crypto.getRandomValues(random);
  return String(random[0] % 10000).padStart(4, "0");
}

function bytesFromHex(value: string) {
  if (!/^[a-f0-9]+$/i.test(value) || value.length % 2 !== 0) throw new Error("Invalid encrypted member code.");
  const bytes = new Uint8Array(value.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

function isMemberCodeSecret(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/i.test(value);
}

async function configuredMemberCodeSecret() {
  const runtime = await getRuntimeEnv();
  return isMemberCodeSecret(runtime.EMPIRE_MEMBER_CODE_KEY)
    ? runtime.EMPIRE_MEMBER_CODE_KEY
    : null;
}

async function memberCodeSecret(db: D1Database) {
  // Keep the key stable across Sites/Cloudflare deployments. The runtime
  // secret is still the source of truth for the first deployment; once it has
  // been recorded, the same D1 database can be used by another Worker without
  // rotating or invalidating the existing member codes.
  const persisted = await db
    .prepare("SELECT secret FROM empire_member_code_keys WHERE id = 1")
    .first<MemberCodeKeyRow>();
  if (persisted && isMemberCodeSecret(persisted.secret)) return persisted.secret;
  const configured = await configuredMemberCodeSecret();
  if (configured) return configured;
  throw new Error("Member login code encryption is not configured.");
}

async function memberCodeKey(db: D1Database, usage: KeyUsage[]) {
  const secret = await memberCodeSecret(db);
  if (!isMemberCodeSecret(secret)) {
    throw new Error("Member login code encryption is not configured.");
  }
  return crypto.subtle.importKey("raw", bytesFromHex(secret), usage[0] === "sign" ? "HMAC" : "AES-GCM", false, usage);
}

async function encryptMemberLoginCode(db: D1Database, code: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await memberCodeKey(db, ["encrypt"]);
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoder.encode(code));
  return `${hex(iv)}:${hex(new Uint8Array(encrypted))}`;
}

async function decryptMemberLoginCode(key: CryptoKey, value: string) {
  const [ivHex, encryptedHex] = value.split(":");
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: bytesFromHex(ivHex ?? "") },
    key,
    bytesFromHex(encryptedHex ?? ""),
  );
  return new TextDecoder().decode(decrypted);
}

async function memberCodeFingerprint(db: D1Database, code: string) {
  const secret = await memberCodeSecret(db);
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(`${secret}:${code}`));
  return hex(new Uint8Array(digest));
}

async function saveMemberLoginCode(
  db: D1Database,
  memberId: number,
  code: string,
  replace = false,
) {
  const salt = hex(crypto.getRandomValues(new Uint8Array(18)));
  const hash = await passwordHash(code, salt);
  const encryptedCode = await encryptMemberLoginCode(db, code);
  const codeFingerprint = await memberCodeFingerprint(db, code);
  const conflict = await db
    .prepare("SELECT member_id FROM empire_member_credentials WHERE code_fingerprint = ?")
    .bind(codeFingerprint)
    .first<{ member_id: number }>();
  if (conflict && conflict.member_id !== memberId) return { code, inserted: false };
  const now = new Date().toISOString();
  if (replace) {
    const result = await db
      .prepare(`INSERT INTO empire_member_credentials (member_id, salt, code_hash, encrypted_code, code_fingerprint, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(member_id) DO UPDATE SET salt = excluded.salt, code_hash = excluded.code_hash,
          encrypted_code = excluded.encrypted_code, code_fingerprint = excluded.code_fingerprint, updated_at = excluded.updated_at`)
      .bind(memberId, salt, hash, encryptedCode, codeFingerprint, now, now)
      .run();
    return { code, inserted: Number(result.meta.changes ?? 0) > 0 };
  }
  const result = await db
    .prepare("INSERT OR IGNORE INTO empire_member_credentials (member_id, salt, code_hash, encrypted_code, code_fingerprint, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(memberId, salt, hash, encryptedCode, codeFingerprint, now, now)
    .run();
  return { code, inserted: Number(result.meta.changes ?? 0) > 0 };
}

async function createUniqueMemberLoginCode(db: D1Database, memberId: number, replace = false) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const code = newMemberLoginCode();
    const saved = await saveMemberLoginCode(db, memberId, code, replace);
    if (saved.inserted) return code;
  }
  throw new Error("Could not create a unique member login code.");
}

async function generateMemberCredential(db: D1Database) {
  const code = newMemberLoginCode();
  const salt = hex(crypto.getRandomValues(new Uint8Array(18)));
  const hash = await passwordHash(code, salt);
  const encryptedCode = await encryptMemberLoginCode(db, code);
  const fingerprint = await memberCodeFingerprint(db, code);
  return { code, salt, hash, encryptedCode, fingerprint };
}

function codeCollision(error: unknown) {
  return String(error).includes("empire_member_credentials.code_fingerprint");
}

export async function createMemberWithLogin(member: NewMember) {
  const db = await getEmpireDatabase();
  if (member.membershipType === "RIP") return { id: await createMemberAndCredential(db, member, null), code: "" };
  for(let attempt=0;attempt<100;attempt++){
    const material = await generateMemberCredential(db);
    try {return {id:await createMemberAndCredential(db,member,material),code:material.code};}
    catch(error){if(!codeCollision(error))throw error;}
  }
  throw new Error("Could not create a unique member login code.");
}

export async function memberDeactivationStatements(db: D1Database, memberId: number) {
  const statements = [
    db.prepare(`INSERT OR IGNORE INTO empire_inactive_members (member_id, deactivated_at)
      SELECT id, ? FROM empire_members WHERE id = ?`).bind(new Date().toISOString(), memberId),
    db.prepare("DELETE FROM empire_session_delegates WHERE token IN (SELECT token FROM empire_session_members WHERE member_id = ?)").bind(memberId),
    db.prepare("DELETE FROM empire_sessions WHERE token IN (SELECT token FROM empire_session_members WHERE member_id = ?)").bind(memberId),
    db.prepare("DELETE FROM empire_session_members WHERE member_id = ?").bind(memberId),
  ];
  if (await accessReady(db)) statements.push(db.prepare("DELETE FROM empire_admin_access WHERE member_id = ?").bind(memberId));
  return statements;
}

export async function reactivateEmpireMember(db: D1Database, memberId: number) {
  const member = await db.prepare(`SELECT m.membership_type, c.member_id AS credential_id FROM empire_members m
    LEFT JOIN empire_member_credentials c ON c.member_id = m.id WHERE m.id = ?`).bind(memberId)
    .first<{ membership_type: string; credential_id: number | null }>();
  if (!member || member.membership_type.trim().toUpperCase() === "RIP") return false;
  const activate = db.prepare(`DELETE FROM empire_inactive_members WHERE member_id = ? AND EXISTS (
    SELECT 1 FROM empire_members m JOIN empire_member_credentials c ON c.member_id = m.id
    WHERE m.id = ? AND upper(trim(m.membership_type)) <> 'RIP')`).bind(memberId, memberId);
  if (member.credential_id !== null) {
    await activate.run();
  } else {
    // Legacy deactivation removed the credential. Issue the first available code without ever replacing one.
    for (let attempt = 0; attempt < 100; attempt++) {
      const material = await generateMemberCredential(db);
      const now = new Date().toISOString();
      const insert = db.prepare(`INSERT INTO empire_member_credentials
        (member_id, salt, code_hash, encrypted_code, code_fingerprint, created_at, updated_at)
        SELECT m.id, ?, ?, ?, ?, ?, ? FROM empire_members m
        WHERE m.id = ? AND upper(trim(m.membership_type)) <> 'RIP'
        ON CONFLICT(member_id) DO NOTHING`).bind(material.salt, material.hash, material.encryptedCode, material.fingerprint, now, now, memberId);
      try {
        await db.batch([insert, activate]);
        break;
      } catch (error) {
        if (!codeCollision(error) || attempt === 99) throw error;
      }
    }
  }
  return !!await db.prepare(`SELECT 1 FROM empire_members m WHERE m.id = ? AND ${activeMemberSql("m")}`).bind(memberId).first();
}

export async function recoverEmpireMemberCode(db: D1Database, memberId: number, reason: RecoveryReason) {
  const current = await db.prepare(`SELECT c.code_hash, c.code_fingerprint FROM empire_members m
    JOIN empire_member_credentials c ON c.member_id = m.id WHERE m.id = ? AND ${activeMemberSql("m")}`).bind(memberId)
    .first<Pick<MemberCredentialRow, "code_hash" | "code_fingerprint">>();
  if (!current) return null;
  if (reason === "unavailable") {
    const [display] = await readMemberLoginCodes([memberId]);
    if (display?.status === "available") return null;
  }
  for (let attempt = 0; attempt < 100; attempt++) {
    const material = await generateMemberCredential(db);
    if (material.fingerprint === current.code_fingerprint) continue;
    const now = new Date().toISOString();
    try {
      const [updated] = await db.batch([
        db.prepare(`UPDATE empire_member_credentials SET salt = ?, code_hash = ?, encrypted_code = ?, code_fingerprint = ?, updated_at = ?
          WHERE member_id = ? AND code_hash = ? AND EXISTS (SELECT 1 FROM empire_members m WHERE m.id = ? AND ${activeMemberSql("m")})`)
          .bind(material.salt, material.hash, material.encryptedCode, material.fingerprint, now, memberId, current.code_hash, memberId),
        db.prepare(`INSERT INTO empire_member_code_recoveries (member_id, reason, recovered_at) SELECT ?, ?, ? WHERE changes() = 1`)
          .bind(memberId, reason, now),
      ]);
      return updated.meta.changes === 1 ? material.code : null;
    } catch (error) {
      if (!codeCollision(error)) throw error;
    }
  }
  throw new Error("Could not create a unique member login code.");
}

export async function ensureMemberLoginCode(memberId: number) {
  const db = await getEmpireDatabase();
  const existing = await db
    .prepare("SELECT member_id FROM empire_member_credentials WHERE member_id = ?")
    .bind(memberId)
    .first<{ member_id: number }>();
  if (existing) return null;
  return createUniqueMemberLoginCode(db, memberId);
}

export async function issueMemberLoginCode(memberId: number) {
  const db = await getEmpireDatabase();
  const member = await db
    .prepare("SELECT id FROM empire_members WHERE id = ?")
    .bind(memberId)
    .first<{ id: number }>();
  if (!member) return null;
  return createUniqueMemberLoginCode(db, memberId, true);
}

export async function ensureMissingMemberLoginCodes(memberIds: number[]) {
  if (!memberIds.length) return [] as Array<{ memberId: number; code: string }>;
  const db = await getEmpireDatabase();
  const existing = await db
    .prepare(`SELECT member_id FROM empire_member_credentials WHERE member_id IN (${memberIds.map(() => "?").join(", ")})`)
    .bind(...memberIds)
    .all<{ member_id: number }>();
  const existingIds = new Set((existing.results ?? []).map((row) => row.member_id));
  const created: Array<{ memberId: number; code: string }> = [];
  for (const memberId of memberIds) {
    if (existingIds.has(memberId)) continue;
    created.push({ memberId, code: await createUniqueMemberLoginCode(db, memberId) });
  }
  return created;
}

export async function readMemberLoginCodes(memberIds: number[]) {
  if (!memberIds.length) return [] as Array<{ memberId: number; code: string; status: "available" | "unavailable" }>;
  const db = await getEmpireDatabase();
  const result = await db
    .prepare("SELECT member_id, encrypted_code FROM empire_member_credentials WHERE member_id IN (SELECT value FROM json_each(?))")
    .bind(JSON.stringify(memberIds))
    .all<{ member_id: number; encrypted_code: string }>();
  const key = await memberCodeKey(db, ["decrypt"]).catch(() => null);
  return decodeMemberLoginCodes(result.results ?? [], (value) => {
    if (!key) throw new Error("Member login codes cannot be displayed.");
    return decryptMemberLoginCode(key, value);
  });
}

function timingSafeStringEqual(left: string, right: string) {
  const leftBytes = encoder.encode(left);
  const rightBytes = encoder.encode(right);
  if (leftBytes.byteLength !== rightBytes.byteLength) {
    return false;
  }
  // Web Crypto in the Workers runtime does not expose Node's
  // crypto.timingSafeEqual helper. Compare every byte without returning early.
  let difference = 0;
  for (let index = 0; index < leftBytes.byteLength; index += 1) {
    difference |= leftBytes[index] ^ rightBytes[index];
  }
  return difference === 0;
}

async function fingerprint(request: Request) {
  const url = new URL(request.url);
  // Only trust the address Cloudflare supplies. x-forwarded-for is client
  // controlled when the Worker is run outside Cloudflare.
  const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
  const bytes = await crypto.subtle.digest("SHA-256", encoder.encode(`${url.host}:${ip.trim()}`));
  return hex(new Uint8Array(bytes));
}

function readCookie(request: Request, name: string) {
  const value = request.headers.get("cookie") ?? "";
  for (const part of value.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return "";
}

export function sessionCookie(token: string, expiresAt: Date) {
  return `empire_session=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${Math.floor((expiresAt.getTime() - Date.now()) / 1000)}; Expires=${expiresAt.toUTCString()}`;
}

export const expiredSessionCookie = "empire_session=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT";

export async function getRuntimeEnv() {
  // Deferred so the packaged worker can also be inspected by the local artifact validator.
  return (await import("cloudflare:workers")).env as unknown as {
    DB: D1Database;
    BUCKET: R2Bucket;
    EMPIRE_MEMBER_CODE_KEY?: string;
  };
}

export async function getEmpireSession(request: Request): Promise<SessionRow | null> {
  const token = readCookie(request, "empire_session");
  if (!/^[a-f0-9-]{36}$/i.test(token)) return null;
  const db = await getEmpireDatabase();
  const row = await db
    .prepare(`SELECT s.access, s.expires_at,
      CASE WHEN c.member_id IS NOT NULL AND upper(trim(m.membership_type)) <> 'RIP' AND i.member_id IS NULL THEN m.id ELSE NULL END AS member_id,
      m.membership_type, CASE WHEN da.token IS NULL THEN 0 ELSE 1 END AS delegated
      FROM empire_sessions s
      LEFT JOIN empire_session_members sm ON sm.token = s.token
      LEFT JOIN empire_session_delegates da ON da.token = s.token
      LEFT JOIN empire_members m ON m.id = sm.member_id
      LEFT JOIN empire_inactive_members i ON i.member_id = m.id
      LEFT JOIN empire_member_credentials c ON c.member_id = m.id AND c.code_hash = sm.credential_hash
      WHERE s.token = ?`)
    .bind(token)
    .first<SessionRow & { membership_type: string | null }>();
  if (!row || new Date(row.expires_at).getTime() <= Date.now() || (row.access === "member" && row.member_id === null)) {
    await db.batch([db.prepare("DELETE FROM empire_sessions WHERE token = ?").bind(token), db.prepare("DELETE FROM empire_session_members WHERE token = ?").bind(token), db.prepare("DELETE FROM empire_session_delegates WHERE token = ?").bind(token)]);
    return null;
  }
  const { membership_type, ...session } = row;
  if (session.access === "admin") return session;
  session.playing = playingMembership(membership_type);
  const url = new URL(request.url);
  let endpoint = url.pathname.split("/")[3] ?? "";
  try { endpoint = decodeURIComponent(endpoint); } catch { return null; }
  if (session.delegated && session.member_id !== null && request.headers.get("x-empire-admin") === "1") {
    const section = requestSection(request);
    const sections = await memberSections(db, session.member_id);
    if (section && sections.includes(section)) return { ...session, access: "admin" };
    if (request.method === "GET" && endpoint === "members" && url.searchParams.get("view") === "players" && playerDirectorySections.some((entry) => sections.includes(entry))) {
      return { ...session, access: "admin" };
    }
  }
  if (!session.playing && playingRoutes.has(endpoint)) return null;
  return session;
}

export async function getEmpireAccess(request: Request): Promise<EmpireAccess | null> {
  return (await getEmpireSession(request))?.access ?? null;
}

export async function hasEmpireAccess(request: Request, adminOnly = false): Promise<boolean> {
  const access = await getEmpireAccess(request);
  return access === "admin" || (!adminOnly && access === "member");
}

export function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  return Boolean(origin && origin === new URL(request.url).origin);
}

async function loginRateLimit(db: D1Database, visitor: string) {
  const windowStart = new Date(Date.now() - LOGIN_WINDOW_MS).toISOString();
  await db
    .prepare("DELETE FROM empire_login_attempts WHERE attempted_at < ?")
    .bind(new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString())
    .run();
  const count = await db
    .prepare("SELECT COUNT(*) AS total FROM empire_login_attempts WHERE visitor_hash = ? AND attempted_at >= ?")
    .bind(visitor, windowStart)
    .first<{ total: number }>();
  return Number(count?.total ?? 0) < LOGIN_ATTEMPT_LIMIT;
}

async function recordFailedLogin(db: D1Database, visitor: string) {
  await db
    .prepare("INSERT INTO empire_login_attempts (visitor_hash, attempted_at) VALUES (?, ?)")
    .bind(visitor, new Date().toISOString())
    .run();
}

async function createEmpireSession(db: D1Database, access: EmpireAccess, memberId: number | null = null, credentialHash: string | null = null) {
  const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);
  const token = crypto.randomUUID();
  const statements = [db.prepare("INSERT INTO empire_sessions (token, access, expires_at, created_at) VALUES (?, ?, ?, ?)")
    .bind(token, access, expiresAt.toISOString(), new Date().toISOString())];
  if (memberId !== null && credentialHash !== null) statements.push(db.prepare("INSERT INTO empire_session_members (token, member_id, credential_hash) VALUES (?, ?, ?)").bind(token, memberId, credentialHash));
  await db.batch(statements);
  return { token, expiresAt };
}

export async function authenticateEmpireAccess(request: Request, access: EmpireAccess, password: string) {
  const db = await getEmpireDatabase();
  const visitor = await fingerprint(request);
  if (!(await loginRateLimit(db, visitor))) return { ok: false as const, rateLimited: true };

  const account = await db.prepare("SELECT access, salt, password_hash FROM empire_access_accounts WHERE access = ?").bind(access).first<AccountRow>();
  const candidateHash = await passwordHash(password, account?.salt ?? "invalid-account-salt");
  const storedHash = account?.password_hash ?? "0".repeat(candidateHash.length);
  const matches = timingSafeStringEqual(candidateHash, storedHash) && Boolean(account);
  if (!matches) {
    await recordFailedLogin(db, visitor);
    return { ok: false as const, rateLimited: false };
  }
  await db.prepare("DELETE FROM empire_login_attempts WHERE visitor_hash = ?").bind(visitor).run();
  const session = await createEmpireSession(db, access);
  return { ok: true as const, ...session };
}

export async function authenticateEmpireMember(request: Request, firstName: string, code: string, delegated = false) {
  const db = await getEmpireDatabase();
  const visitor = await fingerprint(request);
  if (!(await loginRateLimit(db, visitor))) return { ok: false as const, rateLimited: true };

  const firstNameKey = memberFirstName(firstName);
  const candidates = await db
    .prepare(
      `SELECT m.id, c.salt, c.code_hash
       FROM empire_members m
       INNER JOIN empire_member_credentials c ON c.member_id = m.id
       WHERE lower(substr(trim(m.name), 1, instr(trim(m.name) || ' ', ' ') - 1)) = ? AND ${activeMemberSql("m")}`,
    )
    .bind(firstNameKey)
    .all<MemberCredentialRow & { id: number }>();
  let matchedMemberId: number | null = null;
  let matchedCredentialHash: string | null = null;
  for (const candidate of candidates.results ?? []) {
    const candidateHash = await passwordHash(code, candidate.salt);
    if (timingSafeStringEqual(candidateHash, candidate.code_hash)) {
      matchedMemberId = candidate.id;
      matchedCredentialHash = candidate.code_hash;
    }
  }
  if (matchedMemberId === null) {
    if (!(candidates.results ?? []).length) {
      await passwordHash(code, "invalid-member-salt");
    }
    await recordFailedLogin(db, visitor);
    return { ok: false as const, rateLimited: false };
  }
  await db.prepare("DELETE FROM empire_login_attempts WHERE visitor_hash = ?").bind(visitor).run();
  const session = await createEmpireSession(db, "member", matchedMemberId, matchedCredentialHash);
  if (delegated) await db.prepare("INSERT INTO empire_session_delegates (token) VALUES (?)").bind(session.token).run();
  return { ok: true as const, ...session };
}

export async function endEmpireSession(request: Request) {
  const token = readCookie(request, "empire_session");
  if (/^[a-f0-9-]{36}$/i.test(token)) {
    const db = await getEmpireDatabase();
    await db.batch([db.prepare("DELETE FROM empire_sessions WHERE token = ?").bind(token), db.prepare("DELETE FROM empire_session_members WHERE token = ?").bind(token), db.prepare("DELETE FROM empire_session_delegates WHERE token = ?").bind(token)]);
  }
}

export async function rotateEmpireAccess(access: EmpireAccess, password: string) {
  const salt = hex(crypto.getRandomValues(new Uint8Array(18)));
  const hash = await passwordHash(password, salt);
  const db = await getEmpireDatabase();
  await db
    .prepare("UPDATE empire_access_accounts SET salt = ?, password_hash = ?, updated_at = ? WHERE access = ?")
    .bind(salt, hash, new Date().toISOString(), access)
    .run();
  await db.prepare("DELETE FROM empire_sessions WHERE access = ?").bind(access).run();
}

export function unauthorized() {
  return Response.json(
    { error: "This area requires the correct Empire access password." },
    { status: 401 },
  );
}

export async function getEmpireDatabase() {
  const runtime = await getRuntimeEnv();
  if (!runtime.DB) throw new Error("The club database is not available yet.");
  if (!ready) {
    ready = runtime.DB.batch([
      runtime.DB.prepare(`CREATE TABLE IF NOT EXISTS empire_members (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        address TEXT NOT NULL,
        phone TEXT NOT NULL,
        email TEXT NOT NULL,
        membership_type TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`),
      runtime.DB.prepare(`CREATE TABLE IF NOT EXISTS empire_member_credentials (
        member_id INTEGER PRIMARY KEY,
        salt TEXT NOT NULL,
        code_hash TEXT NOT NULL,
        encrypted_code TEXT NOT NULL,
        code_fingerprint TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`),
      runtime.DB.prepare(`CREATE TABLE IF NOT EXISTS empire_member_code_keys (
        id INTEGER PRIMARY KEY,
        secret TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`),
      runtime.DB.prepare(`CREATE TABLE IF NOT EXISTS empire_inactive_members (
        member_id INTEGER PRIMARY KEY,
        deactivated_at TEXT NOT NULL
      )`),
      runtime.DB.prepare(`CREATE TABLE IF NOT EXISTS empire_member_code_recoveries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        member_id INTEGER NOT NULL,
        reason TEXT NOT NULL,
        recovered_at TEXT NOT NULL
      )`),
      runtime.DB.prepare(`CREATE TABLE IF NOT EXISTS empire_committee (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        role TEXT NOT NULL,
        name TEXT NOT NULL,
        phone TEXT NOT NULL,
        sort_order INTEGER NOT NULL,
        created_at TEXT NOT NULL
      )`),
      runtime.DB.prepare(`CREATE TABLE IF NOT EXISTS empire_committee_meta (
        id INTEGER PRIMARY KEY,
        seeded_at TEXT NOT NULL
      )`),
      runtime.DB.prepare(`CREATE TABLE IF NOT EXISTS empire_maintenance_slots (
  booking_date TEXT NOT NULL,
  rink_number INTEGER NOT NULL,
  time_slot TEXT NOT NULL,
  closed INTEGER NOT NULL CHECK(closed IN (0,1)),
  PRIMARY KEY(booking_date,rink_number,time_slot)
)`),
      runtime.DB.prepare(`CREATE TABLE IF NOT EXISTS empire_bookings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        booking_date TEXT NOT NULL,
        rink_number INTEGER NOT NULL,
        time_slot TEXT NOT NULL,
        booking_name TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`),
      runtime.DB.prepare(
        "CREATE UNIQUE INDEX IF NOT EXISTS empire_bookings_slot_unique ON empire_bookings (booking_date, rink_number, time_slot)",
      ),
      runtime.DB.prepare(`CREATE TABLE IF NOT EXISTS empire_player_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        match_name TEXT NOT NULL,
        match_date TEXT NOT NULL,
        players_required INTEGER NOT NULL,
        names_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL
      )`),
      runtime.DB.prepare(`CREATE TABLE IF NOT EXISTS empire_news (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        summary TEXT NOT NULL,
        body TEXT NOT NULL,
        category TEXT NOT NULL,
        accent TEXT NOT NULL,
        emoji TEXT NOT NULL,
        published_at TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`),
      runtime.DB.prepare(`CREATE TABLE IF NOT EXISTS empire_news_assets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        news_id INTEGER NOT NULL UNIQUE,
        object_key TEXT NOT NULL,
        file_name TEXT NOT NULL,
        content_type TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`),
      runtime.DB.prepare(`CREATE TABLE IF NOT EXISTS empire_uploads (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        category TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        file_name TEXT NOT NULL,
        object_key TEXT NOT NULL,
        content_type TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`),
      runtime.DB.prepare(`CREATE TABLE IF NOT EXISTS empire_gallery_albums (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      )`),
      runtime.DB.prepare(`CREATE TABLE IF NOT EXISTS empire_gallery_photos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        album_id INTEGER NOT NULL,
        object_key TEXT NOT NULL,
        file_name TEXT NOT NULL,
        content_type TEXT NOT NULL,
        sort_order INTEGER NOT NULL,
        created_at TEXT NOT NULL
      )`),
      runtime.DB.prepare(
        "CREATE INDEX IF NOT EXISTS idx_empire_gallery_photos_album_sort ON empire_gallery_photos (album_id, sort_order)",
      ),
      runtime.DB.prepare(`CREATE TABLE IF NOT EXISTS empire_team_sheets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        opponent TEXT NOT NULL,
        competition TEXT NOT NULL,
        match_date TEXT NOT NULL,
        rink_count INTEGER NOT NULL,
        rinks_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`),
      runtime.DB.prepare(
        "CREATE INDEX IF NOT EXISTS idx_empire_team_sheets_date ON empire_team_sheets (match_date)",
      ),
      runtime.DB.prepare(`CREATE TABLE IF NOT EXISTS empire_member_unavailability (
        member_id INTEGER NOT NULL,
        match_date TEXT NOT NULL,
        PRIMARY KEY (member_id, match_date)
      )`),
      runtime.DB.prepare("CREATE INDEX IF NOT EXISTS idx_empire_unavailability_date ON empire_member_unavailability (match_date)"),
      runtime.DB.prepare("CREATE TABLE IF NOT EXISTS empire_team_sheet_archives (sheet_id INTEGER PRIMARY KEY, archived_at TEXT NOT NULL)"),
      runtime.DB.prepare(`CREATE TABLE IF NOT EXISTS empire_access_accounts (
        access TEXT PRIMARY KEY,
        salt TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`),
      runtime.DB.prepare(`CREATE TABLE IF NOT EXISTS empire_sessions (
        token TEXT PRIMARY KEY,
        access TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`),
      runtime.DB.prepare("CREATE INDEX IF NOT EXISTS empire_sessions_expiry ON empire_sessions (expires_at)"),
      runtime.DB.prepare("CREATE TABLE IF NOT EXISTS empire_session_members (token TEXT PRIMARY KEY, member_id INTEGER NOT NULL, credential_hash TEXT)"),
      runtime.DB.prepare("CREATE TABLE IF NOT EXISTS empire_session_delegates (token TEXT PRIMARY KEY)"),
      runtime.DB.prepare("DELETE FROM empire_session_members WHERE token NOT IN (SELECT token FROM empire_sessions)"),
      runtime.DB.prepare("DELETE FROM empire_session_delegates WHERE token NOT IN (SELECT token FROM empire_sessions)"),
      runtime.DB.prepare(`CREATE TABLE IF NOT EXISTS empire_login_attempts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        visitor_hash TEXT NOT NULL,
        attempted_at TEXT NOT NULL
      )`),
      runtime.DB.prepare("CREATE INDEX IF NOT EXISTS empire_login_attempts_visitor_time ON empire_login_attempts (visitor_hash, attempted_at)"),
      ...initialAccounts.map((account) =>
        runtime.DB.prepare("INSERT OR IGNORE INTO empire_access_accounts (access, salt, password_hash, updated_at) VALUES (?, ?, ?, ?)").bind(account.access, account.salt, account.hash, new Date().toISOString()),
      ),
      ...initialAccounts.map((account) =>
        runtime.DB.prepare("UPDATE empire_access_accounts SET salt = ?, password_hash = ?, updated_at = ? WHERE access = ? AND password_hash = ?").bind(account.salt, account.hash, new Date().toISOString(), account.access, account.legacyHash),
      ),
      runtime.DB.prepare("DELETE FROM empire_access_accounts WHERE access = 'member'"),
    ])
      .then(async () => {
        await ensureEmpireSchemaCompatibility(runtime.DB);
        await ensureBookingNotesColumn(runtime.DB);
        await ensureSessionCredentialHashColumn(runtime.DB);
        const configuredSecret = await configuredMemberCodeSecret();
        if (configuredSecret) {
          await runtime.DB
            .prepare("INSERT OR IGNORE INTO empire_member_code_keys (id, secret, created_at, updated_at) VALUES (1, ?, ?, ?)")
            .bind(configuredSecret, new Date().toISOString(), new Date().toISOString())
            .run();
        }
        const seededAt = new Date().toISOString();
        const seedMarker = await runtime.DB
          .prepare("INSERT OR IGNORE INTO empire_committee_meta (id, seeded_at) VALUES (1, ?)")
          .bind(seededAt)
          .run();
        if (Number(seedMarker.meta.changes ?? 0) === 0) return;
        const count = await runtime.DB
          .prepare("SELECT COUNT(*) AS total FROM empire_committee")
          .first<{ total: number }>();
        if (Number(count?.total ?? 0) > 0) return;
        await runtime.DB.batch(
          initialCommittee.map(([role, name, phone], index) =>
            runtime.DB
              .prepare(
                "INSERT INTO empire_committee (id, role, name, phone, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?)",
              )
              .bind(index + 1, role, name, phone, index + 1, seededAt),
          ),
        );
      })
      .catch((error) => {
        ready = null;
        throw error;
      });
  }
  await ready;
  return runtime.DB;
}

async function ensureSessionCredentialHashColumn(db: D1Database) {
  const hasColumn = async () => {
    const columns = await db.prepare("PRAGMA table_info(empire_session_members)").all<{ name: string }>();
    return (columns.results ?? []).some(column => column.name === "credential_hash");
  };
  if (await hasColumn()) return;
  try {
    await db.prepare("ALTER TABLE empire_session_members ADD COLUMN credential_hash TEXT").run();
  } catch (error) {
    if (!(await hasColumn())) throw error;
  }
}

async function ensureBookingNotesColumn(db: D1Database) {
  const bookingColumns=await db.prepare("PRAGMA table_info(empire_bookings)").all<{name:string}>();
  if (!(bookingColumns.results??[]).some(column=>column.name==="notes")) {
    try { await db.prepare("ALTER TABLE empire_bookings ADD COLUMN notes TEXT NOT NULL DEFAULT ''").run(); }
    catch (error) {
      const checked=await db.prepare("PRAGMA table_info(empire_bookings)").all<{name:string}>();
      if (!(checked.results??[]).some(column=>column.name==="notes")) throw error;
    }
  }
}

async function ensureEmpireSchemaCompatibility(db: D1Database) {
  const columns = await db
    .prepare("PRAGMA table_info(empire_members)")
    .all<{ name: string }>();
  const hasDateOfBirth = (columns.results ?? []).some((column) => column.name === "date_of_birth");
  if (!(columns.results ?? []).some((column) => column.name === "gender")) {
    try { await db.prepare("ALTER TABLE empire_members ADD COLUMN gender TEXT").run(); }
    catch (error) { const updated=await db.prepare("PRAGMA table_info(empire_members)").all<{name:string}>(); if (!(updated.results??[]).some(column=>column.name==='gender')) throw error; }
  }
  for (const field of ["home_phone", "mobile_phone"]) {
    if ((columns.results??[]).some(column=>column.name===field)) continue;
    try { await db.prepare(`ALTER TABLE empire_members ADD COLUMN ${field} TEXT NOT NULL DEFAULT ''`).run(); }
    catch (error) {
      const refreshed=await db.prepare("PRAGMA table_info(empire_members)").all<{name:string}>();
      if (!(refreshed.results??[]).some(column=>column.name===field)) throw error;
    }
  }
  if (hasDateOfBirth) return;

  // The first production schema did not include date_of_birth. D1 keeps that
  // existing table when CREATE TABLE IF NOT EXISTS runs, so add the nullable
  // column explicitly without touching any member rows or IDs.
  try {
    await db.prepare("ALTER TABLE empire_members ADD COLUMN date_of_birth TEXT").run();
  } catch (error) {
    const refreshed = await db
      .prepare("PRAGMA table_info(empire_members)")
      .all<{ name: string }>();
    if (!(refreshed.results ?? []).some((column) => column.name === "date_of_birth")) {
      throw error;
    }
  }
}

export function cleanText(value: unknown, maximum: number) {
  return typeof value === "string" ? value.trim().slice(0, maximum) : "";
}

export function assertRequestSize(request: Request, maximumBytes: number) {
  const contentLength = request.headers.get("content-length");
  if (contentLength && /^\d+$/.test(contentLength) && Number(contentLength) > maximumBytes) {
    throw new RequestBodyTooLargeError();
  }
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  assertRequestSize(request, JSON_BODY_LIMIT_BYTES);
  if (!request.body) throw new InvalidRequestBodyError();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > JSON_BODY_LIMIT_BYTES) {
        await reader.cancel();
        throw new RequestBodyTooLargeError();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("JSON body must be an object.");
    }
    return parsed as Record<string, unknown>;
  } catch {
    throw new InvalidRequestBodyError();
  }
}

export function apiError(error: unknown) {
  if (error instanceof RequestBodyTooLargeError) {
    return Response.json(
      { error: "That request is too large." },
      { status: 413, headers: { "cache-control": "no-store" } },
    );
  }
  if (error instanceof InvalidRequestBodyError) {
    return Response.json(
      { error: "Please send a valid request." },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }
  console.error("Empire API error", error);
  return Response.json(
    { error: "We could not complete that request. Please try again." },
    { status: 500 },
  );
}
