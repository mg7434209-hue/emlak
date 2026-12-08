"use strict";
/**
 * EİDS Araç API V2.2 — istemci çekirdeği.
 *
 *   POST https://ws.gtb.gov.tr:8443/EidsAracApi   (Basic Auth, JSON, utf-8)
 *   gövde: { firmaKod, kullaniciKodu, vergiNo|null, plakaNo, ilanNo|null }
 *
 * Taşınmaz istemcisiyle (eids/client.js) AYNI yapı: buildAracBody (istek), classifyArac
 * (yanıt → ortak sonuç biçimi; Mock ve Live aynı kodu kullanır), MockAracClient / LiveAracClient
 * (yalnız taşıma farklı). Varsayılan MOD mock'tur; canlı yalnız EIDS_MODE=live + tüm kimlik bilgileriyle.
 *
 * GİZLİLİK: Authorization başlığı, parola, tam VKN ve tam istek gövdesi bu dosyada hiçbir
 * çıktıya (sonuç, hata, günlük) girmez. Bu dosya hiçbir şey LOGLAMAZ.
 */
const { requestJson, basicAuth, envAuth, extractCodes, EidsInputError, UUID } = require("./client.js");

const DEFAULT_ARAC_URL = "https://ws.gtb.gov.tr:8443/EidsAracApi";
const PLAKA = /^\d{2}[A-Z]{1,3}\d{2,5}$/;

// ── Plaka ──────────────────────────────────────────────────────────────
/** "07 abc 123" → "07ABC123". Türkçe ı/İ/i → I (plakada noktalı İ yoktur). Geçersizse null. */
function normalizePlaka(raw) {
  if (raw == null) return null;
  const s = String(raw).replace(/[\s\-._]/g, "").replace(/[ıİi]/g, "I").toUpperCase();
  return PLAKA.test(s) ? s : null;
}
/** "07ABC123" → "07 ABC •••" (il kodu + harfler açık, rakamlar gizli; rakam SAYISI da sızmaz). Geçersizse null. */
function maskPlaka(p) {
  const n = normalizePlaka(p);
  if (!n) return null;
  const m = /^(\d{2})([A-Z]{1,3})/.exec(n);
  return m[1] + " " + m[2] + " •••";
}

// ── İstek ──────────────────────────────────────────────────────────────
function buildAracBody(input, firmaKod) {
  const i = input || {};
  if (!UUID.test(String(firmaKod || ""))) throw new EidsInputError("firmaKod geçerli bir UUID değil");
  if (!UUID.test(String(i.kullaniciKodu || ""))) throw new EidsInputError("kullaniciKodu geçerli bir UUID değil");
  const plakaNo = normalizePlaka(i.plakaNo);
  if (!plakaNo) throw new EidsInputError("plakaNo geçerli bir plaka değil");
  // vergiNo: gerçek kişide null. BOŞ STRING ASLA gönderilmez.
  let vergiNo = i.vergiNo == null ? null : String(i.vergiNo).trim();
  if (vergiNo === "") vergiNo = null;
  if (vergiNo !== null && !/^\d{10}$/.test(vergiNo)) throw new EidsInputError("vergiNo 10 haneli olmalı (gerçek kişide null)");
  let ilanNo = i.ilanNo == null ? null : String(i.ilanNo).trim();
  if (ilanNo === "") ilanNo = null;
  return { firmaKod: String(firmaKod), kullaniciKodu: String(i.kullaniciKodu), vergiNo, plakaNo, ilanNo };
}

// ── Yanıt ──────────────────────────────────────────────────────────────
function str(v) { return v == null || String(v).trim() === "" ? null : String(v).trim(); }
function yil(v) {
  const n = typeof v === "number" ? v : (typeof v === "string" && /^\d{4}$/.test(v.trim()) ? Number(v.trim()) : NaN);
  return Number.isInteger(n) && n > 0 ? n : null;
}
const GENERIC = (code) => "EİDS yetki doğrulaması şu anda yapılamıyor; teknik ekibimiz bilgilendirildi. İlanınız beklemede kalır, sizden bir işlem gerekmez (" + code + ").";

/**
 * raw: { httpStatus, body } ya da { networkError: "TIMEOUT"|"RESET"|"UNREACHABLE" }
 * Dönüş (eids/client.js classify ile AYNI biçim):
 *   { outcome, code, httpStatus, errCodes, data, retry, alarm, notifyUser, userMessage }
 * Hata kodu: `errors` içinde "ERR-" ile BAŞLAYAN öğe + tekil `hataKodu` alanı (gövdede ya da body.data'da).
 */
