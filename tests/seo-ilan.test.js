/**
 * İlan AI — yayında ilan VARKEN arama görünürlüğü:  node tests/seo-ilan.test.js  (npm test içinde)
 * Hazır listings.json ile açar: ilan sayfasından kategori/bölge/marka sayfalarına bağlantı, içerik yolu şeması, kartlarda görsel,
 * araç markası sayfaları, site haritası tarihleri, ilk boyama betiği ve küçük Türkçe yazı tipi dosyası.
 */
"use strict";
const { spawn } = require("child_process");
const fs = require("fs"), os = require("os"), path = require("path"), assert = require("assert");
const ROOT = path.join(__dirname, ".."), PORT = 4800 + Math.floor(Math.random() * 90), BASE = `http://localhost:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), "ilanai-seoilan-"));
let passed = 0; const failures = [];
const t = async (name, fn) => { try { await fn(); passed++; console.log("  ✓ " + name); } catch (e) { failures.push(name); console.log("  ✗ " + name + "\n      " + (e && e.message)); } };
const get = async (p) => { const r = await fetch(BASE + p, { redirect: "manual" }); return { s: r.status, h: r.headers, text: await r.text() }; };
const gun = (n) => new Date(Date.now() - n * 864e5).toISOString();
const ilan = (o) => Object.assign({ status: "active", category: "satilik", city: "Antalya", district: "Manavgat", price: 1000000, desc: "Bakımlı ve temiz.", photos: ["assets/img/og.png"], features: [], details: {},
  seller: { name: "T", type: "sahibinden" }, date: gun(5), updated: gun(3), publishUntil: new Date(Date.now() + 20 * 864e5).toISOString(), eidsVerifiedAt: gun(5), eidsCheck: { state: "ONAYLI", mode: "live" } }, o);
fs.writeFileSync(path.join(DATA, "listings.json"), JSON.stringify([
  ilan({ id: "EASEO1", segment: "emlak", kind: "daire", kindLabel: "Daire", m2: 120, rooms: "3+1", title: "Manavgat merkezde bakımlı 3+1 daire" }),
  ilan({ id: "EASEO2", segment: "emlak", kind: "daire", kindLabel: "Daire", m2: 90, rooms: "2+1", title: "Manavgat denize yakın 2+1 daire" }),
  ilan({ id: "EASEO3", segment: "vasita", kind: "otomobil", kindLabel: "Otomobil", brand: "Volkswagen", model: "Golf", year: 2016, km: 120000, fuel: "Dizel", gear: "Otomatik", title: "2016 Volkswagen Golf", details: { plaka: "07 ABC 123" } }),
  ilan({ id: "EASEO4", segment: "vasita", kind: "suv", kindLabel: "Arazi, SUV & Pickup", brand: "Mercedes", model: "GLA", year: 2020, km: 60000, fuel: "Benzin", gear: "Otomatik", title: "Mercedes GLA", city: "Sivas", district: "Merkez" }),
]));

(async () => {
  const srv = spawn("node", ["server.js"], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), DATA_DIR: DATA, ADMIN_PASS: "seo-ilan-pass-1", EIDS_MODE: "live", LISTINGS_PUBLISH_ENABLED: "true", INDEXNOW: "0" }), stdio: "ignore" });
  try {
    for (let i = 0; i < 60; i++) { try { if ((await fetch(BASE + "/api/ai/status")).ok) break; } catch (e) { /* henüz değil */ } await new Promise((r) => setTimeout(r, 200)); }
    console.log(`İlan AI yayında ilanla SEO testi (port ${PORT})`);
    await t("ilan sayfası: kategori ve bölge sayfalarına bağlantı (içerik yolu = BreadcrumbList), benzer ilan bağlantısı; hedefler 200 ve dizine açık", async () => {
      const r = await get("/ilan.html?id=EASEO1"); assert.strictEqual(r.s, 200);
      const nav = (r.text.match(/<div class="breadcrumb container">([\s\S]*?)<\/div>/) || [])[1]; assert.ok(nav, "içerik yolu yok");
      const paths = [...nav.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
      assert.deepStrictEqual(paths, ["/", "/ilanlar.html", "/antalya", "/manavgat-satilik-daire"]);
      const ld = [...r.text.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1])).find((x) => x["@type"] === "BreadcrumbList");
      assert.deepStrictEqual(ld.itemListElement.map((x) => new URL(x.item).pathname).slice(0, 4), paths); assert.strictEqual(ld.itemListElement.length, 5);
      assert.ok(/Benzer ilanlar[\s\S]*ilan\.html\?id=EASEO2/.test(r.text));
      for (const p of paths) { const x = await get(p); assert.strictEqual(x.s, 200, p); assert.ok(!/<meta name="robots" content="noindex/.test(x.text), p + " noindex"); }
      const title = r.text.match(/<title>([^<]*)/)[1]; assert.ok(/1\.000\.000 ₺/.test(title));
    });
    await t("araç markası sayfası: /satilik-volkswagen açılır, yalnız o markayı listeler, marka adı küçülmez, plaka sorusu; ilanı olmayan marka noindex; eş yazım 301", async () => {
      const r = await get("/satilik-volkswagen"); assert.strictEqual(r.s, 200); assert.ok(!/<meta name="robots" content="noindex/.test(r.text));
      assert.ok(/<h1>Satılık Volkswagen İlanları<\/h1>/.test(r.text)); assert.ok(/satılık Volkswagen arayanlar/.test(r.text));
      assert.ok(r.text.includes("EASEO3") && !/ilan\.html\?id=EASEO[124]/.test(r.text.split('id="grid"')[1].split("</main>")[0].split("Popüler")[0]));
      assert.ok(/name="ea-filters" content="[^"]*brand=Volkswagen/.test(r.text)); assert.ok(/plaka neden isteniyor/.test(r.text) && !/taşınmaz numarası neden/.test(r.text)); assert.ok(!/07 ABC 123/.test(r.text));
      assert.ok(/noindex/.test((await get("/satilik-tesla")).text.match(/<meta name="robots"[^>]*>/)[0]));
      const e = await get("/volkswagen-satilik"); assert.strictEqual(e.s, 301); assert.strictEqual(e.h.get("location"), "/satilik-volkswagen");
      assert.strictEqual((await get("/volkswagen")).s, 404, "tek başına marka sayfa olmamalı");
      assert.strictEqual((await get("/satilik-daire-volkswagen")).s, 404, "daire + marka sayfa olmamalı");
      assert.ok((await get("/ilan.html?id=EASEO3")).text.includes('href="/satilik-volkswagen"'));
      assert.strictEqual((await get("/sivas-satilik-mercedes")).s, 200);
    });
    await t("liste kartlarında küçük görsel + alt metni; ilki öncelikli, kalanı lazy; ana sayfada büyük fotoğraf önden istenir", async () => {
      for (const p of ["/ilanlar.html", "/manavgat-satilik-daire"]) {
        const g = (await get(p)).text.split('id="grid">')[1]; const im = [...g.split("Popüler")[0].matchAll(/<img [^>]*>/g)].map((m) => m[0]);
        assert.ok(im.length >= 2, p); assert.ok(im.every((x) => /alt="[^"]{8,}"/.test(x) && /width="480" height="300"/.test(x)), p);
        assert.ok(/fetchpriority="high"/.test(im[0]) && im.slice(1).every((x) => /loading="lazy"/.test(x)), p);
      }
      assert.ok(/<link rel="preload" as="image" href="assets\/img\/og\.png"/.test((await get("/")).text));
    });
    await t("site haritası: kategori ve marka sayfaları en yeni ilanın tarihini taşır", async () => {
      const x = (await get("/sitemap.xml")).text;
      for (const p of ["/manavgat-satilik-daire", "/satilik-volkswagen", "/antalya-satilik-volkswagen"]) assert.ok(new RegExp("<loc>https://www\\.ilanai\\.info" + p + "</loc><lastmod>" + gun(3).slice(0, 10) + "</lastmod>").test(x), p);
    });
    await t("ilk boyama: erken.js damgalı ve stilden önce; yalnız küçük yazı tipi dosyaları önden iner (< 60 KB)", async () => {
      const h = (await get("/ilanlar.html")).text;
      assert.ok(/<script src="assets\/erken\.js\?v=\w+"><\/script>[\s\S]*?<link rel="stylesheet"/.test(h));
      const f = [...h.matchAll(/rel="preload" href="\/(assets\/fonts\/[^"]+)"/g)].map((m) => m[1]); assert.strictEqual(f.length, 2);
      assert.ok(f.reduce((a, p) => a + fs.statSync(path.join(ROOT, p)).size, 0) < 60 * 1024);
      assert.strictEqual((await get("/" + f[1])).s, 200);
    });
  } finally { srv.kill(); try { fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 3 }); } catch (e) { /* temizlik */ } }
  console.log(`\n${passed} geçti, ${failures.length} başarısız`); process.exit(failures.length ? 1 : 0);
})();
