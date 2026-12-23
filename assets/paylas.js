/**
 * İlan AI — paylaşım araçları (ilan.html ve hesap.html yükler; app.js'ten SONRA, sayfa dosyasından ÖNCE).
 * Paylaşılan her bağlantı kaynak kodu taşır (`?k=wa|fb|ig|x|tg|kopya|paylas|qr`; kodlar config.sources.codes): sunucu sayfa açılışını
 * kaynak toplamına sayar, app.js adres çubuğundan siler. CANONICAL adres HER ZAMAN `k`sız kalır (arama motoruna yalnız o söylenir).
 *
 *   EMLAK.share.listingUrl(id) / shopUrl(uid)       → temiz adres
 *   EMLAK.share.withCode(url, kod)                  → ?k= eklenmiş adres
 *   EMLAK.share.groupHTML(url, başlık, özet)        → WhatsApp · Facebook · Instagram · X · Telegram · Bağlantıyı kopyala · (varsa) Diğer uygulamalar
 *   EMLAK.share.wire(kök, {url, title, summary})    → düğmeleri bağlar
 *   EMLAK.share.copy(url, kod)                      → panoya kopyalar, bildirim gösterir
 *   EMLAK.share.openShare(opts) / openQr(opts)      → pencereler (QR için assets/qr.js gerekir: yalnız hesap.html yükler)
 */
