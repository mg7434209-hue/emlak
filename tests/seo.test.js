/**
 * İlan AI — SEO / AEO testi:  node tests/seo.test.js  (npm test içinde)
 * Sunucuyu boş veriyle açar; robots.txt, noindex kuralları, site haritası,
 * yapay zekâ metinleri ve önbellek başlıklarını denetler.
 */
"use strict";
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const assert = require("assert");

const ROOT = path.join(__dirname, "..");
const PORT = 4100 + Math.floor(Math.random() * 90);
const BASE = `http://localhost:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), "ilanai-seo-"));

let passed = 0;
const failures = [];
async function t(name, fn) {
  try { await fn(); passed++; console.log("  ✓ " + name); }
  catch (e) { failures.push(name); console.log("  ✗ " + name + "\n      " + (e && e.message)); }
}
const get = async (p, h) => {
  const r = await fetch(BASE + p, { headers: Object.assign({ Accept: "text/html" }, h || {}), redirect: "manual" });
  return { s: r.status, h: r.headers, text: await r.text() };
};
const robotsMeta = (html) => { const m = html.match(/<meta name="robots" content="([^"]*)"/i); return m ? m[1] : ""; };

(async () => {
  const srv = spawn("node", ["server.js"], {
    cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), DATA_DIR: DATA, ADMIN_PASS: "seo-test-pass-1", FX_AUTO: "0", EIDS_MODE: "mock" }),
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  srv.stdout.on("data", (d) => { log += d; }); srv.stderr.on("data", (d) => { log += d; });
  const done = (code) => { try { srv.kill(); } catch (e) { /* kapalı */ } try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (e) { /* temizlik */ } process.exit(code); };
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(BASE + "/api/ai/status"); if (r.ok) break; } catch (e) { /* henüz değil */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  console.log(`İlan AI SEO testi (port ${PORT})`);

  await t("robots.txt: her bot grubunda yasak yollar var", async () => {
    const r = await get("/robots.txt");
    assert.strictEqual(r.s, 200);
    const groups = r.text.split(/\n(?=User-agent:)/).filter((g) => /^User-agent:/m.test(g));
    assert.ok(groups.length > 10, "bot grubu az: " + groups.length);
    for (const g of groups) {
      for (const p of ["/admin.html", "/hesap.html", "/stil-rehberi.html", "/eids/", "/api/"]) {
        assert.ok(g.includes("Disallow: " + p), g.split("\n")[0] + " grubunda " + p + " yasağı yok");
      }
    }
    assert.ok(/^Sitemap: https:\/\/www\.ilanai\.info\/sitemap\.xml$/m.test(r.text));
  });

  await t("ana sayfa, rehber, ilan listesi dizine açık", async () => {
    for (const p of ["/", "/rehber.html", "/ilanlar.html", "/eids.html", "/ilan-ver.html"]) {
      const r = await get(p);
      assert.strictEqual(r.s, 200, p);
      assert.ok(!/noindex/.test(robotsMeta(r.text)), p + " noindex olmamalı");
      assert.ok(!r.h.get("x-robots-tag"), p + " X-Robots-Tag olmamalı");
    }
  });

  await t("ilanı olmayan kategori/bölge sayfası noindex, follow (200 kalır)", async () => {
    for (const p of ["/antalya", "/manavgat-satilik-villa", "/satilik-daire"]) {
      const r = await get(p);
      assert.strictEqual(r.s, 200, p);
      assert.strictEqual(robotsMeta(r.text), "noindex, follow", p);
      assert.strictEqual(r.h.get("x-robots-tag"), "noindex, follow", p);
    }
  });

  await t("bilinmeyen ilan, satıcısız mağaza ve giriş sayfası noindex", async () => {
    for (const p of ["/ilan.html?id=EA999999", "/ilan.html", "/magaza.html", "/magaza.html?u=yok", "/giris.html"]) {
      const r = await get(p);
      assert.strictEqual(r.s, 200, p);
      assert.strictEqual(robotsMeta(r.text), "noindex, follow", p);
    }
  });

  await t("noindex yalnız bir kez yazılır (favoriler)", async () => {
    const r = await get("/favoriler.html");
    assert.strictEqual((r.text.match(/<meta name="robots"/g) || []).length, 1);
  });

  await t("site haritası noindex sayfaları içermez", async () => {
    const r = await get("/sitemap.xml", { Accept: "application/xml" });
    assert.strictEqual(r.s, 200);
    for (const p of ["favoriler.html", "giris.html", "magaza.html<", "hesap.html", "admin.html", "stil-rehberi.html"]) {
      assert.ok(!r.text.includes(p), "sitemap " + p + " içeriyor");
    }
    assert.ok(r.text.includes("https://www.ilanai.info/rehber.html"));
    const st = fs.readFileSync(path.join(ROOT, "sitemap.xml"), "utf8");
    assert.ok(!/giris\.html|magaza\.html|favoriler\.html|stil-rehberi\.html/.test(st), "statik sitemap noindex sayfa içeriyor");
  });

  await t("yapay zekâ metinleri yayın kuralıyla tutarlı (yönetici onayı yok, EİDS var)", async () => {
    const bad = /yönetici onayı|yönetici onayından|yönetici tarafından incelendikten|yayından önce incelenir|yayınlanmadan önce incelenir/;
    for (const p of ["/llms.txt", "/llms-full.txt", "/rehber.html", "/", "/antalya"]) {
      const r = await get(p, { Accept: "text/plain, text/html" });
      assert.ok(!bad.test(r.text), p + " eski 'yönetici onayı' metnini içeriyor");
    }
    const full = await get("/llms-full.txt", { Accept: "text/plain" });
    assert.ok(/EİDS/.test(full.text), "llms-full EİDS'ten söz etmiyor");
    const rehber = fs.readFileSync(path.join(ROOT, "rehber.html"), "utf8");
    assert.ok(!/yönetici tarafından incelendikten|tüm ilanlar yayından önce incelenir/.test(rehber));
  });

  await t("damgalı JS/CSS uzun önbellek, damgasız kısa doğrulama", async () => {
    const html = (await get("/")).text;
    const m = html.match(/assets\/app\.js\?v=([A-Za-z0-9]+)/);
    assert.ok(m, "app.js damgası bulunamadı");
    const a = await fetch(BASE + "/assets/app.js?v=" + m[1]);
    assert.strictEqual(a.headers.get("cache-control"), "public, max-age=31536000, immutable");
    await a.arrayBuffer();
    const b = await fetch(BASE + "/assets/app.js");
    assert.strictEqual(b.headers.get("cache-control"), "no-cache");
    await b.arrayBuffer();
    const c = await fetch(BASE + "/llms.txt?v=abcd1234");
    assert.notStrictEqual(c.headers.get("cache-control"), "public, max-age=31536000, immutable");
    await c.arrayBuffer();
  });

  console.log(`\n${passed} geçti, ${failures.length} başarısız`);
  if (failures.length) { console.log(log.slice(-2000)); done(1); } else done(0);
})();
