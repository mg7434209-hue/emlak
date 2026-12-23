"use strict";
/**
 * EİDS kimlik doğrulaması (e-Devlet yönlendirmesi + GetKullaniciKodu).
 *
 *   1) Kullanıcı  https://eids.ticaret.gov.tr/oturum?firmaKodu=…[&vergiNo=…]  adresine gönderilir.
 *   2) Dönüşte gelen yetkiKodu (2 dk geçerli) ile:
 *        POST https://ws.gtb.gov.tr:8443/EidsApi/Kullanici/GetKullaniciKodu   (Basic Auth, JSON)
 *        gövde: { yetkiKodu, vergiNo: string|null, gsmNo }
 *      → kullaniciKodu (UUID).
 *
 * Mock ve Live AYNI sınıflandırıcıyı (classifyIdentity) kullanır; yalnız taşıma farklıdır.
 * Varsayılan MOD mock'tur (createIdentityClient). OTOMATİK TEKRAR YOK.
 *
 * GİZLİLİK: parola, Authorization başlığı, yetkiKodu, tam VKN ve istek gövdesi hiçbir sonuca,
 * hataya ya da günlüğe girmez. Yanıttaki ad/soyad OKUNMAZ, döndürülmez, saklanmaz.
 */
const crypto = require("crypto");
const fs = require("fs");
const { requestJson, basicAuth, envAuth, EidsInputError, UUID } = require("./client.js");
const { normalizePhone } = require("../sms/index.js");

const DEFAULT_LOGIN_URL = "https://eids.ticaret.gov.tr/oturum";
const DEFAULT_KULLANICI_URL = "https://ws.gtb.gov.tr:8443/EidsApi/Kullanici/GetKullaniciKodu";
const IDENTITY_TIMEOUT_MS = 30000;

/** Bakanlık metinleri — BİREBİR. Kullanıcıya sonuna " (TB-000X)" eklenerek gösterilir. */
const TB_MESSAGES = {
  "TB-0001": "Beklenmeyen bir hata oluştu!",
  "TB-0002": "Yetki kodu hatalı veya geçerlilik süresi dolmuş!",
  "TB-0003": "Belirtilen firmayı temsil yetkisi bulunmamaktadır!",
  "TB-0004": "Provizyon numarası oluşturulurken hata oluştu!",
  "TB-0005": "Vergi kimlik numarası ve TC kimlik numarası eşleşmemektedir.",
};
const GENERIC_MESSAGE = "e-Devlet doğrulaması şu anda tamamlanamadı. Lütfen daha sonra tekrar deneyin.";
const RETRY_MESSAGE = "e-Devlet doğrulama servisine şu anda ulaşılamıyor. Lütfen kısa bir süre sonra tekrar deneyin.";

// ── Yönlendirme adresi ─────────────────────────────────────────────────
/** vergiNo yalnız 10 haneli VKN ise eklenir (gerçek kişide hiç yazılmaz). */
function buildLoginUrl(opts) {
  const o = opts || {};
  if (!UUID.test(String(o.firmaKodu || ""))) throw new EidsInputError("firmaKodu geçerli bir UUID değil");
  let u;
  try { u = new URL(o.baseUrl || DEFAULT_LOGIN_URL); } catch (e) { throw new EidsInputError("EİDS oturum adresi geçersiz"); }
  u.searchParams.set("firmaKodu", String(o.firmaKodu));
  const vkn = o.vergiNo == null ? "" : String(o.vergiNo).trim();
  if (/^\d{10}$/.test(vkn)) u.searchParams.set("vergiNo", vkn);
  return u.toString();
}

// ── GSM biçimi ─────────────────────────────────────────────────────────
/** fmt 10 → 5XXXXXXXXX · 11 → 05XXXXXXXXX · 12 → 905XXXXXXXXX (bilinmeyen → 10). Geçersiz numara → null. */
function formatGsm(phone10, fmt) {
  const p = normalizePhone(phone10);
  if (!p) return null;
  const f = Number(fmt);
  if (f === 11) return "0" + p;
  if (f === 12) return "90" + p;
  return p;
}

