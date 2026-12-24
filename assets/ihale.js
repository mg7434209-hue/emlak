/* İlan AI — İhale (açık artırma) arayüzü: ihaleler · ihale · ihale-olustur · ihale-yonetim */
(function () {
  "use strict";
  const E = window.EMLAK || {};
  const A = E.auth;
  const page = document.body.dataset.page;
  if (["ihaleler", "ihale", "ihale-olustur", "ihale-yonetim", "admin"].indexOf(page) < 0) return;
  let LOCKED = false;   // yayın kilidi (api/site/status); kilitliyken ihale açılmaz

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (n) => new Intl.NumberFormat("tr-TR").format(Math.round(Number(n) || 0));
  const money = (n) => fmt(n) + " ₺";
  const dt = (iso) => new Date(iso).toLocaleString("tr-TR", { day: "2-digit", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const safePhoto = (p) => (/^(u\/[\w.-]+|assets\/img\/[\w./-]+)$/.test(p || "") ? p : "");
  const qs = new URLSearchParams(location.search);
  let skew = 0;                       // sunucu saati − istemci saati (ms)
  const nowMs = () => Date.now() + skew;
  const syncClock = (iso) => { const t = new Date(iso).getTime(); if (Number.isFinite(t)) skew = t - Date.now(); };

  async function api(path, opts, admin) {
    const headers = { "Content-Type": "application/json" };
    if (A && A.token && A.token()) headers["X-User-Token"] = A.token();
    if (admin) { const t = sessionStorage.getItem("emlakai.adminToken"); if (t) headers["X-Admin-Token"] = t; }
    const r = await fetch(path, Object.assign({ headers }, opts || {}));
    let j = {}; try { j = await r.json(); } catch (e) {}
    j.__status = r.status; j.__ok = r.ok;
    return j;
  }
  const toData = (file) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(file); });
  // Belgeler yetki başlığı ister: indirip geçici adreste açılır
  async function openDoc(aid, key, admin) {
    const headers = {};
    if (A && A.token && A.token()) headers["X-User-Token"] = A.token();
    if (admin) { const t = sessionStorage.getItem("emlakai.adminToken"); if (t) headers["X-Admin-Token"] = t; }
    const r = await fetch("api/auction/doc?id=" + encodeURIComponent(aid) + "&key=" + encodeURIComponent(key), { headers });
    if (!r.ok) { E.ui.notice("Belge açılamadı.", "error"); return; }
    const url = URL.createObjectURL(await r.blob());
    window.open(url, "_blank");
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  const post = (path, body, admin) => api(path, { method: "POST", body: JSON.stringify(body) }, admin);

  function cd(ms) {
    if (ms <= 0) return "00:00:00";
    const s = Math.floor(ms / 1000), d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    const p = (n) => String(n).padStart(2, "0");
    return (d ? d + " gün " : "") + p(h) + ":" + p(m) + ":" + p(x);
  }
  // "Gerçek değere göre yüzde kaç altında" (satıcı beyanı)
  function discText(a, price) {
    if (!a.marketValue) return "";
    const pct = Math.round((1 - price / a.marketValue) * 1000) / 10;
    if (pct > 0) return "Gerçek değerin %" + String(pct).replace(".", ",") + " altında";
    if (pct < 0) return "Beyan edilen değerin %" + String(-pct).replace(".", ",") + " üzerinde";
    return "Beyan edilen değere eşit";
  }
  const PHASE = { live: ["Canlı", "live"], scheduled: ["Yaklaşan", "soon"], ended: ["Sona erdi", "end"], pending: ["Onay bekliyor", "soon"], cancelled: ["İptal", "end"] };

  // ── Liste ───────────────────────────────────────────────────────────────
  function card(a) {
    const ph = PHASE[a.phase] || PHASE.ended;
    const target = a.phase === "scheduled" ? a.startsAt : a.endsAt;
    const photo = safePhoto(a.photo);
    return '<a class="auc-card" href="ihale.html?id=' + encodeURIComponent(a.aid) + '">' +
      '<div class="auc-media">' + (photo ? '<img src="' + EMLAK.thumbOf(photo) + '" alt="' + esc(a.title) + '" loading="lazy">' : '<div class="auc-noimg">' + EMLAK.icon("gavel") + '</div>') +
      '<span class="auc-badge ' + ph[1] + '">' + ph[0] + '</span></div>' +
      '<div class="auc-body"><div class="auc-title">' + esc(a.title) + '</div>' +
      '<div class="auc-loc">' + EMLAK.icon("pin") + ' ' + esc([a.city, a.district].filter(Boolean).join(" / ") || "—") + '</div>' +
      (a.marketValue ? '<div class="auc-disc">' + discText(a, a.startPrice) + "</div>" : "") +
      '<div class="auc-price"><small>' + (a.bidCount ? "Güncel teklif" : "Başlangıç bedeli") + '</small><b>' + money(a.current) + '</b></div>' +
      '<div class="auc-meta"><span>' + a.bidCount + ' teklif</span><span data-cd="' + esc(target) + '" data-phase="' + a.phase + '"></span></div></div></a>';
  }
  async function pageList() {
    const root = $("#auctionList");
    const draw = async () => {
      const j = await api("api/auctions");
      if (j.serverNow) syncClock(j.serverNow);
      const all = j.auctions || [];
      const group = (title, list) => list.length ? '<h2 class="auc-h">' + title + '</h2><div class="auc-grid">' + list.map(card).join("") + "</div>" : "";
      const live = all.filter((a) => a.phase === "live").sort((a, b) => new Date(a.endsAt) - new Date(b.endsAt));
      const soon = all.filter((a) => a.phase === "scheduled").sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt));
      const done = all.filter((a) => a.phase === "ended").sort((a, b) => new Date(b.endsAt) - new Date(a.endsAt));
      root.innerHTML = all.length
        ? group("Şu an canlı", live) + group("Yaklaşan ihaleler", soon) + group("Sona erenler", done)
        : '<div class="home-empty"><b>Henüz ihale yok</b><span>' + (LOCKED ? "İhale yayını, EİDS entegrasyonu tamamlanana kadar kapalıdır." : "İlk ihaleyi siz açabilirsiniz: yayındaki ilanınızı ihaleye çıkarın.") + "</span>" + (LOCKED ? "" : '<a class="btn" href="ihale-olustur.html">İlanımı ihaleye çıkar</a>') + "</div>";
      tickCountdowns();
    };
    await draw();
    setInterval(draw, 15000);
  }
  function tickCountdowns() {
    $$(".auc-meta [data-cd]").forEach((el) => {
      const left = new Date(el.dataset.cd).getTime() - nowMs();
      el.textContent = el.dataset.phase === "ended" ? "" : (el.dataset.phase === "scheduled" ? "Açılışa " : "Kalan ") + cd(left);
    });
  }
  setInterval(tickCountdowns, 1000);

  // ── Detay ───────────────────────────────────────────────────────────────
  async function pageDetail() {
    const root = $("#auctionDetail");
    const id = qs.get("id");
    let a = null, busy = false, flash = "";
    const load = async () => {
      const j = await api("api/auction?id=" + encodeURIComponent(id));
      if (!j.__ok) { root.innerHTML = '<div class="home-empty"><b>İhale bulunamadı</b><a class="btn" href="ihaleler.html">İhalelere dön</a></div>'; return false; }
      syncClock(j.serverNow); a = j; return true;
    };
    function valueBox() {
      if (!a.marketValue) {
        return a.declaredValue ? '<div class="auc-format auc-value"><h3>Değer</h3><p class="muted">Satıcının beyan ettiği değer: <b>' + money(a.declaredValue) + '</b>. Yönetici, site içi emsal ilanlara göre onaylayınca gerçek değer ve indirim yüzdesi burada yayınlanır.</p></div>' : "";
      }
      const p = a.current, fee = (pct) => Math.round(p * pct / 100);
      const rows = [["KDV (%" + a.vatPct + ")", fee(a.vatPct), a.vatPct], ["Tapu harcı (%" + a.deedPct + ")", fee(a.deedPct), a.deedPct], ["Emlakçı komisyonu (%" + a.commissionPct + ")", fee(a.commissionPct), a.commissionPct]];
      const extra = rows.reduce((t, r) => t + r[1], 0);
      return '<div class="auc-format auc-value"><h3>Değer ve tahmini maliyet</h3>' +
        '<div class="auc-vrow"><span>Gerçek değer <small class="ok-badge">✓ Yönetici onaylı</small>' + (a.valueBasis ? ' <small class="muted">(satıcı dayanağı: ' + esc(a.valueBasis) + ')</small>' : "") + '</span><b>' + money(a.marketValue) + '</b></div>' +
        (a.valueNote ? '<small class="muted">' + esc(a.valueNote) + "</small>" : "") +
        '<div class="auc-vrow"><span>Başlangıç bedeli</span><b>' + money(a.startPrice) + '</b></div>' +
        '<div class="auc-disc big">' + discText(a, a.startPrice) + ' <small>(başlangıçta)</small></div>' +
        (a.bidCount ? '<div class="auc-disc big">' + discText(a, a.current) + ' <small>(güncel teklifle)</small></div>' : "") +
        '<h4>' + (a.bidCount ? "Güncel teklifle" : "Başlangıç bedeliyle") + " tahmini ek giderler</h4>" +
        rows.map((r) => '<div class="auc-vrow"><span>' + r[0] + '</span><b>' + (r[2] ? money(r[1]) : "yok") + "</b></div>").join("") +
        '<div class="auc-vrow tot"><span>Tahmini toplam maliyet</span><b>' + money(p + extra) + "</b></div>" +
        (a.comps && a.comps.length ? '<h4>Değerin dayandığı emsal ilanlar (site içi)</h4>' + a.comps.map((c) => '<div class="auc-vrow"><span><a href="ilan.html?id=' + encodeURIComponent(c.id) + '">' + esc(c.title) + '</a>' + (c.district ? ' <small class="muted">' + esc(c.district) + "</small>" : "") + '</span><b>' + money(c.price) + (c.perM2 ? ' <small class="muted">· ' + fmt(c.perM2) + " ₺/m²</small>" : "") + "</b></div>").join("") : "") +
        '<small class="muted">Gerçek değer, yönetici tarafından İlan AI’da yayınlanan benzer ilanlara bakılarak onaylanmıştır; ekspertiz raporu değildir. KDV, tapu harcı ve komisyon oranları satıcı beyanıdır; mevzuata ve işleme göre değişebilir, işlem öncesi noter/tapu/vergi danışmanınızla teyit edin.</small></div>';
    }
    function formatBox() {
      return '<div class="auc-format"><h3>İhale biçimi ve satış koşulları</h3><ol>' +
        '<li><b>Açık artırma:</b> Teklifler herkese açık, en yüksek teklif kazanır. Son ' + a.ext + ' dakikada gelen teklif süreyi uzatır.</li>' +
        '<li><b>Teminat:</b> Teklif için başlangıç bedelinin %' + a.depositPct + '’i kadar iade edilebilir teminat yatırılır; kazanmazsanız iade edilir.</li>' +
        '<li><b>Ödeme ve tapu:</b> Kazanan, ihale bitiminden itibaren <b>' + a.payDays + ' gün içinde</b> kalan bedeli (kazanılan tutar − teminat) öder ve tapu / devir işlemini tamamlar.</li>' +
        '<li><b>Vazgeçme:</b> ' + a.payDays + ' gün içinde ödeme yapılmazsa teminat irat kaydedilir ve satış gerçekleşmez.</li>' +
        '<li><b>Belgeler:</b> Satıcı, ' + (a.docLabels || []).map(esc).join("; ") + ' belgelerini yükler; yönetici inceler ve onaylamadan ihale yayına girmez. ' +
        (a.docsVerified ? '<b class="auc-ok">✓ Bu ihalenin belgeleri incelenmiştir.</b>' : "") + '</li>' +
        '<li><b>Sorumluluk:</b> Satıcı, konu üzerinde icra, haciz veya ihtiyati tedbir bulunmadığını beyan eder. İnceleme belge kontrolüdür; alıcı, tapu kaydını işlem öncesi ayrıca doğrulamalıdır.</li>' +
        '</ol></div>';
    }
    function docsBox() {
      if (!a.docs) return "";
      if (a.phase !== "pending") return "";
      const done = a.docs.every((d) => d.uploaded);
      return '<div class="auc-box warn auc-docs"><b>Zorunlu belgeler</b><p>İhalenin yayına girmesi için belgelerin tümünü yükleyin (PDF, JPG, PNG · en çok 5 MB). Belgeleri yalnız siz ve yönetici görür.</p>' +
        (a.docNote ? '<div class="auc-flash">Yönetici notu: ' + esc(a.docNote) + "</div>" : "") +
        a.docs.map((d) => '<div class="auc-doc"><span>' + (d.uploaded ? "✓ " : "○ ") + esc(d.label) + (d.uploaded ? ' <small class="muted">(' + esc(d.name) + ")</small>" : "") + '</span>' +
          '<label class="btn ghost auc-up">' + (d.uploaded ? "Değiştir" : "Yükle") + '<input type="file" data-doc="' + d.key + '" accept="application/pdf,image/jpeg,image/png,image/webp" hidden></label></div>').join("") +
        '<small class="muted">' + (done ? "Tüm belgeler yüklendi. Yönetici incelemesi bekleniyor." : "Eksik belge var.") + '</small></div>';
    }
    function depositBox() {
      const u = A && A.user && A.user();
      if (a.phase === "ended" || a.phase === "cancelled") return "";
      if (a.owner) return '<div class="auc-box">Bu sizin ihaleniz. Kendi ihalenize teklif veremezsiniz.</div>';
      if (!u) return '<div class="auc-box"><b>Teklif vermek için giriş yapın.</b><p>Üye olduktan sonra teminat yatırarak ihaleye katılabilirsiniz.</p><a class="btn" href="giris.html?next=' + encodeURIComponent("ihale.html?id=" + id) + '">Giriş yap / üye ol</a></div>';
      const d = a.myDeposit;
      if (!d) return '<div class="auc-box"><b>Teminat gerekli: ' + money(a.depositAmount) + '</b> <span class="muted">(başlangıç bedelinin %' + a.depositPct + '’i)</span>' +
        '<p>Teminat iade edilebilirdir: ihaleyi kazanmazsanız tamamen iade edilir, kazanırsanız bedelden düşülür. Kazanıp satın almaktan vazgeçerseniz teminat irat kaydedilir.</p>' +
        '<button class="btn" id="aucDep">Teminat talebi oluştur</button></div>';
      if (d.status === "requested") return '<div class="auc-box warn"><b>Teminat bekleniyor</b><p>Tutar: <b>' + money(d.amount) + '</b> · Açıklamaya şu kodu yazın: <b class="auc-ref">' + esc(d.ref) + '</b></p>' +
        (a.depositInfo ? '<p class="auc-pre">' + esc(a.depositInfo) + '</p>' : '<p>Ödeme bilgileri size iletilecektir. Ödemeniz yönetici tarafından onaylandığında teklif verebilirsiniz.</p>') + '</div>';
      if (d.status === "paid") return '<div class="auc-box ok"><b>✓ Teminatınız onaylandı</b> <span class="muted">(' + money(d.amount) + ')</span></div>';
      return '<div class="auc-box"><b>Teminat durumu:</b> ' + ({ refund_due: "iade edilecek", refunded: "iade edildi", applied_pending: "bedele mahsup edilecek", applied: "bedele mahsup edildi", forfeited: "irat kaydedildi" }[d.status] || esc(d.status)) + '</div>';
    }
    function bidBox() {
      if (a.phase !== "live" || a.owner) return "";
      const d = a.myDeposit;
      if (!d || d.status !== "paid") return "";
      const step = a.minStep, min = a.nextMin;
      return '<div class="auc-box bid"><div class="auc-leading">' + (a.leading ? "✓ En yüksek teklif sizin" : "Teklifiniz geçildi ya da henüz teklif vermediniz") + '</div>' +
        '<div class="auc-quick">' + [0, 1, 2, 5].map((k) => '<button type="button" class="chip" data-amt="' + (min + k * step) + '">' + money(min + k * step) + "</button>").join("") + '</div>' +
        '<div class="auc-form"><input id="aucAmt" type="text" inputmode="numeric" value="' + fmt(min) + '" aria-label="Teklif tutarı (₺)"><button class="btn" id="aucBid">Teklif ver</button></div>' +
        '<small class="muted">En az ' + money(min) + ' · artış adımı ' + money(step) + '. Verilen teklif geri alınamaz.</small></div>';
    }
    function render() {
      const ph = PHASE[a.phase] || PHASE.ended;
      const photo = safePhoto(a.photo);
      const target = a.phase === "scheduled" ? a.startsAt : a.endsAt;
      let res = "";
      if (a.phase === "ended" && a.result) {
        res = a.result.hasWinner
          ? '<div class="auc-box ' + (a.won ? "ok" : "") + '"><b>İhale sona erdi.</b> Kazanan teklif: <b>' + money(a.result.amount) + '</b> (' + esc(a.result.winner) + ')' +
            (a.hasReserve && !a.result.reserveMet ? '<p>Asgari satış fiyatına ulaşılmadığı için satıcı satışı onaylamak zorunda değildir.</p>' : "") +
            (a.result.sale === "awaiting_payment" && a.result.payDeadline ? '<p>Kalan bedelin ödeme ve tapu için son tarih: <b>' + dt(a.result.payDeadline) + '</b></p>' : "") +
            (a.result.sale === "paid" ? '<p><b>✓ Satış tamamlandı.</b></p>' : "") + (a.result.sale === "defaulted" ? "<p>Kazanan süresinde ödeme yapmadı; satış gerçekleşmedi.</p>" : "") +
            (a.won ? '<p><b>Tebrikler!</b> Kalan bedel: <b>' + money(a.remaining) + '</b> (teminatınız düşüldü). ' + a.payDays + ' gün içinde ödemeyi yapıp tapu devrini tamamlayın; yöneticimiz sizinle iletişime geçecek.</p>' : "") + "</div>"
          : '<div class="auc-box"><b>İhale sona erdi.</b> Teklif gelmedi.</div>';
      }
      root.innerHTML = '<div class="auc-detail">' +
        '<div class="auc-left">' + (photo ? '<img class="auc-hero" src="' + photo + '" alt="' + esc(a.title) + '">' : '<div class="auc-hero auc-noimg">' + EMLAK.icon("gavel") + '</div>') +
        '<h1>' + esc(a.title) + '</h1><div class="auc-loc">' + EMLAK.icon("pin") + ' ' + esc([a.city, a.district].filter(Boolean).join(" / ") || "—") + '</div>' +
        '<p><a href="ilan.html?id=' + encodeURIComponent(a.listingId) + '">İlan ayrıntıları ve fotoğraflar →</a></p>' +
        '<div class="auc-rules"><h3>İhale kuralları</h3><ul>' +
        '<li>Açılış: ' + dt(a.startsAt) + '</li><li>Kapanış: ' + dt(a.endsAt) + '</li>' +
        '<li>Son ' + a.ext + ' dakikada gelen her teklif süreyi ' + a.ext + ' dakikaya tamamlar (toplam en çok ' + a.maxExtend + ' dk).</li>' +
        '<li>Teminat: başlangıç bedelinin %' + a.depositPct + '’i (' + money(a.depositAmount) + '), iade edilebilir.</li>' +
        (a.hasReserve ? '<li>Gizli asgari satış fiyatı vardır: ' + (a.reserveMet ? "karşılandı" : "henüz karşılanmadı") + '.</li>' : "") +
        '<li>Teklifler bağlayıcıdır; kazanıp vazgeçenin teminatı irat kaydedilir.</li></ul></div>' +
        valueBox() + formatBox() + '</div>' +
        '<div class="auc-right"><div class="auc-panel"><span class="auc-badge ' + ph[1] + '">' + ph[0] + '</span>' +
        '<div class="auc-cdbox"><small>' + (a.phase === "scheduled" ? "Açılışa kalan" : a.phase === "live" ? "Kalan süre" : "") + '</small>' +
        '<div class="auc-cd" id="aucCd" data-cd="' + esc(target) + '" data-phase="' + a.phase + '"></div>' + (a.extended ? '<small class="muted">Toplam ' + Math.round(a.extended) + ' dk uzatıldı</small>' : "") + '</div>' +
        '<div class="auc-cur"><small>' + (a.bidCount ? "Güncel en yüksek teklif" : "Başlangıç bedeli") + '</small><b>' + money(a.current) + '</b><span class="muted">' + a.bidCount + ' teklif</span></div>' +
        (flash ? '<div class="auc-flash">' + esc(flash) + "</div>" : "") + docsBox() + res + depositBox() + bidBox() +
        (a.bids && a.bids.length ? '<div class="auc-bids"><h3>Teklifler</h3>' + a.bids.slice(0, 15).map((b) => '<div class="auc-bid' + (b.mine ? " mine" : "") + '"><span>' + esc(b.who) + (b.mine ? " (siz)" : "") + '</span><b>' + money(b.amount) + '</b><small>' + new Date(b.at).toLocaleTimeString("tr-TR") + "</small></div>").join("") + "</div>" : "") +
        '</div></div></div>';
      document.title = a.title + " — İhale | İlan AI";
      tickCd();
      bind();
    }
    function tickCd() {
      const el = $("#aucCd"); if (!el) return;
      const left = new Date(el.dataset.cd).getTime() - nowMs();
      el.textContent = el.dataset.phase === "ended" || el.dataset.phase === "cancelled" ? "" : cd(left);
      el.classList.toggle("hot", el.dataset.phase === "live" && left < 180000);
    }
    function bind() {
      $$("[data-doc]").forEach((inp) => (inp.onchange = async () => {
        const f = inp.files && inp.files[0]; if (!f) return;
        if (f.size > 5 * 1048576) { flash = "Dosya 5 MB sınırını aşıyor."; render(); return; }
        flash = "Yükleniyor…"; render();
        const r = await post("api/auction/doc", { id, key: inp.dataset.doc, name: f.name, data: await toData(f) });
        flash = r.__ok ? "Belge yüklendi." : (r.error || "Yüklenemedi.");
        await load(); render();
      }));
      const dep = $("#aucDep");
      if (dep) dep.onclick = async () => {
        dep.disabled = true;
        const r = await post("api/auction/deposit", { id });
        flash = r.__ok ? "" : (r.error || "İşlem başarısız.");
        await load(); render();
      };
      $$("[data-amt]").forEach((b) => (b.onclick = () => { $("#aucAmt").value = fmt(b.dataset.amt); }));
      const bid = $("#aucBid");
      if (bid) bid.onclick = async () => {
        if (busy) return; busy = true; bid.disabled = true;
        const amount = parseInt(($("#aucAmt").value || "").replace(/\D/g, ""), 10) || 0;
        if (!(await E.ui.confirm(money(amount) + " teklif vermek istediğinize emin misiniz? Teklif geri alınamaz.", { okText: "Teklif ver" }))) { busy = false; bid.disabled = false; return; }
        const r = await post("api/auction/bid", { id, amount });
        busy = false;
        flash = r.__ok ? (r.extended ? "Teklifiniz alındı. Süre uzatıldı." : "Teklifiniz alındı.") : (r.error || "Teklif verilemedi.");
        if (r.__ok && r.auction) { syncClock(r.auction.serverNow); a = r.auction; render(); } else { await load(); render(); }
      };
    }
    if (!(await load())) return;
    render();
    setInterval(tickCd, 250);
    setInterval(async () => {
      if (busy || document.activeElement === $("#aucAmt")) { return; }
      const before = JSON.stringify([a.current, a.bidCount, a.endsAt, a.phase, a.myDeposit && a.myDeposit.status]);
      if (await load() && JSON.stringify([a.current, a.bidCount, a.endsAt, a.phase, a.myDeposit && a.myDeposit.status]) !== before) render();
    }, a.phase === "live" ? 2500 : 8000);
  }

  // ── İhale oluştur ──────────────────────────────────────────────────────
  async function pageCreate() {
    const root = $("#auctionForm");
    if (LOCKED) { root.innerHTML = '<div class="home-empty"><b>İhale yayını şu an kapalı</b><span>İlan yayınlama gibi ihale açma da, Ticaret Bakanlığı EİDS entegrasyonu tamamlanana kadar kapalıdır. Üye olup hazırlığınızı yapabilirsiniz.</span></div>'; return; }
    const u = A && A.user && A.user();
    if (!u) { root.innerHTML = '<div class="home-empty"><b>İhale açmak için giriş yapın</b><a class="btn" href="giris.html?next=ihale-olustur.html">Giriş yap</a></div>'; return; }
    const j = await api("api/my/listings");
    // Açık (bitmemiş, iptal edilmemiş) ihalesi olan ilan yeniden ihaleye çıkarılamaz: seçenekte gösterilmez, yerine o ihalenin
    // bağlantısı verilir (belge yükleme oradadır). Kiralık ilan ihaleye çıkarılmaz.
    const mine = await api("api/my/auctions");
    const open = {};
    (mine.owned || []).forEach((x) => { if (x.listingId && x.aid && x.state !== "ended" && x.state !== "cancelled") open[x.listingId] = x; });
    const live = (j.listings || []).filter((l) => l.status === "active" && l.category !== "kiralik");
    const ls = live.filter((l) => !open[l.id]);
    const manage = (x) => '<a class="btn ghost sm" href="ihale.html?id=' + encodeURIComponent(x.aid) + '">' + (x.state === "pending" ? "İhaleyi yönet / belgeleri yükle" : "İhaleyi gör") + "</a>";
    const openHtml = live.filter((l) => open[l.id]).map((l) => '<p class="auc-open"><span><b>' + esc(l.title) + "</b> için açık bir ihaleniz var.</span> " + manage(open[l.id]) + "</p>").join("");
    if (!ls.length && openHtml) { root.innerHTML = '<div class="home-empty"><b>İhaleye çıkarılabilecek başka ilanınız yok</b></div>' + openHtml; return; }
    if (!ls.length) { root.innerHTML = '<div class="home-empty"><b>Yayında ilanınız yok</b><span>İhaleye çıkarmak için önce satılık bir ilan verin ve yayına girmesini bekleyin.</span><a class="btn" href="ilan-ver.html">İlan ver</a></div>'; return; }
    const pre = qs.get("ilan");
    const lt = (d) => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 16); };
    const start0 = new Date(Date.now() + 3600000); start0.setMinutes(0, 0, 0);
    const end0 = new Date(start0.getTime() + 3 * 86400000);
    root.innerHTML = openHtml +
      '<div class="form-grid">' +
      '<div class="full"><label for="aListing">İhaleye çıkacak ilan</label><select id="aListing">' + ls.map((l) => '<option value="' + esc(l.id) + '" data-price="' + (l.price || 0) + '"' + (l.id === pre ? " selected" : "") + ">" + esc(l.title) + " — " + money(l.price) + "</option>").join("") + "</select></div>" +
      '<div><label for="aMarket">Ürünün değeri — sizin beyanınız (₺)</label><input id="aMarket" type="text" inputmode="numeric"><small id="aDisc" class="muted"></small><small class="muted">Yönetici bu değeri sitedeki emsal ilanlara bakarak onaylar; yayınlanan değer onaylı değerdir.</small></div>' +
      '<div><label for="aBasis">Değer dayanağı <small>isteğe bağlı</small></label><input id="aBasis" type="text" maxlength="80" placeholder="Örn. ekspertiz raporu, emsal satışlar"></div>' +
      '<div><label for="aStart">Başlangıç bedeli (₺)</label><input id="aStart" type="text" inputmode="numeric"></div>' +
      '<div><label for="aStep">Teklif artış adımı (₺)</label><input id="aStep" type="text" inputmode="numeric"></div>' +
      '<div><label for="aPct">Teminat oranı</label><select id="aPct">' + [5, 6, 7, 8, 9, 10].map((p) => '<option value="' + p + '">%' + p + "</option>").join("") + "</select><small id=\"aDep\" class=\"muted\"></small></div>" +
      '<div><label for="aRes">Gizli asgari satış fiyatı (₺) <small>isteğe bağlı</small></label><input id="aRes" type="text" inputmode="numeric" placeholder="Boşsa en yüksek teklif kazanır"></div>' +
      '<div><label for="aFrom">Açılış tarihi ve saati</label><input id="aFrom" type="datetime-local" value="' + lt(start0) + '"></div>' +
      '<div><label for="aDur">İhale süresi</label><select id="aDur"><option value="3" selected>3 gün</option><option value="4">4 gün</option><option value="5">5 gün</option><option value="0">Özel tarih seç…</option></select>' +
      '<input id="aTo" type="datetime-local" value="' + lt(end0) + '" hidden><small id="aEnd" class="muted"></small></div>' +
      '<div class="full"><p class="muted">Son 3 dakikada gelen teklifler süreyi uzatır (toplam en çok 1 saat). İhale yönetici onayından sonra yayınlanır. Teklif verenler başlangıç bedelinin seçtiğiniz oranı kadar iade edilebilir teminat yatırır.</p></div>' +
      '<div><label for="aVat">KDV oranı (%)</label><input id="aVat" type="text" inputmode="decimal" value="0"><small class="muted">Satışa KDV uygulanmıyorsa 0</small></div>' +
      '<div><label for="aDeed">Tapu harcı oranı (%)</label><input id="aDeed" type="text" inputmode="decimal" value="2"><small class="muted">Alıcıya düşen pay; mevzuattan teyit edin</small></div>' +
      '<div><label for="aComm">Emlakçı komisyonu (%)</label><input id="aComm" type="text" inputmode="decimal" value="0"><small class="muted">Yoksa 0</small></div>' +
      '<div class="full"><label class="auc-check"><input type="checkbox" id="aDecl"> Konu üzerinde icra, haciz veya ihtiyati tedbir bulunmadığını ve satmaya yetkili olduğumu beyan ederim.</label>' +
      '<p class="muted">İhale oluşturduktan sonra tapu/ruhsat, takyidat ve icra durumu belgelerini yükleyeceksiniz. Yönetici belgeleri inceleyip onaylamadan ihale yayına girmez. Kazanan, ihale bitiminden itibaren 10 gün içinde kalan bedeli öder ve tapu/devir yapılır.</p></div>' +
      '<div class="full"><div id="aErr" class="auc-flash" hidden></div><button class="btn" id="aSend">İhaleyi oluştur</button></div></div>';
    const num = (id) => parseInt(($(id).value || "").replace(/\D/g, ""), 10) || 0;
    const fill = () => {
      const price = +$("#aListing").selectedOptions[0].dataset.price || 0;
      $("#aStart").value = fmt(price || 0); $("#aStep").value = fmt(Math.max(1000, Math.round(price * 0.01 / 1000) * 1000));
      dep();
    };
    const disc = () => {
      const m = num("#aMarket"), sp = num("#aStart");
      const pct = m ? Math.round((1 - sp / m) * 1000) / 10 : 0;
      $("#aDisc").textContent = m && sp ? (pct > 0 ? "Başlangıç bedeli gerçek değerin %" + String(pct).replace(".", ",") + " altında" : pct < 0 ? "Başlangıç bedeli gerçek değerin üzerinde" : "") : "";
    };
    const dep = () => { disc(); $("#aDep").textContent = "Teminat: " + money(num("#aStart") * (+$("#aPct").value) / 100); };
    const endOf = () => {
      const days = +$("#aDur").value;
      const from = new Date($("#aFrom").value);
      return days ? new Date(from.getTime() + days * 86400000) : new Date($("#aTo").value);
    };
    const showEnd = () => {
      $("#aTo").hidden = !!+$("#aDur").value;
      const e = endOf();
      $("#aEnd").textContent = Number.isFinite(e.getTime()) ? "Kapanış: " + dt(e.toISOString()) : "";
    };
    $("#aDur").onchange = showEnd; $("#aFrom").onchange = showEnd; $("#aTo").onchange = showEnd; showEnd();
    $("#aListing").onchange = fill; $("#aMarket").oninput = dep; $("#aPct").onchange = dep; $("#aStart").oninput = dep; fill();
    $("#aSend").onclick = async () => {
      const err = $("#aErr"); err.hidden = true;
      const r = await post("api/auction/create", {
        listingId: $("#aListing").value, startPrice: num("#aStart"), minStep: num("#aStep"), depositPct: +$("#aPct").value,
        declare: $("#aDecl").checked, marketValue: num("#aMarket"), valueBasis: $("#aBasis").value,
        vatPct: $("#aVat").value.trim(), deedPct: $("#aDeed").value.trim(), commissionPct: $("#aComm").value.trim(), reservePrice: num("#aRes") || 0, startsAt: new Date($("#aFrom").value).toISOString(), endsAt: endOf().toISOString(),
      });
      if (!r.__ok) {
        err.textContent = r.error || "İhale oluşturulamadı."; err.hidden = false;
        if (r.__status === 409) {            // bu ilan için açık ihale var: üyeyi o ihaleye götür
          const m2 = await api("api/my/auctions");
          const hit = (m2.owned || []).find((x) => x.listingId === $("#aListing").value && x.state !== "ended" && x.state !== "cancelled");
          if (hit) err.insertAdjacentHTML("beforeend", " " + manage(hit));
        }
        return;
      }
      root.innerHTML = '<div class="home-empty"><b>İhaleniz oluşturuldu — şimdi belgeleri yükleyin</b><span>Zorunlu belgeler yüklenip yönetici onayladığında ihale yayına girer.</span><a class="btn" href="ihale.html?id=' + encodeURIComponent(r.aid) + '">Belgeleri yükle</a></div>';
    };
  }

  // ── Yönetim ────────────────────────────────────────────────────────────
  async function pageAdmin() {
    const root = $("#auctionAdmin");
    const DS = { requested: "talep edildi", paid: "yatırıldı", refund_due: "İADE EDİLECEK", refunded: "iade edildi", applied_pending: "KAZANAN — mahsup bekliyor", applied: "mahsup edildi", forfeited: "irat" };
    function valueAdmin(a) {
      const c = a.comparables || { list: [] };
      return '<div class="auc-box warn"><b>Gerçek değer onayı</b>' +
        '<div class="auc-vrow"><span>Satıcının beyan ettiği değer</span><b>' + money(a.declaredValue) + '</b></div>' +
        (c.list.length ? '<small class="muted">Aynı türde, aynı ilde yayındaki ' + c.list.length + ' emsal ilan' + (c.avgPerM2 ? " · ortalama " + fmt(c.avgPerM2) + " ₺/m²" : "") + (c.suggested ? " · emsallere göre öneri: <b>" + money(c.suggested) + "</b>" : "") + '</small>' +
          c.list.map((x) => '<label class="auc-doc"><span><input type="checkbox" data-comp="' + a.aid + '" value="' + esc(x.id) + '" checked> <a href="ilan.html?id=' + encodeURIComponent(x.id) + '" target="_blank">' + esc(x.title) + '</a> <small class="muted">' + esc(x.district) + (x.sameDistrict ? " (aynı ilçe)" : "") + '</small></span><b>' + money(x.price) + (x.perM2 ? " · " + fmt(x.perM2) + " ₺/m²" : "") + "</b></label>").join("")
          : '<small class="muted">Sitede emsal ilan yok; değeri kendi araştırmanıza göre girin.</small>') +
        '<div class="auc-form"><input type="text" inputmode="numeric" id="val-' + a.aid + '" value="' + fmt(a.verifiedValue || c.suggested || a.declaredValue) + '" aria-label="Onaylanan gerçek değer (₺)"><input type="text" id="vnote-' + a.aid + '" placeholder="Not (isteğe bağlı)" maxlength="200">' +
        '<button class="btn" data-setval="' + a.aid + '">Değeri onayla</button></div>' +
        (a.verifiedValue ? '<small class="muted">✓ Onaylanan değer: ' + money(a.verifiedValue) + "</small>" : "") + "</div>";
    }
    const draw = async () => {
      const ae = document.activeElement;
      if (ae && root.contains(ae) && /^(INPUT|TEXTAREA)$/.test(ae.tagName) && ae.type !== "checkbox") return;   // yazarken ekran yenilenmesin
      const j = await api("api/admin/auctions", null, true);
      const badge = $("#aucBadge");
      if (badge) { const n = (j.auctions || []).filter((x) => x.state === "pending").length; badge.textContent = n ? "(" + n + ")" : ""; }
      if (!j.__ok) { root.innerHTML = '<div class="home-empty"><b>Yetki gerekli</b><span>Önce <a href="admin.html">yönetim panelinden</a> giriş yapın.</span></div>'; return; }
      root.innerHTML = (j.auctions || []).map((a) =>
        '<div class="auc-admin"><div class="auc-admin-h"><b>' + esc(a.title) + '</b> <span class="auc-badge ' + (PHASE[a.phase] || PHASE.ended)[1] + '">' + (PHASE[a.phase] || PHASE.ended)[0] + "</span> <small>" + esc(a.aid) + " · satıcı: " + esc(a.ownerName) + "</small></div>" +
        (a.state === "pending" ? valueAdmin(a) : "") +
        (a.state === "pending" ? '<div class="auc-box warn"><b>Belgeler' + (a.declared ? " (satıcı icra/haciz beyanı verdi)" : "") + '</b>' +
          a.docs.map((d) => '<div class="auc-doc"><span>' + (d.uploaded ? "✓ " : "○ ") + esc(d.label) + "</span>" + (d.uploaded ? '<button class="btn ghost" data-view="' + a.aid + '|' + d.key + '">Görüntüle</button>' : "<small>yüklenmedi</small>") + "</div>").join("") +
          (a.docNote ? "<small>Son not: " + esc(a.docNote) + "</small>" : "") + "</div>" : "") +
        (a.sale === "awaiting_payment" ? '<div class="auc-box warn">Kazanan ödeme bekleniyor · son tarih ' + dt(a.payDeadline) + ' <button class="btn" data-a="sale-paid" data-id="' + a.aid + '">Kalan bedel ödendi / tapu tamam</button></div>' : (a.sale ? "<small>Satış: " + esc(a.sale) + "</small>" : "")) +
        "<div>Başlangıç " + money(a.startPrice) + " · güncel " + money(a.current) + " · teminat " + money(a.depositAmount) + " (%" + a.depositPct + ") · " + dt(a.startsAt) + " → " + dt(a.endsAt) + (a.reservePrice ? " · asgari " + money(a.reservePrice) : "") + "</div>" +
        '<div class="auc-admin-act">' + (a.state === "pending" ? '<button class="btn" data-a="approve" data-id="' + a.aid + '">Belgeleri onayla ve yayınla</button> <button class="btn ghost" data-a="reject-docs" data-id="' + a.aid + '">Belge eksik / yetersiz</button>' : "") +
        (a.state !== "cancelled" && a.phase !== "ended" ? '<button class="btn ghost" data-a="cancel" data-id="' + a.aid + '">İptal et</button>' : "") + "</div>" +
        (a.deposits.length ? '<table class="spec-table"><tr><th>Üye</th><th>Kod</th><th>Tutar</th><th>Durum</th><th></th></tr>' + a.deposits.map((d) =>
          "<tr><td>" + esc(d.name) + (d.uid === a.winnerUid ? " " + EMLAK.icon("trophy") : "") + "</td><td>" + esc(d.ref) + "</td><td>" + money(d.amount) + "</td><td>" + (DS[d.status] || esc(d.status)) + "</td><td>" +
          ({ requested: '<button class="btn" data-a="deposit-paid" data-id="' + a.aid + '" data-u="' + d.uid + '">Ödeme alındı</button>',
            refund_due: '<button class="btn" data-a="deposit-refunded" data-id="' + a.aid + '" data-u="' + d.uid + '">İade edildi</button>',
            applied_pending: '<button class="btn" data-a="deposit-applied" data-id="' + a.aid + '" data-u="' + d.uid + '">Bedele mahsup</button> <button class="btn ghost" data-a="deposit-forfeit" data-id="' + a.aid + '" data-u="' + d.uid + '">Vazgeçti: irat</button>' }[d.status] || "") + "</td></tr>").join("") + "</table>" : "<small class=\"muted\">Teminat talebi yok.</small>") + "</div>").join("") || '<div class="home-empty">İhale yok.</div>';
      $$("[data-setval]", root).forEach((b) => (b.onclick = async () => {
        const aid = b.dataset.setval;
        const value = parseInt(($("#val-" + aid).value || "").replace(/\D/g, ""), 10) || 0;
        const ids = $$('[data-comp="' + aid + '"]:checked', root).map((x) => x.value);
        const r = await post("api/admin/auction", { aid, action: "set-value", value, ids, note: $("#vnote-" + aid).value }, true);
        if (!r.__ok) E.ui.notice(r.error || "Kaydedilemedi.", "error"); else draw();
      }));
      $$("[data-view]", root).forEach((b) => (b.onclick = () => { const [x, k] = b.dataset.view.split("|"); openDoc(x, k, true); }));
      $$("[data-a]", root).forEach((b) => (b.onclick = async () => {
        let note = "";
        if (b.dataset.a === "reject-docs") { note = (await E.ui.prompt("Belgeleri geri gönder", { label: "Satıcıya gösterilecek not (hangi belge eksik/yetersiz?)" })) || ""; if (!note) return; }
        else if (!(await E.ui.confirm("Bu işlemi onaylıyor musunuz?"))) return;
        const r = await post("api/admin/auction", { aid: b.dataset.id, action: b.dataset.a, uid: b.dataset.u, note }, true);
        if (!r.__ok) E.ui.notice(r.error || "İşlem başarısız.", "error");
        draw();
      }));
    };
    await draw();
    setInterval(draw, 20000);
  }

  const boot0 = { ihaleler: pageList, ihale: pageDetail, "ihale-olustur": pageCreate, "ihale-yonetim": pageAdmin, admin: pageAdmin }[page];
  const boot = async () => {
    try { const st = await (await fetch("api/site/status")).json(); LOCKED = !!st && st.publishEnabled === false; } catch (e) { /* durum alınamadı: kilitsiz say */ }
    if (LOCKED) document.querySelectorAll('a[href="ihale-olustur.html"].btn').forEach((b) => { b.insertAdjacentHTML("afterend", '<span class="muted">İhale yayını EİDS entegrasyonu tamamlanana kadar kapalıdır.</span>'); b.remove(); });
    return boot0();
  };
  const go = () => setTimeout(boot, 0);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", go); else go();
})();
