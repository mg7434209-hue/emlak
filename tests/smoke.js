/**
 * İlan AI — uçtan uca duman testi:  npm test
 * Sunucuyu geçici veri klasörüyle başlatır, kritik akışları API üzerinden dener.
 * Bağımlılık yok (Node 18+ fetch). Hata varsa çıkış kodu 1.
 */
"use strict";
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const assert = require("assert");

const ROOT = path.join(__dirname, "..");
const PORT = 3900 + Math.floor(Math.random() * 90);
const BASE = `http://localhost:${PORT}/`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), "emlak-test-"));
const ADMIN_PASS = "test-admin-pass-1";

let passed = 0;
const failures = [];
async function t(name, fn) {
  try { await fn(); passed++; console.log("  ✓ " + name); }
  catch (e) { failures.push(name); console.log("  ✗ " + name + "\n      " + (e && e.message)); }
}
const call = async (p, opts = {}, headers = {}) => {
  const r = await fetch(BASE + p, Object.assign({ headers: Object.assign({ "Content-Type": "application/json" }, headers) }, opts));
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch (e) { /* html/text */ }
  return { s: r.status, j: json, text };
};
const post = (p, body, h) => call(p, { method: "POST", body: JSON.stringify(body) }, h);

async function waitReady() {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(BASE + "api/ai/status"); if (r.ok) return; } catch (e) { /* henüz değil */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("Sunucu açılmadı");
}

const daire = (over) => Object.assign({
  segment: "emlak", category: "satilik", kind: "daire", kindLabel: "Daire", city: "Antalya", district: "Manavgat",
  price: 4000000, m2: 120, rooms: "3+1", title: "Test Daire", desc: "açıklama", photos: [],
  seller: { name: "Test", type: "sahibinden" }, details: {},
}, over || {});