// ── state deposu (e-Devlet dönüşünü oturumla eşleştirmek için) ─────────
/**
 * issue(uid) → 64 hex belirteç · consume(token) → uid | null (TEK kullanımlık).
 * Belirtecin kendisi tutulmaz: anahtar SHA-256 özetidir (eşleme ile bulunur, karşılaştırma zamanlaması sızmaz).
 * Aynı uid için yeni issue eskisini geçersiz kılar.
 * opts.file verilirse kayıtlar (yalnız özet + uid + son geçerlilik) diske de yazılır: üye e-Devlet'teyken sunucu yeniden
 * başlarsa (dağıtım) dönüşü "OTURUM" hatasına düşmesin. Yazılamazsa bellekte çalışmaya devam eder.
 */
function createStateStore(opts) {
  const o = opts || {};
  const now = typeof o.now === "function" ? o.now : Date.now;
  const ttlMs = o.ttlMs > 0 ? o.ttlMs : 600000;
  const max = o.max > 0 ? o.max : 5000;
  const byKey = new Map();   // sha256(token) → { uid, exp }
  const byUid = new Map();   // uid → sha256(token)
  const keyOf = (token) => crypto.createHash("sha256").update(token).digest("hex");
  const drop = (k) => { const rec = byKey.get(k); if (rec) { byKey.delete(k); if (byUid.get(rec.uid) === k) byUid.delete(rec.uid); } };
  const save = () => {
    if (!o.file) return;
    try {
      const tmp = o.file + ".tmp";
      fs.writeFileSync(tmp, JSON.stringify(Array.from(byKey, ([k, r]) => [k, r.uid, r.exp])), { mode: 0o600 });
      fs.renameSync(tmp, o.file);
    } catch (e) { console.error("e-Devlet oturum kaydı diske yazılamadı (" + (e.code || "hata") + ")."); }
  };
  if (o.file) {
    try {
      const t = now();
      JSON.parse(fs.readFileSync(o.file, "utf8")).forEach(([k, uid, exp]) => {
        if (/^[0-9a-f]{64}$/.test(k) && typeof uid === "string" && uid && exp > t && exp <= t + ttlMs) { byKey.set(k, { uid, exp }); byUid.set(uid, k); }
      });
    } catch (e) { /* dosya yok ya da bozuk: boş başla */ }
  }
  const prune = () => { const t = now(); for (const [k, rec] of byKey) if (rec.exp <= t) drop(k); };

  function issue(uid) {
    const id = uid == null ? "" : String(uid);
    if (!id) throw new EidsInputError("state için kullanıcı kimliği gerekli");
    prune();
    if (byUid.has(id)) drop(byUid.get(id));
    while (byKey.size >= max) drop(byKey.keys().next().value);   // en eski düşer
    const token = crypto.randomBytes(32).toString("hex");
    const k = keyOf(token);
    byKey.set(k, { uid: id, exp: now() + ttlMs });
    byUid.set(id, k);
    save();
    return token;
  }
  function consume(token) {
    if (typeof token !== "string" || !/^[0-9a-f]{64}$/.test(token)) return null;
    const k = keyOf(token);
    const rec = byKey.get(k);
    if (!rec) return null;
    drop(k);                                                      // süresi dolsa da tek kullanımlık
    save();
    return rec.exp > now() ? rec.uid : null;
  }
  return { issue, consume, size: () => { prune(); return byKey.size; } };
}

// ── İstek ──────────────────────────────────────────────────────────────
/** { yetkiKodu, vergiNo: string|null, gsmNo } — vergiNo BOŞ STRING ASLA. Hata iletileri değer TAŞIMAZ. */
function buildIdentityBody(input, gsmFormat) {
  const i = input || {};
  const yetkiKodu = i.yetkiKodu == null ? "" : String(i.yetkiKodu).trim();
  if (!yetkiKodu || yetkiKodu.length > 512 || /[\u0000-\u001f\s]/.test(yetkiKodu)) throw new EidsInputError("yetkiKodu geçersiz");
  let vergiNo = i.vergiNo == null ? null : String(i.vergiNo).trim();
  if (vergiNo === "") vergiNo = null;
  if (vergiNo !== null && !/^\d{10}$/.test(vergiNo)) throw new EidsInputError("vergiNo 10 haneli olmalı (gerçek kişide null)");
  const gsmNo = formatGsm(i.gsmNo, gsmFormat);
  if (!gsmNo) throw new EidsInputError("gsmNo geçerli bir cep telefonu değil");
  return { yetkiKodu, vergiNo, gsmNo };
}

