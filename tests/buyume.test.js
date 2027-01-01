/**
 * İlan AI — büyüme araçları testi:  node tests/buyume.test.js  (npm test içinde)
 * Ziyaret kaynağı sayacı (çerezsiz, kişisel veri yok, robot hariç, üst sınırlı, yalnız yönetici okur, dışarı servis edilmez),
 * kayıt kaynağı toplamı (üyeye yazılmaz), IndexNow (YEREL saplama; gerçek dış adrese istek ATILMAZ), günlük özet satırı.
 */
"use strict";
const { spawn } = require("child_process");
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const assert = require("assert");

const ROOT = path.join(__dirname, "..");
const KEY = (fs.readFileSync(path.join(ROOT, "assets/config.js"), "utf8").match(/indexnow:\s*\{\s*key:\s*"([0-9a-f]{32})"/) || [])[1];
const PORT = 4300 + Math.floor(Math.random() * 90);
const BASE = `http://localhost:${PORT}/`;
const ADMIN_PASS = "buyume-test-pass-1";
const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";
const stamp = Date.now();

let passed = 0;
const failures = [];
async function t(name, fn) {
  try { await fn(); passed++; console.log("  ✓ " + name); }
  catch (e) { failures.push(name); console.log("  ✗ " + name + "\n      " + (e && e.message)); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const call = async (p, opts = {}, headers = {}, base = BASE) => {
  const r = await fetch(base + p, Object.assign({ headers: Object.assign({ "Content-Type": "application/json" }, headers), redirect: "manual" }, opts));
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch (e) { /* html */ }
  return { s: r.status, j: json, text, h: r.headers };
};
const post = (p, body, h, base) => call(p, { method: "POST", body: JSON.stringify(body) }, h, base);
const page = (p, h) => call(p, {}, Object.assign({ "User-Agent": UA, Accept: "text/html" }, h || {}));

function startServer(env, port) {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "emlak-buyume-"));
  const srv = spawn("node", ["server.js"], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"],
    env: Object.assign({}, process.env, { PORT: String(port), DATA_DIR: data, ADMIN_PASS, FX_AUTO: "0", EIDS_MODE: "mock", INDEXNOW: "", RAILWAY_ENVIRONMENT: "" }, env) });
  const o = { srv, data, log: "" };
  srv.stdout.on("data", (d) => { o.log += d; }); srv.stderr.on("data", (d) => { o.log += d; });
  o.stop = () => new Promise((res) => { srv.on("exit", res); srv.kill("SIGTERM"); setTimeout(res, 3000); });
  return o;
}
async function ready(port) {
  for (let i = 0; i < 80; i++) { try { const r = await fetch(`http://localhost:${port}/api/ai/status`); if (r.ok) return; } catch (e) { /* henüz değil */ } await sleep(250); }
  throw new Error("Sunucu açılmadı");
}

