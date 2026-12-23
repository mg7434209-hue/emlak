/**
 * Arayüz (tarayıcı) testleri — e-posta akışları:  npm run test:ui içinde (Playwright + Chromium; yoksa ATLANIR)
 * Sunucu geçici veriyle açılır; e-posta yalnız 127.0.0.1'deki sahte SMTP sunucusuna (tests/fake-smtp.js) gider.
 *  1) E-posta AYARSIZ: giriş › "Şifremi unuttum" dürüstçe "kullanılamıyor" der
 *  2) Giriş › "Şifremi unuttum" → ileti gösterilir → e-postadaki bağlantı (# içinde jeton) → yeni şifre → giriş çalışır
 *  3) Hesabım: yeni mesaj e-posta tercihi ve arama başına e-posta bildirimi anahtarı; Yönetim: E-posta kartı
 *  Sayfalar açık/koyu × 1280/390 px'te sayfa hatası ve yatay taşma olmadan açılır; tarayıcı kutusu (alert/confirm) açılmaz.
 */
"use strict";
let chromium;
try { ({ chromium } = require("playwright")); } catch (e) { console.log("Playwright yok — e-posta arayüz testleri ATLANDI."); process.exit(0); }
const { spawn } = require("child_process");
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const FAKE = require("./fake-smtp.js");

const ROOT = path.join(__dirname, "..");
const PASS = "ui-mail-admin-1";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0; const failures = [];
async function t(name, fn) { try { await fn(); passed++; console.log("  ✓ " + name); } catch (e) { failures.push(name); console.log("  ✗ " + name + "\n      " + (e && e.message)); } }

function boot(env) {
  const port = 5000 + Math.floor(Math.random() * 800);
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "emlak-uimail-"));
  const srv = spawn("node", ["server.js"], { cwd: ROOT, stdio: "ignore", env: Object.assign({}, process.env, { PORT: String(port), DATA_DIR: data, ADMIN_PASS: PASS, FX_AUTO: "0", EIDS_MODE: "mock",
    SMTP_HOST: "", SMTP_PORT: "", SMTP_USER: "", SMTP_PASS: "", MAIL_FROM: "", MAIL_TEST_PLAIN: "", ADMIN_EMAIL: "" }, env) });
  const base = `http://localhost:${port}/`;
  return { base, data, srv,
    ready: async () => { for (let i = 0; i < 80; i++) { try { if ((await fetch(base + "api/ai/status")).ok) return; } catch (e) { /* bekle */ } await sleep(200); } throw new Error("sunucu açılmadı"); },
    post: async (p, body, h) => (await fetch(base + p, { method: "POST", headers: Object.assign({ "Content-Type": "application/json" }, h || {}), body: JSON.stringify(body || {}) })).json(),
    stop: () => { try { srv.kill(); } catch (e) { /* kapalı */ } try { fs.rmSync(data, { recursive: true, force: true }); } catch (e) { /* temizlik */ } } };
}

