// On-page SEO: POD title/Organization name, hreflang on both hosts, www -> apex 301.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "wcos-seo-"));
Object.assign(process.env, { NODE_ENV: "test", ADMIN_API_KEY: "k", RATE_LIMIT_DISABLED: "true", STORE_PERSIST_PATH: path.join(tmp, "state.json"), APP_ENCRYPTION_KEY: "z".repeat(40) });
const { createApp } = await import("./create-app.js");
const app = await createApp({ generatedDir: tmp });
const server = app.listen(0);
const port = server.address().port;

const HREFLANGS = ["de-CH", "fr-CH", "en", "x-default"];

function req({ urlPath = "/", host, method = "GET" } = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request({
      hostname: "127.0.0.1",
      port,
      path: urlPath,
      method,
      headers: { Host: host, Accept: "text/html,application/xhtml+xml" },
    }, res => {
      const chunks = [];
      res.on("data", c => chunks.push(c));
      res.on("end", () => resolve({
        status: res.statusCode,
        location: res.headers.location || "",
        text: Buffer.concat(chunks).toString("utf8"),
      }));
    });
    r.on("error", reject);
    r.end();
  });
}

function title(html) {
  return html.match(/<title>([^<]*)<\/title>/)?.[1] || "";
}
function orgName(html) {
  const raw = html.match(/<script type="application\/ld\+json">(\s*\{[\s\S]*?\}\s*)<\/script>/)?.[1];
  assert.ok(raw, "missing JSON-LD");
  const data = JSON.parse(raw);
  const objs = data["@graph"] || [data];
  const org = objs.find(o => o && o["@type"] === "Organization");
  assert.ok(org, "missing Organization");
  return org.name;
}
function hreflangMap(html) {
  const map = {};
  for (const m of html.matchAll(/<link\s+rel="alternate"\s+hreflang="([^"]+)"\s+href="([^"]+)"\s*\/?>/g)) {
    map[m[1]] = m[2];
  }
  return map;
}
function assertHreflang(html, canonical, label) {
  const map = hreflangMap(html);
  assert.deepEqual(Object.keys(map).sort(), [...HREFLANGS].sort(), `${label} hreflang keys`);
  for (const k of HREFLANGS) {
    assert.equal(map[k], canonical, `${label} hreflang ${k}`);
  }
}

