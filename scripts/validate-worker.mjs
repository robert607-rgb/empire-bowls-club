import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Miniflare } from "miniflare";

const defaultRoot = fileURLToPath(new URL("../", import.meta.url));

// Vinext's Cloudflare tracing adapter imports a workerd built-in module.
export async function createBuiltWorker(projectRoot = defaultRoot, bindings = {}, serveAssets = false) {
  const serverDir = path.join(projectRoot, "dist", "server");
  const config = JSON.parse(await readFile(path.join(serverDir, "wrangler.json"), "utf8"));
  const entries = await readdir(serverDir, { recursive: true, withFileTypes: true });
  const modules = Object.fromEntries(await Promise.all(
    entries.filter(entry => entry.isFile() && /\.(?:js|mjs)$/.test(entry.name))
      .map(async entry => {
        const filename = path.join(entry.parentPath, entry.name);
        const moduleName = path.relative(serverDir, filename).split(path.sep).join("/");
        return [moduleName, { type: "esm", contents: await readFile(filename, "utf8") }];
      }),
  ));

  return new Miniflare({
    workers: [{
      config: {
        type: "worker",
        name: config.name,
        compatibilityDate: config.compatibility_date,
        compatibilityFlags: config.compatibility_flags,
        manifest: { mainModule: config.main, modulesRoot: serverDir, modules },
        assets: serveAssets ? { directory: path.join(projectRoot, "dist", "client"), hasUserWorker: true } : undefined,
        env: {
          ASSETS: serveAssets
            ? { type: "assets" }
            : { type: "fetcher", handler: () => new Response("Not found", { status: 404 }) },
          ...bindings,
        },
      },
    }],
  });
}

export async function validateBuiltWorker(projectRoot = defaultRoot) {
  JSON.parse(await readFile(path.join(projectRoot, "dist", ".openai", "hosting.json"), "utf8"));
  const worker = await createBuiltWorker(projectRoot);
  try {
    const response = await worker.dispatchFetch("http://localhost/robots.txt");
    const body = await response.text();
    if (response.status !== 200 || !body.includes("Sitemap:")) {
      throw new Error(`Built Worker did not serve robots.txt (HTTP ${response.status}).`);
    }
  } finally {
    await worker.dispose();
  }
  console.log("Validated the built Worker and hosting manifest.");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await validateBuiltWorker();
}
