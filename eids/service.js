"use strict";
/**
 * EİDS doğrulama servisi (taşınmaz + araç): sorguyu kullanıcı isteğini BLOKLAMADAN arka planda yürütür.
 *
 *   submit(ilan)  → ilan.eidsCheck.state = "EIDS_BEKLIYOR" (anında döner)
 *   attempt(ilan) → istemci (mock/live) çağrılır, sonuç sınıflandırılır:
 *       OK          → ONAYLI (+ publishUntil) → ctx.onApproved(ilan, data, tür)   · kullanıcıya bildirim
 *       REJECTED    → REDDEDILDI (ilan status "rejected", SİLİNMEZ)               · kullanıcıya bildirim
 *       REAUTH      → KULLANICI_KODU_GEREKLI (ctx.onReauth)                       · kullanıcı e-Devlet'e yönlenir
 *       FIELD_ERROR → HATALI_ALAN                                                 · kullanıcıya bildirim
 *       401/403/404, firma kodu, bilinmeyen → ilan beklemede kalır (hold="admin"), ADMİN alarmı;
 *                     sınıflandırıcı `notifyUser` dediyse kullanıcıya yalnız GENEL mesaj
 *       500         → artan aralıkla en çok 3 tekrar
 *       504/zaman aşımı → sonuç BELİRSİZ: önce kendi audit kaydına bak; 3., 7., 15. dakikada en çok 3 tekrar
 *
 * YAYIN: bu modül `status`'u yalnız "rejected" yapar. "active" (YAYINDA) kararı ctx.onApproved içinde,
 * server.js'teki TEK kapıdan (yayın kilidi dahil) verilir. Denetim kaydı `eids-audit.jsonl` yalnız beyaz
 * listedeki alanları taşır (zaman, HTTP kodu, ERR kodu, MASKELİ kullaniciKodu, tasinmazId/plaka, ilanNo).
 * Authorization, parola, VKN ve istek gövdesi hiçbir yere yazılmaz. VKN yalnız `eids-jobs.json` iş
 * kuyruğunda durur (0600; sonuç gelince silinir; herkese kapalı).
 */
const fs = require("fs");
const path = require("path");
const { EidsInputError, UUID, buildBody, resolvePublishUntil } = require("./client");

const STATES = ["EIDS_BEKLIYOR", "ONAYLI", "REDDEDILDI", "KULLANICI_KODU_GEREKLI", "HATALI_ALAN", "SURESI_DOLDU", "YETKI_DUSTU", "DOGRULAMA_GEREKLI"];
const DUMMY_FIRMA = "00000000-0000-4000-8000-000000000000";
const TXT = {
  tasinmaz: {
    ok: "Taşınmaz için EİDS yetki doğrulaması tamamlandı.",
    field: "Taşınmaz bilgilerinizde bir alan hatası var. Taşınmaz numarasını kontrol edip yeniden deneyin.",
    fieldTitle: "Taşınmaz bilgilerini kontrol edin",
  },
  arac: {
    ok: "Araç için EİDS yetki doğrulaması tamamlandı.",
    field: "Araç bilgilerinizde bir alan hatası var. Plakayı kontrol edip yeniden deneyin.",
    fieldTitle: "Araç bilgilerini kontrol edin",
  },
};
const GENERIC_USER = "EİDS doğrulaması şu anda tamamlanamıyor. Sorun bizden kaynaklanıyor; ekibimiz bilgilendirildi, ilanınız sırada bekliyor.";

function mask(code) {
  const s = String(code || "");
  return UUID.test(s) ? s.slice(0, 8) + "…" + s.slice(-4) : null;
}

