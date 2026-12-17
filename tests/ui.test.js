/**
 * Arayüz (tarayıcı) testleri:  npm run test:ui   (Playwright + Chromium gerekir; yoksa ATLANIR)
 * Sunucuyu geçici veriyle mock EİDS/SMS modunda açar; canlı servislere istek ATILMAZ.
 *  1) Sayfalar açık/koyu temada, 1280 ve 390 px'te sayfa hatası ve yatay taşma olmadan açılır; sayfa dosyası (assets/sayfa-*.js) kayıtlıdır
 *  2) Telefon OTP → e-Devlet (mock) → ilan EİDS ile yayında → detayda rozet, listede kalkan
 *  3) TB hata dönüşü Türkçe metin + kodla gösterilir
 *  4) Yönetim: "Yayınla" düğmesi yok; EİDS kartı (mock); "Yetki düştü" ilanı yayından kaldırır
 *  5) Üyeler: süzgeç + CSV (formül kaçışı); tarayıcının alert/confirm/prompt kutusu HİÇ açılmaz
 *  6) AI Stüdyo: tapu ekran görüntüsü belge sayılır, fotoğraf sayılmaz
 *  7) Stil rehberi: statik çipler EMLAK.chip() çıktısıyla aynı (simge + sözcük), Inter dosyadan yüklü, form alanı sınırı --border-strong
 */
"use strict";
let chromium;
try { ({ chromium } = require("playwright")); } catch (e) { console.log("Playwright yok — arayüz testleri ATLANDI."); process.exit(0); }
const { spawn } = require("child_process");
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const PORT = 4100 + Math.floor(Math.random() * 80);
const BASE = `http://localhost:${PORT}/`;
const PASS = "ui-admin-pass-1";
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), "emlak-ui-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0; const failures = [];
async function t(name, fn) { try { await fn(); passed++; console.log("  ✓ " + name); } catch (e) { failures.push(name); console.log("  ✗ " + name + "\n      " + (e && e.message)); } }
const post = async (p, body, h) => (await fetch(BASE + p, { method: "POST", headers: Object.assign({ "Content-Type": "application/json" }, h || {}), body: JSON.stringify(body || {}) })).json();

