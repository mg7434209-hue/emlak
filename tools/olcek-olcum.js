#!/usr/bin/env node
/**
 * Ölçek ölçümü — "JSON dosyası tasarımı kaç ilana kadar taşır?"   (docs/olcek.md)
 *
 *   node tools/olcek-olcum.js [--sizes=500,2000,10000] [--etiket=once] [--json=cikti.json]
 *
 * KURU ÇALIŞIR: her boyut için GEÇİCİ bir DATA_DIR'e SENTETİK ilan/üye yazar (yalnız dosya yolları, gerçek
 * fotoğraf yok), sunucuyu o klasörle ayrı portta açar, ölçer, kapatır ve klasörü siler. Gerçek veriye dokunmaz,
 * hiçbir sentetik kayıt repoya yazılmaz. Ağ yok (EİDS mock, SMS/e-posta kapalı).
 *
 * Ölçülenler (her boyutta): açılış süresi · bellek (RSS) · GET /api/listings bayt (ham / brotli) ve süre ·
 * ana sayfa ve ilanlar.html ve bir kategori rotasının sunucu üretim süresi · tek saveListings yazımının süresi
 * (yönetici fiyat eylemi: eşzamanlı yazım içerir) ve dosya boyutu · 50 eşzamanlı GET /api/listings süresi.
 * Not: süreler bu makineye aittir; Railway'de mutlak değerler farklı olur, ORANLAR ve büyüme eğrisi anlamlıdır.
 */
"use strict";
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");

const ROOT = path.join(__dirname, "..");
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith("--" + k + "=")); return a ? a.slice(k.length + 3) : d; };
const SIZES = arg("sizes", "500,2000,10000").split(",").map((x) => +x).filter(Boolean);
const LABEL = arg("etiket", "olcum");
const JSON_OUT = arg("json", "");

// ── Sentetik veri (deterministik) ───────────────────────────────────────────
let seed = 12345;
const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const WORDS = "geniş ferah güney cephe masrafsız site içinde otopark asansör merkezi konum deniz manzaralı yeni tadilatlı krediye uygun takas düşünülür doğalgaz kombi çelik kapı ebeveyn banyolu giyinme odası balkon ısı yalıtımı güvenlik kamera çocuk parkı yüzme havuzu spor salonu yürüyüş mesafesi okul market toplu taşıma".split(" ");
const sentence = (n) => Array.from({ length: n }, () => pick(WORDS)).join(" ");
const PLACES = [
  ["Antalya", "Manavgat"], ["Antalya", "Muratpaşa"], ["Antalya", "Alanya"], ["İstanbul", "Kadıköy"], ["İstanbul", "Beylikdüzü"],
  ["İzmir", "Karşıyaka"], ["Ankara", "Çankaya"], ["Muğla", "Bodrum"], ["Bursa", "Nilüfer"],
];
const KINDS = [["daire", "Daire"], ["villa", "Villa"], ["arsa", "Arsa"], ["dukkan", "Dükkan"]];
const iso = (d) => new Date(d).toISOString();

