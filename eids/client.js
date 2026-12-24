"use strict";
/**
 * EİDS Taşınmaz API V2.3 (Ekim 2026) — istemci çekirdeği.
 *
 *   POST https://ws.gtb.gov.tr:8443/EidsTasinmazAPI   (Basic Auth, JSON, utf-8)
 *   gövde: { firmaKod, kullaniciKodu, vergiNo|null, tasinmazId, ilanNo|null, yabanciUyrukluDogrulama? }
 *
 * Üç parça: buildBody (istek), classify (yanıt → sonuç; Mock ve Live AYNI kodu kullanır),
 * MockEidsClient / LiveEidsClient (yalnız taşıma farklı). Varsayılan MOD mock'tur;
 * Live, EIDS_MODE=live ve tüm kimlik bilgileri ENV'de varsa kurulur (createClient).
 *
 * GİZLİLİK: Authorization başlığı, parola, tam VKN ve tam istek gövdesi bu dosyada
 * hiçbir çıktıya (sonuç, hata, günlük) girmez. Sonuç nesnesi yalnız sınıflandırma taşır.
 */
const http = require("http");
const https = require("https");

const DEFAULT_URL = "https://ws.gtb.gov.tr:8443/EidsTasinmazAPI";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REJECT_MESSAGE = "Bu taşınmaz için ilan yetkiniz bulunamadı (ERR-004). Taşınmaz malikinin e-Devlet üzerinden (Ticaret Bakanlığı › EİDS Taşınmaz İlanı Yayınlama İzni) adınıza ya da işletmenize ilan yetkisi vermesi gerekir; yetki verildikten sonra yeniden deneyin.";
const GENERIC_MESSAGE = "EİDS doğrulaması şu anda tamamlanamıyor. Sorun bizden kaynaklanıyor; ekibimiz bilgilendirildi.";

class EidsInputError extends Error {
  constructor(message) { super(message); this.name = "EidsInputError"; }
}

// ── İstek ──────────────────────────────────────────────────────────────
function buildBody(input, firmaKod) {
  const i = input || {};
  if (!UUID.test(String(firmaKod || ""))) throw new EidsInputError("firmaKod geçerli bir UUID değil");
  if (!UUID.test(String(i.kullaniciKodu || ""))) throw new EidsInputError("kullaniciKodu geçerli bir UUID değil");
  const tid = typeof i.tasinmazId === "string" && /^\d+$/.test(i.tasinmazId.trim()) ? Number(i.tasinmazId.trim()) : i.tasinmazId;
  if (typeof tid !== "number" || !Number.isSafeInteger(tid) || tid <= 0) throw new EidsInputError("tasinmazId 0'dan büyük bir tam sayı olmalı");
  // vergiNo: gerçek kişide null. BOŞ STRING ASLA gönderilmez.
  let vergiNo = i.vergiNo == null ? null : String(i.vergiNo).trim();
  if (vergiNo === "") vergiNo = null;
  if (vergiNo !== null && !/^\d{10}$/.test(vergiNo)) throw new EidsInputError("vergiNo 10 haneli olmalı (gerçek kişide null)");
  let ilanNo = i.ilanNo == null ? null : String(i.ilanNo).trim();
  if (ilanNo === "") ilanNo = null;
  const body = { firmaKod: String(firmaKod), kullaniciKodu: String(i.kullaniciKodu), vergiNo, tasinmazId: tid, ilanNo };
  // yabancı uyruklu doğrulaması: yalnız işaretliyse (true) gönderilir; varsayılan gönderme/false
  if (i.yabanciUyrukluDogrulama === true) body.yabanciUyrukluDogrulama = true;
  return body;
}

