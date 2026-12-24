/**
 * EİDS Taşınmaz API V2.3 — istemci + servis testleri:  node tests/eids.test.js  (npm test içinde)
 * Canlı EİDS'e (ws.gtb.gov.tr) HİÇ istek atılmaz: Live istemci yerel bir saplama (stub) sunucuya bağlanır.
 */
"use strict";
const assert = require("assert");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const C = require("../eids/client.js");
const S = require("../eids/service.js");

let passed = 0; const failures = [];
async function t(name, fn) { try { await fn(); passed++; console.log("  ✓ " + name); } catch (e) { failures.push(name); console.log("  ✗ " + name + "\n      " + (e && e.stack ? e.stack.split("\n").slice(0, 3).join("\n      ") : e)); } }
const UID = "11111111-2222-4333-8444-555555555555", FIRMA = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee", VKN = "1234567890";
const tick = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };
const silent = { warn() {}, error() {}, log() {} };

// ── sahte zaman + zamanlayıcı ──
function clock() {
  let nowMs = Date.parse("2026-11-20T10:00:00Z"); const q = [];
  return {
    now: () => nowMs, q,
    setTimer: (fn, ms) => { const h = { fn, at: nowMs + ms }; q.push(h); return h; },
    clearTimer: (h) => { const i = q.indexOf(h); if (i >= 0) q.splice(i, 1); },
    async advance(ms) { nowMs += ms; for (;;) { const due = q.filter((h) => h.at <= nowMs).sort((a, b) => a.at - b.at)[0]; if (!due) break; q.splice(q.indexOf(due), 1); due.fn(); await tick(); } },
    next: () => (q.length ? Math.max(0, Math.min(...q.map((h) => h.at)) - nowMs) : null),
  };
}
function world(over) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "eids-test-"));
  const ck = clock(); const notes = [];
  const user = { uid: "U1", eidsKullaniciKodu: UID };
  const listing = { id: "EA1", segment: "emlak", status: "pending", ownerId: "U1", details: { tasinmazNo: "9990000" } };
  const client = (over && over.client) || new C.MockEidsClient({ now: ck.now });
  const svc = S.create({ dataDir: dir, client, now: ck.now, setTimer: ck.setTimer, clearTimer: ck.clearTimer, log: silent, getListing: (id) => (id === listing.id ? listing : null), getUser: (id) => (id === "U1" ? user : null), saveListings() {}, notify: (uid, n) => notes.push(Object.assign({ uid }, n)), config: (over && over.config) || {} });
  return { dir, ck, notes, user, listing, client, svc, audit: () => (fs.existsSync(path.join(dir, "eids-audit.jsonl")) ? fs.readFileSync(path.join(dir, "eids-audit.jsonl"), "utf8") : ""), jobsFile: () => (fs.existsSync(path.join(dir, "eids-jobs.json")) ? fs.readFileSync(path.join(dir, "eids-jobs.json"), "utf8") : "{}") };
}
const withId = (w, id) => { w.listing.details.tasinmazNo = String(id); };