function classifyArac(raw) {
  const r = raw || {};
  const base = { httpStatus: r.httpStatus || null, errCodes: [], data: null, retry: "none", alarm: null, notifyUser: false, userMessage: null };
  const mk = (outcome, code, extra) => Object.assign({}, base, { outcome, code }, extra || {});

  if (r.networkError) {
    if (r.networkError === "UNREACHABLE") return mk("TRANSIENT", "NETWORK-UNREACHABLE", { retry: "backoff" });
    return mk("UNCERTAIN", r.networkError === "TIMEOUT" ? "ERR-TIMEOUT" : "NETWORK-RESET", { retry: "uncertain" });
  }
  const status = Number(r.httpStatus) || 0;
  const body = r.body && typeof r.body === "object" && !Array.isArray(r.body) ? r.body : null;
  const inner = body && body.data && typeof body.data === "object" && !Array.isArray(body.data) ? body.data : null;
  const codes = [];
  const add = (list) => { for (const c of list) if (codes.indexOf(c) < 0) codes.push(c); };
  if (body) { add(extractCodes(body.errors)); add(extractCodes(body.hataKodu)); }
  if (inner) { add(extractCodes(inner.errors)); add(extractCodes(inner.hataKodu)); }
  base.errCodes = codes;
  const has = (c) => codes.indexOf(c) >= 0;

  if (has("ERR-TIMEOUT") || status === 504) return mk("UNCERTAIN", has("ERR-TIMEOUT") ? "ERR-TIMEOUT" : "HTTP-504", { retry: "uncertain" });
  if (status === 401 || status === 403) {
    return mk("ADMIN_ALARM", "HTTP-" + status, { notifyUser: true, userMessage: GENERIC("HTTP-" + status), alarm: "EİDS Araç: kimlik/IP reddedildi (HTTP " + status + "): Basic Auth bilgisi ya da çıkış IP'si kontrol edilmeli." });
  }
  if (has("ERR-200")) return mk("REAUTH", "ERR-200", { notifyUser: true, userMessage: "e-Devlet (EİDS) kullanıcı doğrulamanız geçersiz görünüyor (ERR-200). Lütfen Hesabım sayfasından e-Devlet ile yeniden doğrulayın." });
  if (has("ERR-300")) return mk("REJECTED", "ERR-300", { notifyUser: true, userMessage: "Bu araç için ilan yetkiniz bulunamadı (ERR-300). Araç sahibinin e-Devlet üzerinden size ilan yetkisi vermesi gerekir." });
  if (has("ERR-400")) return mk("FIELD_ERROR", "ERR-400", { notifyUser: true, userMessage: "Vergi kimlik numarası uyuşmuyor (ERR-400). Hesabınızdaki vergi numarasını kontrol edip yeniden deneyin." });
  if (has("ERR-100")) {
    return mk("FIELD_ERROR", "ERR-100", { notifyUser: true, userMessage: "Araç bilgileriniz EİDS tarafından kabul edilmedi (ERR-100). Plakayı kontrol edip yeniden deneyin.", alarm: "EİDS Araç: istek modeli/firma kodu hatası (ERR-100): sorun plakada değilse EIDS_FIRMA_KODU ve istek alanları kontrol edilmeli." });
  }
  if (status === 404) return mk("ADMIN_ALARM", "HTTP-404", { notifyUser: true, userMessage: GENERIC("HTTP-404"), alarm: "EİDS Araç uç noktası bulunamadı (HTTP 404): EIDS_ARAC_URL yapılandırması kontrol edilmeli." });
  if (status >= 500) return mk("TRANSIENT", "HTTP-" + status, { retry: "backoff" });

  // Başarı: HTTP 200 + hata kodu yok + markaAdi dolu (gövdede ya da body.data içinde).
  if (status === 200 && body && !codes.length && (body.statusCode == null || Number(body.statusCode) === 200)) {
    const d = inner && str(inner.markaAdi) ? inner : (str(body.markaAdi) ? body : null);
    if (d) return mk("OK", "OK", { data: { markaAdi: str(d.markaAdi), ticariAdi: str(d.ticariAdi), modelYili: yil(d.modelYili), ilanSuresi: str(d.ilanSuresi) } });
  }
  const code = codes[0] || ("HTTP-" + (status || "?"));
  return mk("UNKNOWN", code, { alarm: "EİDS Araç yanıtı tanınmadı (" + code + "): doküman sürümü ile karşılaştırılmalı." });
}

// ── Mock ───────────────────────────────────────────────────────────────
const MOCK_FIRMA = "00000000-0000-4000-8000-000000000000";
const MOCK_ARAC = { markaAdi: "MOCK MARKA", ticariAdi: "MOCK MODEL", modelYili: 2020, ilanSuresi: null };
/**
 * Senaryolu plakalar; diğer tüm geçerli plakalar (ör. 07OK123) başarı döner.
 * Sözleşmedeki 99HTTP401 / 99HTTP500X2 / 99TIMEOUT adları plaka kalıbına UYMAZ (4+ harf); bunlar yalnız
 * mock'ta, doğrulama atlanarak tanınır. Sunucu doğrulamasından geçebilen eş değerleri de vardır
 * (99HTP401, 99HTP403, 99HTP404, 99HTP500, 99HTP504, 99TMO000).
 */
