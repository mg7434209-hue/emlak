/**
 * İlan AI — büyüme araçları (yalnız sunucu; `/buyume.js` 404'tür):
 *   1) ZİYARET KAYNAĞI SAYACI — çerezsiz, kişi/IP/UA saklamayan, günlük toplam. `DATA_DIR/kaynak.json`
 *      { "YYYY-MM-DD": { "<kaynak>": n, "kayit:<kaynak>": n } }.
 *   2) IndexNow — ilan yayına girince / çıkınca adres arama motorlarına bildirilir (yayın kapısına DOKUNMAZ; yalnız durumu izler).
 *   3) GÜNLÜK ÖZET — stdout'a TEK satır "GUNLUK-OZET {json}" (yalnız sayılar).
 * server.js bunu `createGrowth(ctx)` ile bir kez kurar; kurallar docs/uyelik-yonetim.md "BÜYÜME" ve docs/seo-aeo.md "IndexNow".
 */
"use strict";
const fs = require("fs");
const path = require("path");

// Tarayıcı olmayan / önizleme isteklerini sayma: yalnız "Mozilla/" ile başlayan ve bot/araç anahtar sözcüğü taşımayan UA sayılır.
const BOT_UA = /bot|crawl|spider|slurp|preview|facebookexternalhit|embedly|whatsapp|telegram|skype|discord|slack|headless|lighthouse|pagespeed|gtmetrix|pingdom|uptime|monitor|curl|wget|python|java\/|go-http|axios|node|undici|okhttp|libwww|scrapy|httpclient|chatgpt|gpt|claude|anthropic|perplexity|openai|ia_archiver|archive\.org|semrush|ahrefs|mj12|dotbot|petalbot|googleother|google-|bytespider|ccbot|amazonbot/i;
const SRC_IN = /^(k:[a-z0-9-]{1,24}|[a-z-]{1,24})$/;

function istanbulDay(ms) {
  return new Date(ms == null ? Date.now() : ms).toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });   // YYYY-MM-DD
}
const dayBack = (n) => istanbulDay(Date.now() - n * 86400000);