(async () => {
  console.log("EİDS V2.3 testleri");

  await t("istek gövdesi: vergiNo gerçek kişide null (boş string ASLA), yabancı uyruklu yalnız true ise, tasinmazId sayı", () => {
    const b = C.buildBody({ kullaniciKodu: UID, vergiNo: "", tasinmazId: "103555719", ilanNo: "" }, FIRMA);
    assert.strictEqual(b.vergiNo, null); assert.strictEqual(b.ilanNo, null); assert.strictEqual(b.tasinmazId, 103555719);
    assert.ok(!("yabanciUyrukluDogrulama" in b), "false/boşken gönderilmemeli");
    assert.ok(!("yabanciUyrukluDogrulama" in C.buildBody({ kullaniciKodu: UID, tasinmazId: 5, yabanciUyrukluDogrulama: false }, FIRMA)));
    assert.strictEqual(C.buildBody({ kullaniciKodu: UID, tasinmazId: 5, yabanciUyrukluDogrulama: true, vergiNo: VKN, ilanNo: "EA9" }, FIRMA).yabanciUyrukluDogrulama, true);
    assert.strictEqual(JSON.parse(JSON.stringify(b)).vergiNo, null);
    for (const bad of [{ tasinmazId: 0 }, { tasinmazId: -3 }, { tasinmazId: 1.5 }, { tasinmazId: "abc" }, { tasinmazId: 5, vergiNo: "123" }, { tasinmazId: 5, kullaniciKodu: "x" }]) {
      assert.throws(() => C.buildBody(Object.assign({ kullaniciKodu: UID }, bad), FIRMA), C.EidsInputError);
    }
    assert.throws(() => C.buildBody({ kullaniciKodu: UID, tasinmazId: 5 }, "yok"), C.EidsInputError);
  });

  await t("hata kodu ayrıştırma: yalnız 'ERR-' ile BAŞLAYAN öğe; metne/sıraya bağlı değil", () => {
    assert.deepStrictEqual(C.extractCodes(["Bir şey oldu", "ERR-004: doğrulanamadı"]), ["ERR-004"]);
    assert.deepStrictEqual(C.extractCodes(["ERR-002", "metin içinde ERR-004 geçiyor"]), ["ERR-002"]);
    assert.deepStrictEqual(C.extractCodes([{ code: "ERR-100" }, { kod: "err-001" }, 5, null]), ["ERR-100", "ERR-001"]);
    assert.deepStrictEqual(C.extractCodes(null), []);
    assert.deepStrictEqual(C.extractCodes("ERR-101 yok"), ["ERR-101"]);
  });

  await t("yanıt sınıflandırma tablosu (V2.3)", () => {
    const e = (st, code) => ({ httpStatus: st, body: { statusCode: st, errors: [code] } });
    const row = (raw, outcome, retry, extra) => { const r = C.classify(raw); assert.strictEqual(r.outcome, outcome, JSON.stringify(raw)); assert.strictEqual(r.retry, retry, outcome); if (extra) Object.keys(extra).forEach((k) => assert.strictEqual(!!r[k], extra[k], k + " @ " + outcome)); return r; };
    const ok = row({ httpStatus: 200, body: { statusCode: 200, data: { il: "A", ilce: null, mahalle: null, ada: 5, parsel: null, ilanSuresi: null } } }, "OK", "none");
    assert.strictEqual(ok.data.ada, "5"); assert.strictEqual(ok.data.ilce, null);
    row({ httpStatus: 200, body: { statusCode: 200, data: null } }, "UNKNOWN", "none", { alarm: true });
    row({ httpStatus: 200, body: { statusCode: 400, data: { il: "A" } } }, "UNKNOWN", "none");
    row(e(400, "ERR-004: x"), "REJECTED", "none", { notifyUser: true, alarm: false });
    const m4 = C.classify(e(400, "ERR-004")).userMessage;
    assert.ok(m4.startsWith("Bu taşınmaz için ilan yetkiniz bulunamadı") && m4.includes("ERR-004") && /malik/i.test(m4), m4);
    row(e(400, "ERR-002"), "REAUTH", "none", { notifyUser: true });
    row(e(400, "ERR-100"), "FIELD_ERROR", "none", { notifyUser: true });
    row(e(400, "ERR-001"), "ADMIN_ALARM", "none", { notifyUser: false, alarm: true });
    row(e(404, "ERR-101"), "ADMIN_ALARM", "none", { notifyUser: true, alarm: true });
    // 401/403/404: yöneticiye alarm + kullanıcıya yalnız GENEL mesaj (ayrıntı sızmaz)
    for (const st of [401, 403, 404]) { const g = row({ httpStatus: st, body: null }, "ADMIN_ALARM", "none", { notifyUser: true, alarm: true }); assert.strictEqual(g.userMessage, C.GENERIC_MESSAGE); assert.ok(!/401|403|404|şifre|IP/i.test(g.userMessage)); }
    row({ httpStatus: 500, body: null }, "TRANSIENT", "backoff");
    row({ httpStatus: 504, body: null }, "UNCERTAIN", "uncertain");
    row({ httpStatus: 200, body: { errors: ["ERR-TIMEOUT"] } }, "UNCERTAIN", "uncertain");
    row({ networkError: "TIMEOUT" }, "UNCERTAIN", "uncertain");
    row({ networkError: "UNREACHABLE" }, "TRANSIENT", "backoff");
    // eski kodlar artık özel dal DEĞİL: bilinmeyen → yönetici alarmı, tekrar yok
    for (const old of ["TB-1001", "ERR-003", "VKN uyuşmazlığı"]) { const r = C.classify(e(400, old)); assert.ok(r.outcome === "UNKNOWN" && !r.notifyUser && r.retry === "none", old); }
    assert.strictEqual(C.classify(e(400, "ERR-003")).outcome, "UNKNOWN");
    { const r = C.classify({ httpStatus: 415, body: null }); assert.strictEqual(r.outcome, "ADMIN_ALARM"); assert.strictEqual(r.code, "HTTP-415"); assert.ok(/Content-Type/.test(r.alarm)); }
  });

  await t("ilanSuresi → publish_until: null/çözülemez = platform varsayılanı, ISO tarih ve ISO süre desteklenir", () => {
    const now = Date.parse("2026-11-20T10:00:00Z");
    assert.deepStrictEqual([C.resolvePublishUntil(null, now, 30).source, C.resolvePublishUntil(null, now, 30).date.toISOString()], ["default", "2026-12-20T10:00:00.000Z"]);
    assert.strictEqual(C.resolvePublishUntil("saçma", now, 30).source, "default");
    assert.strictEqual(C.resolvePublishUntil("2027-01-15T00:00:00Z", now, 30).date.toISOString(), "2027-01-15T00:00:00.000Z");
    assert.strictEqual(C.resolvePublishUntil("P45D", now, 30).date.toISOString(), "2027-01-04T10:00:00.000Z");
    // saat dilimi yazılmamış tarih Türkiye saatidir (UTC+3): ilan izinli süreden 3 saat fazla yayında kalmaz
    assert.strictEqual(C.resolvePublishUntil("2027-01-15T00:00:00", now, 30).date.toISOString(), "2027-01-14T21:00:00.000Z");
    assert.strictEqual(C.resolvePublishUntil("2027-01-15", now, 30).date.toISOString(), "2027-01-14T21:00:00.000Z");
    assert.strictEqual(C.resolvePublishUntil("2027-01-15T12:00:00+03:00", now, 30).date.toISOString(), "2027-01-15T09:00:00.000Z");
    assert.strictEqual(C.resolvePublishUntil("P1M", now, 30).date.toISOString(), "2026-12-20T10:00:00.000Z");
  });

  await t("fabrika: varsayılan MOCK; canlı yalnız EIDS_MODE=live + tüm kimlik bilgileri", () => {
    assert.strictEqual(C.createClient({}).mode, "mock");
    assert.strictEqual(C.createClient({ EIDS_MODE: "mock" }).mode, "mock");
    assert.strictEqual(C.createClient({ EIDS_MODE: "bilinmeyen" }).mode, "mock");
    assert.throws(() => C.createClient({ EIDS_MODE: "live" }), C.EidsInputError);
    assert.throws(() => C.createClient({ EIDS_MODE: "live", EIDS_FIRMA_KODU: FIRMA, EIDS_BASIC_USER: "u" }), C.EidsInputError);
    const live = C.createClient({ EIDS_MODE: "live", EIDS_FIRMA_KODU: FIRMA, EIDS_BASIC_USER: "u", EIDS_BASIC_PASS: "p" });
    assert.strictEqual(live.mode, "live"); assert.strictEqual(live.baseUrl, "https://ws.gtb.gov.tr:8443/EidsTasinmazAPI"); assert.strictEqual(live.timeoutMs, 300000);
  });

  // ── Live istemci: YEREL saplama sunucu ──
  const seen = [];
  const stub = http.createServer((req, res) => {
    let raw = ""; req.on("data", (c) => (raw += c));
    req.on("end", () => {
      let body = null; try { body = JSON.parse(raw); } catch (e) { /* */ }
      seen.push({ method: req.method, url: req.url, headers: req.headers, body });
      const id = body && body.tasinmazId;
      const send = (st, obj) => { res.writeHead(st, { "Content-Type": "application/json" }); res.end(obj == null ? "" : JSON.stringify(obj)); };
      if (id === 201) return send(200, { statusCode: 200, data: { il: "Antalya", ilce: "Manavgat", mahalle: "X", ada: "1", parsel: "2", ilanSuresi: "2027-02-01T00:00:00Z" } });
      if (id === 202) return send(500, null);
      if (id === 203) return send(504, null);
      if (id === 204) return send(401, null);
      if (id === 205) return send(400, { statusCode: 400, errors: ["ERR-004: doğrulanamadı"] });
      if (id === 206) return; // asılı kalır → istemci zaman aşımı
      send(200, { statusCode: 200, data: {} });
    });
  });
  await new Promise((r) => stub.listen(0, "127.0.0.1", r));
  const base = "http://127.0.0.1:" + stub.address().port + "/EidsTasinmazAPI";
  const mkLive = (o) => new C.LiveEidsClient(Object.assign({ baseUrl: base, firmaKod: FIRMA, username: "kullanici", password: "parola", timeoutMs: 400 }, o || {}));
  const call = (live, tid, extra) => live.check(Object.assign({ kullaniciKodu: UID, tasinmazId: tid, ilanNo: "EA1" }, extra || {}));

  await t("Bağlantı testi (canlı mod, yerel saplama): 415 → biçim hatası; kodsuz 'Kullanıcı Kodu hatalıdır' ve ERR-002 → bağlantı tamam", async () => {
    let reply = null;
    const s2 = http.createServer((req, res) => { req.on("data", () => {}); req.on("end", () => { res.writeHead(reply[0], { "Content-Type": "application/json" }); res.end(reply[1] == null ? "" : JSON.stringify(reply[1])); }); });
    await new Promise((r) => s2.listen(0, "127.0.0.1", r));
    const D = C.createDiagnostics({ EIDS_MODE: "live", EIDS_FIRMA_KODU: FIRMA, EIDS_API_USER: "u", EIDS_API_PASS: "p", EIDS_API_URL: "http://127.0.0.1:" + s2.address().port + "/EidsTasinmazAPI" });
    try {
      reply = [415, null]; let r = await D.connTest(); assert.strictEqual(r.result, "other"); assert.ok(/415/.test(r.label));
      reply = [400, { data: null, statusCode: 400, errors: [" Kullanıcı Kodu hatalıdır."] }]; r = await D.connTest(); assert.strictEqual(r.result, "ok");
      reply = [400, { data: null, statusCode: 400, errors: ["ERR-002"] }]; r = await D.connTest(); assert.strictEqual(r.result, "ok");
      reply = [401, null]; r = await D.connTest(); assert.strictEqual(r.result, "auth");
      reply = [400, { data: null, statusCode: 400, errors: [" Firma Kodu hatalıdır."] }]; r = await D.connTest(); assert.strictEqual(r.result, "other");
    } finally { s2.close(); }
  });

  await t("Live: POST, Content-Type application/json (charset eki yok), Basic Auth, JSON gövde V2.3 alanları (vergiNo null)", async () => {
    seen.length = 0;
    const r = await call(mkLive(), 201);
    assert.strictEqual(r.outcome, "OK"); assert.strictEqual(r.data.ilanSuresi, "2027-02-01T00:00:00Z");
    const q = seen[0];
    assert.strictEqual(q.method, "POST"); assert.strictEqual(q.url, "/EidsTasinmazAPI");
    assert.strictEqual(q.headers["content-type"], "application/json");
    assert.strictEqual(q.headers.authorization, "Basic " + Buffer.from("kullanici:parola").toString("base64"));
    assert.deepStrictEqual(q.body, { firmaKod: FIRMA, kullaniciKodu: UID, vergiNo: null, tasinmazId: 201, ilanNo: "EA1" });
    seen.length = 0;
    await call(mkLive(), 201, { vergiNo: VKN, yabanciUyrukluDogrulama: true });
    assert.strictEqual(seen[0].body.vergiNo, VKN); assert.strictEqual(seen[0].body.yabanciUyrukluDogrulama, true);
  });

  await t("Live: 500 → TRANSIENT, 504 → UNCERTAIN, 401 → yönetici alarmı, ERR-004 → REDDEDILDI", async () => {
    const live = mkLive();
    assert.strictEqual((await call(live, 202)).outcome, "TRANSIENT");
    assert.strictEqual((await call(live, 203)).outcome, "UNCERTAIN");
    const a = await call(live, 204); assert.ok(a.outcome === "ADMIN_ALARM" && a.alarm && a.userMessage === C.GENERIC_MESSAGE);
    assert.strictEqual((await call(live, 205)).outcome, "REJECTED");
  });

  await t("Live: yanıt gelmezse zaman aşımı → sonuç BELİRSİZ; bağlantı reddi → geçici; geçersiz girdi ağa HİÇ çıkmaz", async () => {
    const r = await call(mkLive({ timeoutMs: 250 }), 206);
    assert.ok(r.outcome === "UNCERTAIN" && r.code === "ERR-TIMEOUT", JSON.stringify(r));
    const dead = http.createServer(); await new Promise((x) => dead.listen(0, "127.0.0.1", x)); const port = dead.address().port; await new Promise((x) => dead.close(x));
    assert.strictEqual((await call(mkLive({ baseUrl: "http://127.0.0.1:" + port + "/x" }), 201)).outcome, "TRANSIENT");
    const before = seen.length;
    await assert.rejects(() => mkLive().check({ kullaniciKodu: "x", tasinmazId: 5 }), C.EidsInputError);
    await assert.rejects(() => mkLive().check({ kullaniciKodu: UID, tasinmazId: 0 }), C.EidsInputError);
    assert.strictEqual(seen.length, before, "geçersiz girdi saplamaya ulaştı");
  });

  // ── Servis ──
  await t("servis: sorgu kullanıcı isteğini BLOKLAMAZ (anında EIDS_BEKLIYOR), sonuç arka planda gelir; ilan ASLA yayına alınmaz", async () => {
    const w = world(); withId(w, 9990001);
    const r = w.svc.submit("EA1", { vergiNo: VKN });
    assert.strictEqual(r.state, "EIDS_BEKLIYOR"); assert.strictEqual(w.client.requests.length, 0, "submit içinde istemci çağrıldı");
    assert.strictEqual(w.listing.eidsCheck.state, "EIDS_BEKLIYOR");
    await w.ck.advance(0);
    assert.strictEqual(w.client.requests.length, 1);
    assert.strictEqual(w.listing.eidsCheck.state, "ONAYLI");
    assert.strictEqual(w.listing.status, "pending", "EİDS modülü ilanı kendi başına yayına aldı (karar onApproved kancasında olmalı)");
    // mock 45 gün döndürür; platform süresi 30 gün → publish_until = min(platform, ilanSuresi) = platform
    assert.strictEqual(w.listing.eidsCheck.publishUntil, new Date(w.ck.now() + 30 * 86400000).toISOString());
    assert.strictEqual(w.listing.eidsCheck.publishUntilSource, "default");
    assert.strictEqual(w.notes.length, 1); assert.strictEqual(w.notes[0].type, "eids_onay");
    assert.ok(!w.svc._jobs()["EA1"], "iş kaydı (VKN) silinmedi");
    assert.ok(!w.jobsFile().includes(VKN), "VKN diskte kaldı");
  });

  await t("servis: ilanSuresi null → publish_until platform varsayılanı (config.eids.defaultListingDays)", async () => {
    const w = world({ config: { defaultListingDays: 10 } }); withId(w, 9990000);
    w.svc.submit("EA1", {}); await w.ck.advance(0);
    assert.strictEqual(w.listing.eidsCheck.publishUntilSource, "default");
    assert.strictEqual(w.listing.eidsCheck.publishUntil, new Date(w.ck.now() + 10 * 86400000).toISOString());
  });

  await t("servis: publish_until = min(platform süresi, EİDS ilanSuresi); onApproved kancası veriyi alır ve yayın kararını verir", async () => {
    const got = [];
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "eids-test-")); const ck = clock(); const notes = [];
    const listing = { id: "EA1", segment: "emlak", status: "pending", ownerId: "U1", details: { tasinmazNo: "9990013" } };
    const client = new C.MockEidsClient({ scenarios: { 9990013: "ok-kisa" }, now: ck.now });
    const svc = S.create({ dataDir: dir, client, now: ck.now, setTimer: ck.setTimer, clearTimer: ck.clearTimer, log: silent, getListing: () => listing, getUser: () => ({ uid: "U1", eidsKullaniciKodu: UID }), saveListings() {}, notify: (uid, x) => notes.push(x),
      onApproved: (l, data, api) => { got.push([api, data.ilce]); l.status = "active"; return true; } });
    svc.submit("EA1", {}); await ck.advance(0);
    assert.deepStrictEqual(got, [["tasinmaz", "Manavgat"]]);
    assert.strictEqual(listing.status, "active");
    assert.strictEqual(listing.eidsCheck.publishUntilSource, "eids");
    assert.ok(Date.parse(listing.eidsCheck.publishUntil) < ck.now() + 30 * 86400000, "EİDS süresi platform süresinden kısayken o geçerli olmalı");
    assert.strictEqual(notes[0].title, "İlanınız yayında");
  });

  await t("servis: yayındaki ilanın yenilemesinde ERR-004 gelirse ilan yayından kalkar (rejected), silinmez", async () => {
    const w = world(); withId(w, 9990004); w.listing.status = "active";
    w.svc.submit("EA1", {}); assert.strictEqual(w.listing.status, "active", "sorgu sürerken yayında kalmalı");
    await w.ck.advance(0);
    assert.strictEqual(w.listing.status, "rejected"); assert.strictEqual(w.listing.eidsCheck.state, "REDDEDILDI");
  });

  await t("servis (araç): plaka ile sorgu, kilitlenecek alanlar onApproved'a gider; ERR-200 → e-Devlet'e geri (onReauth); kategori dışı ilan reddedilir", async () => {
    const calls = []; const re = [];
    const arac = { mode: "mock", check: async (inp) => { calls.push(inp); return inp.plakaNo === "07REAUTH1" ? { outcome: "REAUTH", code: "ERR-200", httpStatus: 400, userMessage: "Kullanıcı kodu hatalı (ERR-200)." } : { outcome: "OK", code: "OK", httpStatus: 200, data: { markaAdi: "TOYOTA", ticariAdi: "COROLLA", modelYili: 2020, ilanSuresi: null } }; } };
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "eids-test-")); const ck = clock(); const got = [];
    const car = { id: "EV1", segment: "vasita", status: "pending", ownerId: "U1", details: { plaka: "07 abc 123" } };
    const other = { id: "ED1", segment: "diger", status: "pending", ownerId: "U1", details: {} };
    const svc = S.create({ dataDir: dir, client: new C.MockEidsClient(), aracClient: arac, now: ck.now, setTimer: ck.setTimer, clearTimer: ck.clearTimer, log: silent,
      getListing: (id) => ({ EV1: car, ED1: other })[id] || null, getUser: () => ({ uid: "U1", eidsKullaniciKodu: UID }), saveListings() {}, notify() {},
      onApproved: (l, data, api) => { got.push([api, data.markaAdi, data.modelYili]); return false; }, onReauth: (uid) => re.push(uid) });
    assert.strictEqual(svc.submit("EV1", { vergiNo: VKN }).state, "EIDS_BEKLIYOR"); await ck.advance(0);
    assert.deepStrictEqual(calls[0], { kullaniciKodu: UID, vergiNo: VKN, plakaNo: "07ABC123", ilanNo: "EV1" });
    assert.deepStrictEqual(got, [["arac", "TOYOTA", 2020]]);
    assert.strictEqual(car.eidsCheck.state, "ONAYLI"); assert.deepStrictEqual(car.eidsCheck.result, { markaAdi: "TOYOTA", ticariAdi: "COROLLA", modelYili: 2020 });
    const log = fs.readFileSync(path.join(dir, "eids-audit.jsonl"), "utf8");
    assert.ok(log.includes('"plaka":"07ABC123"') && log.includes('"api":"arac"') && !log.includes(VKN) && !log.includes(UID));
    car.details.plaka = "07 REAUTH 1"; svc.submit("EV1", {}); await ck.advance(0);
    assert.strictEqual(car.eidsCheck.state, "KULLANICI_KODU_GEREKLI"); assert.deepStrictEqual(re, ["U1"]);
    car.details.plaka = ""; assert.strictEqual(svc.submit("EV1", {}).state, "HATALI_ALAN");
    assert.strictEqual(svc.submit("ED1", {}).ok, false);
  });

  await t("servis: ERR-004 → REDDEDILDI (ilan 'rejected', silinmez, mesaj V2.3), tekrar YOK", async () => {
    const w = world(); withId(w, 9990004);
    w.svc.submit("EA1", {}); await w.ck.advance(0);
    assert.strictEqual(w.listing.eidsCheck.state, "REDDEDILDI"); assert.strictEqual(w.listing.status, "rejected");
    assert.ok(w.listing.eidsCheck.message.startsWith("Bu taşınmaz için ilan yetkiniz bulunamadı"));
    assert.strictEqual(w.notes[0].text, w.listing.eidsCheck.message);
    assert.strictEqual(w.ck.q.length, 0); await w.ck.advance(3600000); assert.strictEqual(w.client.requests.length, 1);
  });

  await t("servis: ERR-002 → kullanıcı e-Devlet'e yönlendirilir; ERR-100 → alan hatası bildirimi; ikisinde tekrar YOK", async () => {
    const a = world(); withId(a, 9990002); a.svc.submit("EA1", {}); await a.ck.advance(0);
    assert.strictEqual(a.listing.eidsCheck.state, "KULLANICI_KODU_GEREKLI"); assert.ok(a.listing.eidsCheck.reauth); assert.strictEqual(a.notes[0].type, "eids_reauth");
    const b = world(); withId(b, 9990009); b.svc.submit("EA1", {}); await b.ck.advance(0);
    assert.strictEqual(b.listing.eidsCheck.state, "HATALI_ALAN"); assert.strictEqual(b.notes[0].type, "eids_alan");
    await a.ck.advance(7200000); await b.ck.advance(7200000);
    assert.strictEqual(a.client.requests.length + b.client.requests.length, 2);
  });

  await t("servis: 401/403, ERR-001, ERR-101/404 → admin'e alarm, kullanıcıya en fazla GENEL mesaj, tekrar YOK, ilan EIDS_BEKLIYOR'da bekler", async () => {
    for (const id of [9990007, 9990010, 9990008]) {
      const w = world(); withId(w, id); w.svc.submit("EA1", { vergiNo: VKN }); await w.ck.advance(0);
      assert.strictEqual(w.listing.eidsCheck.state, "EIDS_BEKLIYOR", String(id)); assert.strictEqual(w.listing.eidsCheck.hold, "admin");
      // 401 ve ERR-101: genel mesaj; ERR-001 (firma kodu): kullanıcıya hiç bildirim yok
      assert.strictEqual(w.notes.length, id === 9990010 ? 0 : 1, "bildirim sayısı: " + id);
      if (w.notes.length) assert.ok(w.notes[0].type === "eids_bekle" && !/401|ERR-|şifre|IP|firma/i.test(w.notes[0].text), w.notes[0].text);
      assert.ok(w.audit().includes('"type":"alarm"'));
      const al = w.svc.status().alarms[0];     // alarm kaydı destek için bağlamı taşır (maskeli)
      assert.ok(al.tasinmazId === id && al.kullaniciKodu === "11111111…5555" && al.ilanNo === "EA1", JSON.stringify(al));
      assert.ok(!JSON.stringify(al).includes(UID) && !JSON.stringify(al).includes(VKN));
      await w.ck.advance(86400000); assert.strictEqual(w.client.requests.length, 1, "otomatik tekrar var: " + id);
      assert.strictEqual(w.svc.status().held.length, 1);
    }
  });

  await t("servis: 500 → artan aralıkla (60 sn, 180 sn) en çok 3 tekrar; sonra başarı", async () => {
    const w = world(); withId(w, 9990005); w.svc.submit("EA1", {}); await w.ck.advance(0);
    assert.strictEqual(w.listing.eidsCheck.state, "EIDS_BEKLIYOR"); assert.strictEqual(w.ck.next(), 60000);
    await w.ck.advance(60000); assert.strictEqual(w.ck.next(), 180000);
    await w.ck.advance(180000); assert.strictEqual(w.listing.eidsCheck.state, "ONAYLI"); assert.strictEqual(w.client.requests.length, 3);
  });

  await t("servis: sürekli 500 → 1 ilk + 3 tekrar sonra durur, admin alarmı", async () => {
    const w = world(); withId(w, 9990012); w.svc.submit("EA1", {}); await w.ck.advance(0);
    await w.ck.advance(60000); await w.ck.advance(180000); await w.ck.advance(420000);
    assert.strictEqual(w.client.requests.length, 4); assert.strictEqual(w.listing.eidsCheck.hold, "admin");
    await w.ck.advance(86400000); assert.strictEqual(w.client.requests.length, 4);
  });

  await t("servis: 504/zaman aşımı → sonuç BELİRSİZ; 3., 7., 15. dakikada en çok 3 tekrar", async () => {
    const w = world(); withId(w, 9990011); w.svc.submit("EA1", {}); await w.ck.advance(0);
    assert.strictEqual(w.ck.next(), 3 * 60000);
    await w.ck.advance(3 * 60000); assert.strictEqual(w.ck.next(), 4 * 60000);          // 7. dakika
    await w.ck.advance(4 * 60000); assert.strictEqual(w.ck.next(), 8 * 60000);          // 15. dakika
    await w.ck.advance(8 * 60000);
    assert.strictEqual(w.client.requests.length, 4); assert.strictEqual(w.listing.eidsCheck.hold, "admin");
    await w.ck.advance(86400000); assert.strictEqual(w.client.requests.length, 4);
  });

  await t("servis: 504 sonrası tekrarda başarı gelirse ONAYLI", async () => {
    const w = world(); withId(w, 9990006); w.svc.submit("EA1", {}); await w.ck.advance(0);
    assert.strictEqual(w.listing.eidsCheck.lastOutcome, "UNCERTAIN");
    await w.ck.advance(3 * 60000); assert.strictEqual(w.listing.eidsCheck.state, "ONAYLI");
  });

  await t("servis: belirsiz sonuçta ÖNCE kendi audit kaydına bakar; aynı ilanNo için başarılı kayıt varsa istemciyi çağırmaz", async () => {
    const w = world(); withId(w, 9990011); w.svc.submit("EA1", {}); await w.ck.advance(0);
    assert.strictEqual(w.client.requests.length, 1);
    fs.appendFileSync(path.join(w.dir, "eids-audit.jsonl"), JSON.stringify({ at: "2026-11-20T10:01:00Z", type: "check", ilanNo: "EA1", tasinmazId: 9990011, outcome: "OK", data: { il: "Antalya", ilce: "Manavgat", mahalle: null, ada: "1", parsel: "2", ilanSuresi: null } }) + "\n");
    await w.ck.advance(3 * 60000);
    assert.strictEqual(w.client.requests.length, 1, "audit'te başarı varken istemci tekrar çağrıldı");
    assert.strictEqual(w.listing.eidsCheck.state, "ONAYLI"); assert.strictEqual(w.listing.eidsCheck.result.ilce, "Manavgat");
  });

  await t("servis: kullaniciKodu yoksa istemci çağrılmaz → e-Devlet doğrulaması istenir; taşınmaz dışı ilan reddedilir; geçersiz tasinmazId alan hatası", async () => {
    const w = world(); w.user.eidsKullaniciKodu = null; withId(w, 9990000);
    assert.strictEqual(w.svc.submit("EA1", {}).state, "KULLANICI_KODU_GEREKLI"); assert.strictEqual(w.client.requests.length, 0); assert.strictEqual(w.notes.length, 1);
    const v = world(); v.listing.segment = "vasita"; assert.strictEqual(v.svc.submit("EA1", {}).ok, false);
    const x = world(); x.listing.details.tasinmazNo = "•••••719"; const rx = x.svc.submit("EA1", {});
    assert.ok(!rx.ok && rx.state === "HATALI_ALAN");
    assert.strictEqual(world().svc.submit("YOK", {}).ok, false);
  });

  await t("servis: ilan formundaki 'malik yabancı uyruklu' = Evet → yabanciUyrukluDogrulama true; Hayır/boş → gönderilmez", async () => {
    const a = world(); withId(a, 9990000); a.listing.details.yabanciUyruklu = "Evet"; a.svc.submit("EA1", {}); await a.ck.advance(0);
    assert.strictEqual(a.client.requests[0].yabanciUyrukluDogrulama, true);
    const b = world(); withId(b, 9990000); b.listing.details.yabanciUyruklu = "Hayır"; b.svc.submit("EA1", {}); await b.ck.advance(0);
    assert.ok(!("yabanciUyrukluDogrulama" in b.client.requests[0]));
    const c = world(); withId(c, 9990000); c.svc.submit("EA1", {}); await c.ck.advance(0);
    assert.ok(!("yabanciUyrukluDogrulama" in c.client.requests[0]));
  });

  await t("servis: yeniden başlatma sonrası resume() bekleyen sorguyu sürdürür; yönetici retryNow() askıdakini yeniden dener", async () => {
    const w = world(); withId(w, 9990005); w.svc.submit("EA1", { vergiNo: VKN }); await w.ck.advance(0);
    const svc2 = S.create({ dataDir: w.dir, client: w.client, now: w.ck.now, setTimer: w.ck.setTimer, clearTimer: w.ck.clearTimer, log: silent, getListing: () => w.listing, getUser: () => w.user, saveListings() {}, notify() {} });
    w.ck.q.length = 0; svc2.resume(); assert.strictEqual(w.ck.q.length, 1);
    await w.ck.advance(60000); await w.ck.advance(180000); assert.strictEqual(w.listing.eidsCheck.state, "ONAYLI");
    const h = world(); withId(h, 9990007); h.svc.submit("EA1", {}); await h.ck.advance(0);
    assert.strictEqual(h.listing.eidsCheck.hold, "admin");
    h.client.scenarios[9990007] = "ok"; assert.ok(h.svc.retryNow("EA1").ok); await h.ck.advance(0);
    assert.strictEqual(h.listing.eidsCheck.state, "ONAYLI");
  });

  await t("KVMK/LOG: denetim kaydında yalnız beyaz liste alanları; VKN, Authorization, tam kullaniciKodu ve gövde YOK; destek kaydı alanları hazır", async () => {
    const w = world(); withId(w, 9990004); w.svc.submit("EA1", { vergiNo: VKN }); await w.ck.advance(0);
    const log = w.audit();
    assert.ok(!log.includes(VKN) && !log.includes(UID) && !/authorization|basic |parola|firmaKod/i.test(log), "hassas veri denetim kaydında");
    const e = JSON.parse(log.trim().split("\n")[0]);
    assert.deepStrictEqual(Object.keys(e).sort(), ["api", "at", "attempt", "err", "httpStatus", "ilanNo", "kullaniciKodu", "mode", "outcome", "tasinmazId", "type"].sort());
    assert.strictEqual(e.kullaniciKodu, "11111111…5555"); assert.strictEqual(e.err, "ERR-004"); assert.strictEqual(e.httpStatus, 400);
    const st = w.svc.status(); const sup = st.recent[0].support;
    for (const k of ["Zaman:", "HTTP kodu: 400", "ERR kodu: ERR-004", "kullaniciKodu: 11111111…5555", "tasinmazId: 9990004", "ilanNo: EA1"]) assert.ok(sup.includes(k), k);
    assert.ok(!sup.includes(VKN) && !sup.includes(UID));
    assert.strictEqual(w.svc.mask("kod değil"), null);
  });

  stub.close();
  console.log(`\n${passed} geçti, ${failures.length} başarısız`);
  if (failures.length) { console.log("Başarısız: " + failures.join(" | ")); process.exit(1); }
  process.exit(0);
})();
