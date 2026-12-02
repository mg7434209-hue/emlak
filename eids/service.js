"use strict";
/**
 * EİDS doğrulama servisi: sorguyu kullanıcı isteğini BLOKLAMADAN arka planda yürütür.
 *
 *   submit(ilan)  → ilan.eidsCheck.state = "EIDS_BEKLIYOR" (anında döner)
 *   attempt(ilan) → istemci (mock/live) çağrılır, sonuç sınıflandırılır:
 *       OK          → ONAYLI (+ publishUntil)            · kullanıcıya bildirim
 *       ERR-004     → REDDEDILDI (ilan status "rejected") · kullanıcıya bildirim
 *       ERR-002     → KULLANICI_KODU_GEREKLI              · kullanıcıya "e-Devlet'e yönlen"
 *       ERR-100     → HATALI_ALAN                         · kullanıcıya bildirim
 *       401/403, ERR-001, ERR-101/404, bilinmeyen → ilan beklemede kalır, hold="admin", ADMİN alarmı (kullanıcıya değil)
 *       500         → artan aralıkla en çok 3 tekrar
 *       504/zaman aşımı → sonuç BELİRSİZ: önce kendi audit kaydına bak; 3., 7., 15. dakikada en çok 3 tekrar
 *
 * Bu modül ilanı ASLA "active" yapmaz: yayın kilidi (LISTINGS_PUBLISH_ENABLED) ve yayına geçiş
 * kararı server.js'te kalır. Denetim kaydı `eids-audit.jsonl` (yalnız beyaz listedeki alanlar:
 * zaman, HTTP kodu, ERR kodu, MASKELİ kullaniciKodu, tasinmazId, ilanNo). Authorization, parola,
 * VKN ve istek gövdesi hiçbir yere yazılmaz. VKN yalnız `eids-jobs.json` iş kuyruğunda durur
 * (sonuç gelince silinir; herkese kapalı).
 */
const fs = require("fs");
const path = require("path");
const { REJECT_MESSAGE, EidsInputError, UUID, buildBody, resolvePublishUntil } = require("./client");

const STATES = ["EIDS_BEKLIYOR", "ONAYLI", "REDDEDILDI", "KULLANICI_KODU_GEREKLI", "HATALI_ALAN"];
const DUMMY_FIRMA = "00000000-0000-4000-8000-000000000000";

function mask(code) {
  const s = String(code || "");
  return UUID.test(s) ? s.slice(0, 8) + "…" + s.slice(-4) : null;
}

