/**
 * İlan AI — e-posta testleri:  node tests/mail.test.js  (npm test içinde)
 * Yalnız 127.0.0.1'deki sahte SMTP sunucusuna (tests/fake-smtp.js) bağlanır; hiçbir gerçek sunucuya istek atılmaz.
 *  A) mail.js birim: yapılandırma, başlık enjeksiyonu, RFC 2047, yeniden deneme, kalıcı hata, TLS (örtük + STARTTLS)
 *  B) e-posta AYARSIZ sunucu: dürüst yanıtlar, hiçbir şey kuyruğa girmez
 *  C) e-posta AYARLI sunucu (MAIL_TEST_PLAIN=1): şifre sıfırlama, yeni mesaj bildirimi, kayıtlı arama özeti, yönetici uçları
 *  D) günlük/çıktı: jeton, tam adres, parola yok
 */
"use strict";
const { spawn, execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const assert = require("assert");
const FAKE = require("./fake-smtp.js");
const MAIL = require("../mail.js");

const ROOT = path.join(__dirname, "..");
const ADMIN_PASS = "mail-test-admin-1";
const SMTP_USER = "smtp-kullanici-7391", SMTP_PASS = "smtp-parola-gizli-5527";
const ADMIN_EMAIL = "yonetici.deneme@yonetim-ornek.test";

let passed = 0;
const failures = [];
async function t(name, fn) {
  try { await fn(); passed++; console.log("  ✓ " + name); }
  catch (e) { failures.push(name); console.log("  ✗ " + name + "\n      " + (e && e.stack ? e.stack.split("\n").slice(0, 3).join("\n      ") : e)); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sendP = (m, msg) => new Promise((resolve) => { if (!m.send(msg, (err) => resolve(err || null))) resolve(new Error("kuyruğa alınmadı")); });

// Sunucu süreci yardımcıları
function boot(env) {
  const port = 4100 + Math.floor(Math.random() * 800);
  const data = env.DATA_DIR || fs.mkdtempSync(path.join(os.tmpdir(), "emlak-mail-"));
  const srv = spawn("node", ["server.js"], {
    cwd: ROOT, stdio: ["ignore", "pipe", "pipe"],
    env: Object.assign({}, process.env, { PORT: String(port), DATA_DIR: data, ADMIN_PASS, FX_AUTO: "0", EIDS_MODE: "mock",
      SMTP_HOST: "", SMTP_PORT: "", SMTP_USER: "", SMTP_PASS: "", MAIL_FROM: "", MAIL_TEST_PLAIN: "", ADMIN_EMAIL: "" }, env),
  });
  const o = { port, data, base: `http://127.0.0.1:${port}/`, log: "", srv };
  srv.stdout.on("data", (d) => { o.log += d; }); srv.stderr.on("data", (d) => { o.log += d; });
  o.stop = () => new Promise((r) => { if (srv.exitCode !== null || srv.signalCode) return r(); srv.once("exit", () => r()); try { srv.kill(); } catch (e) { r(); } });
  o.call = async (p, opts = {}, headers = {}) => {
    const r = await fetch(o.base + p, Object.assign({ redirect: "manual", headers: Object.assign({ "Content-Type": "application/json" }, headers) }, opts));
    const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch (e) { /* html */ }
    return { s: r.status, j, text };
  };
  o.post = (p, body, h) => o.call(p, { method: "POST", body: JSON.stringify(body || {}) }, h);
  o.ready = async () => {
    for (let i = 0; i < 80; i++) {
      try { const r = await fetch(o.base + "api/ai/status"); if (r.ok) return; } catch (e) { /* henüz değil */ }
      await sleep(200);
    }
    throw new Error("Sunucu açılmadı:\n" + o.log);
  };
  return o;
}
let ipN = 0;
const ip = () => ({ "X-Forwarded-For": "9.8." + Math.floor(++ipN / 250) + "." + (ipN % 250) });

(async () => {
  console.log("İlan AI e-posta testi");
  const servers = [], smtps = [];
  const cleanup = async (code) => {
    for (const s of servers) { try { await s.stop(); } catch (e) { /* kapalı */ } try { fs.rmSync(s.data, { recursive: true, force: true }); } catch (e) { /* temizlik */ } }
    for (const s of smtps) { try { await s.close(); } catch (e) { /* kapalı */ } }
    process.exit(code);
  };

  // ───────────────────────── A) mail.js birim ─────────────────────────
  const envOf = (port, extra) => Object.assign({ SMTP_HOST: "127.0.0.1", SMTP_PORT: String(port), SMTP_USER, SMTP_PASS, MAIL_FROM: "bildirim@ilanai-ornek.test", MAIL_TEST_PLAIN: "1" }, extra || {});
  const quiet = { log: () => {}, fromName: "İlan AI", retryDelays: [40, 40], timeoutMs: 4000 };

  await t("mail.js: ayar yoksa ready() false, hiçbir şey kuyruğa girmez, eksik değişken ADLARI raporlanır", async () => {
    const m = MAIL.create({}, quiet);
    assert.strictEqual(m.ready(), false);
    assert.strictEqual(m.send({ to: "a@b.test", subject: "x", text: "y" }), false);
    const st = m.status();
    assert.strictEqual(st.configured, false);
    assert.deepStrictEqual(st.missing, ["SMTP_HOST", "SMTP_USER", "SMTP_PASS", "MAIL_FROM"]);
    assert.strictEqual(st.queue, 0);
    // biri eksik → yine kapalı
    assert.strictEqual(MAIL.create({ SMTP_HOST: "h", SMTP_USER: "u" }, quiet).ready(), false);
    // MAIL_TEST_PLAIN yalnız yerel host'ta geçerli: başka host'ta yok sayılır (STARTTLS zorunlu kalır)
    assert.strictEqual(MAIL.create({ SMTP_HOST: "smtp.ornek.test", SMTP_USER: "u", SMTP_PASS: "p", MAIL_FROM: "a@b.test", MAIL_TEST_PLAIN: "1" }, quiet).status().secure, "starttls");
    assert.strictEqual(MAIL.create({ SMTP_HOST: "smtp.ornek.test", SMTP_PORT: "465", SMTP_USER: "u", SMTP_PASS: "p", MAIL_FROM: "a@b.test" }, quiet).status().secure, "tls");
  });

  const plain = await FAKE.start(); smtps.push(plain);
  await t("mail.js: başlık enjeksiyonu (konu ve adda CR/LF) yeni başlık üretmez; Türkçe konu RFC 2047; düz metin + HTML", async () => {
    const m = MAIL.create(envOf(plain.port), quiet);
    const body = MAIL.compose({ heading: "Başlık ğüşiöç", blocks: [{ p: "Şu çok güzel İĞÜŞÖÇ" }, { link: { label: "Aç", url: "https://www.ornek.test/x#t=1" } }, { link: { label: "kötü", url: "javascript:alert(1)" } }], footer: "alt" });
    const err = await sendP(m, { to: "alici@ornek-posta.test", toName: "Ayşe\r\nX-Kotu: 1", subject: "Merhaba şğü\r\nBcc: kotu@example.com\nX-Baska: 2", text: body.text, html: body.html, kind: "deneme" });
    assert.strictEqual(err, null, String(err));
    const msg = plain.messages[plain.messages.length - 1];
    assert.deepStrictEqual(msg.to, ["alici@ornek-posta.test"], "zarf alıcısı yalnız asıl adres olmalı");
    ["bcc", "x-kotu", "x-baska", "cc"].forEach((h) => assert.ok(msg.headerNames.indexOf(h) < 0, h + " başlığı oluştu"));
    assert.deepStrictEqual(msg.headerNames.filter((h) => h === "subject" || h === "to" || h === "from").sort(), ["from", "subject", "to"]);
    assert.ok(/^=\?UTF-8\?B\?/.test(msg.headers.subject), "konu kodlanmamış: " + msg.headers.subject);
    assert.ok(msg.subject.indexOf("Merhaba şğü") === 0, msg.subject);
    assert.ok(msg.text.indexOf("Şu çok güzel İĞÜŞÖÇ") >= 0 && msg.html.indexOf("Şu çok güzel İĞÜŞÖÇ") >= 0, "UTF-8 gövde bozuldu");
    assert.ok(/multipart\/alternative/.test(msg.headers["content-type"]));
    assert.ok(msg.html.indexOf("javascript:") < 0 && msg.text.indexOf("javascript:") < 0, "güvensiz bağlantı gövdeye girdi");
    assert.ok(!/<img|<script|<link|src=/i.test(msg.html), "HTML'de dış kaynak/izleme var");
    assert.ok(msg.headers.from.indexOf("<bildirim@ilanai-ornek.test>") >= 0);
    // geçersiz alıcı (adres içinde satır sonu) kuyruğa girmez
    assert.strictEqual(m.send({ to: "a@b.test\r\nRCPT TO:<kotu@example.com>", subject: "x", text: "y" }), false);
  });

  await t("mail.js: geçici hatada yeniden dener ve teslim eder; kalıcı hatada denemez; hata metninde tam adres ve parola yok", async () => {
    const flaky = await FAKE.start({ failData: 1 }); smtps.push(flaky);
    const m = MAIL.create(envOf(flaky.port), quiet);
    const err = await sendP(m, { to: "alici@ornek-posta.test", subject: "tekrar", text: "gövde", kind: "deneme" });
    assert.strictEqual(err, null, String(err));
    assert.strictEqual(flaky.dataAttempts, 2); assert.strictEqual(flaky.messages.length, 1);
    assert.strictEqual(m.status().sent, 1); assert.strictEqual(m.status().queue, 0);
    const rej = await FAKE.start({ rejectRcpt: "yok" }); smtps.push(rej);
    const lines = [];
    const m2 = MAIL.create(envOf(rej.port), Object.assign({}, quiet, { log: (l) => lines.push(l) }));
    const err2 = await sendP(m2, { to: "yok.kisi@ornek-posta.test", subject: "x", text: "y", kind: "deneme" });
    assert.ok(err2, "kalıcı hata bildirilmedi");
    assert.strictEqual(rej.connections, 1, "kalıcı hatada yeniden denendi");
    const st = m2.status();
    assert.strictEqual(st.failed, 1); assert.ok(st.lastError && st.lastError.final);
    const all = JSON.stringify(st) + lines.join("\n") + String(err2.message);
    assert.ok(all.indexOf("yok.kisi@ornek-posta.test") < 0, "tam adres sızdı: " + all);
    assert.ok(all.indexOf(SMTP_PASS) < 0 && all.indexOf(SMTP_USER) < 0, "kimlik bilgisi sızdı");
    assert.ok(/y\*\*\*@o\*\*\*\.test/.test(all), "maskeli adres yok: " + all);
    // kimlik doğrulama hatası: kalıcı, parola/kullanıcı metne girmez
    const af = await FAKE.start({ authFail: true }); smtps.push(af);
    const m3 = MAIL.create(envOf(af.port), quiet);
    const err3 = await sendP(m3, { to: "alici@ornek-posta.test", subject: "x", text: "y" });
    assert.ok(err3 && /535/.test(err3.message)); assert.strictEqual(af.connections, 1);
    assert.ok(JSON.stringify(m3.status()).indexOf(SMTP_PASS) < 0);
  });

  await t("mail.js: IPv4+IPv6 adresli sunucuda (smtp.gmail.com) adres başına süre Node'un 250 ms varsayılanından uzun; bağlantı hatası kodunu yazar", async () => {
    const net = require("net"); const orig = net.connect; const seen = [];
    const srv = await FAKE.start({}); smtps.push(srv);
    net.connect = function (o) { seen.push(o); return orig.apply(net, arguments); };
    try {
      const err = await sendP(MAIL.create(envOf(srv.port), quiet), { to: "alici@ornek-posta.test", subject: "x", text: "y" });
      assert.strictEqual(err, null, String(err));
      assert.ok(seen.length && seen.every((o) => o.autoSelectFamilyAttemptTimeout >= 1000), "adres başına süre: " + JSON.stringify(seen));
    } finally { net.connect = orig; }
    const bos = await new Promise((ok) => { const x = net.createServer(); x.listen(0, "127.0.0.1", () => { const p = x.address().port; x.close(() => ok(p)); }); });
    const e2 = await sendP(MAIL.create(envOf(bos), quiet), { to: "alici@ornek-posta.test", subject: "x", text: "y" });
    assert.ok(e2 && /sunucuya bağlanılamadı \(ECONNREFUSED\)/.test(e2.message), String(e2 && e2.message));
  });

  await t("mail.js: düz metin sunucuda (STARTTLS yok) kimlik doğrulamayı REDDEDER; test bayrağı olmadan parola gitmez", async () => {
    const p2 = await FAKE.start(); smtps.push(p2);
    const m = MAIL.create(envOf(p2.port, { MAIL_TEST_PLAIN: "" }), quiet);
    const err = await sendP(m, { to: "alici@ornek-posta.test", subject: "x", text: "y" });
    assert.ok(err && /STARTTLS/.test(err.message), String(err));
    assert.strictEqual(p2.sawPlainAuth, false, "düz metin bağlantıda AUTH gönderildi");
    assert.strictEqual(p2.messages.length, 0); assert.strictEqual(p2.connections, 1, "tekrar denendi");
  });

  // TLS: yerelde üretilen kendinden imzalı sertifika (openssl yoksa atlanır)
  let cert = null;
  try {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "emlak-mail-tls-"));
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", path.join(dir, "k.pem"), "-out", path.join(dir, "c.pem"), "-days", "2",
      "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost"], { stdio: "ignore" });
    cert = { key: fs.readFileSync(path.join(dir, "k.pem")), cert: fs.readFileSync(path.join(dir, "c.pem")) };
    fs.rmSync(dir, { recursive: true, force: true });
  } catch (e) { console.log("  - TLS testleri atlandı (openssl yok)"); }
  if (cert) {
    const tlsEnv = (port) => envOf(port, { SMTP_HOST: "localhost", MAIL_TEST_PLAIN: "" });
    await t("mail.js: STARTTLS — şifreli kanala geçer, kimlik yalnız TLS içinde gider, ileti teslim edilir", async () => {
      const s = await FAKE.start({ tls: cert }); smtps.push(s);
      const m = MAIL.create(tlsEnv(s.port), Object.assign({}, quiet, { tls: { ca: cert.cert } }));
      assert.strictEqual(m.status().secure, "starttls");
      const err = await sendP(m, { to: "alici@ornek-posta.test", subject: "tls", text: "gövde" });
      assert.strictEqual(err, null, String(err));
      assert.strictEqual(s.messages.length, 1); assert.strictEqual(s.messages[0].secure, true);
      assert.strictEqual(s.sawPlainAuth, false);
      // AUTH LOGIN yolu
      const s2 = await FAKE.start({ tls: cert, loginOnly: true }); smtps.push(s2);
      const m2 = MAIL.create(tlsEnv(s2.port), Object.assign({}, quiet, { tls: { ca: cert.cert } }));
      assert.strictEqual(await sendP(m2, { to: "alici@ornek-posta.test", subject: "login", text: "gövde" }), null);
      assert.strictEqual(s2.messages.length, 1); assert.strictEqual(s2.sawPlainAuth, false);
    });
    await t("mail.js: örtük TLS — teslim eder; güvenilmeyen sertifikada bağlanmaz ve kimlik göndermez", async () => {
      const s = await FAKE.start({ tls: cert, implicit: true }); smtps.push(s);
      const m = MAIL.create(tlsEnv(s.port), Object.assign({}, quiet, { implicitTls: true, tls: { ca: cert.cert } }));
      assert.strictEqual(m.status().secure, "tls");
      assert.strictEqual(await sendP(m, { to: "alici@ornek-posta.test", subject: "tls", text: "gövde" }), null);
      assert.strictEqual(s.messages.length, 1);
      // CA verilmezse (gerçek hayattaki doğrulama) kendinden imzalı sertifika reddedilir — STARTTLS'te de
      const s2 = await FAKE.start({ tls: cert }); smtps.push(s2);
      const m2 = MAIL.create(tlsEnv(s2.port), Object.assign({}, quiet, { maxAttempts: 1 }));
      const err = await sendP(m2, { to: "alici@ornek-posta.test", subject: "x", text: "y" });
      assert.ok(err, "güvenilmeyen sertifika kabul edildi");
      assert.strictEqual(s2.messages.length, 0); assert.strictEqual(s2.sawPlainAuth, false);
      const m3 = MAIL.create(tlsEnv(s.port), Object.assign({}, quiet, { implicitTls: true, maxAttempts: 1 }));
      assert.ok(await sendP(m3, { to: "alici@ornek-posta.test", subject: "x", text: "y" }), "örtük TLS'te güvenilmeyen sertifika kabul edildi");
      assert.strictEqual(s.messages.length, 1);
    });
  }

  // ───────────────────────── B) e-posta AYARSIZ sunucu ─────────────────────────
  const off = boot({ EIDS_ALLOW_MOCK_PUBLISH: "1", SMS_TEST_ECHO: "1", LISTINGS_PUBLISH_ENABLED: "true" }); servers.push(off);
  try { await off.ready(); } catch (e) { console.log(String(e)); return cleanup(1); }
  const stamp = Date.now().toString(36);
  const reg = async (S, tag, extra) => {
    const email = `${tag}.${stamp}@uye-ornek.test`;
    const r = await S.post("api/auth/register", Object.assign({ name: "Üye " + tag, email, phone: "05321112233", password: "Sifre12345!", consent: true }, extra || {}), ip());
    assert.strictEqual(r.s, 200, JSON.stringify(r.j));
    return { email, token: r.j.token, uid: r.j.user.uid, h: { "X-User-Token": r.j.token }, user: r.j.user };
  };

  await t("ayarsız: mail.js, ai-denetim.js ve test dosyaları yayında değil (404)", async () => {
    for (const p of ["mail.js", "ai-denetim.js", "tests/fake-smtp.js", "tests/mail.test.js"]) assert.strictEqual((await off.call(p)).s, 404, p);
  });
  await t("ayarsız: şifremi unuttum DÜRÜST yanıt verir (kayıtlı/kayıtsız adres aynı), hiçbir şey kuyruğa girmez", async () => {
    const u = await reg(off, "kapali");
    const a = await off.post("api/auth/forgot", { email: u.email }, ip());
    const b = await off.post("api/auth/forgot", { email: "hic.yok." + stamp + "@uye-ornek.test" }, ip());
    assert.strictEqual(a.s, 503); assert.strictEqual(b.s, 503);
    assert.deepStrictEqual(a.j, b.j, "yanıt hesabın varlığına göre değişiyor");
    assert.ok(/kullanılamıyor/.test(a.j.error) && a.j.error.indexOf("gesmarketim@gmail.com") >= 0, a.j.error);
    assert.ok(!/gönderildi/.test(a.j.error));
    assert.strictEqual((await off.call("api/site/status")).j.mail, false);
    const users = JSON.parse(fs.readFileSync(path.join(off.data, "users.json"), "utf8"));
    assert.ok(users.every((x) => !x.reset), "ayar yokken sıfırlama kaydı açıldı");
    const adm = (await off.post("api/login", { pass: ADMIN_PASS })).j.token;
    const st = (await off.call("api/admin/mail/status", {}, { "X-Admin-Token": adm })).j;
    assert.strictEqual(st.configured, false); assert.strictEqual(st.queue, 0); assert.strictEqual(st.sent, 0);
    assert.strictEqual((await off.post("api/admin/mail/test", {}, { "X-Admin-Token": adm })).s, 503);
    assert.strictEqual((await off.post("api/admin/mail/alerts-run", {}, { "X-Admin-Token": adm })).j.queued, 0);
  });
  await t("ayarsız: kayıtlı arama bildirimi açılamaz (503), tercih kaydedilir, mesaj tercihi varsayılan açık", async () => {
    const u = await reg(off, "kapali2");
    assert.strictEqual(u.user.notify.messages, true);
    assert.strictEqual((await off.post("api/my/searches", { name: "Arama", qs: "category=satilik" }, u.h)).s, 200);
    const list = (await off.call("api/my/searches", {}, u.h)).j;
    assert.strictEqual(list.mailReady, false); assert.strictEqual(list.searches[0].alert.on, false, "bildirim varsayılan KAPALI olmalı");
    const r = await off.post("api/my/searches", { sid: list.searches[0].sid, action: "alert", on: true }, u.h);
    assert.strictEqual(r.s, 503); assert.ok(/kullanılamıyor/.test(r.j.error));
    assert.strictEqual((await off.call("api/my/searches", {}, u.h)).j.searches[0].alert.on, false);
    const up = await off.post("api/auth/update", { notifyMessages: false }, u.h);
    assert.strictEqual(up.j.user.notify.messages, false);
  });
  await off.stop();

  // ───────────────────────── C) e-posta AYARLI sunucu ─────────────────────────
  const smtp = await FAKE.start(); smtps.push(smtp);
  const onEnv = { EIDS_ALLOW_MOCK_PUBLISH: "1", SMS_TEST_ECHO: "1", LISTINGS_PUBLISH_ENABLED: "true", ADMIN_EMAIL,
    SMTP_HOST: "127.0.0.1", SMTP_PORT: String(smtp.port), SMTP_USER, SMTP_PASS, MAIL_FROM: "bildirim@ilanai-ornek.test", MAIL_TEST_PLAIN: "1" };
  let on = boot(onEnv); servers.push(on);
  try { await on.ready(); } catch (e) { console.log(String(e)); return cleanup(1); }
  const SITE = "https://www.ilanai.info";
  const mailsTo = (addr) => smtp.messages.filter((m) => m.to.indexOf(addr) >= 0);
  const tokenOf = (msg) => { const m = /sifre-sifirla\.html#t=([A-Za-z0-9_-]{40,64})/.exec(msg.text); assert.ok(m, "bağlantıda jeton yok: " + msg.text); return m[1]; };
  const tokens = [];
  const adm = (await on.post("api/login", { pass: ADMIN_PASS })).j.token;
  const hAdm = { "X-Admin-Token": adm };

  const S = await reg(on, "satici"), A = await reg(on, "alici"), O = await reg(on, "diger"), X = await reg(on, "suresi");

  await t("şifremi unuttum: kayıtlı ve kayıtsız adres AYNI yanıtı alır; yalnız kayıtlı adrese TEK e-posta gider", async () => {
    const a = await on.post("api/auth/forgot", { email: S.email.toUpperCase() }, ip());
    const b = await on.post("api/auth/forgot", { email: "hic.yok." + stamp + "@uye-ornek.test" }, ip());
    assert.strictEqual(a.s, 200); assert.strictEqual(b.s, 200);
    assert.deepStrictEqual(a.j, b.j, "yanıt hesabın varlığını sızdırıyor");
    assert.ok(await smtp.waitFor(1), "e-posta gelmedi"); await smtp.settle();
    assert.strictEqual(smtp.messages.length, 1, "kayıtsız adrese de e-posta gitti");
    const msg = smtp.messages[0];
    assert.deepStrictEqual(msg.to, [S.email]);
    assert.ok(msg.text.indexOf(SITE + "/sifre-sifirla.html#t=") >= 0, "jeton adresin # kısmında değil");
    assert.ok(!/[?&]t=/.test(msg.text) && !/[?&]token=/.test(msg.text), "jeton sorgu dizesinde");
    assert.ok(/30 dakika/.test(msg.text)); assert.ok(msg.subject.indexOf("Şifre sıfırlama") === 0);
    assert.ok(!/<img|src=/i.test(msg.html), "izleme pikseli / dış görsel var");
    (msg.html.match(/href="([^"]+)"/g) || []).forEach((h) => assert.ok(h.indexOf('href="' + SITE + "/") === 0, "dış/izleme bağlantısı: " + h));
    tokens.push(tokenOf(msg));
    const users = JSON.parse(fs.readFileSync(path.join(on.data, "users.json"), "utf8"));
    const rec = users.find((x) => x.uid === S.uid).reset;
    assert.ok(rec && /^[a-f0-9]{64}$/.test(rec.h) && rec.exp > Date.now() && rec.exp <= Date.now() + 30 * 60 * 1000 + 1000, "sıfırlama kaydı: " + JSON.stringify(rec));
    assert.ok(fs.readFileSync(path.join(on.data, "users.json"), "utf8").indexOf(tokens[0]) < 0, "jeton düz hâliyle saklanıyor");
  });

  await t("sıfırlama: kısa şifre 400 (jeton yanmaz) → başarı → ikinci kullanım 400; eski oturum 401; yeni şifreyle giriş", async () => {
    const tok = tokens[0];
    assert.strictEqual((await on.call("api/auth/me", {}, S.h)).s, 200, "sıfırlamadan önce oturum geçerli olmalı");
    assert.strictEqual((await on.post("api/auth/reset", { token: "x".repeat(43), password: "YeniSifre123!" }, ip())).s, 400);
    assert.strictEqual((await on.post("api/auth/reset", { token: tok, password: "kisa" }, ip())).s, 400);
    const ok = await on.post("api/auth/reset", { token: tok, password: "YeniSifre123!" }, ip());
    assert.strictEqual(ok.s, 200, JSON.stringify(ok.j));
    const again = await on.post("api/auth/reset", { token: tok, password: "Baska12345!" }, ip());
    assert.strictEqual(again.s, 400); assert.ok(again.j.invalid);
    assert.strictEqual((await on.call("api/auth/me", {}, S.h)).s, 401, "sıfırlamadan sonra eski oturum hâlâ geçerli");
    assert.strictEqual((await on.post("api/auth/login", { email: S.email, password: "Sifre12345!" }, ip())).s, 401);
    const li = await on.post("api/auth/login", { email: S.email, password: "YeniSifre123!" }, ip());
    assert.strictEqual(li.s, 200); S.token = li.j.token; S.h = { "X-User-Token": S.token };
    assert.strictEqual((await on.call("api/auth/me", {}, S.h)).s, 200);
  });

  await t("sıfırlama: yeni istek eskisini geçersiz kılar; adres başına saatte 3 bağlantı (4. istek aynı yanıt, e-posta yok)", async () => {
    const n0 = smtp.messages.length;
    await on.post("api/auth/forgot", { email: S.email }, ip()); assert.ok(await smtp.waitFor(n0 + 1));
    await on.post("api/auth/forgot", { email: S.email }, ip()); assert.ok(await smtp.waitFor(n0 + 2));
    const t1 = tokenOf(smtp.messages[n0]), t2 = tokenOf(smtp.messages[n0 + 1]); tokens.push(t1, t2);
    assert.notStrictEqual(t1, t2);
    assert.strictEqual((await on.post("api/auth/reset", { token: t1, password: "Eskiyle12345!" }, ip())).s, 400, "eski bağlantı hâlâ çalışıyor");
    const r4 = await on.post("api/auth/forgot", { email: S.email }, ip());
    assert.strictEqual(r4.s, 200); await smtp.settle();
    assert.strictEqual(smtp.messages.length, n0 + 2, "adres sınırı aşıldığı hâlde e-posta gitti");
    assert.strictEqual((await on.post("api/auth/reset", { token: t2, password: "YeniSifre456!" }, ip())).s, 200, "sınır aşımı geçerli bağlantıyı bozdu");
    const li = await on.post("api/auth/login", { email: S.email, password: "YeniSifre456!" }, ip());
    S.token = li.j.token; S.h = { "X-User-Token": S.token };
    // IP başına saatlik sınır
    const one = { "X-Forwarded-For": "5.5.5.5" };
    let last = null;
    for (let i = 0; i < 6; i++) last = await on.post("api/auth/forgot", { email: "ip.siniri." + i + "@uye-ornek.test" }, one);
    assert.strictEqual(last.s, 429);
  });

  await t("şifre değiştirme (Hesabım): diğer oturumlar düşer, bu istemci yeni jeton alır; bekleyen sıfırlama bağlantısı da düşer", async () => {
    await sleep(5);
    const other = (await on.post("api/auth/login", { email: O.email, password: "Sifre12345!" }, ip())).j.token;
    const n0 = smtp.messages.length;
    await on.post("api/auth/forgot", { email: O.email }, ip()); assert.ok(await smtp.waitFor(n0 + 1));
    const pending = tokenOf(smtp.messages[n0]); tokens.push(pending);
    assert.strictEqual((await on.post("api/auth/update", { currentPassword: "yanlis", newPassword: "Degisti12345!" }, O.h)).s, 400);   // 401 değil: istemci 401'de oturumu siler
    assert.strictEqual((await on.call("api/auth/me", {}, O.h)).s, 200, "yanlış mevcut şifre oturumu düşürdü");
    assert.strictEqual((await on.call("api/auth/me", {}, O.h)).s, 200, "hatalı denemede oturum düşmemeli");
    const up = await on.post("api/auth/update", { currentPassword: "Sifre12345!", newPassword: "Degisti12345!" }, O.h);
    assert.strictEqual(up.s, 200); assert.ok(up.j.token, "yeni jeton dönmedi");
    assert.strictEqual((await on.call("api/auth/me", {}, O.h)).s, 401, "şifreyi değiştiren eski jeton hâlâ geçerli");
    assert.strictEqual((await on.call("api/auth/me", {}, { "X-User-Token": other })).s, 401, "diğer cihazın oturumu düşmedi");
    O.token = up.j.token; O.h = { "X-User-Token": O.token };
    assert.strictEqual((await on.call("api/auth/me", {}, O.h)).s, 200);
    assert.strictEqual((await on.post("api/auth/reset", { token: pending, password: "Sizdi12345!" }, ip())).s, 400, "şifre değişince bekleyen bağlantı düşmedi");
    // profil güncellemesi (şifresiz) oturumu düşürmez
    assert.strictEqual((await on.post("api/auth/update", { name: "Üye Diğer" }, O.h)).s, 200);
    assert.strictEqual((await on.call("api/auth/me", {}, O.h)).s, 200);
    // yönetici şifre ataması da oturumları düşürür
    assert.strictEqual((await on.post("api/admin/user", { id: O.uid, action: "password", value: "Yonetici12345!" }, hAdm)).s, 200);
    assert.strictEqual((await on.call("api/auth/me", {}, O.h)).s, 401);
    const li = await on.post("api/auth/login", { email: O.email, password: "Yonetici12345!" }, ip());
    O.token = li.j.token; O.h = { "X-User-Token": O.token };
  });

  // ── EİDS (mock) ile ilan yayını: tests/smoke.js'teki yardımcıların aynısı
  async function kimlik(h) {
    const P = (p, b) => fetch(on.base + p, { method: "POST", headers: Object.assign({ "Content-Type": "application/json" }, h), body: JSON.stringify(b || {}) });
    const o = await (await P("api/my/phone/otp")).json(); assert.ok(o.devCode, "test kodu dönmedi: " + JSON.stringify(o));
    assert.strictEqual((await P("api/my/phone/verify", { code: o.devCode })).status, 200);
    const st = await P("api/eids/start"); const sj = await st.json(); assert.ok(sj.ok, JSON.stringify(sj));
    const ck = String(st.headers.get("set-cookie") || "").split(";")[0];
    const cb = await fetch(on.base + sj.url.slice(1), { redirect: "manual", headers: { Cookie: ck } });
    assert.strictEqual(cb.headers.get("location"), "/hesabim?eids=ok");
  }
  const adminListing = async (id) => (await on.call("api/admin/listings", {}, hAdm)).j.listings.find((x) => x.id === id);
  let tapuN = 0;
  async function ilan(h, over, publish) {
    const body = Object.assign({ segment: "emlak", category: "satilik", kind: "daire", kindLabel: "Daire", city: "Antalya", district: "Manavgat",
      price: 4000000, m2: 120, rooms: "3+1", title: "Deniz Manzaralı Daire", desc: "açıklama", photos: [],
      seller: { name: "Test", type: "sahibinden" }, details: { tasinmazNo: String(55500100 + (++tapuN)) } }, over || {});
    const r = await on.post("api/listings", body, Object.assign({}, h, ip()));
    assert.strictEqual(r.s, 200, JSON.stringify(r.j));
    let l = await adminListing(r.j.id);
    if (publish === false) return l;
    for (let i = 0; i < 80 && l.status !== "active"; i++) { await sleep(60); l = await adminListing(r.j.id); }
    assert.strictEqual(l.status, "active", "ilan yayına girmedi: " + JSON.stringify(l.eidsCheck));
    return l;
  }
  let L1 = null, MID = null;
  const SECRET_TEXT = "Gizli ileti metni 48151623 pazarlık payı var mı";

  await t("yeni mesaj: ilan sahibine TEK e-posta; ileti metni, gönderenin telefonu ve e-postası YOK; bağlantı Mesajlarım", async () => {
    await kimlik(S.h);
    L1 = await ilan(S.h, { title: "Deniz Manzaralı Daire\r\nBcc: kotu@example.com" });
    const n0 = smtp.messages.length;
    const r = await on.post("api/messages", { id: L1.id, message: SECRET_TEXT, phone: "0532 999 88 77" }, Object.assign({}, A.h, ip()));
    assert.strictEqual(r.s, 200, JSON.stringify(r.j));
    assert.ok(await smtp.waitFor(n0 + 1), "bildirim gelmedi"); await smtp.settle();
    assert.strictEqual(smtp.messages.length, n0 + 1);
    const msg = smtp.messages[n0];
    assert.deepStrictEqual(msg.to, [S.email]);
    assert.ok(/Yeni mesajınız var/.test(msg.subject) && msg.subject.indexOf("Deniz Manzaralı Daire") >= 0, msg.subject);
    assert.ok(msg.headerNames.indexOf("bcc") < 0, "ilan başlığı başlık enjekte etti");
    const all = msg.raw + msg.text + msg.html + msg.subject;
    assert.ok(/\/hesap\.html#mesajlar-M[A-Z0-9]+/.test(msg.text) && /cevap ver/.test(msg.text), "e-posta doğrudan konuşmayı açmalı");
    ["48151623", "pazarlık", "999 88 77", "9998877", A.email, "05321112233", "Üye alici"].forEach((x) => assert.ok(all.indexOf(x) < 0, "e-postada olmaması gereken bilgi: " + x));
    MID = (await on.call("api/my/messages", {}, S.h)).j.messages.find((m) => m.listingId === L1.id).mid;
  });

  await t("yeni mesaj: okunmadıkça aynı konuşmada ikinci e-posta yok; okununca yeni iletiyle yeniden; yanıtta karşı tarafa", async () => {
    const n0 = smtp.messages.length;
    assert.strictEqual((await on.post("api/my/reply", { mid: MID, text: "ikinci ileti " + SECRET_TEXT }, Object.assign({}, A.h, ip()))).s, 200);
    await smtp.settle(500);
    assert.strictEqual(smtp.messages.length, n0, "süre dolmadan ikinci e-posta gitti");
    // satıcı okudu → alıcının yeni iletisi yeniden bildirilir
    assert.strictEqual((await on.post("api/my/msgread", { mid: MID }, S.h)).s, 200);
    assert.strictEqual((await on.post("api/my/reply", { mid: MID, text: "üçüncü ileti" }, Object.assign({}, A.h, ip()))).s, 200);
    assert.ok(await smtp.waitFor(n0 + 1), "okunduktan sonraki ileti bildirilmedi");
    assert.deepStrictEqual(smtp.messages[n0].to, [S.email]);
    // satıcı yanıtlar → alıcıya (üye) e-posta; ileti metni yine yok
    assert.strictEqual((await on.post("api/my/reply", { mid: MID, text: "satıcı yanıtı " + SECRET_TEXT }, Object.assign({}, S.h, ip()))).s, 200);
    assert.ok(await smtp.waitFor(n0 + 2), "alıcıya bildirim gitmedi");
    assert.deepStrictEqual(smtp.messages[n0 + 1].to, [A.email]);
    assert.ok((smtp.messages[n0 + 1].text + smtp.messages[n0 + 1].html).indexOf("48151623") < 0);
    // alıcı okumadan satıcı bir daha yazar → e-posta yok
    assert.strictEqual((await on.post("api/my/reply", { mid: MID, text: "bir daha" }, Object.assign({}, S.h, ip()))).s, 200);
    await smtp.settle(500);
    assert.strictEqual(smtp.messages.length, n0 + 2);
  });

  await t("yeni mesaj: tercih kapalıysa e-posta gitmez (ileti yine teslim edilir)", async () => {
    const up = await on.post("api/auth/update", { notifyMessages: false }, S.h);
    assert.strictEqual(up.j.user.notify.messages, false);
    const n0 = smtp.messages.length;
    assert.strictEqual((await on.post("api/messages", { id: L1.id, message: "tercih kapalıyken" }, Object.assign({}, O.h, ip()))).s, 200);
    await smtp.settle(500);
    assert.strictEqual(smtp.messages.length, n0, "tercih kapalıyken e-posta gitti");
    assert.ok((await on.call("api/my/messages", {}, S.h)).j.messages.some((m) => m.message === "tercih kapalıyken"), "ileti kaydedilmedi");
    assert.strictEqual((await on.post("api/auth/update", { notifyMessages: true }, S.h)).j.user.notify.messages, true);
  });

  let unsub = null, SID = null;
  await t("kayıtlı arama: bildirim varsayılan kapalı; açınca onay zamanı saklanır; özet yalnız SONRADAN yayına giren, eşleşen, yayındaki ilanları içerir", async () => {
    assert.strictEqual((await on.post("api/my/searches", { name: "Uygun satılık", qs: "category=satilik&max=5000000" }, A.h)).s, 200);
    assert.strictEqual((await on.post("api/my/searches", { name: "Bildirimsiz arama", qs: "category=satilik" }, O.h)).s, 200);
    let list = (await on.call("api/my/searches", {}, A.h)).j;
    assert.strictEqual(list.mailReady, true); assert.strictEqual(list.searches[0].alert.on, false);
    SID = list.searches[0].sid;
    const onR = await on.post("api/my/searches", { sid: SID, action: "alert", on: true }, A.h);
    assert.strictEqual(onR.s, 200); assert.strictEqual(onR.j.alert.on, true);
    const stored = JSON.parse(fs.readFileSync(path.join(on.data, "searches.json"), "utf8")).find((x) => x.sid === SID);
    assert.ok(stored.alert.on && !isNaN(Date.parse(stored.alert.at)), "onay zamanı saklanmadı");
    assert.ok(JSON.stringify((await on.call("api/my/searches", {}, A.h)).j).indexOf("sentIds") < 0);
    // henüz yeni ilan yok (L1 bildirim açılmadan ÖNCE yayına girdi) → e-posta yok
    let n0 = smtp.messages.length;
    assert.strictEqual((await on.post("api/admin/mail/alerts-run", {}, hAdm)).j.queued, 0);
    await sleep(30);
    const fit = await ilan(S.h, { title: "Bahçeli Uygun Daire", price: 3500000 });
    await ilan(S.h, { title: "Pahalı Rezidans Dairesi", price: 9000000 });
    await ilan(O.h, { title: "Yayında Olmayan Taslak", price: 3000000 }, false);     // O e-Devlet doğrulamadı → yayına girmez
    await ilan(S.h, { title: "Kiralık Eşleşmeyen", price: 20000, category: "kiralik" });
    const run = (await on.post("api/admin/mail/alerts-run", {}, hAdm)).j;
    assert.strictEqual(run.queued, 1, JSON.stringify(run));
    assert.ok(await smtp.waitFor(n0 + 1), "özet gelmedi"); await smtp.settle();
    assert.strictEqual(smtp.messages.length, n0 + 1, "bildirimi kapalı üyeye de e-posta gitti");
    const msg = smtp.messages[n0];
    assert.deepStrictEqual(msg.to, [A.email]);
    assert.ok(msg.text.indexOf("Bahçeli Uygun Daire") >= 0 && msg.text.indexOf("3.500.000 ₺") >= 0, msg.text);
    ["Pahalı Rezidans", "Yayında Olmayan Taslak", "Kiralık Eşleşmeyen", "Deniz Manzaralı Daire"].forEach((x) => assert.ok(msg.text.indexOf(x) < 0, "özette olmaması gereken ilan: " + x));
    assert.ok(msg.text.indexOf(SITE + "/ilan.html?id=" + fit.id) >= 0);
    assert.ok(msg.text.indexOf(SITE + "/hesap.html#aramalar") >= 0, "aramalarımı yönet bağlantısı yok");
    assert.ok(msg.text.indexOf(String(fit.details.tasinmazNo)) < 0 && msg.html.indexOf(String(fit.details.tasinmazNo)) < 0, "taşınmaz no e-postaya sızdı");
    assert.ok(msg.text.indexOf("05321112233") < 0 && msg.text.indexOf(S.email) < 0, "satıcı iletişimi e-postaya sızdı");
    const um = /https:\/\/www\.ilanai\.info(\/eposta-iptal\?s=[^\s&]+&k=[a-f0-9]{32})/.exec(msg.text);
    assert.ok(um, "kapatma bağlantısı yok"); unsub = um[1].slice(1);
    // aynı gün: tekrar çalıştırınca ve yeni eşleşen ilan gelince İKİNCİ e-posta yok
    n0 = smtp.messages.length;
    assert.strictEqual((await on.post("api/admin/mail/alerts-run", {}, hAdm)).j.queued, 0);
    await ilan(S.h, { title: "Aynı Gün İkinci Uygun", price: 3600000 });
    assert.strictEqual((await on.post("api/admin/mail/alerts-run", {}, hAdm)).j.queued, 0, "günde birden fazla özet");
    await smtp.settle(400);
    assert.strictEqual(smtp.messages.length, n0);
  });

  await t("kayıtlı arama: e-postadaki bağlantı girişsiz kapatır (GET onay sayfası, POST kapatır); bozuk imza 404", async () => {
    const g = await on.call(unsub);
    assert.strictEqual(g.s, 200); assert.ok(/<form method="post"/.test(g.text) && /Uygun satılık/.test(g.text));
    assert.strictEqual((await on.call("api/my/searches", {}, A.h)).j.searches[0].alert.on, true, "GET bildirimi kapattı");
    assert.strictEqual((await on.call(unsub.replace(/k=[a-f0-9]{4}/, "k=0000"))).s, 404);
    assert.strictEqual((await on.call(unsub.replace(/s=[^&]+/, "s=SYOK"))).s, 404);
    const p = await on.call(unsub, { method: "POST" });
    assert.strictEqual(p.s, 200); assert.ok(/kapatıldı/.test(p.text));
    const s = (await on.call("api/my/searches", {}, A.h)).j.searches[0];
    assert.strictEqual(s.alert.on, false); assert.ok(s.name === "Uygun satılık", "arama silinmemeli");
    assert.ok(/zaten kapalı/.test((await on.call(unsub)).text));
  });

  await t("yönetici: e-posta durumu değer döndürmez; deneme e-postası yalnız ADMIN_EMAIL'e, dakikada bir; yetkisiz 401", async () => {
    assert.strictEqual((await on.call("api/admin/mail/status")).s, 401);
    assert.strictEqual((await on.post("api/admin/mail/test", {})).s, 401);
    const st = await on.call("api/admin/mail/status", {}, hAdm);
    assert.strictEqual(st.j.configured, true); assert.strictEqual(st.j.secure, "test-duz-metin"); assert.ok(st.j.sent >= 5);
    [SMTP_PASS, SMTP_USER, "127.0.0.1", "bildirim@ilanai-ornek.test", ADMIN_EMAIL, String(smtp.port)].forEach((v) => assert.ok(st.text.indexOf(v) < 0, "durum çıktısında değer var: " + v));
    assert.ok(/^y\*\*\*@y\*\*\*\.test$/.test(st.j.testTo), st.j.testTo);
    const n0 = smtp.messages.length;
    const r = await on.post("api/admin/mail/test", { to: "kotu@example.com" }, hAdm);
    assert.strictEqual(r.s, 200, JSON.stringify(r.j)); assert.ok(r.j.queued);
    assert.ok(await smtp.waitFor(n0 + 1)); await smtp.settle();
    assert.strictEqual(smtp.messages.length, n0 + 1);
    assert.deepStrictEqual(smtp.messages[n0].to, [ADMIN_EMAIL], "deneme e-postası başka adrese gitti");
    assert.strictEqual((await on.post("api/admin/mail/test", {}, hAdm)).s, 429);
  });

  await t("süresi dolmuş bağlantı reddedilir (kayıt yeniden başlatmadan sonra da geçerli; jeton dosyada yok)", async () => {
    const n0 = smtp.messages.length;
    await on.post("api/auth/forgot", { email: X.email }, ip()); assert.ok(await smtp.waitFor(n0 + 1));
    const tok = tokenOf(smtp.messages[n0]); tokens.push(tok);
    const log1 = on.log;
    await on.stop();
    const file = path.join(on.data, "users.json");
    const users = JSON.parse(fs.readFileSync(file, "utf8"));
    const rec = users.find((x) => x.uid === X.uid);
    assert.ok(rec.reset && rec.reset.h, "sıfırlama kaydı diske yazılmamış");
    rec.reset.exp = Date.now() - 1000;                    // süre doldu
    fs.writeFileSync(file, JSON.stringify(users));
    on = boot(Object.assign({}, onEnv, { DATA_DIR: on.data })); servers.push(on); on.log = log1 + on.log;
    await on.ready();
    const r = await on.post("api/auth/reset", { token: tok, password: "Gecikti12345!" }, ip());
    assert.strictEqual(r.s, 400); assert.ok(r.j.invalid);
    assert.strictEqual((await on.post("api/auth/login", { email: X.email, password: "Gecikti12345!" }, ip())).s, 401);
    assert.strictEqual((await on.post("api/auth/login", { email: X.email, password: "Sifre12345!" }, ip())).s, 200, "eski şifre çalışmalı");
    // yeniden başlatmadan sonra da şifre değişiminden önceki jeton reddedilir
    assert.strictEqual((await on.call("api/auth/me", {}, { "X-User-Token": S.token })).s, 200);
  });

  // ───────────────────────── D) günlük / çıktı ─────────────────────────
  await t("sunucu çıktısında ve veri dosyalarında jeton, tam adres, parola, ileti metni yok", async () => {
    const logs = off.log + "\n" + on.log;
    assert.ok(tokens.length >= 5);
    tokens.forEach((tk) => assert.ok(logs.indexOf(tk) < 0, "günlükte sıfırlama jetonu var"));
    [S.email, A.email, O.email, X.email, ADMIN_EMAIL, SMTP_PASS, SMTP_USER, "48151623"].forEach((v) => assert.ok(logs.indexOf(v) < 0, "günlükte olmaması gereken değer: " + v));
    assert.ok(!/eposta-iptal\?s=/.test(logs), "günlükte kapatma bağlantısı var");
    assert.ok(/E-posta gönderimi: açık/.test(on.log) && /E-posta gönderimi: kapalı \(eksik: SMTP_HOST, SMTP_USER, SMTP_PASS, MAIL_FROM\)/.test(off.log));
    const files = ["users.json", "searches.json", "messages.json"].map((f) => { try { return fs.readFileSync(path.join(on.data, f), "utf8"); } catch (e) { return ""; } }).join("\n");
    tokens.forEach((tk) => assert.ok(files.indexOf(tk) < 0, "veri dosyasında düz jeton var"));
    assert.ok(files.indexOf(SMTP_PASS) < 0);
  });

  console.log(`\n${passed} geçti, ${failures.length} başarısız`);
  if (failures.length) console.log(on.log.slice(-1500));
  await cleanup(failures.length ? 1 : 0);
})();