function create(ctx) {
  const { dataDir, client, getListing, getUser } = ctx;
  const aracClient = ctx.aracClient || null;
  const normalizePlaka = ctx.normalizePlaka || ((p) => (p ? String(p).toUpperCase().replace(/\s+/g, "") : null));
  const saveListings = ctx.saveListings || (() => {});
  const now = ctx.now || Date.now;
  const setT = ctx.setTimer || setTimeout;
  const clearT = ctx.clearTimer || clearTimeout;
  const log = ctx.log || console;
  const cfg = Object.assign({ defaultListingDays: 30, retry500Sec: [60, 180, 420], uncertainMin: [3, 7, 15] }, ctx.config || {});
  const AUDIT = path.join(dataDir, "eids-audit.jsonl");
  const JOBS = path.join(dataDir, "eids-jobs.json");
  const timers = new Map();
  const inflight = new Set();

  // ── iş kuyruğu (VKN burada; diske 0600) ──
  let jobs = {};
  try { jobs = JSON.parse(fs.readFileSync(JOBS, "utf8")) || {}; } catch (e) { jobs = {}; }
  function saveJobs() {
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      const tmp = JOBS + ".tmp";
      fs.writeFileSync(tmp, JSON.stringify(jobs), { mode: 0o600 });
      fs.renameSync(tmp, JOBS);
    } catch (e) { log.warn("[EİDS] iş kuyruğu yazılamadı"); }
  }

  // ── denetim kaydı (beyaz liste) ──
  function audit(e) {
    const rec = {
      at: new Date(now()).toISOString(), type: e.type || "check", ilanNo: e.ilanNo || null,
      tasinmazId: e.tasinmazId == null ? null : e.tasinmazId, kullaniciKodu: e.kullaniciKodu || null,
      attempt: e.attempt == null ? null : e.attempt, httpStatus: e.httpStatus == null ? null : e.httpStatus,
      err: e.err || null, outcome: e.outcome || null, mode: e.mode || client.mode,
    };
    if (e.plaka) rec.plaka = String(e.plaka).slice(0, 12);
    if (e.api) rec.api = String(e.api).slice(0, 12);
    if (e.alarm) rec.alarm = String(e.alarm).slice(0, 300);
    if (e.note) rec.note = String(e.note).slice(0, 200);
    if (e.data) {
      rec.data = e.api === "arac"
        ? { markaAdi: e.data.markaAdi, ticariAdi: e.data.ticariAdi, modelYili: e.data.modelYili, ilanSuresi: e.data.ilanSuresi }
        : { il: e.data.il, ilce: e.data.ilce, mahalle: e.data.mahalle, ada: e.data.ada, parsel: e.data.parsel, ilanSuresi: e.data.ilanSuresi };
    }
    try { fs.mkdirSync(dataDir, { recursive: true }); fs.appendFileSync(AUDIT, JSON.stringify(rec) + "\n", { mode: 0o600 }); } catch (err) { log.warn("[EİDS] denetim kaydı yazılamadı"); }
    return rec;
  }
  function readAudit() {
    try { return fs.readFileSync(AUDIT, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean); } catch (e) { return []; }
  }
  /** Belirsiz sonuçta: aynı ilanNo için, bu sorgu İSTENDİKTEN SONRA yazılmış başarılı kayıt var mı? */
  function findSuccess(ilanNo, sinceIso) {
    const all = readAudit();
    for (let i = all.length - 1; i >= 0; i--) {
      const e = all[i];
      if (e.type === "check" && e.ilanNo === ilanNo && e.outcome === "OK" && e.data && (!sinceIso || e.at >= sinceIso)) return e;
    }
    return null;
  }
  function supportText(e) {
    return [
      "EİDS destek kaydı",
      "Zaman: " + e.at,
      "HTTP kodu: " + (e.httpStatus == null ? "-" : e.httpStatus),
      "ERR kodu: " + (e.err || "-"),
      "kullaniciKodu: " + (e.kullaniciKodu || "-"),
      (e.plaka ? "plaka: " + e.plaka : "tasinmazId: " + (e.tasinmazId == null ? "-" : e.tasinmazId)),
      "ilanNo: " + (e.ilanNo || "-"),
      "Sonuç: " + (e.outcome || e.type || "-") + (e.mode ? " (" + e.mode + ")" : ""),
    ].join("\n");
  }

  function alarm(code, text, ilanNo, meta) {
    const m = meta || {};
    audit({ type: "alarm", ilanNo, err: code, alarm: text, tasinmazId: m.tasinmazId, plaka: m.plaka, api: m.api, kullaniciKodu: m.kullaniciKodu, httpStatus: m.httpStatus, attempt: m.attempt, mode: m.mode });
    log.warn("[EİDS ALARM] " + code + (ilanNo ? " ilan=" + ilanNo : "") + " — " + text);
  }
  function notifyOwner(l, type, title, text) {
    if (!ctx.notify || !l.ownerId) return;
    try { ctx.notify(l.ownerId, { type, title, text, ilanId: l.id }); } catch (e) { log.warn("[EİDS] bildirim yazılamadı"); }
  }
  function finalize(l) {
    if (l.eidsCheck) l.eidsCheck.nextAt = null;
    delete jobs[l.id];
    saveJobs();
    saveListings();
  }

  function schedule(id, delayMs) {
    if (timers.has(id)) clearT(timers.get(id));
    const t = setT(() => { timers.delete(id); attempt(id).catch(() => {}); }, Math.max(0, delayMs));
    if (t && t.unref) t.unref();
    timers.set(id, t);
  }

  function applyOk(l, job, data, fromAudit) {
    const c = l.eidsCheck;
    const api = job.api || "tasinmaz";
    c.state = "ONAYLI";
    c.api = api;
    c.mode = clientOf(api).mode;                               // mock onayı canlıda yayın hakkı vermez (server.js eligibleForPublish)
    c.result = api === "arac"
      ? { markaAdi: data.markaAdi, ticariAdi: data.ticariAdi, modelYili: data.modelYili }
      : { il: data.il, ilce: data.ilce, mahalle: data.mahalle, ada: data.ada, parsel: data.parsel };
    // publish_until = min(platform süresi, EİDS ilanSuresi); ilanSuresi yok/çözülemezse platform süresi
    const platform = now() + cfg.defaultListingDays * 86400000;
    const pu = resolvePublishUntil(data.ilanSuresi, now(), cfg.defaultListingDays);
    const until = Math.min(platform, pu.date.getTime());
    c.publishUntil = new Date(until).toISOString();
    c.publishUntilSource = pu.source === "eids" && pu.date.getTime() <= platform ? "eids" : "default";
    c.checkedAt = new Date(now()).toISOString();
    c.message = TXT[api].ok;
    c.hold = null;
    finalize(l);
    let published = false;
    if (ctx.onApproved) { try { published = ctx.onApproved(l, data, api) === true; } catch (e) { log.warn("[EİDS] onay sonrası işlem başarısız"); } }
    saveListings();
    notifyOwner(l, "eids_onay", published ? "İlanınız yayında" : "EİDS doğrulaması tamamlandı",
      published ? "EİDS yetki doğrulaması olumlu sonuçlandı ve ilanınız yayına alındı." : "EİDS yetki doğrulaması olumlu sonuçlandı. İlan yayınlama açıldığında ilanınız yayına alınacak.");
    if (fromAudit) audit({ type: "note", ilanNo: l.id, note: "Belirsiz sonuç: başarılı kayıt denetim günlüğünden alındı" });
  }

  function handle(l, job, res, kkMasked) {
    const api = job.api || "tasinmaz";
    const meta = { tasinmazId: job.tasinmazId, plaka: job.plaka, api, kullaniciKodu: kkMasked, httpStatus: res.httpStatus, attempt: l.eidsCheck.attempts, mode: clientOf(api).mode };
    const c = l.eidsCheck;
    c.lastOutcome = res.outcome;
    c.lastCode = res.code;
    c.lastAt = new Date(now()).toISOString();
    switch (res.outcome) {
      case "OK": return applyOk(l, job, res.data, false);
      case "REJECTED":
        c.state = "REDDEDILDI"; c.message = res.userMessage || "Bu ilan için EİDS yetkiniz bulunamadı.";
        l.status = "rejected";                                   // yayında değil; ilan SİLİNMEZ
        finalize(l);
        return notifyOwner(l, "eids_red", "İlan reddedildi", c.message);
      case "REAUTH":
        c.state = "KULLANICI_KODU_GEREKLI"; c.message = res.userMessage || "e-Devlet doğrulamanızın yenilenmesi gerekiyor."; c.reauth = true;
        if (ctx.onReauth) { try { ctx.onReauth(l.ownerId); } catch (e) { /* kullanıcı kaydı güncellenemedi */ } }
        finalize(l);
        return notifyOwner(l, "eids_reauth", "e-Devlet doğrulamasını yenileyin", c.message);
      case "FIELD_ERROR":
        c.state = "HATALI_ALAN"; c.message = res.userMessage || TXT[api].field;
        finalize(l);
        if (res.alarm) alarm(res.code, res.alarm, l.id, meta);
        return notifyOwner(l, "eids_alan", TXT[api].fieldTitle, c.message);
      case "TRANSIENT": {
        const n = c.n500 || 0;
        if (n < cfg.retry500Sec.length) {
          c.n500 = n + 1; c.nextAt = now() + cfg.retry500Sec[n] * 1000;
          saveListings(); return schedule(l.id, cfg.retry500Sec[n] * 1000);
        }
        return hold(l, res.code, "Geçici hata için tekrar hakkı tükendi (" + res.code + ").", meta, true);
      }
      case "UNCERTAIN": {
        c.firstUncertainAt = c.firstUncertainAt || now();
        const n = c.nUnc || 0;
        if (n < cfg.uncertainMin.length) {
          c.nUnc = n + 1; c.nextAt = c.firstUncertainAt + cfg.uncertainMin[n] * 60000;
          saveListings(); return schedule(l.id, c.nextAt - now());
        }
        return hold(l, res.code, "Sonuç belirsiz kaldı; otomatik tekrarlar tükendi (" + res.code + ").", meta, true);
      }
      default:   // ADMIN_ALARM, UNKNOWN: ayrıntı yöneticiye; kullanıcıya en fazla GENEL mesaj
        return hold(l, res.code, res.alarm || ("EİDS hatası: " + res.code), meta, res.notifyUser === true);
    }
  }
  function hold(l, code, text, meta, tellUser) {
    const c = l.eidsCheck;
    c.hold = "admin"; c.holdReason = code; c.nextAt = null;   // ilan EIDS_BEKLIYOR'da kalır; yönetici düzeltince yeniden dener
    if (tellUser) { c.message = GENERIC_USER; notifyOwner(l, "eids_bekle", "EİDS doğrulaması gecikiyor", GENERIC_USER); }
    saveListings();
    alarm(code, text, l.id, meta);
  }

  const clientOf = (api) => (api === "arac" ? aracClient : client);

  async function attempt(id) {
    const l = getListing(id);
    const job = jobs[id];
    if (!l || !job) return;
    const c = l.eidsCheck;
    if (!c || c.state !== "EIDS_BEKLIYOR" || c.hold || inflight.has(id)) return;
    const api = job.api || "tasinmaz";
    inflight.add(id);
    try {
      if (c.lastOutcome === "UNCERTAIN") {          // belirsiz sonuç: aynı ilanNo için (bu istekten sonra) başarılı kayıt var mı?
        const prior = findSuccess(id, c.requestedAt);
        if (prior) return applyOk(l, job, prior.data, true);
      }
      const u = getUser ? getUser(l.ownerId) : null;
      const kk = (u && u.eidsKullaniciKodu) || job.kullaniciKodu;
      // Sorgu beklerken üyenin kimliği düştüyse (telefon / hesap türü değişti): alan hatası DEĞİL, yeniden e-Devlet doğrulaması gerekir.
      // Eskiden kullanıcı kodu olmadan sorgu deneniyor, ilan yanlışlıkla "bilgiyi düzeltin" durumuna düşüp orada kalıyordu.
      if (!kk) {
        l.eidsCheck = Object.assign({}, c, { state: "KULLANICI_KODU_GEREKLI", reauth: true, nextAt: null, hold: null, message: "İlanınızın yayınlanması için önce e-Devlet (EİDS) ile kimlik doğrulaması yapmanız gerekiyor." });
        notifyOwner(l, "eids_reauth", "e-Devlet doğrulaması gerekli", l.eidsCheck.message);
        return finalize(l);
      }
      c.attempts = (c.attempts || 0) + 1;
      let res;
      try {
        res = api === "arac"
          ? await aracClient.check({ kullaniciKodu: kk, vergiNo: job.vergiNo, plakaNo: job.plaka, ilanNo: id })
          : await client.check({ kullaniciKodu: kk, vergiNo: job.vergiNo, tasinmazId: job.tasinmazId, ilanNo: id, yabanciUyrukluDogrulama: job.yabanci === true });
      } catch (e) {
        res = e instanceof EidsInputError
          ? { outcome: "FIELD_ERROR", code: "LOCAL-VALIDATION", httpStatus: null, userMessage: TXT[api].field }
          : { outcome: "ADMIN_ALARM", code: "INTERNAL", httpStatus: null, alarm: "EİDS istemcisinde beklenmeyen hata" };
      }
      audit({ type: "check", api, ilanNo: id, tasinmazId: job.tasinmazId, plaka: job.plaka, kullaniciKodu: mask(kk), attempt: c.attempts, httpStatus: res.httpStatus, err: res.code === "OK" ? null : res.code, outcome: res.outcome, data: res.data, mode: clientOf(api).mode });
      handle(l, job, res, mask(kk));
    } finally { inflight.delete(id); }
  }

  /**
   * İlanı EIDS_BEKLIYOR'a alır ve arka planda sorgular; ANINDA döner. Yenileme de budur (yeni sorgu).
   * opts: { vergiNo (tüzel hesapta VKN; gerçek kişide null), kullaniciKodu/tasinmazId/yabanci (yalnız deneme) }
   */
  function submit(listingId, opts) {
    const o = opts || {};
    const l = getListing(listingId);
    if (!l) return { ok: false, error: "İlan bulunamadı." };
    const api = l.segment === "emlak" ? "tasinmaz" : l.segment === "vasita" ? "arac" : null;
    if (!api) return { ok: false, error: "Bu kategoride EİDS doğrulaması yapılamıyor." };
    if (api === "arac" && !aracClient) return { ok: false, error: "Araç doğrulaması yapılandırılmamış." };
    const u = getUser ? getUser(l.ownerId) : null;
    const kk = o.kullaniciKodu || (u && u.eidsKullaniciKodu) || null;
    const vergiNo = o.vergiNo == null || String(o.vergiNo).trim() === "" ? null : String(o.vergiNo).trim();
    const base = { attempts: 0, requestedAt: new Date(now()).toISOString(), hold: null, api };
    if (timers.has(l.id)) { clearT(timers.get(l.id)); timers.delete(l.id); }
    if (!kk) {
      l.eidsCheck = Object.assign(base, { state: "KULLANICI_KODU_GEREKLI", reauth: true, message: "İlanınızın yayınlanması için önce e-Devlet (EİDS) ile kimlik doğrulaması yapmanız gerekiyor." });
      delete jobs[l.id]; saveJobs(); saveListings();
      if (o.silent !== true) notifyOwner(l, "eids_reauth", "e-Devlet doğrulaması gerekli", l.eidsCheck.message);
      return { ok: true, state: l.eidsCheck.state };
    }
    const job = { api, vergiNo, kullaniciKodu: o.kullaniciKodu || null };
    try {
      if (api === "arac") {
        job.plaka = normalizePlaka((l.details || {}).plaka);
        if (!job.plaka) throw new EidsInputError("plaka geçersiz");
        if (vergiNo !== null && !/^\d{10}$/.test(vergiNo)) throw new EidsInputError("vergiNo 10 haneli olmalı");
      } else {
        const rawNo = String(((l.details || {}).tasinmazNo) || "").trim();
        // yalnız tam rakamlı kayıt kullanılır (maskeli "•••••719" gibi değerden kısmi numara ÜRETİLMEZ)
        job.tasinmazId = o.tasinmazId != null ? o.tasinmazId : (/^\d{5,12}$/.test(rawNo) ? Number(rawNo) : null);
        job.yabanci = o.yabanci != null ? o.yabanci === true : (l.details || {}).yabanciUyruklu === "Evet";
        buildBody({ kullaniciKodu: kk, vergiNo, tasinmazId: job.tasinmazId, ilanNo: l.id }, DUMMY_FIRMA);
      }
    } catch (e) {
      if (!(e instanceof EidsInputError)) throw e;
      l.eidsCheck = Object.assign(base, { state: "HATALI_ALAN", message: TXT[api].field });
      delete jobs[l.id]; saveJobs(); saveListings();
      return { ok: false, state: "HATALI_ALAN", error: TXT[api].field };
    }
    l.eidsCheck = Object.assign(base, { state: "EIDS_BEKLIYOR", nextAt: now(), message: "EİDS yetki doğrulaması yapılıyor." });
    jobs[l.id] = job;
    saveJobs();
    saveListings();
    schedule(l.id, 0);
    return { ok: true, state: "EIDS_BEKLIYOR" };
  }

  /** Bekleyen sorguyu iptal eder (ilan silindi / yetki düştü / süresi doldu). */
  function cancel(id) {
    if (timers.has(id)) { clearT(timers.get(id)); timers.delete(id); }
    if (jobs[id]) { delete jobs[id]; saveJobs(); }
  }

  function retryNow(id) {
    const l = getListing(id);
    if (!l || !l.eidsCheck) return { ok: false, error: "Bu ilanda EİDS sorgusu yok." };
    if (!jobs[id]) return { ok: false, error: "İş kaydı yok; sorgu yeniden başlatılmalı." };
    const c = l.eidsCheck;
    c.state = "EIDS_BEKLIYOR"; c.hold = null; c.holdReason = null; c.nextAt = now();
    c.n500 = 0; c.nUnc = 0; c.firstUncertainAt = null; c.lastOutcome = null;
    saveListings();
    audit({ type: "note", ilanNo: id, note: "Yönetici yeniden denedi" });
    schedule(id, 0);
    return { ok: true };
  }

  function resume() {
    let dropped = 0;
    Object.keys(jobs).forEach((id) => {
      const l = getListing(id);
      const c = l && l.eidsCheck;
      // İlanı silinmiş ya da sorgusu kapanmış iş kuyrukta kalmasın (iş kaydında vergi no durur)
      if (!l || !c || c.state !== "EIDS_BEKLIYOR") { delete jobs[id]; dropped++; return; }
      if (c.hold) return;
      schedule(id, Math.max(0, (c.nextAt || 0) - now()));
    });
    if (dropped) saveJobs();
  }

  /** Yalnız MOCK modda test ucu için: ilan durumuna dokunmadan tek sorgu. */
  async function probe(input) {
    const res = await client.check(input);
    audit({ type: "check", ilanNo: input.ilanNo || "probe", tasinmazId: input.tasinmazId, kullaniciKodu: mask(input.kullaniciKodu), attempt: 1, httpStatus: res.httpStatus, err: res.code === "OK" ? null : res.code, outcome: res.outcome, data: res.data });
    return res;
  }

  function status() {
    const all = readAudit();
    const recent = all.filter((e) => e.type !== "note").slice(-50).reverse().map((e) => Object.assign({}, e, { support: supportText(e) }));
    const held = Object.keys(jobs).map((id) => { const l = getListing(id); return l && l.eidsCheck && l.eidsCheck.hold ? { id, reason: l.eidsCheck.holdReason, state: l.eidsCheck.state } : null; }).filter(Boolean);
    return { mode: client.mode, queued: timers.size, pending: Object.keys(jobs).length, held, recent, alarms: all.filter((e) => e.type === "alarm").slice(-20).reverse() };
  }

  return { submit, cancel, attempt, retryNow, resume, hasJob: (id) => !!jobs[id], probe, status, audit, alarm, supportText, findSuccess, mask, STATES, _jobs: () => jobs };
}

module.exports = { create, mask, STATES };
