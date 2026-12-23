/**
 * Telefon doğrulaması (SMS/OTP) + EİDS kimlik doğrulaması (oturum adresi, state, GetKullaniciKodu):
 *   node tests/identity.test.js
 * Canlı adreslere (eids.ticaret.gov.tr, ws.gtb.gov.tr) HİÇ istek atılmaz: Live istemci 127.0.0.1'deki
 * yerel saplama (stub) sunucuya bağlanır. Zamana bağlı testler sahte saat kullanır.
 */
"use strict";
const assert = require("assert");
const http = require("http");
const C = require("../eids/client.js");
const I = require("../eids/identity.js");
const S = require("../sms/index.js");

let passed = 0; const failures = [];
async function t(name, fn) { try { await fn(); passed++; console.log("  ✓ " + name); } catch (e) { failures.push(name); console.log("  ✗ " + name + "\n      " + (e && e.stack ? e.stack.split("\n").slice(0, 3).join("\n      ") : e)); } }
const FIRMA = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee", VKN = "1234567890", TEL = "5321234567", TEL2 = "5059876543";
const KOD = "11111111-2222-4333-8444-555555555555";
const USER = "apikullanici", PASS = "cokGizliParola!9", B64 = Buffer.from(USER + ":" + PASS).toString("base64");
function clock() { let ms = Date.parse("2026-12-08T10:00:00Z"); return { now: () => ms, add: (d) => { ms += d; } }; }
// kod yalnız SMS metninden okunur (API sonucunda YOK)
const lastCode = (p) => /(\d{6})\s*$/.exec(p.outbox[p.outbox.length - 1].text)[1];
const wrongOf = (code) => (code === "000000" ? "000001" : "000000");
function otpWorld(config) { const ck = clock(); const provider = S.createSmsProvider({}); return { ck, provider, otp: S.createOtp({ provider, now: ck.now, secret: "test-anahtari", config }) }; }
/** Nesnenin hiçbir yerinde (sayılamayan alanlar dahil) gizli değer geçmiyor mu? */
function noSecrets(obj, secrets, label) {
  const dump = JSON.stringify(obj) + " " + require("util").inspect(obj, { depth: 6, showHidden: false }) + " " + (obj instanceof Error ? obj.message + " " + obj.stack : "");
  for (const s of secrets) assert.ok(!dump.includes(s), (label || "çıktı") + " gizli değer içeriyor: " + s.slice(0, 3) + "…");
}