(async () => {
  // IndexNow YEREL saplama: gelen istekleri toplar; yanıt kodu değiştirilebilir
  const stub = { hits: [], code: 200 };
  const stubSrv = http.createServer((req, res) => {
    let b = ""; req.on("data", (d) => { b += d; });
    req.on("end", () => { stub.hits.push({ method: req.method, url: req.url, ct: req.headers["content-type"], body: b }); res.writeHead(stub.code); res.end(); });
  });
  await new Promise((r) => stubSrv.listen(0, "127.0.0.1", r));
  const STUB = `http://127.0.0.1:${stubSrv.address().port}/indexnow`;

  const A = startServer({
    LISTINGS_PUBLISH_ENABLED: "true", EIDS_ALLOW_MOCK_PUBLISH: "1", SMS_TEST_ECHO: "1",
    INDEXNOW: "1", INDEXNOW_URL: STUB, INDEXNOW_DEBOUNCE_MS: "300", INDEXNOW_TICK_MS: "100",
    OZET_ILK_MS: "800", OZET_ARALIK_MS: "1500", KAYNAK_FLUSH_MS: "60000",
  }, PORT);
  const done = async (code) => { try { await A.stop(); } catch (e) { /* kapalı */ } try { stubSrv.close(); } catch (e) { /* kapalı */ } try { fs.rmSync(A.data, { recursive: true, force: true }); } catch (e) { /* temizlik */ } process.exit(code); };
  try { await ready(PORT); } catch (e) { console.log(A.log); return done(1); }
  console.log(`İlan AI büyüme testi (port ${PORT})`);

  const adm = (await post("api/login", { pass: ADMIN_PASS })).j.token, hAdm = { "X-Admin-Token": adm };
  const report = async () => (await call("api/admin/kaynak", {}, hAdm)).j;
  const total = (rep, key, kind = "ziyaret") => ((rep.son7[kind].find((x) => x.kaynak === key) || {}).n) || 0;

  // ── Kaynak sayacı ──
  await t("kaynak: k kodu, yönlendiren alan adı kovaları, doğrudan; site içi gezinme sayılmaz", async () => {
    const before = await report();
    await page("/?k=wa");
    await page("/ilanlar.html", { Referer: "https://www.google.com/" });
    await page("/ilanlar.html", { Referer: "https://chatgpt.com/" });
    await page("/", { Referer: "https://l.instagram.com/?u=x" });
    await page("/ilanlar.html");
    await page("/", { Referer: `http://localhost:${PORT}/ilanlar.html` });          // kendi sitemiz: ignore
    await page("/", { Referer: "android-app://com.google.android.googlequicksearchbox" });
    // TikTok: site ve alt alan adları + Android uygulama yönlendirenleri tek kovada
    for (const ref of ["https://www.tiktok.com/", "https://vm.tiktok.com/ZGabc/", "android-app://com.zhiliaoapp.musically", "android-app://com.ss.android.ugc.trill/"]) await page("/", { Referer: ref });
    await page("/", { Referer: "https://tiktok.com.ornek.example/" });               // benzer adlı başka alan adı TikTok değildir
    const r = await report();
    const d = (k) => total(r, k) - total(before, k);
    assert.strictEqual(d("k:wa"), 1); assert.strictEqual(d("google"), 2); assert.strictEqual(d("yapay-zeka"), 1);
    assert.strictEqual(d("instagram"), 1); assert.strictEqual(d("direkt"), 1);
    assert.strictEqual(d("tiktok"), 4, "tiktok kovası"); assert.strictEqual(d("diger"), 1);
    assert.ok(!r.son7.ziyaret.some((x) => /localhost/.test(x.kaynak)), "site içi kaynak sayılmış");
  });
  await t("kaynak: TikTok ve Instagram uygulama içi tarayıcısı robot sayılmaz; tanıtım kodu (tt-bio) kendi satırında sayılır", async () => {
    const before = await report();
    const TT = "Mozilla/5.0 (Linux; Android 12; SM-A525F Build/SP1A.210812.016; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/110.0.5481.153 Mobile Safari/537.36 trill_2022803040 JsSdk/1.0 NetType/WIFI Channel/googleplay AppName/trill app_version/28.3.4 ByteLocale/tr-TR Region/TR BytedanceWebview/d8a21c6";
    const IG = "Mozilla/5.0 (iPhone; CPU iPhone OS 16_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 300.0.0.29.110 (iPhone13,2; iOS 16_5; tr_TR; tr; scale=3.00; 1170x2532; 500000000)";
    await page("/ucretsiz-ilan-ver.html?k=tt-bio", { "User-Agent": TT });
    await page("/ucretsiz-ilan-ver.html?k=ig-bio", { "User-Agent": IG });
    const r = await report();
    assert.strictEqual(total(r, "k:tt-bio") - total(before, "k:tt-bio"), 1, "TikTok uygulama içi tarayıcısı sayılmadı");
    assert.strictEqual(total(r, "k:ig-bio") - total(before, "k:ig-bio"), 1, "Instagram uygulama içi tarayıcısı sayılmadı");
  });
  await t("kaynak adları (yalnız gösterim): her kova ve her paylaşım / tanıtım kodunun okunur adı config'te; yönetim paneli adları config'ten okur", async () => {
    const keep = [global.window, global.localStorage, global.EMLAK];
    global.window = global; global.localStorage = { getItem: () => null, setItem: () => {} };
    new Function(fs.readFileSync(path.join(ROOT, "assets/config.js"), "utf8"))();
    const S = global.EMLAK.config.sources; global.window = keep[0]; global.localStorage = keep[1]; global.EMLAK = keep[2];
    assert.ok(S.buckets.includes("tiktok") && S.hosts.some((h) => h[0] === "tiktok"), "tiktok kovası tanımlı değil");
    for (const h of S.hosts) assert.ok(S.buckets.includes(h[0]), h[0] + " kovası buckets listesinde yok");
    for (const b of S.buckets.concat(["bilinmiyor", "diger-kod"])) assert.ok(S.bucketLabels[b], b + " kovasının adı yok");
    const need = { "ig-bio": /Instagram/, "tt-bio": /TikTok/, "ig-reklam": /Instagram/, "fb-reklam": /Facebook/, "tt-reklam": /TikTok/, "google-reklam": /Google/, yt: /YouTube/, brosur: /Broşür/,
      qr: /QR/, wa: /WhatsApp/, fb: /Facebook/, ig: /Instagram/, x: /X/, tg: /Telegram/, kopya: /Kopyalanan/, paylas: /paylaşım/i, "4taraf": /^4taraf alan adı yönlendirmesi$/ };
    for (const [k, re] of Object.entries(need)) { assert.ok(S.codeRe.test(k), k + " kod kuralına uymuyor"); assert.ok(re.test(S.labels[k] || ""), k + " adı: " + S.labels[k]); }
    for (const c of Object.values(S.codes)) assert.ok(S.labels[c], "paylaşım kodu " + c + " için ad yok");
    for (const k of Object.keys(S.labels)) assert.ok(S.codeRe.test(k), "ad tablosundaki " + k + " kod kuralına uymuyor");
    const adminJs = fs.readFileSync(path.join(ROOT, "assets/sayfa-admin.js"), "utf8");
    assert.ok(/sources \|\| \{\}\)\.labels/.test(adminJs) && /sources \|\| \{\}\)\.bucketLabels/.test(adminJs) && /"Kod: " \+ k\.slice\(2\)/.test(adminJs), "yönetim paneli adları config'ten okumuyor / bilinmeyen kod ham görünmüyor");
  });
  await t("kaynak: robotlar, tarayıcı olmayan istemciler, HEAD ve önceden yükleme sayılmaz", async () => {
    const before = await report();
    const bots = ["Googlebot/2.1 (+http://www.google.com/bot.html)", "Mozilla/5.0 (compatible; bingbot/2.0)", "curl/8.0", "node", "Mozilla/5.0 AppleWebKit/537.36 (compatible; GPTBot/1.0)",
      "WhatsApp/2.23.20 A", "Mozilla/5.0 (Linux; Android 10) HeadlessChrome/120", "python-requests/2.31", ""];
    for (const ua of bots) await call("/?k=botdeneme", {}, { "User-Agent": ua, Accept: "text/html" });
    await call("/?k=headdeneme", { method: "HEAD" }, { "User-Agent": UA });
    await call("/?k=onyukleme", {}, { "User-Agent": UA, "Sec-Purpose": "prefetch" });
    await call("/?k=iframe", {}, { "User-Agent": UA, "Sec-Fetch-Dest": "iframe" });
    const r = await report();
    for (const c of ["k:botdeneme", "k:headdeneme", "k:onyukleme", "k:iframe"]) assert.strictEqual(total(r, c), total(before, c), c + " sayılmış");
    assert.strictEqual(r.son7.ziyaret.length, before.son7.ziyaret.length);
  });
  await t("kaynak: geçersiz k kodu saklanmaz (yönlendirene düşer); günlük farklı kod sayısı sınırlı", async () => {
    await page("/?k=" + encodeURIComponent("<script>alert(1)</script>"), { Referer: "https://www.bing.com/search?q=x" });
    await page("/?k=" + "a".repeat(40), { Referer: "https://www.bing.com/" });
    for (let i = 0; i < 45; i++) await page("/?k=kod" + i);
    const r = await report();
    assert.ok(total(r, "bing") >= 2, "geçersiz kodlar yönlendirene düşmedi");
    assert.ok(!r.son7.ziyaret.some((x) => /script|aaaaaaaa/.test(x.kaynak)), "geçersiz kod saklanmış");
    const codes = r.son7.ziyaret.filter((x) => x.kaynak.indexOf("k:") === 0).length;
    assert.ok(codes <= 30, "farklı kod sayısı " + codes);
    assert.ok(total(r, "diger-kod") >= 1, "taşan kodlar diger-kod'da toplanmadı");
  });
  await t("kaynak: yalnız yönetici okur; dosya dışarı servis edilmez", async () => {
    assert.strictEqual((await call("api/admin/kaynak")).s, 401);
    assert.strictEqual((await call("api/admin/kaynak", {}, { "X-Admin-Token": "yanlis" })).s, 401);
    for (const p of ["kaynak.json", "data/kaynak.json", "buyume.js", "indexnow-durum.json", "data/indexnow-durum.json"]) assert.strictEqual((await call(p)).s, 404, p);
  });
  await t("k= ilan ve kategori sayfasının canonical adresini değiştirmez", async () => {
    for (const p of ["/ilan.html?id=EA999&k=wa", "/manavgat-satilik-villa?k=qr", "/ilanlar.html?k=kopya"]) {
      const r = await page(p);
      const cans = r.text.match(/<link rel="canonical" href="[^"]*"/g) || [];
      assert.ok(!cans.some((c) => /[?&]k=/.test(c)), p + " canonical: " + cans.join(" "));
      assert.ok(!/<meta property="og:url" content="[^"]*[?&]k=/.test(r.text), p + " og:url k taşıyor");
    }
  });

  // ── Kayıt kaynağı toplamı ──
  const reg = (tag, extra, ip) => post("api/auth/register", Object.assign({ name: "Gizli Üye " + tag, email: `${tag}${stamp}@ex.com`, phone: "05321112233", password: "Sifre12345!", consent: true }, extra || {}), { "X-Forwarded-For": ip });
  await t("kayıt kaynağı: günlük toplama eklenir, üyeye ve dosyaya yazılmaz; geçersiz değer 'bilinmiyor'", async () => {
    const before = await report();
    assert.strictEqual((await reg("a", { src: "k:qr" }, "9.9.1.1")).s, 200);
    assert.strictEqual((await reg("b", { src: "google" }, "9.9.1.2")).s, 200);
    assert.strictEqual((await reg("c", { src: "<x>" }, "9.9.1.3")).s, 200);
    assert.strictEqual((await reg("d", {}, "9.9.1.4")).s, 200);
    assert.strictEqual((await reg("e", { src: "tiktok" }, "9.9.1.5")).s, 200);
    assert.strictEqual((await reg("f", { src: "k:tt-reklam" }, "9.9.1.6")).s, 200);
    const r = await report(), d = (k) => total(r, k, "kayit") - total(before, k, "kayit");
    assert.strictEqual(d("k:qr"), 1); assert.strictEqual(d("google"), 1); assert.strictEqual(d("bilinmiyor"), 2);
    assert.strictEqual(d("tiktok"), 1, "tiktok kayıt kovası"); assert.strictEqual(d("k:tt-reklam"), 1);
    const users = fs.readFileSync(path.join(A.data, "users.json"), "utf8");
    assert.ok(!/"src"|k:qr/.test(users), "kaynak üyeye yazılmış");
  });

  // ── IndexNow ──
  const kimlik = async (h) => {
    const P = (p, b) => fetch(BASE + p, { method: "POST", headers: Object.assign({ "Content-Type": "application/json" }, h), body: JSON.stringify(b || {}) });
    const o = await (await P("api/my/phone/otp")).json();
    assert.strictEqual((await P("api/my/phone/verify", { code: o.devCode })).status, 200);
    const st = await P("api/eids/start"), sj = await st.json();
    const ck = String(st.headers.get("set-cookie") || "").split(";")[0];
    const cb = await fetch(BASE + sj.url.slice(1), { redirect: "manual", headers: { Cookie: ck } });
    assert.strictEqual(cb.status, 302);
  };
  const daire = (no, title) => ({ segment: "emlak", category: "satilik", kind: "daire", kindLabel: "Daire", city: "Antalya", district: "Manavgat", price: 4000000, m2: 120, rooms: "3+1",
    title, desc: "açıklama", photos: [], seller: { name: "Test", type: "sahibinden" }, details: { tasinmazNo: no } });
  const adminListing = async (id) => (await call("api/admin/listings", {}, hAdm)).j.listings.find((x) => x.id === id);
  async function yayinla(id, h) {
    let l = await adminListing(id);
    if (l.status !== "active" && !(l.eidsCheck && l.eidsCheck.state === "EIDS_BEKLIYOR")) await post("api/my/action", { id, action: "eids-submit" }, h);
    for (let i = 0; i < 60 && l.status !== "active"; i++) { await sleep(60); l = await adminListing(id); }
    assert.strictEqual(l.status, "active", JSON.stringify(l.eidsCheck));
  }
  const waitHit = async (n) => { for (let i = 0; i < 60 && stub.hits.length < n; i++) await sleep(100); };
  const M = (await reg("m", {}, "9.9.2.1")).j, hM = { "X-User-Token": M.token };
  let lid;
  await kimlik(hM);
  await t("IndexNow: anahtar dosyası kökte ve anahtar config ile aynı", async () => {
    assert.ok(KEY, "config'te anahtar yok");
    const r = await call(KEY + ".txt"); assert.strictEqual(r.s, 200); assert.strictEqual(r.text.trim(), KEY);
  });
  await t("IndexNow: yayına giren ilan + mağaza adresi tek toplu istekle bildirilir (biçim, anahtar, host)", async () => {
    const mk = await post("api/listings", daire("9990001", "IndexNow Dairesi"), hM); assert.strictEqual(mk.s, 200, JSON.stringify(mk.j)); lid = mk.j.id;
    stub.hits.length = 0;
    await yayinla(lid, hM); await waitHit(1);
    assert.strictEqual(stub.hits.length, 1, "bildirim gelmedi (" + stub.hits.length + ")");
    const h = stub.hits[0], b = JSON.parse(h.body);
    assert.strictEqual(h.method, "POST"); assert.ok(/application\/json/.test(h.ct));
    assert.strictEqual(b.host, "www.ilanai.info"); assert.strictEqual(b.key, KEY); assert.strictEqual(b.keyLocation, "https://www.ilanai.info/" + KEY + ".txt");
    assert.ok(b.urlList.includes("https://www.ilanai.info/ilan.html?id=" + lid), JSON.stringify(b.urlList));
    assert.ok(b.urlList.some((u) => /^https:\/\/www\.ilanai\.info\/magaza\.html\?u=/.test(u)), "mağaza adresi yok");
    assert.ok(b.urlList.length <= 100 && b.urlList.every((u) => u.startsWith("https://www.ilanai.info/")));
    assert.ok(!/localhost|127\.0\.0\.1/.test(h.body));
  });
  await t("IndexNow: yayından çıkan ilan da bildirilir; hatalı yanıt yayını bozmaz, son sonuç yönetici kartında", async () => {
    stub.hits.length = 0; stub.code = 500;
    assert.strictEqual((await post("api/admin/action", { id: lid, action: "reject" }, hAdm)).s, 200);
    await waitHit(1);
    assert.ok(JSON.parse(stub.hits[0].body).urlList.includes("https://www.ilanai.info/ilan.html?id=" + lid), "çıkan ilan bildirilmedi");
    await sleep(300);
    const ix = (await report()).indexnow;
    assert.strictEqual(ix.enabled, true); assert.strictEqual(ix.last.status, 500); assert.strictEqual(ix.last.ok, false); assert.ok(ix.last.count >= 1 && ix.last.at);
    // 500 yanıtı sürerken yeni ilan yine yayına girer (yayın kapısı IndexNow'a bağlı değil)
    const mk2 = await post("api/listings", daire("9900112233", "İkinci IndexNow Dairesi"), hM); assert.strictEqual(mk2.s, 200, JSON.stringify(mk2.j));
    await yayinla(mk2.j.id, hM);
    stub.code = 200;
  });
  await t("ilan silme nedeni: yalnız yayındaki ilanda ve tanımlı nedenle günlük toplama eklenir; ilana/üyeye yazılmaz", async () => {
    const sayi = async (id) => (((await report()).bugun.kaldirma || []).find((x) => x.kaynak === id) || { n: 0 }).n;
    const once = await sayi("burada");
    const a = await post("api/listings", daire("9900445566", "Silinecek Daire"), hM); assert.strictEqual(a.s, 200, JSON.stringify(a.j));
    await yayinla(a.j.id, hM);
    assert.strictEqual((await post("api/my/action", { id: a.j.id, action: "remove", value: "burada" }, hM)).s, 200);
    assert.strictEqual(await sayi("burada"), once + 1);
    // tanımsız neden ve yayında olmayan ilan sayılmaz
    const b2 = await post("api/listings", daire("9900778899", "Nedensiz Daire"), hM); await yayinla(b2.j.id, hM);
    assert.strictEqual((await post("api/my/action", { id: b2.j.id, action: "remove", value: "<b>uydurma</b>" }, hM)).s, 200);
    const tum = (await report()).bugun.kaldirma || [];
    assert.ok(tum.every((x) => ["burada", "baska", "vazgecti"].indexOf(x.kaynak) >= 0), "tanımsız neden sayıldı: " + JSON.stringify(tum));
    assert.strictEqual(await sayi("burada"), once + 1);
    const u = JSON.parse(fs.readFileSync(path.join(A.data, "users.json"), "utf8"));
    assert.ok(!/kaldirma|"burada"/.test(JSON.stringify(u)), "neden üyeye yazıldı");
  });
  await t("IndexNow: varsayılan KAPALI (env yok) ve INDEXNOW=0 kapatır; saplamaya istek gitmez", async () => {
    await sleep(900);                 // ana sunucunun bekleyen bildirimi (önceki test) önce gelsin
    stub.hits.length = 0;
    const B = startServer({ LISTINGS_PUBLISH_ENABLED: "true", EIDS_ALLOW_MOCK_PUBLISH: "1", INDEXNOW_URL: STUB }, PORT + 100);
    const C = startServer({ LISTINGS_PUBLISH_ENABLED: "true", EIDS_ALLOW_MOCK_PUBLISH: "1", INDEXNOW_URL: STUB, INDEXNOW: "0", RAILWAY_ENVIRONMENT: "production" }, PORT + 101);
    const D = startServer({ EIDS_MODE: "mock", INDEXNOW: "1", INDEXNOW_URL: STUB }, PORT + 102);   // yayın kilitli → kapalı
    try {
      for (const [srv, port] of [[B, PORT + 100], [C, PORT + 101], [D, PORT + 102]]) {
        await ready(port);
        const tok = (await post("api/login", { pass: ADMIN_PASS }, {}, `http://localhost:${port}/`)).j.token;
        const r = (await call("api/admin/kaynak", {}, { "X-Admin-Token": tok }, `http://localhost:${port}/`)).j;
        assert.strictEqual(r.indexnow.enabled, false, "port " + port + " açık");
      }
      await sleep(400);
      assert.strictEqual(stub.hits.length, 0, "kapalıyken dış istek gitti");
    } finally { await B.stop(); await C.stop(); await D.stop(); [B, C, D].forEach((x) => fs.rmSync(x.data, { recursive: true, force: true })); }
  });

  // ── Sosyal profiller → site şeması sameAs (config.company.social; burada yalnız test değişkeniyle doldurulur) ──
  await t("sosyal profiller: doluyken geçerli adresler site şemasının sameAs alanında, geçersizler yok; boşken sameAs hiç yazılmaz", async () => {
    const kurum = (html) => [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([^<]*)<\/script>/g)].map((m) => JSON.parse(m[1])).find((x) => x["@id"] === "https://www.ilanai.info/#kurum");
    const bos = kurum((await page("/")).text);
    assert.ok(bos && !("sameAs" in bos), "boşken sameAs yazılmış");
    const social = { instagram: "https://www.instagram.com/ornek.hesap", tiktok: "https://www.tiktok.com/@ornek.hesap", facebook: "http://www.facebook.com/ornekhesap",
      youtube: "https://evil.example/youtube.com/@ornek", x: "javascript:alert(1)", linkedin: "https://www.linkedin.com/company/ornek" };
    const E = startServer({ EMLAK_TEST_SOCIAL: JSON.stringify(social) }, PORT + 103);
    try {
      await ready(PORT + 103);
      for (const p of ["", "rehber.html", "ucretsiz-ilan-ver.html", "ilanlar.html"]) {
        const k = kurum((await call(p, {}, { "User-Agent": UA, Accept: "text/html" }, `http://localhost:${PORT + 103}/`)).text);
        assert.deepStrictEqual(k && k.sameAs, [social.instagram, social.tiktok], p + ": sameAs");
      }
      // alt bilgi bağlantıları sunucuda basılmaz (app.js enjekte eder): sunulan HTML'de sosyal adres yalnız şemada geçer
      const html = (await call("rehber.html", {}, { "User-Agent": UA, Accept: "text/html" }, `http://localhost:${PORT + 103}/`)).text;
      assert.ok(!/footer-social/.test(html) && !/facebook\.com\/ornekhesap|evil\.example|linkedin|javascript:alert/.test(html), "geçersiz adres sayfaya sızdı");
    } finally { await E.stop(); fs.rmSync(E.data, { recursive: true, force: true }); }
  });

  // ── Günlük özet satırı ──
  await t("günlük özet: tek satır, yalnız sayılar; ad, e-posta, telefon, başlık, ilan no, jeton YOK", async () => {
    const lastLine = () => A.log.split("\n").filter((x) => x.startsWith("GUNLUK-OZET ")).pop() || "";
    const ready2 = () => { try { const d = JSON.parse(lastLine().slice(12)).ilan.durum; return d.active >= 1 && d.rejected >= 1; } catch (e) { return false; } };
    for (let i = 0; i < 80 && !ready2(); i++) await sleep(100);
    const line = lastLine();
    assert.ok(line, "özet satırı yok");
    const o = JSON.parse(line.slice("GUNLUK-OZET ".length));
    assert.strictEqual(A.log.split("\n").filter((x) => x.startsWith("GUNLUK-OZET ")).every((x) => x.indexOf("\n") < 0), true);
    for (const k of ["tarih", "uye", "ilan", "vitrinTalebi", "acikSikayet", "mesajSon24sa", "acilis", "kayitKaynak", "fotoMB"]) assert.ok(k in o, k + " yok");
    assert.ok(o.uye.toplam >= 5 && o.uye.son24sa >= 5 && o.uye.son24saTur.bireysel >= 5);
    assert.ok(o.ilan.durum.active >= 1 && o.ilan.durum.rejected >= 1 && o.ilan.son24saYayina >= 1);
    assert.ok(o.acilis.bugun["k:wa"] >= 1 && o.kayitKaynak.bugun.google >= 1);
    assert.ok(o.acilis.bugun.tiktok >= 4 && o.kayitKaynak.bugun.tiktok >= 1, "özet satırı tiktok kovasını taşımıyor");
    for (const secret of ["Gizli Üye", "@ex.com", "05321112233", "IndexNow Dairesi", lid, M.token, "Sifre12345", adm, "9990001", "X-User-Token"]) assert.ok(!line.includes(secret), "özet satırı şunu içeriyor: " + secret);
    assert.ok(!/[\w.-]+@[\w.-]+/.test(line), "e-posta biçimi var");
    const flat = JSON.stringify(o).replace(/"[^"]*":/g, "");
    assert.ok(!/"[A-Za-z]{6,}"/.test(flat.replace(/"(active|pending|rejected|bireysel|emlak_isletmesi|galeri)"/g, "")), "sayı olmayan değer: " + flat);
  });
  await t("çerez politikası yeni sessionStorage anahtarını sayar", async () => {
    const c = fs.readFileSync(path.join(ROOT, "cerez-politikasi.html"), "utf8");
    assert.ok(c.includes("emlakai.src"));
  });

  // ── Kapanışta boşaltma + dosya içeriği ──
  await t("SIGTERM'de sayaç dosyaya yazılır; dosyada IP, tarayıcı adı, adres, ad/e-posta yok", async () => {
    await A.stop();
    const f = path.join(A.data, "kaynak.json");
    assert.ok(fs.existsSync(f), "kaynak.json yok");
    const raw = fs.readFileSync(f, "utf8"), j = JSON.parse(raw);
    const days = Object.keys(j);
    assert.ok(days.length >= 1 && days.every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)));
    days.forEach((d) => Object.keys(j[d]).forEach((k) => { assert.ok(/^(kayit:|kaldirma:)?(k:[a-z0-9-]{1,24}|[a-z-]{1,24})$/.test(k), "beklenmeyen anahtar " + k); assert.ok(Number.isInteger(j[d][k]) && j[d][k] > 0); }));
    assert.ok(!/Mozilla|Chrome|127\.0\.0\.1|::1|localhost|google\.com|@|Gizli/i.test(raw), "dosyada kişisel/ayırt edici veri: " + raw.slice(0, 200));
    assert.ok(Object.keys(j[days[0]]).filter((k) => k.indexOf("k:") === 0).length <= 30);
  });

  console.log(`\n${passed} geçti, ${failures.length} başarısız`);
  if (failures.length) { console.log("Başarısız: " + failures.join(" | ")); console.log("\nSunucu günlüğü (son 15 satır):\n" + A.log.split("\n").slice(-15).join("\n")); }
  done(failures.length ? 1 : 0);
})();
