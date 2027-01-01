/**
 * İlan AI — yayında ilan VARKEN arama görünürlüğü:  node tests/seo-ilan.test.js  (npm test içinde)
 * Hazır listings.json + users.json ile açar: ilan sayfasından kategori/bölge/marka sayfalarına bağlantı, içerik yolu şeması, kartlarda görsel,
 * araç markası sayfaları, site haritası, ilk boyama betiği ve (24 Ara 2026) S1–S10: metin yerleştirme güvenliği, site haritasındaki her adresin
 * açılması, grup başına istatistik ve gerçek ortanca, eş (aynı ilan kümeli) sayfaların tek adreste toplanması, "Sivas Merkez" yazımı,
 * yayında olmayan ilanın durum kodu, şema türleri, paylaşım etiketleri, iPhone simgesi, benzer ilan sırası.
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
const daire = (o) => ilan(Object.assign({ segment: "emlak", kind: "daire", kindLabel: "Daire" }, o));
const oto = (o) => ilan(Object.assign({ segment: "vasita", kind: "otomobil", kindLabel: "Otomobil", year: 2016, km: 120000, fuel: "Dizel", gear: "Otomatik" }, o));
// Üyenin yazabileceği tehlikeli başlıklar: String.replace değiştirme kalıpları ve satır sonu
const INJ = ["A $' B", "A $& B", "A $` B", "A\n## Sahte"];
const LISTINGS = [
  daire({ id: "EASEO1", m2: 120, rooms: "3+1", price: 1000000, title: "Manavgat merkezde bakımlı 3+1 daire", ownerId: "u_galeri" }),
  daire({ id: "EASEO2", m2: 90, rooms: "2+1", price: 2000000, title: "Manavgat denize yakın 2+1 daire" }),
  daire({ id: "EASEO7", m2: 60, rooms: "1+1", price: 4000000, title: "Manavgat sıfır 1+1 daire" }),
  daire({ id: "EASEO8", m2: 150, rooms: "4+1", price: 5000000, title: "Manavgat geniş 4+1 daire", photos: [] }),
  daire({ id: "EASEO9", category: "kiralik", m2: 100, rooms: "3", price: 20000, title: "Manavgat kiralık üç odalı daire", photos: ["u/yok.webp"] }),
  oto({ id: "EASEO3", brand: "Volkswagen", model: "Golf", title: "2016 Volkswagen Golf", details: { plaka: "07 ABC 123" }, ownerId: "u_galeri", seller: { name: "Oto Galeri", type: "ofis" } }),
  oto({ id: "EASEO5", brand: "Volkswagen", model: "Passat", title: "Volkswagen Passat", city: "İstanbul", district: "Kadıköy", price: 1500000 }),
  oto({ id: "EASEO6", brand: "Fiat", model: "Egea", title: "Fiat Egea", district: "Alanya", price: 900000 }),
  oto({ id: "EASEO10", category: "kiralik", brand: "Renault", model: "Clio", title: "Kiralık Renault Clio", price: 1800 }),
  ilan({ id: "EASEO4", segment: "vasita", kind: "suv", kindLabel: "Arazi, SUV & Pickup", brand: "Mercedes", model: "GLA", year: 2020, km: 60000, fuel: "Benzin", gear: "Otomatik", title: "Mercedes GLA", city: "Sivas", district: "Merkez", date: gun(1), updated: gun(1) }),
  ilan({ id: "EASEO11", segment: "emlak", kind: "bagbahce", kindLabel: "Bağ & Bahçe", m2: 5000, title: "Bahçe ilçesinde zeytinlik", city: "Osmaniye", district: "Bahçe", price: 750000 }),
  ilan({ id: "EASEO12", segment: "vasita", kind: "motosiklet", kindLabel: "Motosiklet", brand: "Can-Am", title: "Can-Am üç tekerlekli", city: "Çanakkale", district: "Çan", price: 600000 }),
].concat(INJ.map((title, i) => daire({ id: "EAINJ" + (i + 1), title, city: "İzmir", district: "Konak", price: 3000000 + i * 100000, m2: 100, rooms: "2+1", ownerId: "u_takma" })), [
  daire({ id: "EAOLD1", status: "rejected", title: "Yayından kalkmış daire" }),
  Object.assign(daire({ id: "EANEW1", status: "pending", title: "Hiç yayınlanmamış daire" }), { eidsVerifiedAt: undefined, eidsCheck: { state: "EIDS_BEKLIYOR" } }),
]);
fs.writeFileSync(path.join(DATA, "listings.json"), JSON.stringify(LISTINGS));
fs.writeFileSync(path.join(DATA, "users.json"), JSON.stringify([
  { uid: "u_galeri", name: "Oto Galeri", email: "g@example.com", pass: "x", created: gun(40), userType: "galeri" },
  { uid: "u_takma", name: "Gerçek Ad Soyad", email: "t@example.com", pass: "x", created: gun(40), userType: "bireysel", alias: "Takma $1 $& Ad", privacy: { hideName: true } },
]));
const ACTIVE = LISTINGS.filter((l) => l.status === "active");
const ldOf = (html) => [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));   // geçersiz JSON burada hata verir
const metaOf = (html, attr) => (html.match(new RegExp("<meta " + attr + ' content="([^"]*)"')) || [])[1];
const robotsOf = (html) => metaOf(html, 'name="robots"') || "";
const canonOf = (html) => (html.match(/<link rel="canonical" href="([^"]*)"/) || [])[1];
const idsIn = (html) => [...new Set([...((html.split('id="grid">')[1] || "").split("sık sorulan sorular")[0].split("kategoriler ve bölgeler")[0]).matchAll(/ilan\.html\?id=(\w+)/g)].map((m) => m[1]))].sort();
const text = (html) => html.replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<\/?b>/g, "").replace(/<[^>]+>/g, " ").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const tr = (n) => new Intl.NumberFormat("tr-TR").format(n);

(async () => {
  const srv = spawn("node", ["server.js"], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), DATA_DIR: DATA, ADMIN_PASS: "seo-ilan-pass-1", EIDS_MODE: "live", LISTINGS_PUBLISH_ENABLED: "true", INDEXNOW: "0" }), stdio: "ignore" });
  try {
    for (let i = 0; i < 60; i++) { try { if ((await fetch(BASE + "/api/ai/status")).ok) break; } catch (e) { /* henüz değil */ } await new Promise((r) => setTimeout(r, 200)); }
    console.log(`İlan AI yayında ilanla SEO testi (port ${PORT})`);
    const sitemap = (await get("/sitemap.xml")).text;
    const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].replace(/&amp;/g, "&"));
    const routes = locs.map((u) => new URL(u)).filter((u) => !/\.html$/.test(u.pathname) && u.pathname !== "/").map((u) => u.pathname);

    await t("ilan sayfası: kategori ve bölge sayfalarına bağlantı (içerik yolu = BreadcrumbList), benzer ilan bağlantısı; hedefler 200 ve dizine açık", async () => {
      const r = await get("/ilan.html?id=EASEO1"); assert.strictEqual(r.s, 200);
      const nav = (r.text.match(/<div class="breadcrumb container">([\s\S]*?)<\/div>/) || [])[1]; assert.ok(nav, "içerik yolu yok");
      const paths = [...nav.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
      assert.deepStrictEqual(paths, ["/", "/ilanlar.html", "/antalya", "/manavgat-satilik-daire"]);
      const ld = ldOf(r.text).find((x) => x["@type"] === "BreadcrumbList");
      assert.deepStrictEqual(ld.itemListElement.map((x) => new URL(x.item).pathname).slice(0, 4), paths); assert.strictEqual(ld.itemListElement.length, 5);
      assert.ok(/Benzer ilanlar[\s\S]*ilan\.html\?id=EASEO2/.test(r.text));
      for (const p of paths) { const x = await get(p); assert.strictEqual(x.s, 200, p); assert.ok(!/noindex/.test(robotsOf(x.text)), p + " noindex"); }
      const title = r.text.match(/<title>([^<]*)/)[1]; assert.ok(/1\.000\.000 ₺/.test(title));
    });
    await t("araç markası sayfası: /satilik-volkswagen açılır, yalnız o markayı listeler, marka adı küçülmez, plaka sorusu; ilanı olmayan marka noindex; eş yazım 301", async () => {
      const r = await get("/satilik-volkswagen"); assert.strictEqual(r.s, 200); assert.ok(!/noindex/.test(robotsOf(r.text)));
      assert.ok(/<h1>Satılık Volkswagen İlanları<\/h1>/.test(r.text)); assert.ok(/satılık Volkswagen arayanlar/.test(r.text));
      assert.deepStrictEqual(idsIn(r.text), ["EASEO3", "EASEO5"]);
      assert.ok(/name="ea-filters" content="[^"]*brand=Volkswagen/.test(r.text)); assert.ok(/plaka neden isteniyor/.test(r.text) && !/taşınmaz numarası neden/.test(r.text)); assert.ok(!/07 ABC 123/.test(r.text));
      assert.ok(/noindex/.test(robotsOf((await get("/satilik-tesla")).text)));
      const e = await get("/volkswagen-satilik"); assert.strictEqual(e.s, 301); assert.strictEqual(e.h.get("location"), "/satilik-volkswagen");
      assert.strictEqual((await get("/volkswagen")).s, 404, "tek başına marka sayfa olmamalı");
      assert.strictEqual((await get("/satilik-daire-volkswagen")).s, 404, "daire + marka sayfa olmamalı");
      assert.ok((await get("/ilan.html?id=EASEO3")).text.includes('href="/satilik-volkswagen"'));
      assert.strictEqual((await get("/sivas-satilik-mercedes")).s, 200);
    });
    await t("liste kartlarında küçük görsel + alt metni; ilki öncelikli, kalanı lazy; ana sayfada büyük fotoğraf önden istenir", async () => {
      for (const p of ["/ilanlar.html", "/manavgat-satilik-daire"]) {
        const g = (await get(p)).text.split('id="grid">')[1]; const im = [...g.split("sık sorulan")[0].split("kategoriler ve bölgeler")[0].matchAll(/<img [^>]*>/g)].map((m) => m[0]);
        assert.ok(im.length >= 2, p); assert.ok(im.every((x) => /alt="[^"]{4,}"/.test(x) && /width="480" height="300"/.test(x)), p);
        assert.ok(/fetchpriority="high"/.test(im[0]) && im.slice(1).every((x) => /loading="lazy"/.test(x)), p);
      }
      assert.ok(/<link rel="preload" as="image" href="assets\/img\/og\.png"/.test((await get("/")).text));
    });
    await t("site haritası: kategori ve marka sayfaları en yeni ilanın tarihini taşır", async () => {
      for (const p of ["/manavgat-satilik-daire", "/satilik-volkswagen", "/antalya"]) assert.ok(new RegExp("<loc>https://www\\.ilanai\\.info" + p + "</loc><lastmod>" + gun(3).slice(0, 10) + "</lastmod>").test(sitemap), p);
    });
    await t("ilk boyama: erken.js damgalı ve stilden önce; yalnız küçük yazı tipi dosyaları önden iner (< 60 KB)", async () => {
      const h = (await get("/ilanlar.html")).text;
      assert.ok(/<script src="assets\/erken\.js\?v=\w+"><\/script>[\s\S]*?<link rel="stylesheet"/.test(h));
      const f = [...h.matchAll(/rel="preload" href="\/(assets\/fonts\/[^"]+)"/g)].map((m) => m[1]); assert.strictEqual(f.length, 2);
      assert.ok(f.reduce((a, p) => a + fs.statSync(path.join(ROOT, p)).size, 0) < 60 * 1024);
      assert.strictEqual((await get("/" + f[1])).s, 200);
    });

    // ── S1: üyenin metni sayfanın yapısını değiştiremez ──
    await t("S1 güvenlik: başlıkta/takma adda $' $& $` $1 ve satır sonu olan ilan hiçbir sayfada içerik kopyalayamaz, başlık ekleyemez; şemalar geçerli", async () => {
      const pages = ["/", "/ilanlar.html", "/izmir-satilik-daire", "/konak", "/magaza.html?u=u_takma"].concat(INJ.map((x, i) => "/ilan.html?id=EAINJ" + (i + 1)));
      for (const p of pages) {
        const r = await get(p); assert.strictEqual(r.s, 200, p);
        for (const tag of ["<head>", "</head>", "<title>", "</title>", "<body", "</body>", "<main", "</main>", "</html>", '<link rel="canonical"', '<meta name="description"']) {
          assert.strictEqual(r.text.split(tag).length - 1, 1, p + ": " + tag + " sayısı " + (r.text.split(tag).length - 1));
        }
        assert.ok(!/http-equiv/i.test(r.text), p + ": http-equiv etiketi");
        ldOf(r.text);
        assert.ok(!/\n/.test(r.text.match(/<title>([\s\S]*?)<\/title>/)[1]), p + ": başlıkta satır sonu");
      }
      // metin olduğu gibi (kaçışlı) görünür
      const one = (await get("/ilan.html?id=EAINJ1")).text;
      assert.ok(one.includes("<title>A $&#39; B — 3.000.000 ₺ | İlan AI</title>") && one.includes('<h1 class="detail-title">A $&#39; B</h1>'));
      assert.ok((await get("/ilan.html?id=EAINJ2")).text.includes('<h1 class="detail-title">A $&amp; B</h1>'));
      assert.ok((await get("/ilan.html?id=EAINJ3")).text.includes('<h1 class="detail-title">A $` B</h1>'));
      const four = (await get("/ilan.html?id=EAINJ4")).text;
      assert.ok(four.includes("<title>A ## Sahte — ") && four.includes('property="og:title" content="A ## Sahte — '));
      const shop = (await get("/magaza.html?u=u_takma")).text;
      assert.ok(shop.includes('<h1 id="shopName">Takma $1 $&amp; Ad</h1>') && !shop.includes("Gerçek Ad Soyad"), "takma ad bozuldu ya da gerçek ad sızdı");
      // en düşük fiyatlı ilanın başlığı SSS metnine girer ($' başlıklı ilan en ucuzu)
      const cat = await get("/izmir-satilik-daire"); assert.ok(text(cat.text).includes("“A $' B”"), "SSS'te başlık yok");
      // düz metin çıktılar: satır sonu taşıyan başlık yeni satır/başlık açamaz
      const full = (await get("/llms-full.txt")).text, kisa = (await get("/llms.txt")).text;
      assert.ok(full.includes("### A ## Sahte\n") && !/^## Sahte/m.test(full) && !/^## Sahte/m.test(kisa));
      assert.ok(kisa.includes("- [A ## Sahte](https://www.ilanai.info/ilan.html?id=EAINJ4)"));
      const feed = JSON.parse((await get("/veri/ilanlar.json")).text);
      assert.strictEqual(feed.ilanlar.find((x) => x.id === "EAINJ4").baslik, "A ## Sahte");
      assert.ok(sitemap.includes("<image:title>A ## Sahte</image:title>") && sitemap.includes("<image:title>A $&amp; B</image:title>"));
    });

    // ── S2 + S4: site haritasındaki her adres açılır, dizine açıktır, kendine işaret eder; aynı ilan kümesi tek adreste ──
    await t("S2/S4 site haritası: her adres 200 + dizine açık + canonical kendisi; kategori adreslerinin ilan kümeleri birbirinden farklı", async () => {
      assert.ok(routes.length >= 8, "kategori adresi az: " + routes.length);
      const seen = new Map();
      for (const u of locs) {
        const p = new URL(u); const r = await get(p.pathname + p.search);
        assert.strictEqual(r.s, 200, u);
        assert.ok(!/noindex/.test(robotsOf(r.text)) && !r.h.get("x-robots-tag"), u + " noindex");
        assert.strictEqual(canonOf(r.text), u, u + " canonical");
        if (routes.includes(p.pathname) && !p.search) {
          const key = idsIn(r.text).join(","); assert.ok(key, u + " boş");
          assert.ok(!seen.has(key), u + " ile " + seen.get(key) + " aynı ilanları listeliyor"); seen.set(key, u);
        }
      }
      // zor adlar: tür adı ilçe adını, marka adı ilçe adını içeriyor
      for (const p of ["/bahce-satilik-bag-bahce", "/can-satilik-motosiklet", "/satilik-can-am", "/satilik-bag-bahce", "/osmaniye-satilik-bag-bahce"]) assert.strictEqual((await get(p)).s, 200, p);
      assert.ok(routes.includes("/bahce-satilik-bag-bahce") && routes.includes("/can-satilik-motosiklet"));
    });
    await t("S4 eş sayfalar: aynı ilanları veren adreslerden yalnız en özeli dizinde; ötekiler noindex + canonical ile ona gider, sayfa yine açılır", async () => {
      const rep = "/sivas-merkez-satilik-arazi-suv-pickup";
      assert.ok(routes.includes(rep));
      for (const p of ["/sivas", "/sivas-merkez", "/satilik-arazi-suv-pickup", "/sivas-satilik-arazi-suv-pickup", "/sivas-merkez-satilik", "/satilik-mercedes", "/sivas-satilik-mercedes", "/sivas-satilik", "/sivas-merkez-satilik-mercedes-arazi-suv-pickup"]) {
        const r = await get(p); assert.strictEqual(r.s, 200, p);
        assert.strictEqual(robotsOf(r.text), "noindex, follow", p); assert.strictEqual(r.h.get("x-robots-tag"), "noindex, follow", p);
        assert.strictEqual(canonOf(r.text), "https://www.ilanai.info" + rep, p);
        assert.strictEqual(metaOf(r.text, 'property="og:url"'), "https://www.ilanai.info" + rep, p);
        assert.ok(!routes.includes(p), p + " site haritasında");
        assert.deepStrictEqual(idsIn(r.text), ["EASEO4"], p);
      }
      // sunucunun bastığı iç bağlantılar yalnız dizine açık sayfalara gider (içerik yolu, ana sayfa kartları, ilgili kategoriler)
      const crumb = ((await get("/ilan.html?id=EASEO4")).text.match(/<div class="breadcrumb container">([\s\S]*?)<\/div>/) || [])[1];
      assert.deepStrictEqual([...crumb.matchAll(/href="([^"]+)"/g)].map((m) => m[1]), ["/", "/ilanlar.html", rep, "/satilik-mercedes"].filter((p) => p === "/" || p === "/ilanlar.html" || routes.includes(p)));
      const home = (await get("/")).text;
      const cards = [...home.matchAll(/class="(?:cat|region)-card" href="([^"]+)"/g)].map((m) => m[1]);
      assert.ok(cards.length >= 4, "ana sayfa kartı az");
      for (const href of cards) assert.ok(routes.includes(href), "ana sayfa kartı site haritasında olmayan adrese gidiyor: " + href);
      for (const p of ["/ilanlar.html", "/manavgat-satilik-daire", rep]) {
        const chips = [...(await get(p)).text.matchAll(/<a class="chip" href="([^"]+)"/g)].map((m) => m[1]);
        assert.ok(chips.length >= 5, p + " bağlantı az");
        for (const href of chips) assert.ok(routes.includes(href), p + " → " + href + " site haritasında yok");
        assert.ok(!chips.includes(p), p + " kendine bağlantı veriyor");
      }
    });
    await t("S4 ilgili bağlantılar sayfaya göre sıralanır: aynı ilçe/il ve aynı tür önce (her sayfada aynı liste değil)", async () => {
      const chipsOf = async (p) => [...(await get(p)).text.matchAll(/<a class="chip" href="([^"]+)">([^<]*)/g)].map((m) => m[1]);
      const a = await chipsOf("/manavgat-satilik-daire"), b = await chipsOf("/kadikoy-satilik-otomobil"), c = await chipsOf("/ilanlar.html");
      assert.ok(/^\/(manavgat|antalya)/.test(a[0]), "Manavgat sayfasında ilk bağlantı " + a[0]);
      assert.ok(/satilik-otomobil|volkswagen/.test(b[0]), "Kadıköy otomobil sayfasında ilk bağlantı " + b[0]);
      assert.notDeepStrictEqual(a.slice(0, 5), b.slice(0, 5)); assert.notDeepStrictEqual(a.slice(0, 5), c.slice(0, 5));
    });

    // ── S3: sayılar tek kaynaktan, gruplar ayrı, gerçek ortanca ──
    await t("S3 karma bölge sayfası (/antalya): başlık, giriş, sayaç ve ItemList AYNI sayıyı yazar; ortanca yalnız yeterli ilanı olan grupta ve gruplar karışmadan", async () => {
      const r = await get("/antalya"), n = ACTIVE.filter((l) => l.city === "Antalya").length, tx = text(r.text);
      assert.strictEqual(n, 8);
      assert.ok(r.text.includes(`<title>Antalya Satılık &amp; Kiralık İlanlar (${n}) | İlan AI</title>`), r.text.match(/<title>[^<]*/)[0]);
      assert.ok(r.text.includes("<h1>Antalya Satılık &amp; Kiralık İlanlar</h1>"));
      assert.ok(tx.includes(`şu anda ${n} ilan yayında`) && r.text.includes(`<span class="count" id="count">${n} ilan bulundu</span>`));
      assert.ok(metaOf(r.text, 'name="description"').includes(`${n} ilan yayında`));
      const list = ldOf(r.text).find((x) => x["@type"] === "ItemList"); assert.strictEqual(list.numberOfItems, n); assert.strictEqual(list.itemListElement.length, n);
      assert.strictEqual(list.name, "Antalya Satılık & Kiralık İlanlar");
      assert.ok(tx.includes("Dağılım: 4 satılık taşınmaz, 1 kiralık taşınmaz, 2 satılık araç, 1 kiralık araç."));
      // 1, 2, 4, 5 milyon → ortanca 3 milyon (eski kod 4 milyon diyordu); araçlar (2 + 1 ilan) ve kiralık daire (1 ilan) için istatistik yok
      assert.ok(tx.includes("4 satılık taşınmaz ilanının ortanca fiyatı 3.000.000 ₺."), "ortanca yanlış ya da yok");
      assert.strictEqual((tx.match(/ortanca fiyatı/g) || []).length, 2, "ortanca cümlesi sayısı (giriş + SSS)");
      assert.ok(!/araç ilanının ortanca|m²/.test(tx.split("sık sorulan sorular")[0].split("ilan bulundu")[0]), "araç ortancası ya da ₺/m² yazılmış");
      const faq = ldOf(r.text).find((x) => x["@type"] === "FAQPage"), qs = faq.mainEntity.map((q) => q.name);
      assert.ok(qs.includes("Antalya satılık taşınmaz fiyatları ne kadar?") && !qs.some((q) => /araç fiyatları|kiralık taşınmaz fiyatları|en düşük fiyatlı/.test(q)), qs.join(" | "));
      assert.ok(qs.some((q) => /plaka neden/.test(q)) && qs.some((q) => /taşınmaz numarası neden/.test(q)));
      // görünen SSS = şema
      const vis = [...r.text.matchAll(/<summary[^>]*>([^<]*)<\/summary>\s*<p[^>]*>([^<]*)<\/p>/g)].map((m) => [text(m[1]).trim(), text(m[2]).trim()]);
      assert.deepStrictEqual(faq.mainEntity.map((q) => [q.name, q.acceptedAnswer.text.replace(/\s+/g, " ")]), vis);
    });
    await t("S3 tek tür sayfası: gerçek ortanca ve ₺/m² (en az 3 ilan); 3'ten az ilanda istatistik ve fiyat sorusu yok; kiralık araçta birim yazılmaz", async () => {
      const r = await get("/manavgat-satilik-daire"), tx = text(r.text);
      const per = Math.round((1000000 / 120 + 2000000 / 90 + 4000000 / 60 + 5000000 / 150) / 4);
      assert.ok(tx.includes("Bu ilanların ortanca fiyatı 3.000.000 ₺.") && tx.includes(`Ortalama birim fiyat ${tr(per)} ₺/m².`), "ortanca / birim fiyat");
      assert.ok(tx.includes("yayında olan 4 satılık daire ilanının ortanca fiyatı 3.000.000 ₺. Fiyatlar 1.000.000 ₺ ile 5.000.000 ₺ arasında"));
      assert.ok(tx.includes("en düşük fiyatlı satılık daire ilanı hangisi?") && tx.includes("“Manavgat merkezde bakımlı 3+1 daire” — 1.000.000 ₺"));
      const one = await get("/manavgat-kiralik-daire"), t1 = text(one.text);
      assert.strictEqual(one.s, 200); assert.ok(t1.includes("şu anda 1 ilan yayında") && !/ortanca|fiyatları ne kadar|en düşük fiyatlı|Ortalama/.test(t1), "tek ilanda istatistik yazılmış");
      assert.ok(t1.includes("Manavgat, Antalya kiralık daire ilanı var mı?") && t1.includes("20.000 ₺/ay"));
      // kiralık araç: form dönemi (gün/ay) sormuyor → hiçbir çıktıda birim yok; kiralık taşınmazda aylık
      for (const p of ["/kiralik-otomobil", "/ilan.html?id=EASEO10", "/ilanlar.html"]) {
        const h = (await get(p)).text; assert.ok(!/\/gün/.test(h), p + " /gün yazıyor"); assert.ok(/1\.800 ₺(?!\/)/.test(h), p + " fiyat yok");
      }
      const full = (await get("/llms-full.txt")).text;
      assert.ok(/### Kiralık Renault Clio\n\n- Adres[^\n]*\n- Fiyat: 1\.800 TL\n/.test(full) && /- Fiyat: 20\.000 TL \/ ay\n/.test(full), "llms-full fiyat birimi");
      assert.ok(!/gün/.test(full.split("## Yayındaki ilanlar")[1]));
      const feed = JSON.parse((await get("/veri/ilanlar.json")).text).ilanlar;
      assert.strictEqual(feed.find((x) => x.id === "EASEO10").periyot, null); assert.strictEqual(feed.find((x) => x.id === "EASEO9").periyot, "AY");
      assert.strictEqual(feed.find((x) => x.id === "EASEO1").periyot, null);
    });

    // ── S5: çakışan ilçe adı il ile birlikte yazılır ──
    await t("S5 çakışan ilçe adı: başlık, H1, içerik yolu, SSS ve bağlantı etiketlerinde 'Sivas Merkez' (yalın 'Merkez' yok)", async () => {
      const r = await get("/sivas-merkez-satilik-arazi-suv-pickup"), tx = text(r.text.split("<main>")[1].split("</main>")[0]);
      assert.ok(r.text.match(/<title>([^<]*)/)[1].startsWith("Sivas Merkez Satılık Arazi, SUV"), r.text.match(/<title>([^<]*)/)[1]);
      assert.ok(r.text.includes("<h1>Sivas Merkez Satılık Arazi, SUV &amp; Pickup İlanları</h1>"));
      assert.ok(!/(?<!Sivas )(?<!Sivas\/)Merkez/.test(tx), "yalın Merkez: " + (tx.match(/.{30}(?<!Sivas )(?<!Sivas\/)Merkez.{20}/) || [""])[0]);
      for (const x of ldOf(r.text)) assert.ok(!/"(name|text)":"Merkez[ "]/.test(JSON.stringify(x)), "şemada yalın Merkez");
      const il = await get("/ilan.html?id=EASEO4");
      assert.ok(/<a href="\/sivas-merkez-satilik-arazi-suv-pickup">Sivas Merkez Satılık Arazi, SUV &amp; Pickup<\/a>/.test(il.text));
      assert.ok(/<a class="chip" href="\/sivas-merkez-satilik-arazi-suv-pickup">Sivas Merkez Satılık Arazi, SUV &amp; Pickup<\/a>/.test((await get("/ilanlar.html")).text));
      assert.strictEqual((await get("/merkez-satilik-arazi-suv-pickup")).s, 404, "il yazılmadan çakışan ilçe sayfa olmamalı");
    });

    // ── S6: yayında olmayan ilanın durum kodu ──
    await t("S6 ilan.html: bilinmeyen ve hiç yayınlanmamış ilan 404, yayından kalkmış ilan 410; gövde aynı kabuk, noindex; kimliksiz adres 200", async () => {
      const shell = await get("/ilan.html"); assert.strictEqual(shell.s, 200); assert.strictEqual(robotsOf(shell.text), "noindex, follow");
      for (const [p, code] of [["/ilan.html?id=EAYOK123", 404], ["/ilan.html?id=EANEW1", 404], ["/ilan.html?id=EAOLD1", 410], ["/ilan?id=EAOLD1", 410]]) {
        const r = await get(p); assert.strictEqual(r.s, code, p);
        assert.strictEqual(robotsOf(r.text), "noindex, follow", p); assert.strictEqual(r.h.get("x-robots-tag"), "noindex, follow", p);
        assert.ok(r.text.includes('<main id="detailRoot"></main>') && /assets\/sayfa-ilan\.js\?v=/.test(r.text), p + ": kabuk değişmiş (önizleme çalışmaz)");
        assert.ok(!/Yayından kalkmış daire|Hiç yayınlanmamış daire/.test(r.text), p + ": yayında olmayan ilanın içeriği sızdı");
        const c = await fetch(BASE + p, { headers: { "If-None-Match": r.h.get("etag") || "x" } }); assert.strictEqual(c.status, code, p + " koşullu istek"); await c.arrayBuffer();
      }
      assert.ok(!sitemap.includes("EAOLD1") && !sitemap.includes("EANEW1"));
    });

    // ── S7: şema türleri ve alanları ──
    await t("S7 şema: oda sayısı sayı ya da yok; arsa Place; araçta boş alan yok + konum; galeri AutoDealer; site şemasında priceRange/boş sameAs yok; puan/yorum yok", async () => {
      const prod = async (id) => ldOf((await get("/ilan.html?id=" + id)).text).find((x) => x.offers);
      const d1 = await prod("EASEO1");
      assert.deepStrictEqual(d1["@type"], ["Product", "RealEstateListing"]); assert.strictEqual(d1.about["@type"], "Apartment");
      assert.ok(!("numberOfRooms" in d1.about)); assert.deepStrictEqual(d1.about.additionalProperty, [{ "@type": "PropertyValue", name: "Oda sayısı", value: "3+1" }]);
      assert.strictEqual(d1.about.floorSize.value, 120); assert.strictEqual(d1.about.address.addressLocality, "Manavgat");
      const d9 = await prod("EASEO9"); assert.strictEqual(d9.about.numberOfRooms, 3); assert.ok(!d9.about.additionalProperty);
      assert.strictEqual(d9.offers.businessFunction, "http://purl.org/goodrelations/v1#LeaseOut"); assert.ok(!d1.offers.businessFunction);
      const land = await prod("EASEO11");
      assert.strictEqual(land.about["@type"], "Place"); assert.ok(!land.about.floorSize && !("numberOfRooms" in land.about));
      assert.deepStrictEqual(land.about.additionalProperty, [{ "@type": "PropertyValue", name: "Alan", value: 5000, unitCode: "MTK" }]);
      const car = await prod("EASEO3");
      assert.strictEqual(car["@type"], "Car"); assert.strictEqual(car.brand.name, "Volkswagen"); assert.strictEqual(car.vehicleModelDate, "2016");
      assert.strictEqual(car.offers.availableAtOrFrom.address.addressRegion, "Antalya"); assert.ok(!("itemCondition" in car));
      const moto = await prod("EASEO12");
      assert.strictEqual(moto["@type"], "Motorcycle");
      for (const k of ["vehicleModelDate", "model", "mileageFromOdometer", "fuelType", "vehicleTransmission", "itemCondition"]) assert.ok(!(k in moto), "boş alan yazılmış: " + k);
      assert.ok(!/"":|:""|:null|undefined/.test(JSON.stringify(moto)), "boş değer: " + JSON.stringify(moto));
      const shop = await get("/magaza.html?u=u_galeri"), sld = ldOf(shop.text).find((x) => x.makesOffer);
      assert.strictEqual(sld["@type"], "AutoDealer"); assert.ok(/<title>Oto Galeri — Galeri · 2 ilan/.test(shop.text) && !/Emlak Ofisi/.test(shop.text.match(/<title>[^<]*/)[0]));
      assert.deepStrictEqual(sld.areaServed, [{ "@type": "City", name: "Antalya" }]);
      assert.strictEqual(ldOf((await get("/magaza.html?u=u_takma")).text).find((x) => x.makesOffer)["@type"], "Person");
      for (const p of ["/", "/ilanlar.html", "/antalya", "/ilan.html?id=EASEO1", "/ilan.html?id=EASEO3", "/magaza.html?u=u_galeri", "/rehber.html"]) {
        const all = ldOf((await get(p)).text), raw = JSON.stringify(all);
        assert.ok(!/aggregateRating|"review"|priceRange|"sameAs":\[\]/.test(raw), p + ": " + (raw.match(/aggregateRating|"review"|priceRange|"sameAs":\[\]/) || [])[0]);
        const il = all.find((x) => x["@type"] === "ItemList"); if (il) assert.ok(il.name.length > 20 && il.numberOfItems >= il.itemListElement.length, p + " ItemList adı/sayısı");
        assert.ok(all.some((x) => x["@id"] === "https://www.ilanai.info/#kurum"), p + " kurum şeması yok");
      }
    });

    // ── S8 + S9: paylaşım etiketleri ve iPhone simgesi ──
    await t("S8 paylaşım etiketleri: ilan og:type=product, diğerleri website; twitter:image = og:image; görsel boyutu yalnız varsayılan görselde (1200 × 630)", async () => {
      const og = "https://www.ilanai.info/assets/img/og.png";
      const withPhoto = (await get("/ilan.html?id=EASEO9")).text;      // fotoğrafı u/yok.webp: boyutu bilinmez
      assert.strictEqual(metaOf(withPhoto, 'property="og:type"'), "product");
      assert.strictEqual(metaOf(withPhoto, 'property="og:image"'), "https://www.ilanai.info/u/yok.webp");
      assert.strictEqual(metaOf(withPhoto, 'name="twitter:image"'), "https://www.ilanai.info/u/yok.webp");
      assert.ok(!/og:image:width|og:image:height/.test(withPhoto), "bilinmeyen görsele boyut yazılmış");
      const noPhoto = (await get("/ilan.html?id=EASEO8")).text;
      assert.strictEqual(metaOf(noPhoto, 'property="og:image"'), og); assert.strictEqual(metaOf(noPhoto, 'property="og:image:width"'), "1200"); assert.strictEqual(metaOf(noPhoto, 'property="og:image:height"'), "630");
      for (const p of ["/", "/ilanlar.html", "/antalya", "/magaza.html?u=u_galeri", "/rehber.html", "/eids.html", "/emlak-ofisleri.html", "/ucretsiz-ilan-ver.html", "/ilan-ver.html"]) {
        const h = (await get(p)).text;
        assert.strictEqual(metaOf(h, 'property="og:type"'), "website", p);
        assert.strictEqual(metaOf(h, 'name="twitter:image"'), metaOf(h, 'property="og:image"'), p + " twitter:image");
        assert.strictEqual(metaOf(h, 'property="og:image:width"'), "1200", p); assert.strictEqual(metaOf(h, 'property="og:image:height"'), "630", p);
        for (const tag of ['property="og:type"', 'name="twitter:image"', 'property="og:image:width"', 'property="og:image"']) assert.strictEqual(h.split("<meta " + tag).length - 1, 1, p + " " + tag + " yinelenmiş");
      }
      const png = fs.readFileSync(path.join(ROOT, "assets/img/og.png")); assert.strictEqual(png.readUInt32BE(16), 1200); assert.strictEqual(png.readUInt32BE(20), 630);
    });
    await t("S9 iPhone simgesi: /apple-touch-icon*.png 200 (180 × 180 PNG); bağlantı sunum anında eklenir, repodaki HTML'de yoktur", async () => {
      for (const p of ["/apple-touch-icon.png", "/apple-touch-icon-precomposed.png", "/apple-touch-icon-120x120.png", "/apple-touch-icon-180x180-precomposed.png", "/assets/img/apple-touch-icon.png"]) {
        const r = await fetch(BASE + p); assert.strictEqual(r.status, 200, p); assert.strictEqual(r.headers.get("content-type"), "image/png", p);
        const b = Buffer.from(await r.arrayBuffer());
        assert.strictEqual(b.slice(1, 4).toString(), "PNG", p); assert.strictEqual(b.readUInt32BE(16), 180, p); assert.strictEqual(b.readUInt32BE(20), 180, p);
      }
      assert.strictEqual((await get("/apple-touch-icon.txt")).s, 404); assert.strictEqual((await get("/baska.png")).s, 404);
      for (const p of ["/", "/ilanlar.html", "/ilan.html?id=EASEO1", "/rehber.html", "/antalya"]) assert.strictEqual((await get(p)).text.split('<link rel="apple-touch-icon" href="/assets/img/apple-touch-icon.png">').length - 1, 1, p);
      for (const f of fs.readdirSync(ROOT).filter((x) => x.endsWith(".html"))) assert.ok(!/apple-touch-icon|twitter:image|og:image:width/.test(fs.readFileSync(path.join(ROOT, f), "utf8")), f + ": sunum anında eklenen etiket repoya yazılmış");
    });

    // ── S10: benzer ilanlar ──
    await t("S10 benzer ilanlar: önce aynı tür + aynı il (aynı ilçe başta), sonra aynı tür, sonra aynı il; en yeni ilan başa geçmez; sıra her istekte aynı", async () => {
      const sim = async (id) => { const h = (await get("/ilan.html?id=" + id)).text; return { head: (h.match(/<h2>(Benzer ilanlar|Son eklenen ilanlar)<\/h2>/) || [])[1], ids: [...(h.split(/<h2>(?:Benzer|Son eklenen) ilanlar<\/h2>/)[1] || "").split("</ul>")[0].matchAll(/ilan\.html\?id=(\w+)/g)].map((m) => m[1]) }; };
      const a = await sim("EASEO1");
      assert.strictEqual(a.head, "Benzer ilanlar"); assert.strictEqual(a.ids.length, 6);
      assert.deepStrictEqual(a.ids.slice(0, 3).sort(), ["EASEO2", "EASEO7", "EASEO8"], "aynı ilçedeki satılık daireler başta değil: " + a.ids);
      assert.ok(a.ids.slice(3).every((x) => /^EAINJ/.test(x)), "sonra aynı tür (başka il) gelmeli: " + a.ids);
      assert.ok(!a.ids.includes("EASEO4") && !a.ids.includes("EASEO3"), "araç, daireye benzer sayılmış");
      assert.deepStrictEqual((await sim("EASEO1")).ids, a.ids);
      const car = await sim("EASEO3");      // aynı tür + aynı il (Fiat, Alanya) → aynı tür (Passat, İstanbul) → aynı il (kiralık Clio) → diğer araçlar
      assert.deepStrictEqual(car.ids.slice(0, 3), ["EASEO6", "EASEO5", "EASEO10"], String(car.ids));
      assert.ok(car.ids.indexOf("EASEO4") > 2, "en yeni ilan (Sivas) öne geçmiş");
    });
    await t("sunucu dosyaları dışarı verilmez: /seo-rota.js 404", async () => {
      for (const p of ["/seo-rota.js", "/seo-rota", "/server.js"]) assert.strictEqual((await get(p)).s, 404, p);
    });
  } finally { srv.kill(); try { fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 3 }); } catch (e) { /* temizlik */ } }
  console.log(`\n${passed} geçti, ${failures.length} başarısız`); process.exit(failures.length ? 1 : 0);
})();
