"use strict";
/**
 * SMS + tek kullanımlık kod (OTP) — telefon doğrulaması.
 *
 *   normalizePhone(raw)      → "5XXXXXXXXX" | null
 *   createSmsProvider(env)   → { mode, configured, echo, send(phone10, text), outbox? }
 *   createOtp({ provider, now, secret, config }) → { request, verify, peek, size }
 *
 * Canlı gönderim yalnız EIDS_MODE=live + SMS_PROVIDER=netgsm|verimor + SMS_API_USER/PASS/SENDER üçü
 * birlikte verildiğinde açılır (NetgsmSmsProvider / VerimorSmsProvider). Başka her durumda gerçek gönderim YOK.
 * Arayüz tek noktadan (createSmsProvider) kurulur; başka sağlayıcı aynı send() sözleşmesiyle eklenir.
 *
 * GİZLİLİK: kod konsola/günlüğe YAZILMAZ, sonuç ve hata nesnelerine girmez. Bellekte yalnız
 * HMAC özeti tutulur (kodun kendisi değil). Kod yalnız sağlayıcıya verilen SMS metnindedir
 * (mock'ta `outbox`; testler oradan okur).
 */
const crypto = require("crypto");

// ── Telefon ────────────────────────────────────────────────────────────
/** "0532 123 45 67", "+90 532-123-45-67", "905321234567" → "5321234567"; geçersizse null. */
function normalizePhone(raw) {
  if (raw == null) return null;
  const s = String(raw).trim();
  if (!s || /[^\d\s\-().+]/.test(s) || s.lastIndexOf("+") > 0) return null;
  let d = s.replace(/\D/g, "");
  if (d.length === 14 && d.indexOf("0090") === 0) d = d.slice(4);
  else if (d.length === 12 && d.indexOf("90") === 0) d = d.slice(2);
  else if (d.length === 11 && d[0] === "0") d = d.slice(1);
  return /^5\d{9}$/.test(d) ? d : null;
}

// ── Sağlayıcı ──────────────────────────────────────────────────────────
const OUTBOX_MAX = 50;

/** Mock: hiçbir yere göndermez; son 50 iletiyi `outbox` dizisinde tutar. Konsola KOD YAZMAZ. */
class MockSmsProvider {
  constructor(opts) {
    const o = opts || {};
    this.mode = "mock";
    this.configured = !!o.configured;   // SMS_API_USER/PASS/SENDER üçü de var mı (yalnız bilgi)
    this.echo = !!o.echo;               // yalnız test: SMS_TEST_ECHO=1 (sunucu kodu devCode olarak dönebilir)
    this.sender = o.sender || null;
    this.outbox = [];
  }
  async send(phone10, text) {
    const to = normalizePhone(phone10);
    if (!to) return { ok: false, error: "Telefon numarası geçersiz." };
    this.outbox.push({ to, text: String(text == null ? "" : text), at: Date.now() });
    if (this.outbox.length > OUTBOX_MAX) this.outbox.splice(0, this.outbox.length - OUTBOX_MAX);
    return { ok: true };
  }
}

/** Canlı kipte sağlayıcı yokken: gönderim yapılmaz, "gönderildi" DENMEZ. */
class UnconfiguredSmsProvider {
  constructor(opts) {
    this.mode = "unconfigured";
    this.configured = !!(opts && opts.configured);
    this.echo = false;
  }
  async send() { return { ok: false, error: "SMS gönderimi henüz yapılandırılmadı. Lütfen daha sonra tekrar deneyin." }; }
}

// ── Netgsm (OTP SMS) ───────────────────────────────────────────────────
const NETGSM_OTP_URL = "https://api.netgsm.com.tr/sms/send/otp";
const NETGSM_TIMEOUT_MS = 10000;
/** Netgsm dönüş kodu → yönetici için kısa açıklama (kullanıcıya GÖSTERİLMEZ). */
const NETGSM_CODES = {
  "20": "mesaj metni hatalı veya çok uzun",
  "30": "kullanıcı adı/şifre hatalı, API yetkisi yok ya da IP kısıtı",
  "40": "gönderici adı (SMS başlığı) tanımlı değil",
  "41": "gönderici adı (SMS başlığı) tanımlı değil",
  "50": "alıcı numarası hatalı",
  "60": "hesapta OTP SMS paketi tanımlı değil",
  "70": "parametre hatası",
  "80": "sorgulama/gönderim sınırı aşıldı",
  "85": "aynı numaraya kısa sürede tekrar gönderim sınırı",
  "100": "Netgsm sistem hatası",
};
const xmlEsc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const cdata = (v) => "<![CDATA[" + String(v == null ? "" : v).split("]]>").join("]]]]><![CDATA[>") + "]]>";

