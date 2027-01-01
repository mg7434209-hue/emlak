/**
 * İlan AI — SEO / AEO testi:  node tests/seo.test.js  (npm test içinde)
 * Sunucuyu boş veriyle açar; robots.txt, noindex kuralları, site haritası,
 * yapay zekâ metinleri, varlık damgaları (sunum anında) ve önbellek başlıklarını denetler.
 */
"use strict";
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const assert = require("assert");
const crypto = require("crypto");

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
      for (const p of ["/admin.html", "/hesap.html", "/sifre-sifirla.html", "/eposta-iptal", "/stil-rehberi.html", "/eids/", "/api/"]) {
        assert.ok(g.includes("Disallow: " + p), g.split("\n")[0] + " grubunda " + p + " yasağı yok");
      }
      // sayfaların çizerken okuduğu veri açık olmalı (yasakken Google ilanı "bulunamadı" görüp noindex saydı); özel uçlar kapalı kalır
      for (const p of ["/api/listings", "/api/site/status", "/api/seller"]) assert.ok(g.includes("Allow: " + p + "\n"), g.split("\n")[0] + " grubunda " + p + " açık değil");
      assert.ok(!/Allow: \/api\/(my|admin|auth|eids|listing\b(?!s))/.test(g), "özel uç açık");
    }
    assert.ok(/^Sitemap: https:\/\/www\.ilanai\.info\/sitemap\.xml$/m.test(r.text));
    const api = await get("/api/listings");
    assert.strictEqual(api.s, 200); assert.strictEqual(api.h.get("x-robots-tag"), "noindex");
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
    for (const p of ["/ilan.html?id=EA999999", "/ilan.html", "/magaza.html", "/magaza.html?u=yok", "/giris.html", "/sifre-sifirla.html"]) {
      const r = await get(p);
      assert.strictEqual(r.s, p === "/ilan.html?id=EA999999" ? 404 : 200, p);      // bilinmeyen ilan: aynı sayfa, 404 koduyla (tests/seo-ilan.test.js S6)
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
    for (const p of ["favoriler.html", "giris.html", "magaza.html<", "hesap.html", "admin.html", "stil-rehberi.html", "sifre-sifirla.html", "eposta-iptal"]) {
      assert.ok(!r.text.includes(p), "sitemap " + p + " içeriyor");
    }
    assert.ok(r.text.includes("https://www.ilanai.info/rehber.html"));
    const st = fs.readFileSync(path.join(ROOT, "sitemap.xml"), "utf8");
    assert.ok(!/giris\.html|magaza\.html|favoriler\.html|stil-rehberi\.html|sifre-sifirla\.html/.test(st), "statik sitemap noindex sayfa içeriyor");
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

  // Varlık damgası SUNUM ANINDA eklenir (server.js stampAssets); repodaki HTML damgasız kalır.
  const ASSET_REF = /(?:src|href)="\/?(assets\/[\w./-]+\.(?:js|css))(?:\?v=([A-Za-z0-9]+))?"/g;
  const refsOf = (html) => { const out = []; let m; ASSET_REF.lastIndex = 0; while ((m = ASSET_REF.exec(html))) out.push({ rel: m[1], v: m[2] || "" }); return out; };
  const sha8 = (rel) => crypto.createHash("sha1").update(fs.readFileSync(path.join(ROOT, rel))).digest("hex").slice(0, 8);
  // Arama motoru sahiplik dosyaları (google<hex>.html) sayfa değildir: içerik Google'ın verdiği tek satırdır, dokunulmaz
  const rootHtml = fs.readdirSync(ROOT).filter((f) => f.endsWith(".html") && !/^google[0-9a-f]+\.html$/.test(f));

  await t("repodaki HTML damgasız: assets/*.js|css bağlantılarında ?v= yok", async () => {
    for (const f of rootHtml) {
      const refs = refsOf(fs.readFileSync(path.join(ROOT, f), "utf8"));
      assert.ok(f === "404.html" || refs.some((r) => /\.js$/.test(r.rel)), f + " hiç betik bağlamıyor");
      for (const r of refs) assert.strictEqual(r.v, "", f + ": " + r.rel + " damgalı işlenmiş (damga sunucuda eklenir, `npm run build` siler)");
    }
  });

  await t("sayfa dosyaları: her <body data-page> kendi assets/sayfa-*.js dosyasını çekirdekten (app.js) SONRA yükler", async () => {
    // sayfa dosyası kendini EMLAK.app.pages["<data-page>"] olarak kaydeder; HTML onu bağlamazsa sayfa SESSİZCE boş kalır
    const owner = {};
    for (const js of fs.readdirSync(path.join(ROOT, "assets")).filter((f) => /^sayfa-[\w-]+\.js$/.test(f))) {
      const m = fs.readFileSync(path.join(ROOT, "assets", js), "utf8").match(/EMLAK\.app\.pages\["([\w-]+)"\] = /);
      assert.ok(m, js + " kendini EMLAK.app.pages'e kaydetmiyor");
      assert.ok(!owner[m[1]], m[1] + " iki dosyada kayıtlı");
      owner[m[1]] = "assets/" + js;
    }
    assert.ok(Object.keys(owner).length >= 9, "sayfa dosyası az: " + Object.keys(owner).join(","));
    const used = new Set();
    for (const f of rootHtml) {
      const html = fs.readFileSync(path.join(ROOT, f), "utf8");
      const page = (html.match(/<body[^>]*\sdata-page="([^"]*)"/) || [])[1] || "";
      const scripts = refsOf(html).map((r) => r.rel).filter((r) => /\.js$/.test(r));
      for (const r of scripts) assert.ok(fs.existsSync(path.join(ROOT, r)), f + ": " + r + " dosyası yok");
      const pageFiles = scripts.filter((r) => /^assets\/sayfa-/.test(r));
      assert.deepStrictEqual(pageFiles, owner[page] ? [owner[page]] : [], f + " (data-page=" + page + ") yanlış sayfa dosyası bağlıyor");
      if (owner[page]) { assert.ok(scripts.indexOf("assets/app.js") >= 0 && scripts.indexOf("assets/app.js") < scripts.indexOf(owner[page]), f + ": sayfa dosyası app.js'ten önce"); used.add(page); }
    }
    assert.deepStrictEqual([...used].sort(), Object.keys(owner).sort(), "hiçbir HTML'in bağlamadığı sayfa dosyası var");
  });

  await t("sunulan HTML damgalı: her assets/*.js|css bağlantısı ?v=<içerik özeti> taşır ve dosya 200 döner", async () => {
    const pages = rootHtml.filter((f) => f !== "404.html").map((f) => (f === "index.html" ? "/" : "/" + f)).concat(["/antalya", "/ilanlar", "/boyle-bir-sayfa-yok.html", "/yasak/yol.js"]);
    const seen = new Set();
    for (const p of pages) {
      const r = await get(p);
      const refs = refsOf(r.text);
      assert.ok(refs.length >= 1, p + " hiç varlık bağlamıyor");
      for (const x of refs) {
        assert.ok(/^[a-f0-9]{8}$/.test(x.v), p + ": " + x.rel + " damgasız sunuldu");
        assert.strictEqual(x.v, sha8(x.rel), p + ": " + x.rel + " damgası dosya içeriğiyle uyuşmuyor");
        seen.add(x.rel + "?v=" + x.v);
      }
    }
    for (const u of seen) {
      const a = await fetch(BASE + "/" + u);
      assert.strictEqual(a.status, 200, u);
      assert.strictEqual(a.headers.get("cache-control"), "public, max-age=31536000, immutable", u);
      await a.arrayBuffer();
    }
    assert.ok([...seen].some((u) => u.startsWith("assets/app.js?")) && [...seen].some((u) => u.startsWith("assets/style.css?")));
  });

  await t("damgalı JS/CSS uzun önbellek, damgasız kısa doğrulama (ETag → 304)", async () => {
    const html = (await get("/")).text;
    const m = html.match(/assets\/app\.js\?v=([a-f0-9]{8})"/);
    assert.ok(m, "app.js damgası bulunamadı");
    const a = await fetch(BASE + "/assets/app.js?v=" + m[1]);
    assert.strictEqual(a.headers.get("cache-control"), "public, max-age=31536000, immutable");
    await a.arrayBuffer();
    for (const u of ["/assets/app.js", "/assets/style.css"]) {
      const b = await fetch(BASE + u);
      assert.strictEqual(b.headers.get("cache-control"), "no-cache", u);
      const etag = b.headers.get("etag");
      assert.ok(etag, u + " ETag yok");
      await b.arrayBuffer();
      const b2 = await fetch(BASE + u, { headers: { "If-None-Match": etag } });
      assert.strictEqual(b2.status, 304, u + " 304 dönmedi");
      await b2.arrayBuffer();
    }
    const c = await fetch(BASE + "/llms.txt?v=abcd1234");
    assert.notStrictEqual(c.headers.get("cache-control"), "public, max-age=31536000, immutable");
    await c.arrayBuffer();
    const h = await fetch(BASE + "/ilanlar.html");
    assert.strictEqual(h.headers.get("cache-control"), "no-cache", "HTML her zaman taze gelmeli");
    await h.arrayBuffer();
  });

  await t("sıkıştırma: HTML, sitemap, llms-full ve JS brotli/gzip ile gider (Vary, ETag, 304)", async () => {
    for (const p of ["/", "/sitemap.xml", "/llms-full.txt", "/assets/app.js"]) {
      for (const enc of ["br", "gzip"]) {
        const r = await fetch(BASE + p, { headers: { "Accept-Encoding": enc } });
        assert.strictEqual(r.headers.get("content-encoding"), enc, p + " " + enc + " sıkıştırılmadı");
        assert.ok(/Accept-Encoding/i.test(r.headers.get("vary") || ""), p + " Vary yok");
        await r.arrayBuffer();
      }
    }
    const r1 = await fetch(BASE + "/");
    const et = r1.headers.get("etag"); assert.ok(et, "HTML ETag yok"); await r1.arrayBuffer();
    const r2 = await fetch(BASE + "/", { headers: { "If-None-Match": et } });
    assert.strictEqual(r2.status, 304, "HTML 304 dönmedi"); await r2.arrayBuffer();
  });

  await t("yazı tipi önyüklemesi sunum anında eklenir (repodaki HTML'de yok); dizine açık sayfalarda og + twitter kartı tam, açıklama ≤ 160", async () => {
    const h = (await get("/")).text;
    assert.ok(/rel="preload" href="\/assets\/fonts\/inter-latin-wght-normal\.woff2" as="font" type="font\/woff2" crossorigin/.test(h), "latin yazı tipi preload yok");
    assert.ok(h.includes("inter-turkce-wght-normal.woff2") && !h.includes("inter-latin-ext"), "Türkçe harf dosyası önden istenmeli, 85 KB latin-ext istenmemeli");
    for (const f of ["index", "ilanlar", "ihaleler", "ilan-ver", "rehber", "eids", "kvkk", "kullanim-kosullari", "cerez-politikasi"]) {
      const raw = fs.readFileSync(path.join(ROOT, f + ".html"), "utf8");
      assert.ok(!/rel="preload"/.test(raw), f + ": preload repodaki HTML'e yazılmış");
      for (const k of ["og:title", "og:description", "og:url", "og:image", "og:type"]) assert.ok(raw.includes('property="' + k + '"'), f + ": " + k + " yok");
      assert.ok(raw.includes('name="twitter:card"'), f + ": twitter:card yok");
      const d = (raw.match(/<meta name="description" content="([^"]*)"/) || [])[1] || "";
      assert.ok(d.length >= 70 && d.length <= 160, f + ": açıklama " + d.length);
      const ti = (raw.match(/<title>([^<]*)<\/title>/) || [])[1] || "";
      assert.ok(ti.replace(/&amp;/g, "&").length <= 60, f + ": başlık " + ti.length);
    }
  });

  await t("llms-full.txt: piyasa verisi kapalıyken bölge ortalaması/değerleme notu yok; Vitrin açıklaması yalnız yerleşim olarak anlatılır", async () => {
    const r = await get("/llms-full.txt");
    assert.ok(!/Piyasa değerleri bölgesel ortalamadır|ekspertiz gerekir/.test(r.text), "kaynaksız piyasa notu");
    assert.ok(/Vitrin/.test(r.text) && /değerlendirme değildir/.test(r.text), "Vitrin yerleşim notu yok");
    assert.ok(!/Google|garanti|ücret/i.test(r.text.split("\n").find((x) => /Vitrin/.test(x)) || ""), "Vitrin satırında sıralama/ücret vaadi");
  });

  await t("emlak-ofisleri.html: dizine açık, başlık/açıklama sınırı, tek h1, SSS 5–7 ve FAQPage metni görünen metinle AYNI", async () => {
    const r = await get("/emlak-ofisleri.html");
    assert.strictEqual(r.s, 200);
    assert.ok(!/noindex/.test(robotsMeta(r.text)) && !r.h.get("x-robots-tag"));
    const ti = (r.text.match(/<title>([^<]*)<\/title>/) || [])[1] || "", d = (r.text.match(/<meta name="description" content="([^"]*)"/) || [])[1] || "";
    assert.ok(ti.length <= 60 && ti.length > 20, "başlık " + ti.length);
    assert.ok(d.length >= 70 && d.length <= 160, "açıklama " + d.length);
    assert.strictEqual((r.text.match(/<h1[ >]/g) || []).length, 1, "tek h1 değil");
    assert.ok(r.text.includes('<link rel="canonical" href="https://www.ilanai.info/emlak-ofisleri.html">'));
    const dec = (x) => x.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();
    const vis = [...r.text.matchAll(/<details class="faq-item"><summary>([^<]*)<\/summary>\s*<p>([\s\S]*?)<\/p>\s*<\/details>/g)].map((m) => [dec(m[1]), dec(m[2])]);
    assert.ok(vis.length >= 5 && vis.length <= 7, "SSS adedi " + vis.length);
    const ld = [...r.text.matchAll(/<script type="application\/ld\+json">([^<]*)<\/script>/g)].map((m) => JSON.parse(m[1]));
    const faq = ld.find((x) => x["@type"] === "FAQPage");
    assert.ok(faq, "FAQPage yok");
    assert.deepStrictEqual(faq.mainEntity.map((q) => [q.name, q.acceptedAnswer.text]), vis, "şema metni görünen metinden farklı");
    assert.ok(ld.some((x) => x["@type"] === "BreadcrumbList"));
    // CTA: hesap türü önceden seçili kayıt sayfasına gider, kayıttan sonra İlan Ver'e döner
    assert.ok(r.text.includes("giris.html?kayit=1&amp;tip=emlak_isletmesi&amp;next=ilan-ver.html") && r.text.includes("tip=galeri"));
    // iddialar yapılandırmadan: sayılar config ile aynı
    const cfg = fs.readFileSync(path.join(ROOT, "assets/config.js"), "utf8");
    assert.ok(r.text.includes('data-c="quota-biz">' + (cfg.match(/emlak_isletmesi: (\d+), galeri/) || [])[1] + " MB"), "işletme kotası config ile aynı değil");
    assert.ok(/<ol><li>Telefon doğrulama<\/li><li>e-Devlet kimliği<\/li><li>İlan bilgileri<\/li><li>EİDS yetki sorgusu<\/li><li>Yayında<\/li><\/ol>/.test(r.text), "beş adım config'ten basılmamış");
    assert.ok(!/\d+\s*(₺|TL)|ücreti|fiyatı:/.test(dec(r.text.split("<main>")[1].split("</main>")[0]).replace(/fiyat yayınlanmamıştır/g, "")), "sayfada fiyat sözü var");
    assert.ok(!/en çok tercih|1 numara|birinci|binlerce|müşteri yorumu/i.test(r.text), "kanıtsız üstünlük iddiası");
  });
  await t("emlak-ofisleri.html: site haritası, llms.txt ve her sayfanın alt bilgisinde bağlantı var; sayfa script'i bağlı", async () => {
    assert.ok((await get("/sitemap.xml", { Accept: "application/xml" })).text.includes("https://www.ilanai.info/emlak-ofisleri.html"));
    assert.ok(fs.readFileSync(path.join(ROOT, "sitemap.xml"), "utf8").includes("/emlak-ofisleri.html"));
    assert.ok((await get("/llms.txt", { Accept: "text/plain" })).text.includes("/emlak-ofisleri.html"));
    for (const f of rootHtml.filter((x) => x !== "404.html" && x !== "admin.html")) {
      const raw = fs.readFileSync(path.join(ROOT, f), "utf8");
      if (/class="footer-links"/.test(raw)) assert.ok(raw.includes('<a href="emlak-ofisleri.html">Emlak ofisleri ve galeriler</a>'), f + ": alt bilgide bağlantı yok");
    }
    assert.ok(fs.readFileSync(path.join(ROOT, "build-seo.js"), "utf8").includes("Emlak ofisleri ve galeriler"), "build-seo iskeletinde yok");
  });
  // ── EİDS rehber sayfaları (eids-hata-mesajlari, tasinmaz-numarasi, emlakci-malik-eids-izni) ──
  const GUIDES = ["eids-hata-mesajlari.html", "tasinmaz-numarasi.html", "emlakci-malik-eids-izni.html"];
  const decG = (x) => x.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();
  const cfgG = (() => { const keep = [global.window, global.localStorage, global.EMLAK]; global.window = global; global.localStorage = { getItem: () => null, setItem: () => {} };
    new Function(fs.readFileSync(path.join(ROOT, "assets/config.js"), "utf8"))(); const c = global.EMLAK.config; global.window = keep[0]; global.localStorage = keep[1]; global.EMLAK = keep[2]; return c; })();

  // ── Bireysel ilan verenler için açılış sayfası (ucretsiz-ilan-ver.html): emlak-ofisleri.html denetimlerinin karşılığı ──
  await t("ucretsiz-ilan-ver.html: dizine açık, başlık ≤60 / açıklama 70–160, tek h1, canonical, og + twitter, SSS 5–7 ve FAQPage = görünen metin, BreadcrumbList", async () => {
    const f = "ucretsiz-ilan-ver.html", r = await get("/" + f);
    assert.strictEqual(r.s, 200);
    assert.ok(!/noindex/.test(robotsMeta(r.text)) && !r.h.get("x-robots-tag"), "noindex");
    const ti = (r.text.match(/<title>([^<]*)<\/title>/) || [])[1] || "", d = (r.text.match(/<meta name="description" content="([^"]*)"/) || [])[1] || "";
    assert.ok(ti.length > 20 && ti.length <= 60, "başlık " + ti.length);
    assert.ok(/^Ücretsiz ilan ver/.test(ti) && / \| İlan AI$/.test(ti), "başlık aranan sözle başlamalı, marka sonda olmalı: " + ti);
    assert.ok(d.length >= 70 && d.length <= 160, "açıklama " + d.length);
    assert.strictEqual((r.text.match(/<h1[ >]/g) || []).length, 1, "tek h1 değil");
    assert.ok(r.text.includes('<link rel="canonical" href="https://www.ilanai.info/' + f + '">'), "canonical");
    const raw = fs.readFileSync(path.join(ROOT, f), "utf8");
    for (const k of ["og:title", "og:description", "og:url", "og:image", "og:type"]) assert.ok(raw.includes('property="' + k + '"'), k + " yok");
    assert.ok(raw.includes('name="twitter:card"'), "twitter:card yok");
    assert.ok(!/(?:src|href)="assets\/[^"]*\?v=/.test(raw), "repoda damga var");
    assert.ok(!/style="[^"]*(#[0-9a-f]{3,6}|font-size)/i.test(raw.split("<main>")[1].split("</main>")[0]), "sabit renk ya da satır içi yazı boyu");
    assert.ok(!/footer-social/.test(raw), "sosyal bağlantılar sayfaya elle yazılmış");
    const vis = [...r.text.matchAll(/<details class="faq-item"><summary>([^<]*)<\/summary>\s*<p>([\s\S]*?)<\/p>\s*<\/details>/g)].map((m) => [decG(m[1]), decG(m[2])]);
    assert.ok(vis.length >= 5 && vis.length <= 7, "SSS adedi " + vis.length);
    const ld = [...r.text.matchAll(/<script type="application\/ld\+json">([^<]*)<\/script>/g)].map((m) => JSON.parse(m[1]));
    const faq = ld.filter((x) => x["@type"] === "FAQPage");
    assert.strictEqual(faq.length, 1, "tek FAQPage olmalı");
    assert.deepStrictEqual(faq[0].mainEntity.map((q) => [q.name, q.acceptedAnswer.text]), vis, "şema metni görünen metinden farklı");
    const bc = ld.find((x) => x["@type"] === "BreadcrumbList");
    assert.ok(bc && bc.itemListElement[1].item === "https://www.ilanai.info/" + f && bc.itemListElement[1].name === "Ücretsiz ilan ver", "BreadcrumbList");
    // çağrı düğmesi: kayıt sayfası, kayıttan sonra İlan Ver (turuncu .btn.cta)
    assert.ok((r.text.match(/<a class="btn cta" href="giris\.html\?kayit=1&amp;next=ilan-ver\.html">/g) || []).length >= 2, "çağrı düğmesi");
    assert.ok(r.text.includes('<p class="notice" id="agLock" hidden></p>'), "yayın kilidi notu kutusu yok");
  });
  await t("ucretsiz-ilan-ver.html: sayılar, adımlar, hazırlık listesi ve notlar config'ten; 'ücretsiz' sözünün dayanağı config'te duruyor; fiyat / üstünlük / rakip sözü yok", async () => {
    const r = await get("/ucretsiz-ilan-ver.html");
    const main = r.text.split("<main>")[1].split("</main>")[0], text = decG(main);
    const span = (k) => decG((main.match(new RegExp('<span data-c="' + k + '">([^<]*)</span>')) || [])[1] || "");
    const start = (seg) => cfgG.studio.start.find((x) => x.segment === seg);
    assert.strictEqual(span("emlak-sub"), start("emlak").sub);
    assert.strictEqual(span("arac-sub"), start("vasita").sub);
    assert.strictEqual(span("diger-title"), start("diger").title);
    assert.strictEqual(span("diger-note"), start("diger").note);
    assert.strictEqual(span("studio-photos"), String(cfgG.studio.maxInputPhotos));
    assert.strictEqual(span("photos"), String(cfgG.upload.maxPhotos));
    assert.strictEqual(span("ai-note"), cfgG.studio.aiNote);
    assert.strictEqual(span("tasinmaz-hint"), cfgG.fieldDefs.tasinmazNo.hint);
    assert.strictEqual(span("listing-days"), String(cfgG.eids.defaultListingDays));
    assert.strictEqual(span("vitrin-free-l"), cfgG.vitrin.freeNote.toLocaleLowerCase("tr-TR"));
    assert.ok(!/data-c="[\w-]+">(—|)<\/span>/.test(main), "doldurulmamış alan");
    const steps = [...(main.match(/<!--JOURNEY:START-->([\s\S]*?)<!--JOURNEY:END-->/) || [])[1].matchAll(/<li>([^<]*)<\/li>/g)].map((m) => decG(m[1]));
    assert.deepStrictEqual(steps, cfgG.eids.journey.map((x) => x.label), "beş adım config'ten basılmamış");
    const prep = [...(main.match(/<!--PREP:START-->([\s\S]*?)<!--PREP:END-->/) || [])[1].matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => decG(m[1]));
    assert.deepStrictEqual(prep, cfgG.eids.prep.map((x) => (x.todo || x.text) + "." + (x.hint ? " " + x.hint : "")), "hazırlık listesi config'ten basılmamış");
    // "Ücretsiz" sözünün dayanağı: ilan adedi sınırı yok, Vitrin fiyatı yazılmamış, kullanım koşulları üyeliği ücretsiz sayıyor.
    // Bunlardan biri değişirse sayfadaki "ücretsiz" / "fiyat yayınlanmamıştır" cümleleri de değiştirilmelidir.
    assert.ok(Object.values(cfgG.limits.activeListings).every((v) => v == null), "hesap başına ilan sınırı yazılmış: ucretsiz-ilan-ver.html metnini gözden geçirin");
    assert.ok(Object.values(cfgG.vitrin.prices).every((w) => Object.values(w).every((v) => v == null)), "Vitrin fiyatı yazılmış: sayfadaki 'fiyat yayınlanmamıştır' cümlesini değiştirin");
    assert.ok(/Üyelik ücretsizdir/.test(fs.readFileSync(path.join(ROOT, "kullanim-kosullari.html"), "utf8")), "kullanım koşullarında 'Üyelik ücretsizdir' yok");
    assert.ok(/Üyelik ve ilan vermek ücretsizdir/.test(text) && /EİDS yetki doğrulaması olumlu sonuçlanınca yayına girer/.test(text));
    // sayfada anılan kurallar ve düğme adları üründe var
    assert.ok(cfgG.fieldDefs.tasinmazNo.required === true && cfgG.fieldDefs.plaka.required === true, "taşınmaz no / plaka zorunluluğu değişmiş");
    assert.ok(cfgG.vehicleParts.kinds.includes("otomobil"), "boya / değişen beyanı otomobilde sorulmuyor");
    const src = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
    assert.ok(src("ilan-ver.html").includes("Konuşarak yaz") && src("ilan-ver.html").includes("İlanımı hazırla"), "İlan Ver düğme adları değişmiş");
    assert.ok(src("assets/paylas.js").includes("Bağlantıyı kopyala") && /QR kod/.test(src("assets/sayfa-hesap.js")) && />Diğer</.test(src("assets/sayfa-hesap.js")), "Paylaş / QR kod adları değişmiş");
    for (const w of ["whatsapp", "facebook", "instagram", "x", "telegram"]) assert.ok(cfgG.sources.codes[w], w + " paylaşım seçeneği kalkmış");
    // fiyat, süre sözü, üstünlük iddiası, rakip adı, kanıtsız sayı yok
    assert.ok(!/\d+\s*(₺|TL)|ücreti\b|fiyatı:|indirim|kampanya/i.test(text.replace(/fiyat yayınlanmamıştır/g, "")), "sayfada fiyat sözü var");
    // sözcük sınırı Türkçe harflerle: "ilanında" içindeki "anında" ya da "bilgilidir" içindeki "lider" sayılmaz
    const BAN = /(^|[^a-zçğıöşüâîû])(en çok tercih\S*|1 numara|bir numara|birinci|binlerce|milyon\S*|müşteri yorum\S*|garanti\S*|%\s*100|en iyi|en hızlı|en büyük|lider\S*|dakikalar içinde|hemen yayın\S*|anında)(?![a-zçğıöşüâîû])/i;
    assert.ok(!BAN.test(text), "kanıtsız üstünlük / süre sözü: " + (text.match(BAN) || [])[2]);
    assert.ok(!/sahibinden|hepsiemlak|emlakjet|zingat|arabam|letgo|dolap/i.test(text), "rakip adı");
    assert.ok(!/\b(19|20)\d\d\b|madde \d|sayılı|kanun|yönetmelik/i.test(text), "tarih / mevzuat sözü");
    assert.ok(!/şikâyet|[İi]lan numaras|İlan no\b|ilan no\b/.test(text), "yazım");
  });
  await t("ucretsiz-ilan-ver.html: site haritası (statik + sunucu), llms.txt, llms-full.txt, her alt bilgide ve build iskeletinde bağlantı; iç bağlantılar geliyor ve çözülüyor", async () => {
    const f = "ucretsiz-ilan-ver.html";
    assert.ok((await get("/sitemap.xml", { Accept: "application/xml" })).text.includes("https://www.ilanai.info/" + f), "sunucu site haritası");
    assert.ok(fs.readFileSync(path.join(ROOT, "sitemap.xml"), "utf8").includes("/" + f), "statik site haritası");
    assert.ok((await get("/llms.txt", { Accept: "text/plain" })).text.includes("/" + f), "llms.txt");
    assert.ok((await get("/llms-full.txt", { Accept: "text/plain" })).text.includes("/" + f), "llms-full.txt (sunucu)");
    assert.ok(fs.readFileSync(path.join(ROOT, "llms-full.txt"), "utf8").includes("/" + f), "llms-full.txt (statik)");
    for (const p of rootHtml.filter((x) => x !== "404.html" && x !== "admin.html")) {
      const raw = fs.readFileSync(path.join(ROOT, p), "utf8");
      if (/class="footer-links"/.test(raw)) assert.ok(raw.includes('<a href="' + f + '">Ücretsiz ilan ver</a>'), p + ": alt bilgide bağlantı yok");
    }
    const b = fs.readFileSync(path.join(ROOT, "build-seo.js"), "utf8");
    assert.ok(b.includes('<a href="' + f + '">Ücretsiz ilan ver</a>') && b.includes('"' + f + '"'), "build-seo iskeleti / sayfa listesi");
    const srcOf = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
    for (const from of ["rehber.html", "emlak-ofisleri.html", "ilan-ver.html"]) assert.ok(srcOf(from).split("<main>")[1].split("</main>")[0].includes('href="' + f + '"'), from + " gövdesinde bağlantı yok");
    const raw = srcOf(f);
    for (const to of ["emlak-ofisleri.html", "eids.html", "eids-hata-mesajlari.html", "tasinmaz-numarasi.html", "ilan-ver.html", "kvkk.html", "cerez-politikasi.html"]) assert.ok(raw.includes('href="' + to + '"'), f + " → " + to);
    for (const m of raw.matchAll(/href="([\w-]+\.html)(?:#([\w-]+))?"/g)) {
      assert.ok(fs.existsSync(path.join(ROOT, m[1])), f + ": " + m[1] + " yok");
      if (m[2]) assert.ok(srcOf(m[1]).includes('id="' + m[2] + '"'), f + ": " + m[1] + "#" + m[2] + " çapası yok");
    }
  });
  await t("sosyal profiller: config.company.social boşken site şemasında sameAs yok, hiçbir sayfaya elle bağlantı yazılmamış; kural yalnız https + platformun alan adı + profil yolu", async () => {
    const keep = [global.window, global.localStorage, global.EMLAK];
    global.window = global; global.localStorage = { getItem: () => null, setItem: () => {} };
    new Function(fs.readFileSync(path.join(ROOT, "assets/config.js"), "utf8"))();
    const E = global.EMLAK;                       // EMLAK.socialLinks çağrı anında global EMLAK'ı okur: test sonunda geri alınır
    try {
    assert.deepStrictEqual(Object.keys(E.config.company.social), ["instagram", "tiktok", "facebook", "youtube", "x"]);
    assert.deepStrictEqual(Object.keys(E.SOCIAL), Object.keys(E.config.company.social), "platform tablosu ile config anahtarları aynı olmalı");
    for (const k of Object.keys(E.SOCIAL)) assert.ok(E.ICONS[E.SOCIAL[k].icon], k + " ikonu EMLAK.ICONS'ta yok");
    const ok = { instagram: "https://www.instagram.com/ornek.hesap/", tiktok: "https://www.tiktok.com/@ornek.hesap", facebook: "https://www.facebook.com/ornekhesap", youtube: "https://www.youtube.com/@ornekhesap", x: "https://x.com/ornekhesap" };
    assert.deepStrictEqual(E.socialLinks(ok).map((x) => [x.key, x.url]), Object.entries(ok), "geçerli adresler aynen ve sırayla dönmeli");
    const bad = ["", "  ", null, 5, "http://www.instagram.com/ornek", "https://www.instagram.com/", "https://instagram.com.evil.example/ornek", "https://evil.example/instagram.com/ornek",
      "//www.instagram.com/ornek", "javascript:alert(1)", "https://kullanici:sifre@www.instagram.com/ornek", "https://www.instagram.com:8443/ornek", "https://www.tiktok.com/@ornek", "instagram.com/ornek", "https://www.instagram.com/" + "a".repeat(220)];
    for (const v of bad) assert.deepStrictEqual(E.socialLinks({ instagram: v }), [], "kabul edilmemeliydi: " + v);
    assert.deepStrictEqual(E.socialLinks({ linkedin: "https://www.linkedin.com/company/ornek" }), [], "tabloda olmayan platform");
    // varsayılan (boş) durumda: şema değişmez, sayfalarda elle yazılmış sosyal bağlantı yok
    assert.deepStrictEqual(E.socialLinks(), []);
    } finally { global.window = keep[0]; global.localStorage = keep[1]; global.EMLAK = keep[2]; }
    for (const p of ["/", "/rehber.html", "/ucretsiz-ilan-ver.html"]) assert.ok(!/"sameAs"/.test((await get(p)).text), p + ": boşken sameAs yazılmış");
    for (const p of rootHtml) assert.ok(!/footer-social|rel="me/.test(fs.readFileSync(path.join(ROOT, p), "utf8")), p + ": sosyal bağlantı sayfaya elle yazılmış");
    assert.ok(/injectSocial\(\);/.test(fs.readFileSync(path.join(ROOT, "assets/app.js"), "utf8")), "app.js initChrome sosyal bağlantıları enjekte etmiyor");
  });
  await t("EİDS rehberleri: dizine açık, başlık ≤60 / açıklama 70–160, tek h1, canonical, FAQPage = görünen SSS (3+), BreadcrumbList, damgasız, 390 px için sabit renk yok", async () => {
    for (const f of GUIDES) {
      const r = await get("/" + f);
      assert.strictEqual(r.s, 200, f);
      assert.ok(!/noindex/.test(robotsMeta(r.text)) && !r.h.get("x-robots-tag"), f + " noindex");
      const ti = (r.text.match(/<title>([^<]*)<\/title>/) || [])[1] || "", d = (r.text.match(/<meta name="description" content="([^"]*)"/) || [])[1] || "";
      assert.ok(ti.length > 20 && ti.length <= 60, f + " başlık " + ti.length);
      assert.ok(d.length >= 70 && d.length <= 160, f + " açıklama " + d.length);
      assert.ok(/ \| İlan AI$/.test(ti), f + ": marka sonda değil");
      assert.strictEqual((r.text.match(/<h1[ >]/g) || []).length, 1, f + " tek h1 değil");
      assert.ok(r.text.includes('<link rel="canonical" href="https://www.ilanai.info/' + f + '">'), f + " canonical");
      assert.ok(!/(?:src|href)="assets\/[^"]*\?v=/.test(fs.readFileSync(path.join(ROOT, f), "utf8")), f + ": repoda damga var");
      assert.ok(!/style="[^"]*#[0-9a-f]{3,6}/i.test(r.text), f + ": sabit renk");
      const vis = [...r.text.matchAll(/<details class="faq-item"><summary>([^<]*)<\/summary>\s*<p>([\s\S]*?)<\/p>\s*<\/details>/g)].map((m) => [decG(m[1]), decG(m[2])]);
      assert.ok(vis.length >= 3, f + " SSS adedi " + vis.length);
      const ld = [...r.text.matchAll(/<script type="application\/ld\+json">([^<]*)<\/script>/g)].map((m) => JSON.parse(m[1]));
      const faq = ld.find((x) => x["@type"] === "FAQPage");
      assert.ok(faq, f + " FAQPage yok");
      assert.deepStrictEqual(faq.mainEntity.map((q) => [q.name, q.acceptedAnswer.text]), vis, f + " şema metni görünen metinden farklı");
      const bc = ld.find((x) => x["@type"] === "BreadcrumbList");
      assert.ok(bc && bc.itemListElement[1].item === "https://www.ilanai.info/" + f, f + " BreadcrumbList");
      assert.ok(!/\d+\s*(₺|TL)|\b(19|20)\d\d\b|madde \d|sayılı|kanun|yönetmelik/i.test(decG(r.text.split("<main>")[1].split("</main>")[0])), f + ": tarih/ücret/mevzuat sözü");
    }
  });
  await t("eids-hata-mesajlari.html: her Bakanlık (TB) metni config ile BİREBİR; ERR mesajları EİDS istemci kodundan; durum ve düğme adları config'ten; kayıtlı çapalar var", async () => {
    const html = (await get("/eids-hata-mesajlari.html")).text;
    const msgs = Object.fromEntries([...html.matchAll(/<p data-msg="([\w:-]+)">([^<]*)<\/p>/g)].map((m) => [m[1], decG(m[2])]));
    for (const [code, text] of Object.entries(cfgG.eids.identityErrors)) {
      assert.strictEqual(msgs["tb:" + code], text, code + " metni config ile aynı değil");
      assert.ok(html.includes('id="' + code.toLowerCase() + '"'), code + " çapası yok");
    }
    assert.strictEqual(Object.keys(cfgG.eids.identityErrors).length, 5);
    const { classify } = require("../eids/client.js"), { classifyArac } = require("../eids/arac.js");
    for (const c of ["ERR-002", "ERR-004", "ERR-100"]) assert.strictEqual(msgs["tas:" + c], classify({ httpStatus: 400, body: { errors: [c] } }).userMessage, c);
    for (const c of ["ERR-100", "ERR-200", "ERR-300", "ERR-400"]) assert.strictEqual(msgs["arac:" + c], classifyArac({ httpStatus: 400, body: { errors: [c] } }).userMessage, "araç " + c);
    assert.strictEqual(msgs["identity:generic"], cfgG.eids.identityGeneric);
    for (const id of ["err-002", "err-004", "err-100", "arac-err-100", "arac-err-200", "arac-err-300", "arac-err-400", "oturum", "genel-mesaj", "tb-0001", "tb-0005"]) assert.ok(html.includes('id="' + id + '"'), id + " çapası yok");
    // elle yazılan iki mesaj kaynak kodla aynı mı
    assert.ok(fs.readFileSync(path.join(ROOT, "assets/sayfa-hesap.js"), "utf8").includes("Oturum bulunamadı ya da süresi doldu; giriş yapıp yeniden deneyin."));
    assert.ok(html.includes("Oturum bulunamadı ya da süresi doldu; giriş yapıp yeniden deneyin."));
    const gen = "EİDS doğrulaması şu anda tamamlanamıyor. Sorun bizden kaynaklanıyor; ekibimiz bilgilendirildi, ilanınız sırada bekliyor.";
    assert.ok(fs.readFileSync(path.join(ROOT, "eids/service.js"), "utf8").includes(gen) && decG(html).includes(gen), "genel mesaj kaynakla aynı değil");
    // durum / eylem adları config'ten basılmış
    for (const m of html.matchAll(/<b data-state="(\w+)">([^<]*)<\/b>/g)) assert.strictEqual(decG(m[2]), cfgG.eids.states[m[1]].label, m[1]);
    for (const m of html.matchAll(/<b data-action="(\w+)">([^<]*)<\/b>/g)) assert.strictEqual(decG(m[2]), cfgG.eids.actions[m[1]], m[1]);
    assert.ok(!/…<\/p>|data-msg="[^"]*">…/.test(html), "doldurulmamış mesaj");
  });
  await t("tasinmaz-numarasi.html: yönlendirme metinleri ve hane sınırı config ile aynı; emlakci-malik-eids-izni.html: adımlar ve ileti config.eids.ownerNote ile aynı", async () => {
    const h2 = (await get("/tasinmaz-numarasi.html")).text, FD = cfgG.fieldDefs;
    const span = (h, k) => decG((h.match(new RegExp('<span data-c="' + k + '">([^<]*)</span>')) || [])[1] || "");
    assert.strictEqual(span(h2, "tasinmaz-hint"), FD.tasinmazNo.hint);
    assert.strictEqual(span(h2, "tasinmaz-label"), FD.tasinmazNo.label);
    assert.strictEqual(span(h2, "plaka-hint"), FD.plaka.hint);
    assert.strictEqual(span(h2, "tasinmaz-min"), String(FD.tasinmazNo.digits[0]));
    assert.strictEqual(span(h2, "tasinmaz-max"), String(FD.tasinmazNo.digits[1]));
    assert.ok(FD.tasinmazNo.required === true && FD.plaka.required === true);
    const desc = (h2.match(/<meta name="description" content="([^"]*)"/) || [])[1];
    assert.ok(desc.includes(FD.tasinmazNo.digits[0] + "–" + FD.tasinmazNo.digits[1]), "açıklamadaki hane sınırı config ile aynı değil");
    const TAPU = "Taşınmaz numarası zorunludur (yalnız rakam). Tapu senedinizin üzerinde ya da e-Devlet › Tapu Bilgilerim ekranında yazar.";
    assert.ok(fs.readFileSync(path.join(ROOT, "server.js"), "utf8").includes(TAPU) && decG(h2).includes(TAPU), "zorunluluk uyarısı sunucuyla aynı değil");
    const h3 = (await get("/emlakci-malik-eids-izni.html")).text, N = cfgG.eids.ownerNote;
    const steps = [...(h3.match(/<!--OWNERSTEPS:START-->([\s\S]*?)<!--OWNERSTEPS:END-->/) || [])[1].matchAll(/<li>([^<]*)<\/li>/g)].map((m) => decG(m[1]));
    assert.deepStrictEqual(steps, N.steps);
    const note = decG((h3.match(/<!--OWNERNOTE:START-->([\s\S]*?)<!--OWNERNOTE:END-->/) || [])[1]);
    for (const x of [N.intro, N.outro].concat(N.steps)) assert.ok(note.includes(decG(x.replace(/&/g, "&amp;"))), "ileti satırı eksik: " + x);
    assert.ok(/data-state="REDDEDILDI"/.test(h3) && /data-action="tekrar"/.test(h3));
  });
  await t("EİDS rehberleri: site haritası (statik + sunucu), llms.txt, llms-full.txt ve birbirine/eids.html/rehber.html/emlak-ofisleri.html bağlantıları var; bağlantılar çözülüyor", async () => {
    const dyn = (await get("/sitemap.xml", { Accept: "application/xml" })).text, st = fs.readFileSync(path.join(ROOT, "sitemap.xml"), "utf8"), llms = (await get("/llms.txt", { Accept: "text/plain" })).text;
    for (const f of GUIDES) {
      assert.ok(dyn.includes("https://www.ilanai.info/" + f), f + " sunucu site haritasında yok");
      assert.ok(st.includes("/" + f), f + " statik site haritasında yok");
      assert.ok(llms.includes("/" + f), f + " llms.txt'te yok");
    }
    assert.ok((await get("/llms-full.txt")).text.includes("/eids-hata-mesajlari.html"));
    const srcOf = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
    for (const from of ["rehber.html", "eids.html"]) for (const f of GUIDES) assert.ok(srcOf(from).includes('href="' + f + '"'), from + " → " + f);
    assert.ok(srcOf("emlak-ofisleri.html").includes('href="emlakci-malik-eids-izni.html"'));
    for (const f of GUIDES) for (const other of GUIDES.filter((x) => x !== f)) assert.ok(srcOf(f).includes('href="' + other), f + " → " + other + " bağlantısı yok");
    // sayfa içi ve çapalı bağlantılar var olan dosya/kimliğe gidiyor
    for (const f of GUIDES) {
      const raw = srcOf(f);
      for (const m of raw.matchAll(/href="([\w-]+\.html)(?:#([\w-]+))?"/g)) {
        assert.ok(fs.existsSync(path.join(ROOT, m[1])), f + ": " + m[1] + " yok");
        if (m[2]) assert.ok(srcOf(m[1]).includes('id="' + m[2] + '"'), f + ": " + m[1] + "#" + m[2] + " çapası yok");
      }
      for (const m of raw.matchAll(/href="#([\w-]+)"/g)) assert.ok(raw.includes('id="' + m[1] + '"'), f + ": #" + m[1] + " çapası yok");
    }
  });
  await t("giriş sayfası: hesap türü seçici ?tip= değerlerini taşıyor (emlak_isletmesi, galeri)", async () => {
    const g = fs.readFileSync(path.join(ROOT, "giris.html"), "utf8");
    assert.ok(g.includes('value="emlak_isletmesi"') && g.includes('value="galeri"'));
    assert.ok(/get\("tip"\)/.test(fs.readFileSync(path.join(ROOT, "assets/sayfa-giris.js"), "utf8")));
  });

  await t("rehber.html: SSS şeması görünen metinle AYNI (build üretir); çerez, yayın kuralı ve 'Konuşarak yaz' metinleri doğru; eski yanlış cümleler yok", async () => {
    const r = await get("/rehber.html"); assert.strictEqual(r.s, 200);
    const dec = (x) => x.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();
    const vis = [...r.text.matchAll(/<details class="faq-item"><summary>([^<]*)<\/summary>\s*<p>([\s\S]*?)<\/p>\s*<\/details>/g)].map((m) => [dec(m[1]), dec(m[2])]);
    assert.ok(vis.length >= 14, "SSS adedi " + vis.length);
    const ld = [...r.text.matchAll(/<script type="application\/ld\+json">([^<]*)<\/script>/g)].map((m) => JSON.parse(m[1]));
    const faq = ld.filter((x) => x["@type"] === "FAQPage"); assert.strictEqual(faq.length, 1, "tek FAQPage olmalı");
    assert.deepStrictEqual(faq[0].mainEntity.map((q) => [q.name, q.acceptedAnswer.text]), vis, "şema metni görünen metinden farklı");
    assert.ok(ld.some((x) => x["@type"] === "BreadcrumbList"));
    const main = dec(r.text.split("<main>")[1].split("</main>")[0]), all = main + " " + JSON.stringify(faq[0]);
    // site tek bir zorunlu çerez kullanır (e-Devlet dönüşü): "çerez kullanmaz" yanlıştı
    assert.ok(/yalnızca bir zorunlu çerez kullanır/.test(main) && /eids_state/.test(main) && /10 dakikalığına/.test(main));
    assert.ok(/Max-Age=600; HttpOnly/.test(fs.readFileSync(path.join(ROOT, "server.js"), "utf8")), "çerez süresi sunucuda değişmiş: rehber metnini de değiştirin");
    assert.ok(!/çerez kullanmaz|şu an kapalıdır|hiçbir ilan yayına alınmaz|tamamlanana kadar kapalı|sesle cevap|Açılış için bir tarih/.test(all), "eski yanlış cümle: " + (all.match(/çerez kullanmaz|şu an kapalıdır|hiçbir ilan yayına alınmaz|tamamlanana kadar kapalı|sesle cevap|Açılış için bir tarih/) || [])[0]);
    assert.ok(/EİDS yetki doğrulaması olumlu sonuçlanınca yayına girer/.test(main) && /“Konuşarak yaz”/.test(main));
    assert.ok(fs.readFileSync(path.join(ROOT, "ilan-ver.html"), "utf8").includes("Konuşarak yaz"), "düğme adı İlan Ver sayfasında değişmiş");
    assert.ok(r.text.includes('<a href="eids.html">EİDS rehberinde</a>') && !/eids\.html sayfasında|Hesabım › Profil|İlanlarım tablosunda/.test(all));
  });
  await t("alt bilgi cümlesi, favoriler açıklaması ve yazım: kapalı özelliklere (AI analizi, AI karşılaştırma) söz yok; 'şikayet' tek yazım", async () => {
    const NEW = "İlan bilgileri ilan sahibinin beyanıdır; yapay zekâ yalnızca ilan metnini ve fotoğrafları hazırlamaya yardım eder.";
    let n = 0;
    for (const f of rootHtml) {
      const raw = fs.readFileSync(path.join(ROOT, f), "utf8");
      assert.ok(!/AI analizleri|yatırım tavsiyesi değildir/.test(raw), f + ": eski alt bilgi cümlesi");
      const c = (raw.match(/<div class="copyright">([^<]*)<\/div>/) || [])[1];
      if (c && c.includes(" — ") && !/Yönetim Paneli/.test(c)) { assert.strictEqual(c, "© 2026 İlan AI — " + NEW, f); n++; }
    }
    assert.ok(n >= 18, "alt bilgi cümlesi taşıyan sayfa az: " + n);
    const b = fs.readFileSync(path.join(ROOT, "build-seo.js"), "utf8");
    assert.ok(b.includes(NEW) && !/class="copyright">[^\n]*(piyasa ortalamalarıdır|yatırım tavsiyesi)/.test(b), "build-seo iskeleti");
    const fav = fs.readFileSync(path.join(ROOT, "favoriler.html"), "utf8").match(/<meta name="description" content="([^"]*)"/)[1];
    assert.ok(!/AI/.test(fav) && /karşılaştırma/.test(fav) && fav.length >= 70 && fav.length <= 160, fav);
    for (const f of ["rehber.html", "eids.html", "emlak-ofisleri.html", "404.html", "favoriler.html"]) {
      const raw = fs.readFileSync(path.join(ROOT, f), "utf8");
      assert.ok(!/şikâyet/i.test(raw), f + ": 'şikâyet' (kod ve config 'şikayet' yazar)");
      assert.ok(!/[İi]lan numaras|İlan no\b|ilan no\b/.test(raw), f + ": 'İlan No' yazımı");
    }
    assert.ok(/Hesabım › İlanlarım<\/a> listesinde/.test(fs.readFileSync(path.join(ROOT, "eids.html"), "utf8")));
  });
  // (Sona konur: ~6 sn işlemciyi tutar; ardından ağ isteği yapan test olursa açık bağlantı zaman aşımına düşer.)
  // Kategori / bölge adresleri: seoSlugOf'un üretebildiği HER adres parseSeoSlug ile AYNI süzgece geri okunur (site haritasında 404 çıkmasın).
  // Eski çözümleyici parçaları sabit sırayla tüketiyordu: "bag-bahce" (tür) içindeki "bahce" Bahçe ilçesi, "can-am" (marka) içindeki "can" Çan ilçesi sanılıyordu.
  await t("kategori adresleri: her il × ilçe × kategori × tür / marka birleşimi adrese çevrilip AYNI süzgece geri okunur; iki süzgeç aynı adresi paylaşmaz", async () => {
    const keep = [global.window, global.localStorage, global.EMLAK];
    global.window = global; global.localStorage = { getItem: () => null, setItem: () => {} };
    for (const f of ["assets/config.js", "assets/data.js"]) new Function(fs.readFileSync(path.join(ROOT, f), "utf8"))();
    const C = global.EMLAK.config, D = global.EMLAK.data;
    global.window = keep[0]; global.localStorage = keep[1]; global.EMLAK = keep[2];
    const S = require("../seo-rota.js").create({ CONF: C, EDATA: D });
    const places = [{}];
    for (const city of Object.keys(C.market.cities)) { places.push({ city }); for (const d of Object.keys(C.market.cities[city].districts)) places.push({ city, district: d }); }
    assert.ok(places.length > 500 && D.kinds.length > 30 && D.brands.length > 100, "tablolar eksik");
    const key = (f) => [f.city || "", f.district || "", f.category || "", f.kind || "", f.brand || "", f.kind || f.brand ? "" : f.segment || ""].join("|");
    const seen = new Map(); let n = 0; const bad = [];
    const check = (f) => {
      const slug = S.seoSlugOf(f); if (!slug) return; n++;
      const p = S.parseSeoSlug(slug);
      if (!p || key(p) !== key(f) || S.seoSlugOf(p) !== slug) bad.push(slug + " → " + JSON.stringify(p));
      const k = key(f); if (seen.has(slug) && seen.get(slug) !== k) bad.push("iki süzgeç tek adres: " + slug); else seen.set(slug, k);
    };
    const vasita = D.kinds.filter((k) => k.segment === "vasita");
    for (const pl of places) for (const c of [undefined, "satilik", "kiralik"]) {
      const base = Object.assign({}, pl, c ? { category: c } : {});
      check(base);
      for (const k of D.kinds) check(Object.assign({}, base, { kind: k.kind, kindLabel: k.label }));
      for (const sg of ["vasita", "diger"]) check(Object.assign({}, base, { segment: sg }));
      if (c === "satilik" || (c && !pl.district)) for (const b of D.brands) check(Object.assign({}, base, { brand: b, segment: "vasita" }));
    }
    // marka + tür birlikte: adları çakışan ilçelerle (Çan, Bahçe, Merkez) ve yersiz
    for (const pl of [{}, { city: "Antalya" }, { city: "Antalya", district: "Manavgat" }, { city: "Sivas", district: "Merkez" }, { city: "Çanakkale", district: "Çan" }, { city: "Osmaniye", district: "Bahçe" }]) {
      for (const c of ["satilik", "kiralik"]) for (const b of D.brands) for (const k of vasita) check(Object.assign({}, pl, { category: c, brand: b, segment: "vasita", kind: k.kind, kindLabel: k.label }));
    }
    assert.ok(n > 150000, "denenen birleşim az: " + n);
    assert.deepStrictEqual(bad.slice(0, 5), [], bad.length + " adres geri okunamadı");
    // eski hatalı örnekler ve kurallar
    assert.deepStrictEqual(S.parseSeoSlug("bahce-satilik-bag-bahce"), { city: "Osmaniye", district: "Bahçe", kind: "bagbahce", kindLabel: "Bağ & Bahçe", category: "satilik" });
    assert.strictEqual(S.parseSeoSlug("satilik-can-am").brand, "Can-Am");
    assert.strictEqual(S.seoSlugOf(S.parseSeoSlug("satilik-villa-manavgat")), "manavgat-satilik-villa");      // sıra önemsiz → kanoniğe 301
    assert.strictEqual(S.seoSlugOf({ city: "Sivas", district: "Merkez", category: "satilik", kind: "daire" }), "sivas-merkez-satilik-daire");
    assert.strictEqual(S.seoSlugOf({ category: "satilik", kind: "mustakil" }), "satilik-mustakil-ev", "tür etiketi verilmese de adres tablodan gelir");
    for (const bos of ["golbasi-satilik-villa", "merkez", "antalya-kadikoy", "volkswagen", "satilik-daire-volkswagen", "satilik-daire-arac", "ilanlar", "x", "", "satilik-satilik", "antalya-antalya-daire"]) assert.strictEqual(S.parseSeoSlug(bos), null, bos);
    assert.strictEqual(S.placeName({ city: "Sivas", district: "Merkez" }), "Sivas Merkez"); assert.strictEqual(S.placeName({ city: "Antalya", district: "Manavgat" }), "Manavgat");
  });

  console.log(`\n${passed} geçti, ${failures.length} başarısız`);
  if (failures.length) { console.log(log.slice(-2000)); done(1); } else done(0);
})();