const MOCK_PLAKALAR = {
  "99ERR100": "err-100", "99ERR200": "err-200", "99ERR300": "err-300", "99ERR400": "err-400",
  "99HTTP401": "http-401", "99HTTP500X2": "500-iki-kez-sonra-ok", "99TIMEOUT": "hep-timeout",
  "99HTP401": "http-401", "99HTP403": "http-403", "99HTP404": "http-404", "99HTP500": "500-iki-kez-sonra-ok", "99HTP504": "504-sonra-ok", "99TMO000": "hep-timeout",
};
class MockAracClient {
  constructor(opts) {
    this.mode = "mock";
    this.scenarios = Object.assign({}, MOCK_PLAKALAR, (opts && opts.scenarios) || {});
    this.calls = new Map();   // ilanNo|plaka → çağrı sayısı ("…sonra-ok" senaryoları için)
    this.requests = [];       // testler için: gövdeler (yalnız mock'ta tutulur, hiçbir yere yazılmaz)
  }
  async check(input) {
    const i = input || {};
    // Kalıba uymayan senaryo plakası (99HTTP401…) yalnız burada, birebir eşleşirse kabul edilir.
    const loose = String(i.plakaNo == null ? "" : i.plakaNo).replace(/\s/g, "").toUpperCase();
    const special = !normalizePlaka(i.plakaNo) && Object.prototype.hasOwnProperty.call(this.scenarios, loose);
    const body = buildAracBody(special ? Object.assign({}, i, { plakaNo: "99MCK000" }) : i, MOCK_FIRMA);
    if (special) body.plakaNo = loose;
    this.requests.push(body);
    const key = (body.ilanNo || "") + "|" + body.plakaNo;
    const n = (this.calls.get(key) || 0) + 1;
    this.calls.set(key, n);
    const ok = () => ({ httpStatus: 200, body: { statusCode: 200, data: Object.assign({}, MOCK_ARAC) } });
    const err = (status, code) => ({ httpStatus: status, body: { statusCode: status, errors: [code + ": mock hata"] } });
    let raw;
    switch (this.scenarios[body.plakaNo] || "ok") {
      case "err-100": raw = err(400, "ERR-100"); break;
      case "err-200": raw = err(400, "ERR-200"); break;
      case "err-300": raw = err(400, "ERR-300"); break;
      case "err-400": raw = err(400, "ERR-400"); break;
      case "http-401": raw = { httpStatus: 401, body: null }; break;
      case "http-403": raw = { httpStatus: 403, body: null }; break;
      case "http-404": raw = { httpStatus: 404, body: null }; break;
      case "500-iki-kez-sonra-ok": raw = n <= 2 ? { httpStatus: 500, body: null } : ok(); break;
      case "504-sonra-ok": raw = n <= 1 ? { httpStatus: 504, body: null } : ok(); break;
      case "hep-timeout": raw = { networkError: "TIMEOUT" }; break;
      default: raw = ok();
    }
    return classifyArac(raw);
  }
}

// ── Canlı ──────────────────────────────────────────────────────────────
class LiveAracClient {
  constructor(opts) {
    const o = opts || {};
    this.mode = "live";
    this.baseUrl = o.baseUrl || DEFAULT_ARAC_URL;
    this.firmaKod = o.firmaKod;
    this.timeoutMs = o.timeoutMs || 300000;                 // istemci zaman aşımı 300 sn
    if (!UUID.test(String(this.firmaKod || ""))) throw new EidsInputError("EIDS_FIRMA_KODU geçerli bir UUID değil");
    if (!o.username || !o.password) throw new EidsInputError("EIDS_API_USER / EIDS_API_PASS tanımlı değil");
    // Kimlik bilgisi yalnız bellekte; sayılamaz (non-enumerable) → JSON.stringify/console.log'a düşmez.
    Object.defineProperty(this, "_auth", { value: basicAuth(o.username, o.password), enumerable: false });
  }
  async check(input) {
    const body = buildAracBody(input, this.firmaKod);       // geçersiz girdi ağa HİÇ çıkmaz
    return classifyArac(await requestJson(this.baseUrl, { auth: this._auth, body, timeoutMs: this.timeoutMs }));
  }
}

/** ENV → istemci. Varsayılan MOCK; canlı yalnız EIDS_MODE=live + firma kodu + API kimliği varsa (eksikse EidsInputError). */
function createAracClient(env) {
  const e = env || process.env;
  const mode = String(e.EIDS_MODE || "mock").trim().toLowerCase();
  if (mode !== "live") return new MockAracClient();
  const a = envAuth(e);
  return new LiveAracClient({ baseUrl: e.EIDS_ARAC_URL || DEFAULT_ARAC_URL, firmaKod: e.EIDS_FIRMA_KODU, username: a.username, password: a.password, timeoutMs: Number(e.EIDS_TIMEOUT_MS) || 300000 });
}

module.exports = { DEFAULT_ARAC_URL, normalizePlaka, maskPlaka, buildAracBody, classifyArac, MockAracClient, LiveAracClient, createAracClient, MOCK_PLAKALAR };