/**
 * Netgsm OTP SMS (XML POST). Kimlik bilgileri yalnız gizli alanlarda tutulur (JSON/inspect'te görünmez).
 * send() sonucunda ve hata metninde SMS metni (kod) YER ALMAZ. Kullanıcıya genel hata; nedeni
 * `lastError` alanında yönetici durum ekranı için (kod numarası + açıklama, gizli değer yok).
 */
class NetgsmSmsProvider {
  constructor(opts) {
    const o = opts || {};
    this.mode = "netgsm";
    this.configured = true;
    this.echo = false;
    this.sender = o.sender;
    this.lastError = null;          // { at, code, reason } — gizli değer içermez
    Object.defineProperty(this, "_cred", { value: { user: String(o.user), pass: String(o.pass) }, enumerable: false });
    Object.defineProperty(this, "_url", { value: o.url || NETGSM_OTP_URL, enumerable: false });
    Object.defineProperty(this, "_fetch", { value: o.fetch || (typeof fetch === "function" ? fetch : null), enumerable: false });
    Object.defineProperty(this, "_timeout", { value: o.timeoutMs || NETGSM_TIMEOUT_MS, enumerable: false });
  }
  _fail(code, reason) {
    this.lastError = { at: Date.now(), code: code == null ? null : String(code), reason };
    // Günlüğe yalnız sağlayıcının hata kodu + açıklaması (telefon, kod, kimlik bilgisi YAZILMAZ)
    console.error("SMS gönderilemedi (" + this.mode + "): " + (code == null ? "-" : String(code)) + " · " + reason);
    return { ok: false, error: "SMS gönderilemedi. Lütfen biraz sonra tekrar deneyin." };
  }
  async send(phone10, text) {
    const to = normalizePhone(phone10);
    if (!to) return { ok: false, error: "Telefon numarası geçersiz." };
    if (!this._fetch) return this._fail(null, "fetch yok (Node 18+ gerekli)");
    const body = '<?xml version="1.0" encoding="UTF-8"?>' +
      "<mainbody><header>" +
      "<usercode>" + xmlEsc(this._cred.user) + "</usercode>" +
      "<password>" + xmlEsc(this._cred.pass) + "</password>" +
      "<msgheader>" + xmlEsc(this.sender) + "</msgheader>" +
      "</header><body>" +
      "<msg>" + cdata(text) + "</msg>" +
      "<no>" + to + "</no>" +
      "</body></mainbody>";
    const ac = typeof AbortController === "function" ? new AbortController() : null;
    const timer = ac ? setTimeout(() => ac.abort(), this._timeout) : null;
    let raw;
    try {
      const res = await this._fetch(this._url, {
        method: "POST",
        headers: { "Content-Type": "application/xml; charset=utf-8" },
        body,
        signal: ac ? ac.signal : undefined,
      });
      raw = await res.text();
      if (!res.ok) return this._fail("HTTP " + res.status, "Netgsm HTTP " + res.status);
    } catch (e) {
      return this._fail(null, e && e.name === "AbortError" ? "Netgsm zaman aşımı" : "Netgsm bağlantı hatası");
    } finally {
      if (timer) clearTimeout(timer);
    }
    // Yanıt: <xml><main><code>0</code><jobID>…</jobID></main></xml>; bazı hesaplarda düz metin "00 …" / "30".
    const m = /<code>\s*(\d+)\s*<\/code>/i.exec(raw || "") || /^\s*(\d{1,3})\b/.exec(raw || "");
    const code = m ? String(Number(m[1])) : null;
    if (code === "0") { this.lastError = null; return { ok: true }; }
    return this._fail(code, code && NETGSM_CODES[code] ? NETGSM_CODES[code] : "Netgsm beklenmeyen yanıt");
  }
}