(async () => {
  let browser, smtp; const servers = [];
  try {
    browser = await chromium.launch();
    console.log("İlan AI arayüz testleri — e-posta");
    const page = async (opts) => {
      const ctx = await browser.newContext({ viewport: { width: (opts && opts.w) || 1280, height: 900 } });
      await ctx.addInitScript((o) => { try { localStorage.setItem("emlakai.launchBarClosed", "1"); if (o.theme) localStorage.setItem("emlakai.theme", o.theme);
        if (o.session && !localStorage.getItem("emlakai.session")) localStorage.setItem("emlakai.session", o.session);
        if (o.admin) localStorage.setItem("emlakai.adminToken", o.admin); } catch (e) { /* */ } },
      { theme: opts && opts.theme, session: (opts && opts.session) || "", admin: (opts && opts.admin) || "" });
      const pg = await ctx.newPage();
      pg.__errs = [];
      pg.on("pageerror", (e) => pg.__errs.push(String(e)));
      pg.on("dialog", (d) => { pg.__errs.push("tarayıcı kutusu açıldı: " + d.message()); d.dismiss().catch(() => {}); });
      return { ctx, pg };
    };
    const noOverflow = async (pg, what) => { const over = await pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); assert.ok(over <= 1, what + " yatay taşma " + over + "px"); };

    // 1) e-posta ayarsız sunucu
    const off = boot({}); servers.push(off); await off.ready();
    await t("e-posta ayarsız: 'Şifremi unuttum' dürüstçe 'kullanılamıyor' der ve iletişim adresini gösterir", async () => {
      const { ctx, pg } = await page({ w: 390 });
      await pg.goto(off.base + "giris.html", { waitUntil: "load" }); await sleep(400);
      await pg.click("#forgotLink");
      await pg.fill("#fEmail", "kimse@uye-ornek.test");
      await pg.click("#forgotSubmit");
      await pg.waitForFunction(() => !document.querySelector("#forgotOut").hidden);
      const txt = await pg.textContent("#forgotOut");
      assert.ok(/kullanılamıyor/.test(txt) && txt.indexOf("gesmarketim@gmail.com") >= 0, txt);
      assert.ok(!/gönderildi|gönderilir\./.test(txt), "gönderim yokken gönderim sözü: " + txt);
      await noOverflow(pg, "giris (şifremi unuttum) 390px");
      assert.deepStrictEqual(pg.__errs, []);
      await ctx.close();
    });
    off.stop();

    // 2-3) e-posta ayarlı sunucu (sahte SMTP)
    smtp = await FAKE.start();
    const on = boot({ SMTP_HOST: "127.0.0.1", SMTP_PORT: String(smtp.port), SMTP_USER: "ui-smtp-kullanici", SMTP_PASS: "ui-smtp-parola", MAIL_FROM: "bildirim@ilanai-ornek.test", MAIL_TEST_PLAIN: "1" });
    servers.push(on); await on.ready();
    const email = "ui.sifre." + Date.now() + "@uye-ornek.test";
    const reg = await on.post("api/auth/register", { name: "Şifre Deneme", email, phone: "05321112233", password: "EskiSifre123!", consent: true }, { "X-Forwarded-For": "4.4.5.1" });
    assert.ok(reg.token, JSON.stringify(reg));
    let token = "";

    await t("giriş › 'Şifremi unuttum' → ileti gösterilir; e-posta gelir (jeton adresin # kısmında)", async () => {
      const { ctx, pg } = await page({});
      await pg.goto(on.base + "giris.html", { waitUntil: "load" }); await sleep(400);
      assert.strictEqual(await pg.isVisible("#forgotForm"), false);
      await pg.fill("#lEmail", email);
      await pg.click("#forgotLink");
      assert.strictEqual(await pg.isVisible("#forgotForm"), true); assert.strictEqual(await pg.isVisible("#loginForm"), false);
      assert.strictEqual(await pg.inputValue("#fEmail"), email, "giriş alanındaki e-posta taşınmadı");
      await pg.click("#forgotSubmit");
      await pg.waitForFunction(() => !document.querySelector("#forgotOut").hidden);
      const txt = await pg.textContent("#forgotOut");
      assert.ok(/kayıtlı bir hesap varsa/.test(txt) && /30 dakika/.test(txt), txt);
      assert.ok(await pg.isDisabled("#forgotSubmit") && /Yeniden gönder \(\d+ sn\)/.test(await pg.textContent("#forgotSubmit")), "gönderimden sonra düğme kapalı kalmalı");
      assert.ok(await smtp.waitFor(1), "e-posta gelmedi");
      const m = /sifre-sifirla\.html#t=([A-Za-z0-9_-]{40,64})/.exec(smtp.messages[0].text);
      assert.ok(m, "bağlantı yok"); token = m[1];
      await pg.click("#forgotBack");
      assert.strictEqual(await pg.isVisible("#loginForm"), true);
      assert.deepStrictEqual(pg.__errs, []);
      await ctx.close();
    });

    await t("yeni şifre sayfası: jetonsuz açılışta açıklama; geçerli jetonla yeni şifre belirlenir, adresten jeton silinir, yeni şifreyle giriş çalışır", async () => {
      for (const theme of ["light", "dark"]) for (const w of [1280, 390]) {       // jetonsuz: form yok, açıklama var
        const { ctx, pg } = await page({ theme, w });
        await pg.goto(on.base + "sifre-sifirla.html", { waitUntil: "load" }); await sleep(300);
        assert.strictEqual(await pg.isVisible("#resetForm"), false); assert.strictEqual(await pg.isVisible("#resetMissing"), true);
        assert.strictEqual(await pg.evaluate(() => typeof EMLAK.app.pages[document.body.dataset.page]), "function", "sayfa dosyası yüklenmedi");
        await noOverflow(pg, "sifre-sifirla " + theme + " " + w);
        assert.deepStrictEqual(pg.__errs, []);
        await ctx.close();
      }
      const { ctx, pg } = await page({ w: 390 });
      await pg.goto(on.base + "sifre-sifirla.html#t=" + token, { waitUntil: "load" }); await sleep(400);
      assert.strictEqual(await pg.isVisible("#resetForm"), true);
      assert.ok(pg.url().indexOf(token) < 0 && pg.url().indexOf("#") < 0, "jeton adres çubuğunda kaldı: " + pg.url());
      assert.strictEqual(await pg.evaluate((tk) => JSON.stringify(Object.assign({}, localStorage, sessionStorage)).indexOf(tk) >= 0, token), false, "jeton cihazda saklandı");
      await pg.fill("#nPass1", "YeniSifre456!"); await pg.fill("#nPass2", "Farkli456!!");
      await pg.click("#resetSubmit");
      assert.ok(/aynı değil/.test(await pg.textContent("#resetOut")));
      await pg.fill("#nPass2", "YeniSifre456!");
      await pg.click("#resetSubmit");
      await pg.waitForSelector("#resetDone", { state: "visible" });
      assert.ok(/Şifreniz değiştirildi/.test(await pg.textContent("#resetDoneText")));
      await noOverflow(pg, "sifre-sifirla (başarı) 390px");
      await pg.click("#resetLogin");
      await pg.waitForURL(/giris\.html/); await sleep(400);
      await pg.fill("#lEmail", email); await pg.fill("#lPass", "EskiSifre123!");
      await pg.click("#loginSubmit");
      await pg.waitForFunction(() => /hatalı/.test(document.querySelector("#loginOut").textContent));     // eski şifre artık geçmez
      await pg.fill("#lPass", "YeniSifre456!");
      await pg.click("#loginSubmit");
      await pg.waitForURL(/hesap\.html/);
      assert.deepStrictEqual(pg.__errs, []);
      await ctx.close();
      // aynı bağlantı ikinci kez: form kapanır, yeni bağlantı istenir
      const second = await page({});
      await second.pg.goto(on.base + "sifre-sifirla.html#t=" + token, { waitUntil: "load" }); await sleep(300);
      await second.pg.fill("#nPass1", "Baska12345!"); await second.pg.fill("#nPass2", "Baska12345!");
      await second.pg.click("#resetSubmit");
      await second.pg.waitForFunction(() => /geçersiz ya da süresi dolmuş/.test(document.querySelector("#resetMissing").textContent));
      assert.strictEqual(await second.pg.isVisible("#resetForm"), false);
      assert.deepStrictEqual(second.pg.__errs, []);
      await second.ctx.close();
      // sıfırlamadan önceki oturum sunucuda geçersiz
      assert.strictEqual((await fetch(on.base + "api/auth/me", { headers: { "X-User-Token": reg.token } })).status, 401);
    });

    await t("Hesabım: mesaj e-posta tercihi kaydedilir; kayıtlı aramada e-posta bildirimi açılır/kapanır; Yönetim: E-posta kartı değer göstermez", async () => {
      const li = await on.post("api/auth/login", { email, password: "YeniSifre456!" }, { "X-Forwarded-For": "4.4.5.2" });
      const U = { "X-User-Token": li.token };
      await on.post("api/my/searches", { name: "Arayüz araması", qs: "category=satilik" }, U);
      const session = JSON.stringify({ token: li.token, user: li.user });
      for (const [theme, w] of [["light", 1280], ["dark", 390]]) {
        const { ctx, pg } = await page({ theme, w, session });
        await pg.goto(on.base + "hesap.html#aramalar", { waitUntil: "load" });
        await pg.waitForSelector("#mySearchTable [data-alert]");
        const cb = "#mySearchTable [data-alert]";
        assert.strictEqual(await pg.isChecked(cb), theme === "dark", "bildirim varsayılan kapalı olmalı (ikinci turda önceki turdan açık)");
        if (theme === "light") {
          await pg.check(cb);
          await pg.waitForFunction(() => /açıldı/.test(document.querySelector("#mySearchOut").textContent));
          assert.strictEqual((await (await fetch(on.base + "api/my/searches", { headers: U })).json()).searches[0].alert.on, true);
        } else {
          await pg.uncheck(cb);
          await pg.waitForFunction(() => /kapatıldı/.test(document.querySelector("#mySearchOut").textContent));
          assert.strictEqual((await (await fetch(on.base + "api/my/searches", { headers: U })).json()).searches[0].alert.on, false);
        }
        assert.ok(/24 saatte bir/.test(await pg.textContent("#mySearchAlertHint")));
        await noOverflow(pg, "hesap aramalar " + theme + " " + w);
        await pg.click('#myTabs [data-tab="profile"]'); await sleep(200);
        assert.strictEqual(await pg.isChecked("#uNotifyMsg"), theme === "light", "mesaj tercihi varsayılan açık olmalı (ikinci turda kapalı)");
        if (theme === "light") {
          await pg.uncheck("#uNotifyMsg"); await pg.click("#uSave");
          await pg.waitForFunction(() => /güncellendi/.test(document.querySelector("#uOut").textContent));
          assert.strictEqual((await (await fetch(on.base + "api/auth/me", { headers: U })).json()).user.notify.messages, false);
        }
        await noOverflow(pg, "hesap profil " + theme + " " + w);
        assert.deepStrictEqual(pg.__errs, [], theme);
        await ctx.close();
      }
      const adm = (await on.post("api/login", { pass: PASS })).token;
      for (const [theme, w] of [["light", 1280], ["dark", 390]]) {
        const { ctx, pg } = await page({ theme, w, admin: adm });
        await pg.goto(on.base + "admin.html", { waitUntil: "load" }); await sleep(700);
        if (await pg.locator("#adminPass").isVisible()) { await pg.fill("#adminPass", PASS); await pg.click("#loginBtn"); await sleep(1000); }   // jeton sekme oturumunda tutulur
        await pg.click('#adminTabs [data-tab="eids"]');
        await pg.waitForSelector("#mailStatusCard .es-grid");
        const card = await pg.textContent("#mailStatusCard");
        assert.ok(/E-posta/.test(card) && /Tanımlı/.test(card) && /TEST — düz metin/.test(card), card);
        ["ui-smtp-parola", "ui-smtp-kullanici", "bildirim@ilanai-ornek.test", "127.0.0.1"].forEach((v) => assert.ok(card.indexOf(v) < 0, "kartta değer var: " + v));
        assert.strictEqual(await pg.isDisabled("#mailTestBtn"), true, "ADMIN_EMAIL / yönetici hesabı yokken deneme düğmesi kapalı olmalı");
        await pg.click("#mailAlertsBtn");
        await pg.waitForFunction(() => { const o = document.querySelector("#mailToolOut"); return o && !o.hidden && /iş/.test(o.textContent); });
        await noOverflow(pg, "admin e-posta kartı " + theme + " " + w);
        assert.deepStrictEqual(pg.__errs, [], theme);
        await ctx.close();
      }
    });
  } catch (e) {
    failures.push("kurulum"); console.log("  ✗ kurulum\n      " + (e && e.stack));
  } finally {
    try { if (browser) await browser.close(); } catch (e) { /* kapalı */ }
    servers.forEach((s) => s.stop());
    try { if (smtp) await smtp.close(); } catch (e) { /* kapalı */ }
  }
  console.log(`\n${passed} geçti, ${failures.length} başarısız`);
  process.exit(failures.length ? 1 : 0);
})();