// ── Yanıt ──────────────────────────────────────────────────────────────
// errors dizisinde "ERR-" ile BAŞLAYAN öğeyi ayrıştırır; metne ya da sıraya bağlanmaz.
function extractCodes(errors) {
  const list = Array.isArray(errors) ? errors : (errors == null ? [] : [errors]);
  const out = [];
  for (const it of list) {
    const s = String(typeof it === "string" ? it : (it && (it.code || it.kod || it.errorCode)) || "").trim();
    const m = /^ERR-[A-Z0-9]+/i.exec(s);
    if (m) out.push(m[0].toUpperCase());
  }
  return out;
}

function str(v) { return v == null || v === "" ? null : String(v); }
function normalizeData(d) {
  return { il: str(d.il), ilce: str(d.ilce), mahalle: str(d.mahalle), ada: str(d.ada), parsel: str(d.parsel), ilanSuresi: str(d.ilanSuresi) };
}

/**
 * raw: { httpStatus, body } ya da { networkError: "TIMEOUT"|"RESET"|"UNREACHABLE" }
 * Dönüş: { outcome, code, httpStatus, errCodes, data, retry, alarm, notifyUser, userMessage }
 *   outcome: OK | REJECTED | REAUTH | FIELD_ERROR | ADMIN_ALARM | TRANSIENT | UNCERTAIN | UNKNOWN
 *   retry:   "none" | "backoff" (500: artan aralık, en çok 3) | "uncertain" (504/zaman aşımı: 3-7-15 dk)
 */
function classify(raw) {
  const r = raw || {};
  const base = { httpStatus: r.httpStatus || null, errCodes: [], data: null, retry: "none", alarm: null, notifyUser: false, userMessage: null };
  const mk = (outcome, code, extra) => Object.assign({}, base, { outcome, code }, extra || {});

  if (r.networkError) {
    if (r.networkError === "UNREACHABLE") return mk("TRANSIENT", "NETWORK-UNREACHABLE", { retry: "backoff" });
    return mk("UNCERTAIN", r.networkError === "TIMEOUT" ? "ERR-TIMEOUT" : "NETWORK-RESET", { retry: "uncertain" });
  }
  const status = Number(r.httpStatus) || 0;
  const body = r.body && typeof r.body === "object" ? r.body : null;
  const codes = extractCodes(body && body.errors);
  base.errCodes = codes;
  const has = (c) => codes.indexOf(c) >= 0;

  if (has("ERR-TIMEOUT") || status === 504) return mk("UNCERTAIN", has("ERR-TIMEOUT") ? "ERR-TIMEOUT" : "HTTP-504", { retry: "uncertain" });
  if (status === 415) return mk("ADMIN_ALARM", "HTTP-415", { notifyUser: true, userMessage: GENERIC_MESSAGE, alarm: "EİDS isteğin biçimini reddetti (HTTP 415): Content-Type başlığı kontrol edilmeli (EIDS_CONTENT_TYPE)." });
  if (status === 401 || status === 403) return mk("ADMIN_ALARM", "HTTP-" + status, { notifyUser: true, userMessage: GENERIC_MESSAGE, alarm: "Kimlik/IP reddedildi (HTTP " + status + "): Basic Auth bilgisi ya da çıkış IP'si kontrol edilmeli." });
  if (has("ERR-002")) return mk("REAUTH", "ERR-002", { notifyUser: true, userMessage: "e-Devlet doğrulamanızın yenilenmesi gerekiyor (ERR-002). Hesabım sayfasından e-Devlet ile yeniden doğrulayın." });
  if (has("ERR-004")) return mk("REJECTED", "ERR-004", { notifyUser: true, userMessage: REJECT_MESSAGE });
  if (has("ERR-001")) return mk("ADMIN_ALARM", "ERR-001", { alarm: "EİDS firma kodu (ERR-001) reddedildi: EIDS_FIRMA_KODU kontrol edilmeli." });
  if (has("ERR-100")) return mk("FIELD_ERROR", "ERR-100", { notifyUser: true, userMessage: "Taşınmaz bilgilerinizde bir alan hatası var (ERR-100). Taşınmaz numarasını ve bilgileri kontrol edip yeniden deneyin.", alarm: null });
  if (has("ERR-101") || status === 404) return mk("ADMIN_ALARM", has("ERR-101") ? "ERR-101" : "HTTP-404", { notifyUser: true, userMessage: GENERIC_MESSAGE, alarm: "EİDS uç noktası bulunamadı (" + (has("ERR-101") ? "ERR-101" : "HTTP 404") + "): EIDS_API_URL yapılandırması kontrol edilmeli." });
  if (status >= 500) return mk("TRANSIENT", "HTTP-" + status, { retry: "backoff" });

  if (status === 200 && body && Number(body.statusCode) === 200 && body.data && typeof body.data === "object") {
    return mk("OK", "OK", { data: normalizeData(body.data) });
  }
  const code = codes[0] || ("HTTP-" + (status || "?"));
  return mk("UNKNOWN", code, { alarm: "EİDS yanıtı tanınmadı (" + code + "): doküman sürümü ile karşılaştırılmalı." });
}