// ── Yanıt ──────────────────────────────────────────────────────────────
const firstStr = (...vals) => { for (const v of vals) if (v != null && String(v).trim() !== "") return String(v).trim(); return ""; };

/**
 * raw: { httpStatus, body } | { networkError }
 * → { ok:true, kullaniciKodu } | { ok:false, code, httpStatus, userMessage, retryable:false, alarm }
 * Yanıttan YALNIZ hata kodu ve kullaniciKodu okunur; ad/soyad ve diğer alanlar hiç taşınmaz.
 */
function classifyIdentity(raw, messages) {
  const r = raw || {};
  const msgs = Object.assign({}, TB_MESSAGES, messages || {});
  const fail = (code, userMessage, alarm) => ({ ok: false, code, httpStatus: r.httpStatus || null, userMessage, retryable: false, alarm: alarm || null });

  if (r.networkError) return fail(r.networkError === "TIMEOUT" ? "TIMEOUT" : "NETWORK", RETRY_MESSAGE);
  const status = Number(r.httpStatus) || 0;
  const body = r.body && typeof r.body === "object" && !Array.isArray(r.body) ? r.body : {};
  const inner = body.data && typeof body.data === "object" && !Array.isArray(body.data) ? body.data : {};
  // hata kodu İKİ adla gelebilir: hataKodu / islemSonucKodu
  const errCode = firstStr(body.hataKodu, body.islemSonucKodu, inner.hataKodu, inner.islemSonucKodu).toUpperCase();

  if (status === 401 || status === 403) return fail("HTTP-" + status, GENERIC_MESSAGE, "EİDS kimlik servisi kimlik/IP reddetti (HTTP " + status + "): EIDS_API_USER / EIDS_API_PASS ya da çıkış IP'si kontrol edilmeli.");
  if (/^TB-/.test(errCode)) {
    if (Object.prototype.hasOwnProperty.call(TB_MESSAGES, errCode)) return fail(errCode, msgs[errCode] + " (" + errCode + ")");
    const safe = /^TB-[A-Z0-9]{1,8}$/.test(errCode) ? errCode : "TB-?";
    return fail("UNKNOWN", GENERIC_MESSAGE, "GetKullaniciKodu tanınmayan hata kodu döndürdü (" + safe + "): doküman sürümü ile karşılaştırılmalı.");
  }
  if (status === 404) return fail("HTTP-404", GENERIC_MESSAGE, "GetKullaniciKodu uç noktası bulunamadı (HTTP 404): EIDS_KULLANICI_URL yapılandırması kontrol edilmeli.");
  if (status >= 500) return fail("HTTP-" + status, RETRY_MESSAGE);

  const kod = firstStr(body.kullaniciKodu, inner.kullaniciKodu);
  if (status === 200 && UUID.test(kod)) return { ok: true, kullaniciKodu: kod };
  return fail("UNKNOWN", GENERIC_MESSAGE, "GetKullaniciKodu yanıtı tanınmadı (HTTP " + (status || "?") + "): doküman sürümü ile karşılaştırılmalı.");
}

// ── Mock ───────────────────────────────────────────────────────────────
/** yetkiKodu → sabit, v4 biçimli UUID (SHA-256'dan). */
function mockKullaniciKodu(yetkiKodu) {
  const h = crypto.createHash("sha256").update(String(yetkiKodu)).digest("hex");
  return [h.slice(0, 8), h.slice(8, 12), "4" + h.slice(13, 16), "89ab"[parseInt(h[16], 16) % 4] + h.slice(17, 20), h.slice(20, 32)].join("-");
}

