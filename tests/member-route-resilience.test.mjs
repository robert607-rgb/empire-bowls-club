import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { decodeMemberLoginCodes } from "../app/api/empire/member-code-display.ts";

const fixture = { id: 1, name: "Example Member", date_of_birth: null, address: "example", phone: "example", email: "example@example.invalid", membership_type: "Full member", created_at: "2026-01-01", active: 1 };
let role = "admin";
let decodeCalls = 0;
globalThis.__memberRouteDependencies = {
  getEmpireSession: async () => ({access: role, member_id: role === "admin" ? null : 2, playing: true}),
  getEmpireDatabase: async () => ({prepare: () => ({all: async () => ({
    results: role === "admin" ? [fixture] : [{id: fixture.id, name: fixture.name, email: fixture.email, phone: fixture.phone}],
  })})}),
  readMemberLoginCodes: async () => {
    decodeCalls++;
    return decodeMemberLoginCodes([{member_id:1, encrypted_code:"broken"}], async () => {throw new Error("unreadable");});
  },
  apiError: () => new Response(null, {status:500}),
  unauthorized: () => new Response(null,{status:401}),
};
const built = await build({
  entryPoints: ["app/api/empire/members/route.ts"], bundle: true, platform: "node", format: "esm", write: false,
  plugins: [{ name: "mock-member-server", setup(builder) {
    builder.onResolve({filter: /^\.\.\/_server$/}, () => ({path: "server", namespace: "test"}));
    builder.onLoad({filter: /.*/, namespace: "test"}, () => ({
      contents: "export const { getEmpireSession, getEmpireDatabase, readMemberLoginCodes, unauthorized, apiError, cleanText, createMemberWithLogin, hasEmpireAccess, memberDeactivationStatements, reactivateEmpireMember, readJson, sameOrigin } = globalThis.__memberRouteDependencies",
      loader: "js",
    }));
  }}],
});
const { GET } = await import("data:text/javascript;base64," + Buffer.from(built.outputFiles[0].text).toString("base64"));

test("admin still sees the member when its display code is unreadable", async () => {
  role = "admin";
  const response = await GET(new Request("https://example.invalid/api/empire/members"));
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.members[0].name, fixture.name);
  assert.equal(data.members[0].loginCodeStatus, "unavailable");
  assert.equal(data.members[0].loginCode, "");
  assert.equal(decodeCalls, 1);
});

test("ordinary members receive no private code status", async () => {
  role = "member";
  const response = await GET(new Request("https://example.invalid/api/empire/members"));
  const data = await response.json();
  assert.equal(data.members[0].loginCodeStatus, undefined);
  assert.equal(data.members[0].address, undefined);
  assert.equal(decodeCalls, 1);
});