// ── Verimor (SMS API v2, JSON) ─────────────────────────────────────────
const VERIMOR_URL = "https://sms.verimor.com.tr/v2/send.json";
const VERIMOR_TIMEOUT_MS = 10000;
/** Verimor 400 yanıt metni → yönetici için kısa açıklama (kullanıcıya GÖSTERİLMEZ). */
const VERIMOR_CODES = {
  INVALID_JSON: "istek gövdesi geçersiz",
  MISSING_DESTINATION_ADDRESS: "alıcı numarası eksik",
  INVALID_DESTINATION_ADDRESS: "alıcı numarası hatalı",
  INVALID_SOURCE_ADDRESS: "SMS başlığı tanımlı değil veya onaylanmamış",
  MESSAGE_TOO_LONG: "mesaj metni çok uzun",
  INVALID_PERIOD: "geçerlilik süresi hatalı",
  INVALID_DELIVERY_TIME: "gönderim zamanı hatalı",
  INVALID_DATACODING: "karakter kodlaması hatalı",
  INVALID_UTF8: "mesaj metni geçersiz karakter içeriyor",
  MISSING_IYS_BRAND_CODE: "İYS marka kodu eksik (ticari ileti olarak gönderilmiş)",
  FORBIDDEN_MESSAGE: "mesaj içeriği reddedildi",
  INSUFFICIENT_CREDITS: "hesapta yeterli SMS kredisi yok",
  MESSAGE_COUNT_LIMIT_EXCEEDED: "gönderim sınırı aşıldı",
};
// GSM 03.38 dışı Türkçe harfler (ş ğ ı İ Ş Ğ) Türkçe kodlama ister; diğer harfler standart.
const needsTurkish = (t) => /[şğıİŞĞ]/.test(String(t || ""));
const needsUnicode = (t) => /[^\x0a\x0d\x20-\x7eçÇöÖüÜşŞğĞıİâÂîÎûÛéÉ£¥èùìòØøÅåÆæßÄÑÜà§¤@$]/.test(String(t || ""));

/**
 * Verimor SMS (JSON POST, OTP = is_commercial:false). Kimlik bilgileri gizli alanlarda tutulur.
 * Başarı: HTTP 200 + kampanya no (düz sayı). Hata: 400 + hata kodu metni, 401 kullanıcı/şifre veya
 * IP izni (Verimor OİM'de API IP'leri tanımlanmalı), 429 hız sınırı.
 */
class VerimorSmsProvider {
  constructor(opts) {
    const o = opts || {};
    this.mode = "verimor";
    this.configured = true;
    this.echo = false;
    this.sender = o.sender;
    this.lastError = null;          // { at, code, reason } — gizli değer içermez
    Object.defineProperty(this, "_cred", { value: { user: String(o.user).replace(/\D/g, ""), pass: String(o.pass) }, enumerable: false });
    Object.defineProperty(this, "_url", { value: o.url || VERIMOR_URL, enumerable: false });
    Object.defineProperty(this, "_fetch", { value: o.fetch || (typeof fetch === "function" ? fetch : null), enumerable: false });
    Object.defineProperty(this, "_timeout", { value: o.timeoutMs || VERIMOR_TIMEOUT_MS, enumerable: false });
  }
  _fail(code, reason) {
    this.lastError = { at: Date.now(), code: code == null ? null : String(code), reason };
    // Günlüğe yalnız sağlayıcının hata kodu + açıklaması (telefon, kod, kimlik bilgisi YAZILMAZ)
    console.error("SMS gönderilemedi (" + this.mode + "): " + (code == null ? "-" : String(code)) + " · " + reason);
    return { ok: false, error: "SMS gönderilemedi. Lütfen biraz sonra tekrar deneyin." };
  }
  async send(phone10, text) {
    const to = normalizePhone(phone10);
    if (!to) return { ok: false, error: "Telefon numarası geçersiz." };
    if (!this._fetch) return this._fail(null, "fetch yok (Node 18+ gerekli)");
    const datacoding = needsUnicode(text) ? "2" : needsTurkish(text) ? "1" : "0";
    const body = JSON.stringify({
      username: this._cred.user,
      password: this._cred.pass,
      source_addr: this.sender,
      valid_for: "00:10",
      datacoding,
      is_commercial: false,
      messages: [{ msg: String(text == null ? "" : text), dest: "90" + to }],
    });
    const ac = typeof AbortController === "function" ? new AbortController() : null;
    const timer = ac ? setTimeout(() => ac.abort(), this._timeout) : null;
    let raw, status;
    try {
      const res = await this._fetch(this._url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        signal: ac ? ac.signal : undefined,
      });
      status = res.status;
      raw = String((await res.text()) || "").trim();
    } catch (e) {
      return this._fail(null, e && e.name === "AbortError" ? "Verimor zaman aşımı" : "Verimor bağlantı hatası");
    } finally {
      if (timer) clearTimeout(timer);
    }
    if (status === 200 && /^\d+$/.test(raw)) { this.lastError = null; return { ok: true }; }
    if (status === 401) {
      const ip = /IP/i.test(raw);
      return this._fail("HTTP 401", ip ? "Verimor: API IP izni tanımlı değil (OİM > API ayarları)" : "Verimor: API kullanıcı adı/şifresi hatalı");
    }
    if (status === 429) return this._fail("HTTP 429", "Verimor: dakikalık istek sınırı aşıldı");
    const m = /\b([A-Z][A-Z0-9_]{3,})\b/.exec(raw);
    const code = m && VERIMOR_CODES[m[1]] ? m[1] : null;
    if (code) return this._fail(code, "Verimor: " + VERIMOR_CODES[code]);
    return this._fail("HTTP " + status, "Verimor beklenmeyen yanıt (HTTP " + status + ")");
  }
}