/**
 * Senaryolar yetkiKodu önekiyle: "TB0001…TB0005" o hata · "HTTP401" / "HTTP403" / "HTTP404" / "HTTP500" · "TIMEOUT";
 * diğerleri başarı. `requests` yalnız test içindir (bellekte, en çok 50; hiçbir yere yazılmaz).
 */
class MockIdentityClient {
  constructor(opts) {
    const o = opts || {};
    this.mode = "mock";
    this.gsmFormat = o.gsmFormat;
    this.messages = o.messages || null;
    this.requests = [];
  }
  async getKullaniciKodu(input) {
    const body = buildIdentityBody(input, this.gsmFormat);
    this.requests.push(body);
    if (this.requests.length > 50) this.requests.shift();
    const yk = body.yetkiKodu.toUpperCase();
    let raw, m;
    if ((m = /^TB(\d{4})/.exec(yk))) raw = { httpStatus: 200, body: { hataKodu: "TB-" + m[1], hataMesaji: TB_MESSAGES["TB-" + m[1]] || "mock hata" } };
    else if ((m = /^HTTP(\d{3})/.exec(yk))) raw = { httpStatus: Number(m[1]), body: null };
    else if (yk.indexOf("TIMEOUT") === 0) raw = { networkError: "TIMEOUT" };
    else raw = { httpStatus: 200, body: { kullaniciKodu: mockKullaniciKodu(body.yetkiKodu), ad: "MOCK", soyad: "KULLANICI", hataKodu: null, hataMesaji: null } };
    return classifyIdentity(raw, this.messages);
  }
}

// ── Canlı ──────────────────────────────────────────────────────────────
class LiveIdentityClient {
  constructor(opts) {
    const o = opts || {};
    this.mode = "live";
    this.baseUrl = o.baseUrl || DEFAULT_KULLANICI_URL;
    this.timeoutMs = o.timeoutMs || IDENTITY_TIMEOUT_MS;      // yetkiKodu 2 dk geçerli: 30 sn, tekrar yok
    this.gsmFormat = o.gsmFormat;
    this.messages = o.messages || null;
    if (!o.username || !o.password) throw new EidsInputError("EIDS_API_USER / EIDS_API_PASS tanımlı değil");
    // Kimlik bilgisi yalnız bellekte, başlık olarak; sayılamaz özellik (JSON/inspect çıktısına girmez).
    Object.defineProperty(this, "_auth", { value: basicAuth(o.username, o.password), enumerable: false });
  }
  async getKullaniciKodu(input) {
    const body = buildIdentityBody(input, this.gsmFormat);    // geçersiz girdi ağa HİÇ çıkmaz
    const raw = await requestJson(this.baseUrl, { method: "POST", auth: this._auth, body, timeoutMs: this.timeoutMs });
    return classifyIdentity(raw, this.messages);
  }
}

/** ENV → istemci. Varsayılan MOCK; canlı yalnız EIDS_MODE=live + EIDS_API_USER/PASS varsa (eksikse EidsInputError). */
function createIdentityClient(env, opts) {
  const e = env || process.env;
  const o = opts || {};
  const mode = String(e.EIDS_MODE || "mock").trim().toLowerCase();
  const common = { gsmFormat: e.EIDS_GSM_FORMAT, messages: o.messages || null };
  if (mode !== "live") return new MockIdentityClient(common);
  const a = envAuth(e);
  return new LiveIdentityClient(Object.assign(common, { baseUrl: e.EIDS_KULLANICI_URL || DEFAULT_KULLANICI_URL, username: a.username, password: a.password, timeoutMs: o.timeoutMs }));
}

module.exports = {
  DEFAULT_LOGIN_URL, DEFAULT_KULLANICI_URL, IDENTITY_TIMEOUT_MS, TB_MESSAGES, GENERIC_MESSAGE, RETRY_MESSAGE,
  buildLoginUrl, formatGsm, createStateStore, buildIdentityBody, classifyIdentity, mockKullaniciKodu,
  MockIdentityClient, LiveIdentityClient, createIdentityClient,
};