(function () {
  "use strict";
  const C = EMLAK.config, SC = C.sources.codes, UI = EMLAK.ui;
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const listingUrl = (id) => C.seo.siteUrl + "/ilan.html?id=" + encodeURIComponent(id);
  const shopUrl = (uid) => C.seo.siteUrl + "/magaza.html?u=" + encodeURIComponent(uid);
  const withCode = (url, code) => { const u = new URL(url); u.searchParams.set("k", code); return u.toString(); };

  async function copyText(text) {
    try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; } } catch (e) { /* yedeğe düş */ }
    try {
      const ta = document.createElement("textarea");
      ta.value = text; ta.setAttribute("readonly", ""); ta.style.cssText = "position:fixed;left:-9999px;top:0";
      document.body.appendChild(ta); ta.select();
      const ok = document.execCommand("copy"); ta.remove();
      return !!ok;
    } catch (e) { return false; }
  }
  async function copy(url, code) {
    const text = code ? withCode(url, code) : url;
    const ok = await copyText(text);
    UI.notice(ok ? "Bağlantı kopyalandı." : "Bağlantı kopyalanamadı; adresi elle seçip kopyalayın: " + text, ok ? undefined : "error");
    return ok;
  }

  function groupHTML(url, title, summary) {
    const enc = encodeURIComponent, wa = "https://wa.me/?text=" + enc(title + "\n" + withCode(url, SC.whatsapp));
    const link = (key, href, icon, label) => `<a class="btn ghost sm" data-share="${key}" href="${esc(href)}" target="_blank" rel="noopener">${EMLAK.icon(icon)} ${label}</a>`;
    return `<div class="share-group" role="group" aria-label="Paylaş">
      <b class="share-title">${EMLAK.icon("share")} Paylaş</b>
      <div class="share-row">
        ${link("wa", wa, "whatsapp", "WhatsApp")}
        ${link("fb", "https://www.facebook.com/sharer/sharer.php?u=" + enc(withCode(url, SC.facebook)), "facebook", "Facebook")}
        <button class="btn ghost sm" data-share="ig" type="button">${EMLAK.icon("instagram")} Instagram</button>
        ${link("x", "https://x.com/intent/post?text=" + enc(title) + "&url=" + enc(withCode(url, SC.x)), "xcom", "X")}
        ${link("tg", "https://t.me/share/url?url=" + enc(withCode(url, SC.telegram)) + "&text=" + enc(title), "telegram", "Telegram")}
        <button class="btn ghost sm" data-share="kopya" type="button">${EMLAK.icon("link")} Bağlantıyı kopyala</button>
        ${navigator.share ? `<button class="btn ghost sm" data-share="paylas" type="button">Diğer uygulamalar</button>` : ""}
      </div></div>`;
  }
  // Instagram'ın web paylaşım adresi yoktur: telefonda ilan fotoğrafı sistem paylaşımıyla verilir (listeden Instagram seçilir),
  // bağlantı da panoya kopyalanır (hikâyeye "bağlantı" çıkartması olarak eklenir). Bilgisayarda yalnız bağlantı kopyalanır.
  async function photoFile(src) {
    const im = new Image(); im.src = src; await im.decode();
    const c = document.createElement("canvas"); c.width = im.naturalWidth; c.height = im.naturalHeight;
    c.getContext("2d").drawImage(im, 0, 0);
    const b = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.9));
    return b ? new File([b], "ilan.jpg", { type: "image/jpeg" }) : null;
  }
  async function instagram(o, ready) {
    const url = withCode(o.url, SC.instagram), copied = await copyText(url);
    if (navigator.share) {
      let f = null; try { f = await ready; } catch (e) { /* fotoğraf yok */ }
      const data = f && navigator.canShare && navigator.canShare({ files: [f] }) ? { files: [f] } : { title: o.title, url };
      if (copied) UI.notice("Listeden Instagram'ı seçin. Bağlantı da kopyalandı; hikâyenize “Bağlantı” olarak yapıştırabilirsiniz.");
      try { await navigator.share(data); } catch (e) { /* iptal edildi */ }
      return;
    }
    UI.notice(copied ? "Bağlantı kopyalandı. Instagram'da hikâyenize “Bağlantı” olarak ya da profilinize yapıştırın." : "Bağlantı kopyalanamadı; adresi elle kopyalayın: " + url, copied ? undefined : "error");
  }
  function wire(root, o) {
    const q = (s) => root.querySelector(s);
    const ig = q('[data-share="ig"]');
    if (ig) {
      let ready = null;      // fotoğraf dokunmadan önce hazırlanır: tarayıcı paylaşım penceresini yalnız dokunuştan hemen sonra açar
      const prep = () => { if (!ready && o.photo && navigator.share) { ready = photoFile(o.photo); ready.catch(() => {}); } };
      ["pointerdown", "focus"].forEach((ev) => ig.addEventListener(ev, prep));
      ig.addEventListener("click", () => { prep(); instagram(o, ready); });
    }
    const b = q('[data-share="kopya"]'); if (b) b.addEventListener("click", () => copy(o.url, SC.copy));
    const n = q('[data-share="paylas"]');
    if (n) n.addEventListener("click", async () => {
      try { await navigator.share({ title: o.title, text: o.summary || o.title, url: withCode(o.url, SC.native) }); } catch (e) { /* paylaşım iptal edildi */ }
    });
  }

  function dialog(label, inner, onClose) {
    const old = document.querySelector("#shareDlg"); if (old) old.remove();
    const host = document.createElement("div");
    host.className = "modal-back ui-dialog"; host.id = "shareDlg";
    host.innerHTML = `<div class="modal-card modal-note" role="dialog" aria-modal="true" aria-label="${esc(label)}">
      <div class="modal-head"><b>${esc(label)}</b><button class="icon-btn" data-sh-close type="button" aria-label="Kapat">${EMLAK.icon("close")}</button></div>${inner}</div>`;
    document.body.appendChild(host);
    const close = () => { document.removeEventListener("keydown", onKey); host.remove(); if (onClose) onClose(); };
    const onKey = (e) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onKey);
    host.querySelector("[data-sh-close]").addEventListener("click", close);
    host.addEventListener("click", (e) => { if (e.target === host) close(); });
    const first = host.querySelector("a.btn, button.btn"); if (first) first.focus();
    return { host, close };
  }

  /** Hesabım › İlanlarım › Paylaş: ilan bağlantısını paylaşma pencereresi. o = { url, title, no, summary } */
  function openShare(o) {
    const d = dialog("İlanı paylaş", `<p class="share-ttl">${esc(o.title)}<br><small>İlan no: ${esc(o.no)}</small></p>${groupHTML(o.url, o.title, o.summary)}
      <p class="kf-hint">Paylaşılan bağlantı ilanın yayındaki sayfasına gider.</p>`);
    wire(d.host, o);
  }

  /** QR pencere: yazdırılabilir kart (ilan no + başlık + QR). o = { url, title, no, kind: "ilan"|"magaza", note } */
  function openQr(o) {
    if (!EMLAK.qr) { UI.notice("QR kod aracı yüklenemedi.", "error"); return; }
    const url = withCode(o.url, SC.qr);
    let svg;
    try { svg = EMLAK.qr.svg(url, { border: 2 }); } catch (e) { UI.notice("Bağlantı QR kod için çok uzun.", "error"); return; }
    const d = dialog(o.kind === "magaza" ? "Mağaza QR kodu" : "İlan QR kodu", `
      <div class="qr-card" id="qrCard">
        <div class="qr-box">${svg}</div>
        <p class="qr-no">${o.kind === "magaza" ? "" : "İlan no: <b>" + esc(o.no) + "</b>"}</p>
        <p class="qr-ttl">${esc(o.title)}</p>
        <p class="qr-url"><small>${esc(url)}</small></p>
      </div>
      <p class="kf-hint">Satılık / Kiralık levhası ve vitrin kartı için: telefonun kamerasıyla okutulunca ilan sayfası açılır. Yazdırırken kenar boşluğunu bırakın; QR siyah-beyaz kalır.</p>
      <div class="cf-actions">
        <button class="btn" id="qrPrint" type="button">${EMLAK.icon("print")} Yazdır</button>
        <a class="btn ghost" id="qrSvg" download="ilan-ai-${esc(String(o.no).replace(/[^\w-]/g, ""))}-qr.svg" href="data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}">${EMLAK.icon("download")} SVG indir</a>
      </div>`);
    d.host.querySelector("#qrPrint").addEventListener("click", () => {
      document.body.classList.add("print-qr");
      const off = () => { document.body.classList.remove("print-qr"); window.removeEventListener("afterprint", off); };
      window.addEventListener("afterprint", off);
      window.print();
    });
  }

  EMLAK.share = { listingUrl, shopUrl, withCode, groupHTML, wire, copy, openShare, openQr };
})();
