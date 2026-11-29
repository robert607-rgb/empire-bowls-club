import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test, { after, before } from "node:test";
import { createBuiltWorker } from "../scripts/validate-worker.mjs";

let worker;

before(async () => {
  worker = await createBuiltWorker();
});

after(async () => {
  await worker?.dispose();
});

function fetchWorker(url, options) {
  return worker.dispatchFetch(url, { ...options, redirect: "manual" });
}

const seoMetadata = /<link(?=[^>]*\brel=["']canonical["'])(?=[^>]*\bhref=["']https:\/\/empirebowlsclub\.co\.uk\/?["'])[^>]*>/i;
const pageTitle = /<title>Empire Bowls Club Greenhithe \| Lawn bowls in Kent<\/title>/i;
const pageDescription = /<meta[^>]+name=["']description["'][^>]+content=["'][^"']*Greenhithe[^"']*lawn bowls[^"']*["'][^>]*>/i;

test("renders club search metadata and security headers", async () => {
  const response = await fetchWorker("http://localhost/", {
    headers: { accept: "text/html" },
  });

  assert.equal(response.status, 200);
  assert.match(
    response.headers.get("content-type") ?? "",
    /^text\/html\b/i,
  );
  assert.match(response.headers.get("content-security-policy") ?? "", /default-src 'self'/);
  assert.equal(response.headers.get("x-frame-options"), "DENY");
  const html = await response.text();
  assert.match(html, seoMetadata);
  assert.match(html, pageTitle);
  assert.match(html, pageDescription);
  assert.match(html, /application\/ld\+json/);
  assert.match(html, /optimized\/club\/empire-green-clubhouse\.webp/);
});

test("old Google links redirect once and public pages have their own canonical URLs", async () => {
  for (const [old, target] of [["home", "/"], ["about-our-club", "/about"], ["the-committee", "/about"], ["2025-club-champions1", "/about"], ["2022-club-achievements", "/about"], ["empires-sponsors", "/sponsors"], ["contact", "/contact"], ["fixtures", "/fixtures"], ["new-members-paperwork", "/play-bowls"]]) {
    for (const origin of ["http://www.empirebowlsclub.co.uk", "https://www.empirebowlsclub.co.uk", "https://empirebowlsclub.co.uk"]) {
      const response = await fetchWorker(`${origin}/community/empire-bowls-club-14829/${old}/`);
      assert.equal(response.status, 301);
      assert.equal(response.headers.get("location"), `https://empirebowlsclub.co.uk${target}`);
    }
  }
  for (const path of ["/about", "/news", "/gallery", "/sponsors", "/fixtures", "/play-bowls", "/contact"]) {
    const response = await fetchWorker(`https://empirebowlsclub.co.uk${path}`, { headers: { accept: "text/html" } });
    assert.equal(response.status, 200, path);
    const html = await response.text();
    assert.ok(html.includes(`href="https://empirebowlsclub.co.uk${path}"`), `canonical ${path}`);
    assert.ok(html.includes(`href="/contact"`), "crawlable navigation");
    if(path==="/about")assert.ok(!html.includes("The people of Empire"), "committee removed from About");
    if(path==="/contact")assert.ok(html.includes("contact-committee-heading"), "Contact contains the committee section");
  }
  const www = await fetchWorker("https://www.empirebowlsclub.co.uk/about?ref=google");
  assert.equal(www.headers.get("location"), "https://empirebowlsclub.co.uk/about?ref=google");
  const missing = await fetchWorker("https://empirebowlsclub.co.uk/not-a-real-page");
  assert.equal(missing.status, 404);
});


test("crawler files are served without relying on static asset fallback", async () => {
  for (const path of ["/sitemap.xml", "/robots.txt"]) {
    const response = await fetchWorker(`https://empirebowlsclub.co.uk${path}`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), path.endsWith("xml") ? /application\/xml/ : /text\/plain/);
    const body = await response.text();
    assert.ok(body.includes("https://empirebowlsclub.co.uk/"));
    assert.ok(!body.includes("<html"));
    if (path.endsWith("txt")) {
      assert.match(body, /^Allow: \/api\/empire\/gallery\/image\s*$/m);
      assert.match(body, /^Disallow: \/api\/\s*$/m);
    }
    if (path.endsWith("xml")) {
      assert.equal((body.match(/<loc>/g) || []).length, 8);
      assert.ok(body.includes("<loc>https://empirebowlsclub.co.uk/gallery</loc>"));
    }
    const head = await fetchWorker(`https://empirebowlsclub.co.uk${path}`, { method: "HEAD" });
    assert.equal(head.status, 200);
    assert.equal(await head.text(), "");
  }
});

test("retired public honours address redirects to About and leaves the sitemap", async () => {
  const response = await fetchWorker("http://localhost/honours", {
    headers: { accept: "text/html" },
  });
  assert.equal(response.status, 308);
  assert.match(response.headers.get("location") ?? "", /\/about$/);
  assert.doesNotMatch(await readFile(new URL("../public/sitemap.xml", import.meta.url), "utf8"), /\/honours/);
});