(async () => {
  const srv = spawn("node", ["server.js"], {
    cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), DATA_DIR: DATA, ADMIN_PASS, FX_AUTO: "0", EIDS_ALLOW_MOCK_PUBLISH: "1", SMS_TEST_ECHO: "1", EIDS_MODE: "mock", AUCTION_EXT_MIN: "1", AUCTION_MIN_HOURS: "0.01", LISTINGS_PUBLISH_ENABLED: "true",
      // üye bazlı sınırlar küçültülür (yalnız test): işletme 5/saat, galeri ilan hakkı 2, IP tavanı 10
      EMLAK_TEST_LIMITS: JSON.stringify({ postsPerHour: { emlak_isletmesi: 5 }, activeListings: { galeri: 2 }, postsPerHourIp: 10 }) }),
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  srv.stdout.on("data", (d) => { log += d; }); srv.stderr.on("data", (d) => { log += d; });
  const done = (code) => { try { srv.kill(); } catch (e) { /* kapalı */ } try { fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch (e) { /* temizlik */ } process.exit(code); };
  try { await waitReady(); } catch (e) { console.log(log); done(1); return; }
  console.log(`İlan AI duman testi (port ${PORT})`);

  await t("sayfalar açılıyor (200)", async () => {
    for (const p of ["", "ilanlar.html", "ilan-ver.html", "kvkk.html", "kullanim-kosullari.html", "cerez-politikasi.html", "giris.html"]) {
      const r = await call(p); assert.strictEqual(r.s, 200, p + " → " + r.s);
    }
  });
  await t("sitemap yasal sayfaları içeriyor", async () => {
    const r = await call("sitemap.xml"); assert.ok(r.text.includes("kvkk.html") && r.text.includes("kullanim-kosullari.html"));
  });
  await t("hassas dosyalar kapalı (404)", async () => {
    for (const p of ["server.js", "package.json", ".git/config", "data/session.key", "CLAUDE.md", "tests/smoke.js", "node_modules/.package-lock.json", "eids/client.js", "eids/service.js", "tests/eids.test.js", "data/eids-audit.jsonl", "data/eids-jobs.json", "eids/identity.js", "eids/arac.js", "sms/index.js", "tools/eids-migrate.js", "docs/eids-sozlesme.md"]) {
      const r = await call(p); assert.strictEqual(r.s, 404, p + " → " + r.s);
    }
  });
  await t("yönetici şifresi: yanlış 401, doğru 200; depoda varsayılan şifre yok", async () => {
    assert.strictEqual((await post("api/login", { pass: "emlak2026" })).s, 401);
    assert.strictEqual((await post("api/login", { pass: "yanlis" })).s, 401);
    assert.strictEqual((await post("api/login", { pass: ADMIN_PASS })).s, 200);
  });

  const stamp = Date.now();
  let mkN = 0;   // kayıt hız sınırı IP başına: her test üyesi ayrı IP'den gelir
  const mk = async (tag) => (await post("api/auth/register", { name: "Üye " + tag, email: `${tag}${stamp}@ex.com`, phone: "05321112233", password: "Sifre12345!", consent: true }, { "X-Forwarded-For": "7.7.7." + (++mkN) })).j;
  await t("kayıt: onay olmadan 400, onayla 200 ve onay kaydı", async () => {
    assert.strictEqual((await post("api/auth/register", { name: "Onaysız", email: `x${stamp}@ex.com`, phone: "05321112233", password: "Sifre12345!" })).s, 400);
    const u = await mk("kayit");
    assert.ok(u.token);
    const users = JSON.parse(fs.readFileSync(path.join(DATA, "users.json"), "utf8"));
    assert.ok(users.some((x) => x.consent && x.consent.v), "onay kaydı yok");
  });

  const A = await mk("alici"), S = await mk("satici"), O = await mk("diger");
  const hS = { "X-User-Token": S.token }, hA = { "X-User-Token": A.token }, hO = { "X-User-Token": O.token };
  const adm = (await post("api/login", { pass: ADMIN_PASS })).j.token;
  const hAdm = { "X-Admin-Token": adm };
  let id1;
  // ── EİDS yardımcıları (mock): telefon OTP → e-Devlet (mock dönüş) → kullanıcı kodu; ilan EİDS olumlu yanıtıyla yayına girer
  const raw = (p, opts) => fetch(BASE + p, Object.assign({ redirect: "manual" }, opts || {}));
  async function kimlik(h, base) {
    const P = (p, b) => fetch((base || BASE) + p, { method: "POST", headers: Object.assign({ "Content-Type": "application/json" }, h), body: JSON.stringify(b || {}) });
    const me = await (await fetch((base || BASE) + "api/auth/me", { headers: h })).json();
    if (!(me.user || me).phoneVerified) {
      const o = await (await P("api/my/phone/otp")).json(); assert.ok(o.devCode, "test kodu dönmedi: " + JSON.stringify(o));
      assert.strictEqual((await P("api/my/phone/verify", { code: o.devCode })).status, 200);
    }
    const st = await P("api/eids/start"); const sj = await st.json(); assert.ok(sj.ok && /^\/eids\/callback\?/.test(sj.url), JSON.stringify(sj));
    const ck = String(st.headers.get("set-cookie") || "").split(";")[0];
    const cb = await fetch((base || BASE) + sj.url.slice(1), { redirect: "manual", headers: { Cookie: ck } });
    assert.strictEqual(cb.status, 302); assert.strictEqual(cb.headers.get("location"), "/hesabim?eids=ok");
    return { cookie: ck, url: sj.url };
  }
  const adminListing = async (id) => (await call("api/admin/listings", null, hAdm)).j.listings.find((x) => x.id === id);
  async function yayinla(id, h) {       // eski "approve"un karşılığı: sahibin EİDS kimliği + olumlu yetki yanıtı
    const me = await call("api/auth/me", null, h);
    if (!((me.j.user || me.j).eids || {}).verified) await kimlik(h);
    let l = await adminListing(id);
    if (l.status !== "active" && !(l.eidsCheck && l.eidsCheck.state === "EIDS_BEKLIYOR")) await post("api/my/action", { id, action: "eids-submit" }, h);
    for (let i = 0; i < 50 && l.status !== "active"; i++) { await new Promise((r) => setTimeout(r, 60)); l = await adminListing(id); }
    assert.strictEqual(l.status, "active", "ilan yayına girmedi: " + JSON.stringify(l.eidsCheck));
    return l;
  }

  await t("TAŞINMAZ NO ZORUNLU: yoksa 400, kısa/harfli 400", async () => {
    assert.strictEqual((await post("api/listings", daire(), hS)).s, 400);
    assert.strictEqual((await post("api/listings", daire({ details: { tasinmazNo: "123" } }), hS)).s, 400);
    assert.strictEqual((await post("api/listings", daire({ details: { tasinmazNo: "abcdefgh" } }), hS)).s, 400);
  });
  await t("geçerli numara (noktalı yazım dahil) kabul, yalnız rakam saklanır", async () => {
    const r = await post("api/listings", daire({ details: { tasinmazNo: "103.555.719" } }), hS);
    assert.strictEqual(r.s, 200, JSON.stringify(r.j)); id1 = r.j.id;
    const mine = (await call("api/my/listings", {}, hS)).j.listings.find((l) => l.id === id1);
    assert.strictEqual(mine.details.tasinmazNo, "103555719");
  });
  await t("aynı üye aynı numarayla ikinci ilan veremez (409)", async () => {
    assert.strictEqual((await post("api/listings", daire({ details: { tasinmazNo: "103555719" } }), hS)).s, 409);
  });
  await t("başka üye aynı numarayı kullanırsa ilan alınır ama yönetici uyarısı işaretlenir", async () => {
    const r = await post("api/listings", daire({ details: { tasinmazNo: "103555719" } }), hO);
    assert.strictEqual(r.s, 200);
    const all = (await call("api/admin/listings", {}, hAdm)).j.listings;
    assert.ok((all.find((l) => l.id === r.j.id).dupOf || []).includes(id1), "dupOf yok");
  });
  await t("emlak ofisi yetki belgesi olmadan 400; araç ilanında taşınmaz no istenmez", async () => {
    assert.strictEqual((await post("api/listings", daire({ seller: { name: "Ofis", type: "ofis" }, details: { tasinmazNo: "209111332" } }), hO)).s, 400);
    const car = { segment: "vasita", category: "satilik", kind: "otomobil", kindLabel: "Otomobil", city: "Antalya", district: "Muratpaşa",
      price: 1000000, brand: "Toyota", model: "Corolla", year: 2019, km: 80000, fuel: "Benzin", gear: "Otomatik", title: "Corolla", photos: [] };
    const hO2 = (k) => Object.assign({}, hO, { "X-Forwarded-For": "6.6.5." + k });   // IP tavanı (testte 10) yerel adreste dolmasın
    const noPlate = await post("api/listings", car, hO2(1));
    assert.strictEqual(noPlate.s, 400, "plakasız araç ilanı kabul edildi"); assert.ok(/Plaka/.test(noPlate.j.error));
    assert.strictEqual((await post("api/listings", Object.assign({}, car, { details: { plaka: "abc" } }), hO2(2))).s, 400, "geçersiz plaka kabul edildi");
    assert.strictEqual((await post("api/listings", Object.assign({}, car, { details: { plaka: "07 ABC 123" } }), hO)).s, 200);
  });
  await t("SAYI SINIRLARI: eksi / aşırı fiyat, eksi m², eksi yaş ve km oluşturmada ve düzenlemede reddedilir; başlıktaki satır sonu tek boşluğa iner", async () => {
    const M = await mk("sayisinir"); let n = 0; const hM = () => ({ "X-User-Token": M.token, "X-Forwarded-For": "6.6.6." + (++n) });
    const base = () => daire({ details: { tasinmazNo: "20911" + String(Date.now()).slice(-4) } });
    for (const bad of [{ price: -5 }, { price: 1e15 }, { m2: -50 }, { age: -3 }]) {
      const r = await post("api/listings", Object.assign(base(), bad), hM());
      assert.strictEqual(r.s, 400, JSON.stringify(bad) + " kabul edildi");
    }
    const car = { segment: "vasita", category: "satilik", kind: "otomobil", kindLabel: "Otomobil", city: "Antalya", district: "Muratpaşa",
      price: 900000, brand: "Toyota", model: "Corolla", year: 2019, km: -1, title: "Corolla", photos: [], details: { plaka: "07 ABD 124" } };
    assert.strictEqual((await post("api/listings", car, hM())).s, 400, "eksi km kabul edildi");
    assert.strictEqual((await post("api/listings", Object.assign({}, car, { km: 10, year: 1800 }), hM())).s, 400, "1800 model kabul edildi");
    const ok = await post("api/listings", Object.assign(base(), { title: "Satır\n## Sahte   başlık" }), hM());
    assert.strictEqual(ok.s, 200, JSON.stringify(ok.j));
    const mine = (await call("api/my/listings", null, hM())).j.listings.find((x) => x.id === ok.j.id);
    assert.strictEqual(mine.title, "Satır ## Sahte başlık");
    for (const bad of [{ price: -100 }, { price: 0 }, { m2: -1 }]) {
      const r = await post("api/my/action", { id: ok.j.id, action: "edit", value: bad }, hM());
      assert.strictEqual(r.s, 400, "düzenlemede " + JSON.stringify(bad) + " kabul edildi");
    }
    assert.strictEqual((await call("api/my/listings", null, hM())).j.listings.find((x) => x.id === ok.j.id).price, mine.price, "reddedilen fiyat yazıldı");
  });
  await t("yayında taşınmaz no HERKESE MASKELİ; sahibine ve yöneticiye tam", async () => {
    assert.strictEqual((await post("api/admin/action", { id: id1, action: "approve" }, hAdm)).s, 403, "yönetici elle yayına alabildi");
    await yayinla(id1, hS);
    const pub = await call("api/listings");
    assert.ok(!pub.text.includes("103555719"), "tam numara herkese açık listede!");
    assert.ok(pub.text.includes("719"), "maskeli son hane yok");
    const page = await call("ilan.html?id=" + id1);
    assert.ok(!page.text.includes("103555719"), "tam numara ilan sayfasında!");
    assert.ok(!(await call("api/seller?u=" + S.user.uid)).text.includes("103555719"), "mağaza sayfasında sızdı");
    assert.ok((await call("api/my/listings", {}, hS)).text.includes("103555719"), "sahibe tam dönmeli");
    assert.ok((await call("api/admin/listings", {}, hAdm)).text.includes("103555719"), "yöneticiye tam dönmeli");
    assert.ok(!(await call("veri/ilanlar.json")).text.includes("103555719"));
    assert.ok(!(await call("llms-full.txt")).text.includes("103555719"));
  });
  await t("düzenlemede de numara zorunlu kalır (üye numarayı silemez)", async () => {
    const r = await post("api/my/action", { id: id1, action: "edit", value: { details: {} } }, hS);
    assert.strictEqual(r.s, 400);
  });

  let mid;
  await t("mesajlaşma: alıcı yazar, satıcı yanıtlar, alıcıya okunmamış düşer, telefon sızmaz", async () => {
    assert.strictEqual((await post("api/messages", { id: id1, message: "Merhaba, hâlâ satılık mı?" }, hA)).j.threaded, true);
    assert.strictEqual((await post("api/messages", { id: id1, message: "x" }, hS)).s, 400, "kendi ilanına mesaj");
    mid = (await call("api/my/messages", {}, hS)).j.messages[0].mid;
    assert.strictEqual((await post("api/my/reply", { mid, text: "Evet, yarın gösterebilirim." }, hS)).s, 200);
    assert.strictEqual((await call("api/auth/me", {}, hA)).j.unread, 1);
    const sent = (await call("api/my/messages", {}, hA)).j.sent;
    assert.ok(!JSON.stringify(sent).includes("05321112233") && !JSON.stringify(sent).includes("0532"));
    assert.strictEqual((await post("api/my/reply", { mid, text: "x" }, {})).s, 401);
    assert.strictEqual((await post("api/my/reply", { mid, text: "x" }, hO)).s, 403);
  });
  await t("şikayet: 3 farklı kişi → ilan incelemeye düşer; asılsız → geri yayına", async () => {
    const reason = "Dolandırıcılık şüphesi / kapora istiyor";
    let last;
    // Üye olmayan üç "farklı adres" ilanı yayından DÜŞÜREMEZ (eskiden sahte adresle herhangi bir ilan kaldırılabiliyordu)
    for (const ip of ["1.1.1.1", "2.2.2.2", "3.3.3.3", "4.4.4.4"]) last = await post("api/report", { id: id1, reason }, { "X-Forwarded-For": ip });
    assert.strictEqual(last.s, 200); assert.ok(!last.j.hidden, "üye olmayan şikayetler ilanı gizledi");
    assert.ok((await call("api/listings")).text.includes(id1), "üye olmayan şikayetlerle ilan yayından düştü");
    // Telefonu doğrulanMAMIŞ üyeler de saymaz; doğrulanmış üç farklı üye sayar. Sahibi kendi ilanını şikayet edemez.
    assert.strictEqual((await post("api/report", { id: id1, reason }, hS)).s, 400, "sahibi kendi ilanını şikayet etti");
    const rm = [];
    for (let i = 0; i < 3; i++) { const m = await mk("sikayet" + i); rm.push({ "X-User-Token": m.token, "X-Forwarded-For": "7.7.7." + i }); }
    for (const h of rm) last = await post("api/report", { id: id1, reason }, h);
    assert.ok(!last.j.hidden, "telefonu doğrulanmamış üyelerin şikayeti ilanı gizledi");
    for (const h of rm) { const o = await post("api/my/phone/otp", {}, h); assert.strictEqual((await post("api/my/phone/verify", { code: o.j.devCode }, h)).s, 200); }
    const again = await post("api/report", { id: id1, reason }, rm[0]);
    assert.strictEqual(again.j.duplicate, true, "aynı üyenin ikinci şikayeti ayrı sayıldı");
    // doğrulanmış üç üyenin açık şikayeti var: yeni bir doğrulanmış üyenin şikayetiyle eşik denetlenir
    const m4 = await mk("sikayet4"); const h4 = { "X-User-Token": m4.token, "X-Forwarded-For": "7.7.7.9" };
    { const o = await post("api/my/phone/otp", {}, h4); await post("api/my/phone/verify", { code: o.j.devCode }, h4); }
    last = await post("api/report", { id: id1, reason }, h4);
    assert.strictEqual(last.j.hidden, true);
    assert.ok(!(await call("api/listings")).text.includes(id1), "şikayetli ilan hâlâ yayında");
    const reps = (await call("api/admin/reports", {}, hAdm)).j.reports;
    assert.ok(reps.length >= 3 && !reps.some((r) => r.who), "şikayet eden kimliği sızdı");
    assert.strictEqual((await call("api/admin/reports")).s, 401);
    for (const r of reps) await post("api/admin/report", { rid: r.rid, action: "dismiss" }, hAdm);
    assert.ok((await call("api/listings")).text.includes(id1), "asılsız sonrası geri gelmedi");
  });
  await t("İHALE: teminat şart, adım/uzatma kuralları, kendi ihalene teklif yok, maskeli isim", async () => {
    const soon = (m) => new Date(Date.now() + m * 60000).toISOString();
    const base = { declare: true, marketValue: 1250000, vatPct: "0", deedPct: "2", commissionPct: "2", listingId: id1, startPrice: 1000000, minStep: 10000, depositPct: 5, startsAt: soon(0), endsAt: soon(0.8) };
    assert.strictEqual((await post("api/auction/create", base, hA)).s, 403, "başkasının ilanı");
    assert.strictEqual((await post("api/auction/create", Object.assign({}, base, { declare: false }), hS)).s, 400, "beyan şart");
    assert.strictEqual((await post("api/auction/create", Object.assign({}, base, { depositPct: 3 }), hS)).s, 400, "teminat %5 altı");
    assert.strictEqual((await post("api/auction/create", Object.assign({}, base, { depositPct: 11 }), hS)).s, 400, "teminat %10 üstü");
    assert.strictEqual((await post("api/auction/create", Object.assign({}, base, { marketValue: 0 }), hS)).s, 400, "gerçek değer şart");
    assert.strictEqual((await post("api/auction/create", Object.assign({}, base, { deedPct: "55" }), hS)).s, 400, "oran sınırı");
    const c = await post("api/auction/create", base, hS);
    assert.strictEqual(c.s, 200, JSON.stringify(c.j)); assert.ok(c.j.pending);
    const aid = c.j.aid;
    assert.strictEqual((await call("api/auction?id=" + aid)).s, 404, "onaysız ihale herkese açık");
    assert.strictEqual((await post("api/admin/auction", { aid, action: "approve" })).s, 401);
    assert.strictEqual((await post("api/admin/auction", { aid, action: "approve" }, hAdm)).s, 400, "belgesiz onay");
    const png = "data:image/png;base64," + Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]).toString("base64");
    assert.strictEqual((await post("api/auction/doc", { id: aid, key: "tapu", name: "x.png", data: png }, hA)).s, 403, "başkası belge yükleyemez");
    assert.strictEqual((await post("api/auction/doc", { id: aid, key: "tapu", name: "x.exe", data: "data:application/x-msdownload;base64,AAAA" }, hS)).s, 400, "türü yasak");
    assert.strictEqual((await post("api/auction/doc", { id: aid, key: "tapu", name: "x.png", data: "data:image/png;base64," + Buffer.from("MZ...").toString("base64") }, hS)).s, 400, "imza uyuşmuyor");
    for (const key of ["tapu", "takyidat", "icra"]) assert.strictEqual((await post("api/auction/doc", { id: aid, key, name: key + ".png", data: png }, hS)).s, 200);
    assert.strictEqual((await call("api/auction/doc?id=" + aid + "&key=tapu", {}, hA)).s, 403, "belgeyi başkası indirdi");
    assert.strictEqual((await call("api/auction/doc?id=" + aid + "&key=tapu", {}, hS)).s, 200);
    assert.strictEqual((await post("api/admin/auction", { aid, action: "approve" }, hAdm)).s, 400, "değer onayı olmadan yayın");
    const adminList = (await call("api/admin/auctions", {}, hAdm)).j.auctions.find((x) => x.aid === aid);
    assert.ok(adminList.comparables && Array.isArray(adminList.comparables.list), "yönetici emsal listesi yok");
    assert.strictEqual(adminList.declaredValue, 1250000);
    assert.strictEqual((await post("api/admin/auction", { aid, action: "set-value", value: 0 }, hAdm)).s, 400);
    assert.strictEqual((await post("api/admin/auction", { aid, action: "set-value", value: 1200000, ids: [], note: "emsal yok" }, hAdm)).s, 200);
    assert.strictEqual((await post("api/admin/auction", { aid, action: "approve" }, hAdm)).s, 200);
    assert.strictEqual((await post("api/auction/doc", { id: aid, key: "tapu", name: "x.png", data: png }, hS)).s, 400, "onaydan sonra belge değişmez");
    assert.strictEqual((await post("api/auction/bid", { id: aid, amount: 1000000 }, hA)).s, 403, "teminatsız teklif");
    const d = await post("api/auction/deposit", { id: aid }, hA);
    assert.strictEqual(d.j.deposit.amount, 50000);
    assert.strictEqual((await post("api/auction/bid", { id: aid, amount: 1000000 }, hA)).s, 403, "teminat onaysız");
    await post("api/admin/auction", { aid, action: "deposit-paid", uid: JSON.parse(fs.readFileSync(path.join(DATA, "users.json"), "utf8")).find((x) => x.email.startsWith("alici")).uid }, hAdm);
    assert.strictEqual((await post("api/auction/bid", { id: aid, amount: 900000 }, hA)).s, 400, "başlangıç altı");
    const b1 = await post("api/auction/bid", { id: aid, amount: 1000000 }, hA);
    assert.strictEqual(b1.s, 200, JSON.stringify(b1.j));
    assert.ok(b1.j.extended, "bitişe 1 dk kala gelen teklif süreyi uzatmadı");
    assert.strictEqual((await post("api/auction/bid", { id: aid, amount: 1010000 }, hA)).s, 400, "önde olan kendini artıramaz");
    assert.strictEqual((await post("api/auction/bid", { id: aid, amount: 1010000 }, hS)).s, 400, "satıcı kendi ihalesine teklif veremez");
    const det = (await call("api/auction?id=" + aid, {}, hA)).j;
    assert.strictEqual(det.current, 1000000); assert.strictEqual(det.nextMin, 1010000);
    assert.ok(det.bids[0].who.includes("***") && !det.bids[0].who.toLowerCase().includes("alici"), "teklif veren maskeli değil");
    assert.ok(!JSON.stringify(det).includes("deposits") && !JSON.stringify(det).includes("ownerId"), "iç alan sızdı");
    assert.ok(!det.docs, "belgeler başkasına görünüyor");
    assert.strictEqual(det.docsVerified, true);
    assert.strictEqual(det.marketValue, 1200000); assert.strictEqual(det.valueVerified, true); assert.strictEqual(det.deedPct, 2); assert.strictEqual(det.commissionPct, 2);
    assert.ok((await call("api/auction/doc?id=" + aid + "&key=tapu", {}, { "X-Admin-Token": adm })).s === 200, "yönetici belgeyi göremiyor");
  });
  await t("SATICI GİZLİLİĞİ: ad/telefon gizlenir, e-posta ve fotoğraf yalnız seçilirse görünür; sahibi hepsini görür", async () => {
    const find = async () => (await call("api/listings")).j.listings.find((l) => l.id === id1);
    let l = await find();
    assert.ok(l.phone, "başlangıçta telefon açık olmalı"); assert.strictEqual(l.contact.phone, true); assert.strictEqual(l.contact.email, "");
    const u = await post("api/auth/update", { alias: "Gizli Satıcı", privacy: { hideName: true, hidePhone: true, showEmail: false, showAvatar: false } }, hS);
    assert.strictEqual(u.s, 200, JSON.stringify(u.j));
    l = await find();
    assert.strictEqual(l.seller.name, "Gizli Satıcı"); assert.ok(!l.phone, "telefon sızdı"); assert.strictEqual(l.contact.phone, false); assert.strictEqual(l.contact.email, "");
    assert.ok(!(await call("api/listings")).text.includes("05321112233") && !(await call("api/listings")).text.includes("Üye satici"), "ad/telefon herkese açık yanıtta");
    const sel = (await call("api/seller?u=" + l.ownerId)).j.seller;
    assert.strictEqual(sel.name, "Gizli Satıcı"); assert.strictEqual(sel.phone, null); assert.strictEqual(sel.email, "");
    // sunucunun bastığı mağaza sayfası (Google'ın gördüğü) da takma adı yazmalı; eskiden gerçek adı başlıkta ve şemada sızdırıyordu
    const shop = await call("magaza.html?u=" + l.ownerId);
    assert.ok(!shop.text.includes("Üye satici") && shop.text.includes('<h1 id="shopName">Gizli Satıcı</h1>'), "mağaza sayfasında gerçek ad");
    const mine = (await call("api/my/listings", {}, hS)).j.listings.find((x) => x.id === id1);
    assert.ok(mine.phone, "sahibi kendi telefonunu görmeli");
    assert.strictEqual((await post("api/auth/avatar", { data: "data:image/png;base64," + Buffer.from("x".repeat(400 * 1024)).toString("base64") }, hS)).s, 413, "büyük avatar");
    const png = "data:image/png;base64," + Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]).toString("base64");
    const av = await post("api/auth/avatar", { data: png }, hS);
    assert.strictEqual(av.s, 200); assert.ok(/^a\//.test(av.j.user.avatar));
    l = await find(); assert.ok(!l.seller.avatar, "fotoğraf seçilmeden görünmemeli");
    await post("api/auth/update", { privacy: { hideName: true, hidePhone: true, showEmail: true, showAvatar: true } }, hS);
    l = await find();
    assert.ok(/^a\//.test(l.seller.avatar)); assert.ok(l.contact.email.includes("@"));
    assert.strictEqual((await call(l.seller.avatar)).s, 200, "avatar dosyası açılmıyor");
    assert.strictEqual((await call("a/..%2Fusers.json")).s, 404, "avatar rotasından kaçış");
  });
  await t("EİDS kimlik: telefon doğrulanmadan e-Devlet başlatılamaz; OTP yanlış kod reddedilir; tüzelde VKN şart; dönüşte kullanıcı kodu kaydedilir, ad/soyad ve kod API'de görünmez", async () => {
    const E = await mk("eidsuye"); const hE = { "X-User-Token": E.token, "X-Forwarded-For": "9.9.9.1" };
    let st = await post("api/eids/start", {}, hE); assert.strictEqual(st.s, 400); assert.strictEqual(st.j.need, "phone");
    const o = await post("api/my/phone/otp", {}, hE); assert.strictEqual(o.s, 200); assert.ok(/^\d{6}$/.test(o.j.devCode));
    const wrong = o.j.devCode === "000000" ? "111111" : "000000";
    assert.strictEqual((await post("api/my/phone/verify", { code: wrong }, hE)).s, 400);
    const v = await post("api/my/phone/verify", { code: o.j.devCode }, hE); assert.strictEqual(v.s, 200); assert.strictEqual(v.j.user.phoneVerified, true);
    assert.strictEqual((await post("api/my/phone/verify", { code: o.j.devCode }, hE)).s, 400, "kod ikinci kez kullanıldı");
    assert.strictEqual((await post("api/auth/update", { accountKind: "tuzel" }, hE)).s, 400, "VKN'siz tüzel hesap");
    assert.strictEqual((await post("api/auth/update", { accountKind: "tuzel", vergiNo: "1234567890" }, hE)).s, 200);
    const k = await kimlik(hE);
    const me = (await call("api/auth/me", null, hE)).j; const u = me.user || me;
    assert.ok(u.eids.verified && u.eids.at); assert.strictEqual(u.accountKind, "tuzel"); assert.strictEqual(u.vknMasked, "•••••••890");
    assert.ok(!JSON.stringify(me).includes("1234567890") && !/kullaniciKodu|eidsKullanici/i.test(JSON.stringify(me)), "VKN/kullanıcı kodu API'de");
    const rec = JSON.parse(fs.readFileSync(path.join(DATA, "users.json"), "utf8")).find((x) => x.uid === u.uid);
    assert.ok(/^[0-9a-f-]{36}$/.test(rec.eidsKullaniciKodu)); assert.ok(!("ad" in rec) && !("soyad" in rec) && !/tckn|tcKimlik/i.test(JSON.stringify(rec)));
    // state tek kullanımlık: aynı çerezle ikinci dönüş oturum bulamaz
    const again = await raw(k.url.slice(1), { headers: { Cookie: k.cookie } });
    assert.strictEqual(again.headers.get("location"), "/hesabim?eids=hata&kod=OTURUM");
    // telefon değişince doğrulamalar düşer
    const ch = await post("api/auth/update", { phone: "05329998877" }, hE);
    assert.ok(!ch.j.user.phoneVerified && !ch.j.user.eids.verified, "telefon değişti ama doğrulama kaldı");
    const hes = await raw("hesabim?eids=ok"); assert.strictEqual(hes.status, 302); assert.strictEqual(hes.headers.get("location"), "/hesap.html?eids=ok");
  });
  await t("EİDS kimlik hataları: TB kodu dönüş adresine taşınır (TB-0002), durum başarısızsa DURUM; denetim kaydında yetkiKodu yok", async () => {
    const E = await mk("eidshata"); const hE = { "X-User-Token": E.token, "X-Forwarded-For": "9.9.9.2" };
    const o = await post("api/my/phone/otp", {}, hE); await post("api/my/phone/verify", { code: o.j.devCode }, hE);
    const go = async (qs) => { const st = await fetch(BASE + "api/eids/start", { method: "POST", headers: Object.assign({ "Content-Type": "application/json" }, hE), body: "{}" }); const ck = String(st.headers.get("set-cookie")).split(";")[0];
      assert.ok(/HttpOnly/i.test(st.headers.get("set-cookie")) && /SameSite=Lax/i.test(st.headers.get("set-cookie")) && /Max-Age=600/.test(st.headers.get("set-cookie")));
      return (await raw("eids/callback?" + qs, { headers: { Cookie: ck } })).headers.get("location"); };
    assert.strictEqual(await go("durum=Basarili&yetkiKodu=TB0002-gizli-kod-987654"), "/hesabim?eids=hata&kod=TB-0002");
    assert.strictEqual(await go("durum=Basarisiz&yetkiKodu=abc123"), "/hesabim?eids=hata&kod=DURUM");
    assert.strictEqual(await go("durum=Basarili&yetkiKodu=HTTP401-x"), "/hesabim?eids=hata&kod=HTTP-401");
    const u = (await call("api/auth/me", null, hE)).j; assert.ok(!(u.user || u).eids.verified);
    const log = fs.readFileSync(path.join(DATA, "eids-audit.jsonl"), "utf8");
    assert.ok(log.includes('"type":"kimlik"') && log.includes("TB-0002") && !log.includes("gizli-kod"), "denetim kaydı eksik ya da yetkiKodu sızdı");
  });
  await t("YAYIN KURALI: ilan yalnız EİDS olumlu yanıtıyla yayına girer; konum EİDS'den yazılır ve kilitlenir; rozet herkese görünür; red/yetki düştü/süre dolumu yayından kaldırır; yenileme yeni sorgudur", async () => {
    const Y = await mk("yayinci"); const hY = { "X-User-Token": Y.token, "X-Forwarded-For": "9.9.9.3" };
    const mkL = async (no, over) => (await post("api/listings", daire(Object.assign({ title: "Yayın Kuralı " + no, city: "İzmir", district: "Konak", details: { tasinmazNo: no } }, over || {})), hY)).j;
    const a = await mkL("4455667788");
    assert.strictEqual(a.status, "pending"); assert.strictEqual(a.eids.state, "KULLANICI_KODU_GEREKLI", "kimliksiz üyenin ilanı sorguya girdi");
    assert.strictEqual((await post("api/my/action", { id: a.id, action: "eids-submit" }, hY)).j.need, "eids");
    await kimlik(hY);                                   // doğrulama gelince bekleyen ilan kendiliğinden sorgulanır
    let l = await yayinla(a.id, hY);
    assert.deepStrictEqual([l.city, l.district], ["Antalya", "Manavgat"], "EİDS konumu ilana yazılmadı");
    assert.deepStrictEqual(l.eidsLock, ["city", "district", "locality", "details.adaNo", "details.parselNo"]);
    assert.ok(l.publishUntil && Date.parse(l.publishUntil) <= Date.now() + 90 * 86400000 + 5000);
    const pubL = (await call("api/listings")).j.listings.find((x) => x.id === a.id);
    assert.strictEqual(pubL.eidsVerified, true); assert.ok(pubL.publishUntil && !("eidsCheck" in pubL) && !("eidsLock" in pubL));
    // kilitli alan düzenlemeyle değişmez; ilan yayında kalır
    const ed = await post("api/my/action", { id: a.id, action: "edit", value: { city: "İzmir", district: "Konak", title: "Yeni başlık", details: { tasinmazNo: "4455667788", adaNo: "999" } } }, hY);
    assert.strictEqual(ed.s, 200, JSON.stringify(ed.j)); l = await adminListing(a.id);
    assert.deepStrictEqual([l.city, l.district, l.details.adaNo, l.title, l.status], ["Antalya", "Manavgat", "1453", "Yeni başlık", "active"]);
    // taşınmaz no değişirse yayından çekilir ve yeni sorgu açılır (mock: 9990004 = ERR-004 → red)
    await post("api/my/action", { id: a.id, action: "edit", value: { details: { tasinmazNo: "9990004" } } }, hY);
    for (let i = 0; i < 40 && (l = await adminListing(a.id)).eidsCheck.state !== "REDDEDILDI"; i++) await new Promise((r) => setTimeout(r, 50));
    assert.deepStrictEqual([l.status, l.eidsCheck.state], ["rejected", "REDDEDILDI"]); assert.ok(/ERR-004/.test(l.eidsCheck.message) && /malik/i.test(l.eidsCheck.message));
    assert.ok(!(await call("api/listings")).text.includes(a.id), "reddedilen ilan yayında");
    // yetki düştü: yönetici ilan no / taşınmaz no ile bulur, tek tıkla kaldırır
    const b = await mkL("5566778899"); await yayinla(b.id, hY);
    assert.strictEqual((await call("api/admin/eids/find?q=5566778899")).s, 401);
    const f = (await call("api/admin/eids/find?q=5566778899", null, hAdm)).j.listings; assert.ok(f.length === 1 && f[0].id === b.id && f[0].eidsState === "ONAYLI");
    assert.strictEqual((await call("api/admin/eids/find?q=" + b.id.toLowerCase(), null, hAdm)).j.listings[0].id, b.id);
    assert.strictEqual((await post("api/admin/eids/revoke", { id: b.id, note: "Bakanlık iptal e-postası" }, hAdm)).s, 200);
    l = await adminListing(b.id); assert.deepStrictEqual([l.status, l.eidsCheck.state], ["rejected", "YETKI_DUSTU"]);
    assert.ok(!(await call("api/listings")).text.includes(b.id));
    // yenileme = yeni sorgu → yeniden yayın
    assert.strictEqual((await post("api/my/action", { id: b.id, action: "eids-submit" }, hY)).j.state, "EIDS_BEKLIYOR");
    l = await yayinla(b.id, hY); assert.strictEqual(l.eidsCheck.state, "ONAYLI");
    // "diğer" kategorisi: yayın kapalı, sorgu açılmaz
    const d = await post("api/listings", { segment: "diger", category: "satilik", kind: "ikinciel", kindLabel: "İkinci El", city: "Antalya", district: "Manavgat", price: 500, title: "Diğer ilan", photos: [] }, hY);
    assert.strictEqual(d.s, 200, JSON.stringify(d.j)); assert.strictEqual(d.j.eids, null);
    assert.strictEqual((await post("api/my/action", { id: d.j.id, action: "eids-submit" }, hY)).s, 400);
    // araç: plaka ile sorgu, marka/model/yıl EİDS'den yazılır ve kilitlenir; plaka herkese maskeli
    const car = await post("api/listings", { segment: "vasita", category: "satilik", kind: "otomobil", kindLabel: "Otomobil", city: "Antalya", district: "Muratpaşa", price: 900000, brand: "Fiat", model: "Egea", year: 2018, km: 90000, fuel: "Benzin", gear: "Manuel", title: "Araç EİDS", photos: [], details: { plaka: "07 abc 123" } }, hY);
    l = await yayinla(car.j.id, hY);
    assert.deepStrictEqual(l.eidsLock, ["brand", "model", "year"]); assert.deepStrictEqual([l.brand, l.model, l.year], ["Mock Marka", "Mock Model", 2020]);
    const pc = (await call("api/listings")).j.listings.find((x) => x.id === car.j.id);
    assert.ok(pc.eidsVerified); assert.ok(!/07\s?ABC\s?123/i.test(JSON.stringify(pc)), "tam plaka herkese açık");
    // SEO/AEO sızıntı + biçim: ilan sayfası (sunucuda basılan künye dahil), llms ve veri akışında TAM plaka yok; meta description 70–160; şemada sku
    const carPage = await call("ilan.html?id=" + car.j.id);
    for (const [ad, txt] of [["ilan sayfası", carPage.text], ["llms-full", (await call("llms-full.txt")).text], ["llms.txt", (await call("llms.txt")).text], ["veri akışı", (await call("veri/ilanlar.json")).text]]) {
      assert.ok(!/07\s?ABC\s?123/i.test(txt), "tam plaka " + ad + " içinde");
    }
    const md = (carPage.text.match(/<meta name="description" content="([^"]*)"/) || [])[1] || "";
    assert.ok(md.length >= 70 && md.length <= 160, "ilan meta description uzunluğu " + md.length + ": " + md);
    assert.ok(/"sku":"/.test(carPage.text) && /"@type":"Car"/.test(carPage.text), "Car şemasında sku yok");
    assert.ok(!/aggregateRating|"review"/.test(carPage.text), "uydurma puan/yorum şeması");
    const log = fs.readFileSync(path.join(DATA, "eids-audit.jsonl"), "utf8"); assert.ok(log.includes('"plaka":"07ABC123"') && log.includes('"api":"arac"'));
    // VİTRİN: üye talep eder, yönetim başlatır; bayraklar yalnız sunucuda türetilir; talep ve bitiş tarihleri herkese gitmez
    const vid = b.id, pubOf = async () => (await call("api/listings")).j.listings.find((x) => x.id === vid);
    assert.strictEqual((await post("api/my/action", { id: vid, action: "vitrin-request", value: { pkgs: ["yok"], weeks: 1 } }, hY)).s, 400);
    assert.strictEqual((await post("api/my/action", { id: vid, action: "vitrin-request", value: { pkgs: ["home"], weeks: 3 } }, hY)).s, 400, "listede olmayan süre kabul edildi");
    assert.strictEqual((await post("api/my/action", { id: a.id, action: "vitrin-request", value: { pkgs: ["home"], weeks: 1 } }, hY)).s, 400, "yayında olmayan ilan için talep alındı");
    assert.strictEqual((await post("api/my/action", { id: vid, action: "vitrin-request", value: { pkgs: ["home", "top"], weeks: 2 } }, hY)).s, 200);
    let pv = await pubOf(); assert.ok(!pv.featured && !pv.vitrinHome && !("vitrinReq" in pv), "talep tek başına vitrine çıkardı ya da herkese sızdı");
    assert.deepStrictEqual((await adminListing(vid)).vitrinReq.pkgs, ["home", "top"]);
    assert.strictEqual((await post("api/my/action", { id: vid, action: "edit", value: { featured: true, vitrinHome: true, vitrinTop: true, vitrin: { home: "2099-01-01T00:00:00Z" } } }, hY)).s, 200);
    pv = await pubOf(); assert.ok(!pv.featured && !pv.vitrinHome && !pv.vitrinTop, "üye düzenlemeyle kendini vitrine çıkardı");
    assert.strictEqual((await post("api/admin/action", { id: vid, action: "vitrin", value: { pkgs: ["home"], weeks: 1 } })).s, 401);
    assert.strictEqual((await post("api/admin/action", { id: vid, action: "vitrin", value: { pkgs: ["home"], weeks: 1 } }, hAdm)).s, 200);
    pv = await pubOf(); assert.deepStrictEqual([pv.featured, pv.vitrinHome, pv.vitrinTop], [true, true, false]); assert.ok(!("vitrin" in pv) && !("vitrinReq" in pv));
    l = await adminListing(vid); assert.ok(!l.vitrinReq && Date.parse(l.vitrin.home) > Date.now() + 6 * 86400000 && Date.parse(l.vitrin.home) < Date.now() + 8 * 86400000);
    assert.ok((await call("api/my/notifications", null, hY)).text.includes("vitrinde"), "vitrin bildirimi gitmedi");
    const feed1 = ((await call("")).text.split('id="homeFeed">')[1] || "").match(/ilan\.html\?id=([A-Z0-9]+)/);
    assert.strictEqual(feed1 && feed1[1], vid, "Ana Sayfa Vitrini ilanı akışın başında değil");
    assert.strictEqual((await post("api/admin/action", { id: vid, action: "vitrin", value: { clear: true } }, hAdm)).s, 200);
    pv = await pubOf(); assert.ok(!pv.featured && !pv.vitrinHome);
  });
  await t("EİDS yönetici kartı: mod, health ve bağlantı testi mock'ta canlıya gitmez; uçlar yetkisize kapalı", async () => {
    for (const p of ["api/admin/eids/health", "api/admin/eids/conntest", "api/admin/eids/revoke"]) assert.strictEqual((await post(p, {})).s, 401, p);
    const st = (await call("api/admin/eids/status", null, hAdm)).j;
    assert.deepStrictEqual(st.modes, { tasinmaz: "mock", arac: "mock", kimlik: "mock", sms: "mock" }); assert.strictEqual(st.gsmFormat, 10); assert.strictEqual(st.publishEnabled, true);
    const h = (await post("api/admin/eids/health", {}, hAdm)).j; assert.ok(h.mode === "mock" && h.ok && /MOCK/.test(h.note));
    const c = (await post("api/admin/eids/conntest", {}, hAdm)).j; assert.ok(c.mode === "mock" && c.result === "ok" && /MOCK/.test(c.label));
  });
  await t("EİDS dönüş adresi /eids/callback: yol sabit; yetkiKodu yoksa/bozuksa 400, POST 405; oturum (state çerezi) yoksa kimlik çağrısı yapılmaz, OTURUM hatasıyla Hesabım'a döner", async () => {
    const r1 = await raw("eids/callback?yetkiKodu=test-kod-123456789&durum=Basarili");
    assert.strictEqual(r1.status, 302); assert.strictEqual(r1.headers.get("location"), "/hesabim?eids=hata&kod=OTURUM");
    assert.strictEqual((await raw("eids/callback/?yetkiKodu=abc&durum=Basarili")).status, 302, "sondaki / ile de çalışmalı");
    assert.strictEqual((await raw("eids/callback?yetkiKodu=abc&durum=Basarili", { headers: { Cookie: "eids_state=" + "a".repeat(64) } })).headers.get("location"), "/hesabim?eids=hata&kod=OTURUM", "uydurma state kabul edildi");
    for (const q of ["eids/callback", "eids/callback?durum=ok", "eids/callback?yetkiKodu=", "eids/callback?yetkiKodu=%3Cscript%3E"]) {
      const r = await call(q); assert.strictEqual(r.s, 400, q); assert.ok(r.text.includes("Geçersiz istek"));
    }
    assert.strictEqual((await call("eids/callback?yetkiKodu=abc", { method: "POST" })).s, 405);
    assert.ok(!log.includes("test-kod-123456789"), "yetki kodu günlüğe açık yazıldı");
  });
  await t("YAYIN KİLİDİ (LISTINGS_PUBLISH_ENABLED=false): yönetici dahil ilan Onay Bekliyor'a düşer, Yayınla 403, public yalnız yayındakini gösterir, ilan silinmez", async () => {
    const port2 = PORT + 100, data2 = fs.mkdtempSync(path.join(os.tmpdir(), "emlak-lock-"));
    const env2 = Object.assign({}, process.env, { PORT: String(port2), DATA_DIR: data2, ADMIN_PASS, FX_AUTO: "0" });
    // Anahtar "true" olsa bile EİDS mock moddayken (sahte onay) yayın KİLİTLİ kalmalı; ENV hiç yokken de kilitlidir.
    env2.LISTINGS_PUBLISH_ENABLED = "true"; delete env2.EIDS_ALLOW_MOCK_PUBLISH; delete env2.EIDS_MODE;
    // Günlük iş: publish_until geçmiş yayındaki ilan açılışta yayından kalkar (silinmez)
    const eski = daire({ id: "EAESKI0001", title: "Süresi dolmuş ilan", status: "active", date: new Date().toISOString(), ownerId: "U-yok", details: { tasinmazNo: "7788990011" },
      publishUntil: new Date(Date.now() - 86400000).toISOString(), eidsCheck: { state: "ONAYLI", publishUntil: new Date(Date.now() - 86400000).toISOString() } });
    fs.writeFileSync(path.join(data2, "listings.json"), JSON.stringify([eski]));
    const srv2 = spawn("node", ["server.js"], { cwd: ROOT, env: env2, stdio: "ignore" });
    try {
      const B2 = `http://localhost:${port2}/`;
      for (let i = 0; i < 60; i++) { try { if ((await fetch(B2 + "api/ai/status")).ok) break; } catch (e) { /* bekle */ } await new Promise((r) => setTimeout(r, 250)); }
      const c2 = async (p, body, h) => { const r = await fetch(B2 + p, { method: body ? "POST" : "GET", headers: Object.assign({ "Content-Type": "application/json" }, h || {}), body: body ? JSON.stringify(body) : undefined }); let j = null, text = await r.text(); try { j = JSON.parse(text); } catch (e) { /* düz metin */ } return { s: r.status, j, text }; };
      const adm2 = (await c2("api/login", { pass: ADMIN_PASS })).j.token, hAd2 = { "X-Admin-Token": adm2 };
      const exp = (await c2("api/admin/listings", null, hAd2)).j.listings.find((x) => x.id === "EAESKI0001");
      assert.ok(exp, "süresi dolan ilan silinmiş"); assert.deepStrictEqual([exp.status, exp.eidsCheck.state], ["rejected", "SURESI_DOLDU"]);
      assert.ok(!(await c2("api/listings")).text.includes("EAESKI0001"), "süresi dolan ilan yayında");
      const made = await c2("api/listings", daire({ title: "Kilit Testi Dairesi", details: { tasinmazNo: "9900112233" } }), hAd2);
      assert.strictEqual(made.s, 200, JSON.stringify(made.j));
      assert.strictEqual(made.j.status, "pending", "yönetici ilanı doğrudan yayına girdi");
      const ap = await c2("api/admin/action", { id: made.j.id, action: "approve" }, hAd2);
      assert.strictEqual(ap.s, 403, "kilitliyken Yayınla 403 dönmeli"); assert.ok(ap.j.locked);
      const adminList = (await c2("api/admin/listings", null, hAd2)).j;
      assert.strictEqual(adminList.publishEnabled, false);
      assert.strictEqual((await c2("api/site/status")).j.publishEnabled, false, "kilitli sunucu durumu yanlış");
      const reg = await c2("api/auth/register", { name: "Galerici Deneme", email: "gal" + Date.now() + "@ex.com", phone: "05321112233", password: "Sifre12345!", consent: true, userType: "galeri", launchNotify: true });
      assert.strictEqual(reg.j.user.userType, "galeri");
      const bad = await c2("api/auth/register", { name: "Tip Deneme", email: "tip" + Date.now() + "@ex.com", phone: "05321112233", password: "Sifre12345!", consent: true, userType: "admin" });
      assert.strictEqual(bad.j.user.userType, "bireysel", "geçersiz hesap türü bireysel olmalı");
      assert.ok(JSON.parse(fs.readFileSync(path.join(data2, "users.json"), "utf8")).some((x) => x.userType === "galeri" && x.launchNotify && x.launchNotify.at), "bildirim izni kaydı yok");
      assert.ok(adminList.listings.some((l) => l.id === made.j.id && l.status === "pending"), "ilan silinmiş ya da durum değişmiş");
      assert.ok(!(await c2("api/listings")).text.includes(made.j.id), "bekleyen ilan public listede");
      assert.ok(!(await c2("sitemap.xml")).text.includes(made.j.id), "bekleyen ilan sitemap'te");
      assert.ok(!(await c2("veri/ilanlar.json")).text.includes(made.j.id), "bekleyen ilan feed'de");
      // yayında olmayan ilan: anonim 404 (başlık/fiyat sızmaz), yönetici 200
      assert.strictEqual((await c2("api/listing?id=" + made.j.id)).s, 404, "pending ilan anonime açık");
      assert.strictEqual((await c2("api/listing?id=" + made.j.id, null, hAd2)).s, 200, "yönetici pending ilanı görebilmeli");
      // kilitliyken ihale açılamaz
      const tokU = reg.j.token || (reg.j.user && reg.j.user.token);
      const au = await c2("api/auction/create", { listingId: made.j.id }, tokU ? { "X-User-Token": tokU } : {});
      assert.ok(au.s === 403 || au.s === 401, "kilitliyken ihale açma 403 olmalı, gelen: " + au.s);
      if (tokU) assert.strictEqual(au.s, 403);
      assert.strictEqual((await call("api/site/status")).j.publishEnabled, true, "kilit açık sunucu durumu yanlış");
      // kilit açık sunucuda (ana test sunucusu) aynı onay çalışır: bayrak gerçekten kilidi yönetiyor
      const made1 = await post("api/listings", daire({ title: "Kilit Açık Dairesi", details: { tasinmazNo: "9900112244" } }), hAdm);
      assert.strictEqual(made1.j.status, "pending", "kilit açıkken de yönetici ilanı doğrudan yayına girmemeli");
      const ap1 = await post("api/admin/action", { id: made1.j.id, action: "approve" }, hAdm);
      assert.strictEqual(ap1.s, 403, "kilit açıkken de yönetici elle yayına alamamalı"); assert.ok(ap1.j.eidsOnly);
      assert.strictEqual((await adminListing(made1.j.id)).status, "pending", "sahipsiz yönetici ilanı yayına girdi");
    } finally { try { srv2.kill(); } catch (e) { /* kapalı */ } try { fs.rmSync(data2, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch (e) { /* temizlik */ } }
  });
  await t("YEDEKTEN YÜKLEME: mevcut ilanlar önce backups/ klasörüne yedeklenir, sayı bildirilir", async () => {
    const cur = (await call("api/admin/listings", null, hAdm)).j.listings;
    assert.ok(cur.length > 0);
    const r = await post("api/admin/import", { listings: cur }, hAdm);
    assert.strictEqual(r.s, 200, JSON.stringify(r.j));
    assert.ok(r.j.backup && r.j.before === cur.length, "yedek adı/önceki sayı dönmedi");
    const f = path.join(DATA, "backups", r.j.backup);
    assert.ok(fs.existsSync(f), "yedek dosyası yazılmadı");
    assert.strictEqual(JSON.parse(fs.readFileSync(f, "utf8")).length, cur.length);
  });
  await t("EİDS (mock): yönetici uçları kilitli, varsayılan MOD mock, arka plan sorgusu ilanı yayına ALMAZ, bildirim sahibine gider, herkese açık çıktıda eidsCheck yok", async () => {
    const UIDK = "11111111-2222-4333-8444-555555555555";
    for (const p of ["api/admin/eids/status"]) assert.strictEqual((await call(p)).s, 401);
    assert.strictEqual((await post("api/admin/eids/test", { kullaniciKodu: UIDK, tasinmazId: 9990004 })).s, 401);
    const st = (await call("api/admin/eids/status", null, hAdm)).j;
    assert.strictEqual(st.mode, "mock", "varsayılan mod mock olmalı");
    const bad = await post("api/admin/eids/test", { kullaniciKodu: UIDK, tasinmazId: 9990004 }, hAdm);
    assert.strictEqual(bad.j.outcome, "REJECTED"); assert.strictEqual(bad.j.code, "ERR-004");
    assert.strictEqual((await post("api/admin/eids/test", { kullaniciKodu: UIDK, tasinmazId: 9990001 }, hAdm)).j.outcome, "OK");
    assert.strictEqual((await post("api/admin/eids/test", { kullaniciKodu: "x", tasinmazId: 5 }, hAdm)).s, 400);
    const mk = await post("api/listings", daire({ title: "EİDS Mock Dairesi", details: { tasinmazNo: "9990001" } }), hO);
    assert.strictEqual(mk.s, 200, JSON.stringify(mk.j));
    const sub = await post("api/admin/eids/submit", { id: mk.j.id, kullaniciKodu: UIDK }, hAdm);
    assert.strictEqual(sub.j.state, "EIDS_BEKLIYOR");
    let l = null;
    for (let i = 0; i < 40 && !(l && l.eidsCheck && l.eidsCheck.state === "ONAYLI"); i++) { await new Promise((r) => setTimeout(r, 100)); l = (await call("api/admin/listings", null, hAdm)).j.listings.find((x) => x.id === mk.j.id); }
    assert.strictEqual(l.eidsCheck.state, "ONAYLI", JSON.stringify(l.eidsCheck));
    assert.strictEqual(l.status, "active", "EİDS olumlu yanıtı ilanı yayına almadı");
    assert.ok(l.eidsCheck.publishUntil && l.publishUntil);
    const nt = (await call("api/my/notifications", null, hO)).j;
    assert.ok(nt.notifications.some((n) => n.type === "eids_onay") && nt.unread >= 1, "sahibe bildirim gitmedi");
    assert.strictEqual((await call("api/my/notifications")).s, 401);
    assert.ok(!(await call("api/listings")).text.includes("eidsCheck"), "eidsCheck herkese açık listede");
    assert.ok(!(await call("api/listing?id=" + mk.j.id)).text.includes("eidsCheck"));
    const st2 = (await call("api/admin/eids/status", null, hAdm)).j;
    assert.ok(st2.recent.length >= 2 && st2.recent[0].support.includes("tasinmazId"), "denetim/destek kaydı yok");
    assert.ok(!JSON.stringify(st2).includes(UIDK), "tam kullaniciKodu yönetici çıktısında");
  });
  await t("alan adı: ilanai.info → https://www.ilanai.info (yol ve sorgu korunur); www'de http → https", async () => {
    // fetch Host başlığını ezer; ham http isteği kullanılır
    const h = (p, headers) => new Promise((ok, no) => { const r = require("http").request({ host: "127.0.0.1", port: PORT, path: p, headers }, (res) => { res.resume(); ok({ s: res.statusCode, loc: res.headers.location }); }); r.on("error", no); r.end(); });
    const a = await h("/eids/callback?yetkiKodu=x&durum=Basarili", { Host: "ilanai.info" });
    assert.deepStrictEqual(a, { s: 301, loc: "https://www.ilanai.info/eids/callback?yetkiKodu=x&durum=Basarili" });
    assert.deepStrictEqual(await h("/ilanlar.html", { Host: "www.ilanai.info", "X-Forwarded-Proto": "http" }), { s: 301, loc: "https://www.ilanai.info/ilanlar.html" });
    assert.strictEqual((await h("/ilanlar.html", { Host: "www.ilanai.info", "X-Forwarded-Proto": "https" })).s, 200);
    assert.strictEqual((await h("/ilanlar.html", { Host: "baska-site.com", "X-Forwarded-Proto": "http" })).s, 200, "tanınmayan host yönlendirildi");
    // yönlendirme alan adları (config.seo.aliasHosts): yol + sorgu korunur, kaynak kodu (?k=) taşınır
    assert.deepStrictEqual(await h("/emlak-ofisleri.html?k=tabela", { Host: "ilanai.tr" }), { s: 301, loc: "https://www.ilanai.info/emlak-ofisleri.html?k=tabela" });
    assert.deepStrictEqual(await h("/", { Host: "www.ilanai.tr", "X-Forwarded-Proto": "http" }), { s: 301, loc: "https://www.ilanai.info/" });
    // Railway'in kendi adresi de ana adrese gider (yinelenen içerik olmasın)
    assert.deepStrictEqual(await h("/sitemap.xml", { Host: "emlak-production.up.railway.app" }), { s: 301, loc: "https://www.ilanai.info/sitemap.xml" });
    assert.deepStrictEqual(await h("/favicon.ico", { Host: "www.ilanai.info", "X-Forwarded-Proto": "https" }), { s: 301, loc: "/assets/img/favicon.svg" });
    // Sahiplik meta etiketi (config.seo.verification) ana sayfada TEK kez
    { const m = require("fs").readFileSync(require("path").join(__dirname, "..", "assets", "config.js"), "utf8").match(/verification:\s*\{\s*google:\s*"([\w-]*)"/);
      const v = { google: m ? m[1] : "" };
      assert.ok(m, "config.seo.verification okunamadı");
      if (v.google) { const home = (await call("")).text; assert.strictEqual(home.split('name="google-site-verification" content="' + v.google + '"').length - 1, 1, "ana sayfada doğrulama etiketi yok ya da çift"); } }
    // Google Search Console sahiplik dosyası: içerik BİREBİR (değişirse doğrulama düşer)
    { const fs = require("fs"); for (const f of fs.readdirSync(require("path").join(__dirname, "..")).filter((x) => /^google[0-9a-f]+\.html$/.test(x))) {
      const r = await call(f); assert.strictEqual(r.s, 200, f); assert.strictEqual(r.text, fs.readFileSync(require("path").join(__dirname, "..", f), "utf8"), f + " içeriği değişti");
    } }
  });
  await t("yönetici üye listesi: üye türü, hesap türü, doğrulamalar ve duyuru izni tarihi görünür; şifre/özet/kullanıcı kodu sızmaz", async () => {
    const r = await post("api/auth/register", { name: "Duyuru Ofisi", email: "duyuru" + stamp + "@ex.com", phone: "05321234567", password: "Sifre12345!", consent: true, userType: "emlak_isletmesi", launchNotify: true }, { "X-Forwarded-For": "6.6.6.6" });
    const us = (await call("api/admin/users", null, hAdm)).j.users;
    const u = us.find((x) => x.uid === r.j.user.uid);
    assert.strictEqual(u.userType, "emlak_isletmesi"); assert.ok(u.launchNotifyAt); assert.strictEqual(u.phoneVerified, false); assert.strictEqual(u.accountKind, "gercek");
    const txt = JSON.stringify(us); assert.ok(!/scrypt\$|"pass"|eidsKullaniciKodu|vergiNo"/.test(txt), "hassas alan sızdı");
  });
  // ── Ölçek hazırlığı: küçük görsel, hesap türüne göre kota, üye bazlı hız sınırı, ilan adedi sınırı, liste önbelleği ──
  const mkType = async (tag, type, ip) => (await post("api/auth/register", { name: "Üye " + tag, email: `${tag}${stamp}@ex.com`, phone: "05321112233", password: "Sifre12345!", consent: true, userType: type }, { "X-Forwarded-For": ip })).j;
  const imgB64 = (mime, n, size) => `data:image/${mime};base64,` + Buffer.concat([
    mime === "webp" ? Buffer.concat([Buffer.from("RIFF"), Buffer.from([n, 0, 0, 0]), Buffer.from("WEBP")]) : Buffer.from([0xff, 0xd8, 0xff, n]),
    Buffer.alloc(size || 40, n)]).toString("base64");
  const rawGet = (p, headers) => new Promise((ok, no) => { const r = require("http").request({ host: "127.0.0.1", port: PORT, path: p, headers: Object.assign({ "Accept-Encoding": "identity" }, headers) }, (res) => { const cs = []; res.on("data", (c) => cs.push(c)); res.on("end", () => ok({ s: res.statusCode, h: res.headers, body: Buffer.concat(cs) })); }); r.on("error", no); r.end(); });
  const decode = (d) => Buffer.from(d.slice(d.indexOf(",") + 1), "base64");
  let tn = 0; const tno = () => String(30000000 + (++tn));
  const upDir = path.join(DATA, "uploads");

  await t("KÜÇÜK GÖRSEL: fotoğrafın yanına .t. adıyla yazılır, kotaya girer; eski fotoğraf (küçüğü yok) aynı adreste özgünü verir; hatalı küçük görsel yazılmaz", async () => {
    const T = await mkType("kucuk", "emlak_isletmesi", "5.5.5.1"); const h = { "X-User-Token": T.token };
    const p1 = imgB64("webp", 1, 3000), t1 = imgB64("webp", 2, 500), p2 = imgB64("webp", 3, 3000), p3 = imgB64("jpeg", 4, 3000), t3 = imgB64("webp", 5, 400), p4 = imgB64("webp", 6, 3000), t4 = imgB64("webp", 7, 200 * 1024), p5 = imgB64("webp", 8, 3000), t5 = "data:image/webp;base64," + Buffer.from("bu webp degil bu webp degil").toString("base64");
    const before = (await call("api/admin/listings", null, hAdm)).j.storage.usedBytes;
    const r = await post("api/listings", daire({ details: { tasinmazNo: tno() }, photos: [p1, p2, p3, p4, p5], thumbs: [t1, null, t3, t4, t5] }), h);
    assert.strictEqual(r.s, 200, JSON.stringify(r.j)); assert.ok(!r.j.photoWarning, "uyarı: " + r.j.photoWarning);
    const mine = (await call("api/my/listings", {}, h)).j.listings.find((l) => l.id === r.j.id);
    assert.strictEqual(mine.photos.length, 5);
    const [a, b, c, d, e] = mine.photos; assert.ok(a.startsWith("u/") && a.endsWith(".webp"));
    const tp = (x) => x.replace(/\.(webp|jpg)$/, ".t.$1");
    const g = await rawGet("/" + tp(a)); assert.strictEqual(g.s, 200); assert.strictEqual(g.h["content-type"], "image/webp"); assert.ok(g.body.equals(decode(t1)), "küçük görsel içeriği");
    assert.ok(fs.existsSync(path.join(upDir, tp(a).slice(2))), "küçük görsel diske yazılmadı");
    const fb = await rawGet("/" + tp(b)); assert.strictEqual(fb.s, 200, "küçüğü olmayan fotoğraf 404"); assert.ok(fb.body.equals(decode(p2)), "yedek: özgün fotoğraf verilmeli");
    assert.ok(!fs.existsSync(path.join(upDir, tp(b).slice(2))));
    assert.ok(!fs.existsSync(path.join(upDir, tp(c).slice(2))), "tür uyuşmayan (jpeg foto + webp küçük) yazıldı");
    assert.ok(!fs.existsSync(path.join(upDir, tp(d).slice(2))), "sınırı aşan küçük görsel yazıldı");
    assert.ok(!fs.existsSync(path.join(upDir, tp(e).slice(2))), "başlığı webp olmayan küçük görsel yazıldı");
    assert.strictEqual((await rawGet("/u/yok-ilan.t.webp")).s, 404);
    // defter: yalnız bir küçük görsel + 5 fotoğraf
    const after = (await call("api/admin/listings", null, hAdm)).j.storage.usedBytes;
    const photosTotal = [p1, p2, p3, p4, p5].reduce((x, y) => x + decode(y).length, 0);
    assert.strictEqual(after - before, photosTotal + decode(t1).length, "boyut defteri küçük görseli saymıyor");
    // küçük görsel dosyası fotoğraf yolu olarak gösterilemez
    const ed = await post("api/my/action", { id: r.j.id, action: "edit", value: { photos: [a, tp(a)] } }, h);
    assert.strictEqual(ed.s, 200, JSON.stringify(ed.j));
    const m2 = (await call("api/my/listings", {}, h)).j.listings.find((l) => l.id === r.j.id);
    assert.deepStrictEqual(m2.photos, [a], "küçük görsel yolu fotoğraf olarak kabul edildi");
    assert.ok(!fs.existsSync(path.join(upDir, b.slice(2))), "çıkarılan fotoğraf silinmedi");
    assert.ok(fs.existsSync(path.join(upDir, tp(a).slice(2))), "kalan fotoğrafın küçüğü silindi");
    // fotoğraf çıkarılınca küçüğü de silinir; ilan silinince ikisi de
    const p6 = imgB64("webp", 9, 3000), t6 = imgB64("webp", 10, 300);
    const ed2 = await post("api/my/action", { id: r.j.id, action: "edit", value: { photos: [p6, a], thumbs: [t6, null] } }, h); assert.strictEqual(ed2.s, 200);
    const m3 = (await call("api/my/listings", {}, h)).j.listings.find((l) => l.id === r.j.id);
    assert.ok(fs.existsSync(path.join(upDir, tp(m3.photos[0]).slice(2))), "düzenlemede yeni küçük görsel yazılmadı");
    await post("api/my/action", { id: r.j.id, action: "edit", value: { photos: [m3.photos[0]] } }, h);
    assert.ok(!fs.existsSync(path.join(upDir, a.slice(2))) && !fs.existsSync(path.join(upDir, tp(a).slice(2))), "çıkarılan fotoğrafın küçüğü kaldı");
    const keep = m3.photos[0];
    // BAŞKASININ FOTOĞRAF YOLU: başka üye bu yolu kendi ilanına yazamaz (yeni ilan + düzenleme); ilanını silince dosya yerinde kalır
    const X = await mk("fotocalan"); const hX = { "X-User-Token": X.token, "X-Forwarded-For": "9.9.7.7" };
    const rx = await post("api/listings", daire({ title: "Yol denemesi", details: { tasinmazNo: tno() }, photos: [keep, p1] }), hX);
    assert.strictEqual(rx.s, 200, JSON.stringify(rx.j));
    let mx = (await call("api/my/listings", {}, hX)).j.listings.find((l) => l.id === rx.j.id);
    assert.ok(mx.photos.length === 1 && mx.photos.indexOf(keep) < 0, "başkasının fotoğraf yolu yeni ilana bağlandı");
    await post("api/my/action", { id: rx.j.id, action: "edit", value: { photos: [mx.photos[0], keep] } }, hX);
    mx = (await call("api/my/listings", {}, hX)).j.listings.find((l) => l.id === rx.j.id);
    assert.ok(mx.photos.indexOf(keep) < 0, "başkasının fotoğraf yolu düzenlemeyle bağlandı");
    assert.strictEqual((await post("api/my/action", { id: rx.j.id, action: "remove" }, hX)).s, 200);
    assert.ok(fs.existsSync(path.join(upDir, keep.slice(2))), "başka üyenin ilanı silinince bu üyenin fotoğrafı da silindi");
    assert.strictEqual((await post("api/my/action", { id: r.j.id, action: "remove" }, h)).s, 200);
    assert.ok(!fs.existsSync(path.join(upDir, keep.slice(2))) && !fs.existsSync(path.join(upDir, tp(keep).slice(2))), "ilan silinince fotoğraf/küçük görsel kaldı");
    assert.strictEqual((await call("api/admin/listings", null, hAdm)).j.storage.usedBytes, before, "silinince defter sıfırlanmadı");
  });

  await t("YETİM SÜPÜRÜCÜ: açılışta ilana bağlı fotoğraf ve küçüğü kalır, yetim fotoğraf ve yetim küçük görsel (24 saatten eski) silinir, yeni olan korunur", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "emlak-sweep-")); const port = 4400 + Math.floor(Math.random() * 90);
    fs.mkdirSync(path.join(dir, "uploads"));
    const old = new Date(Date.now() - 3 * 86400000);
    const mkf = (n) => { const f = path.join(dir, "uploads", n); fs.writeFileSync(f, "x".repeat(10)); fs.utimesSync(f, old, old); };
    ["kal.webp", "kal.t.webp", "yetim.webp", "yetim.t.webp"].forEach(mkf);
    fs.writeFileSync(path.join(dir, "uploads", "yeni.t.webp"), "x");        // 24 saatten yeni: korunur
    fs.writeFileSync(path.join(dir, "listings.json"), JSON.stringify([{ id: "EASWEEP1", segment: "emlak", category: "satilik", kind: "daire", title: "x", price: 1, district: "Manavgat", city: "Antalya", status: "pending", photos: ["u/kal.webp"] }]));
    const sv = spawn("node", ["server.js"], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(port), DATA_DIR: dir, ADMIN_PASS, FX_AUTO: "0", EIDS_MODE: "mock" }), stdio: "ignore" });
    try {
      let up = false; for (let i = 0; i < 60 && !up; i++) { try { up = (await fetch(`http://localhost:${port}/api/ai/status`)).ok; } catch (e) { await new Promise((r) => setTimeout(r, 250)); } }
      assert.ok(up, "ikinci sunucu açılmadı");
      const has = (n) => fs.existsSync(path.join(dir, "uploads", n));
      assert.ok(has("kal.webp") && has("kal.t.webp"), "ilana bağlı fotoğraf/küçüğü silindi");
      assert.ok(!has("yetim.webp") && !has("yetim.t.webp"), "yetim dosyalar silinmedi");
      assert.ok(has("yeni.t.webp"), "yeni dosya silindi");
    } finally { try { sv.kill(); } catch (e) { /* kapalı */ } fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); }
  });

  await t("KOTA hesap türüne göre: bireysel 40 MB, emlak işletmesi ve galeri 300 MB; yönetim panelinde türler görünür", async () => {
    const B = await mkType("kotab", "bireysel", "5.5.5.2"), E = await mkType("kotae", "emlak_isletmesi", "5.5.5.3"), G = await mkType("kotag", "galeri", "5.5.5.4");
    const q = async (u) => (await call("api/my/listings", {}, { "X-User-Token": u.token })).j.storage.quotaBytes;
    assert.strictEqual(await q(B), 40 * 1048576); assert.strictEqual(await q(E), 300 * 1048576); assert.strictEqual(await q(G), 300 * 1048576);
    const st = (await call("api/admin/listings", null, hAdm)).j.storage;
    assert.strictEqual(st.siteQuotaBytes, 4 * 1024 * 1048576);
    assert.deepStrictEqual(st.userQuotaByType, { bireysel: 40 * 1048576, emlak_isletmesi: 300 * 1048576, galeri: 300 * 1048576 });
    // üye türü kayıttan sonra üye tarafından değiştirilemez (auth/update userType'ı yok sayar)
    await post("api/auth/update", { userType: "galeri", name: "Üye kotab" }, { "X-User-Token": B.token });
    assert.strictEqual(await q(B), 40 * 1048576, "üye türünü kendisi değiştirebildi");
  });

  await t("HIZ SINIRI üye başına: sınırı dolan üye başka IP'den de engelli, aynı IP'deki başka üye engellenmez; IP için ayrı gevşek tavan; mesaj bekleme süresini söyler", async () => {
    const R = await mkType("hizr", "emlak_isletmesi", "5.5.6.1"), Bi = await mkType("hizb", "bireysel", "5.5.6.2");
    const hR = { "X-User-Token": R.token, "X-Forwarded-For": "9.1.1.1" }, hB = { "X-User-Token": Bi.token, "X-Forwarded-For": "9.1.1.1" };
    for (let i = 0; i < 5; i++) assert.strictEqual((await post("api/listings", daire({ details: { tasinmazNo: tno() } }), hR)).s, 200, "ilan " + (i + 1));
    const over = await post("api/listings", daire({ details: { tasinmazNo: tno() } }), hR);
    assert.strictEqual(over.s, 429); assert.ok(/dakika|saat/.test(over.j.error) && /5/.test(over.j.error), over.j.error);
    assert.strictEqual((await post("api/listings", daire({ details: { tasinmazNo: tno() } }), Object.assign({}, hR, { "X-Forwarded-For": "9.2.2.2" }))).s, 429, "üye başka IP'den sınırı aştı");
    for (let i = 0; i < 5; i++) assert.strictEqual((await post("api/listings", daire({ details: { tasinmazNo: tno() } }), hB)).s, 200, "aynı IP'deki başka üye engellendi " + i);
    const ipCap = await post("api/listings", daire({ details: { tasinmazNo: tno() } }), hB);   // 11. istek: IP tavanı (test: 10)
    assert.strictEqual(ipCap.s, 429); assert.ok(/bağlantıdan/.test(ipCap.j.error), ipCap.j.error);
    assert.strictEqual((await post("api/listings", daire({ details: { tasinmazNo: tno() } }), Object.assign({}, hB, { "X-Forwarded-For": "9.3.3.3" }))).s, 200, "başka IP'den bireysel üye engellendi");
  });

  await t("İLAN ADEDİ SINIRI: config'te null = sınırsız; sayı konunca aşan ilan 403 + açık mesaj (fiyat/ücret sözü yok); Hesabım adedi/sınırı görür; silince yer açılır", async () => {
    const G = await mkType("sinir", "galeri", "5.5.7.1"), Bi = await mkType("sinirb", "bireysel", "5.5.7.2");
    const hG = { "X-User-Token": G.token, "X-Forwarded-For": "9.4.4.4" };
    const ids = [];
    for (let i = 0; i < 2; i++) { const r = await post("api/listings", daire({ details: { tasinmazNo: tno() } }), hG); assert.strictEqual(r.s, 200); ids.push(r.j.id); }
    const r3 = await post("api/listings", daire({ details: { tasinmazNo: tno() } }), hG);
    assert.strictEqual(r3.s, 403, JSON.stringify(r3.j)); assert.strictEqual(r3.j.limitReached, true);
    assert.ok(/2/.test(r3.j.error) && !/ücret|₺|TL|fiyat/i.test(r3.j.error), "mesaj: " + r3.j.error);
    const my = (await call("api/my/listings", {}, hG)).j; assert.deepStrictEqual(my.quota, { count: 2, limit: 2 });
    assert.strictEqual((await post("api/my/action", { id: ids[0], action: "remove" }, hG)).s, 200);
    assert.strictEqual((await post("api/listings", daire({ details: { tasinmazNo: tno() } }), hG)).s, 200, "silinen ilanın yeri açılmadı");
    const mb = (await call("api/my/listings", {}, { "X-User-Token": Bi.token })).j; assert.strictEqual(mb.quota.limit, null, "sınırsız türde limit null olmalı");
  });

  await t("GET /api/listings: ETag + 304 + sıkıştırma; ilan yayına girince ve satıcı gizliliği değişince önbellek yenilenir (eski ETag 200 döner)", async () => {
    const E = await mkType("liste", "emlak_isletmesi", "5.5.8.1"); const h = { "X-User-Token": E.token, "X-Forwarded-For": "9.5.5.5" };
    const r0 = await rawGet("/api/listings"); assert.strictEqual(r0.s, 200); assert.ok(r0.h.etag, "ETag yok");
    const n0 = await rawGet("/api/listings", { "If-None-Match": r0.h.etag }); assert.strictEqual(n0.s, 304);
    const gz = await rawGet("/api/listings", { "Accept-Encoding": "gzip" }); assert.strictEqual(gz.h["content-encoding"], "gzip");
    assert.strictEqual(require("zlib").gunzipSync(gz.body).toString(), r0.body.toString(), "gzip gövdesi ham gövdeyle aynı değil");
    const br = await rawGet("/api/listings", { "Accept-Encoding": "br, gzip" }); assert.strictEqual(br.h["content-encoding"], "br");
    assert.strictEqual(require("zlib").brotliDecompressSync(br.body).toString(), r0.body.toString());
    const mk = await post("api/listings", daire({ title: "Önbellek deneme dairesi", seller: { name: "Önbellekli Satıcı", type: "sahibinden" }, details: { tasinmazNo: tno() } }), h); assert.strictEqual(mk.s, 200);
    await yayinla(mk.j.id, h);
    const r1 = await rawGet("/api/listings", { "If-None-Match": r0.h.etag }); assert.strictEqual(r1.s, 200, "yayına giren ilan listeye yansımadı (önbellek bayat)");
    const l1 = JSON.parse(r1.body).listings.find((x) => x.id === mk.j.id); assert.ok(l1, "ilan listede yok"); assert.strictEqual(l1.seller.name, "Önbellekli Satıcı");
    assert.ok(!r1.body.toString().includes('"eidsCheck"') && !r1.body.toString().includes('"vitrinReq"'), "iç alanlar listeye sızdı");
    await post("api/auth/update", { privacy: { hideName: true } }, h);
    const r2 = await rawGet("/api/listings", { "If-None-Match": r1.h.etag }); assert.strictEqual(r2.s, 200, "gizlilik değişikliği listeye yansımadı");
    const l2 = JSON.parse(r2.body).listings.find((x) => x.id === mk.j.id); assert.notStrictEqual(l2.seller.name, "Önbellekli Satıcı", "gizlenen ad listede");
    assert.ok(!r2.body.toString().includes("Önbellekli Satıcı"), "gizlenen ad başka alanda sızdı");
  });

  await t("yetkisiz yönetici uçları kapalı", async () => {
    assert.strictEqual((await call("api/admin/listings")).s, 401);
    assert.strictEqual((await call("api/admin/users", {}, hS)).s, 401);
  });

  console.log(`\n${passed} geçti, ${failures.length} başarısız`);
  if (failures.length) { console.log("Başarısız: " + failures.join(" | ")); console.log("\nSunucu günlüğü (son 15 satır):\n" + log.split("\n").slice(-15).join("\n")); }
  done(failures.length ? 1 : 0);
})();
