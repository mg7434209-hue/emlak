/**
 * İlan AI — e-posta gönderimi (bağımlılıksız SMTP istemcisi + süreç içi kuyruk)
 *
 * YALNIZ SUNUCU: bu dosya yayın izin listesinde DEĞİLDİR (server.js isPublicPath → /mail.js 404).
 *
 * Ayar YALNIZ ortam değişkeninden okunur (koda, loga, repoya yazılmaz):
 *   SMTP_HOST · SMTP_PORT (varsayılan 587) · SMTP_USER · SMTP_PASS · MAIL_FROM (gönderen adresi;
 *   yoksa ve SMTP_USER bir e-posta adresiyse o kullanılır). Görünen ad çağırandan gelir (config.company.title).
 *   Biri eksikse ready() === false: hiçbir şey kuyruğa alınmaz, hiçbir yer "gönderildi" DEMEZ.
 *
 * TLS ZORUNLU: 465 = örtük TLS; diğer portlarda STARTTLS şarttır. Sunucu STARTTLS sunmuyorsa bağlantı
 *   KESİLİR, kimlik bilgisi düz metinle ASLA gönderilmez. Sertifika doğrulanır.
 *   YALNIZ TEST: MAIL_TEST_PLAIN=1 ve host 127.0.0.1/localhost/::1 ise düz metin sahte sunucuya izin verilir
 *   (tests/mail.test.js). CANLIDA TANIMLAMA; başka host'ta bu bayrak YOK SAYILIR.
 *
 * Güvenlik / KVKK:
 *   - Her başlık değerinden CR/LF ve denetim karakterleri silinir (başlık enjeksiyonu); ASCII dışı konu ve
 *     adlar RFC 2047 ile kodlanır. Gövde text/plain + sade text/html (multipart/alternative, UTF-8, base64).
 *   - İzleme pikseli, dış görsel, bağlantı izleme YOK.
 *   - Günlüğe ve durum çıktısına alıcı adresi TAM yazılmaz (maskeli), jeton ve ileti gövdesi HİÇ yazılmaz;
 *     hata nedeni yalnız metindir, kimlik bilgisi içermez.
 *
 * Kuyruk: istek SMTP'yi beklemez. Geçici hatada (bağlantı, zaman aşımı, 4xx) artan aralıkla en çok 3 deneme;
 *   kalıcı hatada (5xx, kimlik doğrulama, STARTTLS yok) tekrar yok. Kuyruk bellektedir: süreç yeniden
 *   başlarsa bekleyen iletiler düşer (çağıran, durumu yalnız geri çağrı "başarılı" dediğinde ilerletir).
 */
"use strict";
const net = require("net");
const tls = require("tls");
const crypto = require("crypto");

const ADDR_RE = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/;
const LOOPBACK = /^(127\.0\.0\.1|localhost|::1)$/i;