(async () => {
  console.log("Kimlik + SMS testleri");

  // ── sms: telefon ──
  await t("normalizePhone: 0532…, +90532…, 90532…, boşluk/tire/parantez kabul; geçersizler null", () => {
    for (const ok of ["5321234567", "05321234567", "+905321234567", "905321234567", "0532 123 45 67", "+90 (532) 123-45-67", "0090 532 123 45 67", " 532.123.45.67 "]) assert.strictEqual(S.normalizePhone(ok), TEL, ok);
    for (const bad of [null, undefined, "", "532123456", "53212345678", "4321234567", "02421234567", "abc", "0532 123 45 6x", "5321234567a", "90+5321234567", 0, {}]) assert.strictEqual(S.normalizePhone(bad), null, String(bad));
    assert.strictEqual(S.normalizePhone(5321234567), TEL);
  });

  // ── sms: sağlayıcı ──
  await t("createSmsProvider: gerçek gönderim yok → mock (kimlik bilgileri olsa bile); canlı kipte 'unconfigured' gönderildi DEMEZ", async () => {
    const m = S.createSmsProvider({});
    assert.strictEqual(m.mode, "mock"); assert.strictEqual(m.configured, false); assert.strictEqual(m.echo, false); assert.ok(Array.isArray(m.outbox));
    const full = S.createSmsProvider({ SMS_API_USER: "u", SMS_API_PASS: "p", SMS_SENDER: "ILANAI" });
    assert.strictEqual(full.mode, "mock"); assert.strictEqual(full.configured, true);
    noSecrets(full, ["\"p\""], "sağlayıcı");
    assert.strictEqual(S.createSmsProvider({ SMS_TEST_ECHO: "1" }).echo, true);
    const u = S.createSmsProvider({ EIDS_MODE: "live", SMS_API_USER: "u", SMS_API_PASS: "p", SMS_SENDER: "X" });
    assert.strictEqual(u.mode, "unconfigured"); assert.ok(!("outbox" in u));
    const r = await u.send(TEL, "x"); assert.ok(r.ok === false && typeof r.error === "string" && r.error.length > 5);
    assert.strictEqual(S.createSmsProvider({ EIDS_MODE: "live", SMS_TEST_ECHO: "1" }).mode, "mock");
  });

  await t("createSmsProvider: Netgsm yalnız EIDS_MODE=live + SMS_PROVIDER=netgsm + üç bilgi birlikteyken seçilir", async () => {
    const full = { SMS_API_USER: "8501112233", SMS_API_PASS: "netgsmParola!7", SMS_SENDER: "ILANAI" };
    assert.strictEqual(S.createSmsProvider(Object.assign({ SMS_PROVIDER: "netgsm" }, full)).mode, "mock", "mock kipte gerçek gönderim olmamalı");
    assert.strictEqual(S.createSmsProvider(Object.assign({ EIDS_MODE: "live", SMS_PROVIDER: "netgsm", SMS_SENDER: "" }, full, { SMS_SENDER: "" })).mode, "unconfigured");
    assert.strictEqual(S.createSmsProvider(Object.assign({ EIDS_MODE: "live", SMS_PROVIDER: "baska" }, full)).mode, "unconfigured");
    assert.strictEqual(S.createSmsProvider(Object.assign({ EIDS_MODE: "live", SMS_PROVIDER: "netgsm", SMS_TEST_ECHO: "1" }, full)).mode, "mock");
    const n = S.createSmsProvider(Object.assign({ EIDS_MODE: "live", SMS_PROVIDER: " NetGSM " }, full));
    assert.strictEqual(n.mode, "netgsm"); assert.strictEqual(n.configured, true); assert.ok(!("outbox" in n));
    noSecrets(n, ["netgsmParola!7", "8501112233"], "netgsm sağlayıcı");
  });

  await t("Netgsm: XML gövde doğru, kod 0 → ok; hata kodları kullanıcıya genel mesaj, yöneticiye neden; kod/şifre sızmaz", async () => {
    const seen = []; let reply = "<xml><main><code>0</code><jobID>123456789</jobID></main></xml>"; let status = 200;
    const srv = http.createServer((req, res) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => { seen.push({ url: req.url, method: req.method, ct: req.headers["content-type"], body: b }); res.writeHead(status, { "Content-Type": "text/xml" }); res.end(reply); }); });
    await new Promise((r) => srv.listen(0, "127.0.0.1", r));
    const url = "http://127.0.0.1:" + srv.address().port + "/sms/send/otp";
    try {
      const p = S.createSmsProvider({ EIDS_MODE: "live", SMS_PROVIDER: "netgsm", SMS_API_USER: "8501112233", SMS_API_PASS: "p<&>\"x", SMS_SENDER: "ILANAI", SMS_API_URL: url });
      const otp = S.createOtp({ provider: p, now: () => Date.parse("2026-12-08T10:00:00Z"), secret: "k" });
      const r = await otp.request("U1", "0532 123 45 67");
      assert.strictEqual(r.ok, true);
      assert.strictEqual(seen.length, 1); assert.strictEqual(seen[0].method, "POST"); assert.strictEqual(seen[0].url, "/sms/send/otp");
      assert.ok(/xml/.test(seen[0].ct));
      const b = seen[0].body;
      assert.ok(b.includes("<usercode>8501112233</usercode>"));
      assert.ok(b.includes("<password>p&lt;&amp;&gt;&quot;x</password>"), "şifre XML kaçışlı gitmeli");
      assert.ok(b.includes("<msgheader>ILANAI</msgheader>"));
      assert.ok(b.includes("<no>" + TEL + "</no>"));
      const code = /doğrulama kodunuz: (\d{6})\]\]><\/msg>/.exec(b);
      assert.ok(code, "mesaj CDATA içinde, 6 haneli kodla gitmeli");
      noSecrets(r, [code[1], "p<&>"], "istek sonucu");
      assert.strictEqual(otp.verify("U1", TEL, code[1]).ok, true);
      assert.strictEqual(p.lastError, null);
      // hata kodları
      for (const [rep, c] of [["<xml><main><code>30</code></main></xml>", "30"], ["<xml><main><code>40</code></main></xml>", "40"], ["60", "60"], ["<html>bozuk</html>", null]]) {
        reply = rep;
        const x = await p.send(TEL, "İlan AI doğrulama kodunuz: 987654");
        assert.strictEqual(x.ok, false); assert.ok(/SMS gönderilemedi/.test(x.error));
        noSecrets(x, ["987654", "p<&>"], "hata sonucu");
        assert.strictEqual(p.lastError.code, c);
        assert.ok(typeof p.lastError.reason === "string" && p.lastError.reason.length > 3);
        noSecrets(p.lastError, ["987654", "p<&>", "8501112233", TEL], "lastError");
      }
      status = 500; reply = "x";
      const h = await p.send(TEL, "x"); assert.strictEqual(h.ok, false); assert.strictEqual(p.lastError.code, "HTTP 500");
      // başarılı gönderim son hatayı temizler
      status = 200; reply = "<xml><main><code>00</code><jobID>1</jobID></main></xml>";
      assert.deepStrictEqual(await p.send(TEL, "x"), { ok: true }); assert.strictEqual(p.lastError, null);
      // geçersiz numara Netgsm'e hiç gitmez
      const before = seen.length; assert.strictEqual((await p.send("123", "x")).ok, false); assert.strictEqual(seen.length, before);
    } finally { await new Promise((r) => srv.close(r)); }
  });

  await t("Netgsm: zaman aşımı/bağlantı hatası → ok:false (gönderildi denmez), OTP kaydı silinir", async () => {
    const p = new S.NetgsmSmsProvider({ user: "u", pass: "p", sender: "S", url: "http://127.0.0.1:9/x", timeoutMs: 300,
      fetch: (u, o) => new Promise((_, rej) => { o.signal.addEventListener("abort", () => { const e = new Error("aborted"); e.name = "AbortError"; rej(e); }); }) });
    const otp = S.createOtp({ provider: p, now: () => 1, secret: "k" });
    const r = await otp.request("U1", TEL);
    assert.strictEqual(r.ok, false); assert.strictEqual(otp.size(), 0);
    assert.ok(/zaman aşımı/.test(p.lastError.reason));
    const q = new S.NetgsmSmsProvider({ user: "u", pass: "p", sender: "S", fetch: async () => { throw new Error("ECONNREFUSED"); } });
    assert.strictEqual((await q.send(TEL, "x")).ok, false); assert.ok(/bağlantı/.test(q.lastError.reason));
  });

  await t("Verimor: SMS_PROVIDER=verimor seçilir; JSON gövde doğru, kampanya no → ok; hata kodları/401 IP/429 yöneticiye neden; sır sızmaz", async () => {
    const full = { SMS_API_USER: "908501112233", SMS_API_PASS: "verimorParola!9", SMS_SENDER: "ILANAI" };
    assert.strictEqual(S.createSmsProvider(Object.assign({ SMS_PROVIDER: "verimor" }, full)).mode, "mock", "mock kipte gerçek gönderim olmamalı");
    assert.strictEqual(S.createSmsProvider(Object.assign({ EIDS_MODE: "live", SMS_PROVIDER: "verimor" }, full, { SMS_API_PASS: "" })).mode, "unconfigured");
    const v0 = S.createSmsProvider(Object.assign({ EIDS_MODE: "live", SMS_PROVIDER: " Verimor " }, full));
    assert.strictEqual(v0.mode, "verimor"); assert.ok(!("outbox" in v0));
    noSecrets(v0, ["verimorParola!9", "908501112233"], "verimor sağlayıcı");
    const seen = []; let reply = "548730"; let status = 200;
    const srv = http.createServer((req, res) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => { seen.push({ url: req.url, method: req.method, ct: req.headers["content-type"], body: b }); res.writeHead(status, { "Content-Type": "text/plain" }); res.end(reply); }); });
    await new Promise((r) => srv.listen(0, "127.0.0.1", r));
    const url = "http://127.0.0.1:" + srv.address().port + "/v2/send.json";
    try {
      const p = S.createSmsProvider(Object.assign({ EIDS_MODE: "live", SMS_PROVIDER: "verimor", SMS_API_URL: url }, full));
      const otp = S.createOtp({ provider: p, now: () => Date.parse("2026-12-08T10:00:00Z"), secret: "k" });
      const r = await otp.request("U1", "0532 123 45 67");
      assert.strictEqual(r.ok, true);
      assert.strictEqual(seen.length, 1); assert.strictEqual(seen[0].method, "POST"); assert.strictEqual(seen[0].url, "/v2/send.json");
      assert.strictEqual(seen[0].ct, "application/json");
      const b = JSON.parse(seen[0].body);
      assert.strictEqual(b.username, "908501112233"); assert.strictEqual(b.password, "verimorParola!9"); assert.strictEqual(b.source_addr, "ILANAI");
      assert.strictEqual(b.is_commercial, false, "OTP ticari ileti değildir");
      assert.strictEqual(b.datacoding, "1", "İ/ğ içeren metin Türkçe kodlamayla gitmeli");
      assert.strictEqual(b.messages.length, 1); assert.strictEqual(b.messages[0].dest, "90" + TEL);
      const code = /doğrulama kodunuz: (\d{6})/.exec(b.messages[0].msg);
      assert.ok(code, "mesaj 6 haneli kodu taşımalı");
      noSecrets(r, [code[1], "verimorParola!9"], "istek sonucu");
      assert.strictEqual(otp.verify("U1", TEL, code[1]).ok, true);
      assert.strictEqual(p.lastError, null);
      // düz ASCII metin standart kodlama
      await p.send(TEL, "Kod 123"); assert.strictEqual(JSON.parse(seen[seen.length - 1].body).datacoding, "0");
      // hatalar
      for (const [st, rep, c, re] of [
        [400, "INSUFFICIENT_CREDITS", "INSUFFICIENT_CREDITS", /kredi/],
        [400, "INVALID_SOURCE_ADDRESS", "INVALID_SOURCE_ADDRESS", /başlı/],
        [401, "Hesabınızda izinli IP ayarları yapılmamış", "HTTP 401", /IP/],
        [401, "Geçersiz kullanıcı adı/şifre", "HTTP 401", /şifre/],
        [429, "Too many", "HTTP 429", /sınır/],
        [500, "<html>bozuk</html>", "HTTP 500", /beklenmeyen/],
        [200, "<html>bozuk</html>", "HTTP 200", /beklenmeyen/],
      ]) {
        status = st; reply = rep;
        const x = await p.send(TEL, "İlan AI doğrulama kodunuz: 987654");
        assert.strictEqual(x.ok, false); assert.ok(/SMS gönderilemedi/.test(x.error));
        noSecrets(x, ["987654", "verimorParola!9"], "hata sonucu");
        assert.strictEqual(p.lastError.code, c); assert.ok(re.test(p.lastError.reason), c + " → " + p.lastError.reason);
        noSecrets(p.lastError, ["987654", "verimorParola!9", "908501112233", TEL], "lastError");
      }
      status = 200; reply = "12";
      assert.deepStrictEqual(await p.send(TEL, "x"), { ok: true }); assert.strictEqual(p.lastError, null);
      const before = seen.length; assert.strictEqual((await p.send("123", "x")).ok, false); assert.strictEqual(seen.length, before);
    } finally { await new Promise((r) => srv.close(r)); }
    const q = new S.VerimorSmsProvider({ user: "u", pass: "p", sender: "S", fetch: async () => { throw new Error("ECONNREFUSED"); } });
    assert.strictEqual((await q.send(TEL, "x")).ok, false); assert.ok(/bağlantı/.test(q.lastError.reason));
  });

  await t("mock sağlayıcı: outbox en çok 50 ileti, geçersiz numara reddedilir, konsola KOD yazılmaz", async () => {
    const p = S.createSmsProvider({});
    const lines = []; const orig = { log: console.log, warn: console.warn, error: console.error, info: console.info };
    console.log = console.warn = console.error = console.info = (...a) => lines.push(a.join(" "));
    let otpCode;
    try {
      for (let i = 0; i < 60; i++) assert.deepStrictEqual(await p.send(TEL, "ileti " + i), { ok: true });
      assert.strictEqual((await p.send("123", "x")).ok, false);
      const otp = S.createOtp({ provider: p, secret: "s" });
      assert.strictEqual((await otp.request("U1", TEL)).ok, true);
      otpCode = lastCode(p);
      otp.verify("U1", TEL, wrongOf(otpCode)); otp.verify("U1", TEL, otpCode);
    } finally { Object.assign(console, orig); }
    assert.strictEqual(p.outbox.length, 50); assert.strictEqual(p.outbox[0].to, TEL);
    assert.strictEqual(lines.length, 0, "konsola yazıldı: " + lines.length + " satır");
  });

  // ── sms: OTP ──
  await t("OTP: 6 haneli kod, SMS metni 'İlan AI doğrulama kodunuz: 123456', sonuçta kod YOK, bekleme 60 sn", async () => {
    const w = otpWorld();
    const r = await w.otp.request("U1", "0532 123 45 67");
    assert.deepStrictEqual(r, { ok: true, cooldownSec: 60 });
    assert.strictEqual(w.provider.outbox.length, 1); assert.strictEqual(w.provider.outbox[0].to, TEL);
    assert.ok(/^İlan AI doğrulama kodunuz: \d{6}$/.test(w.provider.outbox[0].text), w.provider.outbox[0].text);
    const code = lastCode(w.provider);
    noSecrets(r, [code], "request sonucu");
    const pk = w.otp.peek("U1");
    assert.deepStrictEqual(pk, { pending: true, phone: TEL, expiresInSec: 300, left: 5 }); noSecrets(pk, [code], "peek");
    assert.strictEqual(w.otp.peek("YOK"), null);
    const b = otpWorld({ brand: "Deneme" }); await b.otp.request("U1", TEL);
    assert.ok(/^Deneme doğrulama kodunuz: \d{6}$/.test(b.provider.outbox[0].text));
    const c = otpWorld({ site: "ilanai.info" }); await c.otp.request("U1", TEL);
    assert.ok(/^İlan AI doğrulama kodunuz: \d{6} - ilanai\.info$/.test(c.provider.outbox[0].text), c.provider.outbox[0].text);
  });

  await t("OTP: doğru kod geçer, kayıt silinir, kod TEK kullanımlık; boşluklu yazım kabul", async () => {
    const w = otpWorld(); await w.otp.request("U1", TEL); const code = lastCode(w.provider);
    assert.deepStrictEqual(w.otp.verify("U1", TEL, code.slice(0, 3) + " " + code.slice(3)), { ok: true });
    assert.strictEqual(w.otp.size(), 0); assert.strictEqual(w.otp.peek("U1"), null);
    const again = w.otp.verify("U1", TEL, code); assert.strictEqual(again.ok, false); assert.ok(!("left" in again));
    noSecrets(again, [code], "verify sonucu");
  });

  await t("OTP: 5 dk sonra süresi dolar (sahte saat)", async () => {
    const w = otpWorld(); await w.otp.request("U1", TEL); const code = lastCode(w.provider);
    w.ck.add(5 * 60000 - 1); assert.ok(w.otp.peek("U1"));
    w.ck.add(1);
    const r = w.otp.verify("U1", TEL, code); assert.strictEqual(r.ok, false); assert.ok(/süresi doldu/.test(r.error));
    assert.strictEqual(w.otp.size(), 0);
  });

  await t("OTP: en çok 5 yanlış deneme (left 4,3,2,1,0); sonra doğru kod da GEÇMEZ", async () => {
    const w = otpWorld(); await w.otp.request("U1", TEL); const code = lastCode(w.provider); const bad = wrongOf(code);
    for (const left of [4, 3, 2, 1]) { const r = w.otp.verify("U1", TEL, bad); assert.ok(r.ok === false && r.left === left, JSON.stringify(r)); }
    const last = w.otp.verify("U1", TEL, "abc"); assert.ok(last.ok === false && last.left === 0);
    assert.strictEqual(w.otp.verify("U1", TEL, code).ok, false);
    assert.strictEqual(w.otp.size(), 0);
  });

  await t("OTP: başka telefon için istenen kod diğerinde geçmez; başka uid'in kodu da geçmez", async () => {
    const w = otpWorld(); await w.otp.request("U1", TEL); const code = lastCode(w.provider);
    const r = w.otp.verify("U1", TEL2, code); assert.ok(r.ok === false && r.left === 4);
    assert.strictEqual(w.otp.verify("U2", TEL, code).ok, false);
    assert.strictEqual(w.otp.verify("U1", TEL, code).ok, true);
  });

  await t("OTP: tekrar gönderim 60 sn bekler (retryAfterSec); yeni kod eskisini geçersiz kılar", async () => {
    const w = otpWorld(); await w.otp.request("U1", TEL); const c1 = lastCode(w.provider);
    w.ck.add(20000);
    const r = await w.otp.request("U1", TEL); assert.ok(r.ok === false && r.retryAfterSec === 40, JSON.stringify(r));
    assert.strictEqual(w.provider.outbox.length, 1);
    w.ck.add(40000);
    assert.strictEqual((await w.otp.request("U1", TEL)).ok, true); const c2 = lastCode(w.provider);
    if (c1 !== c2) assert.strictEqual(w.otp.verify("U1", TEL, c1).ok, false);
    assert.strictEqual(w.otp.verify("U1", TEL, c2).ok, true);
    assert.strictEqual((await w.otp.request("U2", TEL2)).ok, true, "bekleme başka uid'i etkiledi");
  });

  await t("OTP: uid başına saatte en çok 5 gönderim; pencere kayınca yeniden açılır", async () => {
    const w = otpWorld();
    for (let i = 0; i < 5; i++) { assert.strictEqual((await w.otp.request("U1", TEL)).ok, true, "gönderim " + i); w.ck.add(61000); }
    const r = await w.otp.request("U1", TEL);
    assert.ok(r.ok === false && r.retryAfterSec === 3600 - 305, JSON.stringify(r));
    assert.strictEqual(w.provider.outbox.length, 5);
    w.ck.add((3600 - 305) * 1000);
    assert.strictEqual((await w.otp.request("U1", TEL)).ok, true);
  });

  await t("OTP: geçersiz telefon/uid ve sağlayıcı hatası → Türkçe hata, kayıt kalmaz, bekleme başlamaz", async () => {
    const w = otpWorld();
    assert.strictEqual((await w.otp.request("U1", "123")).ok, false); assert.strictEqual((await w.otp.request("", TEL)).ok, false);
    assert.strictEqual(w.otp.verify("U1", TEL, "123456").ok, false);
    const ck = clock(); let fail = true;
    const flaky = { mode: "mock", outbox: [], async send(to, text) { if (fail) throw new Error("ağ"); this.outbox.push({ to, text }); return { ok: true }; } };
    const otp = S.createOtp({ provider: flaky, now: ck.now });
    const r = await otp.request("U1", TEL); assert.ok(r.ok === false && /SMS/.test(r.error)); assert.strictEqual(otp.size(), 0);
    fail = false; assert.strictEqual((await otp.request("U1", TEL)).ok, true, "başarısız gönderim beklemeyi başlattı");
    const un = S.createOtp({ provider: S.createSmsProvider({ EIDS_MODE: "live" }), now: ck.now });
    const ur = await un.request("U1", TEL); assert.ok(ur.ok === false && /yapılandırılmadı/.test(ur.error));
    assert.throws(() => S.createOtp({}));
  });

  // ── identity: oturum adresi ──
  await t("buildLoginUrl: firmaKodu zorunlu UUID; vergiNo yalnız 10 haneli VKN ise eklenir; baseUrl geçersiz kılınabilir", () => {
    assert.strictEqual(I.buildLoginUrl({ firmaKodu: FIRMA }), "https://eids.ticaret.gov.tr/oturum?firmaKodu=" + FIRMA);
    assert.strictEqual(I.buildLoginUrl({ firmaKodu: FIRMA, vergiNo: VKN }), "https://eids.ticaret.gov.tr/oturum?firmaKodu=" + FIRMA + "&vergiNo=" + VKN);
    for (const v of ["", null, "123", "12345678901", "12345 7890", "abcdefghij"]) assert.ok(!I.buildLoginUrl({ firmaKodu: FIRMA, vergiNo: v }).includes("vergiNo"), String(v));
    assert.strictEqual(I.buildLoginUrl({ firmaKodu: FIRMA, vergiNo: VKN, baseUrl: "http://127.0.0.1:9/oturum" }), "http://127.0.0.1:9/oturum?firmaKodu=" + FIRMA + "&vergiNo=" + VKN);
    for (const bad of [undefined, "", "yok", FIRMA + "&x=1"]) assert.throws(() => I.buildLoginUrl({ firmaKodu: bad }), C.EidsInputError);
    assert.throws(() => I.buildLoginUrl({ firmaKodu: FIRMA, baseUrl: "adres değil" }), C.EidsInputError);
  });

  await t("formatGsm: 10 → 5XXXXXXXXX, 11 → 05XXXXXXXXX, 12 → 905XXXXXXXXX; bilinmeyen → 10; geçersiz numara null", () => {
    assert.strictEqual(I.formatGsm(TEL, 10), "5321234567"); assert.strictEqual(I.formatGsm(TEL, "11"), "05321234567"); assert.strictEqual(I.formatGsm(TEL, 12), "905321234567");
    for (const f of [undefined, null, "", 13, "abc"]) assert.strictEqual(I.formatGsm(TEL, f), "5321234567", String(f));
    assert.strictEqual(I.formatGsm("+90 532 123 45 67", 11), "05321234567");
    assert.strictEqual(I.formatGsm("123", 10), null);
  });

  // ── identity: state ──
  await t("state deposu: 64 hex, TEK kullanımlık, 10 dk sonra null, aynı uid'de yenisi eskisini geçersiz kılar, üst sınır", () => {
    const ck = clock(); const st = I.createStateStore({ now: ck.now });
    const a = st.issue("U1"); assert.ok(/^[0-9a-f]{64}$/.test(a)); assert.strictEqual(st.size(), 1);
    assert.strictEqual(st.consume(a), "U1"); assert.strictEqual(st.consume(a), null); assert.strictEqual(st.size(), 0);
    const b = st.issue("U1"); ck.add(600000 - 1); const c = st.issue("U2"); ck.add(1);
    assert.strictEqual(st.consume(b), null, "süresi dolan belirteç kabul edildi"); assert.strictEqual(st.consume(c), "U2");
    const d1 = st.issue("U3"), d2 = st.issue("U3"); assert.notStrictEqual(d1, d2); assert.strictEqual(st.size(), 1);
    assert.strictEqual(st.consume(d1), null); assert.strictEqual(st.consume(d2), "U3");
    for (const bad of [null, undefined, "", "x", 5, {}, "g".repeat(64), a.toUpperCase(), a + "0"]) assert.strictEqual(st.consume(bad), null);
    assert.throws(() => st.issue(""), C.EidsInputError);
    const small = I.createStateStore({ now: ck.now, max: 3, ttlMs: 1000 });
    const toks = ["A", "B", "C", "D"].map((u) => small.issue(u)); assert.strictEqual(small.size(), 3);
    assert.strictEqual(small.consume(toks[0]), null, "en eski düşmedi"); assert.strictEqual(small.consume(toks[3]), "D");
    ck.add(1000); assert.strictEqual(small.size(), 0);
  });

  await t("state deposu diskte: sunucu yeniden başlayınca (dağıtım) yarıdaki e-Devlet doğrulaması kaybolmaz; belirtecin kendisi yazılmaz; tek kullanım korunur", () => {
    const fs = require("fs"), path = require("path"), ck = clock();
    const file = path.join(fs.mkdtempSync(path.join(require("os").tmpdir(), "emlak-state-")), "s.json"), mk = () => I.createStateStore({ now: ck.now, file });
    const a = mk().issue("U1"); assert.ok(!fs.readFileSync(file, "utf8").includes(a), "belirteç diske açık yazılmış");
    assert.strictEqual(fs.statSync(file).mode & 0o777, 0o600);
    assert.strictEqual(mk().consume(a), "U1"); assert.strictEqual(mk().consume(a), null, "yeniden başlatma tek kullanımı deldi");
    const b = mk().issue("U2"); ck.add(600000); assert.strictEqual(mk().consume(b), null, "süresi dolan kabul edildi");
    fs.writeFileSync(file, "bozuk{"); assert.strictEqual(mk().size(), 0); const c = mk().issue("U3"); assert.strictEqual(mk().consume(c), "U3");
  });

  // ── identity: gövde + sınıflandırma ──
  await t("istek gövdesi: { yetkiKodu, vergiNo, gsmNo }; vergiNo boş string ASLA; GSM biçimi; hata iletisi değer taşımaz", () => {
    assert.deepStrictEqual(I.buildIdentityBody({ yetkiKodu: " YK1 ", vergiNo: "", gsmNo: "0532 123 45 67" }), { yetkiKodu: "YK1", vergiNo: null, gsmNo: TEL });
    assert.deepStrictEqual(I.buildIdentityBody({ yetkiKodu: "YK1", vergiNo: VKN, gsmNo: TEL }, 12), { yetkiKodu: "YK1", vergiNo: VKN, gsmNo: "90" + TEL });
    assert.strictEqual(JSON.parse(JSON.stringify(I.buildIdentityBody({ yetkiKodu: "YK1", gsmNo: TEL }, "11"))).vergiNo, null);
    const SECRET_YK = "gizli yetki kodu", BAD_VKN = "987654321";
    for (const bad of [{ gsmNo: TEL }, { yetkiKodu: "", gsmNo: TEL }, { yetkiKodu: SECRET_YK, gsmNo: TEL }, { yetkiKodu: "YKX-GIZLI-77", vergiNo: BAD_VKN, gsmNo: TEL }, { yetkiKodu: "YKX-GIZLI-77", gsmNo: "123" }]) {
      let err = null; try { I.buildIdentityBody(bad); } catch (e) { err = e; }
      assert.ok(err instanceof C.EidsInputError, JSON.stringify(bad)); noSecrets(err, [SECRET_YK, "YKX-GIZLI-77", BAD_VKN], "girdi hatası");
    }
  });

  await t("TB-0001…TB-0005: metinler BİREBİR + ' (TB-000X)'; iki alan adı; messages haritası geçersiz kılar", () => {
    const exact = { "TB-0001": "Beklenmeyen bir hata oluştu!", "TB-0002": "Yetki kodu hatalı veya geçerlilik süresi dolmuş!", "TB-0003": "Belirtilen firmayı temsil yetkisi bulunmamaktadır!", "TB-0004": "Provizyon numarası oluşturulurken hata oluştu!", "TB-0005": "Vergi kimlik numarası ve TC kimlik numarası eşleşmemektedir." };
    assert.deepStrictEqual(I.TB_MESSAGES, exact);
    for (const code of Object.keys(exact)) {
      for (const body of [{ hataKodu: code, hataMesaji: "x" }, { islemSonucKodu: code, islemSonucMesaji: "x" }, { data: { hataKodu: code } }, { hataKodu: code.toLowerCase() }, { hataKodu: code, kullaniciKodu: KOD }]) {
        const r = I.classifyIdentity({ httpStatus: 200, body });
        assert.deepStrictEqual(r, { ok: false, code, httpStatus: 200, userMessage: exact[code] + " (" + code + ")", retryable: false, alarm: null }, JSON.stringify(body));
      }
      assert.strictEqual(I.classifyIdentity({ httpStatus: 400, body: { hataKodu: code } }).code, code);
    }
    assert.strictEqual(I.classifyIdentity({ httpStatus: 200, body: { hataKodu: "TB-0002" } }, { "TB-0002": "Özel metin" }).userMessage, "Özel metin (TB-0002)");
    const unk = I.classifyIdentity({ httpStatus: 200, body: { islemSonucKodu: "TB-0099" } });
    assert.ok(unk.code === "UNKNOWN" && unk.alarm && unk.retryable === false);
  });

  await t("sınıflandırma: başarı, 401/403/404 alarm, 5xx/ağ/zaman aşımı genel mesaj, tanınmayan UNKNOWN+alarm; ad/soyad ASLA dönmez", () => {
    for (const body of [{ kullaniciKodu: KOD }, { kullaniciKodu: KOD, hataKodu: "", hataMesaji: null }, { kullaniciKodu: KOD, islemSonucKodu: "0", islemSonucMesaji: "Başarılı" }, { data: { kullaniciKodu: KOD, ad: "AYŞE", soyad: "YILMAZ" } }, { kullaniciKodu: KOD, ad: "AYŞE", soyad: "YILMAZ", tcKimlikNo: "10000000146" }]) {
      const r = I.classifyIdentity({ httpStatus: 200, body });
      assert.deepStrictEqual(r, { ok: true, kullaniciKodu: KOD }, JSON.stringify(body));
    }
    const f = (raw) => I.classifyIdentity(raw);
    for (const st of [401, 403]) { const r = f({ httpStatus: st, body: { hataKodu: "TB-0002" } }); assert.ok(r.ok === false && r.code === "HTTP-" + st && r.httpStatus === st && r.alarm && /IP/.test(r.alarm) && r.userMessage === I.GENERIC_MESSAGE && r.retryable === false, String(st)); }
    const nf = f({ httpStatus: 404, body: null }); assert.ok(nf.code === "HTTP-404" && nf.alarm && /EIDS_KULLANICI_URL/.test(nf.alarm));
    for (const st of [500, 502, 503, 504]) { const r = f({ httpStatus: st, body: null }); assert.ok(r.code === "HTTP-" + st && r.alarm === null && r.userMessage === I.RETRY_MESSAGE && r.retryable === false, String(st)); }
    assert.deepStrictEqual(f({ networkError: "TIMEOUT" }), { ok: false, code: "TIMEOUT", httpStatus: null, userMessage: I.RETRY_MESSAGE, retryable: false, alarm: null });
    for (const n of ["RESET", "UNREACHABLE"]) assert.strictEqual(f({ networkError: n }).code, "NETWORK");
    for (const raw of [{ httpStatus: 200, body: null }, { httpStatus: 200, body: {} }, { httpStatus: 200, body: { kullaniciKodu: "uuid-degil" } }, { httpStatus: 200, body: [KOD] }, { httpStatus: 201, body: { kullaniciKodu: KOD } }, { httpStatus: 400, body: { mesaj: "x" } }, {}, null]) {
      const r = f(raw); assert.ok(r.ok === false && r.code === "UNKNOWN" && r.alarm && r.userMessage === I.GENERIC_MESSAGE, JSON.stringify(raw));
    }
    assert.ok(/tekrar deneyin/.test(I.RETRY_MESSAGE));
  });

  // ── identity: mock + fabrika ──
  await t("Mock: önek senaryoları (TB000N, HTTP401/403/500, TIMEOUT); başarıda yetkiKodu'ndan türeyen SABİT v4 UUID; ad/soyad yok", async () => {
    const m = new I.MockIdentityClient(); assert.strictEqual(m.mode, "mock");
    const call = (yk, extra) => m.getKullaniciKodu(Object.assign({ yetkiKodu: yk, gsmNo: TEL }, extra || {}));
    for (let n = 1; n <= 5; n++) { const r = await call("TB000" + n + "-abc"); assert.ok(r.ok === false && r.code === "TB-000" + n && r.userMessage === I.TB_MESSAGES["TB-000" + n] + " (TB-000" + n + ")"); }
    for (const st of [401, 403]) { const r = await call("HTTP" + st + "x"); assert.ok(r.code === "HTTP-" + st && r.alarm); }
    assert.strictEqual((await call("HTTP500")).code, "HTTP-500"); assert.strictEqual((await call("TIMEOUT-1")).code, "TIMEOUT");
    const a = await call("YETKI-ABC-1"), b = await call("YETKI-ABC-1", { vergiNo: VKN }), c = await call("YETKI-ABC-2");
    assert.deepStrictEqual(Object.keys(a).sort(), ["kullaniciKodu", "ok"]);
    assert.ok(a.ok && C.UUID.test(a.kullaniciKodu) && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(a.kullaniciKodu), a.kullaniciKodu);
    assert.strictEqual(a.kullaniciKodu, b.kullaniciKodu); assert.notStrictEqual(a.kullaniciKodu, c.kullaniciKodu);
    assert.ok(!/ad|soyad|MOCK/i.test(JSON.stringify(a).replace("kullaniciKodu", "")));
    assert.deepStrictEqual(m.requests[m.requests.length - 2], { yetkiKodu: "YETKI-ABC-1", vergiNo: VKN, gsmNo: TEL });
    assert.strictEqual(m.requests[0].vergiNo, null);
    await assert.rejects(() => call(""), C.EidsInputError); await assert.rejects(() => m.getKullaniciKodu({ yetkiKodu: "x", gsmNo: "1" }), C.EidsInputError);
    for (let i = 0; i < 60; i++) await call("Y" + i); assert.strictEqual(m.requests.length, 50);
  });

  await t("fabrika: varsayılan MOCK; canlı yalnız EIDS_MODE=live + EIDS_API_USER/PASS; eksikse EidsInputError; GSM biçimi ENV'den", async () => {
    assert.strictEqual(I.createIdentityClient({}).mode, "mock"); assert.strictEqual(I.createIdentityClient({ EIDS_MODE: "bilinmeyen" }).mode, "mock");
    assert.throws(() => I.createIdentityClient({ EIDS_MODE: "live" }), C.EidsInputError);
    assert.throws(() => I.createIdentityClient({ EIDS_MODE: "live", EIDS_API_USER: USER }), C.EidsInputError);
    const live = I.createIdentityClient({ EIDS_MODE: "live", EIDS_API_USER: USER, EIDS_API_PASS: PASS });
    assert.strictEqual(live.mode, "live"); assert.strictEqual(live.baseUrl, "https://ws.gtb.gov.tr:8443/EidsApi/Kullanici/GetKullaniciKodu"); assert.strictEqual(live.timeoutMs, 30000);
    assert.strictEqual(I.createIdentityClient({ EIDS_MODE: "live", EIDS_API_USER: USER, EIDS_API_PASS: PASS, EIDS_KULLANICI_URL: "http://127.0.0.1:9/k" }).baseUrl, "http://127.0.0.1:9/k");
    noSecrets(live, [PASS, B64], "canlı istemci nesnesi");
    const m12 = I.createIdentityClient({ EIDS_GSM_FORMAT: "12" }); await m12.getKullaniciKodu({ yetkiKodu: "Y", gsmNo: TEL });
    assert.strictEqual(m12.requests[0].gsmNo, "90" + TEL);
  });

  // ── Live istemci: YEREL saplama sunucu (127.0.0.1) ──
  const seen = [];
  const stub = http.createServer((req, res) => {
    let raw = ""; req.on("data", (c) => (raw += c));
    req.on("end", () => {
      let body = null; try { body = JSON.parse(raw); } catch (e) { /* */ }
      seen.push({ method: req.method, url: req.url, headers: req.headers, body });
      const yk = (body && body.yetkiKodu) || "";
      const send = (st, obj) => { res.writeHead(st, { "Content-Type": "application/json" }); res.end(obj == null ? "" : JSON.stringify(obj)); };
      if (yk === "OK-HATA") return send(200, { kullaniciKodu: KOD, ad: "AYŞE", soyad: "YILMAZ", hataKodu: null, hataMesaji: null });
      if (yk === "OK-ISLEM") return send(200, { kullaniciKodu: KOD, ad: "AYŞE", soyad: "YILMAZ", islemSonucKodu: "", islemSonucMesaji: "" });
      if (yk === "TB2-HATA") return send(200, { hataKodu: "TB-0002", hataMesaji: "Yetki kodu hatalı veya geçerlilik süresi dolmuş!" });
      if (yk === "TB5-ISLEM") return send(200, { islemSonucKodu: "TB-0005", islemSonucMesaji: "x", ad: "AYŞE", soyad: "YILMAZ" });
      if (yk === "H401") return send(401, null);
      if (yk === "H403") return send(403, { message: "Forbidden" });
      if (yk === "H404") return send(404, null);
      if (yk === "H500") return send(500, null);
      if (yk === "ASILI") return; // yanıt yok → istemci zaman aşımı
      send(200, { durum: "tanınmayan" });
    });
  });
  await new Promise((r) => stub.listen(0, "127.0.0.1", r));
  const base = "http://127.0.0.1:" + stub.address().port + "/EidsApi/Kullanici/GetKullaniciKodu";
  const mkLive = (o) => new I.LiveIdentityClient(Object.assign({ baseUrl: base, username: USER, password: PASS, timeoutMs: 400 }, o || {}));
  const SECRETS = [PASS, B64, VKN, "AYŞE", "YILMAZ"];

  await t("Live: POST, Basic Auth başlığı, utf-8 JSON gövde { yetkiKodu, vergiNo, gsmNo }; gerçek kişide vergiNo null", async () => {
    seen.length = 0;
    const r = await mkLive().getKullaniciKodu({ yetkiKodu: "OK-HATA", vergiNo: "", gsmNo: "0532 123 45 67" });
    assert.deepStrictEqual(r, { ok: true, kullaniciKodu: KOD });
    const q = seen[0];
    assert.strictEqual(q.method, "POST"); assert.strictEqual(q.url, "/EidsApi/Kullanici/GetKullaniciKodu");
    assert.strictEqual(q.headers["content-type"], "application/json");
    assert.strictEqual(q.headers.authorization, "Basic " + B64);
    assert.deepStrictEqual(q.body, { yetkiKodu: "OK-HATA", vergiNo: null, gsmNo: TEL });
    seen.length = 0;
    await mkLive({ gsmFormat: 11 }).getKullaniciKodu({ yetkiKodu: "OK-ISLEM", vergiNo: VKN, gsmNo: TEL });
    assert.deepStrictEqual(seen[0].body, { yetkiKodu: "OK-ISLEM", vergiNo: VKN, gsmNo: "0" + TEL });
  });

  await t("Live: iki alan adı da okunur (hataKodu / islemSonucKodu); ad/soyad sonuçta YOK", async () => {
    const live = mkLive();
    for (const yk of ["OK-HATA", "OK-ISLEM"]) { const r = await live.getKullaniciKodu({ yetkiKodu: yk, vergiNo: VKN, gsmNo: TEL }); assert.deepStrictEqual(Object.keys(r).sort(), ["kullaniciKodu", "ok"]); noSecrets(r, SECRETS.concat([yk]), "başarı sonucu"); }
    const a = await live.getKullaniciKodu({ yetkiKodu: "TB2-HATA", gsmNo: TEL });
    assert.deepStrictEqual(a, { ok: false, code: "TB-0002", httpStatus: 200, userMessage: "Yetki kodu hatalı veya geçerlilik süresi dolmuş! (TB-0002)", retryable: false, alarm: null });
    const b = await live.getKullaniciKodu({ yetkiKodu: "TB5-ISLEM", vergiNo: VKN, gsmNo: TEL });
    assert.strictEqual(b.userMessage, "Vergi kimlik numarası ve TC kimlik numarası eşleşmemektedir. (TB-0005)"); noSecrets(b, SECRETS.concat(["TB5-ISLEM"]), "hata sonucu");
  });

  await t("Live: 401/403/404 → alarm; 500 → genel mesaj; tanınmayan → UNKNOWN; hiçbir sonuçta parola/Authorization/yetkiKodu/VKN yok", async () => {
    const live = mkLive();
    const exp = { H401: "HTTP-401", H403: "HTTP-403", H404: "HTTP-404", H500: "HTTP-500", BASKA: "UNKNOWN" };
    for (const yk of Object.keys(exp)) {
      const marker = yk;
      const r = await live.getKullaniciKodu({ yetkiKodu: marker, vergiNo: VKN, gsmNo: TEL });
      assert.ok(r.ok === false && r.code === exp[yk] && r.retryable === false, JSON.stringify(r));
      assert.strictEqual(!!r.alarm, yk !== "H500", yk);
      assert.deepStrictEqual(Object.keys(r).sort(), ["alarm", "code", "httpStatus", "ok", "retryable", "userMessage"]);
      noSecrets(r, [PASS, B64, VKN, "Basic ", TEL].concat(yk === "BASKA" ? ["BASKA"] : []), "sonuç " + yk);
    }
  });

  await t("Live: yanıt gelmezse zaman aşımı → TIMEOUT (OTOMATİK TEKRAR YOK); bağlantı reddi → NETWORK", async () => {
    seen.length = 0;
    const t0 = Date.now();
    const r = await mkLive({ timeoutMs: 250 }).getKullaniciKodu({ yetkiKodu: "ASILI", vergiNo: VKN, gsmNo: TEL });
    assert.deepStrictEqual(r, { ok: false, code: "TIMEOUT", httpStatus: null, userMessage: I.RETRY_MESSAGE, retryable: false, alarm: null });
    assert.ok(Date.now() - t0 < 2000);
    await new Promise((x) => setTimeout(x, 150));
    assert.strictEqual(seen.filter((q) => q.body && q.body.yetkiKodu === "ASILI").length, 1, "istek tekrarlandı");
    const dead = http.createServer(); await new Promise((x) => dead.listen(0, "127.0.0.1", x)); const port = dead.address().port; await new Promise((x) => dead.close(x));
    const n = await mkLive({ baseUrl: "http://127.0.0.1:" + port + "/x" }).getKullaniciKodu({ yetkiKodu: "OK-HATA", gsmNo: TEL });
    assert.ok(n.ok === false && n.code === "NETWORK" && n.retryable === false); noSecrets(n, [PASS, B64, "OK-HATA"], "ağ hatası sonucu");
  });

  await t("Live: geçersiz girdi ağa HİÇ çıkmaz; yakalanan hatada ve istemci nesnesinde parola/yetkiKodu/VKN yok", async () => {
    const live = mkLive(); const before = seen.length; const YK = "YK-COK-GIZLI-42", BADVKN = "55555";
    for (const bad of [{ yetkiKodu: "", gsmNo: TEL }, { yetkiKodu: YK, vergiNo: BADVKN, gsmNo: TEL }, { yetkiKodu: YK, vergiNo: VKN, gsmNo: "0212 123 45 67" }, null]) {
      let err = null; try { await live.getKullaniciKodu(bad); } catch (e) { err = e; }
      assert.ok(err instanceof C.EidsInputError, JSON.stringify(bad)); noSecrets(err, [PASS, B64, YK, BADVKN, VKN], "yakalanan hata");
    }
    assert.strictEqual(seen.length, before, "geçersiz girdi saplamaya ulaştı");
    noSecrets(live, [PASS, B64], "istemci nesnesi"); assert.ok(!Object.keys(live).includes("_auth"));
    let cerr = null; try { new I.LiveIdentityClient({ baseUrl: base, username: USER }); } catch (e) { cerr = e; }
    assert.ok(cerr instanceof C.EidsInputError); noSecrets(cerr, [USER], "kurucu hatası");
  });

  stub.close();
  console.log(`\n${passed} geçti, ${failures.length} başarısız`);
  if (failures.length) { console.log("Başarısız: " + failures.join(" | ")); process.exit(1); }
  process.exit(0);
})();