function makeListing(i, users) {
  const [city, district] = PLACES[i % PLACES.length];
  const [kind, kindLabel] = KINDS[i % KINDS.length];
  const id = "EA" + (1000000 + i).toString(36).toUpperCase() + "AB";
  const owner = users[i % users.length];
  const nPhoto = 3 + Math.floor(rnd() * 8);
  const now = Date.now();
  return {
    id, segment: "emlak", category: rnd() < 0.7 ? "satilik" : "kiralik", kind, kindLabel,
    title: (sentence(6) + " " + kindLabel).slice(0, 70), desc: (sentence(60) + ". " + sentence(70) + ".\n\nÖNE ÇIKANLAR\n- " + sentence(5) + "\n- " + sentence(5)).slice(0, 1100),
    city, district, price: 1000000 + Math.floor(rnd() * 9000000), m2: 60 + Math.floor(rnd() * 200), rooms: "3+1", bath: 2,
    age: Math.floor(rnd() * 30), floor: 3, totalFloors: 8, floorPos: "orta", floorLabel: "3. kat", heating: "Doğalgaz (Kombi)",
    features: ["Asansör", "Otopark", "Balkon", "Site İçi", "Güvenlik", "Eşyalı", "Isı Yalıtımı", "Çelik Kapı"].slice(0, 3 + Math.floor(rnd() * 5)),
    photos: Array.from({ length: nPhoto }, (_, k) => "u/" + id + "-" + (k + 1) + "-" + Math.floor(rnd() * 16777216).toString(16).padStart(6, "0") + ".webp"),
    seller: { name: owner.name, type: i % 3 === 0 ? "ofis" : "sahibinden", license: i % 3 === 0 ? "123456" : undefined },
    phone: owner.phone, locality: sentence(2), m2Net: 100, dues: 500, deed: "Kat Mülkiyeti", swap: false, creditOk: true, kitchen: "Açık",
    details: { katNo: "3", binaKat: "8", isitma: "Doğalgaz", banyoSayisi: "2", kullanimDurumu: "Boş", tasinmazNo: String(10000000 + i), aidat: "500", esyali: "Hayır", takasli: "Hayır" },
    status: "active", ownerId: owner.uid, date: iso(now - (i % 90) * 86400000), updated: iso(now - (i % 30) * 86400000),
    priceHistory: [{ price: 5000000, date: iso(now - 40 * 86400000) }, { price: 4800000, date: iso(now - 10 * 86400000) }],
    views: Math.floor(rnd() * 400), favCount: Math.floor(rnd() * 20), featured: false, vitrinHome: false, vitrinTop: false,
    eidsCheck: { state: "ONAYLI", mode: "live", checkedAt: iso(now - 86400000), publishUntil: iso(now + 20 * 86400000), publishUntilSource: "default", ilanNo: id },
    eidsVerifiedAt: iso(now - 86400000), publishUntil: iso(now + 20 * 86400000), eidsLock: ["city", "district"],
  };
}
function makeUser(i) {
  return {
    uid: "U" + (100000 + i).toString(36).toUpperCase() + "AB", name: "Üye Soyad " + i, email: "uye" + i + "@ornek.test",
    phone: { display: "0532 111 22 33", intl: "+905321112233", wa: "905321112233" },
    pass: "scrypt$" + "a".repeat(32) + "$" + "b".repeat(128), role: "user", created: iso(Date.now() - 30 * 86400000),
    consent: { at: iso(Date.now() - 30 * 86400000), v: "2026-12-01" }, userType: i % 4 === 0 ? "emlak_isletmesi" : "bireysel",
    phoneVerified: true, privacy: { hideName: false, hidePhone: i % 5 === 0, showEmail: false, showAvatar: false },
  };
}