/**
 * ENV → sağlayıcı:
 *   - varsayılan: mock (outbox'a yazar, kimseye göndermez)
 *   - EIDS_MODE=live + SMS_PROVIDER=netgsm|verimor + SMS_API_USER/PASS/SENDER: o firma ile gerçek gönderim
 *   - EIDS_MODE=live, yukarıdakiler eksik ve SMS_TEST_ECHO≠1: "unconfigured" (kimseye ulaşmayacak
 *     bir kod için "gönderildi" denmesin)
 *   - SMS_TEST_ECHO=1 her zaman mock'u seçer (yalnız test; canlıda AÇMAYIN)
 * İsteğe bağlı: SMS_API_URL (yalnız test/saplama için firma adresini değiştirir).
 */
function createSmsProvider(env, opts) {
  const e = env || process.env;
  const o = opts || {};
  const configured = !!(e.SMS_API_USER && e.SMS_API_PASS && e.SMS_SENDER);
  const echo = String(e.SMS_TEST_ECHO || "") === "1";
  const live = String(e.EIDS_MODE || "mock").trim().toLowerCase() === "live";
  const which = String(e.SMS_PROVIDER || "").trim().toLowerCase();
  if (live && !echo) {
    if (configured && which === "netgsm") {
      return new NetgsmSmsProvider({ user: e.SMS_API_USER, pass: e.SMS_API_PASS, sender: e.SMS_SENDER, url: e.SMS_API_URL, fetch: o.fetch });
    }
    if (configured && which === "verimor") {
      return new VerimorSmsProvider({ user: e.SMS_API_USER, pass: e.SMS_API_PASS, sender: e.SMS_SENDER, url: e.SMS_API_URL, fetch: o.fetch });
    }
    return new UnconfiguredSmsProvider({ configured });
  }
  return new MockSmsProvider({ configured, echo, sender: e.SMS_SENDER || null });
}

// ── OTP ────────────────────────────────────────────────────────────────
const OTP_DEFAULTS = {
  brand: "İlan AI",
  site: "",                // SMS sonuna eklenen site adı (ör. "ilanai.info"); başlık firma unvanı olduğunda kullanıcı kaynağı görsün
  ttlMs: 5 * 60000,        // kod 5 dk geçerli
  resendMs: 60000,         // tekrar gönderim 60 sn bekleme
  maxAttempts: 5,          // en çok 5 yanlış deneme
  maxPerHour: 5,           // uid başına saatte en çok 5 gönderim
  maxEntries: 10000,       // bellek sınırı
};
const HOUR = 3600000;

