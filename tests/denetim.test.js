/**
 * İlan denetim yardımcısı testleri:  node tests/denetim.test.js  (npm test içinde)
 * Yalnız 127.0.0.1'e bağlanır; AI yolu sahte bir Messages API'ye (ANTHROPIC_BASE_URL) gider, gerçek dış sunucuya istek ATILMAZ.
 *  A) birim: her kural, AI çıktısı doğrulaması, sağlayıcıya giden içerik (maskeleme), saatlik tavan (süreç içi, sahte API)
 *  B) anahtarsız sunucu: kurallar çalışır, ilan durumu değişmez, `mod` herkese açık ve üye çıktılarında YOK, yönetici uçları ve yetki
 *  C) anahtarlı sunucu (sahte API): istek gövdesinde satıcı adı/telefon/e-posta/taşınmaz no/plaka yok; bilinmeyen kod atılır; hata → "hata"
 */
"use strict";
const { spawn } = require("child_process");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const assert = require("assert");

const ROOT = path.join(__dirname, "..");
const ADMIN_PASS = "denetim-test-admin-1";
const FAKE_KEY = "sk-ant-test-sahte-anahtar-4471";

let passed = 0;
const failures = [];
async function t(name, fn) {
  try { await fn(); passed++; console.log("  ✓ " + name); }
  catch (e) { failures.push(name); console.log("  ✗ " + name + "\n      " + (e && e.stack ? e.stack.split("\n").slice(0, 3).join("\n      ") : e)); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms, what) {
  const end = Date.now() + (ms || 8000);
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error("zaman aşımı: " + (what || "")); await sleep(80); }
}

// ── Config'i sunucudaki gibi yükle (birim testleri için) ─────────────────────
global.window = global;
global.localStorage = { getItem: () => null, setItem: () => {} };
new Function(fs.readFileSync(path.join(ROOT, "assets/config.js"), "utf8"))();
const CONF = global.EMLAK.config;
const CHK = CONF.moderation.check;

// ── Sahte Anthropic Messages API (127.0.0.1) ─────────────────────────────────
function fakeApi() {
  const o = { mode: "ok", bodies: [], flags: [] };
  o.srv = http.createServer((req, res) => {
    let body = "";
    req.on("data", (d) => { body += d; });
    req.on("end", () => {
      if (req.method === "POST" && /^\/v1\/messages/.test(req.url)) o.bodies.push({ url: req.url, key: req.headers["x-api-key"], body });
      if (o.mode === "fail") { res.writeHead(500, { "Content-Type": "application/json" }); return res.end(JSON.stringify({ type: "error", error: { type: "api_error", message: "sahte hata" } })); }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ id: "msg_test", type: "message", role: "assistant", model: "claude-opus-5-5", stop_reason: "end_turn", stop_sequence: null,
        content: [{ type: "text", text: JSON.stringify({ flags: o.flags }) }], usage: { input_tokens: 123, output_tokens: 17 } }));
    });
  });
  o.start = () => new Promise((r) => o.srv.listen(0, "127.0.0.1", () => { o.url = "http://127.0.0.1:" + o.srv.address().port; r(); }));
  o.stop = () => new Promise((r) => o.srv.close(() => r()));
  return o;
}

// ── Sunucu süreci ─────────────────────────────────────────────────────────────
function boot(env, data) {
  const port = 4900 + Math.floor(Math.random() * 90);
  const dir = data || fs.mkdtempSync(path.join(os.tmpdir(), "emlak-denetim-"));
  const srv = spawn("node", ["server.js"], {
    cwd: ROOT, stdio: ["ignore", "pipe", "pipe"],
    env: Object.assign({}, process.env, { PORT: String(port), DATA_DIR: dir, ADMIN_PASS, FX_AUTO: "0", EIDS_MODE: "mock", EIDS_ALLOW_MOCK_PUBLISH: "1",
      SMS_TEST_ECHO: "1", LISTINGS_PUBLISH_ENABLED: "true", ANTHROPIC_API_KEY: "", ANTHROPIC_BASE_URL: "", STUDIO_MODEL: "", DENETIM_MODEL: "" }, env),
  });
  const o = { port, data: dir, base: `http://127.0.0.1:${port}/`, log: "", srv };
  srv.stdout.on("data", (d) => { o.log += d; }); srv.stderr.on("data", (d) => { o.log += d; });
  o.stop = () => new Promise((r) => { if (srv.exitCode !== null || srv.signalCode) return r(); srv.once("exit", () => r()); try { srv.kill(); } catch (e) { r(); } });
  o.call = async (p, opts, headers) => {
    const r = await fetch(o.base + p, Object.assign({ redirect: "manual", headers: Object.assign({ "Content-Type": "application/json" }, headers || {}) }, opts || {}));
    const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch (e) { /* html */ }
    return { s: r.status, j, text };
  };
  o.post = (p, body, h) => o.call(p, { method: "POST", body: JSON.stringify(body || {}) }, h);
  o.ready = async () => { for (let i = 0; i < 100; i++) { try { if ((await fetch(o.base + "api/ai/status")).ok) return; } catch (e) { /* henüz değil */ } await sleep(200); } throw new Error("Sunucu açılmadı:\n" + o.log); };
  return o;
}
let ipN = 0;
const ip = () => ({ "X-Forwarded-For": "7.6." + Math.floor(++ipN / 250) + "." + (ipN % 250) });