(async () => {
  const srv = spawn("node", ["server.js"], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), DATA_DIR: DATA, ADMIN_PASS: PASS, FX_AUTO: "0",
    LISTINGS_PUBLISH_ENABLED: "true", EIDS_ALLOW_MOCK_PUBLISH: "1", SMS_TEST_ECHO: "1", EIDS_MODE: "mock" }), stdio: "ignore" });
  let browser;
  try {
    for (let i = 0; i < 60; i++) { try { if ((await fetch(BASE + "api/ai/status")).ok) break; } catch (e) { /* bekle */ } await sleep(250); }
    browser = await chromium.launch();
    console.log(`İlan AI arayüz testleri (port ${PORT})`);
    const reg = await post("api/auth/register", { name: "Arayüz Üye", email: "ui" + Date.now() + "@ex.com", phone: "05321112233", password: "Sifre12345!", consent: true, userType: "emlak_isletmesi", launchNotify: true }, { "X-Forwarded-For": "4.4.4.1" });
    const U = { "X-User-Token": reg.token };
    const admTok = (await post("api/login", { pass: PASS })).token;
    const newCtx = async (opts) => {
      const ctx = await browser.newContext({ viewport: { width: (opts && opts.w) || 1280, height: 900 }, acceptDownloads: true });
      await ctx.addInitScript((o) => { try { localStorage.setItem("emlakai.launchBarClosed", "1"); if (o.theme) localStorage.setItem("emlakai.theme", o.theme);
        if (o.session && !localStorage.getItem("emlakai.session")) localStorage.setItem("emlakai.session", o.session); if (o.admin) localStorage.setItem("emlakai.adminToken", o.admin); } catch (e) { /* */ } },
      { theme: opts && opts.theme, session: opts && opts.user ? JSON.stringify({ token: reg.token, user: reg.user }) : "", admin: opts && opts.admin ? admTok : "" });
      const pg = await ctx.newPage();
      pg.__errs = [];
      pg.on("pageerror", (e) => pg.__errs.push(String(e)));
      pg.on("dialog", (d) => { pg.__errs.push("tarayıcı kutusu açıldı: " + d.message()); d.dismiss().catch(() => {}); });
      return { ctx, pg };
    };

    await t("sayfalar açık/koyu tema × 1280/390 px: sayfa hatası yok, yatay taşma yok", async () => {
      for (const theme of ["light", "dark"]) for (const w of [1280, 390]) {
        const { ctx, pg } = await newCtx({ theme, w, user: true });
        for (const p of ["", "ilanlar.html", "ilan-ver.html", "hesap.html", "ihaleler.html", "rehber.html", "eids.html", "kvkk.html", "cerez-politikasi.html", "giris.html", "favoriler.html", "stil-rehberi.html"]) {
          await pg.goto(BASE + p, { waitUntil: "load" }); await sleep(250);
          const over = await pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
          assert.ok(over <= 1, `${p || "index"} ${theme} ${w}px yatay taşma ${over}px`);
          // sayfa kodu ayrı dosyada (assets/sayfa-*.js): bağlanmamışsa sayfa hata vermeden BOŞ kalır, o yüzden kayıt denetlenir
          if (/^(|ilanlar|ilan-ver|hesap|giris|favoriler)(\.html)?$/.test(p)) assert.strictEqual(await pg.evaluate(() => typeof EMLAK.app.pages[document.body.dataset.page]), "function", `${p || "index"}: sayfa dosyası yüklenmedi`);
        }
        assert.deepStrictEqual(pg.__errs, [], theme + " " + w);
        await ctx.close();
      }
    });

    let listingId;
    await t("telefon OTP → e-Devlet (mock) → ilan EİDS ile yayında; detayda rozet, listede kalkan", async () => {
      const mk = await post("api/listings", { segment: "emlak", category: "satilik", kind: "daire", kindLabel: "Daire", city: "İzmir", district: "Konak", price: 4250000, m2: 120, rooms: "3+1", title: "Arayüz deneme dairesi", desc: "x", photos: [], seller: { name: "T", type: "sahibinden" }, details: { tasinmazNo: "103555719" } }, U);
      listingId = mk.id; assert.strictEqual(mk.eids.state, "KULLANICI_KODU_GEREKLI");
      const { ctx, pg } = await newCtx({ user: true });
      await pg.goto(BASE + "hesap.html", { waitUntil: "load" }); await sleep(700);
      await pg.click('#myTabs [data-tab="profile"]'); await sleep(200);
      assert.ok(await pg.locator("#eidsGo").isDisabled(), "telefon doğrulanmadan e-Devlet düğmesi açık");
      await pg.click("#otpSend"); await sleep(600);
      const code = ((await pg.locator("#otpDev").innerText()).match(/\d{6}/) || [])[0]; assert.ok(code, "test kodu görünmedi");
      await pg.fill("#otpCode", code); await pg.click("#otpVerify"); await sleep(700);
      assert.ok(!(await pg.locator("#eidsGo").isDisabled()), "doğrulamadan sonra e-Devlet düğmesi pasif");
      await Promise.all([pg.waitForURL(/hesap\.html\?eids=ok/, { timeout: 8000 }), pg.click("#eidsGo")]); await sleep(900);
      assert.ok(/kimlik doğrulamanız tamamlandı/i.test(await pg.locator("#eidsReturn").innerText()));
      assert.deepStrictEqual((await ctx.cookies()).map((c) => c.name), [], "e-Devlet dönüşünden sonra çerez kaldı");
      for (let i = 0; i < 30; i++) { const l = (await (await fetch(BASE + "api/listings")).json()).listings.find((x) => x.id === listingId); if (l) break; await sleep(100); }
      await pg.goto(BASE + "ilan.html?id=" + listingId, { waitUntil: "load" }); await sleep(900);
      assert.ok(/EİDS'den yetki doğrulaması yapıldı/.test(await pg.locator(".eids-badge").first().innerText()));
      await pg.goto(BASE + "ilanlar.html", { waitUntil: "load" }); await sleep(800);
      assert.ok((await pg.locator(".card .eids-mark").count()) >= 1, "listede kalkan yok");
      assert.deepStrictEqual(pg.__errs, []);
      await ctx.close();
    });

    await t("TB hata dönüşü: dokümandaki metin + kod + 'Tekrar dene'", async () => {
      const { ctx, pg } = await newCtx({ user: true });
      await pg.goto(BASE + "hesap.html?eids=hata&kod=TB-0003", { waitUntil: "load" }); await sleep(800);
      const txt = await pg.locator("#eidsReturn").innerText();
      assert.ok(txt.includes("Belirtilen firmayı temsil yetkisi bulunmamaktadır!") && txt.includes("TB-0003") && /Tekrar dene/.test(txt), txt);
      await pg.goto(BASE + "hesap.html?eids=hata&kod=%3Cimg%20src%3Dx%3E", { waitUntil: "load" }); await sleep(500);
      assert.strictEqual(await pg.locator("#eidsReturn img").count(), 0, "kod alanından HTML enjekte edildi");
      assert.deepStrictEqual(pg.__errs, []);
      await ctx.close();
    });

    await t("yönetim: 'Yayınla' yok; EİDS kartı mock; 'Yetki düştü' ilanı yayından kaldırır (site içi onay penceresi)", async () => {
      const { ctx, pg } = await newCtx({ admin: true, theme: "dark" });
      await pg.goto(BASE + "admin.html", { waitUntil: "load" }); await sleep(700);
      if (await pg.locator("#adminPass").isVisible()) { await pg.fill("#adminPass", PASS); await pg.click("#loginBtn"); await sleep(1000); }   // jeton sekme oturumunda tutulur
      assert.strictEqual(await pg.locator('[data-act="approve"]').count(), 0);
      await pg.click('#adminTabs [data-tab="eids"]'); await sleep(700);
      await pg.click("#eidsConnBtn"); await sleep(500);
      assert.ok(/MOCK/.test(await pg.locator("#eidsToolOut").innerText()));
      await pg.fill("#eidsFindQ", "103555719"); await pg.click("#eidsFindBtn"); await sleep(600);
      await pg.click("[data-eids-revoke]"); await sleep(300); await pg.click("#cfOk"); await sleep(800);
      const pub = (await (await fetch(BASE + "api/listings")).json()).listings;
      assert.ok(!pub.some((x) => x.id === listingId), "yetki düştü sonrası ilan yayında");
      assert.deepStrictEqual(pg.__errs, []);
      await ctx.close();
    });

    await t("üyeler: süzgeç + CSV (formül kaçışı, BOM); şifre ve silme site içi pencereyle", async () => {
      await post("api/auth/register", { name: "=CMD()", email: "formul" + Date.now() + "@ex.com", phone: "05329990000", password: "Sifre12345!", consent: true }, { "X-Forwarded-For": "4.4.4.2" });
      const { ctx, pg } = await newCtx({ admin: true });
      await pg.goto(BASE + "admin.html", { waitUntil: "load" }); await sleep(700);
      if (await pg.locator("#adminPass").isVisible()) { await pg.fill("#adminPass", PASS); await pg.click("#loginBtn"); await sleep(1000); }   // jeton sekme oturumunda tutulur
      await pg.click('#adminTabs [data-tab="users"]'); await sleep(400);
      await pg.selectOption("#userFilter", "notify"); await sleep(200);
      assert.strictEqual(await pg.locator("#userTable tr").count() - 1, 1, "duyuru izni süzgeci");
      await pg.selectOption("#userFilter", ""); await sleep(200);
      const [dl] = await Promise.all([pg.waitForEvent("download"), pg.click("#userCsv")]);
      const csv = fs.readFileSync(await dl.path(), "utf8");
      assert.ok(csv.charCodeAt(0) === 0xfeff && csv.includes(`"'=CMD()"`) && !csv.includes('";"=CMD()'), "CSV kaçışı");
      await pg.click('[data-uact="remove"] >> nth=0'); await sleep(300);
      assert.ok(await pg.locator(".ui-dialog").isVisible()); await pg.click("#uiNo"); await sleep(400);
      await pg.click('[data-uact="password"] >> nth=0'); await sleep(300);
      await pg.fill("#uiIn", "kisa"); await pg.click("#uiOk"); await sleep(150);
      assert.ok(/En az 8/.test(await pg.locator("#uiErr").innerText())); await pg.keyboard.press("Escape");
      assert.deepStrictEqual(pg.__errs, [], "tarayıcı kutusu ya da hata");
      await ctx.close();
    });

    await t("AI Stüdyo: tapu ekran görüntüsü belge sayılır, fotoğraf sayılmaz", async () => {
      const { ctx, pg } = await newCtx({});
      await pg.goto(BASE + "ilan-ver.html", { waitUntil: "load" }); await sleep(400);
      const r = await pg.evaluate(async () => {
        const mk = async (w, h, draw, type) => { const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h);
          const b = await new Promise((ok) => c.toBlob(ok, type, 0.85)); return new File([b], "f", { type }); };
        let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
        const noise = (x, w, h, a) => { const d = x.getImageData(0, 0, w, h); for (let i = 0; i < d.data.length; i += 4) { const n = (rnd() - 0.5) * a; d.data[i] += n; d.data[i + 1] += n; d.data[i + 2] += n; } x.putImageData(d, 0, 0); };
        const ekran = (x, w, h) => { x.fillStyle = "#fff"; x.fillRect(0, 0, w, h); x.fillStyle = "#c8102e"; x.fillRect(0, 0, w, h * 0.08); x.fillStyle = "#222"; x.font = Math.round(w / 28) + "px sans-serif";
          for (let i = 0; i < 18; i++) x.fillText("Taşınmaz No: 103555719  Ada 1453  Parsel 7", w * 0.05, h * 0.14 + i * h * 0.045); };
        const foto = (x, w, h) => { const g = x.createLinearGradient(0, 0, 0, h / 2); g.addColorStop(0, "#5b8fd6"); g.addColorStop(1, "#bcd4ee"); x.fillStyle = g; x.fillRect(0, 0, w, h / 2);
          x.fillStyle = "#c9b79c"; x.fillRect(w * 0.2, h * 0.3, w * 0.6, h * 0.45); x.fillStyle = "#4f7a35"; x.fillRect(0, h * 0.72, w, h * 0.28); noise(x, w, h, 18); };
        const A = EMLAK.studio.analyzePhoto;
        return [(await A(await mk(1170, 2532, ekran, "image/jpeg"), "emlak")).doc, (await A(await mk(1170, 2532, ekran, "image/png"), "emlak")).doc, (await A(await mk(1600, 1200, foto, "image/jpeg"), "emlak")).doc];
      });
      assert.deepStrictEqual(r, [true, true, false]);
      await ctx.close();
    });

    await t("stil rehberi: çipler EMLAK.chip() ile aynı (simge + sözcük); Inter dosyadan yüklü; alan sınırı --border-strong", async () => {
      for (const theme of ["light", "dark"]) {
        const { ctx, pg } = await newCtx({ theme });
        await pg.goto(BASE + "stil-rehberi.html", { waitUntil: "load" }); await pg.evaluate(() => document.fonts.ready); await sleep(250);
        const r = await pg.evaluate(() => {
          const hex = (c) => { const d = document.createElement("i"); d.style.color = c; document.body.appendChild(d); const v = getComputedStyle(d).color; d.remove(); return v; };
          const chips = [...document.querySelectorAll("[data-chip]")];
          const dom = (html) => { const d = document.createElement("span"); d.innerHTML = html; return d.innerHTML; };   // aynı ayrıştırıcıdan geçir
          return {
            kinds: chips.map((e) => e.dataset.chip),
            drift: chips.filter((e) => e.innerHTML !== dom(EMLAK.chip(e.dataset.chip))).map((e) => e.dataset.chip),
            bare: chips.filter((e) => !e.querySelector("svg.ic") || !e.textContent.trim()).map((e) => e.dataset.chip),
            esc: EMLAK.chip("durdu", '<b>"x"</b>').includes("&lt;b&gt;&quot;x&quot;&lt;/b&gt;") && EMLAK.chip("yok") === "",
            fonts: [...document.fonts].filter((f) => /Inter/.test(f.family)).map((f) => f.status),
            inter: document.fonts.check('600 16px "Inter"', "ğşıİöçü ₺"),
            border: getComputedStyle(document.querySelector("#sgAd")).borderTopColor === hex("var(--border-strong)"),
            noindex: !!document.querySelector('meta[name="robots"][content*="noindex"]'),
          };
        });
        assert.deepStrictEqual(r.kinds, ["resmi", "beyan", "ai", "tamam", "sizde", "sirada", "durdu"]);
        assert.deepStrictEqual(r.drift, [], "statik çip işaretlemesi EMLAK.chip() çıktısından sapmış");
        assert.deepStrictEqual(r.bare, [], "simgesiz ya da sözcüksüz çip");
        assert.ok(r.esc, "EMLAK.chip metni kaçırmıyor ya da bilinmeyen türde boş dönmüyor");
        assert.deepStrictEqual(r.fonts, ["loaded", "loaded"], "Inter dosyaları yüklenmedi: " + r.fonts);
        assert.ok(r.inter && r.border && r.noindex, JSON.stringify(r));
        assert.deepStrictEqual(pg.__errs, [], theme);
        await ctx.close();
      }
      const f = await fetch(BASE + "assets/fonts/inter-latin-ext-wght-normal.woff2");
      assert.strictEqual(f.status, 200); assert.strictEqual(f.headers.get("content-type"), "font/woff2");
      assert.strictEqual(f.headers.get("cache-control"), "public, max-age=31536000, immutable"); await f.arrayBuffer();
    });
  } finally {
    try { if (browser) await browser.close(); } catch (e) { /* kapalı */ }
    try { srv.kill(); } catch (e) { /* kapalı */ }
    try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (e) { /* temizlik */ }
  }
  console.log(`\n${passed} geçti, ${failures.length} başarısız`);
  process.exit(failures.length ? 1 : 0);
})();
