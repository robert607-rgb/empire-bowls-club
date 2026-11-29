import { access } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { validateBuiltWorker } from "./validate-worker.mjs";

const root = process.cwd();
const env = { ...process.env, CLOUDFLARE_TARGET_BUILD: "1" };

const authCheck = spawnSync(process.execPath, ["scripts/check-auth-runtime.mjs", root], {
  cwd: root,
  env,
  stdio: "inherit",
});
if (authCheck.error) throw authCheck.error;
if (authCheck.status !== 0) process.exit(authCheck.status ?? 1);

const typecheck = spawnSync(process.execPath, ["node_modules/typescript/bin/tsc", "--noEmit", "--incremental", "false"], {
  cwd: root,
  env,
  stdio: "inherit",
});
if (typecheck.error) throw typecheck.error;
if (typecheck.status !== 0) process.exit(typecheck.status ?? 1);

const vinext = process.platform === "win32"
  ? path.join(root, "node_modules", ".bin", "vinext.cmd")
  : path.join(root, "node_modules", ".bin", "vinext");
await access(vinext);
const build = spawnSync(vinext, ["build"], {
  cwd: root,
  env,
  stdio: "inherit",
  shell: process.platform === "win32",
});
if (build.error) throw build.error;
if (build.status !== 0) process.exit(build.status ?? 1);

await validateBuiltWorker(root);