// ── HTTP yardımcıları ───────────────────────────────────────────────────────
const agent = new http.Agent({ keepAlive: true, maxSockets: 80 });
function get(port, p, enc, headers) {
  return new Promise((resolve, reject) => {
    const t0 = process.hrtime.bigint();
    const req = http.request({ host: "127.0.0.1", port, path: p, agent, headers: Object.assign({ "Accept-Encoding": enc || "identity" }, headers || {}) }, (res) => {
      let bytes = 0; res.on("data", (c) => { bytes += c.length; });
      res.on("end", () => resolve({ s: res.statusCode, bytes, ms: Number(process.hrtime.bigint() - t0) / 1e6, h: res.headers }));
    });
    req.on("error", reject); req.end();
  });
}
function postJson(port, p, body, headers) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body); const t0 = process.hrtime.bigint();
    const req = http.request({ host: "127.0.0.1", port, path: p, method: "POST", agent, headers: Object.assign({ "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data) }, headers || {}) }, (res) => {
      let txt = ""; res.on("data", (c) => { txt += c; });
      res.on("end", () => { let j = null; try { j = JSON.parse(txt); } catch (e) { /* html */ } resolve({ s: res.statusCode, j, ms: Number(process.hrtime.bigint() - t0) / 1e6 }); });
    });
    req.on("error", reject); req.write(data); req.end();
  });
}
const median = (a) => { const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const rssKB = (pid) => { try { return +/VmRSS:\s+(\d+)/.exec(fs.readFileSync("/proc/" + pid + "/status", "utf8"))[1]; } catch (e) { return 0; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fmtMB = (b) => (b / 1048576).toFixed(2);

async function measure(nListings) {
  const nUsers = nListings <= 500 ? 50 : nListings <= 2000 ? 200 : 1000;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ilanai-olcek-"));
  const users = Array.from({ length: nUsers }, (_, i) => makeUser(i));
  const listings = Array.from({ length: nListings }, (_, i) => makeListing(i, users));
  fs.writeFileSync(path.join(dir, "listings.json"), JSON.stringify(listings, null, 1));
  fs.writeFileSync(path.join(dir, "users.json"), JSON.stringify(users, null, 1));
  fs.mkdirSync(path.join(dir, "uploads"), { recursive: true });
  const port = 4100 + Math.floor(Math.random() * 800);
  const t0 = Date.now();
  const srv = spawn("node", ["server.js"], {
    cwd: ROOT, stdio: ["ignore", "pipe", "pipe"],
    env: Object.assign({}, process.env, { PORT: String(port), DATA_DIR: dir, ADMIN_PASS: "olcek-admin-pass-1", FX_AUTO: "0", EIDS_MODE: "mock", SMS_TEST_ECHO: "1" }),
  });
  let log = ""; srv.stdout.on("data", (d) => { log += d; }); srv.stderr.on("data", (d) => { log += d; });
  const out = { n: nListings, users: nUsers };
  try {
    let ready = false;
    for (let i = 0; i < 400 && !ready; i++) { try { const r = await get(port, "/api/ai/status"); ready = r.s === 200; } catch (e) { /* henüz değil */ } if (!ready) await sleep(50); }
    if (!ready) throw new Error("sunucu açılmadı\n" + log);
    out.startMs = Date.now() - t0;
    await sleep(1500);
    out.rssMB = +(rssKB(srv.pid) / 1024).toFixed(0);

    const raw = []; let rawBytes = 0; let cnt = 0;
    for (let i = 0; i < 5; i++) { const r = await get(port, "/api/listings", "identity"); raw.push(r.ms); rawBytes = r.bytes; }
    const lst = await get(port, "/api/listings", "identity");
    out.listBytes = lst.bytes;
    const br = []; let brBytes = 0;
    for (let i = 0; i < 5; i++) { const r = await get(port, "/api/listings", "br"); br.push(r.ms); brBytes = r.bytes; }
    out.listBrBytes = brBytes;
    out.listMs = +median(raw).toFixed(1); out.listBrMs = +median(br).toFixed(1);
    // aktif ilan sayısı doğrulaması (sentetik veri gerçekten yayında mı?)
    const full = await new Promise((resolve) => http.get({ host: "127.0.0.1", port, path: "/api/listings", agent }, (res) => { let t = ""; res.on("data", (c) => { t += c; }); res.on("end", () => resolve(t)); }));
    cnt = JSON.parse(full).listings.length; out.active = cnt;
    // 304 (aynı ETag ile)
    const etag = (await get(port, "/api/listings", "br")).h.etag;
    if (etag) { const r = await get(port, "/api/listings", "br", { "If-None-Match": etag }); out.list304Ms = +r.ms.toFixed(1); out.list304 = r.s; } else { out.list304 = "ETag yok"; }

    for (const [k, p] of [["home", "/"], ["ilanlar", "/ilanlar.html"], ["kategori", "/antalya-satilik-daire"]]) {
      await get(port, p, "identity");
      const ts = []; let b = 0, st = 0;
      for (let i = 0; i < 5; i++) { const r = await get(port, p, "identity"); ts.push(r.ms); b = r.bytes; st = r.s; }
      out[k + "Ms"] = +median(ts).toFixed(1); out[k + "Bytes"] = b; out[k + "S"] = st;
    }

    // tek yazım: yönetici fiyat eylemi (saveListings eşzamanlı)
    const tok = (await postJson(port, "/api/login", { pass: "olcek-admin-pass-1" })).j.token;
    const w = [];
    for (let i = 0; i < 5; i++) {
      const r = await postJson(port, "/api/admin/action", { id: listings[i].id, action: "price", value: 4000000 + i }, { "X-Admin-Token": tok });
      if (r.s !== 200) throw new Error("fiyat eylemi " + r.s);
      w.push(r.ms);
    }
    out.writeMs = +median(w).toFixed(1);
    out.fileBytes = fs.statSync(path.join(dir, "listings.json")).size;

    // 50 eşzamanlı
    const t1 = process.hrtime.bigint();
    const rs = await Promise.all(Array.from({ length: 50 }, () => get(port, "/api/listings", "br")));
    out.conc50Ms = +(Number(process.hrtime.bigint() - t1) / 1e6).toFixed(0);
    out.conc50MaxMs = +Math.max(...rs.map((r) => r.ms)).toFixed(0);
    out.rssAfterMB = +(rssKB(srv.pid) / 1024).toFixed(0);
  } finally {
    try { srv.kill(); } catch (e) { /* kapalı */ }
    await sleep(200);
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* temizlik */ }
  }
  return out;
}

(async () => {
  const results = [];
  for (const n of SIZES) { process.stderr.write("ölçülüyor: " + n + " ilan…\n"); results.push(await measure(n)); }
  if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify({ label: LABEL, node: process.version, results }, null, 1));
  const rows = [
    ["Aktif ilan / üye", (r) => r.active + " / " + r.users],
    ["Açılış süresi (ms)", (r) => r.startMs],
    ["Bellek RSS açılış / 50 istekten sonra (MB)", (r) => r.rssMB + " / " + r.rssAfterMB],
    ["GET /api/listings ham (MB)", (r) => fmtMB(r.listBytes)],
    ["GET /api/listings brotli (MB)", (r) => fmtMB(r.listBrBytes)],
    ["GET /api/listings süre, ham / brotli (ms, ortanca)", (r) => r.listMs + " / " + r.listBrMs],
    ["Aynı ETag ile yeniden istek (ms)", (r) => r.list304 === 304 ? "304 · " + r.list304Ms : r.list304],
    ["Ana sayfa üretimi (ms) · boyut (KB)", (r) => r.homeMs + " · " + Math.round(r.homeBytes / 1024)],
    ["ilanlar.html üretimi (ms) · boyut (KB)", (r) => r.ilanlarMs + " · " + Math.round(r.ilanlarBytes / 1024)],
    ["Kategori rotası üretimi (ms) · boyut (KB)", (r) => r.kategoriMs + " · " + Math.round(r.kategoriBytes / 1024) + " (" + r.kategoriS + ")"],
    ["Tek yazım (saveListings) süresi (ms)", (r) => r.writeMs],
    ["listings.json dosya boyutu (MB)", (r) => fmtMB(r.fileBytes)],
    ["50 eşzamanlı GET /api/listings, toplam / en yavaş (ms)", (r) => r.conc50Ms + " / " + r.conc50MaxMs],
  ];
  console.log("\n### " + LABEL + " (Node " + process.version + ", " + os.cpus().length + " çekirdek)\n");
  console.log("| Ölçüm | " + results.map((r) => r.n + " ilan").join(" | ") + " |");
  console.log("|---|" + results.map(() => "---:").join("|") + "|");
  rows.forEach(([name, f]) => console.log("| " + name + " | " + results.map(f).join(" | ") + " |"));
})().catch((e) => { console.error(e); process.exit(1); });