function create(ctx) {
  const { dataDir, client, getListing, getUser } = ctx;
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
      err: e.err || null, outcome: e.outcome || null, mode: client.mode,
    };
    if (e.alarm) rec.alarm = String(e.alarm).slice(0, 300);
    if (e.note) rec.note = String(e.note).slice(0, 200);
    if (e.data) rec.data = { il: e.data.il, ilce: e.data.ilce, mahalle: e.data.mahalle, ada: e.data.ada, parsel: e.data.parsel, ilanSuresi: e.data.ilanSuresi };
    try { fs.mkdirSync(dataDir, { recursive: true }); fs.appendFileSync(AUDIT, JSON.stringify(rec) + "\n", { mode: 0o600 }); } catch (err) { log.warn("[EİDS] denetim kaydı yazılamadı"); }
    return rec;
  }
  function readAudit() {
    try { return fs.readFileSync(AUDIT, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean); } catch (e) { return []; }
  }
  function findSuccess(ilanNo) {
    const all = readAudit();
    for (let i = all.length - 1; i >= 0; i--) if (all[i].type === "check" && all[i].ilanNo === ilanNo && all[i].outcome === "OK" && all[i].data) return all[i];
    return null;
  }
  function supportText(e) {
    return [
      "EİDS destek kaydı",
      "Zaman: " + e.at,
      "HTTP kodu: " + (e.httpStatus == null ? "-" : e.httpStatus),
      "ERR kodu: " + (e.err || "-"),
      "kullaniciKodu: " + (e.kullaniciKodu || "-"),
      "tasinmazId: " + (e.tasinmazId == null ? "-" : e.tasinmazId),
      "ilanNo: " + (e.ilanNo || "-"),
      "Sonuç: " + (e.outcome || e.type || "-") + (e.mode ? " (" + e.mode + ")" : ""),
    ].join("\n");
  }

  function alarm(code, text, ilanNo, meta) {
    const m = meta || {};
    audit({ type: "alarm", ilanNo, err: code, alarm: text, tasinmazId: m.tasinmazId, kullaniciKodu: m.kullaniciKodu, httpStatus: m.httpStatus, attempt: m.attempt });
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

  function applyOk(l, data, fromAudit) {
    const c = l.eidsCheck;
    c.state = "ONAYLI";
    c.result = { il: data.il, ilce: data.ilce, mahalle: data.mahalle, ada: data.ada, parsel: data.parsel };
    const pu = resolvePublishUntil(data.ilanSuresi, now(), cfg.defaultListingDays);
    c.publishUntil = pu.date.toISOString();
    c.publishUntilSource = pu.source;
    c.checkedAt = new Date(now()).toISOString();
    c.message = "Taşınmaz EİDS doğrulaması tamamlandı.";
    c.hold = null;
    finalize(l);
    notifyOwner(l, "eids_onay", "EİDS doğrulaması tamamlandı", "Taşınmazınız için e-Devlet (EİDS) doğrulaması başarılı. İlan yayınlama açıldığında ilanınız yayına alınabilir.");
    if (fromAudit) audit({ type: "note", ilanNo: l.id, note: "Belirsiz sonuç: başarılı kayıt denetim günlüğünden alındı" });
  }

  function handle(l, job, res, kkMasked) {
    const meta = { tasinmazId: job.tasinmazId, kullaniciKodu: kkMasked, httpStatus: res.httpStatus, attempt: l.eidsCheck.attempts };
    const c = l.eidsCheck;
    c.lastOutcome = res.outcome;
    c.lastCode = res.code;
    c.lastAt = new Date(now()).toISOString();
    switch (res.outcome) {
      case "OK": return applyOk(l, res.data, false);
      case "REJECTED":
        c.state = "REDDEDILDI"; c.message = res.userMessage || REJECT_MESSAGE;
        if (l.status !== "active") l.status = "rejected";   // yayında değil; ilan SİLİNMEZ
        finalize(l);
        return notifyOwner(l, "eids_red", "İlan reddedildi", c.message);
      case "REAUTH":
        c.state = "KULLANICI_KODU_GEREKLI"; c.message = res.userMessage; c.reauth = true;
        finalize(l);
        return notifyOwner(l, "eids_reauth", "e-Devlet doğrulamasını yenileyin", res.userMessage);
      case "FIELD_ERROR":
        c.state = "HATALI_ALAN"; c.message = res.userMessage;
        finalize(l);
        return notifyOwner(l, "eids_alan", "Taşınmaz bilgilerini kontrol edin", res.userMessage);
      case "TRANSIENT": {
        const n = c.n500 || 0;
        if (n < cfg.retry500Sec.length) {
          c.n500 = n + 1; c.nextAt = now() + cfg.retry500Sec[n] * 1000;
          saveListings(); return schedule(l.id, cfg.retry500Sec[n] * 1000);
        }
        return hold(l, res.code, "Geçici hata için tekrar hakkı tükendi (" + res.code + ").", meta);
      }
      case "UNCERTAIN": {
        c.firstUncertainAt = c.firstUncertainAt || now();
        const n = c.nUnc || 0;
        if (n < cfg.uncertainMin.length) {
          c.nUnc = n + 1; c.nextAt = c.firstUncertainAt + cfg.uncertainMin[n] * 60000;
          saveListings(); return schedule(l.id, c.nextAt - now());
        }
        return hold(l, res.code, "Sonuç belirsiz kaldı; otomatik tekrarlar tükendi (" + res.code + ").", meta);
      }
      default:   // ADMIN_ALARM, UNKNOWN: kullanıcıya DEĞİL, yöneticiye
        return hold(l, res.code, res.alarm || ("EİDS hatası: " + res.code), meta);
    }
  }
  function hold(l, code, text, meta) {
    const c = l.eidsCheck;
    c.hold = "admin"; c.holdReason = code; c.nextAt = null;   // ilan EIDS_BEKLIYOR'da kalır; yönetici düzeltince yeniden dener
    saveListings();
    alarm(code, text, l.id, meta);
  }

  async function attempt(id) {
    const l = getListing(id);
    const job = jobs[id];
    if (!l || !job) return;
    const c = l.eidsCheck;
    if (!c || c.state !== "EIDS_BEKLIYOR" || c.hold || inflight.has(id)) return;
    inflight.add(id);
    try {
      if (c.lastOutcome === "UNCERTAIN") {          // belirsiz sonuç: aynı ilanNo için başarılı kayıt var mı?
        const prior = findSuccess(id);
        if (prior) return applyOk(l, prior.data, true);
      }
      const u = getUser ? getUser(l.ownerId) : null;
      const kk = (u && u.eidsKullaniciKodu) || job.kullaniciKodu;
      c.attempts = (c.attempts || 0) + 1;
      let res;
      try {
        res = await client.check({ kullaniciKodu: kk, vergiNo: job.vergiNo, tasinmazId: job.tasinmazId, ilanNo: id, yabanciUyrukluDogrulama: job.yabanci === true });
      } catch (e) {
        res = e instanceof EidsInputError
          ? { outcome: "FIELD_ERROR", code: "LOCAL-VALIDATION", httpStatus: null, userMessage: "Taşınmaz bilgilerinizde bir alan hatası var. Taşınmaz numarasını kontrol edip yeniden deneyin." }
          : { outcome: "ADMIN_ALARM", code: "INTERNAL", httpStatus: null, alarm: "EİDS istemcisinde beklenmeyen hata" };
      }
      audit({ type: "check", ilanNo: id, tasinmazId: job.tasinmazId, kullaniciKodu: mask(kk), attempt: c.attempts, httpStatus: res.httpStatus, err: res.code === "OK" ? null : res.code, outcome: res.outcome, data: res.data });
      handle(l, job, res, mask(kk));
    } finally { inflight.delete(id); }
  }

  /** İlanı EIDS_BEKLIYOR'a alır ve arka planda sorgular; ANINDA döner. */
  function submit(listingId, opts) {
    const o = opts || {};
    const l = getListing(listingId);
    if (!l) return { ok: false, error: "İlan bulunamadı." };
    if (l.segment !== "emlak") return { ok: false, error: "EİDS Taşınmaz doğrulaması yalnız taşınmaz ilanları içindir." };
    const u = getUser ? getUser(l.ownerId) : null;
    const kk = o.kullaniciKodu || (u && u.eidsKullaniciKodu) || null;
    const rawNo = String(((l.details || {}).tasinmazNo) || "").trim();
    // yalnız tam rakamlı kayıt kullanılır (maskeli "•••••719" gibi değerden kısmi numara ÜRETİLMEZ)
    const tid = o.tasinmazId != null ? o.tasinmazId : (/^\d{5,12}$/.test(rawNo) ? Number(rawNo) : null);
    const yabanci = o.yabanci != null ? o.yabanci === true : (l.details || {}).yabanciUyruklu === "Evet";
    const base = { attempts: 0, requestedAt: new Date(now()).toISOString(), hold: null };
    if (!kk) {
      l.eidsCheck = Object.assign(base, { state: "KULLANICI_KODU_GEREKLI", reauth: true, message: "EİDS için önce e-Devlet ile doğrulama yapmanız gerekiyor." });
      saveListings();
      notifyOwner(l, "eids_reauth", "e-Devlet doğrulaması gerekli", l.eidsCheck.message);
      return { ok: true, state: l.eidsCheck.state };
    }
    try { buildBody({ kullaniciKodu: kk, vergiNo: o.vergiNo, tasinmazId: tid, ilanNo: l.id }, DUMMY_FIRMA); }
    catch (e) {
      if (!(e instanceof EidsInputError)) throw e;
      l.eidsCheck = Object.assign(base, { state: "HATALI_ALAN", message: "Taşınmaz bilgilerinizde bir alan hatası var. Taşınmaz numarasını kontrol edip yeniden deneyin." });
      saveListings();
      return { ok: false, state: "HATALI_ALAN", error: e.message };
    }
    l.eidsCheck = Object.assign(base, { state: "EIDS_BEKLIYOR", nextAt: now() });
    jobs[l.id] = { tasinmazId: tid, vergiNo: o.vergiNo == null || String(o.vergiNo).trim() === "" ? null : String(o.vergiNo).trim(), yabanci, kullaniciKodu: o.kullaniciKodu || null };
    saveJobs();
    saveListings();
    schedule(l.id, 0);
    return { ok: true, state: "EIDS_BEKLIYOR" };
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
    Object.keys(jobs).forEach((id) => {
      const l = getListing(id);
      const c = l && l.eidsCheck;
      if (!c || c.state !== "EIDS_BEKLIYOR" || c.hold) return;
      schedule(id, Math.max(0, (c.nextAt || 0) - now()));
    });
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

  return { submit, attempt, retryNow, resume, probe, status, supportText, findSuccess, mask, STATES, _jobs: () => jobs };
}

module.exports = { create, mask, STATES };
