/**
 * EİDS Araç API V2.2 istemcisi + geçiş betiği testleri:  node tests/arac.test.js
 * Canlı EİDS'e (ws.gtb.gov.tr) HİÇ istek atılmaz: Live istemci 127.0.0.1'deki saplama (stub) sunucuya bağlanır.
 * Geçiş betiği yalnız os.tmpdir altındaki geçici klasörde çalışır.
 */
"use strict";
const assert = require("assert");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const C = require("../eids/client.js");
const A = require("../eids/arac.js");
const M = require("../tools/eids-migrate.js");

let passed = 0; const failures = [];
async function t(name, fn) { try { await fn(); passed++; console.log("  ✓ " + name); } catch (e) { failures.push(name); console.log("  ✗ " + name + "\n      " + (e && e.stack ? e.stack.split("\n").slice(0, 3).join("\n      ") : e)); } }
const UID = "11111111-2222-4333-8444-555555555555", FIRMA = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee", VKN = "1234567890";
const AUTH = "Basic " + Buffer.from("kullanici:parola").toString("base64");
const KEYS = ["alarm", "code", "data", "errCodes", "httpStatus", "notifyUser", "outcome", "retry", "userMessage"];

(async () => {
  console.log("EİDS Araç V2.2 testleri");

  await t("normalizePlaka: büyük harf, boşluksuz, Türkçe I/İ düzeltmesi; geçersiz → null", () => {
    assert.strictEqual(A.normalizePlaka("07 abc 123"), "07ABC123");
    assert.strictEqual(A.normalizePlaka(" 34-ab-1234 "), "34AB1234");
    assert.strictEqual(A.normalizePlaka("06 ıiİ 45"), "06III45");
    assert.strictEqual(A.normalizePlaka("35 A 12345"), "35A12345");
    for (const bad of [null, undefined, "", "ABC123", "7ABC123", "07ABCD123", "07ABC1", "07ABC123456", "07 123", "07ÇĞ123", "07ABC12X", {}, 5]) assert.strictEqual(A.normalizePlaka(bad), null, String(bad));
  });

  await t("maskPlaka: il kodu + harfler açık, rakamlar (ve sayısı) gizli", () => {
    assert.strictEqual(A.maskPlaka("07ABC123"), "07 ABC •••");
    assert.strictEqual(A.maskPlaka("34 a 12345"), "34 A •••");
    assert.strictEqual(A.maskPlaka("geçersiz"), null);
    assert.ok(!/123/.test(A.maskPlaka("07ABC123")));
  });

  await t("istek gövdesi: alanlar, vergiNo null (boş string ASLA), plaka normalize, doğrulama hataları EidsInputError", () => {
    const b = A.buildAracBody({ kullaniciKodu: UID, vergiNo: "", plakaNo: "07 abc 123", ilanNo: "" }, FIRMA);
    assert.deepStrictEqual(b, { firmaKod: FIRMA, kullaniciKodu: UID, vergiNo: null, plakaNo: "07ABC123", ilanNo: null });
    assert.strictEqual(JSON.parse(JSON.stringify(b)).vergiNo, null);
    assert.strictEqual(A.buildAracBody({ kullaniciKodu: UID, plakaNo: "07ABC123" }, FIRMA).vergiNo, null);
    const c = A.buildAracBody({ kullaniciKodu: UID, vergiNo: " " + VKN + " ", plakaNo: "07ABC123", ilanNo: "EA7" }, FIRMA);
    assert.strictEqual(c.vergiNo, VKN); assert.strictEqual(c.ilanNo, "EA7");
    for (const bad of [{ plakaNo: "x" }, { plakaNo: null }, { plakaNo: "07ABC123", vergiNo: "123" }, { plakaNo: "07ABC123", vergiNo: "12345678901" }, { plakaNo: "07ABC123", kullaniciKodu: "x" }]) {
      assert.throws(() => A.buildAracBody(Object.assign({ kullaniciKodu: UID }, bad), FIRMA), C.EidsInputError, JSON.stringify(bad));
    }
    assert.throws(() => A.buildAracBody({ kullaniciKodu: UID, plakaNo: "07ABC123" }, "yok"), C.EidsInputError);
    assert.throws(() => A.buildAracBody(null, FIRMA), C.EidsInputError);
    // hata metni VKN'yi taşımaz
    try { A.buildAracBody({ kullaniciKodu: UID, plakaNo: "07ABC123", vergiNo: "99887766" }, FIRMA); assert.fail(); } catch (e) { assert.ok(!e.message.includes("99887766")); }
  });

  await t("yanıt sınıflandırma tablosu (Araç V2.2): ortak sonuç biçimi, kullanıcı mesajı KODU gösterir", () => {
    const e = (st, code) => ({ httpStatus: st, body: { statusCode: st, errors: [code] } });
    const row = (raw, outcome, retry, extra) => {
      const r = A.classifyArac(raw);
      assert.strictEqual(r.outcome, outcome, JSON.stringify(raw)); assert.strictEqual(r.retry, retry, outcome);
      assert.deepStrictEqual(Object.keys(r).sort(), KEYS, "sonuç biçimi");
      if (extra) Object.keys(extra).forEach((k) => assert.strictEqual(!!r[k], extra[k], k + " @ " + outcome + " " + r.code));
      if (r.userMessage) assert.ok(r.userMessage.includes("(" + r.code + ")"), "mesajda kod yok: " + r.userMessage);
      return r;
    };
    // başarı: data içinde ya da düz gövdede
    const ok = row({ httpStatus: 200, body: { statusCode: 200, data: { markaAdi: "A", ticariAdi: "B", modelYili: "2019", ilanSuresi: "P30D", sahipAdi: "GİZLİ" } } }, "OK", "none");
    assert.deepStrictEqual(ok.data, { markaAdi: "A", ticariAdi: "B", modelYili: 2019, ilanSuresi: "P30D" });
    const flat = row({ httpStatus: 200, body: { markaAdi: "A", modelYili: 2021 } }, "OK", "none");
    assert.deepStrictEqual(flat.data, { markaAdi: "A", ticariAdi: null, modelYili: 2021, ilanSuresi: null });
    assert.strictEqual(A.classifyArac({ httpStatus: 200, body: { markaAdi: "A", modelYili: "bilinmiyor" } }).data.modelYili, null);
    // markaAdi yoksa başarı DEĞİL
    row({ httpStatus: 200, body: { statusCode: 200, data: { ticariAdi: "B" } } }, "UNKNOWN", "none", { alarm: true, notifyUser: false });
    row({ httpStatus: 200, body: { statusCode: 200, data: { markaAdi: "  " } } }, "UNKNOWN", "none", { alarm: true });
    row({ httpStatus: 200, body: { statusCode: 400, data: { markaAdi: "A" } } }, "UNKNOWN", "none");
    row({ httpStatus: 200, body: null }, "UNKNOWN", "none", { alarm: true });
    // hata kodları
    row(e(400, "ERR-100: model"), "FIELD_ERROR", "none", { notifyUser: true, alarm: true });
    row(e(400, "ERR-200"), "REAUTH", "none", { notifyUser: true, alarm: false });
    const rej = row(e(400, "ERR-300: yetki yok"), "REJECTED", "none", { notifyUser: true, alarm: false });
    assert.ok(rej.userMessage.startsWith("Bu araç için ilan yetkiniz bulunamadı (ERR-300)") && /e-Devlet/.test(rej.userMessage));
    const vkn = row(e(400, "ERR-400"), "FIELD_ERROR", "none", { notifyUser: true, alarm: false });
    assert.ok(/vergi numarasını kontrol/.test(vkn.userMessage));
    // tekil hataKodu alanı (gövdede ve data içinde); 200 ile gelse de hata hatadır
    row({ httpStatus: 200, body: { hataKodu: "ERR-300", hataMesaji: "x", markaAdi: "A" } }, "REJECTED", "none");
    row({ httpStatus: 200, body: { statusCode: 200, data: { hataKodu: "err-200" } } }, "REAUTH", "none");
    assert.deepStrictEqual(A.classifyArac({ httpStatus: 400, body: { errors: ["metin", "ERR-400: x"], hataKodu: "ERR-400" } }).errCodes, ["ERR-400"]);
    // metin içinde geçen kod sayılmaz
    row({ httpStatus: 400, body: { errors: ["içinde ERR-300 geçiyor"] } }, "UNKNOWN", "none", { alarm: true });
    // HTTP
    for (const st of [401, 403, 404]) row({ httpStatus: st, body: null }, "ADMIN_ALARM", "none", { notifyUser: true, alarm: true, userMessage: true });
    row({ httpStatus: 500, body: null }, "TRANSIENT", "backoff", { notifyUser: false });
    row({ httpStatus: 503, body: null }, "TRANSIENT", "backoff");
    row({ httpStatus: 504, body: null }, "UNCERTAIN", "uncertain");
    row({ httpStatus: 200, body: { errors: ["ERR-TIMEOUT"] } }, "UNCERTAIN", "uncertain");
    row({ networkError: "TIMEOUT" }, "UNCERTAIN", "uncertain");
    row({ networkError: "RESET" }, "UNCERTAIN", "uncertain");
    row({ networkError: "UNREACHABLE" }, "TRANSIENT", "backoff");
    // taşınmaz API kodları araçta özel dal DEĞİL
    for (const other of ["ERR-004", "ERR-002", "TB-0002", "ERR-999"]) { const r = A.classifyArac(e(400, other)); assert.ok(r.outcome === "UNKNOWN" && !r.notifyUser && r.alarm && r.retry === "none", other); }
    row(undefined, "UNKNOWN", "none");
  });

  await t("Mock: plaka senaryoları (varsayılan başarı, ERR-100/200/300/400, HTTP 401, iki kez 500 sonra başarı, zaman aşımı), requests dizisi", async () => {
    const m = new A.MockAracClient();
    assert.strictEqual(m.mode, "mock");
    const call = (plaka, extra) => m.check(Object.assign({ kullaniciKodu: UID, plakaNo: plaka, ilanNo: "EA1" }, extra || {}));
    const ok = await call("07 ok 123");
    assert.strictEqual(ok.outcome, "OK"); assert.ok(ok.data.markaAdi && typeof ok.data.modelYili === "number");
    assert.deepStrictEqual(Object.keys(m.requests[0]).sort(), ["firmaKod", "ilanNo", "kullaniciKodu", "plakaNo", "vergiNo"]);
    assert.strictEqual(m.requests[0].plakaNo, "07OK123"); assert.strictEqual(m.requests[0].vergiNo, null);
    assert.strictEqual((await call("99ERR100")).outcome, "FIELD_ERROR");
    assert.strictEqual((await call("99 err 200")).outcome, "REAUTH");
    assert.strictEqual((await call("99ERR300")).outcome, "REJECTED");
    assert.strictEqual((await call("99ERR400")).code, "ERR-400");
    assert.strictEqual((await call("99HTTP401")).outcome, "ADMIN_ALARM");
    assert.strictEqual((await call("99HTP401")).code, "HTTP-401");
    assert.deepStrictEqual([(await call("99HTTP500X2")).outcome, (await call("99HTTP500X2")).outcome, (await call("99HTTP500X2")).outcome], ["TRANSIENT", "TRANSIENT", "OK"]);
    assert.strictEqual((await call("99HTTP500X2", { ilanNo: "EA2" })).outcome, "TRANSIENT", "sayaç ilan başına olmalı");
    const to = await call("99TIMEOUT"); assert.ok(to.outcome === "UNCERTAIN" && to.code === "ERR-TIMEOUT");
    assert.strictEqual((await call("99TIMEOUT")).outcome, "UNCERTAIN");
    // senaryo dışı geçersiz plaka ve geçersiz girdi yine reddedilir
    const before = m.requests.length;
    await assert.rejects(() => call("99HTTP999"), C.EidsInputError);
    await assert.rejects(() => call("99HTTP401", { kullaniciKodu: "x" }), C.EidsInputError);
    await assert.rejects(() => call("07OK123", { vergiNo: "12" }), C.EidsInputError);
    assert.strictEqual(m.requests.length, before);
    const own = new A.MockAracClient({ scenarios: { "07OK123": "err-300" } });
    assert.strictEqual((await own.check({ kullaniciKodu: UID, plakaNo: "07OK123" })).outcome, "REJECTED");
  });

  await t("fabrika: varsayılan MOCK; canlı yalnız EIDS_MODE=live + firma kodu + API kimliği (eksikse EidsInputError)", () => {
    assert.strictEqual(A.createAracClient({}).mode, "mock");
    assert.strictEqual(A.createAracClient({ EIDS_MODE: "bilinmeyen", EIDS_FIRMA_KODU: FIRMA, EIDS_API_USER: "u", EIDS_API_PASS: "p" }).mode, "mock");
    assert.throws(() => A.createAracClient({ EIDS_MODE: "live" }), C.EidsInputError);
    assert.throws(() => A.createAracClient({ EIDS_MODE: "live", EIDS_FIRMA_KODU: FIRMA, EIDS_API_USER: "u" }), C.EidsInputError);
    assert.throws(() => A.createAracClient({ EIDS_MODE: "live", EIDS_FIRMA_KODU: "x", EIDS_API_USER: "u", EIDS_API_PASS: "p" }), C.EidsInputError);
    const live = A.createAracClient({ EIDS_MODE: "LIVE", EIDS_FIRMA_KODU: FIRMA, EIDS_API_USER: "u", EIDS_API_PASS: "gizliParola" });
    assert.strictEqual(live.mode, "live"); assert.strictEqual(live.baseUrl, "https://ws.gtb.gov.tr:8443/EidsAracApi"); assert.strictEqual(live.timeoutMs, 300000);
    assert.strictEqual(A.createAracClient({ EIDS_MODE: "live", EIDS_FIRMA_KODU: FIRMA, EIDS_API_USER: "u", EIDS_API_PASS: "p", EIDS_ARAC_URL: "http://127.0.0.1:1/x", EIDS_API_URL: "http://127.0.0.1:2/tasinmaz" }).baseUrl, "http://127.0.0.1:1/x");
    // istemci nesnesi yazdırılsa bile kimlik bilgisi görünmez
    const dump = JSON.stringify(live) + require("util").inspect(live);
    assert.ok(!dump.includes("gizliParola") && !dump.includes(Buffer.from("u:gizliParola").toString("base64")) && !/Basic /.test(dump), "kimlik bilgisi istemci dökümünde");
  });

  // ── Live istemci: YEREL saplama sunucu (127.0.0.1) ──
  const seen = [];
  const stub = http.createServer((req, res) => {
    let raw = ""; req.on("data", (c) => (raw += c));
    req.on("end", () => {
      let body = null; try { body = JSON.parse(raw); } catch (e) { /* */ }
      seen.push({ method: req.method, url: req.url, headers: req.headers, body });
      const p = body && body.plakaNo;
      const send = (st, obj) => { res.writeHead(st, { "Content-Type": "application/json" }); res.end(obj == null ? "" : JSON.stringify(obj)); };
      if (p === "07OK201") return send(200, { statusCode: 200, data: { markaAdi: "MARKA", ticariAdi: "MODEL", modelYili: 2018, ilanSuresi: "2027-02-01T00:00:00Z" } });
      if (p === "07OK202") return send(200, { markaAdi: "DUZ", ticariAdi: "GOVDE", modelYili: "2015", ilanSuresi: null });
      if (p === "07HT500") return send(500, null);
      if (p === "07HT504") return send(504, null);
      if (p === "07HT401") return send(401, null);
      if (p === "07HT404") return send(404, null);
      if (p === "07ER100") return send(400, { statusCode: 400, errors: ["ERR-100: model hatası"] });
      if (p === "07ER200") return send(400, { statusCode: 400, errors: ["ERR-200: kullanıcı kodu"] });
      if (p === "07ER300") return send(400, { hataKodu: "ERR-300", hataMesaji: "Yetki bulunamadı" });
      if (p === "07ER400") return send(400, { statusCode: 400, errors: ["ERR-400: VKN"] });
      if (p === "07AS000") return; // asılı kalır → istemci zaman aşımı
      send(200, { statusCode: 200, data: {} });
    });
  });
  await new Promise((r) => stub.listen(0, "127.0.0.1", r));
  const base = "http://127.0.0.1:" + stub.address().port + "/EidsAracApi";
  const mkLive = (o) => new A.LiveAracClient(Object.assign({ baseUrl: base, firmaKod: FIRMA, username: "kullanici", password: "parola", timeoutMs: 400 }, o || {}));
  const call = (live, plaka, extra) => live.check(Object.assign({ kullaniciKodu: UID, plakaNo: plaka, ilanNo: "EA1" }, extra || {}));

  await t("Live: POST, Content-Type utf-8, Basic Auth, JSON gövde V2.2 alanları (vergiNo null / VKN)", async () => {
    seen.length = 0;
    const r = await call(mkLive(), "07 ok 201");
    assert.strictEqual(r.outcome, "OK");
    assert.deepStrictEqual(r.data, { markaAdi: "MARKA", ticariAdi: "MODEL", modelYili: 2018, ilanSuresi: "2027-02-01T00:00:00Z" });
    const q = seen[0];
    assert.strictEqual(q.method, "POST"); assert.strictEqual(q.url, "/EidsAracApi");
    assert.strictEqual(q.headers["content-type"], "application/json; charset=utf-8");
    assert.strictEqual(q.headers.authorization, AUTH);
    assert.deepStrictEqual(q.body, { firmaKod: FIRMA, kullaniciKodu: UID, vergiNo: null, plakaNo: "07OK201", ilanNo: "EA1" });
    seen.length = 0;
    const f = await call(mkLive(), "07OK202", { vergiNo: VKN });
    assert.strictEqual(seen[0].body.vergiNo, VKN);
    assert.deepStrictEqual(f.data, { markaAdi: "DUZ", ticariAdi: "GOVDE", modelYili: 2015, ilanSuresi: null });
  });

  await t("Live: hata eşlemesi uçtan uca; sonuç nesnelerinde parola, Authorization, VKN, firma kodu, istek gövdesi YOK", async () => {
    const live = mkLive();
    const want = { "07HT500": "TRANSIENT", "07HT504": "UNCERTAIN", "07HT401": "ADMIN_ALARM", "07HT404": "ADMIN_ALARM", "07ER100": "FIELD_ERROR", "07ER200": "REAUTH", "07ER300": "REJECTED", "07ER400": "FIELD_ERROR", "07OK201": "OK", "07XX999": "UNKNOWN" };
    for (const p of Object.keys(want)) {
      const r = await call(live, p, { vergiNo: VKN });
      assert.strictEqual(r.outcome, want[p], p);
      assert.deepStrictEqual(Object.keys(r).sort(), KEYS);
      const dump = JSON.stringify(r);
      for (const secret of ["parola", "kullanici", AUTH, AUTH.slice(6), VKN, FIRMA, UID, "uthorization", p]) assert.ok(!dump.includes(secret), secret + " sonuçta @ " + p);
    }
    assert.strictEqual((await call(live, "07ER300")).code, "ERR-300");
  });

  await t("Live: yanıt gelmezse zaman aşımı → BELİRSİZ; bağlantı reddi → geçici; geçersiz girdi ağa HİÇ çıkmaz ve hata sır taşımaz", async () => {
    const r = await call(mkLive({ timeoutMs: 250 }), "07AS000");
    assert.ok(r.outcome === "UNCERTAIN" && r.code === "ERR-TIMEOUT" && r.retry === "uncertain", JSON.stringify(r));
    const dead = http.createServer(); await new Promise((x) => dead.listen(0, "127.0.0.1", x)); const port = dead.address().port; await new Promise((x) => dead.close(x));
    const d = await call(mkLive({ baseUrl: "http://127.0.0.1:" + port + "/x" }), "07OK201");
    assert.ok(d.outcome === "TRANSIENT" && d.retry === "backoff");
    const before = seen.length;
    await assert.rejects(() => call(mkLive(), "plaka değil"), C.EidsInputError);
    await assert.rejects(() => call(mkLive(), "07OK201", { kullaniciKodu: "x" }), C.EidsInputError);
    let err = null; try { await call(mkLive(), "07OK201", { vergiNo: "5556667" }); } catch (e) { err = e; }
    assert.ok(err instanceof C.EidsInputError);
    const dump = String(err.message) + String(err.stack) + JSON.stringify(err);
    assert.ok(!dump.includes("5556667") && !dump.includes("parola") && !dump.includes(AUTH.slice(6)));
    assert.strictEqual(seen.length, before, "geçersiz girdi saplamaya ulaştı");
    assert.throws(() => new A.LiveAracClient({ baseUrl: base, firmaKod: FIRMA, username: "u" }), C.EidsInputError);
    assert.throws(() => new A.LiveAracClient({ baseUrl: base, firmaKod: "x", username: "u", password: "p" }), C.EidsInputError);
  });

  // ── Geçiş betiği (yalnız geçici klasör) ──
  const NOW = Date.parse("2026-12-08T09:30:00Z");
  const seed = () => [
    { id: "EA1", title: "Yayında, EİDS yok", status: "active", segment: "emlak", price: 100, details: { tasinmazNo: "123456" }, eids: { confirmed: true, expires: "2027-01-01", doc: "x.pdf", verified: true } },
    { id: "EA2", title: "Yayında, EİDS onaylı", status: "active", segment: "emlak", eidsCheck: { state: "ONAYLI", publishUntil: "2027-01-01T00:00:00.000Z" } },
    { id: "EA3", title: "Beklemede", status: "pending", segment: "vasita" },
    { id: "EA4", title: "Yayında, EİDS bekliyor", status: "active", segment: "emlak", eidsCheck: { state: "EIDS_BEKLIYOR", hold: "admin" } },
    { id: "EA5", title: "Reddedilmiş", status: "rejected", segment: "emlak" },
    { id: "EA6", title: "Yayında araç", status: "active", segment: "vasita", priceHistory: [{ price: 5, at: "x" }] },
  ];
  const mkDir = (list) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), "eids-migrate-")); if (list !== undefined) fs.writeFileSync(path.join(dir, "listings.json"), typeof list === "string" ? list : JSON.stringify(list, null, 1)); return dir; };
  const read = (dir) => JSON.parse(fs.readFileSync(path.join(dir, "listings.json"), "utf8"));
  const tmpDirs = [];
  const fresh = (list) => { const d = mkDir(list === undefined ? seed() : list); tmpDirs.push(d); return d; };

  await t("geçiş: varsayılan DRY-RUN hedefleri listeler, HİÇBİR ŞEY yazmaz (yedek klasörü bile oluşmaz)", () => {
    const dir = fresh(); const beforeText = fs.readFileSync(path.join(dir, "listings.json"), "utf8");
    const r = M.run({ dataDir: dir, now: () => NOW });
    assert.ok(r.ok && r.apply === false);
    assert.strictEqual(r.total, 6); assert.strictEqual(r.count, 3); assert.deepStrictEqual(r.ids, ["EA1", "EA4", "EA6"]);
    assert.strictEqual(r.changed, 0); assert.strictEqual(r.backup, null);
    assert.strictEqual(fs.readFileSync(path.join(dir, "listings.json"), "utf8"), beforeText);
    assert.deepStrictEqual(fs.readdirSync(dir), ["listings.json"]);
  });

  await t("geçiş: --uygula önce yedek alır, sonra pending + legacy + eidsCheck yazar; hiçbir ilan silinmez, diğer alanlar aynen kalır", () => {
    const dir = fresh(); const beforeText = fs.readFileSync(path.join(dir, "listings.json"), "utf8");
    const r = M.run({ dataDir: dir, apply: true, now: () => NOW });
    assert.ok(r.ok && r.changed === 3 && r.count === 3);
    assert.strictEqual(path.dirname(r.backup), path.join(dir, "backups")); assert.ok(/^listings-.+\.json$/.test(path.basename(r.backup)));
    assert.strictEqual(fs.readFileSync(r.backup, "utf8"), beforeText, "yedek özgün dosyayla aynı değil");
    const after = read(dir); const orig = seed();
    assert.deepStrictEqual(after.map((l) => l.id), orig.map((l) => l.id), "ilan silindi ya da sıra değişti");
    for (const id of ["EA1", "EA4", "EA6"]) {
      const l = after.find((x) => x.id === id), o = orig.find((x) => x.id === id);
      assert.strictEqual(l.status, "pending");
      assert.strictEqual(l.legacy.wasActive, true); assert.strictEqual(l.legacy.at, "2026-12-08T09:30:00.000Z");
      assert.deepStrictEqual(l.eidsCheck, { state: "DOGRULAMA_GEREKLI", message: "İlanınızın yeniden yayınlanması için EİDS yetki doğrulaması gerekiyor." });
      const strip = (x) => { const c = Object.assign({}, x); delete c.status; delete c.legacy; delete c.eidsCheck; return c; };
      assert.deepStrictEqual(strip(l), strip(o), id + ": başka alan değişti");
    }
    assert.strictEqual(after.find((x) => x.id === "EA4").legacy.prevEidsState, "EIDS_BEKLIYOR");
    for (const id of ["EA2", "EA3", "EA5"]) assert.deepStrictEqual(after.find((x) => x.id === id), orig.find((x) => x.id === id), id + " değişmemeliydi");
    assert.ok(!fs.existsSync(path.join(dir, "listings.json.tmp")));
  });

  await t("geçiş: ikinci çalıştırmada değişiklik 0 (idempotent), yeni yedek alınmaz, dosya aynı kalır", () => {
    const dir = fresh();
    M.run({ dataDir: dir, apply: true, now: () => NOW });
    const text = fs.readFileSync(path.join(dir, "listings.json"), "utf8");
    const r2 = M.run({ dataDir: dir, apply: true, now: () => NOW + 60000 });
    assert.ok(r2.ok); assert.strictEqual(r2.count, 0); assert.strictEqual(r2.changed, 0); assert.deepStrictEqual(r2.ids, []); assert.strictEqual(r2.backup, null);
    assert.strictEqual(fs.readFileSync(path.join(dir, "listings.json"), "utf8"), text);
    assert.strictEqual(fs.readdirSync(path.join(dir, "backups")).length, 1);
    assert.strictEqual(M.run({ dataDir: dir }).count, 0);
  });

  await t("geçiş: aynı anda alınan iki yedek birbirini EZMEZ; bozuk/eksik/dizi olmayan dosyaya dokunulmaz", () => {
    const dir = fresh();
    const r1 = M.run({ dataDir: dir, apply: true, now: () => NOW });
    const l = read(dir); l.push({ id: "EA9", status: "active" }); fs.writeFileSync(path.join(dir, "listings.json"), JSON.stringify(l));
    const r2 = M.run({ dataDir: dir, apply: true, now: NOW });          // now sayı olarak da kabul edilir
    assert.ok(r2.ok && r2.changed === 1 && r2.backup !== r1.backup);
    assert.strictEqual(fs.readdirSync(path.join(dir, "backups")).length, 2);
    assert.strictEqual(read(dir).length, 7);
    const bad = fresh("{bozuk"); const rb = M.run({ dataDir: bad, apply: true });
    assert.ok(!rb.ok && rb.error); assert.strictEqual(fs.readFileSync(path.join(bad, "listings.json"), "utf8"), "{bozuk"); assert.deepStrictEqual(fs.readdirSync(bad), ["listings.json"]);
    const obj = fresh({ a: 1 }); assert.strictEqual(M.run({ dataDir: obj, apply: true }).ok, false);
    const empty = mkDir(); tmpDirs.push(empty);
    assert.strictEqual(M.run({ dataDir: empty, apply: true }).ok, false); assert.deepStrictEqual(fs.readdirSync(empty), [], "eksik dosya oluşturuldu");
  });

  await t("geçiş: komut satırı — varsayılan dry-run, --uygula yazar, çıktı sayı ve kimlikleri verir, bilinmeyen seçenek hata", () => {
    const dir = fresh(); const tool = path.join(__dirname, "..", "tools", "eids-migrate.js");
    const beforeText = fs.readFileSync(path.join(dir, "listings.json"), "utf8");
    const dry = execFileSync(process.execPath, [tool, "--data=" + dir], { encoding: "utf8" });
    assert.ok(/DRY-RUN/.test(dry) && /EA1, EA4, EA6/.test(dry) && /: 3\b/.test(dry), dry);
    assert.ok(!/Yayında, EİDS yok/.test(dry), "çıktıda ilan başlığı olmamalı");
    assert.strictEqual(fs.readFileSync(path.join(dir, "listings.json"), "utf8"), beforeText);
    const ap = execFileSync(process.execPath, [tool, "--uygula", "--data=" + dir], { encoding: "utf8" });
    assert.ok(/UYGULA/.test(ap) && /Değiştirilen: 3/.test(ap) && /Yedek: /.test(ap), ap);
    assert.strictEqual(read(dir).filter((l) => l.status === "active").length, 1);
    const again = execFileSync(process.execPath, [tool, "--uygula", "--data=" + dir], { encoding: "utf8" });
    assert.ok(/Değiştirilen: 0/.test(again), again);
    assert.throws(() => execFileSync(process.execPath, [tool, "--sil", "--data=" + dir], { encoding: "utf8", stdio: "pipe" }));
  });

  for (const d of tmpDirs) { try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) { /* */ } }
  stub.close();
  console.log(`\n${passed} geçti, ${failures.length} başarısız`);
  if (failures.length) { console.log("Başarısız: " + failures.join(" | ")); process.exit(1); }
  process.exit(0);
})();