/** Başlık değeri temizliği: satır sonu ve denetim karakterleri silinir (başlık enjeksiyonuna karşı). */
function cleanHeader(v, max) {
  return String(v == null ? "" : v).replace(/[\r\n\u2028\u2029]+/g, " ").replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/\s{2,}/g, " ").trim().slice(0, max || 200);
}
/** RFC 2047: ASCII dışı metin =?UTF-8?B?…?= sözcüklerine bölünür (karakter ortasından bölünmez). */
function encodeWord(text, max) {
  const s = cleanHeader(text, max || 200);
  if (/^[\x20-\x7e]*$/.test(s)) return s;
  const parts = []; let cur = "";
  for (const ch of s) {
    if (Buffer.byteLength(cur + ch, "utf8") > 45) { parts.push(cur); cur = ch; } else cur += ch;
  }
  if (cur) parts.push(cur);
  return parts.map((p) => "=?UTF-8?B?" + Buffer.from(p, "utf8").toString("base64") + "?=").join("\r\n ");
}
/** Görünen ad + adres: ad ASCII ise tırnaklı, değilse kodlanmış sözcük. Adres doğrulanmış olmalıdır. */
function mailbox(name, addr) {
  const n = cleanHeader(name, 80).replace(/["\\<>]/g, "");
  if (!n) return "<" + addr + ">";
  return (/^[\x20-\x7e]*$/.test(n) ? '"' + n + '"' : encodeWord(n, 80)) + " <" + addr + ">";
}
const normAddr = (v) => { const s = String(v == null ? "" : v).trim(); return ADDR_RE.test(s) && s.length <= 254 ? s : ""; };
/** a***@o***.com — günlük ve durum çıktısında adres hiçbir zaman tam yazılmaz. */
function maskEmail(v) {
  const s = String(v || ""); const at = s.lastIndexOf("@");
  if (at < 1) return "***";
  const dom = s.slice(at + 1); const dot = dom.lastIndexOf(".");
  return s[0] + "***@" + (dom[0] || "") + "***" + (dot > 0 ? dom.slice(dot) : "");
}
const b64Lines = (text) => Buffer.from(String(text), "utf8").toString("base64").replace(/(.{76})/g, "$1\r\n");
const htmlEsc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const safeUrl = (u) => (/^https?:\/\/[^\s<>"]+$/.test(String(u || "")) ? String(u) : "");

/**
 * Sade ileti gövdesi: aynı içerikten düz metin + basit HTML üretir (dış görsel, stil dosyası, izleme YOK).
 * blocks: { p: "metin" } | { link: { label, url } } | { list: [{ title, sub, url }] }
 */
function compose(o) {
  const heading = String(o.heading || "").replace(/\s+/g, " ").trim();
  const text = [heading, ""]; const html = ["<h2>" + htmlEsc(heading) + "</h2>"];
  (o.blocks || []).forEach((b) => {
    if (b.p) { text.push(String(b.p), ""); html.push("<p>" + htmlEsc(b.p) + "</p>"); }
    else if (b.link && safeUrl(b.link.url)) {
      text.push(String(b.link.label) + ":", b.link.url, "");
      html.push('<p><a href="' + htmlEsc(b.link.url) + '">' + htmlEsc(b.link.label) + "</a></p>");
    } else if (Array.isArray(b.list)) {
      const li = [];
      b.list.forEach((it) => {
        const url = safeUrl(it.url);
        text.push("- " + String(it.title) + (it.sub ? " · " + String(it.sub) : ""), url ? "  " + url : "");
        li.push("<li>" + (url ? '<a href="' + htmlEsc(url) + '">' + htmlEsc(it.title) + "</a>" : htmlEsc(it.title)) + (it.sub ? "<br>" + htmlEsc(it.sub) : "") + "</li>");
      });
      text.push(""); html.push("<ul>" + li.join("") + "</ul>");
    }
  });
  if (o.footer) { text.push("--", String(o.footer)); html.push("<hr><p><small>" + htmlEsc(o.footer) + "</small></p>"); }
  return {
    text: text.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n",
    html: '<!DOCTYPE html><html lang="tr"><head><meta charset="UTF-8"></head><body>' + html.join("\n") + "</body></html>\n",
  };
}

/** Ham RFC 5322 iletisi (başlıklar + multipart/alternative). */
function buildMessage(m) {
  const boundary = "=_ilanai_" + crypto.randomBytes(12).toString("hex");
  const domain = (m.from.split("@")[1] || "localhost").replace(/[^A-Za-z0-9.-]/g, "");
  const head = [
    "From: " + mailbox(m.fromName, m.from),
    "To: " + mailbox(m.toName, m.to),
    "Subject: " + encodeWord(m.subject, 200),
    "Date: " + new Date().toUTCString().replace(/GMT$/, "+0000"),
    "Message-ID: <" + crypto.randomBytes(16).toString("hex") + "@" + domain + ">",
    "MIME-Version: 1.0",
    "Auto-Submitted: auto-generated",
    'Content-Type: multipart/alternative; boundary="' + boundary + '"',
  ];
  const part = (type, body) => "--" + boundary + "\r\nContent-Type: " + type + "; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n" + b64Lines(body) + "\r\n";
  return head.join("\r\n") + "\r\n\r\n" + part("text/plain", m.text) + part("text/html", m.html || "<pre>" + htmlEsc(m.text) + "</pre>") + "--" + boundary + "--\r\n";
}

class SmtpError extends Error {
  constructor(message, permanent) { super(message); this.permanent = !!permanent; }
}

/** Satır okuyucu: çok satırlı SMTP yanıtını ("250-…" devam, "250 …" son) tek yanıt olarak verir. */
function replyReader(sock, timeoutMs) {
  let buf = "", lines = [], waiter = null, failed = null;
  const ready = [];
  const fail = (e) => { failed = failed || e; if (waiter) { const w = waiter; waiter = null; w.reject(failed); } };
  const onData = (d) => {
    buf += d;
    if (buf.length > 65536) return fail(new SmtpError("sunucu yanıtı çok uzun"));
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).replace(/\r$/, ""); buf = buf.slice(i + 1);
      const m = /^(\d{3})([ -]?)(.*)$/.exec(line);
      if (!m) continue;
      lines.push(m[3]);
      if (m[2] !== "-") {
        const r = { code: +m[1], lines }; lines = [];
        if (waiter) { const w = waiter; waiter = null; w.resolve(r); } else ready.push(r);
      }
    }
  };
  const onError = () => fail(new SmtpError("bağlantı hatası"));
  const onClose = () => fail(new SmtpError("bağlantı kapandı"));
  const onTimeout = () => { fail(new SmtpError("zaman aşımı")); try { sock.destroy(); } catch (e) { /* kapalı */ } };
  sock.setEncoding("utf8");
  sock.on("data", onData); sock.on("error", onError); sock.on("close", onClose);
  sock.setTimeout(timeoutMs, onTimeout);
  return {
    next: () => (ready.length ? Promise.resolve(ready.shift()) : failed ? Promise.reject(failed)
      : new Promise((resolve, reject) => { waiter = { resolve, reject }; })),
    // STARTTLS yükseltmesinde düz soketin dinleyicileri bırakılır (hata dinleyicisi boş kalır: çökme olmasın)
    detach: () => { sock.removeListener("data", onData); sock.removeListener("close", onClose); sock.removeListener("timeout", onTimeout); sock.setTimeout(0); },
  };
}

/**
 * Bağlantı seçenekleri. TUZAK (23 Ara 2026, canlıda görüldü): Node, alan adının hem IPv4 hem IPv6 adresi varsa her adrese
 * varsayılan yalnız 250 ms tanır. Railway'den smtp.gmail.com'un yanıtı bundan geç geldi: IPv4 denemesi bırakıldı, IPv6 çıkışı
 * olmadığı için ileti "sunucuya bağlanılamadı" ile düştü. Adres başına süre bu yüzden uzatılır (toplam süreyi timeoutMs sınırlar).
 */
function connectOpts(cfg) {
  return { host: cfg.host, port: cfg.port, autoSelectFamilyAttemptTimeout: Math.max(1000, Math.floor(cfg.timeoutMs / 2)) };
}

/** Tek ileti teslimi. Başarıda çözülür; hata SmtpError (permanent: tekrar denemeye değmez). */
async function deliver(cfg, to, raw, tlsExtra) {
  const tlsOpts = Object.assign({}, tlsExtra || {}, net.isIP(cfg.host) ? {} : { servername: cfg.host });
  let sock = null, rd = null;
  const say = (line) => new Promise((resolve, reject) => sock.write(line + "\r\n", (e) => (e ? reject(new SmtpError("bağlantı hatası")) : resolve())));
  const expect = async (step, okCodes, permanentOn5xx) => {
    const r = await rd.next();
    if (okCodes.indexOf(r.code) < 0) {
      throw new SmtpError("SMTP " + r.code + " (" + step + "): " + String(r.lines[r.lines.length - 1] || "").slice(0, 120), permanentOn5xx !== false && r.code >= 500);
    }
    return r;
  };
  const cmd = async (step, line, okCodes, permanentOn5xx) => { await say(line); return expect(step, okCodes, permanentOn5xx); };
  const ehlo = async () => (await cmd("EHLO", "EHLO " + cfg.ehlo, [250])).lines.map((l) => l.toUpperCase());
  try {
    sock = await new Promise((resolve, reject) => {
      const to = connectOpts(cfg);
      const s = cfg.implicit ? tls.connect(Object.assign(to, tlsOpts)) : net.connect(to);
      const onErr = (e) => reject(new SmtpError(cfg.implicit && e && /cert|self.signed|altname|issuer/i.test(String(e.code || e.message)) ? "TLS sertifikası doğrulanamadı"
        : "sunucuya bağlanılamadı" + (e && /^[A-Z_]{3,30}$/.test(String(e.code)) ? " (" + e.code + ")" : ""), false));
      s.once("error", onErr);
      s.once(cfg.implicit ? "secureConnect" : "connect", () => { s.removeListener("error", onErr); resolve(s); });
      s.setTimeout(cfg.timeoutMs, () => { s.destroy(); reject(new SmtpError("bağlantı zaman aşımı")); });
    });
    rd = replyReader(sock, cfg.timeoutMs);
    await expect("karşılama", [220], false);
    let caps = await ehlo();
    if (!cfg.implicit && !cfg.plainOk) {
      // TLS ZORUNLU: sunucu STARTTLS sunmuyorsa kimlik doğrulamaya HİÇ geçilmez
      if (!caps.some((c) => /^STARTTLS\b/.test(c))) throw new SmtpError("sunucu STARTTLS sunmuyor; düz metin bağlantıda kimlik doğrulanmaz", true);
      await cmd("STARTTLS", "STARTTLS", [220]);
      rd.detach();
      const plain = sock;
      sock = await new Promise((resolve, reject) => {
        const s = tls.connect(Object.assign({ socket: plain }, tlsOpts));
        s.once("error", (e) => reject(new SmtpError(/cert|self.signed|altname|issuer/i.test(String((e && (e.code || e.message)) || "")) ? "TLS sertifikası doğrulanamadı" : "TLS kurulamadı", false)));
        s.once("secureConnect", () => resolve(s));
        s.setTimeout(cfg.timeoutMs, () => { s.destroy(); reject(new SmtpError("TLS zaman aşımı")); });
      });
      rd = replyReader(sock, cfg.timeoutMs);
      caps = await ehlo();
    }
    const auth = caps.find((c) => /^AUTH\b/.test(c)) || "";
    if (/\bPLAIN\b/.test(auth)) {
      await cmd("kimlik doğrulama", "AUTH PLAIN " + Buffer.from("\u0000" + cfg.user + "\u0000" + cfg.pass, "utf8").toString("base64"), [235]);
    } else if (/\bLOGIN\b/.test(auth)) {
      await cmd("kimlik doğrulama", "AUTH LOGIN", [334]);
      await cmd("kimlik doğrulama", Buffer.from(cfg.user, "utf8").toString("base64"), [334]);
      await cmd("kimlik doğrulama", Buffer.from(cfg.pass, "utf8").toString("base64"), [235]);
    } else {
      throw new SmtpError("sunucu desteklenen bir kimlik doğrulama yöntemi (PLAIN/LOGIN) sunmuyor", true);
    }
    await cmd("gönderen", "MAIL FROM:<" + cfg.from + ">", [250]);
    await cmd("alıcı", "RCPT TO:<" + to + ">", [250, 251]);
    await cmd("DATA", "DATA", [354]);
    // Nokta doldurma (RFC 5321 4.5.2) + CRLF
    const body = raw.replace(/\r?\n/g, "\r\n").replace(/^\./gm, "..");
    await cmd("ileti", body.replace(/\r\n$/, "") + "\r\n.", [250]);
    try { await say("QUIT"); } catch (e) { /* ileti zaten kabul edildi */ }
  } finally {
    if (rd) rd.detach();
    if (sock) { sock.on("error", () => {}); try { sock.destroy(); } catch (e) { /* kapalı */ } }
  }
}

/**
 * create(env, opts) → { ready, send, status, mask }
 * opts (yalnız kod; ENV değil): fromName, retryDelays [ms], maxAttempts, maxQueue, timeoutMs, tls (ek TLS seçenekleri — testte yerel CA),
 *   implicitTls (test: 465 dışı portta örtük TLS), log (hata satırı yazıcı).
 */
function create(env, opts) {
  env = env || {}; opts = opts || {};
  const host = String(env.SMTP_HOST || "").trim();
  const port = Number(env.SMTP_PORT) > 0 ? Number(env.SMTP_PORT) : 587;
  const user = String(env.SMTP_USER || "").trim();
  // Bazı sağlayıcılar uygulama şifresini "abcd efgh ijkl mnop" diye boşluklu gösterir; yalnız bu biçimde boşluklar silinir
  const passRaw = String(env.SMTP_PASS || "").trim();
  const pass = /^([a-z]{4} ){3}[a-z]{4}$/i.test(passRaw) ? passRaw.replace(/ /g, "") : passRaw;
  const from = normAddr(env.MAIL_FROM) || normAddr(user);
  const missing = [];
  if (!host) missing.push("SMTP_HOST");
  if (!user) missing.push("SMTP_USER");
  if (!pass) missing.push("SMTP_PASS");
  if (!from) missing.push("MAIL_FROM");
  const configured = missing.length === 0;
  const implicit = opts.implicitTls === true || port === 465;
  const plainOk = String(env.MAIL_TEST_PLAIN || "") === "1" && LOOPBACK.test(host) && !implicit;   // YALNIZ TEST, yalnız yerel host
  const cfg = { host, port, user, pass, from, implicit, plainOk, timeoutMs: opts.timeoutMs || 20000,
    ehlo: ((from.split("@")[1] || "localhost").replace(/[^A-Za-z0-9.-]/g, "") || "localhost") };
  const delays = opts.retryDelays || [30 * 1000, 3 * 60 * 1000];
  const maxAttempts = opts.maxAttempts || 3;
  const maxQueue = opts.maxQueue || 500;
  const log = opts.log || ((line) => console.error(line));

  const queue = [];
  let busy = false, timer = null;
  const stats = { sent: 0, failed: 0, lastSentAt: null, lastError: null };

  // Hata nedeni: yalnız metin. Adresler maskelenir; kullanıcı adı / parola (düz ya da base64) geçerse silinir.
  function reasonOf(e) {
    let s = String((e && e.message) || "bilinmeyen hata");
    [user, pass, Buffer.from(user).toString("base64"), Buffer.from(pass).toString("base64")].forEach((secret) => {
      if (secret && secret.length >= 4) s = s.split(secret).join("***");
    });
    return s.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, (m) => maskEmail(m)).replace(/[\r\n]+/g, " ").slice(0, 160);
  }
  function noteError(job, e, final) {
    stats.lastError = { at: new Date().toISOString(), kind: job.kind, to: maskEmail(job.to), reason: reasonOf(e), final: !!final };
    if (final) { stats.failed++; log("E-posta gönderilemedi (tür: " + job.kind + ", alıcı: " + maskEmail(job.to) + "): " + stats.lastError.reason); }
  }
  function schedule() {
    if (timer) { clearTimeout(timer); timer = null; }
    if (busy || !queue.length) return;
    const wait = Math.max(0, Math.min.apply(null, queue.map((j) => j.nextAt)) - Date.now());
    timer = setTimeout(pump, wait);
    if (timer.unref) timer.unref();
  }
  async function pump() {
    timer = null;
    if (busy) return;
    const now = Date.now();
    const i = queue.findIndex((j) => j.nextAt <= now);
    if (i < 0) return schedule();
    const job = queue[i];
    busy = true;
    try {
      await deliver(cfg, job.to, job.raw, opts.tls);
      queue.splice(queue.indexOf(job), 1);
      stats.sent++; stats.lastSentAt = new Date().toISOString();
      if (job.cb) { try { job.cb(null); } catch (e) { /* geri çağrı hatası kuyruğu durdurmaz */ } }
    } catch (e) {
      job.attempts++;
      const final = !!(e && e.permanent) || job.attempts >= maxAttempts;
      noteError(job, e, final);
      if (final) {
        queue.splice(queue.indexOf(job), 1);
        if (job.cb) { try { job.cb(new Error(stats.lastError.reason)); } catch (e2) { /* yok say */ } }
      } else {
        job.nextAt = Date.now() + (delays[Math.min(job.attempts - 1, delays.length - 1)] || 0);
      }
    }
    busy = false;
    schedule();
  }

  /**
   * İletiyi kuyruğa alır. Dönüş: true = kuyruğa alındı (GÖNDERİLDİ demek değildir; sonuç cb ile gelir),
   * false = alınmadı (ayar yok, adres geçersiz ya da kuyruk dolu).
   * msg: { to, toName?, subject, text, html?, kind }
   */
  function send(msg, cb) {
    const to = normAddr(msg && msg.to);
    const kind = cleanHeader((msg && msg.kind) || "genel", 24);
    const refuse = (why) => { stats.lastError = { at: new Date().toISOString(), kind, to: maskEmail(to || ""), reason: why, final: true }; stats.failed++; if (cb) { try { cb(new Error(why)); } catch (e) { /* yok say */ } } return false; };
    if (!configured) { if (cb) { try { cb(new Error("e-posta ayarı yok")); } catch (e) { /* yok say */ } } return false; }
    if (!to) return refuse("geçersiz alıcı adresi");
    if (queue.length >= maxQueue) return refuse("kuyruk dolu");
    const raw = buildMessage({ from, fromName: opts.fromName || "", to, toName: msg.toName || "", subject: msg.subject || "", text: String(msg.text || ""), html: msg.html ? String(msg.html) : "" });
    queue.push({ to, kind, raw, attempts: 0, nextAt: Date.now(), cb: typeof cb === "function" ? cb : null });
    schedule();
    return true;
  }

  return {
    ready: () => configured,
    send,
    // Yönetim paneli için: DEĞER ASLA dönmez (yalnız var/yok, eksik değişken ADLARI, sayaçlar, son hata metni)
    status: () => ({ configured, missing: missing.slice(), secure: !configured ? null : implicit ? "tls" : plainOk ? "test-duz-metin" : "starttls",
      queue: queue.length, sent: stats.sent, failed: stats.failed, lastSentAt: stats.lastSentAt, lastError: stats.lastError }),
    mask: maskEmail,
  };
}

module.exports = { create, compose, buildMessage, encodeWord, cleanHeader, maskEmail, normAddr };