function createOtp(opts) {
  const o = opts || {};
  const provider = o.provider;
  if (!provider || typeof provider.send !== "function") throw new Error("createOtp: provider gerekli");
  const now = typeof o.now === "function" ? o.now : Date.now;
  // secret verilmezse süreç ömürlü rastgele anahtar (özetler zaten yalnız bellekte)
  const key = o.secret ? Buffer.from(String(o.secret), "utf8") : crypto.randomBytes(32);
  const cfg = Object.assign({}, OTP_DEFAULTS, o.config || {});
  const codes = new Map();   // uid → { hash, phone, exp, wrong }
  const sends = new Map();   // uid → [gönderim zamanları] (son 1 saat)

  const digest = (uid, phone, code) => crypto.createHmac("sha256", key).update(uid + "\n" + phone + "\n" + code).digest();
  const secs = (ms) => Math.max(1, Math.ceil(ms / 1000));

  function prune(t) {
    for (const [uid, rec] of codes) if (rec.exp <= t) codes.delete(uid);
    for (const [uid, list] of sends) {
      const live = list.filter((x) => t - x < HOUR);
      if (live.length) sends.set(uid, live); else sends.delete(uid);
    }
    while (codes.size > cfg.maxEntries) codes.delete(codes.keys().next().value);
    while (sends.size > cfg.maxEntries) sends.delete(sends.keys().next().value);
  }

  async function request(uid, phone10) {
    const id = uid == null ? "" : String(uid);
    const phone = normalizePhone(phone10);
    if (!id) return { ok: false, error: "Oturum bulunamadı." };
    if (!phone) return { ok: false, error: "Geçerli bir cep telefonu numarası girin." };
    const t = now();
    prune(t);
    const list = sends.get(id) || [];
    const last = list.length ? list[list.length - 1] : null;
    if (last != null && t - last < cfg.resendMs) {
      const wait = secs(cfg.resendMs - (t - last));
      return { ok: false, error: "Yeni kod istemek için " + wait + " saniye bekleyin.", retryAfterSec: wait };
    }
    if (list.length >= cfg.maxPerHour) {
      const wait = secs(HOUR - (t - list[0]));
      return { ok: false, error: "Çok fazla kod istediniz. Lütfen daha sonra tekrar deneyin.", retryAfterSec: wait };
    }
    const code = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
    // yeni kod eskisini geçersiz kılar; bellekte yalnız özet
    codes.set(id, { hash: digest(id, phone, code), phone, exp: t + cfg.ttlMs, wrong: 0 });
    let res;
    try { res = await provider.send(phone, cfg.brand + " doğrulama kodunuz: " + code + (cfg.site ? " - " + cfg.site : "")); } catch (e) { res = null; }
    if (!res || !res.ok) {
      codes.delete(id);
      return { ok: false, error: (res && res.error) || "SMS gönderilemedi. Lütfen daha sonra tekrar deneyin." };
    }
    list.push(t);
    sends.set(id, list);
    return { ok: true, cooldownSec: Math.ceil(cfg.resendMs / 1000) };
  }

  function verify(uid, phone10, code) {
    const id = uid == null ? "" : String(uid);
    const phone = normalizePhone(phone10);
    const rec = id ? codes.get(id) : null;
    if (!rec) return { ok: false, error: "Geçerli bir doğrulama kodu bulunamadı. Lütfen yeni kod isteyin." };
    if (rec.exp <= now()) {
      codes.delete(id);
      return { ok: false, error: "Doğrulama kodunun süresi doldu. Lütfen yeni kod isteyin." };
    }
    const given = String(code == null ? "" : code).replace(/\s+/g, "");
    let good = false;
    if (phone && /^\d{6}$/.test(given)) {
      // telefon özetin içinde: başka numara için istenen kod burada tutmaz
      good = crypto.timingSafeEqual(digest(id, phone, given), rec.hash);
    }
    if (good) {
      codes.delete(id);            // tek kullanımlık
      return { ok: true };
    }
    rec.wrong += 1;
    const left = Math.max(0, cfg.maxAttempts - rec.wrong);
    if (left === 0) {
      codes.delete(id);
      return { ok: false, error: "Çok fazla hatalı deneme yapıldı. Lütfen yeni kod isteyin.", left: 0 };
    }
    return { ok: false, error: "Doğrulama kodu hatalı. Kalan deneme hakkı: " + left + ".", left };
  }

  /** Durum özeti — KODU VERMEZ (bellekte kod yok). Yoksa/süresi dolduysa null. */
  function peek(uid) {
    const id = uid == null ? "" : String(uid);
    const rec = codes.get(id);
    const t = now();
    if (!rec || rec.exp <= t) return null;
    return { pending: true, phone: rec.phone, expiresInSec: secs(rec.exp - t), left: Math.max(0, cfg.maxAttempts - rec.wrong) };
  }

  return { request, verify, peek, size: () => codes.size };
}

module.exports = { normalizePhone, createSmsProvider, createOtp, MockSmsProvider, UnconfiguredSmsProvider, NetgsmSmsProvider, NETGSM_CODES, VerimorSmsProvider, VERIMOR_CODES, OTP_DEFAULTS };