const result = {};
try {
  const podHome = await req({ urlPath: "/", host: "pod.swisspro.site" });
  assert.equal(podHome.status, 200);
  assert.match(title(podHome.text), /\| POD$/);
  assert.doesNotMatch(title(podHome.text), /POD\.AI/);
  assert.equal(orgName(podHome.text), "POD");
  assertHreflang(podHome.text, "https://pod.swisspro.site/", "pod home");
  result.pod_home = "pass";

  const studio = await req({ urlPath: "/studio.html", host: "pod.swisspro.site" });
  assert.equal(studio.status, 200);
  assert.match(title(studio.text), /· POD$/);
  assert.equal(orgName(studio.text), "POD");
  assertHreflang(studio.text, "https://pod.swisspro.site/studio.html", "studio");
  result.pod_studio = "pass";

  for (const [p, suffix, canon] of [
    ["/shipping", "— POD", "https://pod.swisspro.site/shipping"],
    ["/returns", "— POD", "https://pod.swisspro.site/returns"],
    ["/privacy", "— POD", "https://pod.swisspro.site/privacy"],
    ["/terms", "— POD", "https://pod.swisspro.site/terms"],
    ["/contact", "— POD", "https://pod.swisspro.site/contact"],
  ]) {
    const r = await req({ urlPath: p, host: "pod.swisspro.site" });
    assert.equal(r.status, 200, p);
    assert.ok(title(r.text).endsWith(suffix), `${p} title ${title(r.text)}`);
    assert.doesNotMatch(title(r.text), /POD\.AI/);
    assert.equal(orgName(r.text), "POD", p);
    assertHreflang(r.text, canon, p);
  }
  result.pod_subpages = "pass";

  const imprint = await req({ urlPath: "/imprint", host: "pod.swisspro.site" });
  assert.equal(imprint.status, 200);
  assert.equal(title(imprint.text), "Imprint (Impressum) — POD");
  assert.equal(orgName(imprint.text), "POD");
  assertHreflang(imprint.text, "https://pod.swisspro.site/imprint", "imprint");
  result.imprint = "pass";

  // No 'POD.AI' left in title / meta description / JSON-LD of any public pod page (body copy is out of scope).
  for (const p of ["/", "/studio.html", "/shipping", "/returns", "/privacy", "/terms", "/imprint", "/contact", "/checkout", "/payment-success.html", "/proof.html", "/account"]) {
    const r = await req({ urlPath: p, host: "pod.swisspro.site" });
    assert.equal(r.status, 200, p);
    assert.doesNotMatch(title(r.text), /POD\.AI/, `${p} title`);
    const ld = [...r.text.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => m[1]).join("");
    assert.doesNotMatch(ld, /POD\.AI/, `${p} JSON-LD`);
    assert.doesNotMatch(r.text.match(/<meta name="description" content="([^"]*)"/)?.[1] || "", /POD\.AI/, `${p} meta description`);
  }
  const home0 = (await req({ urlPath: "/", host: "pod.swisspro.site" })).text;
  const ld0 = JSON.parse(home0.match(/<script type="application\/ld\+json">(\s*\{[\s\S]*?\}\s*)<\/script>/)[1])["@graph"];
  assert.equal(ld0.find(o => o["@type"] === "WebSite").name, "POD");
  const ldStudio = JSON.parse((await req({ urlPath: "/studio.html", host: "pod.swisspro.site" })).text.match(/<script type="application\/ld\+json">(\s*\{[\s\S]*?\}\s*)<\/script>/)[1])["@graph"];
  assert.equal(JSON.stringify(ldStudio.find(o => o["@type"] === "BreadcrumbList")).includes("POD.AI"), false);
  result.no_pod_ai_on_pod = "pass";

  // Footer script: © line is host-aware (POD on pod, Pod.AI on podai); never the old 'POD.AI' literal.
  const ft = (await req({ urlPath: "/footer.js", host: "pod.swisspro.site" })).text;
  assert.match(ft, /BRAND=\/\(\?:\^\|\\\.\)podai\\\.swisspro\\\.site\$\/i\.test\(location\.hostname\)\?'Pod\.AI':'POD'/);
  assert.match(ft, /&copy; 2026 '\+BRAND\+'/);
  assert.doesNotMatch(ft, /&copy; 2026 POD\.AI/);
  // 404 pages
  const nf1 = await req({ urlPath: "/nope-page", host: "pod.swisspro.site" });
  assert.equal(nf1.status, 404); assert.match(title(nf1.text), /· POD$/); assert.match(nf1.text, /© 2026 POD</); assert.doesNotMatch(nf1.text, /POD\.AI/);
  const nf2 = await req({ urlPath: "/nope-page", host: "podai.swisspro.site" });
  assert.equal(nf2.status, 404); assert.match(title(nf2.text), /· Pod\.AI$/); assert.match(nf2.text, /© 2026 Pod\.AI</);
  result.not_found_brands = "pass";
  // Visible UI: header, chat and i18n are host-aware; no leftover 'POD.AI' literals in the rendered fallbacks.
  const hdrSrc = (await req({ urlPath: "/header.js", host: "pod.swisspro.site" })).text;
  assert.match(hdrSrc, /"Pod\.AI"/);
  assert.match(hdrSrc, /"POD"/);
  assert.doesNotMatch(hdrSrc, /aria-label="POD\.AI/);
  assert.doesNotMatch(hdrSrc, />POD\.AI<\/b>/);
  const chatSrc = (await req({ urlPath: "/home-chat.js", host: "pod.swisspro.site" })).text;
  assert.match(chatSrc, /ASSISTANT="Pod\.AI"/);
  assert.match(chatSrc, /Ask Pod\.AI/);
  assert.doesNotMatch(chatSrc, /ASSISTANT="POD"/);
  assert.doesNotMatch(chatSrc, />POD\.AI assistant</);
  const i18nSrc = (await req({ urlPath: "/i18n.js", host: "pod.swisspro.site" })).text;
  assert.match(i18nSrc, /applyAssistantName/);
  assert.match(i18nSrc, /join\("Pod\.AI"\)/);
  assert.match(i18nSrc, /en:'Ask Pod\.AI'/);
  // pricing keys on podai stay Pod.AI (not rewritten from POD.AI).
  assert.match(i18nSrc, /en:'Pod\.AI pricing'/);
  const login = (await req({ urlPath: "/admin-login.html", host: "pod.swisspro.site" })).text;
  assert.match(login, /<title>POD Admin · Sign in<\/title>/);
  assert.match(login, />POD Admin</);
  assert.doesNotMatch(login, />POD\.AI Admin</);
  const adminPage = (await req({ urlPath: "/admin", host: "pod.swisspro.site" })).text;
  assert.match(adminPage, /Pod\.AI Agent:/);
  assert.doesNotMatch(adminPage, /POD\.AI Agent:/);
  result.visible_ui_brands = "pass";


  const podaiHome = await req({ urlPath: "/", host: "podai.swisspro.site" });
  assert.equal(podaiHome.status, 200);
  assert.match(title(podaiHome.text), /\| Pod\.AI$/);
  assert.equal(orgName(podaiHome.text), "Pod.AI");
  assertHreflang(podaiHome.text, "https://podai.swisspro.site/", "podai home");
  assert.doesNotMatch(podaiHome.text.match(/<title>([^<]*)<\/title>/)[1], /POD\.AI/);
  assert.match(podaiHome.text, /<meta property="og:site_name" content="Pod\.AI"\/>/);
  result.podai_home = "pass";

  for (const [p, canon] of [
    ["/pricing", "https://podai.swisspro.site/pricing"],
    ["/woocommerce", "https://podai.swisspro.site/woocommerce"],
    ["/contact", "https://podai.swisspro.site/contact"],
    ["/support", "https://podai.swisspro.site/support"],
    ["/privacy", "https://podai.swisspro.site/privacy"],
    ["/terms", "https://podai.swisspro.site/terms"],
    ["/security", "https://podai.swisspro.site/security"],
    ["/dpa", "https://podai.swisspro.site/dpa"],
  ]) {
    const r = await req({ urlPath: p, host: "podai.swisspro.site" });
    assert.equal(r.status, 200, p);
    assert.match(title(r.text), /Pod\.AI/, p);
    assert.doesNotMatch(title(r.text), /(?<!Pod)\.AI/, `${p} must keep Pod.AI branding`);
    assert.equal(orgName(r.text), "Pod.AI", p);
    assertHreflang(r.text, canon, "podai " + p);
  }
  result.podai_subpages = "pass";

  const wwwPod = await req({ urlPath: "/studio.html?kit=1", host: "www.pod.swisspro.site" });
  assert.equal(wwwPod.status, 301);
  assert.equal(wwwPod.location, "https://pod.swisspro.site/studio.html?kit=1");

  const wwwPodai = await req({ urlPath: "/pricing?plan=free", host: "www.podai.swisspro.site" });
  assert.equal(wwwPodai.status, 301);
  assert.equal(wwwPodai.location, "https://podai.swisspro.site/pricing?plan=free");

  const apexNoRedirect = await req({ urlPath: "/?lang=de", host: "pod.swisspro.site" });
  assert.equal(apexNoRedirect.status, 200);
  // ?lang= is not a server-side language URL; hreflang stays on the canonical without a lang param.
  assertHreflang(apexNoRedirect.text, "https://pod.swisspro.site/", "pod ?lang=");

  const local = await req({ urlPath: "/", host: "127.0.0.1" });
  assert.equal(local.status, 200);
  result.www_301 = "pass";
} finally {
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(JSON.stringify({ ok: true, result }, null, 2));
