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
 *  8) Telefon (390×844): ilan detayında fiyat ilk ekranda ve sıra doğru, iletişim çubuğu (Ara / WhatsApp / Mesaj; telefon gizliyse
 *     yalnız Mesaj; kendi ilanında ve önizlemede yok), alt sekme çubuğu (yönetim ve ilan-ver'de yok), 1280 px'te ikisi de görünmez
 *  9) Telefon dokunma hedefleri: ana sayfa, ilanlar, ilan detayı, hesabım — listedeki hiçbir öğe 44 px'in altında değil; 12 px altı yazı yok
 * 10) Yayın yolculuğu: YENİ üye İlan Ver'de telefonu sayfadan ayrılmadan doğrular, e-Devlet'e (mock) gidip formu bozulmadan geri bulur,
 *     ilanı gönderir ve doğru durum ailesi çipini görür; "gönderildi" ≠ "yayında"; durum → aile eşlemesi (her durum) ve beş adımlık çizgi;
 *     Hesabım › İlanlarım satırı (aile çipi + tek birincil eylem), malik yönergesi (WhatsApp + eids.html ile aynı adımlar), bildirim gruplama
 */
"use strict";
let chromium;
try { ({ chromium } = require("playwright")); } catch (e) { console.log("Playwright yok — arayüz testleri ATLANDI."); process.exit(0); }
const { spawn } = require("child_process");
const http = require("http");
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
      const ctx = await browser.newContext({ viewport: { width: (opts && opts.w) || 1280, height: (opts && opts.h) || 900 }, acceptDownloads: true });
      await ctx.addInitScript((o) => { try { localStorage.setItem("emlakai.launchBarClosed", "1"); if (o.theme) localStorage.setItem("emlakai.theme", o.theme);
        if (o.session && !localStorage.getItem("emlakai.session")) localStorage.setItem("emlakai.session", o.session); if (o.admin) localStorage.setItem("emlakai.adminToken", o.admin); } catch (e) { /* */ } },
      { theme: opts && opts.theme, session: opts && opts.sess ? JSON.stringify(opts.sess) : opts && opts.user ? JSON.stringify({ token: reg.token, user: reg.user }) : "", admin: opts && opts.admin ? admTok : "" });
      const pg = await ctx.newPage();
      pg.__errs = [];
      pg.on("pageerror", (e) => pg.__errs.push(String(e)));
      pg.on("dialog", (d) => { pg.__errs.push("tarayıcı kutusu açıldı: " + d.message()); d.dismiss().catch(() => {}); });
      return { ctx, pg };
    };

    await t("sayfalar açık/koyu tema × 1280/390 px: sayfa hatası yok, yatay taşma yok", async () => {
      for (const theme of ["light", "dark"]) for (const w of [1280, 390]) {
        const { ctx, pg } = await newCtx({ theme, w, user: true });
        for (const p of ["", "ilanlar.html", "ilan-ver.html", "hesap.html", "ihaleler.html", "rehber.html", "eids.html", "eids-hata-mesajlari.html", "tasinmaz-numarasi.html", "emlakci-malik-eids-izni.html", "ucretsiz-ilan-ver.html", "emlak-ofisleri.html", "kvkk.html", "cerez-politikasi.html", "giris.html", "favoriler.html", "stil-rehberi.html"]) {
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

    await t("ana sayfa kategori / bölge kartları: istemci sunucunun bastığı dizine açık adresi korur (sabit biçimli eş sayfaya bağlamaz)", async () => {
      // Tek yayında ilan (Antalya / Manavgat satılık daire): /satilik-daire, /manavgat ve /manavgat-satilik-daire AYNI ilanı verir; dizine açık olan en özel olandır.
      const raw = await (await fetch(BASE, { headers: { Accept: "text/html" } })).text();
      const grid = (html, id, endMark) => [...html.split('id="' + id + '">')[1].split(endMark)[0].matchAll(/<a class="(?:cat|region)-card" href="([^"]+)">\s*<b>([^<]*)<\/b>/g)].map((m) => [m[2], m[1]]);
      const srvCat = grid(raw, "catGrid", 'id="regionGrid"'), srvReg = grid(raw, "regionGrid", "</section>");
      assert.ok(srvCat.length >= 1 && srvReg.length >= 1, "sunucu kart basmadı: " + JSON.stringify([srvCat, srvReg]));
      const { ctx, pg } = await newCtx({});
      await pg.goto(BASE, { waitUntil: "load" }); await sleep(900);
      const dom = await pg.evaluate(() => { const g = (id) => [...document.querySelectorAll("#" + id + " a")].map((a) => [a.querySelector("b").textContent.trim(), a.getAttribute("href")]); return { cat: g("catGrid"), reg: g("regionGrid") }; });
      assert.deepStrictEqual(dom.cat, srvCat, "kategori kartı adresi sunucununkinden farklı");
      assert.deepStrictEqual(dom.reg, srvReg, "bölge kartı adresi sunucununkinden farklı");
      assert.deepStrictEqual([dom.cat[0], dom.reg[0]], [["Satılık Daire", "/manavgat-satilik-daire"], ["Manavgat", "/manavgat-satilik-daire"]]);
      // hedef dizine açık; eski sabit biçimli adresler eş sayfadır (noindex)
      const robots = async (u) => ((await (await fetch(BASE + u.slice(1), { headers: { Accept: "text/html" } })).text()).match(/<meta name="robots" content="([^"]*)"/i) || [])[1] || "";
      assert.ok(!/noindex/.test(await robots(dom.cat[0][1])), "kartın gittiği sayfa noindex");
      assert.ok(/noindex/.test(await robots("/satilik-daire")) && /noindex/.test(await robots("/manavgat")), "sabit biçimli adres artık eş sayfa değil: testi güncelleyin");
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

    // ── Telefon paketi (≤ 760 px): detay sırası, iletişim çubuğu, alt sekme çubuğu, dokunma hedefleri ──
    const barState = (pg) => pg.evaluate(() => {
      const box = (sel) => { const e = document.querySelector(sel); if (!e || getComputedStyle(e).display === "none") return null; const r = e.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom) }; };
      return { tab: box("#tabBar"), act: box("#actBar"), vh: innerHeight, pad: parseFloat(getComputedStyle(document.body).paddingBottom),
        btns: [...document.querySelectorAll("#actBar a")].map((a) => a.id),
        current: [...document.querySelectorAll("#tabBar a[aria-current] .tb-txt")].map((a) => a.textContent.trim()) };
    });
    await t("telefon 390×844: ilan detayında fiyat ilk ekranda, sıra doğru; iletişim çubuğu sekme çubuğunun hemen üstünde; Ara aç-sonra-ara", async () => {
      const { ctx, pg } = await newCtx({ w: 390, h: 844 });            // ziyaretçi (ilan sahibi değil)
      await pg.goto(BASE + "ilan.html?id=" + listingId, { waitUntil: "load" }); await sleep(900);
      const r = await pg.evaluate(() => {
        const top = (sel) => { const e = document.querySelector(sel); return e ? Math.round(e.getBoundingClientRect().top + scrollY) : null; };
        const price = document.querySelector("#detailRoot .price").getBoundingClientRect();
        return { priceTop: Math.round(price.top), priceBottom: Math.round(price.bottom),
          order: ["#galleryMain", "#detailRoot .price", "#eidsVerifiedBadge", ".key-facts", ".desc-text", ".spec-table", ".seller", ".safety-box", "#msgCard", "#similarCard"].map(top),
          facts: [...document.querySelectorAll(".key-facts dt")].map((e) => e.textContent), values: [...document.querySelectorAll(".key-facts dd")].map((e) => e.textContent),
          over: document.documentElement.scrollWidth - document.documentElement.clientWidth };
      });
      const b = await barState(pg);
      assert.ok(r.priceTop < 844, "fiyat ilk ekranda değil: " + r.priceTop);
      assert.ok(b.act && b.tab, "iletişim çubuğu ya da sekme çubuğu görünmüyor");
      assert.ok(r.priceBottom <= b.act.top, `fiyat çubukların altında kalıyor (${r.priceBottom} > ${b.act.top})`);
      assert.ok(Math.abs(b.act.bottom - b.tab.top) <= 1 && b.tab.bottom === b.vh, "çubuklar üst üste oturmuyor: " + JSON.stringify(b));
      assert.ok(b.pad >= b.vh - b.act.top, "sayfa altı çubuklar kadar boşluk bırakmıyor");
      assert.ok(r.order.every((v) => v != null) && r.order.every((v, i) => i === 0 || v >= r.order[i - 1]), "detay sırası bozuk: " + r.order);
      assert.deepStrictEqual([r.facts, r.values], [["Oda", "Alan", "Tür"], ["3+1", "120 m²", "Daire"]], "öne çıkan bilgiler (eksik alan atlanır, uydurma yok)");
      assert.deepStrictEqual(b.btns, ["barCall", "barWa", "barMsg"]);
      assert.strictEqual(r.over, 0);
      assert.strictEqual(await pg.locator("#barCall").getAttribute("href"), "#", "numara ilk dokunuştan önce açık");
      await pg.click("#barCall"); await sleep(150);
      for (const sel of ["#barCall", "#callBtn"]) { assert.ok(/^tel:\+90/.test(await pg.locator(sel).getAttribute("href")), sel + " aranabilir olmadı"); assert.ok(/0532 111 22 33/.test(await pg.locator(sel).innerText()), sel + " numarayı göstermiyor"); }
      await pg.click("#barMsg"); await sleep(700);
      assert.strictEqual(await pg.evaluate(() => document.activeElement.id), "mName", "Mesaj düğmesi forma odaklanmadı");
      // sunucunun botlar için bastığı içerik de aynı şeridi taşır (fiyattan sonra)
      const raw = await (await fetch(BASE + "ilan.html?id=" + listingId)).text();
      assert.ok(/<p class="price"[^>]*>[^<]+<\/p>\s*<dl class="key-facts"><div><dt>Oda<\/dt><dd>3\+1<\/dd>/.test(raw), "sunucu işlemesinde bilgi şeridi yok");
      assert.deepStrictEqual(pg.__errs, []);
      await ctx.close();
    });

    await t("telefon: telefonu gizli satıcıda yalnız Mesaj; kendi ilanında ve önizlemede iletişim çubuğu yok", async () => {
      const priv = (hidePhone) => post("api/auth/update", { privacy: { hidePhone, hideName: false, showEmail: false, showAvatar: false } }, U);
      await priv(true);
      try {
        const { ctx, pg } = await newCtx({ w: 390, h: 844 });
        await pg.goto(BASE + "ilan.html?id=" + listingId, { waitUntil: "load" }); await sleep(900);
        assert.deepStrictEqual((await barState(pg)).btns, ["barMsg"], "telefon gizliyken arama/WhatsApp düğmesi çıktı");
        assert.strictEqual(await pg.locator("#callBtn").count(), 0);
        await ctx.close();
      } finally { await priv(false); }
      const taslak = await post("api/listings", { segment: "diger", category: "satilik", kind: "ikinciel", kindLabel: "İkinci El & Sıfır Alışveriş", city: "İzmir", district: "Konak", price: 1500, title: "Arayüz deneme taslağı", desc: "x", photos: [], seller: { name: "T", type: "sahibinden" }, details: {} }, U);
      const { ctx, pg } = await newCtx({ w: 390, h: 844, user: true });    // ilan sahibi
      await pg.goto(BASE + "ilan.html?id=" + listingId, { waitUntil: "load" }); await sleep(900);
      let b = await barState(pg);
      assert.ok(!b.act && b.tab, "kendi ilanında iletişim çubuğu çıktı");
      assert.ok(!(await pg.locator("#msgCard").isVisible()), "kendi ilanında mesaj formu açık");
      await pg.goto(BASE + "ilan.html?id=" + taslak.id, { waitUntil: "load" }); await sleep(900);   // yayında olmayan "diğer" ilanı: önizleme
      b = await barState(pg);
      assert.ok(/Önizleme/.test(await pg.locator("#detailRoot .notice").first().innerText()), "önizleme bandı yok");
      assert.ok(!b.act && b.tab, "önizlemede iletişim çubuğu çıktı");
      assert.deepStrictEqual(await pg.locator(".key-facts dt").allInnerTexts(), ["Tür"], "'diğer' ilanında bilgi şeridi");
      assert.deepStrictEqual(pg.__errs, []);
      await ctx.close();
    });

    await t("telefon: alt sekme çubuğu ana sayfa/ilanlar/favoriler/hesabım'da var, yönetim ve ilan-ver'de yok; 1280 px'te çubuklar görünmez", async () => {
      const { ctx, pg } = await newCtx({ w: 390, h: 844, user: true });
      for (const [p, cur] of [["", "Ana Sayfa"], ["ilanlar.html", "Ara"], ["favoriler.html", "Favoriler"], ["hesap.html", "Hesabım"]]) {
        await pg.goto(BASE + p, { waitUntil: "load" }); await sleep(400);
        const b = await barState(pg);
        assert.ok(b.tab && b.tab.bottom === b.vh && b.pad >= b.vh - b.tab.top, (p || "index") + ": sekme çubuğu yok ya da sayfa altı boşluğu eksik");
        assert.deepStrictEqual(b.current, [cur], (p || "index") + ": aria-current");
        assert.deepStrictEqual(await pg.locator("#tabBar a").evaluateAll((as) => as.map((a) => a.getAttribute("href"))), ["index.html", "ilanlar.html", "ilan-ver.html", "favoriler.html", "hesap.html"]);
      }
      for (const p of ["admin.html", "ilan-ver.html"]) {
        await pg.goto(BASE + p, { waitUntil: "load" }); await sleep(400);
        assert.strictEqual(await pg.locator("#tabBar, #actBar").count(), 0, p + ": alt çubuk olmamalı");
      }
      assert.deepStrictEqual(pg.__errs, []);
      await ctx.close();
      const anon = await newCtx({ w: 390, h: 844 });                    // oturumsuz: Hesabım girişe gider
      await anon.pg.goto(BASE + "giris.html", { waitUntil: "load" }); await sleep(400);
      assert.strictEqual(await anon.pg.locator("#tabBar a").last().getAttribute("href"), "giris.html");
      assert.deepStrictEqual((await barState(anon.pg)).current, ["Hesabım"]);
      await anon.ctx.close();
      const wide = await newCtx({ w: 1280 });
      for (const p of ["", "ilan.html?id=" + listingId]) {
        await wide.pg.goto(BASE + p, { waitUntil: "load" }); await sleep(600);
        const b = await barState(wide.pg);
        assert.ok(!b.tab && !b.act && b.pad === 0, (p || "index") + " 1280 px: alt çubuk görünüyor ya da gövdeye boşluk eklendi");
        if (p) assert.strictEqual(await wide.pg.evaluate(() => getComputedStyle(document.querySelector(".key-facts")).display), "none", "bilgi şeridi masaüstünde görünüyor");
      }
      await wide.ctx.close();
    });

    // 44 px kuralının kapsadığı öğeler. KAPSAM DIŞI (bilerek listede yok): cümle içi bağlantılar, kırıntı (.breadcrumb a),
    // alt bilgi bağlantıları (.site-footer a), kutucuk/radyo girdisinin kendisi (dokunma alanı sarmalayan etikettir) ve
    // görünmez dosya girdileri. İlan kartı bağlantıları ve küçük resimler zaten büyüktür.
    const TAP = ["button", "a.btn", "input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file])", "select", "textarea", "summary",
      "[role=tab]", "[role=button]", ".logo", ".main-nav a", ".tabbar a", ".actbar a", ".tab-btn", "a.chip", ".home-more", ".h-quick a", ".pager a",
      ".seller-shop", ".verify-act a", "label:has(> input[type=checkbox])", "label:has(> input[type=radio])"].join(", ");
    await t("telefon 390 px dokunma hedefleri: ana sayfa, ilanlar, ilan detayı, hesabım — 44 px altı öğe yok; 12 px altı yazı yok", async () => {
      const probe = (pg) => pg.evaluate((TAP) => {
        const vis = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none"; };
        const name = (e) => e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + (typeof e.className === "string" && e.className ? "." + e.className.trim().split(/\s+/).join(".") : "");
        const els = [...document.querySelectorAll(TAP)].filter(vis);
        const small = els.filter((e) => { const r = e.getBoundingClientRect(); return r.width < 43.5 || r.height < 43.5; }).map((e) => { const r = e.getBoundingClientRect(); return name(e) + " " + Math.round(r.width) + "×" + Math.round(r.height); });
        const tiny = [...document.querySelectorAll("body *")].filter((e) => vis(e) && !e.closest("svg") && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 11.95).map(name);
        return { n: els.length, small, tiny, body: getComputedStyle(document.body).fontSize };
      }, TAP);
      for (const [p, user] of [["", false], ["ilanlar.html", false], ["ilan.html?id=" + listingId, false], ["hesap.html", true]]) {
        const { ctx, pg } = await newCtx({ w: 390, h: 844, user });
        await pg.goto(BASE + p, { waitUntil: "load" }); await sleep(900);
        let r = await probe(pg);
        assert.ok(r.n >= 10, (p || "index") + ": ölçülecek öğe bulunamadı");
        assert.deepStrictEqual(r.small, [], (p || "index") + ": 44 px altı dokunma hedefi");
        assert.deepStrictEqual(r.tiny, [], (p || "index") + ": 12 px altı yazı");
        assert.strictEqual(r.body, "16px");
        await pg.click("#menuToggle"); await sleep(200);               // açılır menünün öğeleri de kapsamda
        r = await probe(pg);
        assert.deepStrictEqual(r.small, [], (p || "index") + " (menü açık): 44 px altı dokunma hedefi");
        if (p === "hesap.html") { await pg.click("#menuToggle"); await pg.click('#myTabs [data-tab="profile"]'); await sleep(300); assert.deepStrictEqual((await probe(pg)).small, [], "hesabım › hesap bilgileri: 44 px altı dokunma hedefi"); }
        assert.deepStrictEqual(pg.__errs, []);
        await ctx.close();
      }
    });

    // ── Yayın yolculuğu: beş adımlık çizgi, durum aileleri, İlan Ver'de yerinde doğrulama, e-Devlet dönüşü ──
    // (Telefon paketinden SONRA çalışır: buradaki yayındaki ilanlar ilan detayındaki "benzer ilanlar" kartına girer.)
    const yol = (pg, root) => pg.evaluate((root) => [...document.querySelectorAll(root + " .yol:not(.yol-mini) .yol-s")].map((e) => e.dataset.step + ":" + e.className.replace("yol-s is-", "")), root);
    const fillForm = async (pg, no, title) => {
      await pg.click('#startGrid [data-start="emlak"]'); await pg.click("#stSkip"); await sleep(250);
      await pg.click("#wzGroup li >> nth=0"); await pg.click('#wzKind li[data-v="daire"]'); await pg.click('#wzCat li[data-v="satilik"]'); await pg.click("#wzGo"); await sleep(450);
      await pg.selectOption("#pCity", "İzmir"); await pg.selectOption("#pDistrict", "Konak"); await pg.fill("#pPrice", "4250000"); await pg.fill("#pM2", "120"); await pg.selectOption("#pRooms", "3+1");
      await pg.fill("#kf_tasinmazNo", no); await pg.fill("#pTitle", title); await pg.selectOption("#pSellerType", "ofis"); await pg.fill("#pLicense", "0700123");
      await pg.check("#featBoxes input >> nth=1"); await sleep(700);   // taslak 0,5 sn sonra yazılır
    };
    const sendForm = async (pg, state) => {
      await pg.click("#toPreview"); await sleep(400); await pg.click("#publishBtn");
      await pg.waitForSelector(`#ivDoneState[data-state="${state}"]`, { timeout: 15000 });
      return pg.evaluate(() => ({ h2: document.querySelector("#ivDoneBody h2").textContent, chip: document.querySelector("#ivDoneBody .state-chip").className + "|" + document.querySelector("#ivDoneBody .state-chip").textContent.trim(),
        step4: [...document.querySelectorAll("#ivSteps li")].map((li) => li.textContent.trim() + (li.classList.contains("on") ? "*" : "")), text: document.querySelector("#ivDoneBody").innerText }));
    };
    // yeni bileşenlerin dokunma hedefi (≥ 44 px) ve yazı ölçeği (≥ 12 px): kök öğenin içinde ölç
    const tapIn = (pg, root) => pg.evaluate(({ TAP, root }) => {
      const host = document.querySelector(root); if (!host) return { n: 0, small: ["kök yok"], tiny: [] };
      const vis = (e) => { const r = e.getBoundingClientRect(); const st = getComputedStyle(e); return r.width > 0 && r.height > 0 && st.visibility !== "hidden" && st.display !== "none"; };
      const name = (e) => e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + (typeof e.className === "string" && e.className ? "." + e.className.trim().split(/\s+/).join(".") : "");
      const els = [...host.querySelectorAll(TAP)].filter(vis);
      return { n: els.length, small: els.filter((e) => { const r = e.getBoundingClientRect(); return r.width < 43.5 || r.height < 43.5; }).map((e) => { const r = e.getBoundingClientRect(); return name(e) + " " + Math.round(r.width) + "×" + Math.round(r.height); }),
        tiny: [...host.querySelectorAll("*")].filter((e) => vis(e) && !e.closest("svg") && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 11.95).map(name) };
    }, { TAP, root });
    const reg2 = await post("api/auth/register", { name: "Yolculuk Üye", email: "yol" + Date.now() + "@ex.com", phone: "05367778899", password: "Sifre12345!", consent: true, userType: "emlak_isletmesi" }, { "X-Forwarded-For": "4.4.4.7" });
    await t("yayın yolculuğu (390 px): yeni üye İlan Ver'de telefonu doğrular, e-Devlet'ten forma geri döner, gönderir; çip 'Yayında'", async () => {
      const { ctx, pg } = await newCtx({ w: 390, h: 844, sess: { token: reg2.token, user: reg2.user } });
      await pg.goto(BASE + "ilan-ver.html", { waitUntil: "load" }); await sleep(800);
      assert.deepStrictEqual(await yol(pg, "#yolCard"), ["telefon:now", "kimlik:wait", "bilgi:wait", "sorgu:wait", "yayin:wait"], "yeni üyede çizgi");
      assert.deepStrictEqual(await pg.locator("#ivSteps li span").allInnerTexts(), ["Kategori", "İlan Detayları", "Önizleme", "Gönderildi"], "4. adım 'Gönderildi' olmalı");
      assert.strictEqual(await pg.locator("#prepBox .prep-list li").count(), 3, "hazırlık listesi üç madde");
      assert.strictEqual(await pg.locator("#prepBox .prep-list li.is-done").count(), 0, "doğrulanmamış telefon 'tamam' görünüyor");
      // her adımda simge + sözcük (renk tek başına anlam taşımaz)
      assert.ok(await pg.evaluate(() => [...document.querySelectorAll("#yolCard .yol:not(.yol-mini) .yol-s")].every((li) => li.querySelector("svg.ic") && li.querySelector("b").textContent.trim() && li.querySelector("em").textContent.trim())), "adımda simge ya da sözcük eksik");
      // 1) telefon: SAYFADAN AYRILMADAN
      await pg.click("#otpSend"); await sleep(600);
      let tp = await tapIn(pg, "#yolCard");
      assert.ok(tp.n >= 5, "çizgi kartında ölçülecek öğe yok"); assert.deepStrictEqual([tp.small, tp.tiny], [[], []], "çizgi kartı: 44 px altı hedef / 12 px altı yazı");
      const code = ((await pg.locator("#otpDev").innerText()).match(/\d{6}/) || [])[0]; assert.ok(code, "test kodu görünmedi");
      await pg.fill("#otpCode", code); await pg.click("#otpVerify"); await sleep(800);
      assert.ok(/ilan-ver\.html$/.test(pg.url()), "telefon doğrulaması sayfadan ayırdı");
      assert.deepStrictEqual(await yol(pg, "#yolCard"), ["telefon:done", "kimlik:now", "bilgi:wait", "sorgu:wait", "yayin:wait"], "telefon sonrası çizgi");
      assert.strictEqual(await pg.locator("#prepBox .prep-list li.is-done").count(), 1, "telefon maddesi işaretlenmedi");
      // 2) form doldurulur; e-Devlet'e formun içinden gidilir, dönüşte form aynen durur
      await fillForm(pg, "104000777", "Yolculuk deneme dairesi");
      assert.ok(await pg.locator("#warnEids").isVisible(), "formda e-Devlet düğmesi yok");
      const draft = await pg.evaluate(() => JSON.parse(localStorage.getItem("emlakai.ilanDraft") || "null"));
      assert.ok(draft && draft.form.kf.tasinmazNo === "104000777" && !JSON.stringify(draft).includes("data:image"), "taslak yazılmadı ya da fotoğraf taşıyor");
      await Promise.all([pg.waitForURL(/ilan-ver\.html$/, { timeout: 10000 }), pg.click("#warnEids")]); await sleep(1200);
      const f = await pg.evaluate(() => ({ open: document.querySelector("#ilanVerForm").style.display !== "none", city: document.querySelector("#pCity").value, dist: document.querySelector("#pDistrict").value,
        price: document.querySelector("#pPrice").value, m2: document.querySelector("#pM2").value, rooms: document.querySelector("#pRooms").value, no: document.querySelector("#kf_tasinmazNo").value,
        title: document.querySelector("#pTitle").value, st: document.querySelector("#pSellerType").value, lic: document.querySelector("#pLicense").value,
        feats: document.querySelectorAll("#featBoxes input:checked").length, note: document.querySelector("#ivError").innerText, warnHidden: document.querySelector("#eidsUserWarn").hidden,
        mark: JSON.parse(localStorage.getItem("emlakai.ilanDraft") || "{}").eidsAt }));
      assert.deepStrictEqual([f.open, f.city, f.dist, f.price, f.m2, f.rooms, f.no, f.title, f.st, f.lic, f.feats], [true, "İzmir", "Konak", "4250000", "120", "3+1", "104000777", "Yolculuk deneme dairesi", "ofis", "0700123", 1], "form e-Devlet dönüşünde bozuldu");
      assert.ok(/kimlik doğrulamanız tamamlandı/i.test(f.note) && f.warnHidden && f.mark === 0, "dönüş iletisi / uyarı / tek kullanımlık işaret: " + JSON.stringify(f));
      assert.deepStrictEqual(await pg.evaluate(() => [...document.querySelectorAll("#yolCard .yol:not(.yol-mini) .yol-s")].map((e) => e.className.replace("yol-s is-", ""))), ["done", "done", "now", "wait", "wait"], "e-Devlet sonrası çizgi ilerlemedi");
      assert.deepStrictEqual((await ctx.cookies()).map((c) => c.name), [], "e-Devlet dönüşünden sonra çerez kaldı");
      assert.strictEqual(await pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, "390 px yatay taşma");
      // 3) gönder → çip
      const d = await sendForm(pg, "YAYINDA");
      assert.strictEqual(d.h2, "İlanınız yayında"); assert.strictEqual(d.chip, "state-chip st-tamam|Yayında");
      assert.strictEqual(d.step4[3], "4Gönderildi*");
      assert.deepStrictEqual(await yol(pg, "#ivDoneBody"), ["telefon:done", "kimlik:done", "bilgi:done", "sorgu:done", "yayin:done"]);
      assert.strictEqual(await pg.evaluate(() => localStorage.getItem("emlakai.ilanDraft")), null, "gönderilen ilanın taslağı silinmedi");
      assert.strictEqual(await pg.locator("#tabBar").count(), 0, "ilan-ver'de alt sekme çubuğu olmamalı");
      tp = await tapIn(pg, "#ivDone");
      assert.deepStrictEqual([tp.small, tp.tiny], [[], []], "gönderim sonrası ekranı: 44 px altı hedef / 12 px altı yazı");
      assert.strictEqual(await pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, "gönderim sonrası ekranı 390 px yatay taşma");
      assert.deepStrictEqual(pg.__errs, []);
      await ctx.close();
    });

    await t("yayın yolculuğu: 'gönderildi' ≠ 'yayında' (sorgu sürerken 'EİDS sorgusunda'), ret 'Yetki bulunamadı' + malik yönergesi; yarım kalan taslak bandı", async () => {
      const { ctx, pg } = await newCtx({ sess: { token: reg2.token, user: reg2.user } });
      await pg.goto(BASE + "ilan-ver.html", { waitUntil: "load" }); await sleep(800);
      await fillForm(pg, "9990012", "Sorgusu süren daire");                        // mock: hep HTTP 500 → sorgu beklemede kalır
      let d = await sendForm(pg, "EIDS_BEKLIYOR");
      assert.strictEqual(d.h2, "İlanınız gönderildi"); assert.strictEqual(d.chip, "state-chip st-sirada|EİDS sorgusunda");
      assert.ok(/Henüz yayında değil/.test(d.text) && !/İlanınız yayında/.test(d.text), "gönderilen ilan yayında gibi anlatılıyor");
      assert.deepStrictEqual(await yol(pg, "#ivDoneBody"), ["telefon:done", "kimlik:done", "bilgi:done", "sorgu:busy", "yayin:wait"]);
      await pg.goto(BASE + "ilan-ver.html", { waitUntil: "load" }); await sleep(700);
      await fillForm(pg, "9990004", "Yetkisi olmayan daire");                       // mock: ERR-004
      // yarım bırakıp yeniden açınca: taslak kendiliğinden açılmaz, bant sorar
      await pg.goto(BASE + "ilan-ver.html", { waitUntil: "load" }); await sleep(700);
      assert.ok(await pg.locator("#draftBar").isVisible() && /Satılık Daire/.test(await pg.locator("#draftBar").innerText()), "yarım kalan ilan bandı yok");
      assert.ok(!(await pg.locator("#ilanVerForm").isVisible()), "taslak sormadan açıldı");
      await pg.click("#draftGo"); await sleep(500);
      assert.strictEqual(await pg.locator("#kf_tasinmazNo").inputValue(), "9990004");
      d = await sendForm(pg, "REDDEDILDI");
      assert.strictEqual(d.h2, "İlanınız gönderildi"); assert.strictEqual(d.chip, "state-chip st-durdu|Yetki bulunamadı");
      assert.ok(/ERR-004/.test(d.text), "sunucunun verdiği neden gösterilmiyor");
      assert.deepStrictEqual((await yol(pg, "#ivDoneBody")).slice(3), ["sorgu:stop", "yayin:wait"]);
      // malik yönergesi: tek dokunuşla WhatsApp + kopyala; adımlar eids.html ile aynı metin
      await pg.click("#ivDoneOwner"); await sleep(300);
      const note = await pg.evaluate(() => ({ href: document.querySelector("#onWa").href, text: document.querySelector("#onText").value, steps: EMLAK.config.eids.ownerNote.steps, copy: !!document.querySelector("#onCopy") }));
      assert.ok(note.href.startsWith("https://wa.me/?text=") && decodeURIComponent(note.href.split("text=")[1]) === note.text && note.copy, "WhatsApp bağlantısı / kopyala düğmesi");
      assert.ok(note.steps.every((x) => note.text.includes(x)) && note.text.includes("0700123") && /eids\.html/.test(note.text), "ileti adımları / yetki belge no / rehber bağlantısı");
      const guide = (await (await fetch(BASE + "eids.html")).text()).replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
      const norm = (x) => x.replace(/[“”"’'.;,()]/g, "").replace(/\s+/g, " ").toLocaleLowerCase("tr-TR");
      for (const key of ["EİDS Taşınmaz İlanı Yayınlama İzni İşlemleri", "İlan Yayınlama İzni Ver", "Devam Et", "Yetki Belgesi Numarası", "Sorgula", "tapuda işlem yapma yetkisi vermez"]) {
        assert.ok(norm(note.text).includes(norm(key)) && norm(guide).includes(norm(key)), "ileti ile eids.html ayrışmış: " + key);
      }
      await pg.keyboard.press("Escape"); await sleep(150);
      assert.strictEqual(await pg.locator("#ownerNote").count(), 0, "pencere Esc ile kapanmadı");
      assert.deepStrictEqual(pg.__errs, []);
      await ctx.close();
    });

    await t("durum → aile eşlemesi: sunucunun her durumu + kilit/taslak; tek sonraki adım üyenin eksiğine döner; çerez sayfası taslak süresini doğru yazar", async () => {
      const { ctx, pg } = await newCtx({ user: true });
      await pg.goto(BASE + "eids.html", { waitUntil: "load" }); await sleep(300);
      const r = await pg.evaluate(() => {
        const LS = EMLAK.app.listingState, E = EMLAK.config.eids;
        const full = { phoneVerified: true, eids: { verified: true } }, none = { phoneVerified: false, eids: { verified: false } }, phone = { phoneVerified: true, eids: { verified: false } };
        const L = (status, state, x) => Object.assign({ id: "EA1", segment: "emlak", status, seller: { type: "ofis", license: "0700123" }, eidsCheck: state ? { state, message: "NEDEN" } : null }, x || {});
        const row = (l, ctx) => { const s = LS(l, Object.assign({ user: full, publishEnabled: true }, ctx || {})); return [s.key, s.family, s.label, s.action, s.owner].join("|"); };
        return {
          map: {
            ONAYLI_active: row(L("active", "ONAYLI")), EIDS_BEKLIYOR: row(L("pending", "EIDS_BEKLIYOR")), hold: row(L("pending", "EIDS_BEKLIYOR", { eidsCheck: { state: "EIDS_BEKLIYOR", hold: "admin" } })),
            KULLANICI_KODU_GEREKLI: row(L("pending", "KULLANICI_KODU_GEREKLI"), { user: phone }), HATALI_ALAN: row(L("pending", "HATALI_ALAN")),
            SURESI_DOLDU: row(L("rejected", "SURESI_DOLDU")), REDDEDILDI: row(L("rejected", "REDDEDILDI")), YETKI_DUSTU: row(L("rejected", "YETKI_DUSTU")),
            DOGRULAMA_GEREKLI: row(L("pending", "DOGRULAMA_GEREKLI")), yok: row(L("pending", null)), kaldirildi: row(L("rejected", "ONAYLI", { adminRemoved: "2026-12-18" })), eskiRed: row(L("rejected", null)), sikayet: row(L("pending", "ONAYLI", { reported: true })),
            kilit: row(L("pending", null), { publishEnabled: false }), diger: row(L("pending", null, { segment: "diger" })),
            redSahibinden: row(L("rejected", "REDDEDILDI", { seller: { type: "sahibinden" } })), redArac: row(L("rejected", "REDDEDILDI", { segment: "vasita" })),
          },
          // sorgu gerektiren adım: telefon yoksa önce telefon, kimlik yoksa önce e-Devlet; kilit kapalıyken sunulmaz
          need: [row(L("rejected", "SURESI_DOLDU"), { user: none }), row(L("rejected", "SURESI_DOLDU"), { user: phone }), row(L("rejected", "REDDEDILDI"), { publishEnabled: false }), row(L("pending", "KULLANICI_KODU_GEREKLI")),
            row(L("pending", null), { user: none, publishEnabled: false }), row(L("pending", null), { user: phone, publishEnabled: false })],
          text: [LS(L("rejected", "REDDEDILDI"), { user: full }).text, LS(L("pending", null), { user: full, publishEnabled: false }).text],
          families: Object.values(E.states).every((d) => EMLAK.chip(d.family, d.label).includes("svg") && d.label && (d.action === null || d.action === "hazirlik" || E.actions[d.action])),
          server: ["EIDS_BEKLIYOR", "REDDEDILDI", "KULLANICI_KODU_GEREKLI", "HATALI_ALAN", "SURESI_DOLDU", "YETKI_DUSTU", "DOGRULAMA_GEREKLI"].every((k) => E.states[k]),
          steps: [EMLAK.app.journeySteps({ user: none }), EMLAK.app.journeySteps({ user: full, listing: L("pending", "HATALI_ALAN") }), EMLAK.app.journeySteps({ user: none, listing: L("active", "ONAYLI") }),
            EMLAK.app.journeySteps({ user: full, publishEnabled: false }), EMLAK.app.journeySteps({ user: full, listing: L("rejected", "ONAYLI", { adminRemoved: "2026-12-18" }) })].map((a) => a.map((x) => x.status).join(",")),
          words: EMLAK.app.journeySteps({ user: none }).every((x) => x.icon && EMLAK.ICONS[x.icon] && x.word), n: E.journey.length, days: E.draftDays,
        };
      });
      assert.deepStrictEqual(r.map, {
        ONAYLI_active: "YAYINDA|tamam|Yayında||false", EIDS_BEKLIYOR: "EIDS_BEKLIYOR|sirada|EİDS sorgusunda||false", hold: "EIDS_BEKLIYOR|sirada|EİDS sorgusunda||false",
        KULLANICI_KODU_GEREKLI: "KULLANICI_KODU_GEREKLI|sizde|e-Devlet doğrulaması gerekli|kimlik|false", HATALI_ALAN: "HATALI_ALAN|sizde|Bilgiyi düzeltin|duzelt|false",
        SURESI_DOLDU: "SURESI_DOLDU|sizde|Süresi doldu|yenile|false", REDDEDILDI: "REDDEDILDI|durdu|Yetki bulunamadı|tekrar|true", YETKI_DUSTU: "YETKI_DUSTU|durdu|Yetki sona erdi|tekrar|true",
        DOGRULAMA_GEREKLI: "DOGRULAMA_GEREKLI|sizde|Yeniden doğrulama gerekli|sorgu|false", yok: "SORGU_GEREKLI|sizde|Yetki sorgusu yapılmadı|sorgu|false",
        kaldirildi: "KALDIRILDI|durdu|Yayından kaldırıldı|yardim|false",
        eskiRed: "SORGU_GEREKLI|sizde|Yetki sorgusu yapılmadı|sorgu|false", sikayet: "INCELEMEDE|sirada|İncelemede||false",
        kilit: "TASLAK_KILIT|sirada|Taslak||false", diger: "TASLAK_DIGER|sirada|Taslak||false",
        redSahibinden: "REDDEDILDI|durdu|Yetki bulunamadı|tekrar|false", redArac: "REDDEDILDI|durdu|Yetki bulunamadı|tekrar|false",
      });
      assert.deepStrictEqual(r.need, ["SURESI_DOLDU|sizde|Süresi doldu|telefon|false", "SURESI_DOLDU|sizde|Süresi doldu|kimlik|false", "REDDEDILDI|durdu|Yetki bulunamadı||true", "SORGU_GEREKLI|sizde|Yetki sorgusu yapılmadı|sorgu|false",
        "TASLAK_KILIT|sirada|Taslak|telefon|false", "TASLAK_KILIT|sirada|Taslak|kimlik|false"]);   // yayın kapalıyken yalnız hesap hazırlığı sunulur
      assert.strictEqual(r.text[0], "NEDEN", "sunucunun verdiği neden öncelikli değil"); assert.ok(/kapalı/.test(r.text[1]) && !/\d/.test(r.text[1]), "kilit metni tarih/süre sözü veriyor");
      assert.ok(r.families && r.server && r.words && r.n === 5, JSON.stringify([r.families, r.server, r.words, r.n]));
      assert.deepStrictEqual(r.steps, ["now,wait,wait,wait,wait", "done,done,now,wait,wait", "done,done,done,done,done", "done,done,now,off,off", "done,done,done,done,stop"]);
      const cerez = (await (await fetch(BASE + "cerez-politikasi.html")).text());
      assert.ok(cerez.includes("emlakai.ilanDraft") && cerez.includes("en geç " + r.days + " gün sonra silinir"), "çerez sayfasında taslak anahtarı / süresi");
      await ctx.close();
    });

    await t("Hesabım › İlanlarım: satırda aile çipi + tek birincil eylem + başarım; 'Yeniden sorgula'; aynı bildirim ×2; Doğrulamalar'da çizgi", async () => {
      const R2 = { "X-User-Token": reg2.token };
      const { ctx, pg } = await newCtx({ sess: { token: reg2.token, user: reg2.user } });
      await pg.goto(BASE + "hesap.html", { waitUntil: "load" }); await sleep(900);
      const rows = await pg.evaluate(() => Object.fromEntries([...document.querySelectorAll("#myList .my-row")].map((r) => [r.dataset.state, {
        chip: r.querySelector(".state-chip").className.replace("state-chip ", "") + "|" + r.querySelector(".state-chip").textContent.trim(),
        primary: [...r.querySelectorAll(".my-acts > .btn:not(.ghost)")].map((b) => b.textContent.trim()), thumb: !!r.querySelector(".my-thumb svg, .my-thumb img"),
        perf: r.querySelector(".my-perf").textContent.replace(/\s+/g, " ").trim(), mini: r.querySelectorAll(".yol-mini .yol-s").length, owner: !!r.querySelector("[data-owner]") }])));
      assert.deepStrictEqual(Object.keys(rows).sort(), ["EIDS_BEKLIYOR", "REDDEDILDI", "YAYINDA"]);
      assert.deepStrictEqual([rows.YAYINDA.chip, rows.YAYINDA.primary], ["st-tamam|Yayında", []]);
      assert.deepStrictEqual([rows.EIDS_BEKLIYOR.chip, rows.EIDS_BEKLIYOR.primary], ["st-sirada|EİDS sorgusunda", []]);
      assert.deepStrictEqual([rows.REDDEDILDI.chip, rows.REDDEDILDI.primary, rows.REDDEDILDI.owner], ["st-durdu|Yetki bulunamadı", ["Yeniden sorgula"], true]);
      assert.ok(Object.values(rows).every((x) => x.thumb && x.mini === 5 && /0 görüntülenme/.test(x.perf) && /0 mesaj/.test(x.perf) && !/favori/.test(x.perf)), "görsel / mini çizgi / başarım (favori sayısı sunucuda yoksa yazılmaz): " + JSON.stringify(rows));
      assert.strictEqual(await pg.locator("#myList .my-row .my-acts > .btn:not(.ghost)").count(), 1, "birden çok birincil eylem");
      // yeniden sorgula → aynı ret bildirimi ikinci kez gelir → tek satırda ×2
      await pg.click('#myList .my-row[data-state="REDDEDILDI"] [data-act="tekrar"]');
      await pg.waitForFunction(() => /sorgusu başlatıldı/.test((document.querySelector("#myOut") || {}).textContent || ""), null, { timeout: 8000 });
      for (let i = 0; i < 40; i++) { const n = (await (await fetch(BASE + "api/my/notifications", { headers: R2 })).json()).notifications.filter((x) => x.type === "eids_red").length; if (n >= 2) break; await sleep(150); }
      await pg.goto(BASE + "hesap.html", { waitUntil: "load" }); await sleep(900);
      const nt = await pg.evaluate(() => [...document.querySelectorAll("#notifBox .notif-item")].map((p) => p.querySelector("b").textContent + (p.querySelector(".notif-x") ? p.querySelector(".notif-x").textContent : "")));
      assert.ok(nt.includes("İlan reddedildi×2") && nt.filter((x) => /^İlan reddedildi/.test(x)).length === 1, "aynı bildirim gruplanmadı: " + nt);
      await pg.click('#myTabs [data-tab="profile"]'); await sleep(250);
      assert.deepStrictEqual(await yol(pg, "#vfLine"), ["telefon:done", "kimlik:done", "bilgi:now", "sorgu:wait", "yayin:wait"]);
      assert.deepStrictEqual(pg.__errs, []);
      await ctx.close();
      // e-Devlet Hesabım'dan başlatıldıysa dönüş Hesabım'da kalır (forma yönlendirme yalnız İlan Ver'den gidildiyse); hata dönüşünde taslak bağlantısı
      const two = await newCtx({ sess: { token: reg2.token, user: reg2.user } });
      await two.pg.goto(BASE + "hesap.html?eids=ok", { waitUntil: "load" }); await sleep(700);
      assert.ok(/hesap\.html\?eids=ok/.test(two.pg.url()) && /tamamlandı/.test(await two.pg.locator("#eidsReturn").innerText()));
      await two.pg.evaluate((uid) => localStorage.setItem("emlakai.ilanDraft", JSON.stringify({ v: 1, uid, at: Date.now(), eidsAt: Date.now(), sel: null, form: {} })), reg2.user.uid);
      await two.pg.goto(BASE + "hesap.html?eids=hata&kod=TB-0002", { waitUntil: "load" }); await sleep(700);
      const et = await two.pg.locator("#eidsReturn").innerText();
      assert.ok(et.includes("Yetki kodu hatalı veya geçerlilik süresi dolmuş!") && et.includes("TB-0002") && /İlanınıza dönün/.test(et), "hata dönüşü: Bakanlık metni + taslak bağlantısı: " + et);
      await Promise.all([two.pg.waitForURL(/ilan-ver\.html$/, { timeout: 8000 }), two.pg.goto(BASE + "hesap.html?eids=ok")]);
      await two.ctx.close();
    });

    await t("ilan verisi alınamazsa (Google: robots.txt, yavaş hat) sunucunun bastığı içerik silinmez, noindex eklenmez; sonradan gelirse sayfa tamamlanır", async () => {
      const list = (await (await fetch(BASE + "api/listings")).json()).listings; assert.ok(list.length, "yayında ilan yok");
      const l = list[0];
      const paths = ["", "ilanlar.html", "ilan.html?id=" + l.id].concat(l.ownerId ? ["magaza.html?u=" + l.ownerId] : []);
      const look = (pg) => pg.evaluate(() => ({ robots: Array.from(document.querySelectorAll('meta[name="robots"]')).map((m) => m.content).join("|"), title: document.title,
        text: document.querySelector("main") ? document.querySelector("main").innerText : document.body.innerText, h1: (document.querySelector("h1") || {}).innerText }));
      const { ctx, pg } = await newCtx({});
      await pg.route("**/api/**", (r) => r.abort());
      for (const p of paths) {
        await pg.goto(BASE + p, { waitUntil: "load" }); await sleep(900);
        const v = await look(pg);
        assert.ok(!/noindex/.test(v.robots), p + " noindex: " + v.robots);
        assert.ok(v.text.toLocaleLowerCase("tr").includes(l.title.toLocaleLowerCase("tr")), (p || "index") + ": ilan başlığı silindi — " + v.text.slice(0, 200));
        assert.ok(!/bulunamadı/i.test(v.text + v.title), p + " 'bulunamadı' yazıyor");
      }
      // olmayan ilan: sunucunun noindex'i durur, "bulunamadı" denir
      await pg.goto(BASE + "ilan.html?id=EAYOKYOK1", { waitUntil: "load" }); await sleep(900);
      const no = await look(pg); assert.ok(/noindex/.test(no.robots) && /bulunamadı/i.test(no.text));
      // ilk istek düşer, ikincisi gelir: sayfa kendiliğinden tamamlanır
      await pg.unroute("**/api/**"); let n = 0;
      await pg.route("**/api/listings", (r) => (n++ === 0 ? r.abort() : r.continue()));
      await pg.goto(BASE + "ilan.html?id=" + l.id, { waitUntil: "load" }); await sleep(1200);
      assert.ok(n >= 2 && await pg.evaluate(() => !!document.querySelector("#msgCard, .side-card, .actbar")), "ikinci denemede sayfa tamamlanmadı (" + n + ")");
      assert.deepStrictEqual(pg.__errs, []);
      await ctx.close();
    });

    await t("FİLİGRAN: yüklenen fotoğrafın ve küçük görselinin ortasında silik yazı var, köşeler değişmez; kural metni bunu söyler", async () => {
      const { ctx, pg } = await newCtx({ user: true });
      await pg.goto(BASE + "hesap.html", { waitUntil: "load" }); await sleep(500);
      const r = await pg.evaluate(async () => {
        const W = EMLAK.config.upload.watermark;
        const mk = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; const g = c.getContext("2d"); g.fillStyle = "rgb(90,110,130)"; g.fillRect(0, 0, w, h); return c; };
        const load = (u) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = u; });
        // Ortadaki bant boyunca en çok değişen piksel (yazı) ve köşe pikseli, düz gri zemine göre
        const diff = async (u) => { const im = await load(u); const c = document.createElement("canvas"); c.width = im.width; c.height = im.height; const g = c.getContext("2d"); g.drawImage(im, 0, 0);
          const row = g.getImageData(0, Math.floor(im.height / 2), im.width, 1).data; let mx = 0; for (let i = 0; i < row.length; i += 4) mx = Math.max(mx, Math.abs(row[i] - 90) + Math.abs(row[i + 1] - 110) + Math.abs(row[i + 2] - 130));
          const k = g.getImageData(5, 5, 1, 1).data; return { mid: mx, corner: Math.abs(k[0] - 90) + Math.abs(k[1] - 110) + Math.abs(k[2] - 130) }; };
        const blob = await new Promise((ok) => mk(1600, 1200).toBlob(ok, "image/png"));
        const photos = []; await EMLAK.app.addPhotoFiles([new File([blob], "filigran.png", { type: "image/png" })], photos);
        const th = EMLAK.data.thumbs.of(photos)[0];
        const bare = mk(400, 300); const stamped = mk(400, 300); EMLAK.app.stampPhoto(stamped);
        return { W, n: photos.length, full: await diff(photos[0]), thumb: th ? await diff(th) : null, unit: await diff(stamped.toDataURL("image/png")), bare: await diff(bare.toDataURL("image/png")), rule: EMLAK.app.photoRuleText(0) };
      });
      await ctx.close();
      assert.ok(r.W && r.W.enabled && r.W.text, "config.upload.watermark");
      assert.strictEqual(r.n, 1, "fotoğraf eklendi");
      assert.ok(r.bare.mid < 3, "filigransız düz tuval");
      assert.ok(r.unit.mid >= 20 && r.unit.corner < 3, "stampPhoto ortaya yazar, köşeye dokunmaz: " + JSON.stringify(r.unit));
      assert.ok(r.full.mid >= 20 && r.full.corner < 12, "yüklenen fotoğrafta filigran: " + JSON.stringify(r.full));
      assert.ok(r.thumb && r.thumb.mid >= 15 && r.thumb.corner < 12, "küçük görselde filigran: " + JSON.stringify(r.thumb));
      assert.ok(r.unit.mid < 200, "silik (tam opak değil): " + r.unit.mid);
      assert.ok(r.rule.includes(r.W.text), "kural metni filigranı söyler");
    });

    await t("KÜÇÜK GÖRSEL (gerçek tarayıcı): yükleme anında üretilir; listede/Hesabım'da .t. adresi yüklenir, tam fotoğraf istenmez; detay galerisi tam fotoğrafı kullanır; Hesabım işletme kotasını (300 MB) yazar", async () => {
      const { ctx, pg } = await newCtx({ user: true });
      await pg.goto(BASE + "hesap.html", { waitUntil: "load" }); await sleep(700);
      const sent = await pg.evaluate(async () => {
        const cv = document.createElement("canvas"); cv.width = 2000; cv.height = 1500; const g = cv.getContext("2d");
        for (let i = 0; i < 400; i++) { g.fillStyle = `hsl(${(i * 37) % 360},60%,${30 + (i % 40)}%)`; g.fillRect((i * 97) % 2000, (i * 53) % 1500, 160, 120); }
        const blob = await new Promise((r) => cv.toBlob(r, "image/jpeg", 0.95));
        const photos = []; const errs = await EMLAK.app.addPhotoFiles([new File([blob], "kucuk-test.jpg", { type: "image/jpeg" })], photos);
        const th = EMLAK.data.thumbs.of(photos);
        const r = await EMLAK.data.submit({ segment: "emlak", category: "satilik", kind: "daire", kindLabel: "Daire", city: "İzmir", district: "Konak", price: 3100000, m2: 100, rooms: "2+1", title: "Küçük görsel deneme dairesi", desc: "x", photos, seller: { name: "T", type: "sahibinden" }, details: { tasinmazNo: "104555111" } }, null);
        return { errs, hasThumb: !!th[0], r };
      });
      assert.deepStrictEqual(sent.errs, []); assert.ok(sent.hasThumb, "tarayıcı küçük görsel üretmedi"); assert.ok(sent.r.ok, JSON.stringify(sent.r)); assert.ok(!sent.r.photoWarning, sent.r.photoWarning);
      const id = sent.r.id; let l = null;
      for (let i = 0; i < 60 && !l; i++) { l = (await (await fetch(BASE + "api/listings")).json()).listings.find((x) => x.id === id); if (!l) await sleep(100); }
      assert.ok(l, "ilan yayına girmedi"); const full = l.photos[0], thumb = full.replace(/\.(webp|jpg)$/, ".t.$1");
      const fb = Buffer.from(await (await fetch(BASE + full)).arrayBuffer()), tb = Buffer.from(await (await fetch(BASE + thumb)).arrayBuffer());
      assert.ok(tb.length < fb.length && tb.length < 60 * 1024, `küçük görsel yeterince küçük değil: ${tb.length} / ${fb.length}`);
      const dim = await pg.evaluate(async (u) => { const b = await createImageBitmap(await (await fetch(u)).blob()); return [b.width, b.height]; }, "/" + thumb);
      assert.ok(dim[0] <= 480 && dim[0] >= 100, "küçük görsel genişliği " + dim[0]);
      const reqs = []; pg.on("request", (rq) => reqs.push(rq.url().replace(BASE, "")));
      await pg.goto(BASE + "ilanlar.html", { waitUntil: "networkidle" }); await sleep(600);
      const src = await pg.evaluate((tid) => { const a = document.querySelector('.card a[href*="' + tid + '"]'); const c = a && a.closest(".card"); const i = c && c.querySelector(".thumb img"); return i ? i.getAttribute("src") : null; }, id);
      assert.strictEqual(src, thumb, "listede küçük görsel kullanılmadı: " + src);
      assert.ok(reqs.includes(thumb) && !reqs.includes(full), "listede tam fotoğraf istendi: " + reqs.filter((x) => x.startsWith("u/")));
      await pg.goto(BASE + "ilan.html?id=" + id, { waitUntil: "load" }); await sleep(900);
      assert.strictEqual(await pg.locator("#galleryMain img").first().getAttribute("src"), full, "detay galerisi tam fotoğrafı göstermiyor");
      assert.ok(new RegExp('property="og:image" content="[^"]*' + full.replace(/[.]/g, "\\.") + '"').test(await (await fetch(BASE + "ilan.html?id=" + id)).text()), "og:image tam fotoğraf değil");
      await pg.goto(BASE + "hesap.html", { waitUntil: "load" }); await sleep(900);
      assert.ok((await pg.locator("#myList .my-thumb img").first().getAttribute("src")).endsWith(".t.webp") || (await pg.locator("#myList .my-thumb img").first().getAttribute("src")).endsWith(".t.jpg"), "Hesabım satırı küçük görsel kullanmıyor");
      assert.ok(/\/ 300\.0 MB/.test(await pg.locator("#myStats").innerText()), "işletme kotası Hesabım'da yazmıyor: " + await pg.locator("#myStats").innerText());
      assert.ok(!/İlan Hakkı/.test(await pg.locator("#myStats").innerText()), "sınır yokken ilan hakkı kutusu çıktı");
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

    await t("AI Stüdyo: tek ekran + tek düğme (sekme, sohbet, pencere yok); belge karesi gitmez; fiyat önerisi yalnız yeterli benzer ilanla (1280 ve 390 px)", async () => {
      for (const w of [1280, 390]) {
        const { ctx, pg } = await newCtx({ w, h: 844, user: true });
        const sent = [];
        await ctx.route("**/api/ai/status", (r) => r.fulfill({ json: { vision: true } }));
        await ctx.route("**/api/ai/studio", (r) => { sent.push(r.request().postDataJSON()); return r.fulfill({ json: { ok: true, result: { photos: [], features: [], details: {}, warnings: [], title: "Manavgat 3+1 daire", description: "Ferah daire." } } }); });
        await pg.goto(BASE + "ilan-ver.html", { waitUntil: "load" }); await sleep(500);
        await pg.click('#startGrid [data-start="emlak"]');
        assert.strictEqual(await pg.locator("#studio [role=tab], #stChat").count(), 0, "sekme/sohbet geri gelmiş");
        assert.ok(/Tapu, kimlik/.test(await pg.locator("#stMode").innerText()));
        const files = await pg.evaluate(async () => {
          const mk = (draw) => { const c = document.createElement("canvas"); c.width = 1200; c.height = 900; draw(c.getContext("2d")); return c.toDataURL("image/jpeg", 0.85).split(",")[1]; };
          const belge = mk((x) => { x.fillStyle = "#fff"; x.fillRect(0, 0, 1200, 900); x.fillStyle = "#222"; x.font = "40px sans-serif"; for (let i = 0; i < 18; i++) x.fillText("Taşınmaz No: 103555719  Ada 1453  Parsel 7", 60, 90 + i * 45); });
          const foto = mk((x) => { for (let i = 0; i < 1200; i += 6) for (let j = 0; j < 900; j += 6) { const v = (i * 7 + j * 13) % 60; x.fillStyle = j < 450 ? `rgb(${90 + v},${140 + v},${190 + v})` : `rgb(${80 + v},${120 + v},${60 + v})`; x.fillRect(i, j, 6, 6); } });
          return { belge, foto };
        });
        await pg.setInputFiles("#stPhotos", [{ name: "tapu.jpg", mimeType: "image/jpeg", buffer: Buffer.from(files.belge, "base64") }, { name: "ev.jpg", mimeType: "image/jpeg", buffer: Buffer.from(files.foto, "base64") }]);
        await pg.fill("#stText", "Antalya Manavgat satılık 3+1 daire 140 m2"); await sleep(400);
        await pg.evaluate(() => { const D = EMLAK.data, all = D.all(); window.__all = all;
          D.all = () => [30000, 32000, 34000].map((u, i) => ({ id: "T" + i, status: "active", kind: "daire", category: "satilik", city: "Antalya", district: "Manavgat", m2: 120, price: u * 120 })); });
        await pg.click("#stRun");
        await pg.waitForFunction(() => /Hazır/.test(document.querySelector("#stStep").textContent), null, { timeout: 20000 });
        assert.strictEqual(await pg.locator(".ui-dialog").count(), 0, "açılır pencere çıktı");
        assert.strictEqual(sent.length, 1);
        assert.strictEqual(sent[0].images.length, 1, "belge karesi gönderildi ya da fotoğraf gönderilmedi: " + sent[0].images.length);
        assert.ok(/Belgeye benzeyen 1 fotoğraf/.test(await pg.locator("#studio").innerText()), "belge uyarısı yok");
        assert.strictEqual(await pg.inputValue("#stTitle"), "Manavgat 3+1 daire");
        assert.ok(/3 benzer ilana göre yaklaşık 4\.500\.000 ₺/.test(await pg.locator("#stPriceHint").innerText()), await pg.locator("#stPriceHint").innerText());
        const over = await pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); assert.ok(over <= 1, "yatay taşma " + over);
        if (process.env.UI_SHOT) await pg.screenshot({ path: `${process.env.UI_SHOT}/studyo-${w}.png`, fullPage: true });
        await pg.click("#stPriceUse"); assert.strictEqual(await pg.inputValue("#stPrice"), "4.500.000"); assert.ok(await pg.locator("#stPriceHint").isHidden());
        await pg.evaluate(() => { EMLAK.data.all = () => window.__all.slice(0, 2); });
        await pg.fill("#stPrice", ""); await pg.locator("#stPrice").blur(); assert.ok(await pg.locator("#stPriceHint").isHidden(), "yetersiz veriyle fiyat önerildi");
        assert.deepStrictEqual(pg.__errs, []);
        await ctx.close();
      }
    });

    await t("İlan Ver fotoğraf düğmeleri: dokunmatikte Çek ve Ekle yan yana, aynı boy ve renk (320/390 px); farede sürükle-bırak alanı", async () => {
      for (const w of [320, 390]) {
        const ctx = await browser.newContext({ viewport: { width: w, height: 844 }, hasTouch: true, isMobile: true }); const pg = await ctx.newPage();
        await pg.goto(BASE + "ilan-ver.html", { waitUntil: "load" }); await sleep(400);
        const r = await pg.evaluate(() => { document.documentElement.removeAttribute("data-uye"); document.querySelector("#studio").style.display = ""; const b = [...document.querySelectorAll(".st-pick .btn")].map((x) => { const q = x.getBoundingClientRect(), c = getComputedStyle(x); return { t: x.textContent.trim(), f: x.htmlFor, x: q.x, y: q.y, w: q.width, h: q.height, bg: c.backgroundColor, clip: x.scrollWidth > x.clientWidth + 1 }; });
          return { b, drop: getComputedStyle(document.querySelector("#stDrop")).display, over: document.documentElement.scrollWidth - document.documentElement.clientWidth }; });
        assert.deepStrictEqual(r.b.map((x) => [x.t, x.f]), [["Fotoğraf Çek", "stCam"], ["Fotoğraf Ekle", "stPhotos"]]);
        const [a, b] = r.b; assert.ok(a.y === b.y && b.x > a.x && Math.abs(a.w - b.w) < 1 && a.h === b.h && a.h >= 44 && a.bg === b.bg && !a.clip && !b.clip, JSON.stringify(r.b));
        assert.strictEqual(r.drop, "none"); assert.ok(r.over <= 1);
        if (process.env.UI_SHOT) await pg.locator("#studio").screenshot({ path: `${process.env.UI_SHOT}/foto-${w}.png` });
        await ctx.close();
      }
      const { ctx, pg } = await newCtx({ w: 1280 }); await pg.goto(BASE + "ilan-ver.html", { waitUntil: "load" });
      assert.strictEqual(await pg.evaluate(() => getComputedStyle(document.querySelector(".st-pick")).display + "/" + getComputedStyle(document.querySelector("#stDrop")).display), "none/flex");
      await ctx.close();
    });

    await t("İlan Ver açılışı: tek soru + üç seçenek (ilk ekranda); seçim sonraki ekranı kurar; geri dönülür; ?tur=arac doğrudan açar; hesabı hazır üyede başka kart yok", async () => {
      for (const w of [390, 1280]) {
        const { ctx, pg } = await newCtx({ w, h: 844, user: true });
        await pg.goto(BASE + "ilan-ver.html", { waitUntil: "load" }); await sleep(700);
        const cards = await pg.locator("#startGrid .start-card").evaluateAll((a) => a.map((x) => ({ t: x.querySelector("b").textContent, b: x.getBoundingClientRect().bottom })));
        assert.deepStrictEqual(cards.map((x) => x.t), ["Emlak", "Araç", "Ürün ve diğer"]); assert.ok(cards.every((x) => x.b < 780), "kartlar ilk ekrana sığmıyor " + JSON.stringify(cards));
        for (const id of ["studio", "catWizard", "ilanVerForm", "yolWrap", "ivPreview"]) assert.ok(!(await pg.isVisible("#" + id)), id + " açılışta görünüyor");
        if (process.env.UI_SHOT) await pg.screenshot({ path: `${process.env.UI_SHOT}/basla-${w}.png` });
        await pg.click('#startGrid [data-start="vasita"]');
        assert.ok(!(await pg.isVisible("#ivStart")) && await pg.isVisible("#stText") && !(await pg.isVisible("#startNote")));
        assert.ok(/Volkswagen/.test(await pg.getAttribute("#stText", "placeholder"))); assert.ok(/Araç/.test(await pg.innerText("#startBack")));
        if (process.env.UI_SHOT) await pg.screenshot({ path: `${process.env.UI_SHOT}/basla-arac-${w}.png` });
        await pg.click("#stSkip"); await sleep(150);
        assert.ok(!(await pg.isVisible("#studio")) && !(await pg.isVisible("#wzSeg")) && (await pg.locator("#wzGroup li").count()) === 4, "kategori adımı araca göre açılmadı");
        if (process.env.UI_SHOT) await pg.screenshot({ path: `${process.env.UI_SHOT}/basla-kategori-${w}.png` });
        await pg.click("#wzBack"); assert.ok(await pg.isVisible("#studio")); await pg.click("#startBack"); assert.ok(await pg.isVisible("#ivStart") && !(await pg.isVisible("#studio")));
        await pg.click('#startGrid [data-start="diger"]'); assert.ok(/taslak/.test(await pg.innerText("#startNote")), "yayını kapalı bölüm söylenmiyor");
        await pg.goto(BASE + "ilan-ver.html?tur=arac", { waitUntil: "load" }); await sleep(500); assert.ok(await pg.isVisible("#studio"));
        await pg.fill("#stText", "satılık daire takas olur 2016 model opel astra dizel 120 bin km 500.000 tl"); await pg.click("#stRun");
        await pg.waitForFunction(() => !document.querySelector("#stResult").hidden, null, { timeout: 15000 });
        await pg.click("#stApply"); await sleep(400);
        assert.strictEqual(await pg.evaluate(() => document.querySelector("#wzSeg li[aria-selected=true]").dataset.v), "vasita", "seçilen tür korunmadı");
        assert.deepStrictEqual(pg.__errs, []); await ctx.close();
      }
    });
    await t("İlan Ver, araç: oda sayısı / m² / bina yaşı çıkmaz; markalar alfabetik; Diğer marka ve serbest model yazılır (1280 ve 390 px)", async () => {
      for (const w of [1280, 390]) {
        const { ctx, pg } = await newCtx({ w, h: 844, user: true });
        await pg.goto(BASE + "ilan-ver.html", { waitUntil: "load" }); await sleep(600);
        await pg.click('#startGrid [data-start="vasita"]'); await pg.click("#stSkip"); await sleep(200);
        for (const [ul, txt] of [["#wzGroup", /Otomobil/], ["#wzKind", /^Otomobil/], ["#wzCat", /Satılık/]]) { await pg.locator(ul + " li").filter({ hasText: txt }).first().click(); await sleep(120); }
        await pg.locator("#wzDone button, #wzDone .btn").first().click(); await sleep(300);
        for (const id of ["pRooms", "pM2", "pM2Net", "pAge"]) assert.ok(!(await pg.isVisible("#" + id)), id + " araçta görünüyor (" + w + ")");
        const br = await pg.locator("#pBrand option").allTextContents();
        assert.strictEqual(br[0], "Seçiniz"); assert.strictEqual(br[br.length - 1], "Diğer (listede yok)");
        const mid = br.slice(1, -1); assert.ok(mid.length > 40); assert.deepStrictEqual(mid, mid.slice().sort((a, b) => a.localeCompare(b, "tr", { numeric: true })));
        await pg.selectOption("#pBrand", "Opel"); assert.ok((await pg.locator("#pModelList option").evaluateAll((o) => o.map((x) => x.value))).includes("Astra")); assert.ok(!(await pg.isVisible("#pBrandOther")));
        await pg.selectOption("#pBrand", "Diğer (listede yok)"); assert.ok(await pg.isVisible("#pBrandOther"));
        await pg.fill("#pBrandOther", "Örnek Marka"); await pg.fill("#pModel", "9-3"); await pg.fill("#pYear", "1998");
        // Boya / değişen parça: otomobilde kapalı bir blok olarak gelir (13 parça), yalnız işaretlenen parça toplanır
        assert.ok(await pg.isVisible("#partsWrap .parts-box > summary"), "parça bloğu yok (" + w + ")");
        assert.strictEqual(await pg.locator("#partsWrap .parts-box").evaluate((d) => d.open), false, "parça bloğu açık geldi");
        await pg.click("#partsWrap .parts-box > summary");
        assert.strictEqual(await pg.locator("#partsWrap select").count(), 13);
        await pg.selectOption('#partsWrap [data-part="kaput"]', "boyali");
        assert.deepStrictEqual(await pg.evaluate(() => EMLAK.app.collectParts(document.querySelector("#partsWrap"))), { kaput: "boyali" });
        const over = await pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); assert.ok(over <= 1, "taşma " + over);
        if (process.env.UI_SHOT) await pg.locator("#ilanVerForm").screenshot({ path: `${process.env.UI_SHOT}/arac-${w}.png` });
        assert.deepStrictEqual(pg.__errs, []); await ctx.close();
      }
    });

    await t("telefon 320/360 px: tüm herkese açık sayfalarda yatay taşma yok; ✉ menü satırı yazılı; düzenleme penceresi kapat düğmesi 44 px; malike ileti düğmesi taşmaz; yeşil yazı gri kutuda ≥ 4,5:1", async () => {
      const pages = ["", "ilanlar.html", "ilanlar.html?q=daire", "ilan.html?id=" + listingId, "ilan-ver.html", "giris.html", "sifre-sifirla.html", "hesap.html", "favoriler.html", "ihaleler.html", "ihale-olustur.html",
        "rehber.html", "eids.html", "eids-hata-mesajlari.html", "tasinmaz-numarasi.html", "emlakci-malik-eids-izni.html", "ucretsiz-ilan-ver.html", "emlak-ofisleri.html", "kvkk.html", "kullanim-kosullari.html", "cerez-politikasi.html", "404.html", "izmir-satilik-daire"];
      for (const w of [320, 360]) {
        const { ctx, pg } = await newCtx({ w, h: 844, user: true });
        for (const p of pages) {
          await pg.goto(BASE + p, { waitUntil: "load" }); await sleep(350);
          const over = await pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
          assert.ok(over <= 1, `${p || "index"} ${w}px yatay taşma ${over}px`);
        }
        // ✉ bağlantısı menüde simge + yazı
        await pg.goto(BASE, { waitUntil: "load" }); await sleep(400); await pg.click("#menuToggle"); await sleep(200);
        assert.ok(/Mesajlarım/.test(await pg.locator("#msgLink").innerText()) && await pg.locator("#msgLink .nav-lbl").isVisible(), "menüde ✉ satırının yazısı yok");
        await pg.click("#menuToggle");
        // ilan düzenleme penceresi: kapat düğmesi sıkışmaz
        await pg.goto(BASE + "hesap.html", { waitUntil: "load" }); await sleep(900);
        const ed = await pg.$(".my-row a:has-text('Düzenle'), .my-row button:has-text('Düzenle')");
        if (ed) { await ed.click(); await sleep(500); const bx = await pg.locator("#editClose").boundingBox(); assert.ok(bx.width >= 43.5 && bx.height >= 43.5, `editClose ${bx.width}×${bx.height}`); }
        // İlan Ver formunda emlak ofisi seçilince malike ileti düğmesi 320 px'e sığar
        await pg.goto(BASE + "ilan-ver.html", { waitUntil: "load" }); await sleep(700);
        await fillForm(pg, "104001" + w, "Taşma denemesi");
        const nb = await pg.evaluate(() => { const b = document.querySelector("#ownerNoteBtn"); const r = b && b.getBoundingClientRect(); return r ? { right: r.right, vw: innerWidth, vis: r.width > 0 } : null; });
        assert.ok(!nb || !nb.vis || nb.right <= nb.vw, "malike ileti düğmesi ekrandan taştı: " + JSON.stringify(nb));
        assert.strictEqual(await pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, "ilan-ver formu taşıyor");
        assert.deepStrictEqual(pg.__errs, []);
        await ctx.close();
      }
      const lic = await newCtx({ w: 390, h: 844, theme: "light" });
      await lic.pg.goto(BASE + "ilan.html?id=" + listingId, { waitUntil: "load" }); await sleep(800);
      const ratio = await lic.pg.evaluate(() => {
        const e = document.querySelector(".license-line"); if (!e) return 99;
        const rgb = (c) => c.match(/[\d.]+/g).slice(0, 3).map(Number), L = (a) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(a[0]) + 0.7152 * f(a[1]) + 0.0722 * f(a[2]); };
        let bg = null; for (let n = e; n && !bg; n = n.parentElement) { const c = getComputedStyle(n).backgroundColor; if (c && !/rgba\(.*, 0\)|transparent/.test(c)) bg = rgb(c); }
        const a = L(rgb(getComputedStyle(e).color)), b = L(bg || [255, 255, 255]); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      });
      assert.ok(ratio >= 4.5, "Yetki belge satırı kontrastı " + ratio.toFixed(2));
      await lic.ctx.close();
    });

    await t("kaynak denetimi: stüdyo 'Düzeltildi' etiketi şablon dizesi (tek tırnaklı dizide ${…} çalışmaz); fotoğraf sırası telefonda iki sütun", async () => {
      const src = fs.readFileSync(path.join(ROOT, "assets/sayfa-ilan-ver.js"), "utf8");
      assert.ok(!/'[^'\n]*\$\{EMLAK\.icon/.test(src), "tek tırnaklı dizide ${EMLAK.icon(...)} var: metin olduğu gibi görünür");
      const { ctx, pg } = await newCtx({ w: 390, h: 844, user: true });
      await pg.goto(BASE + "ilan-ver.html", { waitUntil: "load" }); await sleep(600);
      const cols = await pg.evaluate(() => { const d = document.createElement("div"); d.className = "photo-order"; document.body.appendChild(d); const c = getComputedStyle(d).gridTemplateColumns.split(" ").length; d.remove(); return c; });
      assert.strictEqual(cols, 2, "fotoğraf sırası iki sütun değil");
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
        assert.deepStrictEqual(r.fonts, ["unloaded", "loaded", "loaded"], "Inter dosyaları yüklenmedi: " + r.fonts);
        assert.ok(r.inter && r.border && r.noindex, JSON.stringify(r));
        assert.deepStrictEqual(pg.__errs, [], theme);
        await ctx.close();
      }
      const f = await fetch(BASE + "assets/fonts/inter-latin-ext-wght-normal.woff2");
      assert.strictEqual(f.status, 200); assert.strictEqual(f.headers.get("content-type"), "font/woff2");
      assert.strictEqual(f.headers.get("cache-control"), "public, max-age=31536000, immutable"); await f.arrayBuffer();
    });

    // ── İlan denetim notu penceresi (yönetim): ayrı sunucu + sahte Messages API (127.0.0.1), AI ve kural bayrağı birlikte ──
    await t("yönetim: denetim notu penceresi 1280 ve 390 px'te açılır (Kural nötr, AI çipi), konsol hatası ve yatay taşma yok; süzgeç; Gördüm düğmeyi sönükleştirir; ilan durumu değişmez", async () => {
      const stub = http.createServer((req, res) => { req.resume(); req.on("end", () => { res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ id: "m", type: "message", role: "assistant", model: "claude-opus-5-5", stop_reason: "end_turn", stop_sequence: null,
          content: [{ type: "text", text: JSON.stringify({ flags: [{ code: "dolandiricilik", note: "“ön ödeme” isteniyor" }] }) }], usage: { input_tokens: 5, output_tokens: 5 } })); }); });
      await new Promise((r) => stub.listen(0, "127.0.0.1", r));
      const P2 = PORT + 11, B2 = `http://localhost:${P2}/`, D2 = fs.mkdtempSync(path.join(os.tmpdir(), "emlak-ui-mod-"));
      const srv2 = spawn("node", ["server.js"], { cwd: ROOT, stdio: "ignore", env: Object.assign({}, process.env, { PORT: String(P2), DATA_DIR: D2, ADMIN_PASS: PASS, FX_AUTO: "0", EIDS_MODE: "mock",
        ANTHROPIC_API_KEY: "sk-ant-ui-sahte", ANTHROPIC_BASE_URL: "http://127.0.0.1:" + stub.address().port }) });
      try {
        for (let i = 0; i < 60; i++) { try { if ((await fetch(B2 + "api/ai/status")).ok) break; } catch (e) { /* bekle */ } await sleep(250); }
        const p2 = async (p, body, h) => (await fetch(B2 + p, { method: "POST", headers: Object.assign({ "Content-Type": "application/json" }, h || {}), body: JSON.stringify(body || {}) })).json();
        const tok2 = (await p2("api/login", { pass: PASS })).token, hA2 = { "X-Admin-Token": tok2 };
        const mk = await p2("api/listings", { segment: "emlak", category: "satilik", kind: "daire", kindLabel: "Daire", city: "İzmir", district: "Konak", price: 4250000, m2: 120, rooms: "3+1",
          title: "Denetim notu deneme dairesi", desc: "Ön ödeme ile görmeden satılır, arayın 0532 111 22 33 hemen.", photos: [], seller: { name: "T", type: "sahibinden" } }, hA2);
        assert.ok(mk.id, JSON.stringify(mk));
        const listed = async () => (await (await fetch(B2 + "api/admin/listings", { headers: hA2 })).json()).listings.find((x) => x.id === mk.id);
        for (let i = 0; i < 60; i++) { const l = await listed(); if (l && l.mod && l.mod.ai === "ok") break; await sleep(150); }
        const before = await listed(); assert.ok(before.mod && before.mod.ai === "ok", JSON.stringify(before.mod));
        for (const w of [1280, 390]) {
          const ctx = await browser.newContext({ viewport: { width: w, height: 900 } });
          await ctx.addInitScript((tk) => { try { localStorage.setItem("emlakai.launchBarClosed", "1"); localStorage.setItem("emlakai.adminToken", tk); } catch (e) { /* */ } }, tok2);
          const pg = await ctx.newPage(); pg.__errs = [];
          pg.on("pageerror", (e) => pg.__errs.push(String(e)));
          pg.on("console", (m) => { if (m.type() === "error") pg.__errs.push("konsol: " + m.text()); });
          pg.on("dialog", (d) => { pg.__errs.push("tarayıcı kutusu açıldı: " + d.message()); d.dismiss().catch(() => {}); });
          await pg.goto(B2 + "admin.html", { waitUntil: "load" }); await sleep(700);
          if (await pg.locator("#adminPass").isVisible()) { await pg.fill("#adminPass", PASS); await pg.click("#loginBtn"); await sleep(1000); }
          pg.__errs.length = 0;   // giriş öncesi 401 (panel oturumsuz ilk isteği) mevcut davranıştır; denetim bölümü girişten sonra sınanır
          // süzgeç: "Denetim notu olanlar"
          await pg.selectOption("#adminFilter", "flagged"); await sleep(200);
          const btn = pg.locator(`[data-act="mod"][data-id="${mk.id}"]`);
          assert.strictEqual(await btn.count(), 1, "Denetim notu düğmesi yok (" + w + ")");
          assert.ok(/Denetim notu \(\d+\)/.test(await btn.innerText()));
          await pg.selectOption("#adminFilter", "active"); await sleep(150);
          assert.strictEqual(await pg.locator(`[data-act="mod"][data-id="${mk.id}"]`).count(), 0, "süzgeç dışında kalmalı");
          await pg.selectOption("#adminFilter", "flagged"); await sleep(150);
          await btn.click(); await sleep(250);
          const dlg = pg.locator("#modBack .modal-card");
          assert.ok(await dlg.isVisible(), "pencere açılmadı");
          const txt = await dlg.innerText();
          assert.ok(/Metinde iletişim bilgisi/.test(txt) && /Dolandırıcılık belirtisi/.test(txt) && /“ön ödeme” isteniyor/.test(txt), txt);
          const info = await pg.evaluate(() => {
            const card = document.querySelector("#modBack .modal-card").getBoundingClientRect();
            const kural = [...document.querySelectorAll(".mod-src")].map((e) => e.textContent.trim());
            return { over: document.documentElement.scrollWidth - document.documentElement.clientWidth, right: Math.round(card.right), left: Math.round(card.left), vw: innerWidth,
              ai: document.querySelectorAll(".mod-flag .src-chip.src-ai").length, kural,
              btns: [...document.querySelectorAll("#modBack .cf-actions .btn, #modClose")].map((b) => Math.round(b.getBoundingClientRect().height)),
              wide: [...document.querySelectorAll("#modBack *")].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).length };
          });
          assert.ok(info.over <= 1, w + " px yatay taşma " + info.over);
          assert.ok(info.left >= 0 && info.right <= info.vw && info.wide === 0, "pencere ekrana sığmıyor: " + JSON.stringify(info));
          assert.strictEqual(info.ai, 1, "AI çipi yok"); assert.deepStrictEqual(info.kural, ["Kural", "Kural"].slice(0, info.kural.length)); assert.ok(info.kural.length >= 1);
          if (w === 390) assert.ok(info.btns.every((h) => h >= 44), "dokunma hedefi < 44 px: " + info.btns);
          await pg.keyboard.press("Escape"); await sleep(150);
          assert.strictEqual(await pg.locator("#modBack").count(), 0, "Esc pencereyi kapatmadı");
          if (w === 390) {
            await btn.click(); await sleep(200); await pg.click("#modSeen"); await sleep(900);
            assert.ok(/ghost/.test(await pg.locator(`[data-act="mod"][data-id="${mk.id}"]`).getAttribute("class")), "gördüm sonrası düğme sönükleşmedi");
          }
          // durum satırı (EİDS sekmesi)
          await pg.click('#adminTabs [data-tab="eids"]'); await sleep(700);
          assert.ok(/AI denetimi açık/.test(await pg.locator("#modStatusCard").innerText()), "durum satırı: " + await pg.locator("#modStatusCard").innerText());
          assert.deepStrictEqual(pg.__errs, [], w + " px");
          await ctx.close();
        }
        const after = await listed();
        assert.strictEqual(after.status, before.status, "denetim ilan durumunu değiştirdi"); assert.ok(after.mod.seenAt);
      } finally { try { srv2.kill(); } catch (e) { /* kapalı */ } stub.close(); try { fs.rmSync(D2, { recursive: true, force: true }); } catch (e) { /* temizlik */ } }
    });
    // ── 11) Paylaş · QR kod · emlak ofisleri sayfası (19 Ara 2026 büyüme paketi) ──
    const SHOT = process.env.UI_SHOT_DIR || "";
    const shot = async (pg, name) => { if (SHOT) { fs.mkdirSync(SHOT, { recursive: true }); await pg.screenshot({ path: path.join(SHOT, name + ".png"), fullPage: false }); } };
    const small = (pg, sel) => pg.evaluate((q) => [...document.querySelectorAll(q)].filter((e) => e.offsetParent !== null).map((e) => { const r = e.getBoundingClientRect(); return [e.textContent.trim().slice(0, 24), Math.round(r.width), Math.round(r.height)]; }).filter((x) => x[1] < 44 || x[2] < 44), sel);
    // Bu bölümün kendi yayındaki ilanı (önceki test 'Yetki düştü' ile listingId'yi yayından kaldırmış olabilir)
    let shareId = "";
    {
      const mk = await post("api/listings", { segment: "emlak", category: "satilik", kind: "daire", kindLabel: "Daire", city: "İzmir", district: "Konak", price: 4250000, m2: 120, rooms: "3+1", title: "Arayüz deneme dairesi", desc: "x", photos: [], seller: { name: "T", type: "sahibinden" }, details: { tasinmazNo: "103555720" } }, U);
      shareId = mk.id;
      for (let i = 0; i < 60; i++) { const l = ((await (await fetch(BASE + "api/listings")).json()).listings || []).find((x) => x.id === shareId); if (l) break; await sleep(100); }
    }
    await t("paylaş grubu: yayındaki ilanda WhatsApp + bağlantıyı kopyala (+ sistem paylaşımı varsa); k= kodları; canonical temiz, adres çubuğundan k silinir", async () => {
      for (const w of [1280, 390]) {
        const { ctx, pg } = await newCtx({ w, h: w === 390 ? 844 : 900 });
        await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: BASE.replace(/\/$/, "") });
        await pg.addInitScript(() => { window.__shared = []; navigator.share = (d) => { window.__shared.push(d); return Promise.resolve(); }; });
        await pg.goto(BASE + "ilan.html?id=" + shareId + "&k=wa", { waitUntil: "load" }); await sleep(900);
        assert.ok(!/[?&]k=/.test(await pg.evaluate(() => location.search + location.hash)), "k adres çubuğundan silinmedi");
        assert.ok(!/[?&]k=/.test(await pg.evaluate(() => document.querySelector('link[rel="canonical"]').href)), "canonical k taşıyor");
        const g = pg.locator(".share-group"); assert.strictEqual(await g.count(), 1, "paylaş grubu yok");
        const wa = await pg.locator('[data-share="wa"]').getAttribute("href");
        assert.ok(wa.startsWith("https://wa.me/?text=") && decodeURIComponent(wa).includes("https://www.ilanai.info/ilan.html?id=" + shareId + "&k=wa") && decodeURIComponent(wa).includes("Arayüz deneme dairesi"), wa);
        const ap = Object.fromEntries(await pg.locator(".share-group a[data-share]").evaluateAll((a) => a.map((x) => [x.dataset.share, x.href])));
        for (const [k, host] of [["fb", "https://www.facebook.com/sharer/"], ["x", "https://x.com/intent/post?"], ["tg", "https://t.me/share/url?"]]) assert.ok(ap[k].startsWith(host) && decodeURIComponent(ap[k]).includes("ilan.html?id=" + shareId + "&k=" + k), k + " " + ap[k]);
        const tel = w === 390;   // telefonda yan grup gizlidir (iletişim çubuğu var); aynı düğmeler fiyatın altındaki "Paylaş" penceresindedir
        assert.strictEqual(await pg.locator('.share-group [data-share="ig"]').first().isVisible(), !tel, "yan paylaş grubu: telefonda gizli, masaüstünde açık olmalı");
        const inDlg = async (k) => { if (tel) { if (!(await pg.locator("#shareDlg").count())) await pg.click("#shareTop"); await pg.click('#shareDlg [data-share="' + k + '"]'); } else await pg.click('[data-share="' + k + '"]'); };
        await inDlg("ig"); await sleep(400);
        assert.strictEqual(await pg.evaluate(() => navigator.clipboard.readText()), "https://www.ilanai.info/ilan.html?id=" + shareId + "&k=ig");
        assert.ok(/Instagram/.test(await pg.locator(".toast").last().innerText())); assert.strictEqual(await pg.evaluate(() => window.__shared.splice(0).length), 1);
        if (!(await pg.locator("#shareDlg").count())) await pg.click("#shareTop");
        assert.strictEqual(await pg.locator("#shareDlg [data-share]").count(), 7); await shot(pg, "paylas-pencere-" + w); await pg.click("#shareDlg [data-sh-close]");
        await inDlg("kopya"); await sleep(250);
        assert.strictEqual(await pg.evaluate(() => navigator.clipboard.readText()), "https://www.ilanai.info/ilan.html?id=" + shareId + "&k=kopya");
        assert.ok(/kopyalandı/i.test(await pg.locator(".toast").last().innerText()));
        await inDlg("paylas"); await sleep(150);
        const sh = await pg.evaluate(() => window.__shared);
        assert.strictEqual(sh.length, 1); assert.strictEqual(sh[0].url, "https://www.ilanai.info/ilan.html?id=" + shareId + "&k=paylas");
        assert.strictEqual(await pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, w + " px taşma");
        if (w === 390) { if (!(await pg.locator("#shareDlg").count())) await pg.click("#shareTop"); assert.deepStrictEqual(await small(pg, "#shareDlg .share-group .btn"), [], "44 px altı hedef"); }
        await shot(pg, "paylas-" + w);
        assert.deepStrictEqual(pg.__errs, [], w + " px"); await ctx.close();
      }
      // navigator.share yoksa "Diğer uygulamalar" düğmesi çıkmaz
      const { ctx, pg } = await newCtx({ w: 1280 });
      await pg.addInitScript(() => { try { delete Navigator.prototype.share; } catch (e) { /* */ } try { Object.defineProperty(navigator, "share", { value: undefined, configurable: true }); } catch (e) { /* */ } });
      await pg.goto(BASE + "ilan.html?id=" + shareId, { waitUntil: "load" }); await sleep(700);
      assert.strictEqual(await pg.locator('[data-share="paylas"]').count(), 0); assert.strictEqual(await pg.locator('[data-share="kopya"]').count(), 1);
      await ctx.close();
    });
    await t("mesaj cevaplama: e-postadaki bağlantı konuşmayı açar, cevap kutusu telefonda ekranda; üyeye site içinden, üye olmayana WhatsApp'tan; giriş sonrası aynı konuşma", async () => {
      const alici = await post("api/auth/register", { name: "Alıcı Kişi", email: "alici" + Date.now() + "@ex.com", phone: "05329998877", password: "Sifre12345!", consent: true }, { "X-Forwarded-For": "4.4.4.77" });
      const H = { "X-User-Token": alici.token }, ip = { "X-Forwarded-For": "4.4.4.78" };
      assert.ok((await post("api/messages", { id: shareId, message: "Fiyatta pazarlık var mı?" }, Object.assign({}, H, ip))).ok);
      assert.ok((await post("api/messages", { id: shareId, name: "Misafir Kişi", phone: "0533 444 55 66", message: "Yarın görebilir miyim?" }, ip)).ok);
      const box = (await (await fetch(BASE + "api/my/messages", { headers: U })).json()).messages;
      const uye = box.find((m) => m.message.startsWith("Fiyatta")), misafir = box.find((m) => m.message.startsWith("Yarın"));
      for (const w of [390, 1280]) {
        const { ctx, pg } = await newCtx({ w, h: 844, user: true });
        await pg.goto(BASE + "hesap.html#mesajlar-" + uye.mid, { waitUntil: "load" }); await sleep(900);
        const see = async (s) => { const b = await pg.locator(s).boundingBox(); return !!b && b.y >= 0 && b.y + b.height <= 844; };
        assert.ok(await see("#convoText") && await see("#convoSend"), w + ": cevap kutusu ekranda değil");
        assert.strictEqual(await pg.isVisible("#convoList"), w !== 390); assert.deepStrictEqual(await small(pg, "#convoThread .btn"), []);
        await shot(pg, "mesaj-uye-" + w);
        await pg.fill("#convoText", "Evet, konuşabiliriz " + w); await pg.click("#convoSend"); await sleep(500);
        assert.ok((await pg.locator("#convoMsgs .cmsg.me").last().innerText()).startsWith("Evet, konuşabiliriz " + w)); assert.strictEqual(await pg.inputValue("#convoText"), "");
        await pg.evaluate((h) => { location.hash = h; }, "#mesajlar-" + misafir.mid); await sleep(400);       // sayfa zaten açıkken bağlantıya dokunmak
        await pg.fill("#convoText", "Saat 14 uygun");
        assert.strictEqual(await pg.getAttribute("#convoWa", "href"), "https://wa.me/905334445566?text=" + encodeURIComponent("Saat 14 uygun")); assert.strictEqual(await pg.locator("#convoSend").count(), 0);
        await shot(pg, "mesaj-misafir-" + w);
        if (w === 390) { await pg.click("#convoBack"); await sleep(150); assert.ok(await pg.isVisible("#convoList") && !(await pg.isVisible("#convoThread"))); assert.ok(/Cevap ver/.test(await pg.locator("#convoList").innerText())); }
        assert.ok((await pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 1); assert.deepStrictEqual(pg.__errs, []); await ctx.close();
      }
      const th = (await (await fetch(BASE + "api/my/messages", { headers: H })).json()).sent[0]; assert.strictEqual(th.thread.length, 2); assert.strictEqual(th.buyerRead, false);
      const { ctx, pg } = await newCtx({ w: 390, h: 844 });      // oturumsuz: giriş bağlantısı konuşmayı taşır
      await pg.goto(BASE + "hesap.html#mesajlar-" + uye.mid, { waitUntil: "load" }); await sleep(500);
      assert.strictEqual(await pg.getAttribute("#hesapGate a", "href"), "giris.html?next=hesap.html%23mesajlar-" + uye.mid); await ctx.close();
    });
    await t("paylaş grubu yayında olmayan (önizleme) ilanda çıkmaz", async () => {
      const mk = await post("api/listings", { segment: "emlak", category: "satilik", kind: "daire", kindLabel: "Daire", city: "İzmir", district: "Konak", price: 3100000, m2: 90, rooms: "2+1", title: "Taslak deneme dairesi", desc: "x", photos: [], seller: { name: "T", type: "sahibinden" }, details: { tasinmazNo: "9990002" } }, U);
      assert.ok(mk.id, JSON.stringify(mk));
      const { ctx, pg } = await newCtx({ user: true });
      await pg.goto(BASE + "ilan.html?id=" + mk.id, { waitUntil: "load" }); await sleep(900);
      assert.ok(await pg.locator(".side-card").count() >= 1 && /Önizleme/.test(await pg.locator("#detailRoot").innerText()), "önizleme açılmadı");
      assert.strictEqual(await pg.locator(".share-group").count(), 0);
      await ctx.close();
    });
    await t("Hesabım › İlanlarım: Paylaş penceresi, QR kod penceresi (içerik, SVG indir, yazdır), mağaza bağlantısı — 1280 ve 390 px, açık/koyu", async () => {
      for (const [w, theme] of [[1280, "light"], [390, "dark"]]) {
        const { ctx, pg } = await newCtx({ w, h: w === 390 ? 844 : 900, theme, user: true });
        await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: BASE.replace(/\/$/, "") });
        await pg.addInitScript(() => { window.__print = []; window.print = () => window.__print.push(document.body.classList.contains("print-qr")); });
        await pg.goto(BASE + "hesap.html", { waitUntil: "load" }); await sleep(1100);
        const row = pg.locator('#myList .my-row[data-id="' + shareId + '"]');
        assert.strictEqual(await row.locator("[data-share-my]").count(), 1); assert.strictEqual(await row.locator("[data-qr-my]").count(), 1);
        // yayında olmayan ilanda bu düğmeler yok
        const mism = await pg.evaluate(() => [...document.querySelectorAll("#myList .my-row")].filter((r) => /Yayında/.test(r.querySelector(".state-chip").textContent) !== !!r.querySelector("[data-qr-my]")).length);
        assert.ok((await pg.locator("#myList .my-row").count()) >= 2 && mism === 0, "QR düğmesi tam olarak yayındaki ilanlarda olmalı (uyuşmayan satır: " + mism + ")");
        // satırda görünen: tek birincil eylem + Gör/Önizle + Düzenle; kalanlar "Diğer" altında (klavyeyle de açılır)
        assert.ok(!(await row.locator("[data-share-my]").isVisible()) && await row.locator('[data-my="edit"]').isVisible(), "Paylaş satırda açıkta ya da Düzenle gizli");
        await row.locator(".my-more > summary").focus(); await pg.keyboard.press("Enter"); await sleep(150);
        assert.ok(await row.locator("[data-share-my]").isVisible() && await row.locator('[data-my="remove"]').isVisible(), "'Diğer' klavyeyle açılmadı");
        if (w === 390) assert.deepStrictEqual(await small(pg, "#myList [data-share-my], #myList [data-qr-my], #myList .my-more > summary, #shopCopy, #shopQr"), [], "44 px altı hedef");
        // Paylaş penceresi
        await row.locator("[data-share-my]").click(); await sleep(200);
        assert.ok(await pg.locator("#shareDlg .share-group").count() === 1 && /İlan no: /.test(await pg.locator("#shareDlg").innerText()));
        await pg.keyboard.press("Escape"); await sleep(100); assert.strictEqual(await pg.locator("#shareDlg").count(), 0, "Escape kapatmadı");
        // QR penceresi
        await row.locator("[data-qr-my]").click(); await sleep(250);
        const info = await pg.evaluate((id) => {
          const url = "https://www.ilanai.info/ilan.html?id=" + id + "&k=qr", svg = document.querySelector("#qrCard svg");
          const want = new DOMParser().parseFromString(EMLAK.qr.svg(url, { border: 2 }), "image/svg+xml").querySelector("path").getAttribute("d");
          const r = svg.getBoundingClientRect(), card = document.querySelector("#shareDlg .modal-card").getBoundingClientRect();
          return { same: svg.querySelector("path").getAttribute("d") === want, w: Math.round(r.width), inside: r.left >= card.left && r.right <= card.right, text: document.querySelector("#qrCard").innerText,
            over: document.documentElement.scrollWidth - document.documentElement.clientWidth, white: getComputedStyle(document.querySelector(".qr-box")).backgroundColor };
        }, shareId);
        assert.ok(info.same, "QR içeriği beklenen adresle (…&k=qr) üretilmemiş"); assert.ok(info.inside && info.w >= 150, JSON.stringify(info));
        assert.ok(info.text.includes(shareId) && info.text.includes("Arayüz deneme dairesi") && info.text.includes("&k=qr"), info.text);
        assert.strictEqual(info.over, 0); assert.strictEqual(info.white, "rgb(255, 255, 255)", "QR zemini beyaz değil (" + theme + ")");
        if (w === 390) assert.deepStrictEqual(await small(pg, "#shareDlg .btn, #shareDlg .icon-btn"), [], "pencerede 44 px altı hedef");
        await shot(pg, "qr-" + w + "-" + theme);
        const [dl] = await Promise.all([pg.waitForEvent("download"), pg.click("#qrSvg")]);
        const svgText = fs.readFileSync(await dl.path(), "utf8");
        assert.ok(/^<svg /.test(svgText) && svgText.includes('fill="#000000"') && /ilan-ai-.*-qr\.svg$/.test(dl.suggestedFilename()), dl.suggestedFilename());
        await pg.click("#qrPrint"); await sleep(150);
        assert.deepStrictEqual(await pg.evaluate(() => window.__print), [true], "yazdır, yalnız QR kartı basılacak biçimde çağrılmadı");
        await pg.click("[data-sh-close]"); await sleep(100); assert.strictEqual(await pg.locator("#shareDlg").count(), 0);
        // mağaza bağlantısı
        const uid = reg.user.uid;
        await pg.click("#shopCopy"); await sleep(250);
        assert.strictEqual(await pg.evaluate(() => navigator.clipboard.readText()), "https://www.ilanai.info/magaza.html?u=" + uid + "&k=kopya");
        await pg.click("#shopQr"); await sleep(250);
        assert.ok((await pg.locator("#qrCard").innerText()).includes("&k=qr") && /magaza\.html\?u=/.test(await pg.locator("#qrCard").innerText()));
        assert.deepStrictEqual(pg.__errs, [], w + " " + theme);
        await ctx.close();
      }
    });
    await t("emlak-ofisleri.html: açık/koyu × 1280/390 — hata, yatay taşma, 44 px hedef yok; CTA kayıt sayfasında hesap türünü önceden seçer", async () => {
      for (const [w, theme] of [[1280, "light"], [1280, "dark"], [390, "light"], [390, "dark"]]) {
        const { ctx, pg } = await newCtx({ w, h: w === 390 ? 844 : 900, theme });
        await pg.goto(BASE + "emlak-ofisleri.html", { waitUntil: "load" }); await sleep(500);
        assert.strictEqual(await pg.evaluate(() => typeof EMLAK.app.pages[document.body.dataset.page]), "function");
        assert.strictEqual(await pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, w + " " + theme + " taşma");
        if (w === 390) assert.deepStrictEqual(await small(pg, "main .btn, main summary, main a.btn"), [], "44 px altı hedef");
        await shot(pg, "ofisler-" + w + "-" + theme);
        assert.deepStrictEqual(pg.__errs, [], w + " " + theme);
        if (w === 1280 && theme === "light") {
          await pg.locator("main .ag-cta a").first().click(); await sleep(600);
          assert.ok(/giris\.html\?kayit=1&tip=emlak_isletmesi&next=ilan-ver\.html/.test(pg.url()));
          assert.strictEqual(await pg.locator("#rType").inputValue(), "emlak_isletmesi"); assert.ok(await pg.locator("#registerForm").isVisible());
        }
        await ctx.close();
      }
      const { ctx, pg } = await newCtx({ w: 1280 });
      await pg.goto(BASE + "giris.html?kayit=1&tip=galeri", { waitUntil: "load" }); await sleep(400);
      assert.strictEqual(await pg.locator("#rType").inputValue(), "galeri");
      await pg.goto(BASE + "giris.html?kayit=1&tip=<x>", { waitUntil: "load" }); await sleep(400);
      assert.strictEqual(await pg.locator("#rType").inputValue(), "bireysel", "geçersiz tip bireysel kalmalı");
      await ctx.close();
    });
    await t("ucretsiz-ilan-ver.html: açık/koyu × 1280/390 — hata, yatay taşma, 44 px altı hedef, 12 px altı yazı yok; çağrı düğmesi turuncu ve kayıt → İlan Ver; alt bilgi 320 px'te sığar", async () => {
      for (const [w, theme] of [[1280, "light"], [1280, "dark"], [390, "light"], [390, "dark"], [320, "light"]]) {
        const { ctx, pg } = await newCtx({ w, h: w === 1280 ? 900 : 844, theme });
        await pg.goto(BASE + "ucretsiz-ilan-ver.html", { waitUntil: "load" }); await sleep(500);
        assert.strictEqual(await pg.evaluate(() => typeof EMLAK.app.pages[document.body.dataset.page]), "function", "sayfa dosyası yüklenmedi");
        assert.strictEqual(await pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, w + " " + theme + " taşma");
        assert.strictEqual(await pg.locator("h1").count(), 1);
        if (w <= 390) {
          assert.deepStrictEqual(await small(pg, "main .btn, main summary, main a.btn"), [], "44 px altı hedef");
          const tp = await tapIn(pg, "main"); assert.ok(tp.n >= 9, "ölçülecek öğe az: " + tp.n); assert.deepStrictEqual([tp.small, tp.tiny], [[], []], w + " px: 44 px altı hedef / 12 px altı yazı");
          // alt bilgi bağlantıları ekrana sığar (yeni bağlantıyla birlikte)
          const foot = await pg.evaluate(() => [...document.querySelectorAll(".site-footer a")].filter((a) => a.offsetParent !== null).map((a) => Math.round(a.getBoundingClientRect().right)).filter((r) => r > innerWidth));
          assert.deepStrictEqual(foot, [], w + " px: alt bilgi bağlantısı ekrandan taşıyor");
          assert.ok(await pg.locator('.site-footer a[href="ucretsiz-ilan-ver.html"]').isVisible() && await pg.locator("#tabBar").isVisible());
        }
        // çağrı düğmesi: turuncu (--cta), ilk ekranda
        const cta = await pg.evaluate(() => { const a = document.querySelector("main .ag-cta a.btn.cta"), probe = document.createElement("span"); probe.style.background = "var(--cta)"; document.body.appendChild(probe);
          const r = a.getBoundingClientRect(), out = { href: a.getAttribute("href"), same: getComputedStyle(a).backgroundColor === getComputedStyle(probe).backgroundColor, top: Math.round(r.top), vh: innerHeight }; probe.remove(); return out; });
        assert.strictEqual(cta.href, "giris.html?kayit=1&next=ilan-ver.html"); assert.ok(cta.same, "çağrı düğmesi --cta renginde değil"); assert.ok(cta.top < cta.vh, "çağrı düğmesi ilk ekranda değil: " + cta.top);
        assert.ok(await pg.locator("#agLock").isHidden(), "yayın açıkken kilit notu göründü");
        await shot(pg, "ucretsiz-" + w + "-" + theme);
        assert.deepStrictEqual(pg.__errs, [], w + " " + theme);
        if (w === 390 && theme === "light") {
          await pg.locator("main .ag-cta a.btn.cta").first().click(); await sleep(700);
          assert.ok(/giris\.html\?kayit=1&next=ilan-ver\.html/.test(pg.url()), pg.url());
          assert.ok(await pg.locator("#registerForm").isVisible()); assert.strictEqual(await pg.locator("#rType").inputValue(), "bireysel");
        }
        await ctx.close();
      }
      // iç bağlantılar: rehber ve emlak ofisleri sayfasından gelinir
      const { ctx, pg } = await newCtx({ w: 390, h: 844 });
      await pg.goto(BASE + "rehber.html", { waitUntil: "load" }); await sleep(300);
      await pg.click('main a[href="ucretsiz-ilan-ver.html"]'); await sleep(500);
      assert.ok(/ucretsiz-ilan-ver\.html$/.test(pg.url()) && /Ücretsiz ilan ver/.test(await pg.locator("h1").innerText()));
      assert.deepStrictEqual(pg.__errs, []);
      await ctx.close();
    });
    await t("sosyal profil bağlantıları: config boşken alt bilgide hiçbir şey yok; doluyken geçerli adresler ikonlu bağlantı (rel=me noopener, yeni sekme, erişilebilir ad, 44 px), geçersizler çizilmez", async () => {
      const SOCIAL = { instagram: "https://www.instagram.com/ornek.hesap", tiktok: "https://www.tiktok.com/@ornek.hesap", facebook: "https://www.facebook.com/ornekhesap",
        youtube: "http://www.youtube.com/@ornekhesap", x: "https://evil.example/x.com/ornek" };                      // son ikisi geçersiz: http ve başka alan adı
      for (const [w, theme] of [[1280, "light"], [390, "dark"], [320, "light"]]) {
        const { ctx, pg } = await newCtx({ w, h: w === 1280 ? 900 : 844, theme });
        // boş (depodaki) config: hiçbir sayfada sosyal bağlantı yok
        for (const p of ["", "rehber.html", "ucretsiz-ilan-ver.html"]) { await pg.goto(BASE + p, { waitUntil: "load" }); await sleep(300); assert.strictEqual(await pg.locator(".footer-social").count(), 0, p + ": boşken çizildi"); }
        // dolu config: yalnız bu sekmede assets/config.js yanıtının sonuna sosyal adresler eklenir (üretim koduna test kancası konmadı)
        await pg.route("**/assets/config.js*", async (route) => { const r = await route.fetch(); await route.fulfill({ response: r, body: (await r.text()) + "\n;EMLAK.config.company.social = " + JSON.stringify(SOCIAL) + ";" }); });
        for (const p of ["", "rehber.html", "ucretsiz-ilan-ver.html", "ilanlar.html", "giris.html"]) {
          await pg.goto(BASE + p, { waitUntil: "load" }); await sleep(400);
          const f = await pg.evaluate(() => ({ n: document.querySelectorAll(".footer-social").length, over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            label: (document.querySelector(".footer-social") || document.body).getAttribute("aria-label"), prev: ((document.querySelector(".footer-social") || {}).previousElementSibling || {}).className,
            links: [...document.querySelectorAll(".footer-social a")].map((a) => { const r = a.getBoundingClientRect(); return { key: a.dataset.social, href: a.getAttribute("href"), rel: a.getAttribute("rel"), target: a.getAttribute("target"), name: a.getAttribute("aria-label"),
              svg: a.querySelectorAll("svg[aria-hidden=true]").length, text: a.textContent.trim(), w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right), vw: innerWidth }; }) }));
          assert.strictEqual(f.n, 1, p + ": sosyal grup sayısı"); assert.strictEqual(f.prev, "footer-links"); assert.ok(/sosyal medya/.test(f.label || ""), "grup adı yok");
          assert.deepStrictEqual(f.links.map((x) => [x.key, x.href]), [["instagram", SOCIAL.instagram], ["tiktok", SOCIAL.tiktok], ["facebook", SOCIAL.facebook]], p + ": yalnız geçerli adresler, config sırasıyla");
          for (const x of f.links) {
            assert.strictEqual(x.rel, "me noopener"); assert.strictEqual(x.target, "_blank"); assert.strictEqual(x.svg, 1, "ikon yok"); assert.strictEqual(x.text, "", "ikonun yanında yazı / emoji");
            assert.ok(/^İlan AI (Instagram|TikTok|Facebook) hesabı \(yeni sekmede açılır\)$/.test(x.name), "erişilebilir ad: " + x.name);
            assert.ok(x.w >= 44 && x.h >= 44, `${p} ${x.key} ${x.w}×${x.h}`); assert.ok(x.right <= x.vw, "ekrandan taşıyor");
          }
          assert.strictEqual(f.over, 0, p + " " + w + " px yatay taşma");
        }
        // alt bilgisi olmayan sayfada (404) çizilmez
        await pg.goto(BASE + "boyle-bir-sayfa-yok.html", { waitUntil: "load" }); await sleep(300);
        assert.strictEqual(await pg.locator(".footer-social").count(), 0);
        assert.deepStrictEqual(pg.__errs, [], w + " " + theme);
        await ctx.close();
      }
    });
    await t("yönetim › Kaynaklar: tiktok kovası ve tanıtım kodları okunur adıyla; adı tanımsız kod ham görünür (1280 ve 390 px, taşma yok)", async () => {
      const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";
      const visit = (p, h) => fetch(BASE + p, { headers: Object.assign({ "User-Agent": UA, Accept: "text/html" }, h || {}) }).then((r) => r.text());
      await visit("ucretsiz-ilan-ver.html", { Referer: "https://www.tiktok.com/" });
      for (const k of ["ig-bio", "tt-reklam", "google-reklam", "brosur", "4taraf", "tabela-07"]) await visit("ucretsiz-ilan-ver.html?k=" + k);
      for (const w of [1280, 390]) {
        const { ctx, pg } = await newCtx({ admin: true, w, h: w === 390 ? 844 : 900 });
        await pg.goto(BASE + "admin.html", { waitUntil: "load" }); await sleep(700);
        if (await pg.locator("#adminPass").isVisible()) { await pg.fill("#adminPass", PASS); await pg.click("#loginBtn"); await sleep(1000); }
        await pg.click('#adminTabs [data-tab="sources"]'); await pg.waitForSelector("#sourcesAdmin .src-table", { timeout: 8000 });
        const rows = await pg.evaluate(() => [...document.querySelectorAll("#sourcesAdmin .detail-card")][0].querySelector(".src-table").innerText);
        for (const name of ["TikTok", "Instagram profil bağlantısı", "TikTok reklamı", "Google arama reklamı", "Broşür", "4taraf alan adı yönlendirmesi", "Kod: tabela-07"]) assert.ok(rows.includes(name), name + " satırı yok:\n" + rows);
        assert.ok(!/k:ig-bio|k:tabela|undefined/.test(rows), "ham anahtar göründü:\n" + rows);
        assert.ok(/ig-bio, tt-reklam/.test(await pg.locator("#sourcesAdmin").innerText()), "açıklama tanıtım kodlarını anmıyor");
        assert.ok((await pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 1, w + " px taşma");
        assert.deepStrictEqual(pg.__errs, [], String(w));
        await ctx.close();
      }
    });
    await t("EİDS rehberleri: açık/koyu × 1280/390 — hata, yatay taşma, 44 px hedef yok; mesaj kutusu okunur; #err-004 çapası yapışkan başlığın altında kalmaz", async () => {
      for (const f of ["eids-hata-mesajlari.html", "tasinmaz-numarasi.html", "emlakci-malik-eids-izni.html"]) for (const [w, theme] of [[1280, "light"], [1280, "dark"], [390, "light"], [390, "dark"]]) {
        const { ctx, pg } = await newCtx({ w, h: w === 390 ? 844 : 900, theme });
        await pg.goto(BASE + f, { waitUntil: "load" }); await sleep(400);
        assert.strictEqual(await pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, f + " " + w + " " + theme + " taşma");
        if (w === 390) assert.deepStrictEqual(await small(pg, "main .btn, main summary, main .guide-toc a"), [], f + ": 44 px altı hedef");
        await shot(pg, f.replace(".html", "") + "-" + w + "-" + theme);
        assert.deepStrictEqual(pg.__errs, [], f + " " + w + " " + theme);
        await ctx.close();
      }
      const { ctx, pg } = await newCtx({ w: 390, h: 844 });
      await pg.goto(BASE + "eids-hata-mesajlari.html#err-004", { waitUntil: "load" }); await sleep(500);
      const r = await pg.evaluate(() => ({ top: document.getElementById("err-004").getBoundingClientRect().top, hdr: document.querySelector(".site-header").getBoundingClientRect().bottom }));
      assert.ok(r.top >= r.hdr - 1, "çapa başlığın altında kaldı: " + JSON.stringify(r));
      await ctx.close();
    });
    // ── ARAYÜZ DÜZELTMELERİ (23 Ara 2026) ─────────────────────────────────────────────────────────────────
    const phone = (w, h, o) => newCtx(Object.assign({ w: w || 390, h: h || 844 }, o || {}));
    const RANGES = () => { EMLAK.config.limits = EMLAK.config.limits || {}; if (!EMLAK.config.limits.ranges) EMLAK.config.limits.ranges = { price: [1, 1e12], m2: [1, 1e7], age: [0, 300], km: [0, 5e6] }; };
    await t("ilanlar (telefon): açık süzgeç kutusu yapışmaz; 'Uygula' kutuyu kapatıp sonuç sayısına götürür; süzgeç + sayfa adreste kalır, 'Temizle' adresi temizler; araç sorgusu seçili bölümle anlaşılır", async () => {
      const { ctx, pg } = await phone(360, 740);
      await pg.goto(BASE + "ilanlar.html", { waitUntil: "load" }); await sleep(800);
      await pg.click("#filtersToggle"); await sleep(150);
      assert.strictEqual(await pg.evaluate(() => getComputedStyle(document.querySelector(".filters")).position), "static", "açık süzgeç kutusu yapışıyor");
      await pg.selectOption("#fCat", "satilik"); await pg.fill("#fMax", "900000000");
      await pg.locator("#applyBtn").scrollIntoViewIfNeeded(); await pg.click("#applyBtn"); await sleep(400);
      const a = await pg.evaluate(() => ({ open: document.querySelector(".filters").classList.contains("open"), top: document.querySelector("#count").getBoundingClientRect().top, h: innerHeight, hdr: document.querySelector(".site-header").getBoundingClientRect().bottom, q: location.search }));
      assert.ok(!a.open && a.top >= a.hdr - 1 && a.top < a.h / 2, "Uygula sonrası kutu açık ya da sonuç sayısı görünmüyor: " + JSON.stringify(a));
      assert.ok(/category=satilik/.test(a.q) && /max=900000000/.test(a.q) && !/segment=emlak/.test(a.q), "süzgeç adrese yazılmadı: " + a.q);
      await pg.reload({ waitUntil: "load" }); await sleep(700);
      assert.deepStrictEqual([await pg.inputValue("#fCat"), await pg.inputValue("#fMax")], ["satilik", "900000000"], "yenileyince süzgeç kayboldu");
      await pg.click("#filtersToggle"); await pg.click("#clearBtn"); await sleep(700);
      assert.ok(/ilanlar\.html$/.test(pg.url()), "Temizle sonrası adres: " + pg.url());
      // araç: "araç" sözcüğü geçmese de seçili bölüm ipucudur; hiçbir ölçüt çıkmazsa "anladı" notu görünmez
      const pq = await pg.evaluate(() => [EMLAK.ai.parseQuery("2015 model üstü dizel otomatik", "vasita"), EMLAK.ai.parseQuery("2015 model üstü dizel otomatik"), EMLAK.ai.parseQuery("3+1 daire", "vasita").segment]);
      assert.deepStrictEqual([pq[0].segment, pq[0].minYear, pq[0].fuel, pq[0].gear, pq[1].segment, pq[2]], ["vasita", 2015, "Dizel", "Otomatik", undefined, "emlak"]);
      await pg.goto(BASE + "ilanlar.html?segment=vasita&q=" + encodeURIComponent("2015 model üstü dizel otomatik"), { waitUntil: "load" }); await sleep(700);
      assert.deepStrictEqual([await pg.inputValue("#fFuel"), await pg.inputValue("#fGear"), await pg.inputValue("#fMinYear"), await pg.locator("#aiNote").isVisible()], ["Dizel", "Otomatik", "2015", true]);
      await pg.goto(BASE + "ilanlar.html?q=qwrtzx", { waitUntil: "load" }); await sleep(700);
      assert.strictEqual(await pg.locator("#aiNote").isVisible(), false, "hiçbir şey anlaşılmadığı hâlde 'anladı' notu");
      assert.deepStrictEqual(pg.__errs, []); await ctx.close();
    });
    await t("İlan Ver (telefon): hata ilgili alanın altında (role=alert), alan değişince kalkar; eksi fiyat / sınır dışı km / geçersiz plaka reddedilir; ofis hesabında 'İlanı Veren' ofis gelir", async () => {
      const { ctx, pg } = await phone(390, 844, { user: true });
      await pg.goto(BASE + "ilan-ver.html", { waitUntil: "load" }); await sleep(800);
      await pg.click('#startGrid [data-start="emlak"]'); await pg.click("#stSkip"); await sleep(250);
      await pg.click("#wzGroup li >> nth=0"); await pg.click('#wzKind li[data-v="daire"]'); await pg.click('#wzCat li[data-v="satilik"]'); await pg.click("#wzGo"); await sleep(450);
      assert.strictEqual(await pg.inputValue("#pSellerType"), "ofis", "emlak işletmesi hesabında ön değer ofis değil");
      const errOf = () => pg.evaluate(() => [...document.querySelectorAll(".field-err")].map((p) => { const r = p.getBoundingClientRect(), f = p.previousElementSibling; return { f: f && f.id, role: p.getAttribute("role"), text: p.textContent, vis: r.top > 0 && r.bottom < innerHeight, desc: f && f.getAttribute("aria-describedby") === p.id }; }));
      await pg.locator("#toPreview").scrollIntoViewIfNeeded(); await pg.click("#toPreview"); await sleep(900);
      let e = await errOf();
      assert.ok(e.length === 1 && e[0].f === "pCity" && e[0].role === "alert" && e[0].vis && e[0].desc && /il seçin/.test(e[0].text), "il hatası alanın altında değil: " + JSON.stringify(e));
      await pg.selectOption("#pCity", "İzmir"); await sleep(100);
      assert.deepStrictEqual(await errOf(), [], "alan değişince hata kalkmadı");
      await pg.selectOption("#pDistrict", "Konak"); await pg.fill("#pPrice", "-5"); await pg.fill("#pM2", "120");
      await pg.locator("#toPreview").scrollIntoViewIfNeeded(); await pg.click("#toPreview"); await sleep(900);
      e = await errOf(); assert.ok(e.length === 1 && e[0].f === "pPrice" && e[0].vis, "eksi fiyat kabul edildi: " + JSON.stringify(e));
      assert.ok(await pg.locator("#ivPreview").isHidden(), "hatalı formla önizleme açıldı");
      // araç: plaka zorunlu ve kalıba uymalı; km sınırı
      await pg.goto(BASE + "ilan-ver.html?tur=arac", { waitUntil: "load" }); await sleep(800);
      await pg.evaluate(RANGES);
      await pg.click("#stSkip"); await sleep(250);
      await pg.click("#wzGroup li >> nth=0"); await pg.click("#wzKind li >> nth=0"); await pg.click('#wzCat li[data-v="satilik"]'); await pg.click("#wzGo"); await sleep(450);
      await pg.selectOption("#pCity", "Antalya"); await pg.selectOption("#pDistrict", "Manavgat"); await pg.fill("#pPrice", "900000");
      await pg.selectOption("#pBrand", { index: 1 }); await pg.fill("#pModel", "Deneme"); await pg.fill("#pYear", "2016"); await pg.fill("#pKm", "120000");
      const prev = async () => { await pg.locator("#toPreview").scrollIntoViewIfNeeded(); await pg.click("#toPreview"); await sleep(900); return errOf(); };
      e = await prev(); assert.ok(e.length === 1 && e[0].f === "kf_plaka" && /zorunlu/.test(e[0].text), "boş plaka geçti: " + JSON.stringify(e));
      await pg.fill("#kf_plaka", "abc");
      e = await prev(); assert.ok(e.length === 1 && e[0].f === "kf_plaka" && /geçersiz/.test(e[0].text), "'abc' plaka geçti: " + JSON.stringify(e));
      await pg.fill("#kf_plaka", "07 abc 123"); await pg.fill("#pKm", "99999999");
      e = await prev(); assert.ok(e.length === 1 && e[0].f === "pKm" && /arasında/.test(e[0].text), "sınır dışı km geçti: " + JSON.stringify(e));
      await pg.fill("#pKm", "");
      e = await prev(); assert.ok(e.length === 1 && e[0].f === "pKm", "boş km: " + JSON.stringify(e));
      await pg.fill("#pKm", "120000");
      e = await prev(); assert.deepStrictEqual(e, []); assert.ok(await pg.locator("#ivPreview").isVisible(), "geçerli araç formu önizlemeye geçmedi");
      assert.deepStrictEqual(pg.__errs, []); await ctx.close();
    });
    await t("ilan detayı (360×740): mesaj yazarken iletişim çubuğu çekilir, telefon 'abc' reddedilir, gönderim sonucu çubukların üstünde görünür; yan karttaki yinelenen düğmeler telefonda gizli", async () => {
      const { ctx, pg } = await phone(360, 740);
      await pg.goto(BASE + "ilan.html?id=" + shareId, { waitUntil: "load" }); await sleep(900);
      assert.deepStrictEqual(await pg.evaluate(() => ["#callBtn", ".sc-seller .sc-dup", ".sc-seller .share-group", "#printBtn"].map((q) => { const el = document.querySelector(q); return !!el && el.offsetParent !== null; })), [false, false, false, false], "yan karttaki yinelenen düğmeler telefonda açık");
      assert.ok(await pg.locator("#shareTop").isVisible(), "fiyatın altındaki Paylaş yok");
      await pg.click("#barMsg"); await sleep(500);
      await pg.fill("#mName", "Deneme Kişi"); await pg.fill("#mPhone", "abc"); await pg.fill("#mText", "İlan duruyor mu?");
      assert.strictEqual(await pg.evaluate(() => getComputedStyle(document.querySelector("#actBar")).display), "none", "mesaj yazılırken iletişim çubuğu açık");
      const btn = await pg.evaluate(() => { document.querySelector("#msgSend").scrollIntoView({ block: "center", behavior: "instant" }); const r = document.querySelector("#msgSend").getBoundingClientRect(), tb = document.querySelector(".tabbar").getBoundingClientRect(); return r.bottom <= tb.top; });
      assert.ok(btn, "Mesajı Gönder alt çubuğun arkasında");
      await pg.click("#msgSend"); await sleep(300);
      assert.ok(/geçersiz/.test(await pg.locator("#mPhone + .field-err").innerText()), "telefon 'abc' kabul edildi");
      await pg.fill("#mPhone", "0533 444 55 66"); await pg.click("#msgSend");
      await pg.waitForFunction(() => /iletildi/.test(document.querySelector("#msgOut").textContent), null, { timeout: 8000 }); await sleep(300);
      const o = await pg.evaluate(() => { const r = document.querySelector("#msgOut").getBoundingClientRect(), ab = document.querySelector("#actBar"), top = ab && ab.offsetParent !== null ? ab.getBoundingClientRect().top : document.querySelector(".tabbar").getBoundingClientRect().top;
        return { ok: r.top >= document.querySelector(".site-header").getBoundingClientRect().bottom && r.bottom <= top, text: document.querySelector("#msgOut").textContent }; });
      assert.ok(o.ok && /yazdığınız telefondan/.test(o.text) && !/en kısa sürede/.test(o.text), "gönderim sonucu görünmüyor ya da eski söz: " + JSON.stringify(o));
      assert.deepStrictEqual(pg.__errs, []); await ctx.close();
      const d = await newCtx({ w: 1280 });
      await d.pg.goto(BASE + "ilan.html?id=" + shareId, { waitUntil: "load" }); await sleep(800);
      assert.ok(await d.pg.locator("#callBtn").isVisible() && await d.pg.locator("#printBtn").isVisible() && await d.pg.locator(".sc-seller .share-group").isVisible(), "masaüstünde yan kart düğmeleri kayboldu");
      await d.ctx.close();
    });
    await t("Hesabım (telefon): Aramalarım kart olarak sığar; okunmamış rozeti biçimli; yeni üyede sıfır sayaçlar ve mağaza düğmeleri yok, sekmeler üstte; düzenleme penceresinde Kaydet yapışkan ve eksi fiyat reddedilir", async () => {
      await post("api/my/searches", { name: "İzmir / Konak · Satılık · Daire · 5.000.000 ₺ altı", qs: "category=satilik&city=%C4%B0zmir" }, U);
      await post("api/messages", { id: shareId, name: "Rozet Kişi", phone: "0533 444 55 77", message: "Rozet denemesi için mesaj" }, { "X-Forwarded-For": "4.4.9.1" });
      const { ctx, pg } = await phone(360, 740, { user: true });
      await pg.goto(BASE + "hesap.html", { waitUntil: "load" }); await sleep(1100);
      await pg.click('#myTabs [data-tab="searches"]'); await sleep(250);
      const sr = await pg.evaluate(() => { const row = document.querySelector("#mySearchTable .ss-row"), r = row.getBoundingClientRect();
        return { over: document.documentElement.scrollWidth - document.documentElement.clientWidth, disp: getComputedStyle(row).display, w: Math.round(r.width), vw: innerWidth, head: getComputedStyle(document.querySelector("#mySearchTable .ss-head")).display,
          inView: [...row.querySelectorAll(".btn, input")].every((b) => { const x = b.getBoundingClientRect(); return x.left >= 0 && x.right <= innerWidth; }), text: row.innerText }; });
      assert.ok(sr.over === 0 && sr.disp === "grid" && sr.w <= sr.vw && sr.head === "none" && sr.inView && /İlanları gör/.test(sr.text) && /Sil/.test(sr.text) && /e-postayla bildir/.test(sr.text), "arama kartı: " + JSON.stringify(sr));
      assert.deepStrictEqual(await small(pg, "#mySearchTable .btn"), [], "44 px altı hedef");
      // rozet: sekme çubuğunda ve (masaüstünde) menüde daire biçiminde
      const badge = (q) => pg.evaluate((sel) => { const b = document.querySelector(sel); if (!b) return null; const c = getComputedStyle(b); return { r: c.borderRadius, bg: c.backgroundColor, n: b.textContent.trim() }; }, q);
      const tb = await badge(".tabbar .nav-badge"); assert.ok(tb && tb.r !== "0px" && +tb.n >= 1, "sekme çubuğu rozeti: " + JSON.stringify(tb));
      // düzenleme penceresi
      await pg.click('#myTabs [data-tab="listings"]'); await sleep(150);
      await pg.locator('#myList .my-row [data-my="edit"]').first().click(); await sleep(500);
      await pg.evaluate(RANGES);
      const ed = await pg.evaluate(() => { const a = document.querySelector("#editModal .edit-actions"), r = document.querySelector("#eSave").getBoundingClientRect(); return { pos: getComputedStyle(a).position, inView: r.top >= 0 && r.bottom <= innerHeight, tall: document.querySelector("#editBack .modal-card").scrollHeight > innerHeight * 2 }; });
      assert.ok(ed.pos === "sticky" && ed.inView && ed.tall, "Kaydet ilk ekranda değil: " + JSON.stringify(ed));
      await pg.fill("#ePrice", "-5"); await pg.click("#eSave"); await sleep(300);
      assert.ok(/arasında/.test(await pg.locator("#ePrice + .field-err").innerText()) && await pg.locator("#editBack").count() === 1, "eksi fiyat kaydedildi");
      assert.deepStrictEqual(pg.__errs, []); await ctx.close();
      const m = await newCtx({ w: 1280, user: true });
      await m.pg.goto(BASE + "index.html", { waitUntil: "load" }); await sleep(900);
      const nb = await m.pg.evaluate(() => { const b = document.querySelector("#mainNav .nav-badge"); if (!b) return null; const c = getComputedStyle(b); return { r: c.borderRadius, bg: c.backgroundColor, color: c.color, h: Math.round(b.getBoundingClientRect().height) }; });
      assert.ok(nb && nb.r !== "0px" && nb.bg !== "rgba(0, 0, 0, 0)" && nb.h === 18, "menü rozeti biçimsiz (style.css'te fazladan '}' kuralı düşürüyordu): " + JSON.stringify(nb));
      await m.ctx.close();
      // yeni üye: ilanı yok
      const nu = await post("api/auth/register", { name: "Sıfır Üye", email: "sifir" + Date.now() + "@ex.com", phone: "05351112299", password: "Sifre12345!", consent: true, userType: "bireysel" }, { "X-Forwarded-For": "4.4.9.2" });
      const n = await phone(390, 844, { sess: { token: nu.token, user: nu.user } });
      await n.pg.goto(BASE + "hesap.html", { waitUntil: "load" }); await sleep(1100);
      const z = await n.pg.evaluate(() => ({ stats: document.querySelector("#myStats").offsetParent !== null, shop: ["#shopCopy", "#shopQr"].map((q) => document.querySelector(q).offsetParent !== null), tabs: Math.round(document.querySelector("#myTabs").getBoundingClientRect().top), empty: document.querySelector("#myList").innerText }));
      assert.ok(!z.stats && !z.shop[0] && !z.shop[1] && z.tabs < 320 && /Henüz ilanınız yok/.test(z.empty), "yeni üye Hesabım: " + JSON.stringify(z));
      assert.deepStrictEqual(n.pg.__errs, []); await n.ctx.close();
    });
    await t("durum çipi düğmeyle aynı eksik adımı söyler (telefon doğrulanmamış üyede 'Telefon doğrulaması gerekli'); ERR-400 Hesap Bilgileri'ne götürür; gönderildi ekranı tutarlı", async () => {
      const { ctx, pg } = await newCtx({ user: true });
      await pg.goto(BASE + "eids.html", { waitUntil: "load" }); await sleep(300);
      const r = await pg.evaluate(() => {
        const LS = EMLAK.app.listingState, E = EMLAK.config.eids;
        const none = { phoneVerified: false, eids: { verified: false } }, ph = { phoneVerified: true, eids: { verified: false } }, full = { phoneVerified: true, eids: { verified: true } };
        const L = (st, x) => Object.assign({ id: "EA1", segment: "emlak", status: "pending", seller: { type: "sahibinden" }, eidsCheck: st ? { state: st, message: "e-Devlet doğrulamanızın yenilenmesi gerekiyor." } : null }, x || {});
        const row = (l, u) => { const s = LS(l, { user: u, publishEnabled: true }); return [s.key, s.label, s.action, s.actionLabel, s.text].join("|"); };
        return { a: row(L("KULLANICI_KODU_GEREKLI"), none), b: row(L("KULLANICI_KODU_GEREKLI"), ph), c: row(L(null), none), d: row(L(null), ph), e: row(L(null), full),
          f: row(L("HATALI_ALAN", { eidsCheck: { state: "HATALI_ALAN", message: "Vergi no", lastCode: "ERR-400" } }), full), g: row(L("HATALI_ALAN"), full), T: E.states.TELEFON_GEREKLI, K: E.states.KULLANICI_KODU_GEREKLI, A: E.actions };
      });
      assert.strictEqual(r.a, ["KULLANICI_KODU_GEREKLI", r.T.label, "telefon", r.A.telefon, r.T.hint].join("|"));
      assert.strictEqual(r.b, ["KULLANICI_KODU_GEREKLI", r.K.label, "kimlik", r.A.kimlik, "e-Devlet doğrulamanızın yenilenmesi gerekiyor."].join("|"));
      assert.ok(r.c.startsWith("SORGU_GEREKLI|" + r.T.label + "|telefon|") && r.d.startsWith("SORGU_GEREKLI|" + r.K.label + "|kimlik|") && r.e.startsWith("SORGU_GEREKLI|Yetki sorgusu yapılmadı|sorgu|"), JSON.stringify([r.c, r.d, r.e]));
      assert.ok(r.f.startsWith("HATALI_ALAN|Bilgiyi düzeltin|hesap|" + r.A.hesap) && r.g.startsWith("HATALI_ALAN|Bilgiyi düzeltin|duzelt|"), JSON.stringify([r.f, r.g]));
      assert.ok(/Telefon/.test(r.T.label) && /telefon/.test(r.T.hint) && r.T.family === "sizde");
      await ctx.close();
      // gerçek akış: telefonu doğrulanmamış üyenin ilanı — Hesabım satırında çip ve düğme aynı adımı söyler
      const nu = await post("api/auth/register", { name: "Telefonsuz Üye", email: "tlf" + Date.now() + "@ex.com", phone: "05351112288", password: "Sifre12345!", consent: true, userType: "bireysel" }, { "X-Forwarded-For": "4.4.9.3" });
      const mk = await post("api/listings", { segment: "emlak", category: "satilik", kind: "daire", kindLabel: "Daire", city: "İzmir", district: "Konak", price: 3000000, m2: 100, rooms: "2+1", title: "Telefonsuz üyenin ilanı", desc: "x", photos: [], seller: { name: "T", type: "sahibinden" }, details: { tasinmazNo: "303555719" } }, { "X-User-Token": nu.token, "X-Forwarded-For": "4.4.9.3" });
      assert.ok(mk.id, JSON.stringify(mk));
      const n = await phone(360, 740, { sess: { token: nu.token, user: nu.user } });
      await n.pg.goto(BASE + "hesap.html", { waitUntil: "load" }); await sleep(1100);
      const row = await n.pg.evaluate(() => { const x = document.querySelector("#myList .my-row"); return { chip: x.querySelector(".state-chip").textContent.trim(), btn: x.querySelector(".my-acts > .btn:not(.ghost)").textContent.trim(), why: x.querySelector(".my-why").textContent }; });
      assert.deepStrictEqual([row.chip, row.btn], ["Telefon doğrulaması gerekli", "Telefonu doğrula"], JSON.stringify(row)); assert.ok(/telefon/.test(row.why), row.why);
      await n.ctx.close();
    });
    await t("sunucunun yazdığı başlık / açıklama / og etiketleri istemcide değişmez (ilan: fiyatlı başlık; mağaza: ilan sayılı başlık)", async () => {
      const { ctx, pg } = await newCtx({ w: 1280 });
      for (const u of ["ilan.html?id=" + shareId, "magaza.html?u=" + reg.user.uid]) {
        await pg.goto(BASE + u, { waitUntil: "load" }); await sleep(1200);
        const r = await pg.evaluate(async () => {
          const doc = new DOMParser().parseFromString(await (await fetch(location.href)).text(), "text/html");
          const pick = (d) => ({ title: d.title, desc: (d.querySelector('meta[name="description"]') || {}).content, ogt: (d.querySelector('meta[property="og:title"]') || {}).content, ogd: (d.querySelector('meta[property="og:description"]') || {}).content, can: (d.querySelector('link[rel="canonical"]') || {}).href });
          return { srv: pick(doc), now: pick(document) };
        });
        assert.deepStrictEqual(r.now, r.srv, u + ": istemci sunucunun başlık/açıklamasını değiştirdi");
        assert.ok(!/AI değerleme/.test(r.now.desc || ""), "açıklamada 'AI değerleme' sözü");
        if (/^ilan/.test(u)) assert.ok(/₺/.test(r.now.title), "ilan başlığında fiyat yok: " + r.now.title);
        if (/^ilan/.test(u)) { const lb = await pg.evaluate(() => [...document.querySelectorAll(".spec-table td:first-child")].map((x) => x.textContent)); assert.strictEqual(new Set(lb).size, lb.length, "künyede aynı etiket iki kez: " + lb); }
      }
      assert.deepStrictEqual(pg.__errs, []); await ctx.close();
    });
    // config.js'e deneme ayarı ekler (sunucudaki dosyaya dokunmadan): işletmeci reklamı ve Vitrin fiyatları config'e sonradan gelecek
    const withConfig = (pg, code) => pg.route(/assets\/config\.js/, async (route) => { const r = await route.fetch(); await route.fulfill({ response: r, body: (await r.text()) + "\n;(function(){var C=EMLAK.config;" + code + "})();" }); });
    await t("işletmeci reklamı (GES): eşleşen ilanda tek kutu ('Reklam · kimin', rel=sponsored), telefonda mesaj formundan sonra ve taşmasız; araçta, kiralıkta, başka ilde ve önizlemede yok", async () => {
      const L = (await (await fetch(BASE + "api/listings")).json()).listings.find((x) => x.id === shareId);
      const promo = (cities) => "C.promo={ges:{enabled:true,tag:'Reklam',by:'Gespa Enerji · bu sitenin işletmecisi',title:'Çatınıza güneş paneli',text:'Keşif için bize yazın.',cta:'Bilgi al',url:'https://www.gespaenerji.com/',segments:['emlak'],categories:['satilik'],cities:" + JSON.stringify(cities) + ",ownerTitle:'İlanınıza GES notu',ownerUrl:'https://www.gespaenerji.com/iletisim.html'}};";
      for (const w of [390, 1280]) {
        const { ctx, pg } = await newCtx({ w, h: w === 390 ? 844 : 900 });
        await withConfig(pg, promo([L.city]));
        await pg.goto(BASE + "ilan.html?id=" + shareId, { waitUntil: "load" }); await sleep(900);
        const r = await pg.evaluate(() => { const b = document.querySelectorAll(".promo-box"), a = b[0] && b[0].querySelector("a"), m = document.querySelector("#msgCard"), s = document.querySelector(".sc-safety");
          return { n: b.length, by: b[0] && b[0].querySelector(".promo-by").textContent, rel: a && a.rel, target: a && a.target, href: a && a.href, links: b[0] && b[0].querySelectorAll("a").length, cls: a && a.className,
            afterMsg: b[0] && m && b[0].getBoundingClientRect().top >= m.getBoundingClientRect().bottom - 1, afterSafety: b[0] && s && !!(s.compareDocumentPosition(b[0]) & 4), inBars: !!document.querySelector(".actbar .promo-box, .tabbar .promo-box"),
            over: document.documentElement.scrollWidth - document.documentElement.clientWidth, ext: [...document.querySelectorAll("img, script, iframe, link")].some((e) => /gespaenerji/.test(e.src || e.href || "")) }; });
        assert.ok(r.n === 1 && r.by === "Reklam · Gespa Enerji · bu sitenin işletmecisi" && /sponsored/.test(r.rel) && /noopener/.test(r.rel) && r.target === "_blank" && r.href === "https://www.gespaenerji.com/" && r.links === 1 && /btn ghost/.test(r.cls), w + " px kutu: " + JSON.stringify(r));
        assert.ok(r.afterSafety && !r.inBars && r.over === 0 && !r.ext && (w !== 390 || r.afterMsg), w + " px yer: " + JSON.stringify(r));
        // eşleşmeyenler (aynı yardımcı): araç, kiralık, başka il, kapalı; ilan sahibine giden sürüm kendi başlık ve adresini kullanır
        const m = await pg.evaluate((l) => { const P = EMLAK.app.promoBoxHTML, v = (x) => !!P(Object.assign({}, l, x));
          const own = P(l, { owner: true }); EMLAK.config.promo.ges.enabled = false; const off = !!P(l); EMLAK.config.promo.ges.enabled = true;
          return [v({}), v({ segment: "vasita" }), v({ category: "kiralik" }), v({ city: "Başkaşehir" }), off, /İlanınıza GES notu/.test(own) && /iletisim\.html/.test(own) && /rel="sponsored noopener"/.test(own), /<s>|<del|line-through|%|\d/.test(P(l).replace(/href="[^"]+"/, ""))]; }, { segment: L.segment, category: L.category, city: L.city });
        assert.deepStrictEqual(m, [true, false, false, false, false, true, false]);
        assert.deepStrictEqual(pg.__errs, [], w + " px"); await ctx.close();
      }
      const o = await newCtx({ w: 390, h: 844 });   // başka il: kutu yok
      await withConfig(o.pg, promo(["Başkaşehir"]));
      await o.pg.goto(BASE + "ilan.html?id=" + shareId, { waitUntil: "load" }); await sleep(800);
      assert.strictEqual(await o.pg.locator(".promo-box").count(), 0); await o.ctx.close();
      const src = fs.readFileSync(path.join(ROOT, "assets/sayfa-ilan.js"), "utf8") + fs.readFileSync(path.join(ROOT, "assets/sayfa-ilan-ver.js"), "utf8");
      assert.ok(/preview \? "" : \(\(\) => \{ const h = EMLAK\.app\.promoBoxHTML\(l\)/.test(src) && /promoBoxHTML\(l, \{ owner: true \}\)/.test(src), "önizlemede gizleme / gönderildi ekranı bağlantısı");
    });
    await t("Vitrin: fiyat tanımlı değilken pencere bugünkü gibi (hiç ₺ yok); fiyat tanımlıyken paket fiyatı + toplam, üstü çizili fiyat yok, fiyatsız süre seçilemez; talep sonrası ödeme adımı; ödeme adresi tek yerde", async () => {
      const open = async (pg) => { await pg.goto(BASE + "hesap.html", { waitUntil: "load" }); await sleep(1100);
        const row = pg.locator('#myList .my-row[data-id="' + shareId + '"]'); await row.locator(".my-more > summary").click(); await row.locator("[data-vitrin]").click(); await sleep(250); };
      const a = await newCtx({ w: 1280, user: true });
      await open(a.pg);
      const free = await a.pg.evaluate(() => ({ text: document.querySelector("#vitrinDlg").innerText, note: EMLAK.config.vitrin.freeNote, total: !!document.querySelector("#vtTotal") }));
      assert.ok(!/₺/.test(free.text) && free.text.includes(free.note) && !free.total, "ücretsiz dönemde pencere değişmiş: " + free.text);
      await a.ctx.close();
      for (const w of [1280, 390]) {
        const { ctx, pg } = await newCtx({ w, h: w === 390 ? 844 : 900, user: true });
        await withConfig(pg, "C.vitrin.prices={home:{1:250,2:450,4:null},top:{1:150,2:null,4:500}};C.vitrin.payUrl='https://odeme.example/odeme.html';C.vitrin.payNote='Ödeme deneme notu.';");
        await pg.route(/api\/my\/action/, async (route) => { const b = route.request().postDataJSON() || {};
          if (b.action !== "vitrin-request") return route.continue();
          await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, pay: { amount: 450, url: "https://odeme.example/odeme.html?t=450&s=" + shareId } }) }); });
        await open(pg);
        const st = () => pg.evaluate(() => ({ tags: [...document.querySelectorAll("#vitrinDlg [data-vt-price]")].map((x) => x.textContent), total: document.querySelector("#vtTotal").textContent.replace(/\s+/g, " "), dis: [...document.querySelectorAll("#vitrinDlg .vt-opt input")].map((x) => x.disabled),
          strike: !!document.querySelector("#vitrinDlg s, #vitrinDlg del, #vitrinDlg strike") || [...document.querySelectorAll("#vitrinDlg *")].some((e) => /line-through/.test(getComputedStyle(e).textDecorationLine)), text: document.querySelector("#vitrinDlg").innerText,
          over: document.documentElement.scrollWidth - document.documentElement.clientWidth }));
        let s = await st();
        assert.deepStrictEqual([s.tags, s.dis, s.strike, s.over], [["250 ₺", "150 ₺"], [false, false], false, 0], JSON.stringify(s));
        assert.ok(/Toplam: 400 ₺/.test(s.total) && !s.text.includes("Tanıtım döneminde ücretsiz"), s.total + " | " + s.text);
        await pg.selectOption("#vtWeeks", "2"); await sleep(100); s = await st();
        assert.deepStrictEqual([s.tags, s.dis], [["450 ₺", "Bu süre için sunulmuyor"], [false, true]]); assert.ok(/Toplam: 450 ₺/.test(s.total), s.total);
        await pg.click("#vtOk"); await sleep(400);
        const pay = await pg.evaluate(() => { const a = document.querySelector("#vtPay"); return { href: a && a.href, target: a && a.target, rel: a && a.rel, text: document.querySelector("#vitrinDlg").innerText }; });
        assert.ok(pay.href === "https://odeme.example/odeme.html?t=450&s=" + shareId && pay.target === "_blank" && /noopener/.test(pay.rel) && /450 ₺/.test(pay.text) && /Ödeme deneme notu\./.test(pay.text) && /Ödeme sayfasına git/.test(pay.text) && /Vitrin, ödemeniz görüldükten sonra yönetim tarafından başlatılır\./.test(pay.text), JSON.stringify(pay));
        const u = await pg.evaluate(() => [EMLAK.app.vitrinPayUrl({ id: "EA1", vitrinReq: { amount: 1100 } }), EMLAK.app.vitrinPayUrl({ id: "EA1", vitrinReq: {} }), EMLAK.app.vitrinPaid()]);
        assert.deepStrictEqual(u, ["https://odeme.example/odeme.html?t=1100&a=" + encodeURIComponent("İlan AI Vitrin EA1") + "&s=EA1&tek=1", "", true]);
        assert.deepStrictEqual(pg.__errs, [], w + " px"); await ctx.close();
      }
      // Hesabım satırı: tutarlı talep "ödeme bekleniyor" + "Öde" bağlantısı (ödeme adresi yardımcıdan)
      const { ctx, pg } = await newCtx({ w: 390, h: 844, user: true });
      await withConfig(pg, "C.vitrin.prices={home:{1:250}};C.vitrin.payUrl='https://odeme.example/odeme.html';");
      await pg.route(/api\/my\/listings/, async (route) => { const r = await route.fetch(), j = await r.json(); (j.listings || []).forEach((l) => { if (l.id === shareId) l.vitrinReq = { pkgs: ["home"], weeks: 1, at: new Date().toISOString(), amount: 1100 }; }); await route.fulfill({ response: r, body: JSON.stringify(j) }); });
      await pg.goto(BASE + "hesap.html", { waitUntil: "load" }); await sleep(1100);
      const p = await pg.evaluate((id) => { const x = document.querySelector('#myList .my-row[data-id="' + id + '"] .my-pay'); return x && { text: x.textContent.replace(/\s+/g, " ").trim(), href: x.querySelector("a").href }; }, shareId);
      assert.ok(p && /Vitrin ödemesi bekleniyor · 1\.100 ₺ Öde/.test(p.text) && p.href === "https://odeme.example/odeme.html?t=1100&a=" + encodeURIComponent("İlan AI Vitrin " + shareId) + "&s=" + shareId + "&tek=1", JSON.stringify(p));
      assert.deepStrictEqual(await small(pg, "#myList .my-pay .btn"), [], "44 px altı hedef");
      assert.deepStrictEqual(pg.__errs, []); await ctx.close();
    });
  } finally {
    try { if (browser) await browser.close(); } catch (e) { /* kapalı */ }
    try { srv.kill(); } catch (e) { /* kapalı */ }
    try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (e) { /* temizlik */ }
  }
  console.log(`\n${passed} geçti, ${failures.length} başarısız`);
  process.exit(failures.length ? 1 : 0);
})();