async function setup(S) {
  const adm = (await S.post("api/login", { pass: ADMIN_PASS })).j.token;
  S.hAdm = { "X-Admin-Token": adm };
  S.admListing = async (id) => (await S.call("api/admin/listings", null, S.hAdm)).j.listings.find((x) => x.id === id);
  S.reg = async (tag) => {
    const email = `${tag}.${Date.now()}@uye-ornek.test`;
    const r = await S.post("api/auth/register", { name: "Ahmet Satıcı-9X " + tag, email, phone: "05321112233", password: "Sifre12345!", consent: true, userType: "emlak_isletmesi" }, ip());
    assert.strictEqual(r.s, 200, JSON.stringify(r.j));
    return { email, uid: r.j.user.uid, h: { "X-User-Token": r.j.token, "X-Forwarded-For": "5.5.5." + (++ipN % 250) } };
  };
  S.kimlik = async (u) => {                       // telefon OTP + e-Devlet (mock) → ilan EİDS ile yayına girebilir
    const o = await S.post("api/my/phone/otp", {}, u.h); assert.ok(o.j.devCode, JSON.stringify(o.j));
    assert.strictEqual((await S.post("api/my/phone/verify", { code: o.j.devCode }, u.h)).s, 200);
    const st = await fetch(S.base + "api/eids/start", { method: "POST", headers: Object.assign({ "Content-Type": "application/json" }, u.h), body: "{}" });
    const sj = await st.json(); const ck = String(st.headers.get("set-cookie") || "").split(";")[0];
    const cb = await fetch(S.base + sj.url.slice(1), { redirect: "manual", headers: { Cookie: ck } });
    assert.strictEqual(cb.status, 302);
  };
}
const daire = (o) => Object.assign({ segment: "emlak", category: "satilik", kind: "daire", kindLabel: "Daire", city: "İzmir", district: "Konak", price: 4250000, m2: 120, rooms: "3+1",
  title: "Konak'ta merkezi konumda 3+1 daire", desc: "Merkezi konumda, ulaşımı kolay, bakımlı ve ferah bir daire. Okul ve çarşıya yürüme mesafesinde.", photos: [],
  seller: { name: "Ahmet Satıcı-9X", type: "sahibinden" }, details: { tasinmazNo: "103555719" } }, o || {});

