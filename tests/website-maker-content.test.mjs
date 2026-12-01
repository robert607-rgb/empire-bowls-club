import assert from "node:assert/strict";
import { pbkdf2Sync } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import test, { before, after } from "node:test";
import { createBuiltWorker } from "../scripts/validate-worker.mjs";

const origin = "https://empirebowlsclub.co.uk";
const adminPassword = "Isolated validation password, 9!";
let worker;
let adminCookie;

before(async () => {
  worker = await createBuiltWorker(undefined, {
    DB: { type: "d1", name: "isolated-content-test" },
    BUCKET: { type: "r2", name: "isolated-content-test" },
    EMPIRE_MEMBER_CODE_KEY: { type: "text", value: "6d".repeat(32) },
  });
  const db = await worker.getD1Database("DB");
  for (const name of (await readdir("drizzle")).filter((entry) => entry.endsWith(".sql")).sort()) {
    const sql = await readFile("drizzle/" + name, "utf8");
    await db.batch(sql.split("--> statement-breakpoint").map((part) => part.trim()).filter(Boolean).map((part) => db.prepare(part)));
  }
  const ready = await call("/api/empire/committee");
  assert.equal(ready.status, 200, await ready.text());
  const salt = "isolated-content-test-salt";
  const hash = pbkdf2Sync(adminPassword, salt, 100_000, 32, "sha256").toString("hex");
  await db.prepare("INSERT INTO empire_access_accounts (access, salt, password_hash, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(access) DO UPDATE SET salt=excluded.salt, password_hash=excluded.password_hash, updated_at=excluded.updated_at")
    .bind("admin", salt, hash, new Date().toISOString()).run();
  const login = await call("/api/empire/auth", { method: "POST", body: { access: "admin", password: adminPassword } });
  assert.equal(login.status, 200, await login.clone().text());
  adminCookie = login.headers.get("set-cookie")?.split(";")[0];
  assert.ok(adminCookie);
});

after(async () => {
  await worker?.dispose();
});

async function call(path, { method = "GET", body, cookie, asAdmin = false, validOrigin = true } = {}) {
  const headers = new Headers({ origin: validOrigin ? origin : "https://elsewhere.example" });
  if (cookie) headers.set("cookie", cookie);
  if (asAdmin) headers.set("x-empire-admin", "1");
  if (body && !(body instanceof FormData)) headers.set("content-type", "application/json");
  const request = new Request(origin + path, { method, headers, body: body instanceof FormData ? body : JSON.stringify(body) });
  return worker.dispatchFetch(request.url, {
    method, headers: request.headers, body: body === undefined ? undefined : await request.arrayBuffer(),
  });
}

test("sponsors can be published with only a name and description", async () => {
  const body = new FormData();
  body.append("title", "Isolated test sponsor");
  body.append("description", "A sponsor for validating the public listing.");
  const created = await call("/api/empire/sponsors", { method: "POST", body, cookie: adminCookie });
  assert.equal(created.status, 201, await created.clone().text());
  const { sponsor } = await created.json();
  assert.equal(sponsor.website, "");
  assert.equal(sponsor.logoUrl, "");
  const { sponsors } = await (await call("/api/empire/sponsors")).json();
  assert.ok(sponsors.some((item) => item.id === sponsor.id));
  body.append("website", "ftp://example.com");
  assert.equal((await call("/api/empire/sponsors", { method: "POST", body, cookie: adminCookie })).status, 400);
});

test("committee display order changes preserve legacy positions and reach the public list", async () => {
  const path = "/api/empire/committee";
  const db = await worker.getD1Database("DB");
  const legacy = await db.prepare("INSERT INTO empire_committee (role, name, phone, sort_order, created_at) VALUES (?, ?, '', 42, ?)")
    .bind("Legacy role", "Isolated legacy officer", new Date().toISOString()).run();
  const id = Number(legacy.meta.last_row_id);
  const options = { method: "PUT", cookie: adminCookie };
  const edit = { id, role: "Changed role", name: "Isolated legacy officer", sortOrder: 42 };
  assert.equal((await call(path, { ...options, body: edit })).status, 200);
  assert.equal((await call(path, { ...options, body: { ...edit, sortOrder: 21 } })).status, 400);
  assert.equal((await call(path, { ...options, body: { ...edit, sortOrder: 1 } })).status, 200);
  const { members } = await (await call(path)).json();
  const saved = members.find((member) => member.id === id);
  assert.equal(saved.sortOrder, 1);
  assert.equal(saved.role, "Changed role");
  assert.ok(members.slice(0, members.indexOf(saved)).every((member) => member.sortOrder <= 1));
});

test("only grant holders can manage notices while members can read published updates", async () => {
  const path = "/api/empire/notices";
  const body = { title: "An isolated notice", body: "Bring your bowls.", date: "2026-12-01" };
  assert.equal((await call(path)).status, 401);
  assert.equal((await call(path, { method: "POST", body, cookie: adminCookie, validOrigin: false })).status, 403);
  const response = await call(path, { method: "POST", body, cookie: adminCookie });
  assert.equal(response.status, 201, await response.clone().text());
  const { id } = await response.json();
  const memberResponse = await call("/api/empire/members", { method: "POST", cookie: adminCookie, body: {
    name: "Morgan Test", address: "Isolated test address", phone: "00000000000",
    email: "member@example.com", dateOfBirth: "1990-01-01", membershipType: "Social member",
  } });
  assert.equal(memberResponse.status, 201, await memberResponse.clone().text());
  const { member, loginCode } = await memberResponse.json();
  const memberLogin = await call("/api/empire/auth", { method: "POST", body: { access: "member", firstName: "Morgan", code: loginCode ?? member.loginCode } });
  assert.equal(memberLogin.status, 200, await memberLogin.clone().text());
  const memberCookie = memberLogin.headers.get("set-cookie").split(";")[0];
  const { notices } = await (await call(path, { cookie: memberCookie })).json();
  assert.ok(notices.some((notice) => notice.id === id));
  assert.equal((await call(path, { cookie: memberCookie, asAdmin: true })).status, 401);
  assert.equal((await call(path, { method: "PUT", body: { ...body, id }, cookie: memberCookie })).status, 401);
  assert.equal((await call(path, { method: "DELETE", body: { id }, cookie: adminCookie })).status, 200);
  assert.deepEqual((await (await call(path, { cookie: memberCookie })).json()).notices, []);
});