// ilanSuresi: ISO 8601 tarih-saat ya da süre (P30D…). null/çözülemezse platform varsayılanı.
function resolvePublishUntil(ilanSuresi, nowMs, defaultDays) {
  const add = (ms) => new Date(nowMs + ms);
  const dflt = () => ({ date: add(defaultDays * 86400000), source: "default" });
  if (!ilanSuresi) return dflt();
  const s = String(ilanSuresi).trim();
  const m = /^P(?!$)(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(s);
  if (m) {
    const d = new Date(nowMs);
    d.setUTCFullYear(d.getUTCFullYear() + Number(m[1] || 0));
    d.setUTCMonth(d.getUTCMonth() + Number(m[2] || 0));
    d.setTime(d.getTime() + ((Number(m[3] || 0) * 7 + Number(m[4] || 0)) * 86400 + Number(m[5] || 0) * 3600 + Number(m[6] || 0) * 60 + Number(m[7] || 0)) * 1000);
    return { date: d, source: "eids" };
  }
  // Saat dilimi yazılmamış tarih TÜRKİYE saati sayılır (UTC+3); sunucu UTC çalışır. Aksi hâlde ilan izin verilen süreden 3 saat fazla yayında kalırdı.
  const zoned = /(Z|[+-]\d{2}:?\d{2})$/i.test(s);
  const iso = zoned ? s : (/^\d{4}-\d{2}-\d{2}$/.test(s) ? s + "T00:00:00+03:00" : (/^\d{4}-\d{2}-\d{2}T[\d:.]+$/.test(s) ? s + "+03:00" : s));
  const t = Date.parse(iso);
  return Number.isNaN(t) ? dflt() : { date: new Date(t), source: "eids" };
}

// ── Mock ───────────────────────────────────────────────────────────────
const MOCK_FIRMA = "00000000-0000-4000-8000-000000000000";
const MOCK_DATA = { il: "Antalya", ilce: "Manavgat", mahalle: "Örnek Mah.", ada: "1453", parsel: "7", ilanSuresi: null };
/** Elle deneme için senaryolu taşınmaz numaraları (9990001…9990012); diğerleri başarılı döner. */
const MOCK_SCENARIOS = {
  9990001: "ok-tarihli", 9990002: "err-002", 9990003: "timeout-sonra-ok", 9990004: "err-004", 9990005: "500-iki-kez-sonra-ok",
  9990006: "504-sonra-ok", 9990007: "http-401", 9990008: "err-101", 9990009: "err-100", 9990010: "err-001", 9990011: "hep-timeout", 9990012: "hep-500",
};
class MockEidsClient {
  constructor(opts) {
    this.mode = "mock";
    this.scenarios = Object.assign({}, MOCK_SCENARIOS, (opts && opts.scenarios) || {});
    this.calls = new Map();   // ilanNo|tasinmazId → çağrı sayısı ("…sonra-ok" senaryoları için)
    this.requests = [];       // testler için: gövdeler (yalnız mock'ta tutulur, hiçbir yere yazılmaz)
    // ilanSuresi senaryoları için saat (testler sahte saat verir; varsayılan gerçek saat)
    this.now = opts && typeof opts.now === "function" ? opts.now : Date.now;
  }
  async check(input) {
    const body = buildBody(input, MOCK_FIRMA);
    this.requests.push(body);
    const key = (body.ilanNo || "") + "|" + body.tasinmazId;
    const n = (this.calls.get(key) || 0) + 1;
    this.calls.set(key, n);
    const sc = this.scenarios[body.tasinmazId] || "ok";
    const ok = (extra) => ({ httpStatus: 200, body: { statusCode: 200, data: Object.assign({}, MOCK_DATA, extra || {}) } });
    const err = (status, code) => ({ httpStatus: status, body: { statusCode: status, errors: [code + ": mock hata"] } });
    let raw;
    switch (sc) {
      case "ok-kisa": raw = ok({ ilanSuresi: new Date(this.now() + 10 * 86400000).toISOString() }); break;
      case "ok-tarihli": raw = ok({ ilanSuresi: new Date(this.now() + 45 * 86400000).toISOString() }); break;
      case "err-002": raw = err(400, "ERR-002"); break;
      case "err-004": raw = err(400, "ERR-004"); break;
      case "err-101": raw = err(404, "ERR-101"); break;
      case "err-100": raw = err(400, "ERR-100"); break;
      case "err-001": raw = err(400, "ERR-001"); break;
      case "http-401": raw = { httpStatus: 401, body: null }; break;
      case "500-iki-kez-sonra-ok": raw = n <= 2 ? { httpStatus: 500, body: null } : ok(); break;
      case "504-sonra-ok": raw = n <= 1 ? { httpStatus: 504, body: null } : ok(); break;
      case "timeout-sonra-ok": raw = n <= 1 ? { networkError: "TIMEOUT" } : ok(); break;
      case "hep-timeout": raw = { networkError: "TIMEOUT" }; break;
      case "hep-500": raw = { httpStatus: 500, body: null }; break;
      default: raw = ok();
    }
    return classify(raw);
  }
}

// ── Canlı ──────────────────────────────────────────────────────────────
class LiveEidsClient {
  constructor(opts) {
    const o = opts || {};
    this.mode = "live";
    this.baseUrl = o.baseUrl || DEFAULT_URL;
    this.firmaKod = o.firmaKod;
    this.timeoutMs = o.timeoutMs || 300000;                 // V2.3: istemci zaman aşımı 300 sn
    // Kimlik bilgisi yalnız bellekte, başlık olarak; hiçbir çıktıya girmez.
    // (sayılamaz özellik: istemci nesnesi yanlışlıkla JSON'a/inspect'e düşse de görünmez)
    Object.defineProperty(this, "_auth", { value: basicAuth(o.username, o.password), enumerable: false });
    if (!UUID.test(String(this.firmaKod || ""))) throw new EidsInputError("EIDS_FIRMA_KODU geçerli bir UUID değil");
    if (!o.username || !o.password) throw new EidsInputError("EIDS_API_USER / EIDS_API_PASS tanımlı değil");
  }
  async check(input) {
    const body = buildBody(input, this.firmaKod);          // geçersiz girdi ağa HİÇ çıkmaz
    return classify(await this._post(body));
  }
  _post(body) { return requestJson(this.baseUrl, { auth: this._auth, body, timeoutMs: this.timeoutMs }); }
}

/**
 * Ortak JSON taşıma (taşınmaz, araç, kimlik istemcileri kullanır). Hiçbir şey LOGLAMAZ.
 * Dönüş: { httpStatus, body } ya da { networkError: "TIMEOUT"|"RESET"|"UNREACHABLE" }.
 * opts: { method = "POST", auth = "Basic …" | null, body = nesne | null, timeoutMs }
 */
const JSON_CONTENT_TYPE = (() => {
  const v = String(process.env.EIDS_CONTENT_TYPE || "").trim();
  return /^[\x20-\x7e]{1,100}$/.test(v) && !/[\r\n]/.test(v) ? v : "application/json";
})();
function requestJson(url, opts) {
  const o = opts || {};
  return new Promise((resolve) => {
    let done = false;
    let timer = null;
    const finish = (v) => { if (!done) { done = true; clearTimeout(timer); resolve(v); } };
    let u;
    try { u = new URL(url); } catch (e) { return finish({ networkError: "UNREACHABLE" }); }
    const lib = u.protocol === "http:" ? http : https;
    const payload = o.body == null ? null : Buffer.from(JSON.stringify(o.body), "utf8");
    const headers = { Accept: "application/json" };
    // Gövde her zaman UTF-8 JSON (RFC 8259). Başlık yalın "application/json": EİDS ağ geçidi
    // "; charset=utf-8" ekini HTTP 415 ile reddetti (17.12.2026 bağlantı testi). EIDS_CONTENT_TYPE ile değiştirilebilir.
    if (payload) { headers["Content-Type"] = o.contentType || JSON_CONTENT_TYPE; headers["Content-Length"] = payload.length; }
    if (o.auth) headers.Authorization = o.auth;
    const req = lib.request({
      method: o.method || "POST", hostname: u.hostname, port: u.port || (u.protocol === "http:" ? 80 : 443), path: u.pathname + u.search, headers,
    }, (res) => {
      const chunks = []; let size = 0;
      res.on("data", (c) => { size += c.length; if (size <= 1048576) chunks.push(c); });
      res.on("end", () => {
        let json = null;
        try { json = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch (e) { /* JSON değil */ }
        finish({ httpStatus: res.statusCode, body: json });
      });
      res.on("error", () => finish({ networkError: "RESET" }));
    });
    timer = setTimeout(() => { finish({ networkError: "TIMEOUT" }); req.destroy(); }, o.timeoutMs || 300000);
    req.on("error", (e) => {
      const c = e && e.code;
      finish({ networkError: (c === "ECONNREFUSED" || c === "ENOTFOUND" || c === "EAI_AGAIN" || c === "EHOSTUNREACH") ? "UNREACHABLE" : (c === "ETIMEDOUT" ? "TIMEOUT" : "RESET") });
    });
    req.end(payload || undefined);
  });
}
const basicAuth = (user, pass) => "Basic " + Buffer.from(String(user || "") + ":" + String(pass || "")).toString("base64");
/** ENV'den API kimliği: EIDS_API_USER / EIDS_API_PASS (eski ad EIDS_BASIC_* de okunur). */
const envAuth = (e) => ({ username: e.EIDS_API_USER || e.EIDS_BASIC_USER || "", password: e.EIDS_API_PASS || e.EIDS_BASIC_PASS || "" });

const HEALTH_URL = "https://ws.gtb.gov.tr:8443/EidsApi/health";
const PROBE_KULLANICI = "00000000-0000-4000-8000-000000000001";   // bağlantı testi: bilinçli olarak GEÇERSİZ kullanıcı kodu
/**
 * Yönetici "EİDS durumu" kartı. MOCK modda canlıya HİÇ istek atılmaz (benzetim döner).
 *   health()   → { mode, ok, httpStatus, ms, note }
 *   connTest() → { mode, result: "ok"|"auth"|"ip"|"other", label, httpStatus, code }
 *       ERR-002 = bağlantı tamam (kimlik ve IP kabul edildi, yalnız sahte kullanıcı kodu reddedildi)
 *       401 = şifre hatalı · 403 / zaman aşımı / erişilemedi = IP yetkisi yok
 */
function createDiagnostics(env) {
  const e = env || process.env;
  const mode = String(e.EIDS_MODE || "mock").trim().toLowerCase() === "live" ? "live" : "mock";
  const a = envAuth(e);
  const auth = basicAuth(a.username, a.password);
  async function health() {
    if (mode !== "live") return { mode, ok: true, httpStatus: 200, ms: 0, note: "MOCK — canlıya istek atılmadı" };
    const t0 = Date.now();
    const r = await requestJson(e.EIDS_HEALTH_URL || HEALTH_URL, { method: "GET", auth, timeoutMs: 15000 });
    const ms = Date.now() - t0;
    if (r.networkError) return { mode, ok: false, httpStatus: null, ms, note: r.networkError === "TIMEOUT" ? "Zaman aşımı (IP yetkisi olmayabilir)" : "Sunucuya ulaşılamadı" };
    return { mode, ok: r.httpStatus === 200, httpStatus: r.httpStatus, ms, note: r.httpStatus === 200 ? "Servis ayakta" : "HTTP " + r.httpStatus };
  }
  async function connTest() {
    if (mode !== "live") return { mode, result: "ok", label: "Bağlantı tamam (MOCK — canlıya istek atılmadı)", httpStatus: 400, code: "ERR-002" };
    if (!UUID.test(String(e.EIDS_FIRMA_KODU || "")) || !a.username || !a.password) return { mode, result: "other", label: "Yapılandırma eksik (EIDS_FIRMA_KODU / EIDS_API_USER / EIDS_API_PASS)", httpStatus: null, code: "CONFIG" };
    const body = buildBody({ kullaniciKodu: PROBE_KULLANICI, vergiNo: null, tasinmazId: 1, ilanNo: "BAGLANTI-TESTI" }, e.EIDS_FIRMA_KODU);
    const raw = await requestJson(e.EIDS_API_URL || DEFAULT_URL, { auth, body, timeoutMs: 30000 });
    const res = classify(raw);
    const out = (result, label) => ({ mode, result, label, httpStatus: res.httpStatus, code: res.code });
    if (res.errCodes.indexOf("ERR-002") >= 0) return out("ok", "Bağlantı tamam");
    // Faz 2 dokümanının (Kasım 2026) kodsuz metni: sahte kullanıcı kodu reddedildi = kimlik ve IP kabul edildi
    const errs = raw && raw.body && Array.isArray(raw.body.errors) ? raw.body.errors.map(String) : [];
    if (res.httpStatus === 400 && errs.some((x) => /Kullan[ıi]c[ıi]\s*Kodu\s*hatal/i.test(x))) return out("ok", "Bağlantı tamam");
    if (res.httpStatus === 401) return out("auth", "Şifre hatalı");
    if (res.httpStatus === 403 || res.outcome === "UNCERTAIN" || res.code === "NETWORK-UNREACHABLE") return out("ip", "IP yetkisi yok");
    if (res.code === "ERR-001") return out("other", "Firma kodu reddedildi (ERR-001)");
    if (res.httpStatus === 415) return out("other", "İstek biçimi reddedildi (HTTP 415: Content-Type)");
    return out("other", "Beklenmeyen yanıt (" + res.code + ")");
  }
  return { mode, health, connTest };
}

/** ENV → istemci. Varsayılan MOCK; canlı yalnız EIDS_MODE=live + tüm bilgiler varsa. */
function createClient(env) {
  const e = env || process.env;
  const mode = String(e.EIDS_MODE || "mock").trim().toLowerCase();
  if (mode !== "live") return new MockEidsClient();
  return new LiveEidsClient({
    baseUrl: e.EIDS_API_URL || DEFAULT_URL, firmaKod: e.EIDS_FIRMA_KODU,
    username: envAuth(e).username, password: envAuth(e).password, timeoutMs: Number(e.EIDS_TIMEOUT_MS) || 300000,
  });
}

module.exports = { DEFAULT_URL, REJECT_MESSAGE, GENERIC_MESSAGE, EidsInputError, buildBody, extractCodes, classify, resolvePublishUntil, MockEidsClient, LiveEidsClient, createClient, MOCK_SCENARIOS, UUID, requestJson, basicAuth, envAuth, createDiagnostics, HEALTH_URL, JSON_CONTENT_TYPE };
