"use strict";
/**
 * SMS + tek kullanımlık kod (OTP) — telefon doğrulaması.
 *
 *   normalizePhone(raw)      → "5XXXXXXXXX" | null
 *   createSmsProvider(env)   → { mode, configured, echo, send(phone10, text), outbox? }
 *   createOtp({ provider, now, secret, config }) → { request, verify, peek, size }
 *
 * SMS sağlayıcısı henüz SEÇİLMEDİ: gerçek gönderim YOK. Arayüz, sonradan bir canlı
 * sağlayıcı eklenecek biçimde tek noktadan (createSmsProvider) kurulur.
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

/**
 * ENV → sağlayıcı. Şimdilik gerçek gönderim yok:
 *   - varsayılan: mock (outbox'a yazar)
 *   - EIDS_MODE=live ve SMS_TEST_ECHO≠1: "unconfigured" (kimseye ulaşmayacak bir kod için "gönderildi" denmesin)
 */
function createSmsProvider(env) {
  const e = env || process.env;
  const configured = !!(e.SMS_API_USER && e.SMS_API_PASS && e.SMS_SENDER);
  const echo = String(e.SMS_TEST_ECHO || "") === "1";
  const live = String(e.EIDS_MODE || "mock").trim().toLowerCase() === "live";
  // TODO sağlayıcı: seçildiğinde `if (configured) return new LiveSmsProvider({ user, pass, sender })`
  // buraya eklenir; send(phone10, text) → Promise<{ ok, error? }> sözleşmesi aynı kalır.
  if (live && !echo) return new UnconfiguredSmsProvider({ configured });
  return new MockSmsProvider({ configured, echo, sender: e.SMS_SENDER || null });
}

// ── OTP ────────────────────────────────────────────────────────────────
const OTP_DEFAULTS = {
  brand: "İlan AI",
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
    try { res = await provider.send(phone, cfg.brand + " doğrulama kodunuz: " + code); } catch (e) { res = null; }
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

module.exports = { normalizePhone, createSmsProvider, createOtp, MockSmsProvider, UnconfiguredSmsProvider, OTP_DEFAULTS };
