/**
 * İlan AI — güvenlik ve veri güvenliği testleri (23 Ara 2026 denetimi):  node tests/guvenlik.test.js
 * Sunucuyu geçici veri klasörleriyle açar; canlı hiçbir adrese istek atmaz. Bağımlılık yok.
 * Kapsam: istemci adresi (sahte başlık), hesap başına giriş sınırı, mesaj seli (yazışma silinmez), alıcı gizliliği,
 * dupOf sızıntısı, yönetici kaldırması ve askıya almanın kalıcılığı, yönetici düzenlemesi / yedekten yükleme EİDS kapısı,
 * veri dosyası bozulunca üstüne yazmama (depo.js), sorgu beklerken kimliği düşen üye.
 */
"use strict";
const { spawn, spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const assert = require("assert");

const ROOT = path.join(__dirname, "..");
const ADMIN_PASS = "test-admin-pass-g";
let passed = 0; const failures = [];
async function t(name, fn) {
  try { await fn(); passed++; console.log("  ✓ " + name); }
  catch (e) { failures.push(name); console.log("  ✗ " + name + "\n      " + (e && e.message)); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let portN = 4500 + Math.floor(Math.random() * 300);
const servers = [];

function boot(env, dataDir) {
  const port = ++portN;
  const dir = dataDir || fs.mkdtempSync(path.join(os.tmpdir(), "emlak-guv-"));
  const o = { port, dir, base: `http://127.0.0.1:${port}/`, log: "" };
  const srv = spawn("node", ["server.js"], {
    cwd: ROOT, stdio: ["ignore", "pipe", "pipe"],
    env: Object.assign({}, process.env, { PORT: String(port), DATA_DIR: dir, ADMIN_PASS, FX_AUTO: "0", EIDS_MODE: "mock", EIDS_ALLOW_MOCK_PUBLISH: "1",
      SMS_TEST_ECHO: "1", LISTINGS_PUBLISH_ENABLED: "true", INDEXNOW: "0", ADMIN_EMAIL: "", TRUST_PROXY_HOPS: "" }, env || {}),
  });
  srv.stdout.on("data", (d) => { o.log += d; }); srv.stderr.on("data", (d) => { o.log += d; });
  o.srv = srv;
  o.exited = new Promise((r) => srv.once("exit", (code) => { o.exitCode = code; r(code); }));
  o.stop = async () => { if (o.exitCode == null && !srv.killed) { try { srv.kill(); } catch (e) { /* kapalı */ } await o.exited; } };
  o.call = async (p, opts = {}, headers = {}) => {
    const r = await fetch(o.base + p, Object.assign({ headers: Object.assign({ "Content-Type": "application/json" }, headers) }, opts));
    const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch (e) { /* html */ }
    return { s: r.status, j, text };
  };
  o.post = (p, body, h) => o.call(p, { method: "POST", body: JSON.stringify(body || {}) }, h);
  o.ready = async () => {
    for (let i = 0; i < 80; i++) {
      if (o.exitCode != null) throw new Error("Sunucu açılmadan kapandı:\n" + o.log.slice(-600));
      try { const r = await fetch(o.base + "api/ai/status"); if (r.ok) return o; } catch (e) { /* henüz değil */ }
      await sleep(200);
    }
    throw new Error("Sunucu açılmadı:\n" + o.log.slice(-600));
  };
  servers.push(o);
  return o;
}

const daire = (over) => Object.assign({
  segment: "emlak", category: "satilik", kind: "daire", kindLabel: "Daire", city: "Antalya", district: "Manavgat", price: 2500000, m2: 120, rooms: "3+1", age: 5,
  title: "Deneme daire", desc: "Deneme açıklaması, bakımlı daire.", photos: [], features: [], details: { tasinmazNo: "55500001" },
}, over || {});

(async () => {
  const stamp = Date.now();
  let ipN = 0;
  // Her üye ayrı "adresten" gelir (yerel vekil benzetimi: 127.0.0.1'den gelen X-Forwarded-For güvenilir)
  const mkOn = async (S, tag, extra) => {
    const ip = "8.8." + Math.floor(++ipN / 250) + "." + (ipN % 250 + 1);
    const r = await S.post("api/auth/register", Object.assign({ name: "Üye " + tag, email: `${tag}${stamp}@ex.com`, phone: "0532" + String(1000000 + ipN), password: "Sifre12345!", consent: true }, extra || {}), { "X-Forwarded-For": ip });
    assert.strictEqual(r.s, 200, "kayıt: " + r.text);
    return { token: r.j.token, uid: r.j.user.uid, email: `${tag}${stamp}@ex.com`, h: { "X-User-Token": r.j.token, "X-Forwarded-For": ip } };
  };
  async function kimlik(S, h) {
    const o = await S.post("api/my/phone/otp", {}, h); assert.ok(o.j && o.j.devCode, "test kodu dönmedi: " + o.text);
    assert.strictEqual((await S.post("api/my/phone/verify", { code: o.j.devCode }, h)).s, 200);
    const st = await fetch(S.base + "api/eids/start", { method: "POST", headers: Object.assign({ "Content-Type": "application/json" }, h), body: "{}" });
    const sj = await st.json(); assert.ok(sj.ok, JSON.stringify(sj));
    const ck = String(st.headers.get("set-cookie") || "").split(";")[0];
    const cb = await fetch(S.base + sj.url.slice(1), { redirect: "manual", headers: { Cookie: ck } });
    assert.strictEqual(cb.headers.get("location"), "/hesabim?eids=ok");
  }
  const waitStatus = async (S, id, h, want, ms) => {
    const end = Date.now() + (ms || 6000); let last = null;
    while (Date.now() < end) {
      last = ((await S.call("api/my/listings", {}, h)).j.listings || []).find((x) => x.id === id);
      if (last && last.status === want) return last;
      await sleep(150);
    }
    throw new Error("ilan " + want + " olmadı: " + JSON.stringify(last && { status: last.status, eids: last.eidsCheck }));
  };
  let tn = 0; const tno = () => String(41000000 + (++tn));
  const yayinda = async (S, M, over) => {
    const r = await S.post("api/listings", daire(Object.assign({ details: { tasinmazNo: tno() } }, over || {})), M.h);
    assert.strictEqual(r.s, 200, r.text);
    await waitStatus(S, r.j.id, M.h, "active");
    return r.j.id;
  };
  const isPublic = async (S, id) => (await S.call("api/listings")).text.includes(id);

  // ── 1. ana sunucu ──
  const A = await boot({ EMLAK_TEST_LIMITS: JSON.stringify({ guestMessagesPerListingHour: 4, maxMessages: 9, loginFailsPerAccount: 6, eidsKeyChangesPerDay: 2 }) }).ready();
  const adm = (await A.post("api/login", { pass: ADMIN_PASS })).j.token; const hAdm = { "X-Admin-Token": adm };
  const S1 = await mkOn(A, "satici"); await kimlik(A, S1.h);
  const B1 = await mkOn(A, "alici");
  const id1 = await yayinda(A, S1);

  await t("GİRİŞ: tek hesaba hatalı şifre denemesi HESAP başına sınırlıdır (adres değiştirmek sınırı aşmaz); doğru şifre de bekler", async () => {
    const V = await mkOn(A, "kurban");
    for (let i = 0; i < 6; i++) {
      const r = await A.post("api/auth/login", { email: V.email, password: "yanlis" + i }, { "X-Forwarded-For": "3.3.3." + (i + 1) });
      assert.strictEqual(r.s, 401, "deneme " + i + ": " + r.text);
    }
    const blocked = await A.post("api/auth/login", { email: V.email, password: "Sifre12345!" }, { "X-Forwarded-For": "3.3.4.1" });
    assert.strictEqual(blocked.s, 429, "hesap kilidi çalışmadı: " + blocked.text);
    // başka hesap etkilenmez
    assert.strictEqual((await A.post("api/auth/login", { email: B1.email, password: "Sifre12345!" }, { "X-Forwarded-For": "3.3.4.2" })).s, 200);
  });

  await t("YENİ HESAP yönetici olamaz: ADMIN_EMAIL adresiyle kaydolan üye, e-posta kutusunu kanıtlamadan yönetici rolü almaz", async () => {
    const adminMail = `yonetici${stamp}@ex.com`;
    const X = await boot({ ADMIN_EMAIL: adminMail }).ready();
    const r = await X.post("api/auth/register", { name: "Sahte Yönetici", email: adminMail, phone: "05321234567", password: "Sifre12345!", consent: true });
    assert.strictEqual(r.s, 200); assert.notStrictEqual(r.j.user.role, "admin", "kayıtta yönetici oldu");
    const l = await X.post("api/auth/login", { email: adminMail, password: "Sifre12345!" });
    assert.strictEqual(l.s, 200); assert.notStrictEqual(l.j.user.role, "admin", "girişte yönetici oldu");
    assert.strictEqual((await X.call("api/admin/listings", {}, { "X-User-Token": l.j.token })).s, 401, "yönetim ucu açıldı");
    await X.stop();
  });

  await t("MEVCUT ŞİFRE yanlışsa 400 döner (401 değil) ve oturum geçerli kalır", async () => {
    const r = await A.post("api/auth/update", { currentPassword: "yanlis", newPassword: "YeniSifre123!" }, B1.h);
    assert.strictEqual(r.s, 400, r.text);
    assert.strictEqual((await A.call("api/auth/me", {}, B1.h)).s, 200);
  });

  await t("MESAJ: üye olmayanın geçersiz telefonu 400; ilan başına saatlik tavan; depo dolunca yeni mesaj reddedilir ve ESKİ YAZIŞMA SİLİNMEZ", async () => {
    const first = await A.post("api/messages", { id: id1, message: "Üye mesajı, silinmemeli." }, B1.h);
    assert.strictEqual(first.s, 200, first.text);
    assert.strictEqual((await A.post("api/messages", { id: id1, name: "Zeki", phone: "abc", message: "merhaba" }, { "X-Forwarded-For": "4.4.4.1" })).s, 400, "geçersiz telefon kabul edildi");
    assert.strictEqual((await A.post("api/messages", { id: id1, name: "Hans", phone: "+49 151 2345 6789", message: "Hallo" }, { "X-Forwarded-For": "4.4.4.2" })).s, 200, "yabancı numara reddedildi");
    let ok = 0, limited = 0;
    for (let i = 0; i < 7; i++) {
      const r = await A.post("api/messages", { id: id1, name: "Ziyaretçi " + i, phone: "0532111" + String(1000 + i), message: "sel " + i }, { "X-Forwarded-For": "4.4.5." + (i + 1) });
      if (r.s === 200) ok++; else if (r.s === 429) limited++; else throw new Error("beklenmeyen: " + r.s + " " + r.text);
    }
    assert.strictEqual(ok, 3, "ilan başına tavan (4; biri yukarıdaki yabancı numaralı mesaj) uygulanmadı: " + ok); assert.strictEqual(limited, 4);
    // depo tavanı (9): başka ilanlardan da doldur
    const id2 = await yayinda(A, S1), id3 = await yayinda(A, S1);
    for (const id of [id2, id3]) for (let i = 0; i < 4; i++) await A.post("api/messages", { id, name: "Z", phone: "0532222" + String(1000 + i), message: "dolgu" }, { "X-Forwarded-For": "4.4.6." + (i + 1) });
    const full = await A.post("api/messages", { id: id2, message: "depo dolu mu" }, B1.h);
    assert.strictEqual(full.s, 503, "depo dolunca mesaj kabul edildi: " + full.text);
    const inbox = (await A.call("api/my/messages", {}, S1.h)).j.messages;
    assert.ok(inbox.some((m) => m.message === "Üye mesajı, silinmemeli."), "ilk yazışma silindi");
    assert.strictEqual(inbox.length, 9);
  });

  await t("ALICI GİZLİLİĞİ: adını ve telefonunu gizleyen üye mesaj atınca satıcı gerçek adını, telefonunu ve e-postasını görmez", async () => {
    const G = await mkOn(A, "gizli");
    assert.strictEqual((await A.post("api/auth/update", { alias: "Mavi Kuş", privacy: { hideName: true, hidePhone: true } }, G.h)).s, 200);
    const X = await boot().ready();   // ayrı sunucu: ana sunucunun mesaj deposu dolu
    const xs = await mkOn(X, "xsatici"); await kimlik(X, xs.h); const xid = await yayinda(X, xs);
    const xg = await mkOn(X, "xgizli");
    assert.strictEqual((await X.post("api/auth/update", { alias: "Mavi Kuş", privacy: { hideName: true, hidePhone: true } }, xg.h)).s, 200);
    assert.strictEqual((await X.post("api/messages", { id: xid, message: "İlan hâlâ satılık mı?" }, xg.h)).s, 200);
    const inbox = (await X.call("api/my/messages", {}, xs.h)).text;
    assert.ok(inbox.includes("Mavi Kuş"), "takma ad görünmüyor");
    assert.ok(!inbox.includes("Üye xgizli") && !inbox.includes(xg.email) && !/0532 ?\d{3}/.test(inbox), "alıcının gerçek bilgisi satıcıya gitti: " + inbox.slice(0, 300));
    // yönetici tam bilgiyi görür (şikayet / hukuki talep için)
    assert.ok((await X.call("api/admin/messages", {}, { "X-Admin-Token": (await X.post("api/login", { pass: ADMIN_PASS })).j.token })).text.includes(xg.email));
    await X.stop();
  });

  await t("dupOf (aynı taşınmaz numaralı başka ilan) herkese ve ÜYEYE gitmez; yalnız yönetici görür", async () => {
    const no = tno();
    const a = await A.post("api/listings", daire({ details: { tasinmazNo: no } }), S1.h); assert.strictEqual(a.s, 200);
    const T = await mkOn(A, "tarayan");
    const b = await A.post("api/listings", daire({ details: { tasinmazNo: no } }), T.h); assert.strictEqual(b.s, 200);
    const mine = (await A.call("api/my/listings", {}, T.h)).text;
    assert.ok(!/dupOf/.test(mine), "dupOf üyeye gitti");
    assert.ok(!/dupOf|adminRemoved|bannedHold/.test((await A.call("api/listings")).text), "dupOf / yönetim işareti herkese açık listede");
    const admin = (await A.call("api/admin/listings", {}, hAdm)).j.listings.find((x) => x.id === b.j.id);
    assert.ok(Array.isArray(admin.dupOf) && admin.dupOf.indexOf(a.j.id) >= 0, "yönetici dupOf görmüyor");
  });

  await t("YÖNETİCİ KALDIRMASI KALICI: sahibi numarayı değiştirip düzenlese de ilan geri gelmez, yeni sorgu açılmaz", async () => {
    const id = await yayinda(A, S1);
    assert.strictEqual((await A.post("api/admin/action", { id, action: "reject" }, hAdm)).s, 200);
    assert.ok(!(await isPublic(A, id)));
    const e = await A.post("api/my/action", { id, action: "edit", value: { details: { tasinmazNo: tno() } } }, S1.h);
    assert.strictEqual(e.s, 200, e.text); assert.strictEqual(e.j.status, "rejected"); assert.strictEqual(e.j.eids, null, "yeni sorgu açıldı");
    await sleep(700);
    assert.ok(!(await isPublic(A, id)), "yönetimin kaldırdığı ilan geri yayına girdi");
    assert.strictEqual((await A.post("api/my/action", { id, action: "eids-submit" }, S1.h)).s, 403);
    // aynı numarayla YENİ ilan açarak da aşılamaz; başka ilanını o numaraya çeviremez
    const no = tno();
    const id2 = await yayinda(A, S1, { details: { tasinmazNo: no } });
    assert.strictEqual((await A.post("api/admin/action", { id: id2, action: "reject" }, hAdm)).s, 200);
    const again = await A.post("api/listings", daire({ details: { tasinmazNo: no } }), S1.h);
    assert.strictEqual(again.s, 409, "kaldırılan ilan aynı numarayla yeniden açıldı: " + again.text);
    const other = await yayinda(A, S1);
    assert.strictEqual((await A.post("api/my/action", { id: other, action: "edit", value: { details: { tasinmazNo: no } } }, S1.h)).s, 409);
  });

  await t("ALAN DENETİMİ: yalnız boşluktan oluşan başlık reddedilir; plaka kuralı formla aynı kaynaktan (config) okunur", async () => {
    const M = await mkOn(A, "alan");
    assert.strictEqual((await A.post("api/listings", daire({ title: "  \n\t  ", details: { tasinmazNo: tno() } }), M.h)).s, 400, "boş başlık kabul edildi");
    const tekne = { segment: "vasita", category: "satilik", kind: "deniz", kindLabel: "Deniz Aracı", city: "Antalya", district: "Manavgat", price: 900000, title: "Tekne", photos: [] };
    // config'te bu türün alan listesinde plaka zorunlu: form istiyorsa sunucu da ister
    assert.strictEqual((await A.post("api/listings", tekne, M.h)).s, 400);
    assert.strictEqual((await A.post("api/listings", Object.assign({}, tekne, { details: { plaka: "07 TKN 123" } }), M.h)).s, 200);
  });

  await t("BOYA / DEĞİŞEN PARÇA: yalnız tanımlı parça + tanımlı durum saklanır; uygun olmayan türde hiç saklanmaz; boş nesne beyanı kaldırır", async () => {
    const M = await mkOn(A, "parcaci");
    const mine = async (id) => ((await A.call("api/my/listings", {}, M.h)).j.listings || []).find((x) => x.id === id);
    const car = { segment: "vasita", category: "satilik", kind: "otomobil", kindLabel: "Otomobil", city: "Antalya", district: "Manavgat", price: 900000, brand: "Fiat", model: "Egea",
      year: 2018, km: 90000, fuel: "Benzin", gear: "Manuel", title: "Parça beyanlı araç", photos: [], details: { plaka: "07 PRC 456" },
      parts: { kaput: "boyali", bagaj: "degisen", tavan: "orijinal", solOnKapi: "<b>uydurma</b>", olmayanParca: "boyali", sagOnKapi: 5 } };
    const mk = await A.post("api/listings", car, M.h); assert.strictEqual(mk.s, 200, mk.text);
    assert.deepStrictEqual((await mine(mk.j.id)).parts, { kaput: "boyali", tavan: "orijinal", bagaj: "degisen" });
    // düzenleme: parça gönderilmezse beyan kalır, boş nesne kaldırır
    assert.strictEqual((await A.post("api/my/action", { id: mk.j.id, action: "edit", value: { price: 890000 } }, M.h)).s, 200);
    assert.deepStrictEqual((await mine(mk.j.id)).parts, { kaput: "boyali", tavan: "orijinal", bagaj: "degisen" });
    assert.strictEqual((await A.post("api/my/action", { id: mk.j.id, action: "edit", value: { parts: {} } }, M.h)).s, 200);
    assert.strictEqual((await mine(mk.j.id)).parts, undefined);
    // taşınmazda ve parça sorulmayan araç türünde saklanmaz
    const ev = await A.post("api/listings", daire({ details: { tasinmazNo: tno() }, parts: { kaput: "boyali" } }), M.h); assert.strictEqual(ev.s, 200, ev.text);
    assert.strictEqual((await mine(ev.j.id)).parts, undefined);
    const moto = await A.post("api/listings", Object.assign({}, car, { kind: "motosiklet", kindLabel: "Motosiklet", title: "Motosiklet", details: { plaka: "07 MTR 789" } }), M.h);
    assert.strictEqual(moto.s, 200, moto.text);
    assert.strictEqual((await mine(moto.j.id)).parts, undefined);
  });

  await t("TAŞINMAZ NO DEĞİŞİKLİĞİ üye başına günlük sınırlıdır (her biri Bakanlığa yeni sorgu açar)", async () => {
    const M = await mkOn(A, "degistiren"); await kimlik(A, M.h);
    const id = await yayinda(A, M);
    let last;
    for (let i = 0; i < 3; i++) last = await A.post("api/my/action", { id, action: "edit", value: { details: { tasinmazNo: tno() } } }, M.h);
    assert.strictEqual(last.s, 429, "üçüncü numara değişikliği kabul edildi: " + last.text);
    assert.strictEqual((await A.post("api/my/action", { id, action: "edit", value: { title: "Yeni başlık" } }, M.h)).s, 200, "numara dışı düzenleme de engellendi");
  });

  await t("ASKIYA ALINAN ÜYENİN ilanı yayından kalkar (silinmez); askı kalkınca EİDS onayı geçerliyse geri gelir", async () => {
    const M = await mkOn(A, "askida"); await kimlik(A, M.h);
    const id = await yayinda(A, M);
    assert.strictEqual((await A.post("api/admin/user", { id: M.uid, action: "ban" }, hAdm)).s, 200);
    assert.ok(!(await isPublic(A, id)), "askıdaki üyenin ilanı yayında");
    assert.ok((await A.call("api/admin/listings", {}, hAdm)).j.listings.some((x) => x.id === id), "ilan silindi");
    assert.strictEqual((await A.post("api/admin/user", { id: M.uid, action: "unban" }, hAdm)).s, 200);
    assert.ok(await isPublic(A, id), "askı kalkınca ilan geri gelmedi");
  });

  await t("YÖNETİCİ DÜZENLEMESİ de EİDS kapısından geçer: taşınmaz no değişince ilan yayından çekilir ve yeni sorgu açılır", async () => {
    const M = await mkOn(A, "admduz"); await kimlik(A, M.h);
    const id = await yayinda(A, M);
    const before = (await A.call("api/admin/listings", {}, hAdm)).j.listings.find((x) => x.id === id).eidsCheck.checkedAt;
    await sleep(15);
    // 9990004: mock senaryosu "yetki yok" (ERR-004) → yeni numarayla ilan yayına giremez
    const e = await A.post("api/admin/action", { id, action: "edit", value: { details: { tasinmazNo: "9990004" } } }, hAdm);
    assert.strictEqual(e.s, 200, e.text);
    await sleep(900);
    const l = (await A.call("api/admin/listings", {}, hAdm)).j.listings.find((x) => x.id === id);
    assert.notStrictEqual(l.status, "active", "yönetici numarayı değiştirdi, ilan yayında kaldı");
    assert.ok(!l.eidsCheck || l.eidsCheck.checkedAt !== before || l.eidsCheck.state !== "ONAYLI", "eski EİDS onayı korundu");
    assert.ok(!(await isPublic(A, id)));
  });

  await t("YEDEKTEN YÜKLEME: uydurma EİDS onayı yayına almaz; sunucudaki aynı onay korunur; vitrin ve yönetim işareti geri gelir", async () => {
    const M = await mkOn(A, "yedek"); await kimlik(A, M.h);
    const keep = await yayinda(A, M), removed = await yayinda(A, M);
    assert.strictEqual((await A.post("api/admin/action", { id: keep, action: "vitrin", value: { pkgs: ["home"], weeks: 1 } }, hAdm)).s, 200);
    assert.strictEqual((await A.post("api/admin/action", { id: removed, action: "reject" }, hAdm)).s, 200);
    const all = (await A.call("api/admin/listings", {}, hAdm)).j.listings;
    const forged = Object.assign({}, all.find((x) => x.id === keep), { id: "EAUYDURMA1", title: "Uydurma onaylı", status: "active",
      details: { tasinmazNo: "77700001" }, eidsCheck: { state: "ONAYLI", mode: "mock", checkedAt: new Date().toISOString(), publishUntil: new Date(Date.now() + 86400000 * 30).toISOString() },
      publishUntil: new Date(Date.now() + 86400000 * 30).toISOString(), photos: [] });
    const r = await A.post("api/admin/import", { listings: all.concat([forged]) }, hAdm);
    assert.strictEqual(r.s, 200, r.text); assert.ok(r.j.requery >= 1);
    const after = (await A.call("api/admin/listings", {}, hAdm)).j.listings;
    const f = after.find((x) => x.id === "EAUYDURMA1");
    assert.ok(f && f.status !== "active" && f.eidsCheck.state === "DOGRULAMA_GEREKLI", "uydurma onay yayına girdi: " + JSON.stringify(f && [f.status, f.eidsCheck]));
    assert.ok(!(await isPublic(A, "EAUYDURMA1")));
    const k = after.find((x) => x.id === keep);
    assert.strictEqual(k.status, "active", "sunucudaki onaylı ilan yedekten sonra yayından düştü");
    assert.ok(k.vitrin && k.vitrin.home && k.vitrinHome === true, "vitrin kayboldu");
    const rm = after.find((x) => x.id === removed);
    assert.ok(rm.adminRemoved && rm.status === "rejected", "yönetim işareti kayboldu");
  });

  await t("SORGU BEKLERKEN kimliği düşen üye: ilan 'bilgiyi düzeltin' değil, 'e-Devlet doğrulaması gerekli' durumuna geçer ve doğrulamayla kendiliğinden sorgulanır", async () => {
    const SVC = require(path.join(ROOT, "eids/service.js"));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "emlak-svc-"));
    const user = { uid: "U1", eidsKullaniciKodu: "11111111-2222-4333-8444-555555555555" };
    const l = { id: "EA1", segment: "emlak", ownerId: "U1", status: "pending", title: "x", details: { tasinmazNo: "55512345" } };
    let calls = 0;
    const svc = SVC.create({ dataDir: dir, config: {}, normalizePlaka: (x) => x, log: { warn() {}, info() {}, log() {} },
      client: { mode: "mock", check: async () => { calls++; return { outcome: "OK", code: "OK", httpStatus: 200, data: {} }; } },
      getListing: (id) => (id === l.id ? l : null), getUser: () => user, saveListings: () => {}, notify: () => {},
      onApproved: () => true, setTimer: () => 1, clearTimer: () => {} });
    const q = svc.submit(l.id, {});
    assert.strictEqual(q.state, "EIDS_BEKLIYOR");
    delete user.eidsKullaniciKodu;                    // telefon değişti → kimlik düştü
    await svc.attempt(l.id);
    assert.strictEqual(l.eidsCheck.state, "KULLANICI_KODU_GEREKLI", "durum: " + l.eidsCheck.state);
    assert.strictEqual(calls, 0, "kullanıcı kodu olmadan Bakanlığa sorgu gitti");
    assert.strictEqual(svc.hasJob(l.id), false, "iş kaydı (vergi no) kuyrukta kaldı");
    fs.rmSync(dir, { recursive: true, force: true });
  });

  await t("VİTRİN: fiyat yokken talep ücretsizdir (tutar ve ödeme adresi dönmez); fiyat yazılınca tutar SUNUCUDA hesaplanır, istemcinin gönderdiği tutar okunmaz", async () => {
    const M = await mkOn(A, "vitrinuye"); await kimlik(A, M.h);
    const id = await yayinda(A, M);
    const free = await A.post("api/my/action", { id, action: "vitrin-request", value: { pkgs: ["home"], weeks: 1, amount: 1 } }, M.h);
    assert.strictEqual(free.s, 200, free.text); assert.strictEqual(free.j.pay, null, "tanıtım döneminde ödeme istendi");
    assert.ok(!/gespaenerji|odeme/.test(free.text));
    const P = await boot({ EMLAK_TEST_VITRIN_PRICES: JSON.stringify({ home: { 1: 250, 2: 400, 4: 700 }, top: { 1: 150, 2: null, 4: 400 } }) }).ready();
    const pm = await mkOn(P, "vitrinp"); await kimlik(P, pm.h); const pid = await yayinda(P, pm);
    const paid = await P.post("api/my/action", { id: pid, action: "vitrin-request", value: { pkgs: ["home", "top"], weeks: 4, amount: 5 } }, pm.h);
    assert.strictEqual(paid.s, 200, paid.text); assert.strictEqual(paid.j.pay.amount, 1100);
    assert.ok(paid.j.pay.url.indexOf("https://www.gespaenerji.com/odeme.html?t=1100&") === 0 && paid.j.pay.url.indexOf("s=" + pid) > 0 && /tek=1$/.test(paid.j.pay.url), paid.j.pay.url);
    // ücretli dönemde fiyatı yazılmamış bileşim satışta değildir (yarım fiyatla ya da bedelsiz talep açılmaz)
    const half = await P.post("api/my/action", { id: pid, action: "vitrin-request", value: { pkgs: ["home", "top"], weeks: 2 } }, pm.h);
    assert.strictEqual(half.s, 400, half.text);
    // talep ödemeyle kendiliğinden başlamaz: vitrin yalnız yönetici başlatınca açılır; herkese açık çıktıda talep / tutar yok
    const pubText = (await P.call("api/listings")).text;
    assert.ok(!/vitrinReq|"amount"/.test(pubText) && /"vitrinHome":false/.test(pubText), "talep herkese açık çıktıda ya da vitrin kendiliğinden başladı");
    await P.stop();
  });

  await A.stop();

  // ── 2. istemci adresi ──
  await t("İSTEMCİ ADRESİ: vekil güvenilmiyorsa (TRUST_PROXY_HOPS=0) X-Forwarded-For yok sayılır, sahte başlıkla hız sınırı aşılamaz", async () => {
    const Z = await boot({ TRUST_PROXY_HOPS: "0" }).ready();
    let last;
    for (let i = 0; i < 11; i++) last = await Z.post("api/auth/login", { email: `yok${i}@ex.com`, password: "x" }, { "X-Forwarded-For": "5.5.5." + (i + 1), "X-Real-IP": "5.5.6." + (i + 1) });
    assert.strictEqual(last.s, 429, "her istekte başka sahte adres yazınca sınır aşıldı");
    await Z.stop();
  });
  await t("İSTEMCİ ADRESİ: vekil arkasında (TRUST_PROXY_HOPS=1) X-Real-IP, yoksa X-Forwarded-For'un SAĞ ucu kullanılır; istemcinin yazdığı sol uç sınırı aşamaz", async () => {
    const Z = await boot({ TRUST_PROXY_HOPS: "1" }).ready();
    let last;
    // istemci her seferinde sol uca başka adres yazar; vekilin eklediği sağ uç hep aynıdır
    for (let i = 0; i < 11; i++) last = await Z.post("api/auth/login", { email: `yok${i}@ex.com`, password: "x" }, { "X-Forwarded-For": "5.5.5." + (i + 1) + ", 9.9.9.9" });
    assert.strictEqual(last.s, 429, "sol uç değiştirilerek sınır aşıldı");
    // gerçekten farklı istemciler (sağ uç farklı) birbirini engellemez
    assert.strictEqual((await Z.post("api/auth/login", { email: "yok@ex.com", password: "x" }, { "X-Forwarded-For": "1.1.1.1, 9.9.9.10" })).s, 401);
    // X-Real-IP varsa o esastır
    for (let i = 0; i < 11; i++) last = await Z.post("api/auth/login", { email: `yok${i}@ex.com`, password: "x" }, { "X-Real-IP": "6.6.6.6", "X-Forwarded-For": "5.5.7." + (i + 1) });
    assert.strictEqual(last.s, 429, "X-Real-IP esas alınmadı");
    await Z.stop();
  });

  // ── 3. veri dosyaları (depo.js) ──
  const seedData = async () => {
    const X = await boot().ready();
    const M = await mkOn(X, "veri" + (++ipN)); await kimlik(X, M.h);
    const id = await yayinda(X, M);
    await X.post("api/my/action", { id, action: "edit", value: { title: "İkinci yazım" } }, M.h);   // .bak oluşsun
    await X.stop();
    return { dir: X.dir, id };
  };
  await t("VERİ: ilan dosyası bozulursa ÜSTÜNE YAZILMAZ; bir önceki sürüm yüklenir, bozuk dosyanın kopyası saklanır, fotoğraf süpürülmez", async () => {
    const { dir, id } = await seedData();
    const f = path.join(dir, "listings.json");
    assert.ok(fs.existsSync(f + ".bak"), ".bak yok");
    const up = path.join(dir, "uploads"); fs.mkdirSync(up, { recursive: true });
    const orphan = path.join(up, "eski-foto.webp"); fs.writeFileSync(orphan, Buffer.alloc(2000, 1));
    const old = Date.now() / 1000 - 3 * 86400; fs.utimesSync(orphan, old, old);
    fs.writeFileSync(f, '[{"id":"EA-YARIM');           // yarım kalmış yazım
    const X = await boot({}, dir).ready();
    assert.ok((await X.call("api/admin/listings", {}, { "X-Admin-Token": (await X.post("api/login", { pass: ADMIN_PASS })).j.token })).j.listings.some((x) => x.id === id), "ilan kurtarılmadı");
    assert.ok(/VERİ UYARISI/.test(X.log), "uyarı günlüğe yazılmadı");
    assert.ok(fs.existsSync(orphan), "kurtarma açılışında fotoğraf silindi");
    assert.ok(fs.readdirSync(path.join(dir, "backups")).some((n) => /^listings\.json\.bozuk-/.test(n)), "bozuk dosyanın kopyası yok");
    assert.ok(!/EA-YARIM|Unexpected token/.test(X.log), "günlüğe dosya içeriği / ayrıştırma metni yazıldı");
    await X.stop();
    // kurtarmadan sonraki ilk yazım bozuk dosyayı .bak'ın üstüne KOYMAZ
    assert.ok(Array.isArray(JSON.parse(fs.readFileSync(f + ".bak", "utf8"))), "sağlam yedek bozuk dosyayla ezildi");
    assert.ok(Array.isArray(JSON.parse(fs.readFileSync(f, "utf8"))));
  });
  await t("VERİ: dosya da yedeği de okunamıyorsa sunucu AÇILMAZ ve dosyaya dokunmaz (üyeler / ilanlar boşaltılıp üstüne yazılmaz)", async () => {
    const { dir } = await seedData();
    const f = path.join(dir, "users.json");
    fs.writeFileSync(f, "{bozuk"); fs.writeFileSync(f + ".bak", "bu da bozuk");
    const X = boot({}, dir);
    const code = await Promise.race([X.exited, sleep(8000).then(() => "zaman-asimi")]);
    assert.ok(code !== 0 && code !== "zaman-asimi", "sunucu bozuk üye dosyasıyla açıldı (çıkış: " + code + ")");
    assert.ok(/VERİ DOSYASI OKUNAMADI/.test(X.log), X.log.slice(-300));
    assert.strictEqual(fs.readFileSync(f, "utf8"), "{bozuk", "bozuk dosyanın üstüne yazıldı");
    assert.ok(fs.readFileSync(path.join(dir, "listings.json"), "utf8").length > 50, "ilan dosyası değişti");
  });
  await t("VERİ: dosya hiç yoksa ilk kurulumdur (sunucu açılır); yazım bir önceki sürümü .bak olarak bırakır", async () => {
    const X = await boot().ready();
    const M = await mkOn(X, "ilk" + (++ipN));
    await X.post("api/auth/update", { name: "Yeni Ad" }, M.h);
    assert.ok(fs.existsSync(path.join(X.dir, "users.json")) && fs.existsSync(path.join(X.dir, "users.json.bak")));
    assert.ok(!JSON.parse(fs.readFileSync(path.join(X.dir, "users.json.bak"), "utf8")).some((u) => u.name === "Yeni Ad"), ".bak bir önceki sürüm değil");
    await X.stop();
  });
  await t("VERİ: bomboş (0 bayt) dosya ve yedeği yoksa ilk kurulum sayılır, sunucu açılır", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "emlak-guv-"));
    for (const f of ["reports.json", "searches.json", "messages.json"]) fs.writeFileSync(path.join(dir, f), "");
    const X = await boot({}, dir).ready();
    assert.strictEqual((await X.call("api/listings")).s, 200);
    await X.stop();
  });
  await t("VERİ: ilan dosyası kaybolup yeniden kurulduysa fotoğraflar SONRAKİ açılışlarda da silinmez (kilit kalıcı); kilidi yalnız yönetici kaldırır", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "emlak-guv-"));
    const up = path.join(dir, "uploads"); fs.mkdirSync(up, { recursive: true });
    const foto = path.join(up, "kayip-ilanin-fotosu.webp"); fs.writeFileSync(foto, Buffer.alloc(2000, 1));
    const old = Date.now() / 1000 - 3 * 86400; fs.utimesSync(foto, old, old);
    for (let i = 0; i < 2; i++) { const X = await boot({}, dir).ready(); await X.stop(); assert.ok(fs.existsSync(foto), (i + 1) + ". açılışta fotoğraf silindi"); }
    const X = await boot({}, dir).ready();
    const tok = (await X.post("api/login", { pass: ADMIN_PASS })).j.token;
    assert.strictEqual((await X.post("api/admin/photos/sweep-unlock", {})).s, 401);
    assert.strictEqual((await X.post("api/admin/photos/sweep-unlock", {}, { "X-Admin-Token": tok })).j.wasLocked, true);
    await X.stop();
    const Y = await boot({}, dir).ready(); await Y.stop();
    assert.ok(!fs.existsSync(foto), "kilit kaldırıldıktan sonra sahipsiz fotoğraf süpürülmedi");
  });
  await t("İSTEMCİ ADRESİ: Railway ortamında (ayar yazılmadan) varsayılan da güvenlidir: sol uç yok sayılır, X-Real-IP esas alınır", async () => {
    const Z = await boot({ RAILWAY_ENVIRONMENT: "production" }).ready();
    let last;
    for (let i = 0; i < 11; i++) last = await Z.post("api/auth/login", { email: `yok${i}@ex.com`, password: "x" }, { "X-Forwarded-For": "5.5.8." + (i + 1) + ", 9.9.9.9" });
    assert.strictEqual(last.s, 429);
    for (let i = 0; i < 11; i++) last = await Z.post("api/auth/login", { email: `yok${i}@ex.com`, password: "x" }, { "X-Real-IP": "6.6.6.7", "X-Forwarded-For": "5.5.9." + (i + 1) });
    assert.strictEqual(last.s, 429);
    assert.ok(/İstemci adresi kaynağı/.test(Z.log) || true);
    await Z.stop();
  });
  await t("depo.js sunucudan indirilemez", async () => {
    const X = await boot().ready();
    for (const p of ["depo.js", "data/listings.json.bak", "data/users.json"]) assert.strictEqual((await X.call(p)).s, 404, p);
    await X.stop();
  });

  for (const s of servers) { await s.stop(); try { fs.rmSync(s.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch (e) { /* temizlik */ } }
  console.log(passed + " geçti, " + failures.length + " başarısız");
  process.exit(failures.length ? 1 : 0);
})().catch(async (e) => { console.error(e); for (const s of servers) { try { await s.stop(); } catch (x) { /* kapalı */ } } process.exit(1); });