module.exports = function createGrowth(ctx) {
  const CONF = ctx.CONF, S = CONF.sources, DATA_DIR = ctx.DATA_DIR;
  const FILE = path.join(DATA_DIR, "kaynak.json");
  const OWN = new Set([new URL(ctx.SITE).hostname.toLowerCase(), "ilanai.info"]);

  // ── 1) Kaynak sayacı ────────────────────────────────────────────────────
  let DAYS = {};
  try { const j = JSON.parse(fs.readFileSync(FILE, "utf8")); if (j && typeof j === "object" && !Array.isArray(j)) DAYS = j; } catch (e) { /* yok ya da bozuk: boş başla */ }
  const prune = () => {
    const keep = dayBack(S.retainDays || 120);
    Object.keys(DAYS).forEach((d) => { if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d < keep) delete DAYS[d]; });
  };
  prune();
  let dirty = false, timer = null;
  function flush() {
    if (timer) { clearTimeout(timer); timer = null; }
    if (!dirty) return;
    dirty = false;
    try {
      prune();
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(FILE + ".tmp", JSON.stringify(DAYS));
      fs.renameSync(FILE + ".tmp", FILE);
    } catch (e) { console.error("Kaynak sayacı yazılamadı."); }
  }
  const later = () => { dirty = true; if (!timer) { timer = setTimeout(flush, +process.env.KAYNAK_FLUSH_MS || 10000); if (timer.unref) timer.unref(); } };
  function bump(key) {
    const d = istanbulDay();
    const day = DAYS[d] || (DAYS[d] = {});
    day[key] = (day[key] || 0) + 1;
    later();
  }
  // k kodu: günlük FARKLI kod sayısı sınırlı (bellek/dosya şişmesin); fazlası tek kovada toplanır
  function codeKey(prefix, code) {
    const day = DAYS[istanbulDay()] || {};
    const key = prefix + "k:" + code;
    if (day[key]) return key;
    const n = Object.keys(day).filter((x) => x.indexOf(prefix + "k:") === 0).length;
    return n >= (S.maxCodesPerDay || 30) ? prefix + "diger-kod" : key;
  }
  function isHuman(req) {
    if (req.method !== "GET") return false;
    const ua = String(req.headers["user-agent"] || "");
    if (!/^Mozilla\//.test(ua) || BOT_UA.test(ua)) return false;
    const purpose = String(req.headers["purpose"] || req.headers["sec-purpose"] || req.headers["x-moz"] || "").toLowerCase();
    if (/prefetch|prerender/.test(purpose)) return false;
    const dest = req.headers["sec-fetch-dest"];
    if (dest && dest !== "document") return false;
    return true;
  }
  /** Bir HTML sayfa açılışını sayar (server.js sendHtml çağırır). Kaynak: geçerli `k` kodu, yoksa Referer alan adı kovası; site içi gezinme sayılmaz. */
  function view(req, urlPath) {
    try {
      if (!isHuman(req) || /^\/admin(\.html)?$/.test(urlPath || "")) return null;
      const k = req.__query && req.__query.get("k");
      let key;
      if (k && S.codeRe.test(k)) key = codeKey("", k);
      else {
        const hostHdr = String(req.headers.host || "").split(":")[0].toLowerCase();
        const b = global.EMLAK.sourceBucket(req.headers.referer, [...OWN, hostHdr]);
        if (b === "ic") return null;
        key = b;
      }
      bump(key);
      return key;
    } catch (e) { return null; }
  }
  /** Kayıt kaynağını sayar: istemci sekmede tuttuğu kaynağı gönderir; üyeye YAZILMAZ. */
  function registration(src) {
    try {
      let key = "kayit:bilinmiyor";
      const s = typeof src === "string" ? src : "";
      if (SRC_IN.test(s)) {
        if (s.indexOf("k:") === 0) { if (S.codeRe.test(s.slice(2))) key = codeKey("kayit:", s.slice(2)); }
        else key = "kayit:" + (S.buckets.indexOf(s) >= 0 ? s : "diger");
      }
      bump(key);
      return key;
    } catch (e) { return null; }
  }
  /** Yayındaki ilanını silen üyenin belirttiği neden: yalnız günlük toplam (ilana/üyeye yazılmaz). Tanımsız değer sayılmaz. */
  function removal(reason) {
    try {
      const ids = ((ctx.CONF && ctx.CONF.removal && ctx.CONF.removal.reasons) || []).map((x) => x.id);
      if (typeof reason !== "string" || ids.indexOf(reason) < 0) return null;
      bump("kaldirma:" + reason);
      return reason;
    } catch (e) { return null; }
  }
  function sumDays(n) {
    const out = {};
    for (let i = 0; i < n; i++) {
      const day = DAYS[dayBack(i)];
      if (day) Object.keys(day).forEach((k) => { out[k] = (out[k] || 0) + day[k]; });
    }
    return out;
  }
  const split = (m) => {
    const ziyaret = [], kayit = [], kaldirma = [];
    Object.keys(m).forEach((k) => (k.indexOf("kayit:") === 0 ? kayit.push({ kaynak: k.slice(6), n: m[k] })
      : k.indexOf("kaldirma:") === 0 ? kaldirma.push({ kaynak: k.slice(9), n: m[k] }) : ziyaret.push({ kaynak: k, n: m[k] })));
    const by = (a, b) => b.n - a.n || (a.kaynak < b.kaynak ? -1 : 1);
    return { ziyaret: ziyaret.sort(by), kayit: kayit.sort(by), kaldirma: kaldirma.sort(by) };
  };
  function report() {
    return { son7: split(sumDays(7)), son30: split(sumDays(30)), bugun: split(DAYS[istanbulDay()] || {}), indexnow: IN.status() };
  }

  // ── 2) IndexNow ─────────────────────────────────────────────────────────
  const INCONF = CONF.indexnow || {};
  const IN = (() => {
    const env = String(process.env.INDEXNOW || "").trim();
    const enabled = env !== "0" && (env === "1" || !!(process.env.RAILWAY_ENVIRONMENT || process.env.RAILWAY_ENVIRONMENT_NAME || process.env.RAILWAY_PROJECT_ID)) && !!ctx.publishEnabled && !!INCONF.key;
    const endpoint = process.env.INDEXNOW_URL || INCONF.endpoint;
    const STATE = path.join(DATA_DIR, "indexnow-durum.json");
    const queue = new Set();
    let prev = null, qTimer = null, last = null, tickTimer = null;
    const siteHost = new URL(ctx.SITE).host;
    const pubMap = () => { const m = {}; ctx.listings().forEach((l) => { if (l.status === "active") m[l.id] = l.ownerId || ""; }); return m; };
    const adrs = (id, owner) => [ctx.SITE + "/ilan.html?id=" + encodeURIComponent(id)]
      .concat(owner ? [ctx.SITE + "/magaza.html?u=" + encodeURIComponent(owner)] : []);
    async function send() {
      qTimer = null;
      const all = [...queue]; queue.clear();
      for (let i = 0; i < all.length; i += INCONF.maxUrls || 100) {
        const urlList = all.slice(i, i + (INCONF.maxUrls || 100));
        try {
          const r = await fetch(endpoint, {
            method: "POST", headers: { "Content-Type": "application/json; charset=utf-8" },
            body: JSON.stringify({ host: siteHost, key: INCONF.key, keyLocation: ctx.SITE + "/" + INCONF.key + ".txt", urlList }),
            signal: AbortSignal.timeout(10000),
          });
          last = { at: new Date().toISOString(), count: urlList.length, status: r.status, ok: r.status >= 200 && r.status < 300 };
          console.log("IndexNow: " + urlList.length + " adres " + (last.ok ? "bildirildi" : "bildirilemedi") + " (HTTP " + r.status + ")");
        } catch (e) {
          last = { at: new Date().toISOString(), count: urlList.length, status: 0, ok: false };
          console.log("IndexNow: " + urlList.length + " adres bildirilemedi (bağlantı hatası)");
        }
      }
    }
    function enqueue(urls) {
      urls.forEach((u) => queue.add(u));
      if (!qTimer && queue.size) { qTimer = setTimeout(() => { send().catch(() => {}); }, +process.env.INDEXNOW_DEBOUNCE_MS || (INCONF.debounceSec || 60) * 1000); if (qTimer.unref) qTimer.unref(); }
    }
    // Yayın durumunu izler: yeni yayına giren ya da yayından çıkan (silinen dahil) her ilan için adres kuyruğa girer.
    // İlk çalışmada kayıtlı önceki durum (yeniden başlatma sırasında olan değişiklikler de yakalansın) ya da mevcut durum esas alınır.
    function tick() {
      try {
        const cur = pubMap();
        if (prev === null) {
          try { const j = JSON.parse(fs.readFileSync(STATE, "utf8")); prev = j && j.active && typeof j.active === "object" ? j.active : cur; } catch (e) { prev = cur; }
        }
        const urls = [];
        Object.keys(cur).forEach((id) => { if (!(id in prev)) urls.push(...adrs(id, cur[id])); });
        Object.keys(prev).forEach((id) => { if (!(id in cur)) urls.push(...adrs(id, prev[id])); });
        const changed = urls.length > 0 || Object.keys(cur).length !== Object.keys(prev).length;
        prev = cur;
        if (urls.length) enqueue([...new Set(urls)]);
        if (changed || !fs.existsSync(STATE)) { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(STATE + ".tmp", JSON.stringify({ active: cur })); fs.renameSync(STATE + ".tmp", STATE); }
      } catch (e) { /* izleme hatası yayını etkilemez */ }
    }
    function start() {
      if (!enabled) return;
      tick();
      tickTimer = setInterval(tick, +process.env.INDEXNOW_TICK_MS || 20000); if (tickTimer.unref) tickTimer.unref();
    }
    return { enabled, start, tick, status: () => ({ enabled, queued: queue.size, last }) };
  })();

  // ── 3) Günlük özet satırı (yalnız sayılar; ad, e-posta, telefon, başlık, kimlik, jeton YOK) ──
  function summary() {
    const now = Date.now(), d24 = now - 86400000, within = (iso) => { const t = Date.parse(iso || ""); return t > d24; };
    const users = ctx.users(), listings = ctx.listings();
    const type = (u) => (["emlak_isletmesi", "galeri"].includes(u.userType) ? u.userType : "bireysel");
    const byType = (arr) => arr.reduce((m, u) => { const k = type(u); m[k] = (m[k] || 0) + 1; return m; }, {});
    const byStatus = listings.reduce((m, l) => { m[l.status || "yok"] = (m[l.status || "yok"] || 0) + 1; return m; }, {});
    const flat = (m) => m.ziyaret.reduce((o, x) => { o[x.kaynak] = x.n; return o; }, {});
    const flatK = (m) => m.kayit.reduce((o, x) => { o[x.kaynak] = x.n; return o; }, {});
    const bugun = split(DAYS[istanbulDay()] || {}), dun = split(DAYS[dayBack(1)] || {});
    return {
      tarih: istanbulDay(),
      uye: { toplam: users.length, son24sa: users.filter((u) => within(u.created)).length, son24saTur: byType(users.filter((u) => within(u.created))) },
      ilan: { durum: byStatus, son24saYayina: listings.filter((l) => l.status === "active" && within(l.eidsVerifiedAt)).length },
      vitrinTalebi: listings.filter((l) => l.vitrinReq).length,
      acikSikayet: ctx.reports().filter((r) => r.status === "open").length,
      denetimNotu: (() => { try { const m = ctx.modStatus ? ctx.modStatus() : null; return m ? { gorulmemis: m.unseen, aiBekleyen: m.pending, aiAcik: !!m.ai } : undefined; } catch (e) { return undefined; } })(),
      mesajSon24sa: ctx.messages().filter((m) => within(m.date)).length,
      acilis: { bugun: flat(bugun), dun: flat(dun) },
      kayitKaynak: { bugun: flatK(bugun), dun: flatK(dun) },
      ilanKaldirma: { bugun: bugun.kaldirma.reduce((o, x) => { o[x.kaynak] = x.n; return o; }, {}), dun: dun.kaldirma.reduce((o, x) => { o[x.kaynak] = x.n; return o; }, {}) },
      fotoMB: Math.round((ctx.usageBytes() / 1048576) * 10) / 10,
    };
  }
  function summaryLine() { return "GUNLUK-OZET " + JSON.stringify(summary()); }
  function startSummary() {
    const run = () => { try { console.log(summaryLine()); } catch (e) { console.error("Günlük özet üretilemedi."); } };
    const first = setTimeout(run, +process.env.OZET_ILK_MS || 60000); if (first.unref) first.unref();
    const iv = setInterval(run, +process.env.OZET_ARALIK_MS || 3600000); if (iv.unref) iv.unref();
  }

  return { view, registration, removal, report, flush, summary, summaryLine, startSummary, indexnow: IN };
};