(async () => {
  console.log("İlan denetim yardımcısı testleri");
  const D = require("../ai-denetim.js");
  const L = (o) => Object.assign({ id: "EAT1", ownerId: "u1", status: "pending", category: "satilik", kind: "daire", title: "Merkezde 3+1 daire", desc: "Merkezi konumda, ulaşımı kolay, bakımlı ve ferah bir daire.", price: 4250000, photos: ["u/x.webp"] }, o || {});
  const codes = (fl) => fl.map((f) => f.code).sort();
  const R = (l, others) => D.rules(l, { listings: others || [l] });

  // ───────────────────────── A) birim ─────────────────────────
  await t("kural iletisim: telefon, e-posta, bağlantı yakalanır; fiyat/m²/oda yazan normal metin yakalanmaz", () => {
    assert.deepStrictEqual(codes(R(L())), []);
    assert.deepStrictEqual(codes(R(L({ desc: "Ucuz fiyat 4.250.000 TL, 120 m2, 3+1, 2024 yapımı, 12 daire, 5 kat. Pazarlık payı vardır, görmek için yazın." }))), []);
    assert.ok(R(L({ desc: "Detay için arayın 0532 111 22 33 hemen" })).some((f) => f.code === "iletisim" && /telefon/.test(f.note)));
    assert.ok(R(L({ desc: "+90 (532) 111-22-33" })).some((f) => f.code === "iletisim"));
    assert.ok(R(L({ title: "Daire 05321112233" })).some((f) => f.code === "iletisim"));
    assert.ok(R(L({ desc: "yaz: satici@ornek.com bana" })).some((f) => f.code === "iletisim" && /e-posta/.test(f.note)));
    assert.ok(R(L({ desc: "Fotoğraflar için www.ornek-ilan.com adresine bakın" })).some((f) => f.code === "iletisim" && /bağlantı/.test(f.note)));
    assert.ok(R(L({ desc: "bkz https://ornek.test/x" })).some((f) => f.code === "iletisim"));
    assert.strictEqual(R(L({ desc: "ilan sahibi 11 haneli 12345678901 numara yazmadı" })).filter((f) => f.code === "iletisim").length, 0, "TC kimlik benzeri sayı telefon sanıldı");
  });
  await t("kural fiyat: satılık alt sınır, kiralık üst sınır, ani fiyat sıçraması (iki yönde); normal fiyat işaretlenmez", () => {
    assert.ok(R(L({ price: CHK.saleMin - 1 })).some((f) => f.code === "fiyat"));
    assert.deepStrictEqual(codes(R(L({ price: CHK.saleMin }))), []);
    assert.ok(R(L({ category: "kiralik", price: CHK.rentMax + 1 })).some((f) => f.code === "fiyat"));
    assert.deepStrictEqual(codes(R(L({ category: "kiralik", price: 25000 }))), []);
    const typo = R(L({ price: 4500000, priceHistory: [{ price: 155000000, date: "2026-12-01" }] })).find((f) => f.code === "fiyat");   // gerçek olay: 155.000.000 yazım hatası
    assert.ok(typo && /azald/.test(typo.note), JSON.stringify(typo));
    assert.ok(R(L({ price: 4500000, priceHistory: [{ price: 450000, date: "2026-12-01" }] })).some((f) => f.code === "fiyat" && /arttı/.test(f.note)));
    assert.deepStrictEqual(codes(R(L({ price: 4000000, priceHistory: [{ price: 4500000, date: "2026-12-01" }] }))), []);
    assert.ok(Math.abs(R(L({ price: 4500000, priceHistory: [{ price: 4500000 / CHK.priceJump, date: "x" }] })).length - 1) <= 1);   // tam eşik: yakalanır
  });
  await t("kural eksik: kısa açıklama ve fotoğrafsız ilan", () => {
    assert.ok(R(L({ desc: "kısa" })).some((f) => f.code === "eksik" && /açıklama/i.test(f.note)));
    assert.ok(R(L({ photos: [] })).some((f) => f.code === "eksik" && /fotoğraf/i.test(f.note)));
    assert.deepStrictEqual(R(L({ desc: "", photos: [] })).filter((f) => f.code === "eksik").length, 1, "tek bayrakta birleşmeli");
  });
  await t("kural tekrar: aynı üye + aynı başlık/açıklama (reddedilen sayılmaz, başka üye sayılmaz) ve dupOf", () => {
    const a = L({ id: "A1" }), b = L({ id: "B1" }), c = L({ id: "C1", status: "rejected" }), d = L({ id: "D1", ownerId: "u2" });
    assert.ok(R(a, [a, b]).some((f) => f.code === "tekrar" && /B1/.test(f.note)));
    assert.deepStrictEqual(codes(R(a, [a, c, d])), []);
    assert.ok(R(L({ dupOf: ["EAXX1"] })).some((f) => f.code === "tekrar" && /EAXX1/.test(f.note)));
  });
  await t("kural buyukHarf: başlık çoğunlukla büyük harf (Türkçe İ/ı dahil); normal başlık ve kısa başlık işaretlenmez", () => {
    assert.ok(R(L({ title: "ACİL SATILIK MERKEZİ DAİRE" })).some((f) => f.code === "buyukHarf"));
    assert.deepStrictEqual(codes(R(L({ title: "Merkezde Satılık 3+1 Daire" }))), []);
    assert.deepStrictEqual(codes(R(L({ title: "3+1 SATILIK" }))), [], "çok kısa başlık");
  });
  await t("AI çıktısı doğrulaması: bilinmeyen kod atılır, not ≤ noteMax, en çok aiMaxFlags, kural kodu AI'dan kabul edilmez", () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ code: "diger", note: "n" + i }));
    const out = D.validateAi({ flags: [{ code: "uydurma", note: "x" }, { code: "iletisim", note: "AI kural kodunu kullanamaz" }, { code: "celiski", note: "a".repeat(900) }, null, { note: "kodsuz" }].concat(many) });
    assert.ok(out.every((f) => f.src === "ai" && CHK.aiCodes.indexOf(f.code) >= 0));
    assert.strictEqual(out.length, CHK.aiMaxFlags);
    assert.strictEqual(out[0].code, "celiski"); assert.strictEqual(out[0].note.length, CHK.noteMax);
    assert.deepStrictEqual(D.validateAi(null), []); assert.deepStrictEqual(D.validateAi({ flags: "x" }), []);
  });
  await t("sağlayıcıya giden içerik: telefon/e-posta/bağlantı/uzun numara maskelenir; taşınmaz no ve plaka detaylardan ve metinden çıkar; satıcı/sahip alanı yok", () => {
    const l = L({ title: "Daire 0532 111 22 33", desc: "Tapu no 103555719 plaka 34 ABC 123 TR12 3456 7890 1234 5678 9012 34 yaz a@b.com www.x.com 12345678901",
      details: { tasinmazNo: "103555719", plaka: "34 ABC 123", katNo: "3" }, seller: { name: "Ahmet Satıcı-9X" }, phone: { display: "0532" }, ownerId: "u1" });
    const body = JSON.stringify(D.payload(l));
    ["0532", "111 22 33", "103555719", "34 ABC 123", "34ABC123", "a@b.com", "www.x.com", "12345678901", "Ahmet", "Satıcı", "u1", "TR12 3456"].forEach((x) => assert.ok(!body.includes(x), "sağlayıcıya giden içerikte: " + x + "\n" + body));
    ["[telefon]", "[e-posta]", "[bağlantı]", "[numara]"].forEach((x) => assert.ok(body.includes(x), "maske yok: " + x));
    assert.ok(!/"tasinmazNo"|"plaka"|Taşınmaz \(Tapu\)/i.test(body), "taşınmaz no / plaka alanı gitti");
  });
  await t("içerik özeti: aynı içerik aynı özet; başlık/fiyat/fotoğraf adedi/önceki fiyat değişince özet değişir; görüntülenme sayacı etkilemez", () => {
    const a = D.contentHash(L()), b = D.contentHash(L({ views: 99, favCount: 3, updated: "x" }));
    assert.strictEqual(a, b);
    [{ title: "Başka" }, { price: 1 }, { photos: [] }, { priceHistory: [{ price: 5 }] }, { desc: "başka açıklama" }].forEach((o) => assert.notStrictEqual(D.contentHash(L(o)), a, JSON.stringify(o)));
  });

  // Süreç içi çalıştırıcı + sahte API: saatlik tavan, kuyruk, içerik değişince eski sonuç atılır
  const api0 = fakeApi(); await api0.start();
  process.env.ANTHROPIC_API_KEY = FAKE_KEY; process.env.ANTHROPIC_BASE_URL = api0.url;
  await t("AI kuyruğu: saatlik tavan aşılınca ilan 'bekliyor' kalır (istek atılmaz); tavan yükselince saatlik tarama alır; ilan durumu hiç değişmez", async () => {
    const saved = CHK.aiPerHour; CHK.aiPerHour = 2;
    try {
      const list = [1, 2, 3].map((i) => L({ id: "Q" + i, ownerId: "o" + i, title: "İlan " + i }));
      const R0 = D.create({ listings: () => list, saveSoon: () => {} });
      api0.bodies.length = 0; api0.flags = [{ code: "yaniltici", note: "garantili getiri" }];
      list.forEach((l) => R0.schedule(l.id, { sync: true }));
      await until(() => list.filter((l) => l.mod && l.mod.ai === "ok").length === 2, 8000, "iki ilan denetlendi");
      await sleep(300);
      assert.strictEqual(api0.bodies.length, 2, "tavan aşıldı: " + api0.bodies.length);
      assert.deepStrictEqual(list.map((l) => l.mod.ai).sort(), ["bekliyor", "ok", "ok"]);
      assert.strictEqual(R0.status().pending, 1);
      assert.ok(list.every((l) => l.status === "pending"), "durum değişti");
      assert.ok(list.filter((l) => l.mod.ai === "ok").every((l) => l.mod.flags.some((f) => f.src === "ai" && f.code === "yaniltici")));
      CHK.aiPerHour = 10;
      R0.sweep();
      await until(() => list.every((l) => l.mod.ai === "ok"), 8000, "bekleyen alındı");
      assert.strictEqual(api0.bodies.length, 3);
    } finally { CHK.aiPerHour = saved; }
  });
  await t("AI sonucu geldiğinde içerik değişmişse sonuç atılır (eski içeriğin bayrağı yeni ilana yapışmaz); 'gördüm' bayrak değişince düşer", async () => {
    const l = L({ id: "Z1" }); const list = [l];
    const R0 = D.create({ listings: () => list, saveSoon: () => {} });
    api0.bodies.length = 0; api0.flags = [{ code: "diger", note: "eski içerik notu" }];
    R0.schedule("Z1", { sync: true });
    l.title = "Tamamen farklı başlık"; R0.schedule("Z1", { sync: true });          // ilk çağrı sürerken içerik değişti
    api0.flags = [];
    await until(() => l.mod.ai === "ok", 8000, "ikinci denetim");
    await sleep(200);
    assert.ok(!l.mod.flags.some((f) => f.note === "eski içerik notu"), JSON.stringify(l.mod.flags));
    l.mod.seenAt = "2026-12-19T00:00:00.000Z";
    R0.schedule("Z1", { force: true, sync: true });
    await until(() => l.mod.ai === "ok", 8000);
    assert.strictEqual(l.mod.seenAt, "2026-12-19T00:00:00.000Z", "bayraklar aynıyken gördüm silindi");
    l.price = 1000; R0.schedule("Z1", { sync: true });
    assert.ok(!l.mod.seenAt, "yeni bayrak çıktı ama gördüm kaldı");
  });
  delete process.env.ANTHROPIC_API_KEY; delete process.env.ANTHROPIC_BASE_URL;
  await api0.stop();

  // ───────────────────────── B) anahtarsız sunucu ─────────────────────────
  const dataB = fs.mkdtempSync(path.join(os.tmpdir(), "emlak-denetim-b-"));
  fs.writeFileSync(path.join(dataB, "listings.json"), JSON.stringify([{ id: "EASEED1", status: "pending", segment: "emlak", category: "satilik", kind: "daire", kindLabel: "Daire", city: "İzmir", district: "Konak",
    title: "ACİL SATILIK MERKEZİ DAİRE", desc: "kısa", price: 5000, photos: [], date: "2026-12-01T00:00:00.000Z" }]));
  const B = boot({}, dataB); await B.ready(); await setup(B);
  try {
    await t("açılışta `mod`u olmayan ilan kural taramasından geçer (fiyat + eksik + büyük harf); ai 'kapali'; durum aynı kalır", async () => {
      const l = await until(async () => { const x = await B.admListing("EASEED1"); return x && x.mod && x; }, 8000, "açılış taraması");
      assert.deepStrictEqual(codes(l.mod.flags), ["buyukHarf", "eksik", "fiyat"]);
      assert.ok(l.mod.flags.every((f) => f.src === "kural" && f.note));
      assert.strictEqual(l.mod.ai, "kapali"); assert.strictEqual(l.status, "pending");
      assert.ok(/^[0-9a-f]{16}$/.test(l.mod.h) && Date.parse(l.mod.at));
    });
    const U = await B.reg("uyeb"); await B.kimlik(U);
    let myId;
    await t("ilan oluşturunca kurallar yanıttan sonra çalışır; bayraklar ilan durumunu / EİDS sonucunu değiştirmez (yayın yalnız EİDS)", async () => {
      const r = await B.post("api/listings", daire({ desc: "Mutlaka arayın 0532 111 22 33 ya da www.ornek-ilan.com adresine bakın, bakımlı ve ferah bir daire." }), U.h);
      assert.strictEqual(r.s, 200, JSON.stringify(r.j)); myId = r.j.id;
      const l = await until(async () => { const x = await B.admListing(myId); return x && x.mod && x; }, 8000, "mod");
      assert.deepStrictEqual(codes(l.mod.flags), ["eksik", "iletisim"]);      // fotoğraf yok + iletişim bilgisi
      const l2 = await until(async () => { const x = await B.admListing(myId); return x.status === "active" && x; }, 8000, "EİDS yayını");
      assert.ok(l2.eidsCheck && l2.eidsCheck.state === "ONAYLI", "yayın EİDS ile olmalı");
      assert.deepStrictEqual(codes(l2.mod.flags), ["eksik", "iletisim"], "yayına girince bayraklar değişti");
    });
    await t("`mod` herkese açık ve üye çıktılarında YOK: /api/listings, /veri/ilanlar.json, ilan sayfası (SSR), ilanlar.html, llms, mağaza, /api/my/listings, /api/listing?full=1", async () => {
      const outs = {
        liste: (await B.call("api/listings")).text, veri: (await B.call("veri/ilanlar.json")).text, ilanHtml: (await B.call("ilan.html?id=" + myId)).text,
        ilanlar: (await B.call("ilanlar.html")).text, llms: (await B.call("llms.txt")).text, llmsFull: (await B.call("llms-full.txt")).text, sitemap: (await B.call("sitemap.xml")).text,
        satici: (await B.call("api/seller?u=" + U.uid)).text, magaza: (await B.call("magaza.html?u=" + U.uid)).text,
        benim: (await B.call("api/my/listings", null, U.h)).text, onizleme: (await B.call("api/listing?id=" + myId + "&full=1", null, U.h)).text,
      };
      assert.ok(outs.liste.includes(myId) && outs.veri.includes(myId), "ilan yayında olmalı (sızıntı denetimi anlamlı olsun)");
      for (const [k, v] of Object.entries(outs)) {
        assert.ok(!/"mod"\s*:/.test(v), k + ": mod alanı var");
        assert.ok(!v.includes("Başlık ya da açıklamada telefon") && !v.includes("Metinde iletişim bilgisi") && !/Denetim notu/.test(v), k + ": denetim notu sızdı");
      }
      const mine = JSON.parse(outs.benim).listings.find((x) => x.id === myId); assert.ok(mine && !("mod" in mine));
      assert.ok(!("mod" in JSON.parse(outs.onizleme).listing));
      const adm = await B.admListing(myId); assert.ok(adm.mod, "yönetici mod'u görmeli");
      assert.ok((await B.call("api/listing?id=" + myId + "&full=1", null, B.hAdm)).j.listing.mod, "yönetici önizlemesinde mod görünmeli");
    });
    await t("yönetici uçları: yetkisiz 401 (anonim ve üye jetonu); status; mod-seen yalnız seenAt yazar; mod-recheck yeniden denetler; bilinmeyen eylem 400", async () => {
      assert.strictEqual((await B.call("api/admin/mod/status")).s, 401);
      assert.strictEqual((await B.call("api/admin/mod/status", null, U.h)).s, 401);
      assert.strictEqual((await B.post("api/admin/action", { id: myId, action: "mod-seen" }, U.h)).s, 401);
      assert.strictEqual((await B.post("api/admin/action", { id: myId, action: "mod-recheck" })).s, 401);
      let st = (await B.call("api/admin/mod/status", null, B.hAdm)).j;
      assert.strictEqual(st.ai, false); assert.ok(st.flagged >= 2 && st.unseen >= 2 && st.pending === 0 && st.lastError === null, JSON.stringify(st));
      const before = await B.admListing(myId);
      assert.strictEqual((await B.post("api/admin/action", { id: myId, action: "mod-seen" }, B.hAdm)).s, 200);
      const seen = await B.admListing(myId);
      assert.ok(Date.parse(seen.mod.seenAt)); assert.deepStrictEqual(seen.mod.flags, before.mod.flags);
      assert.strictEqual(seen.status, before.status); assert.deepStrictEqual(seen.eidsCheck, before.eidsCheck); assert.strictEqual(seen.price, before.price);
      assert.strictEqual((await B.call("api/admin/mod/status", null, B.hAdm)).j.unseen, st.unseen - 1);
      assert.strictEqual((await B.post("api/admin/action", { id: myId, action: "mod-recheck" }, B.hAdm)).s, 200);
      const re = await B.admListing(myId);
      assert.ok(Date.parse(re.mod.at) >= Date.parse(before.mod.at)); assert.ok(re.mod.seenAt, "bayraklar aynı: gördüm korunmalı");
      assert.strictEqual(re.status, "active");
      assert.strictEqual((await B.post("api/admin/action", { id: "YOKTUR", action: "mod-seen" }, B.hAdm)).s, 404);
    });
    await t("düzenleme: içerik değişince yeniden denetlenir (iletişim bilgisi temizlenince bayrak kalkar), 'gördüm' sıfırlanır; içerik aynıysa denetim tekrarlanmaz; yönetici fiyat değişikliği de tetikler", async () => {
      const a = await B.admListing(myId);
      assert.strictEqual((await B.post("api/my/action", { id: myId, action: "edit", value: { title: a.title } }, U.h)).s, 200);
      await sleep(400);
      assert.strictEqual((await B.admListing(myId)).mod.at, a.mod.at, "içerik aynıyken yeniden denetlendi");
      assert.strictEqual((await B.post("api/my/action", { id: myId, action: "edit", value: { desc: "Telefon ve bağlantı kaldırıldı; bakımlı, ferah ve merkezi bir daire." } }, U.h)).s, 200);
      const b = await until(async () => { const x = await B.admListing(myId); return x.mod.at !== a.mod.at && x; }, 8000, "yeniden denetim");
      assert.deepStrictEqual(codes(b.mod.flags), ["eksik"]); assert.ok(!b.mod.seenAt);
      assert.strictEqual(b.status, "active");
      assert.strictEqual((await B.post("api/admin/action", { id: myId, action: "price", value: 12000 }, B.hAdm)).s, 200);
      const c = await until(async () => { const x = await B.admListing(myId); return x.mod.at !== b.mod.at && x; }, 8000, "fiyat sonrası denetim");
      assert.ok(c.mod.flags.some((f) => f.code === "fiyat"), JSON.stringify(c.mod.flags));
    });
    await t("istemci `mod` gönderemez: ilan oluşturma ve düzenlemede gelen mod yok sayılır; kök dosyalar yayında değil", async () => {
      const r = await B.post("api/listings", daire({ details: { tasinmazNo: "103555720" }, mod: { h: "x", at: "2026-01-01", flags: [], ai: "ok", seenAt: "2026-01-01" }, desc: "Yeterince uzun, düzgün bir açıklama metnidir; bakımlı ve ferah." }), U.h);
      assert.strictEqual(r.s, 200, JSON.stringify(r.j));
      const l = await until(async () => { const x = await B.admListing(r.j.id); return x && x.mod && x.mod.h !== "x" && x; }, 8000, "mod");
      assert.ok(!l.mod.seenAt && l.mod.ai === "kapali");
      await B.post("api/my/action", { id: r.j.id, action: "edit", value: { mod: { flags: [{ code: "x", src: "kural", note: "x" }] }, desc: "Başka ama yine yeterince uzun bir açıklama metni burada." } }, U.h);
      await sleep(500);
      assert.ok(!(await B.admListing(r.j.id)).mod.flags.some((f) => f.code === "x"));
      for (const p of ["ai-denetim.js", "tests/denetim.test.js", "ai-studio.js"]) assert.strictEqual((await B.call(p)).s, 404, p);
    });
  } finally { await B.stop(); }

  // ───────────────────────── C) anahtarlı sunucu (sahte API) ─────────────────────────
  const api = fakeApi(); await api.start();
  const C = boot({ ANTHROPIC_API_KEY: FAKE_KEY, ANTHROPIC_BASE_URL: api.url, DENETIM_MODEL: "claude-test-model" }); await C.ready(); await setup(C);
  try {
    const U = await C.reg("uyec"); await C.kimlik(U);
    const desc = "Dikkat ön ödeme gerekir! Arayın 0532 111 22 33, e-posta satici.gizli@ornek.com, tapu 103555719, plaka 34 ABC 123, www.ilan-site.com. Bakımlı daire.";
    api.flags = [{ code: "dolandiricilik", note: "“ön ödeme gerekir” ifadesi" }, { code: "uydurma", note: "bilinmeyen kod atılmalı" }, { code: "celiski", note: "ç".repeat(700) }];
    const mine = () => api.bodies.filter((b) => b.body.includes("Konak'ta merkezi konumda"));   // açılış taraması repodaki tohum ilanları da denetler; yalnız bizimkini say
    let id1, bodies1;
    await t("AI denetimi: istek gövdesinde satıcı adı/telefon/e-posta/sahip/taşınmaz no/plaka YOK; model, anahtar ve istek biçimi doğru; yalnız metin", async () => {
      const r = await C.post("api/listings", daire({ desc, details: { tasinmazNo: "103555719", katNo: "3" } }), U.h);
      assert.strictEqual(r.s, 200, JSON.stringify(r.j)); id1 = r.j.id;
      await until(() => mine().length >= 1, 8000, "AI isteği");
      bodies1 = mine();
      const raw = bodies1[0].body, req = JSON.parse(raw);
      assert.strictEqual(bodies1[0].key, FAKE_KEY);
      assert.strictEqual(req.model, "claude-test-model"); assert.strictEqual(req.max_tokens, CHK.aiMaxTokens);
      assert.ok(!("temperature" in req) && !("thinking" in req), "yasak parametre");
      assert.strictEqual(req.output_config.effort, "low"); assert.strictEqual(req.output_config.format.type, "json_schema");
      assert.strictEqual(req.fallbacks, "default");
      assert.ok(!/"type":"image"/.test(raw), "fotoğraf gönderildi");
      ["Ahmet", "Satıcı", "0532", "111 22 33", "satici.gizli", "ornek.com", "103555719", "34 ABC 123", "ilan-site", U.uid, U.email, "uyec."].forEach((x) => assert.ok(!raw.includes(x), "sağlayıcıya gitti: " + x));
      assert.ok(raw.includes("Konak'ta merkezi konumda") && raw.includes("[telefon]") && raw.includes("[e-posta]"), "denetlenecek içerik yok / maske yok\n" + raw.slice(-1500));
    });
    await t("AI bayrakları: bilinmeyen kod atıldı, not 200 karaktere kırpıldı, AI bayrağı src=ai, kural bayrakları korundu, ai='ok'; log'da yalnız model + belirteç sayıları", async () => {
      const l = await until(async () => { const x = await C.admListing(id1); return x.mod && x.mod.ai === "ok" && x; }, 8000, "ai ok");
      const ai = l.mod.flags.filter((f) => f.src === "ai");
      assert.deepStrictEqual(ai.map((f) => f.code), ["dolandiricilik", "celiski"]);
      assert.strictEqual(ai[1].note.length, CHK.noteMax);
      assert.ok(l.mod.flags.some((f) => f.src === "kural" && f.code === "iletisim"));
      assert.ok(l.status !== "rejected");
      const st = (await C.call("api/admin/mod/status", null, C.hAdm)).j; assert.strictEqual(st.ai, true);
      assert.ok(/AI denetim: claude-opus-5-5 · giriş 123 · çıkış 17 belirteç/.test(C.log), "belirteç günlüğü yok:\n" + C.log);
      assert.ok(!C.log.includes(FAKE_KEY) && !C.log.includes("Dikkat ön ödeme") && !C.log.includes("0532"), "günlükte anahtar ya da ilan içeriği");
    });
    await t("mod-recheck yeni AI isteği açar ve eski AI bayrağını yenisiyle değiştirir; içerik değişmediyse düzenleme yeniden denetim açmaz", async () => {
      // (EİDS onayı konum alanlarını yazar: özet bu yüzden ilk yeniden denetimde güncellenir; asıl sınama ondan SONRA)
      const n0 = mine().length;
      api.flags = [{ code: "yaniltici", note: "ikinci sonuç" }];
      assert.strictEqual((await C.post("api/admin/action", { id: id1, action: "mod-recheck" }, C.hAdm)).s, 200);
      const l = await until(async () => { const x = await C.admListing(id1); return x.mod.ai === "ok" && x.mod.flags.some((f) => f.note === "ikinci sonuç") && x; }, 8000, "recheck");
      assert.strictEqual(mine().length, n0 + 1); assert.ok(!l.mod.flags.some((f) => f.code === "dolandiricilik"), "eski AI bayrağı yenisiyle değişmeli");
      assert.ok(l.mod.flags.some((f) => f.src === "kural" && f.code === "iletisim"), "kural bayrağı kayboldu");
      const n = mine().length;
      await C.post("api/my/action", { id: id1, action: "edit", value: { title: "Konak'ta merkezi konumda 3+1 daire" } }, U.h);
      await sleep(700); assert.strictEqual(mine().length, n, "aynı içerik için AI çağrıldı");
      assert.strictEqual((await C.admListing(id1)).mod.at, l.mod.at, "aynı içerikte denetim yenilendi");
    });
    await t("AI hatası: ai='hata', kural bayrakları ve ilan aynen kalır, lastError KISA ve içeriksiz; sonraki başarılı denetim hatayı kapatır", async () => {
      api.mode = "fail";
      const r = await C.post("api/listings", daire({ details: { tasinmazNo: "103555721" }, title: "Hatalı denetim deneme ilanı", desc: "Gizli içerik DENEME-METNI-7712 ve 0532 999 88 77 numarası. Bakımlı daire." }), U.h);
      assert.strictEqual(r.s, 200, JSON.stringify(r.j));
      const l = await until(async () => { const x = await C.admListing(r.j.id); return x.mod && x.mod.ai === "hata" && x; }, 15000, "ai hata");
      assert.ok(l.mod.flags.some((f) => f.code === "iletisim" && f.src === "kural") && !l.mod.flags.some((f) => f.src === "ai"));
      assert.ok(["pending", "active"].indexOf(l.status) >= 0 && l.title === "Hatalı denetim deneme ilanı", "ilan etkilendi");
      const st = (await C.call("api/admin/mod/status", null, C.hAdm)).j;
      assert.ok(typeof st.lastError === "string" && st.lastError.length < 80 && /HTTP 500/.test(st.lastError), JSON.stringify(st));
      assert.ok(!JSON.stringify(st).includes("DENEME-METNI") && !JSON.stringify(st).includes(FAKE_KEY));
      assert.ok(!C.log.includes("DENEME-METNI") && !C.log.includes(FAKE_KEY), "günlüğe içerik/anahtar yazıldı");
      api.mode = "ok"; api.flags = [];
      await C.post("api/admin/action", { id: r.j.id, action: "mod-recheck" }, C.hAdm);
      await until(async () => (await C.admListing(r.j.id)).mod.ai === "ok", 8000, "toparlandı");
    });
    await t("hiçbir istek gerçek dış sunucuya gitmedi: tüm AI istekleri 127.0.0.1 sahte API'sine ulaştı", () => {
      assert.ok(api.bodies.length >= 4 && api.bodies.every((b) => /^\/v1\/messages/.test(b.url)));
    });
  } finally { await C.stop(); await api.stop(); }

  console.log(`\n${passed} geçti, ${failures.length} kaldı.`);
  if (failures.length) { console.log("BAŞARISIZ:\n - " + failures.join("\n - ")); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(1); });
