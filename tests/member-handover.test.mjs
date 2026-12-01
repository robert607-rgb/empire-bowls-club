import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const built = await build({ entryPoints: ["lib/empire-member-handover.ts"], bundle: true, platform: "node", format: "esm", write: false });
const { memberHandover } = await import("data:text/javascript;base64," + Buffer.from(built.outputFiles[0].text).toString("base64"));

test("welcome and non-email handover use the same current code and club URL", () => {
  const junior = { name: "  Jamie Example", membershipType: "Junior member", email: "jamie@example.test", loginCode: "0042" };
  const draft = memberHandover(junior);
  assert.match(draft.mailto, /^mailto:jamie%40example\.test\?/);
  assert.equal(new URL(draft.mailto).searchParams.get("body"), draft.body);
  assert.match(draft.body, /https:\/\/empirebowlsclub\.co\.uk\//);
  assert.match(draft.body, /First name: Jamie/);
  assert.match(draft.body, /Four-digit member code: 0042/);
  assert.match(draft.body, /book a rink/);
  assert.deepEqual(memberHandover({ ...junior, email: "" }), { body: draft.body, mailto: null });
  assert.doesNotMatch(memberHandover({ ...junior, membershipType: "Social member" }).body, /book a rink/);
  assert.equal(memberHandover({ ...junior, membershipType: "RIP" }), null);
  assert.equal(memberHandover({ ...junior, loginCode: "" }), null);
});
