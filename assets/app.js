/**
 * İlan AI — arayüz ÇEKİRDEĞİ: ortak yardımcılar, başlık/menü (chrome), oturum bağlantısı,
 * site içi iletişim kutuları (EMLAK.ui), ilan düzenleme penceresi ve yönlendirici.
 * Sayfa kodu assets/sayfa-*.js dosyalarındadır; yönlendirme <body data-page="..."> ile yapılır.
 */
(function () {
  "use strict";
  const C = EMLAK.config, D = EMLAK.data, AI = EMLAK.ai, A = EMLAK.auth;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const fmt = AI.fmtNum;
  // Kiralık TAŞINMAZDA "/ay"; kiralık araçta birim yazılmaz (ilan formu dönemi sormuyor). Sunucudaki priceUnit ile AYNI kural.
  const priceSuffix = (l) => (l.category === "kiralik" && (l.segment || "emlak") === "emlak" ? "/ay" : "");
  const fmtPrice = (l) => fmt(l.price) + " ₺" + priceSuffix(l);

  // ── Tema ────────────────────────────────────────────────────────────────
  // Piyasa verisi (kaynaksız ₺/m² tablosu) KAPALI: değerleme, fiyat etiketi, trend, kredi kutusu gösterilmez (bkz. config.marketData)
  const MD = !!(C.marketData && C.marketData.enabled);
  const themeKey = "emlakai.theme";
  function applyTheme(t) {
    document.documentElement.setAttribute("data-theme", t);
    const b = $("#themeToggle");
    if (b) b.innerHTML = EMLAK.icon(t === "dark" ? "sun" : "moon");
  }
  applyTheme(localStorage.getItem(themeKey) || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));

  // ── Favoriler ───────────────────────────────────────────────────────────
  const favKey = "emlakai.favs";
  const favs = () => { try { return JSON.parse(localStorage.getItem(favKey) || "[]"); } catch (e) { return []; } };
  function toggleFav(id) {
    const f = favs();
    const i = f.indexOf(id);
    i >= 0 ? f.splice(i, 1) : f.push(id);
    localStorage.setItem(favKey, JSON.stringify(f));
    updateFavCount();
    return i < 0;
  }
  function updateFavCount() {
    const n = favs().length;
    // Üst menüdeki sayaç + telefondaki alt sekme çubuğunun sayacı (ikisi aynı kaynaktan)
    [$("#favCount"), $("#tabFavCount")].forEach((el) => {
      if (!el) return;
      el.textContent = n;
      el.style.display = n ? "grid" : "none";
    });
  }

  // ── Yönetici oturumu (sessionStorage; sunucu 12 saat geçerli sayar) ────
  const adminTokKey = "emlakai.adminToken";
  const adminLogoutKey = "emlakai.adminPanelClosed";
  const adminToken = () => sessionStorage.getItem(adminTokKey) || "";

  // ── Son gezilen ilanlar (yalnız bu cihazda; liste sayfasının altında) ──
  const recentKey = "emlakai.recent";
  const recentIds = () => { try { return JSON.parse(localStorage.getItem(recentKey) || "[]"); } catch (e) { return []; } };
  function pushRecent(id) {
    const all = [id].concat(recentIds().filter((x) => x !== id)).slice(0, 8);
    try { localStorage.setItem(recentKey, JSON.stringify(all)); } catch (e) {}
  }

  // ── Görüntülenme sayacı (cihaz bazlı; ilanın taban sayısına eklenir) ───
  const viewsKey = "emlakai.views";
  function bumpViews(id) {
    let m = {};
    try { m = JSON.parse(localStorage.getItem(viewsKey) || "{}"); } catch (e) {}
    m[id] = (m[id] || 0) + 1;
    localStorage.setItem(viewsKey, JSON.stringify(m));
    return m[id];
  }

  // ── SVG görsel üreteci (dış görsel yok; tür bazlı yer tutucu) ──────────
  // Fotoğraf kaynağı beyaz listesi: base64 görsel, repo içi yol ya da
  // sunucunun yazdığı yükleme dosyası (`u/<dosya>`).
  const SAFE_PHOTO = /^(data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+|assets\/img\/[\w./-]+|u\/[\w.-]+)$/;
  const safePhoto = (p) => (typeof p === "string" && SAFE_PHOTO.test(p) ? p : "");
  function thumbHTML(l, big) {
    const p = safePhoto(l.photos && l.photos[0]);
    if (p) {
      // Boyut/kırpma CSS'ten gelir: kartta .card .thumb img (cover),
      // detay galerisinde .gallery img (contain) — satır içi stil YAZMA.
      // Kartlarda KÜÇÜK görsel (EMLAK.thumbOf); detay galerisi (big) tam fotoğrafı yükler.
      return `<img src="${big ? p : EMLAK.thumbOf(p)}" alt="${esc(l.title)}" ${big ? 'fetchpriority="high"' : 'loading="lazy"'}>`;
    }
    return thumbSVG(l, big);
  }
  function thumbSVG(l, big) {
    const gp = EMLAK.ICONS[EMLAK.kindIcon(l.kind)] || EMLAK.ICONS.tag;
    const gs = big ? 112 : 84;
    const label = l.segment === "vasita" ? `${l.brand} ${l.model}` : `${l.kindLabel} · ${l.district}`;
    const seed = l.id.split("").reduce((a, c) => a + c.charCodeAt(0), 0);
    const h = big ? 420 : 300;
    // arka plana ilana özgü "şehir silüeti" çubukları
    let bars = "";
    for (let i = 0; i < 9; i++) {
      const bw = 46 + ((seed * (i + 3)) % 40);
      const bh = 60 + ((seed * (i + 7)) % 140);
      bars += `<rect x="${i * 55}" y="${h - bh}" width="${bw}" height="${bh}" fill="rgba(255,255,255,0.12)" rx="4"/>`;
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 ${h}" preserveAspectRatio="xMidYMid slice" role="img" aria-label="${esc(l.kindLabel)}">
      <rect width="480" height="${h}" style="fill:var(--navy)"/>${bars}
      <svg x="${240 - gs / 2}" y="${h / 2 - gs / 2 - 8}" width="${gs}" height="${gs}" viewBox="0 0 24 24" fill="none" stroke="white" stroke-opacity="0.9" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">${gp}</svg>
      <text x="240" y="${h - 22}" font-size="17" font-weight="700" text-anchor="middle" fill="rgba(255,255,255,0.92)" font-family="system-ui">${esc(label)}</text>
    </svg>`;
  }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

  // ── Site içi iletişim kutuları (tarayıcının alert/confirm/prompt kutuları yerine) ─────────
  // EMLAK.ui.notice(metin, tür) bildirim balonu · EMLAK.ui.confirm(metin, {okText, danger}) → Promise<bool>
  // EMLAK.ui.choose(başlık, {text, choices:[{id,label}], okText, danger}) → Promise<id|null> (tek seçim).
  // EMLAK.ui.prompt(başlık, {label, type, minLength, value}) → Promise<string|null>. Metinler esc() ile kaçırılır.
  const UI = (() => {
    function notice(text, kind) {
      const t = document.createElement("div");
      t.className = "toast" + (kind === "error" ? " toast-err" : "");
      t.setAttribute("role", kind === "error" ? "alert" : "status");
      t.innerHTML = `${EMLAK.icon(kind === "error" ? "warn" : "info")} <span>${esc(text)}</span> <button type="button" aria-label="Kapat">${EMLAK.icon("close")}</button>`;
      document.body.appendChild(t);
      $("button", t).addEventListener("click", () => t.remove());
      setTimeout(() => t.remove(), kind === "error" ? 7000 : 4000);
    }
    function dialog(o) {
      return new Promise((resolve) => {
        const host = document.createElement("div");
        host.className = "modal-back ui-dialog";
        host.innerHTML = `<div class="modal-card modal-sm" role="dialog" aria-modal="true" aria-label="${esc(o.title || "Onay")}">
          ${o.title ? `<div class="modal-head"><b>${esc(o.title)}</b></div>` : ""}
          ${o.text ? `<p class="cf-text">${esc(o.text)}</p>` : ""}
          ${o.choices ? `<div class="ui-choices" role="radiogroup">${o.choices.map((c, i) => `<label><input type="radio" name="uiCh" value="${esc(c.id)}"${i ? "" : ""}> <span>${esc(c.label)}</span></label>`).join("")}</div>` : ""}
          ${o.input ? `<label for="uiIn">${esc(o.input.label || "")}</label><input id="uiIn" type="${o.input.type === "password" ? "password" : "text"}" autocomplete="off" value="${esc(o.input.value || "")}">` : ""}
          <p class="eids-err" id="uiErr" hidden></p>
          <div class="cf-actions">
            <button class="btn${o.danger ? " btn-danger" : ""}" id="uiOk" type="button">${esc(o.okText || "Tamam")}</button>
            ${o.cancel === false ? "" : '<button class="btn ghost" id="uiNo" type="button">Vazgeç</button>'}
          </div></div>`;
        document.body.appendChild(host);
        const inp = $("#uiIn", host);
        const done = (v) => { document.removeEventListener("keydown", onKey); host.remove(); resolve(v); };
        const ok = () => {
          if (inp) {
            const v = inp.value;
            if (o.input.minLength && v.length < o.input.minLength) { const e = $("#uiErr", host); e.hidden = false; e.textContent = "En az " + o.input.minLength + " karakter girin."; inp.focus(); return; }
            return done(v.trim() ? v : null);
          }
          if (o.choices) {
            const c = host.querySelector('input[name="uiCh"]:checked');
            if (!c) { const e = $("#uiErr", host); e.hidden = false; e.textContent = "Bir seçenek işaretleyin."; return; }
            return done(c.value);
          }
          done(true);
        };
        const onKey = (e) => { if (e.key === "Escape") done(inp ? null : false); else if (e.key === "Enter" && inp && document.activeElement === inp) ok(); };
        document.addEventListener("keydown", onKey);
        $("#uiOk", host).addEventListener("click", ok);
        if ($("#uiNo", host)) $("#uiNo", host).addEventListener("click", () => done(inp ? null : false));
        host.addEventListener("click", (e) => { if (e.target === host) done(inp ? null : false); });
        (inp || $(o.danger ? "#uiNo" : "#uiOk", host) || $("#uiOk", host)).focus();
      });
    }
    return {
      notice,
      confirm: (text, o) => dialog(Object.assign({ text, okText: "Evet" }, o || {})),
      choose: (title, o) => dialog(Object.assign({ title, okText: "Tamam" }, o || {})).then((v) => (typeof v === "string" ? v : null)),
      prompt: (title, o) => dialog(Object.assign({ title, okText: "Kaydet", input: o || {} }, o && o.text ? { text: o.text } : {})),
    };
  })();
  window.EMLAK = window.EMLAK || {};
  EMLAK.ui = UI;

  // ── EİDS ortak yardımcıları (hesabım, ilan ver, ilan detayı, yönetim) ──
  // Güvenli JSON isteği: uç henüz yoksa (404) ya da yanıt JSON değilse HATA FIRLATMAZ.
  async function safeJson(url, opts) {
    try {
      const r = await fetch(url, opts);
      let j = null;
      try { j = await r.json(); } catch (e) { j = null; }
      if (!j || typeof j !== "object") j = { error: r.status === 404 ? "Bu işlem şu an kullanılamıyor." : "Sunucu yanıtı okunamadı." };
      else if (!r.ok && !j.error) j.error = r.status === 404 ? "Bu işlem şu an kullanılamıyor." : "İşlem tamamlanamadı.";
      return { status: r.status, ok: r.ok, j };
    } catch (e) {
      return { status: 0, ok: false, j: { error: "Sunucuya ulaşılamadı, lütfen tekrar deneyin." } };
    }
  }
  const userPost = (url, body) => safeJson(url, { method: "POST",
    headers: { "Content-Type": "application/json", "X-User-Token": A.token() }, body: JSON.stringify(body || {}) });
  const EIDS_BADGE_TEXT = "EİDS'den yetki doğrulaması yapıldı";
  const fmtDay = (v) => { const d = new Date(v); return v && !isNaN(d) ? d.toLocaleDateString("tr-TR") : ""; };
  // eidsCheck.state → { text, cls }  (cls: ok | wait | bad)
  function eidsStateInfo(l) {
    const ec = l && l.eidsCheck;
    if (!ec || !ec.state) return null;
    const until = fmtDay(ec.publishUntil);
    switch (ec.state) {
      case "EIDS_BEKLIYOR": return { text: "EİDS doğrulaması bekleniyor", cls: "wait" };
      case "ONAYLI": return l.status === "active"
        ? { text: "Yayında" + (until ? " (bitiş: " + until + ")" : ""), cls: "ok" }
        : { text: "EİDS doğrulandı" + (until ? " (bitiş: " + until + ")" : "") + " · yayın bekleniyor", cls: "ok" };
      case "REDDEDILDI": return { text: "Reddedildi", cls: "bad" };
      case "KULLANICI_KODU_GEREKLI": return { text: "e-Devlet doğrulaması gerekli", cls: "wait" };
      case "HATALI_ALAN": return { text: "Bilgileri düzeltin", cls: "bad" };
      case "SURESI_DOLDU": return { text: "Süresi doldu", cls: "bad" };
      case "YETKI_DUSTU": return { text: "Yetki düştü", cls: "bad" };
      case "DOGRULAMA_GEREKLI": return { text: "Yeniden doğrulama gerekli", cls: "wait" };
      default: return { text: String(ec.state), cls: "wait" };
    }
  }
  function eidsStateHTML(l) {
    const i = eidsStateInfo(l);
    if (!i) return "";
    const msg = l.eidsCheck.message;
    return `<span class="eids-state es-${i.cls}">${EMLAK.icon(i.cls === "ok" ? "shield" : i.cls === "bad" ? "warn" : "info")} ${esc(i.text)}</span>` +
      (msg ? `<small class="eids-msg">${esc(msg)}</small>` : "");
  }
  // e-Devlet (EİDS) kimlik doğrulamasını başlatır; başarıda tarayıcı e-Devlet'e gider.
  // out: mesajın yazılacağı öğe (isteğe bağlı). Dönüş: hata nesnesi ya da null.
  async function eidsStart(out, btn) {
    if (btn) btn.disabled = true;
    const { j } = await userPost("api/eids/start", {});
    if (j && j.ok && typeof j.url === "string" && /^(https:\/\/|http:\/\/(localhost|127\.0\.0\.1)[:/]|\/(?!\/))/.test(j.url)) {
      location.href = j.url;
      return null;
    }
    if (btn) btn.disabled = false;
    const NEED = {
      phone: "Önce telefonunuzu doğrulayın (Hesabım › Hesap Bilgileri › Doğrulamalar).",
      vkn: "Tüzel kişi hesabında önce vergi kimlik numaranızı girip kaydedin (Hesabım › Hesap Bilgileri › Doğrulamalar).",
      config: "e-Devlet doğrulaması şu an kullanılamıyor. Lütfen daha sonra tekrar deneyin.",
    };
    const msg = (j && NEED[j.need]) || (j && j.error) || "e-Devlet doğrulaması başlatılamadı.";
    if (out) { out.hidden = false; out.innerHTML = `<span class="eids-err">${EMLAK.icon("warn")} ${esc(msg)}</span>`; }
    return j || { error: msg };
  }

  // ── YAYIN YOLCULUĞU ────────────────────────────────────────────────────────────────────
  // Beş adım her yerde aynıdır (config.eids.journey): Telefon → e-Devlet kimliği → İlan bilgileri → EİDS yetki sorgusu →
  // Yayında. Çizgi üyenin GERÇEK durumundan çizilir (publicUser: phoneVerified, eids.verified; ilanın status / eidsCheck.state).
  // Sekiz teknik durum + kilit/taslak durumları dört aileye iner (config.eids.states); etiket ve TEK sonraki adım oradan gelir.
  const EJ = C.eids || {};
  let sitePromise = null;
  /** GET /api/site/status — sayfa başına bir kez: { publishEnabled, mail }. Sunucu yoksa ya da ulaşılamazsa {}. */
  function siteStatus() {
    if (!D.hasServer()) return Promise.resolve({});
    if (!sitePromise) {
      sitePromise = fetch("api/site/status").then((r) => r.json())
        .then((j) => { window.EMLAK_STATUS = j && typeof j === "object" ? j : {}; return window.EMLAK_STATUS; })
        .catch(() => { sitePromise = null; return {}; });
    }
    return sitePromise;
  }
  /**
   * İlanın üyeye gösterilecek durumu. ctx: { user (publicUser), publishEnabled (false = yayın kilidi kapalı) }
   * Dönüş: { key, family (tamam|sizde|sirada|durdu), label, action, actionLabel, text, owner, until }
   *  - text: sunucunun verdiği neden (eidsCheck.message) varsa o, yoksa config'teki düz açıklama
   *  - action: TEK sonraki adım (telefon | kimlik | sorgu | tekrar | yenile | duzelt | yardim | null). Sorgu gerektiren adım,
   *    üyenin telefonu / e-Devlet kimliği eksikse önce ona döner; yayın kilitliyken sorgu adımı sunulmaz (yalnız hesap hazırlığı).
   *  - owner: malik yönergesi gösterilsin mi (emlak ofisi ilanında yetki bulunamadı / sona erdi)
   */
  function listingState(l, ctx) {
    const S = EJ.states || {}, o = ctx || {}, u = o.user || {};
    const locked = o.publishEnabled === false;
    const seg = (l && l.segment) || "emlak";
    const ec = (l && l.eidsCheck) || null;
    const st = (ec && ec.state) || "";
    const idOk = !!(u.eids && u.eids.verified === true);
    let key;
    if (l.status === "active") key = "YAYINDA";
    else if (seg === "diger") key = "TASLAK_DIGER";
    else if (l.status === "rejected" && l.adminRemoved) key = "KALDIRILDI";   // EİDS nedeni yok: yönetim kaldırdı
    else if (l.reported) key = "INCELEMEDE";
    else if (st === "REDDEDILDI" || st === "YETKI_DUSTU") key = st;                        // neden kilit kapalıyken de görünür
    else if (locked) key = "TASLAK_KILIT";
    else if (st === "ONAYLI") key = "YAYIN_BEKLIYOR";
    else if (st === "KULLANICI_KODU_GEREKLI" && idOk) key = "SORGU_GEREKLI";             // kimlik sonradan doğrulanmış, sorgu açılmamış
    else key = st && S[st] ? st : "SORGU_GEREKLI";
    const d = S[key] || { family: "sirada", label: key };
    let action = d.action || null;
    const until = ec && ec.publishUntil ? new Date(ec.publishUntil).getTime() : NaN;
    const renewDays = Number(EJ.renewBeforeDays) || 0;
    if (key === "YAYINDA" && renewDays > 0 && !isNaN(until) && until - Date.now() <= renewDays * 86400000) action = "yenile";
    // Yayın kapalıyken yapılabilecek tek şey hesabı hazırlamaktır (telefon, e-Devlet); ikisi de tamamsa eylem yoktur
    if (action === "hazirlik") action = u.phoneVerified !== true ? "telefon" : !idOk ? "kimlik" : null;
    else if (["kimlik", "sorgu", "tekrar", "yenile"].indexOf(action) >= 0) {
      if (locked) action = null;
      else if (u.phoneVerified !== true) action = "telefon";
      else if (!idOk) action = "kimlik";
      else if (action === "kimlik") action = "sorgu";
    }
    // Hesaptaki bilgiden kaynaklanan alan hatası (ör. vergi no uyuşmuyor): düzeltilecek yer ilan değil Hesap Bilgileri'dir
    if (d.accountAction && ec && (d.accountCodes || []).indexOf(ec.lastCode) >= 0) action = d.accountAction;
    // Çip ve neden, düğmeyle AYNI eksik adımı söyler: sorgu bekleyen ilanda eylem telefona / e-Devlet'e döndüyse etiket de döner
    // (telefonu doğrulanmamış üyede çip "e-Devlet doğrulaması gerekli", düğme "Telefonu doğrula" diyordu).
    let v = d, own = true;
    if (d.family === "sizde" && (d.action === "kimlik" || d.action === "sorgu")) {
      const k2 = action === "telefon" ? "TELEFON_GEREKLI" : action === "kimlik" ? "KULLANICI_KODU_GEREKLI" : "";
      if (k2 && k2 !== key && S[k2]) { v = S[k2]; own = false; }
    }
    return {
      key, family: v.family, label: v.label, action, actionLabel: action ? ((EJ.actions || {})[action] || "") : "",
      text: (own && key === st && ec && ec.message) ? String(ec.message) : (v.hint || ""),
      owner: !!d.owner && seg === "emlak" && !!(l.seller && l.seller.type === "ofis"),
      until: key === "YAYINDA" ? fmtDay(ec && ec.publishUntil) : "",
    };
  }
  const stateChipHTML = (ls) => (ls ? EMLAK.chip(ls.family, ls.label) : "");

  // ── Alan altı hata iletisi (İlan Ver formu, düzenleme penceresi) ──────────────────────────────────────
  // Hata, ilgili alanın HEMEN ALTINDA role="alert" satırı olarak yazılır (telefonda üstteki bant ekran dışında kalıyordu);
  // alan değişince kendiliğinden kalkar.
  function clearFieldErrors(scope) {
    $$(".field-err", scope || document).forEach((x) => x.parentNode && x.parentNode.removeChild(x));
    $$(".invalid", scope || document).forEach((x) => { x.classList.remove("invalid"); x.removeAttribute("aria-invalid"); });
  }
  function showFieldError(el, msg) {
    if (!el) return;
    const id = "err_" + (el.id || "alan");
    const old = document.getElementById(id); if (old && old.parentNode) old.parentNode.removeChild(old);
    const p = document.createElement("p");
    p.className = "field-err"; p.id = id; p.setAttribute("role", "alert"); p.textContent = msg;
    el.classList.add("invalid"); el.setAttribute("aria-invalid", "true"); el.setAttribute("aria-describedby", id);
    el.insertAdjacentElement("afterend", p);
    const off = () => {
      if (p.parentNode) p.parentNode.removeChild(p);
      el.classList.remove("invalid"); el.removeAttribute("aria-invalid");
      el.removeEventListener("input", off); el.removeEventListener("change", off);
    };
    el.addEventListener("input", off); el.addEventListener("change", off);
  }
  // Sayı sınırları: config.limits.ranges = { price: [en az, en çok], m2, age, km }. Sınır tanımlı değilse o alan denetlenmez;
  // boş değer denetlenmez (zorunluluk ayrı kuraldır). Sunucu aynı sınırları ayrıca zorlar.
  const RANGE_LABEL = { price: "Fiyat", m2: "Alan (m²)", age: "Bina yaşı", km: "Kilometre" };
  function rangeError(key, v) {
    const r = ((C.limits && C.limits.ranges) || {})[key];
    if (!r || v == null || v === "") return "";
    const n = +v;
    return Number.isFinite(n) && n >= r[0] && n <= r[1] ? "" : `${RANGE_LABEL[key] || "Değer"} ${fmt(r[0])} ile ${fmt(r[1])} arasında olmalı.`;
  }
  /**
   * Beş adımın durumu. ctx: { user, listing (yoksa ilan henüz gönderilmedi), state (hazırsa listingState sonucu), publishEnabled }
   * Adım durumu: done | now (sıra üyede) | busy (sürüyor) | wait | stop | off (yayın kapalı). Simge + sözcük config.eids.stepWords.
   */
  function journeySteps(ctx) {
    const o = ctx || {}, u = o.user || {}, l = o.listing || null;
    const off = o.publishEnabled === false || (l ? (l.segment || "emlak") === "diger" : false);
    const k = l ? (o.state || listingState(l, o)).key : "";
    const ec = l && l.eidsCheck;
    const s = ["wait", "wait", "wait", "wait", "wait"];
    const live = !!l && l.status === "active";             // yayındaki ilan beş adımı da geçmiştir (kimlik sonradan düşmüş olsa bile)
    if (live || u.phoneVerified === true) s[0] = "done";
    if (live || (u.eids && u.eids.verified === true)) s[1] = "done";
    if (l) s[2] = k === "HATALI_ALAN" ? "now" : "done";
    if (l && (l.status === "active" || (ec && ec.state === "ONAYLI"))) s[3] = "done";
    else if (k === "EIDS_BEKLIYOR") s[3] = "busy";
    else if (k === "REDDEDILDI" || k === "YETKI_DUSTU") s[3] = "stop";
    else if (off) s[3] = "off";
    if (l && l.status === "active") s[4] = "done";
    else if (k === "KALDIRILDI") s[4] = "stop";
    else if (k === "INCELEMEDE" || k === "YAYIN_BEKLIYOR") s[4] = "busy";
    else if (off) s[4] = "off";
    // Sıra üyede: tamamlanmamış İLK adım bekliyorsa (son adım "Yayında" hiçbir zaman üyenin adımı değildir)
    const first = s.findIndex((x) => x !== "done");
    if (first >= 0 && first < 4 && s[first] === "wait") s[first] = "now";
    const W = EJ.stepWords || {};
    return (EJ.journey || []).map((j, i) => {
      const w = W[s[i]] || ["dot", ""];
      return { key: j.key, label: j.label, short: j.short || j.label, status: s[i], icon: w[0], word: w[1] };
    });
  }
  /** Çizginin HTML'i. compact: yalnız simgeler (adlar ekran okuyucuya ve ipucuna kalır); yanına journeySummary yazılır. */
  function journeyHTML(steps, opts) {
    const o = opts || {};
    const done = steps.filter((x) => x.status === "done").length;
    return `<ol class="yol${o.compact ? " yol-mini" : ""}" aria-label="Yayın yolculuğu: ${steps.length} adımdan ${done} tamam">` +
      steps.map((x) => `<li class="yol-s is-${x.status}" data-step="${esc(x.key)}"${x.status === "now" ? ' aria-current="step"' : ""}${o.compact ? ` title="${esc(x.label + ": " + x.word)}"` : ""}>` +
        `<span class="yol-ic">${EMLAK.icon(x.icon)}</span>` +
        `<span class="yol-t${o.compact ? " sr-only" : ""}"><b>${esc(x.label)}</b> <em>${esc(x.word)}</em></span></li>`).join("") + "</ol>";
  }
  /** Kısa özet: "3 / 5 adım · EİDS sorgusu: Sürüyor" (tamamlanmamış ilk adım). */
  function journeySummary(steps) {
    const done = steps.filter((x) => x.status === "done").length;
    const nx = steps.find((x) => x.status !== "done");
    return done + " / " + steps.length + " adım" + (nx ? " · " + nx.short + ": " + nx.word : "");
  }

  // ── Telefon doğrulama (SMS kodu) bileşeni: Hesabım › Doğrulamalar ve İlan Ver aynı kodu kullanır ──
  // Uçlar: POST /api/my/phone/otp → POST /api/my/phone/verify. Durum (bekleme süresi, açık kod alanı, ileti) bileşende
  // tutulur; mount(host) yeniden çizimde durumu korur. Sayfada aynı anda TEK örnek bulunur (kimlikler: otpSend, otpCode, otpVerify).
  function createOtp(opts) {
    const o = opts || {};
    let host = null, timer = null, open = false, dev = "", msg = null, until = 0;
    const left = () => Math.max(0, Math.ceil((until - Date.now()) / 1000));
    const q = (sel) => (host ? host.querySelector(sel) : null);
    function tick() {
      clearInterval(timer);
      const paint = () => {
        const b = q("#otpSend"); if (!b) { clearInterval(timer); return; }
        const n = left();
        b.disabled = n > 0;
        b.textContent = n > 0 ? "Yeniden gönder (" + n + " sn)" : (open ? "Kodu yeniden gönder" : "Kod gönder");
        if (n <= 0) clearInterval(timer);
      };
      paint();
      timer = setInterval(paint, 1000);
    }
    function draw() {
      if (!host) return;
      host.innerHTML = `<div class="verify-act">
          <button class="btn sm" id="otpSend" type="button">${open ? "Kodu yeniden gönder" : "Kod gönder"}</button>
          <span class="otp-row" id="otpRow"${open ? "" : " hidden"}>
            <label class="sr-only" for="otpCode">6 haneli doğrulama kodu</label>
            <input id="otpCode" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="6 haneli kod">
            <button class="btn sm ghost" id="otpVerify" type="button">Doğrula</button>
          </span></div>
        <p class="kf-hint">Numaranıza SMS ile tek kullanımlık bir kod gönderilir.</p>
        ${dev ? `<p class="kf-hint" id="otpDev">Test modu kodu: <b>${esc(dev)}</b></p>` : ""}
        <p class="notice" id="otpOut" role="status"${msg ? "" : " hidden"}>${msg ? `<span class="${msg.bad ? "eids-err" : ""}">${esc(msg.text)}</span>` : ""}</p>`;
      q("#otpSend").addEventListener("click", send);
      q("#otpVerify").addEventListener("click", verify);
      q("#otpCode").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); verify(); } });
      if (left() > 0) tick();
    }
    async function send() {
      const b = q("#otpSend"); if (b) b.disabled = true;
      const { j } = await userPost("api/my/phone/otp", {});
      if (j && j.ok) {
        open = true;
        dev = j.devCode ? String(j.devCode).slice(0, 12) : "";
        until = Date.now() + (Number(j.cooldownSec) > 0 ? Number(j.cooldownSec) : 60) * 1000;
        msg = { text: "Kod gönderildi. Telefonunuza gelen 6 haneli kodu girin." };
      } else {
        // Bekleme süresi dönüyorsa az önce bir kod gönderilmiştir (ör. sayfa yenilendi): kod girişi açık kalsın
        if (j && Number(j.retryAfterSec) > 0) { until = Date.now() + Number(j.retryAfterSec) * 1000; open = true; }
        msg = { text: (j && j.error) || "Kod gönderilemedi.", bad: true };
      }
      draw();
      const c = q("#otpCode"); if (c && open) c.focus();
    }
    async function verify() {
      const code = ((q("#otpCode") || {}).value || "").replace(/\D/g, "");
      if (code.length !== 6) {
        msg = { text: "6 haneli kodu girin.", bad: true };
        const out = q("#otpOut"); if (out) { out.hidden = false; out.innerHTML = '<span class="eids-err">6 haneli kodu girin.</span>'; }
        return;
      }
      const vb = q("#otpVerify"); if (vb) vb.disabled = true;
      const { j } = await userPost("api/my/phone/verify", { code });
      if (j && j.ok) {
        reset();
        await A.refresh();   // oturumdaki kullanıcı nesnesini tazeler (phoneVerified)
        if (o.onVerified) o.onVerified();
        return;
      }
      msg = { text: ((j && j.error) || "Kod doğrulanamadı.") + (j && j.left != null && !/kalan/i.test(j.error || "") ? " Kalan deneme: " + Number(j.left) + "." : ""), bad: true };
      draw();
    }
    function reset() { open = false; dev = ""; msg = null; until = 0; clearInterval(timer); }
    return { mount(el) { host = el || null; draw(); }, reset };
  }

  // ── Malik yönergesi: emlak ofisinin taşınmaz sahibine göndereceği hazır ileti (config.eids.ownerNote; adımlar eids.html ile aynı) ──
  function ownerNoteText(license) {
    const N = EJ.ownerNote || {};
    const no = String(license || "").replace(/\D/g, "").slice(0, 12);
    const url = String((C.seo && C.seo.siteUrl) || location.origin).replace(/\/+$/, "") + "/eids.html";
    return [N.intro || ""].concat((N.steps || []).map((x, i) => (i + 1) + ") " + x),
      no && N.license ? [N.license.replace("{no}", no)] : [], [N.outro || "", (N.more || "").replace("{url}", url)])
      .filter(Boolean).join("\n");
  }
  /** İletiyi pencerede gösterir: düzenlenebilir metin + tek dokunuşla WhatsApp + kopyala. Hiçbir şey sunucuya gitmez. */
  /**
   * VİTRİN penceresi (ORTAK): Hesabım'da üye talep eder, yönetim panelinde yönetici başlatır/kaldırır.
   * opts: { admin, submit(value) → Promise<{error?}> }. Paketler ve süreler config.vitrin'den; fiyat yazılmaz.
   */
  // ── İŞLETMECİ REKLAMI (config.promo.ges): sitenin işletmecisinin kendi reklam kutusu ───────────────────
  // Yalnız eşleşen ilanda (bölüm + satılık/kiralık + il) ve yalnız config'teki metinle; ilk satır bunun reklam olduğunu ve
  // kime ait olduğunu açıkça yazar. Dış kaynak yüklenmez (yalnız bağlantı, rel="sponsored"). owner: ilan sahibine giden sürüm.
  function promoBoxHTML(l, o) {
    const P = (C.promo || {}).ges, has = (a, v) => Array.isArray(a) && a.indexOf(v) >= 0;
    if (!P || !P.enabled || !l || !has(P.segments, l.segment || "emlak") || !has(P.categories, l.category) || !has(P.cities, l.city)) return "";
    const own = !!(o && o.owner), title = (own && P.ownerTitle) || P.title || "", url = (own && P.ownerUrl) || P.url || "";
    if (!title || !/^https:\/\/[^\s"'<>]+$/.test(url)) return "";
    return `<aside class="promo-box" aria-label="${esc(P.tag || "Reklam")}">
      <p class="promo-by">${esc(P.tag || "Reklam")}${P.by ? " · " + esc(P.by) : ""}</p>
      <b class="promo-title">${esc(title)}</b>
      ${P.text ? `<p class="promo-text">${esc(P.text)}</p>` : ""}
      <a class="btn ghost sm" href="${esc(url)}" target="_blank" rel="sponsored noopener">${esc(P.cta || "Siteye git")}</a></aside>`;
  }

  // ── VİTRİN ÜCRETİ (config.vitrin.prices; ödeme bu sitede ALINMAZ) ────────────────────────────────────
  // Fiyat tanımlı değilse (hepsi null) tanıtım dönemi sürer: hiçbir yerde tutar yazılmaz. Ödeme adresi TEK yerde kurulur.
  const vitrinPrice = (id, w) => { const v = ((((C.vitrin || {}).prices || {})[id]) || {})[w]; return typeof v === "number" && v > 0 ? v : null; };
  const vitrinPaid = () => { const P = (C.vitrin || {}).prices || {}; return Object.keys(P).some((id) => Object.keys(P[id] || {}).some((w) => vitrinPrice(id, w) != null)); };
  function vitrinPayUrl(l) {
    const V = C.vitrin || {}, amount = l && l.vitrinReq && Number(l.vitrinReq.amount);
    if (!amount || !(amount > 0) || !/^https:\/\//.test(V.payUrl || "")) return "";
    return V.payUrl + "?t=" + amount + "&a=" + encodeURIComponent("İlan AI Vitrin " + l.id) + "&s=" + encodeURIComponent(l.id) + "&tek=1";
  }

  function openVitrin(l, opts) {
    const V = C.vitrin || {}, admin = !!(opts && opts.admin), req = l.vitrinReq || null, cur = l.vitrin || {};
    const paid = vitrinPaid();
    const old = $("#vitrinDlg"); if (old) old.remove();
    const host = document.createElement("div");
    host.className = "modal-back ui-dialog"; host.id = "vitrinDlg";
    const day = (iso) => new Date(iso).toLocaleDateString("tr-TR");
    const live = (k) => typeof cur[k] === "string" && Date.parse(cur[k]) > Date.now();
    const names = (ids) => (ids || []).map((id) => ((V.packages || []).find((x) => x.id === id) || {}).title || id).join(" + ");
    host.innerHTML = `<div class="modal-card modal-note" role="dialog" aria-modal="true" aria-label="${esc(V.name || "Vitrin")}">
      <div class="modal-head"><b>${EMLAK.icon("star")} ${admin ? "Vitrin: " + esc(l.title) : "İlanı vitrine çıkar"}</b>
        <button class="icon-btn" id="vtClose" type="button" aria-label="Kapat">${EMLAK.icon("close")}</button></div>
      ${admin && req ? `<p class="notice">Üye talebi: <b>${esc(names(req.pkgs))}</b> · ${esc(String(req.weeks))} hafta · ${esc(day(req.at))}${Number(req.amount) > 0
        ? `<br>Talep tutarı: <b>${fmt(Number(req.amount))} ₺</b> · ödemeyi ödeme e-postasından ilan numarasıyla doğrulayın` : ""}</p>` : ""}
      <div class="vt-list">${(V.packages || []).map((p) => `<label class="vt-opt">
        <input type="checkbox" value="${esc(p.id)}" ${req ? ((req.pkgs || []).indexOf(p.id) >= 0 ? "checked" : "") : (live(p.id) ? "" : "checked")}>
        <span class="vt-txt"><b>${esc(p.title)}</b>${live(p.id) ? ` <small class="vt-on">vitrinde · bitiş ${esc(day(cur[p.id]))}</small>` : ""}<br><small>${esc(p.desc)}</small></span>
        <span class="vt-free" data-vt-price="${esc(p.id)}">${paid ? "" : esc(V.freeNote || "")}</span></label>`).join("")}</div>
      <label for="vtWeeks">Süre</label>
      <select id="vtWeeks">${(V.weeks || []).map((w) => `<option value="${w}" ${req && +req.weeks === w ? "selected" : ""}>${w} hafta</option>`).join("")}</select>
      ${paid ? '<p class="vt-total" id="vtTotal"></p>' : ""}
      ${admin ? "" : `<p class="kf-hint">${esc(V.note || "")}</p>`}
      <p class="notice" id="vtOut" role="alert" hidden></p>
      <div class="cf-actions">
        <button class="btn" id="vtOk" type="button">${admin ? "Vitrini başlat" : "Talep gönder"}</button>
        ${admin && (live("home") || live("top")) ? '<button class="btn ghost" id="vtClear" type="button">Vitrinden kaldır</button>' : ""}
        ${admin && req ? '<button class="btn ghost" id="vtDismiss" type="button">Talebi kapat</button>' : ""}
      </div></div>`;
    document.body.appendChild(host);
    const out = $("#vtOut", host);
    const close = () => { document.removeEventListener("keydown", onKey); host.remove(); };
    const onKey = (e) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onKey);
    $("#vtClose", host).addEventListener("click", close);
    host.addEventListener("click", (e) => { if (e.target === host) close(); });
    const send = async (value, btn) => {
      btn.disabled = true;
      let r = null;
      try { r = await opts.submit(value); } catch (e) { r = { error: "İşlem tamamlanamadı. Biraz sonra tekrar deneyin." }; }
      btn.disabled = false;
      if (r && r.error) { out.textContent = r.error; out.hidden = false; return; }
      if (!admin && r && r.pay && Number(r.pay.amount) > 0 && /^https:\/\//.test(r.pay.url || "")) return showPay(r.pay);
      close();
    };
    // Ücretli dönem: paket fiyatı seçilen süreye göre yazılır, toplam gösterilir; o sürede fiyatı olmayan paket seçilemez
    const syncPrice = () => {
      if (!paid) return;
      const w = +$("#vtWeeks", host).value; let total = 0;
      $$(".vt-opt", host).forEach((row) => {
        const cb = $("input", row), tag = $("[data-vt-price]", row), pr = vitrinPrice(cb.value, w);
        cb.disabled = pr == null; if (pr == null) cb.checked = false;
        row.classList.toggle("vt-off", pr == null);
        tag.textContent = pr == null ? "Bu süre için sunulmuyor" : fmt(pr) + " ₺";
        if (cb.checked && pr != null) total += pr;
      });
      $("#vtTotal", host).innerHTML = `Toplam: <b>${fmt(total)} ₺</b> <small>(KDV dahil)</small>`;
    };
    if (paid) { $("#vtWeeks", host).addEventListener("change", syncPrice); $$(".vt-opt input", host).forEach((x) => x.addEventListener("change", syncPrice)); syncPrice(); }
    // Talep alındı, ödeme bekleniyor: ödeme bu sitede alınmaz; üye ödeme sayfasına gider, vitrin ödeme görülünce başlatılır
    function showPay(pay) {
      const card = $(".modal-card", host);
      card.innerHTML = `<div class="modal-head"><b>${EMLAK.icon("star")} Vitrin talebiniz alındı</b>
          <button class="icon-btn" id="vtClose" type="button" aria-label="Kapat">${EMLAK.icon("close")}</button></div>
        <p class="vt-total">Toplam: <b>${fmt(Number(pay.amount))} ₺</b></p>
        ${V.payNote ? `<p class="kf-hint">${esc(V.payNote)}</p>` : ""}
        <div class="cf-actions"><a class="btn" id="vtPay" href="${esc(pay.url)}" target="_blank" rel="noopener">Ödeme sayfasına git</a>
          <button class="btn ghost" id="vtDone" type="button">Kapat</button></div>
        <p class="notice">Vitrin, ödemeniz görüldükten sonra yönetim tarafından başlatılır.</p>`;
      $("#vtClose", host).addEventListener("click", close); $("#vtDone", host).addEventListener("click", close);
    }
    $("#vtOk", host).addEventListener("click", (e) => {
      const pkgs = $$(".vt-opt input:checked", host).map((x) => x.value);
      if (!pkgs.length) { out.textContent = "En az bir paket seçin."; out.hidden = false; return; }
      send({ pkgs, weeks: +$("#vtWeeks", host).value }, e.currentTarget);
    });
    const c = $("#vtClear", host); if (c) c.addEventListener("click", (e) => send({ clear: true }, e.currentTarget));
    const d = $("#vtDismiss", host); if (d) d.addEventListener("click", (e) => send({ dismiss: true }, e.currentTarget));
  }

  function openOwnerNote(license) {
    const N = EJ.ownerNote || {};
    const old = $("#ownerNote"); if (old) old.remove();
    const host = document.createElement("div");
    host.className = "modal-back ui-dialog"; host.id = "ownerNote";
    host.innerHTML = `<div class="modal-card modal-note" role="dialog" aria-modal="true" aria-label="${esc(N.title || "")}">
      <div class="modal-head"><b>${esc(N.title || "")}</b>
        <button class="icon-btn" id="onClose" type="button" aria-label="Kapat">${EMLAK.icon("close")}</button></div>
      <p class="cf-text">Taşınmazın sahibi siz değilseniz, sahibinin e-Devlet üzerinden size ilan yayınlama izni vermesi gerekir. Aşağıdaki iletiyi ona gönderebilirsiniz; göndermeden önce düzenleyebilirsiniz.</p>
      <label for="onText">İleti</label>
      <textarea id="onText" rows="12"></textarea>
      <div class="cf-actions">
        <a class="btn" id="onWa" target="_blank" rel="noopener" href="#">${EMLAK.icon("send")} WhatsApp ile gönder</a>
        <button class="btn ghost" id="onCopy" type="button">${EMLAK.icon("copy")} Kopyala</button>
      </div>
      <p class="notice" id="onOut" role="status" hidden></p>
      <p class="kf-hint"><a href="eids.html" target="_blank" rel="noopener">İzin adımlarının tamamı: e-Devlet (EİDS) ile ilan doğrulaması</a></p>
    </div>`;
    document.body.appendChild(host);
    const ta = $("#onText", host), wa = $("#onWa", host), out = $("#onOut", host);
    ta.value = ownerNoteText(license);
    const sync = () => { wa.href = "https://wa.me/?text=" + encodeURIComponent(ta.value); };
    sync();
    ta.addEventListener("input", sync);
    const close = () => { document.removeEventListener("keydown", onKey); host.remove(); };
    const onKey = (e) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onKey);
    $("#onClose", host).addEventListener("click", close);
    host.addEventListener("click", (e) => { if (e.target === host) close(); });
    $("#onCopy", host).addEventListener("click", async () => {
      let ok = false;
      try { await navigator.clipboard.writeText(ta.value); ok = true; }
      catch (e) { try { ta.focus(); ta.select(); ok = document.execCommand("copy"); } catch (e2) { ok = false; } }
      out.hidden = false;
      out.innerHTML = ok ? `<span class="eids-okmsg">${EMLAK.icon("check")} İleti kopyalandı.</span>`
        : '<span class="eids-err">Kopyalanamadı; metni seçip elle kopyalayın.</span>';
    });
    wa.focus();
  }

  // ── İlan Ver taslağı (yalnız bu cihazda): localStorage `emlakai.ilanDraft` = { v, uid, at, eidsAt, sel, form } ──
  // Fotoğraflar SAKLANMAZ. Taslak başka üyenin ise ya da config.eids.draftDays günden eskiyse okunurken silinir.
  // eidsAt: e-Devlet'e İlan Ver'den gidildiği an; Hesabım dönüşte bunu görüp üyeyi forma geri getirir (returnMinutes).
  const DRAFT_KEY = "emlakai.ilanDraft";
  const ilanDraft = {
    read() {
      try {
        const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || "null");
        const u = A.user();
        const maxAge = (Number(EJ.draftDays) || 7) * 86400000;
        if (!d || typeof d !== "object" || d.v !== 1 || !u || d.uid !== u.uid || !(Date.now() - Number(d.at) < maxAge) ||
            !d.form || typeof d.form !== "object") { if (d) localStorage.removeItem(DRAFT_KEY); return null; }
        return d;
      } catch (e) { return null; }
    },
    write(d) {
      const u = A.user();
      if (!u) return false;
      try { localStorage.setItem(DRAFT_KEY, JSON.stringify(Object.assign({}, d, { v: 1, uid: u.uid, at: Date.now() }))); return true; }
      catch (e) { return false; }   // depolama kapalı / dolu: taslak tutulamaz
    },
    clear() { try { localStorage.removeItem(DRAFT_KEY); } catch (e) { /* depolama kapalı */ } },
    /** e-Devlet'e İlan Ver'den gidilmiş ve dönüş süresi geçmemiş mi? */
    returning() {
      const d = ilanDraft.read();
      return !!(d && Number(d.eidsAt) > 0 && Date.now() - Number(d.eidsAt) < (Number(EJ.returnMinutes) || 30) * 60000);
    },
  };

  // Telefon normalizasyonu: "05XX XXX XX XX" → {display, intl, wa}
  function normPhone(raw) {
    let d = String(raw || "").replace(/\D/g, "");
    if (d.startsWith("90")) d = d.slice(2);
    if (d.startsWith("0")) d = d.slice(1);
    if (d.length !== 10) return null;
    return {
      display: "0" + d.replace(/(\d{3})(\d{3})(\d{2})(\d{2})/, "$1 $2 $3 $4"),
      intl: "+90" + d,
      wa: "90" + d,
    };
  }

  // Segmentin türlerini gruplandırarak (optgroup) bir <select>'e doldurur.
  // Üç segmentin de türü vardır (emlak · vasıta · diğer) — tek yardımcı.
  // Arsa/arazi türlerinde oda, yaş ve ısıtma sorulmaz (ai.js ile aynı liste).
  const LAND = ["arsa", "tarla", "bagbahce"];
  // "Bulunduğu Kat" seçimi → değerlemedeki kat konumu katsayısı
  // (config.valuation.floorBonus anahtarları: zemin/ara/ust/cati/bahce)
  function floorPosOf(katNo) {
    if (!katNo) return null;
    if (/bahçe/i.test(katNo)) return "bahce";
    if (/çatı/i.test(katNo)) return "cati";
    if (/zemin|giriş|bodrum/i.test(katNo)) return "zemin";
    const n = parseInt(katNo, 10);
    if (Number.isFinite(n)) return n >= 4 ? "ust" : "ara";
    if (/6-10|11-20|20 ve üzeri/.test(katNo)) return "ust";
    return "ara";
  }

  // Türe özel alanları (ada/parsel/imar, kat/ısıtma, renk/kasa…) bir kapsayıcıya
  // çizer. `values` varsa alanlar dolu gelir (düzenleme penceresi).
  function renderKindFields(wrap, kind, values, filter) {
    if (!wrap) return [];
    const all = D.fieldsOfKind(kind);
    const defs = filter ? all.filter(filter) : all;
    const v = values || {};
    wrap.innerHTML = defs.map((f) => {
      const id = "kf_" + f.key;
      // Yeni ilanda varsayılan (ör. Takaslı = Hayır); düzenlemede kayıtlı değer korunur
      const cur = v[f.key] !== undefined ? v[f.key] : (values ? undefined : f.default);
      const lab = esc(f.label) + (f.required ? ' <span class="req">*</span>' : "");
      const req = f.required ? ' data-required="1"' : "";
      // Evet/hayır alanları da açılır liste: form ızgarası hizalı kalsın
      if (f.type === "bool") {
        return `<div><label for="${id}">${lab}</label>
          <select id="${id}" data-kf="${esc(f.key)}" data-kf-bool="1"${req}>
            <option value="">Seçiniz</option>
            <option value="1"${cur ? " selected" : ""}>Var</option>
            <option value="0"${cur === false ? " selected" : ""}>Yok</option>
          </select></div>`;
      }
      const inner = f.type === "select"
        ? `<select id="${id}" data-kf="${esc(f.key)}"${req}><option value="">Seçiniz</option>` +
          (f.options || []).map((o) => `<option${o === cur ? " selected" : ""}>${esc(o)}</option>`).join("") + "</select>"
        : `<input id="${id}" data-kf="${esc(f.key)}" type="${f.type === "number" ? "number" : "text"}"${req}` +
          (f.inputmode ? ` inputmode="${esc(f.inputmode)}"` : "") +
          (f.type === "number" ? ` min="0" max="${f.max || 1000000}"` : ` maxlength="${f.max || 60}"`) +
          (f.placeholder ? ` placeholder="${esc(f.placeholder)}"` : "") +
          ` value="${cur == null ? "" : esc(String(cur))}">`;
      // Alan ipucu (ör. "Tapunuzun üzerinde yazar") — kullanıcı nereden
      // bulacağını bilsin diye alanın altında küçük not olarak çıkar.
      const ipucu = f.hint ? `<small class="kf-hint">${esc(f.hint)}</small>` : "";
      return `<div class="${f.key === "tasinmazNo" ? "kf-wide" : ""}"><label for="${id}">${lab}</label>${inner}${ipucu}</div>`;
    }).join("");
    return defs;
  }
  // ARAÇTA BOYA / DEĞİŞEN PARÇA (config.vehicleParts; satıcı beyanı, isteğe bağlı). Form bloğu kapalı açılır; beyan varsa açık.
  // renderParts(kapsayıcı, tür, değerler, kimlik öneki) tür uygun değilse kapsayıcıyı gizler. collectParts yalnız işaretlenenleri döner.
  function renderParts(wrap, kind, values, idp) {
    if (!wrap) return false;
    const VP = C.vehicleParts;
    const ok = !!VP && D.hasParts(kind);
    wrap.hidden = !ok;
    if (!ok) { wrap.innerHTML = ""; return false; }
    const v = values || {};
    wrap.innerHTML = `<details class="parts-box"${Object.keys(v).length ? " open" : ""}>
      <summary>${esc(VP.title)} <small>(isteğe bağlı)</small></summary>
      <p class="kf-hint">${esc(VP.formNote)}</p>
      <div class="parts-grid">${VP.parts.map((p) => `<div><label for="${idp}${p.id}">${esc(p.label)}</label>
        <select id="${idp}${p.id}" data-part="${esc(p.id)}"><option value="">Belirtilmedi</option>${VP.states.map((s) =>
          `<option value="${esc(s.id)}"${v[p.id] === s.id ? " selected" : ""}>${esc(s.label)}</option>`).join("")}</select></div>`).join("")}</div>
    </details>`;
    return true;
  }
  function collectParts(wrap) {
    const out = {};
    if (wrap) $$("[data-part]", wrap).forEach((el) => { if (el.value) out[el.dataset.part] = el.value; });
    return out;
  }
  // İlan sayfasındaki blok: yalnız satıcının işaretlediği parçalar, durumlara göre. Beyan yoksa "" (hiçbir şey yazılmaz).
  function partsHTML(l) {
    const g = D.partsOf(l);
    if (!g.length) return "";
    return `<div class="detail-card parts-card">
      <h2>${esc(C.vehicleParts.title)} ${EMLAK.chip("beyan")}</h2>
      <ul class="parts-list">${g.map((x) => `<li class="pt-${esc(x.id)}"><b>${esc(x.label)}</b> <span>${esc(x.parts.join(", "))}</span></li>`).join("")}</ul>
      <p class="kf-hint">${esc(C.vehicleParts.note)}</p>
    </div>`;
  }

  // Çizilen alanları toplar: boş bırakılanlar YAZILMAZ.
  function collectKindFields(wrap) {
    const out = {};
    if (!wrap) return out;
    $$("[data-kf]", wrap).forEach((el) => {
      const key = el.dataset.kf;
      const val = (el.value || "").trim();
      if (!val) return;                       // boş bırakılan alan yazılmaz
      if (el.dataset.kfBool) { if (val === "1") out[key] = true; return; }
      out[key] = el.type === "number" ? +val : val;
    });
    return out;
  }

  function fillKindSelect(el, segment, opts) {
    if (!el) return;
    const o = opts || {};
    const gruplar = D.groupsOf(segment);
    const secili = o.value;
    el.innerHTML = (o.allLabel ? `<option value="">${esc(o.allLabel)}</option>` : "") +
      gruplar.map((g) => `<optgroup label="${esc(g.label)}">` +
        g.kinds.map((k) => `<option value="${k.kind}"${k.kind === secili ? " selected" : ""}>${esc(k.label)}</option>`).join("") +
        "</optgroup>").join("");
  }

  // ── Fotoğraf yükleme ────────────────────────────────────────────────────
  // Kurallar TEK KAYNAK config.upload'tan gelir (adet, biçim, boyut, çözünürlük).
  const UPC = C.upload || {};
  const UP_MAX = UPC.maxPhotos || 6;
  const UP_TYPES = UPC.accept || ["image/jpeg", "image/png", "image/webp", "image/bmp", "image/x-ms-bmp"];
  const UP_LABEL = UPC.acceptLabel || "JPG · PNG · WEBP · BMP";
  const UP_MAX_MB = UPC.maxFileMB || 15;
  const LISTING_KB = ((UPC.quota && UPC.quota.perListingMB) || 5) * 1024; // ilan başına depolama bütçesi
  const photoAccept = () => UP_TYPES.join(",");
  const photoRuleText = (n) =>
    `${n} / ${UP_MAX} fotoğraf · ${UP_LABEL} · dosya başına en fazla ${UP_MAX_MB} MB` +
    ` · fotoğraflar otomatik küçültülür (yaklaşık ${UPC.targetKB || 320} KB)` +
    (UPC.watermark && UPC.watermark.enabled !== false && UPC.watermark.text ? ` · ortasına silik “${UPC.watermark.text}” yazısı eklenir` : "");

  // Dosyayı çözer. DİKKAT: `URL.createObjectURL` KULLANILMAZ — sunucunun
  // CSP başlığı `img-src 'self' data:` olduğu için blob: adresleri engellenir
  // ve fotoğraflar sessizce kaybolurdu. Önce createImageBitmap (hızlı, adres
  // gerektirmez), olmazsa FileReader ile data: URL'ye düşülür.
  async function decodeImage(file) {
    if (typeof createImageBitmap === "function") {
      try { return await createImageBitmap(file); } catch (e) { /* yedek yola geç */ }
    }
    const dataUrl = await new Promise((resolve) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result);
      fr.onerror = () => resolve(null);
      try { fr.readAsDataURL(file); } catch (e) { resolve(null); }
    });
    if (typeof dataUrl !== "string") return null;
    return await new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = dataUrl;
    });
  }

  // Tarayıcı WebP üretebiliyor mu? (JPEG'e göre aynı kalitede ~%40 küçük)
  let WEBP_OK = null;
  function canWebp() {
    if (WEBP_OK !== null) return WEBP_OK;
    try {
      const c = document.createElement("canvas");
      c.width = c.height = 1;
      WEBP_OK = c.toDataURL("image/webp").indexOf("data:image/webp") === 0;
    } catch (e) { WEBP_OK = false; }
    return WEBP_OK;
  }
  const dataUrlKB = (u) => Math.round((u.length - (u.indexOf(",") + 1)) * 0.75 / 1024);

  // FİLİGRAN: tuvalin ortasına çok silik "ilanai.info" (config.upload.watermark). Yalnız küçültülmüş çıktıya basılır;
  // kaynak görsel ve AI analizine giden kopya değişmez. Hata olursa fotoğraf filigransız devam eder (yükleme düşmez).
  function stampPhoto(cv) {
    const W = UPC.watermark;
    if (!W || W.enabled === false || !W.text || !cv || !cv.width) return false;
    try {
      const x = cv.getContext("2d");
      let size = Math.max(10, Math.round(Math.min(cv.width, cv.height) * (W.sizePct || 6) / 100));
      const font = (n) => `600 ${n}px Inter, Arial, sans-serif`;
      x.save();
      x.font = font(size);
      const lim = cv.width * (W.maxWidthPct || 60) / 100, tw = x.measureText(W.text).width;
      if (tw > lim) { size = Math.max(8, Math.floor(size * lim / tw)); x.font = font(size); }
      x.globalAlpha = W.opacity == null ? 0.18 : W.opacity;
      x.textAlign = "center"; x.textBaseline = "middle"; x.lineJoin = "round";
      x.lineWidth = Math.max(1, size * 0.06);
      x.strokeStyle = W.stroke; x.fillStyle = W.fill;
      x.strokeText(W.text, cv.width / 2, cv.height / 2);
      x.fillText(W.text, cv.width / 2, cv.height / 2);
      x.restore();
      return true;
    } catch (e) { return false; }
  }

  // Küçük görsel (kart/liste): aynı tuvalden, config.upload.thumb ölçüsünde, fotoğrafla AYNI biçimde (sunucu uzantıyı eşler).
  function makeThumb(src, mime) {
    const T = UPC.thumb || {};
    try {
      const w = Math.min(src.width, T.width || 480);
      const cv = document.createElement("canvas");
      cv.width = Math.max(1, Math.round(w)); cv.height = Math.max(1, Math.round(src.height * (cv.width / src.width)));
      cv.getContext("2d").drawImage(src, 0, 0, cv.width, cv.height);
      stampPhoto(cv);
      let q = T.quality || 0.78, out = cv.toDataURL(mime, q);
      while (dataUrlKB(out) > (T.targetKB || 35) && q > (T.minQuality || 0.4)) { q = Math.max(T.minQuality || 0.4, q - 0.1); out = cv.toDataURL(mime, q); }
      return out.indexOf("data:" + mime) === 0 && dataUrlKB(out) <= (T.maxStoredKB || 120) ? out : null;
    } catch (e) { return null; }
  }

  // Fotoğrafı küçültüp base64'e çevirir; çözülemezse null döner (çağıran uyarır).
  // Küçük görsel D.thumbs'a kaydedilir (yoksa kartlar özgün fotoğrafı gösterir; yükleme yine başarılıdır).
  // DEPOLAMA KONTROLÜ: hedef boyuta (config.upload.targetKB) inene kadar önce
  // kalite, sonra çözünürlük düşürülür — sunucuya devasa dosya gitmez.
  async function resizePhoto(file, maxW) {
    const src = await decodeImage(file);
    if (!src || !src.width) return null;
    const mime = UPC.preferWebp !== false && canWebp() ? "image/webp" : "image/jpeg";
    const targetKB = UPC.targetKB || 320;
    const minQ = UPC.minQuality || 0.5;
    let width = Math.min(src.width, maxW || UPC.maxWidth || 1400);
    try {
      let out = null;
      for (let pass = 0; pass < 3; pass += 1) {
        const cv = document.createElement("canvas");
        const scale = width / src.width;
        cv.width = Math.max(1, Math.round(src.width * scale));
        cv.height = Math.max(1, Math.round(src.height * scale));
        cv.getContext("2d").drawImage(src, 0, 0, cv.width, cv.height);
        stampPhoto(cv);
        let q = UPC.quality || 0.82;
        out = cv.toDataURL(mime, q);
        while (dataUrlKB(out) > targetKB && q > minQ) {
          q = Math.max(minQ, q - 0.1);
          out = cv.toDataURL(mime, q);
        }
        if (dataUrlKB(out) <= targetKB || width <= 900) break;
        width = Math.round(width * 0.8); // hâlâ büyükse çözünürlüğü düşür
      }
      const th = makeThumb(src, mime);
      if (src.close) src.close(); // ImageBitmap belleğini bırak
      if (th && out) D.thumbs.set(out, th);
      return out;
    } catch (e) {
      if (src.close) src.close();
      return null; // güvenlik/bellek hatası
    }
  }

  // Seçilen dosyaları doğrular, küçültür ve `photos` dizisine ekler.
  // Dönüş: hata metinleri dizisi — HİÇBİR dosya sessizce atlanmaz.
  async function addPhotoFiles(fileList, photos, onEach) {
    const errors = [];
    const files = Array.from(fileList || []);
    for (const file of files) {
      if (photos.length >= UP_MAX) {
        errors.push(`En fazla ${UP_MAX} fotoğraf eklenebilir; “${file.name}” ve sonrası eklenmedi.`);
        break;
      }
      const name = file.name || "dosya";
      if (/\.(heic|heif)$/i.test(name) || /heic|heif/i.test(file.type || "")) {
        errors.push(`“${name}” iPhone HEIC biçiminde — tarayıcılar bunu açamıyor. Telefonunuzda Ayarlar › Kamera › Biçimler › “En Uyumlu” seçip yeniden çekin ya da fotoğrafı JPG olarak kaydedip ekleyin.`);
        continue;
      }
      const type = (file.type || "").toLowerCase();
      const extOk = /\.(jpe?g|png|webp|bmp)$/i.test(name);
      if (type ? UP_TYPES.indexOf(type) < 0 : !extOk) {
        errors.push(`“${name}” desteklenmeyen bir biçimde. İzin verilenler: ${UP_LABEL}.`);
        continue;
      }
      if (file.size > UP_MAX_MB * 1024 * 1024) {
        errors.push(`“${name}” çok büyük (${(file.size / 1024 / 1024).toFixed(1)} MB). Dosya başına sınır ${UP_MAX_MB} MB.`);
        continue;
      }
      const data = await resizePhoto(file, D.hasServer() ? (UPC.maxWidth || 1400) : 900);
      if (!data) {
        errors.push(`“${name}” açılamadı — dosya bozuk olabilir. Başka bir fotoğraf deneyin.`);
        continue;
      }
      // İlan başına depolama bütçesi: sunucuya boşuna gönderip reddettirmeyelim.
      const kb = Math.round((data.length - (data.indexOf(",") + 1)) * 0.75 / 1024);
      if (kb > (UPC.maxStoredKB || 900)) {
        errors.push(`“${name}” sıkıştırıldıktan sonra bile çok büyük (${kb} KB). Daha küçük çözünürlüklü bir fotoğraf ekleyin.`);
        continue;
      }
      const usedKB = photos.reduce((t, p) => t + (typeof p === "string" && p.indexOf("data:") === 0
        ? Math.round((p.length - (p.indexOf(",") + 1)) * 0.75 / 1024) : 0), 0);
      if (usedKB + kb > LISTING_KB) {
        errors.push(`İlan başına fotoğraf alanı doldu (${Math.round(LISTING_KB / 1024)} MB); “${name}” eklenmedi. Daha az ya da daha küçük fotoğraf seçin.`);
        continue;
      }
      photos.push(data);
      if (onEach) onEach();
    }
    return errors;
  }

  // ── Onay penceresi (prompt/confirm yerine): #editModal içinde .modal-back kullanır ──
  // opts: { title, text, noteLabel, okText, onOk(note) → hata metni | null }
  function openConfirmModal(opts) {
    const modal = $("#editModal");
    if (!modal) return;
    modal.innerHTML = `<div class="modal-back" id="cfBack">
      <div class="modal-card modal-sm" role="dialog" aria-modal="true" aria-label="${esc(opts.title)}">
        <div class="modal-head"><b>${esc(opts.title)}</b>
          <button class="icon-btn" id="cfClose" type="button" aria-label="Kapat">${EMLAK.icon("close")}</button></div>
        <p class="cf-text">${esc(opts.text || "")}</p>
        ${opts.noteLabel ? `<label for="cfNote">${esc(opts.noteLabel)}</label><textarea id="cfNote" rows="3" maxlength="300"></textarea>` : ""}
        <div class="cf-actions">
          <button class="btn" id="cfOk" type="button">${esc(opts.okText || "Onayla")}</button>
          <button class="btn ghost" id="cfCancel" type="button">Vazgeç</button>
        </div>
        <p class="notice" id="cfOut" role="alert" hidden></p>
      </div></div>`;
    const close = () => { modal.innerHTML = ""; };
    $("#cfClose").addEventListener("click", close);
    $("#cfCancel").addEventListener("click", close);
    $("#cfBack").addEventListener("click", (e) => { if (e.target.id === "cfBack") close(); });
    $("#cfOk").addEventListener("click", async () => {
      const ok = $("#cfOk"); ok.disabled = true;
      let err = null;
      try { err = await opts.onOk($("#cfNote") ? $("#cfNote").value.trim() : ""); } catch (e) { err = "İşlem tamamlanamadı."; }
      if (!err) { close(); return; }
      ok.disabled = false;
      const out = $("#cfOut"); out.hidden = false; out.innerHTML = `<span class="eids-err">${esc(err)}</span>`;
    });
    $("#cfCancel").focus();
  }

  // ── İlan düzenleme penceresi (yönetim paneli + hesabım sayfası) ───────
  // save(patch) → sunucuya yazan söz (promise); {error} dönerse pencere açık kalır.
  function openListingEditor(l, save) {
    if (!l) return;
    const seg = D.segmentOf(l.kind) === (l.segment || "emlak") ? (l.segment || "emlak") : D.segmentOf(l.kind);
    let photos = (l.photos || []).slice();
    // Tür listesi ilanın segmentine göre gruplanır (aynı segment içinde değişir)
    const kindOpts = D.groupsOf(seg).map((g) => `<optgroup label="${esc(g.label)}">` +
      g.kinds.map((k) => `<option value="${k.kind}"${k.kind === l.kind ? " selected" : ""}>${esc(k.label)}</option>`).join("") +
      "</optgroup>").join("");
    const sel = (arr, v) => arr.map((x) => `<option${x === v ? " selected" : ""}>${esc(x)}</option>`).join("");
    const numField = (id, label, val, extra) => `<div><label for="${id}">${esc(label)}</label><input id="${id}" type="number" ${extra || ""} value="${val == null ? "" : val}"></div>`;
    const modal = $("#editModal");
    modal.innerHTML = `<div class="modal-back" id="editBack">
      <div class="modal-card" role="dialog" aria-modal="true" aria-label="İlanı düzenle">
        <div class="modal-head"><b>İlanı Düzenle — ${esc(l.id)}</b>
          <button class="icon-btn" id="editClose" aria-label="Kapat">✕</button></div>
        <div class="form-grid">
          <div class="full"><label for="eTitle">Başlık</label><input id="eTitle" type="text" maxlength="200" value="${esc(l.title)}"></div>
          <div><label for="eCat">Kategori</label><select id="eCat">
            <option value="satilik"${l.category === "satilik" ? " selected" : ""}>Satılık</option>
            <option value="kiralik"${l.category === "kiralik" ? " selected" : ""}>Kiralık</option></select></div>
          ${numField("ePrice", "Fiyat (₺)", l.price, 'min="0"')}
          <div><label for="eCity">Şehir</label><select id="eCity"></select></div>
          <div><label for="eDistrict">İlçe</label><select id="eDistrict"></select></div>
          ${seg === "diger" ? `
            <div><label for="eKind">Tür</label><select id="eKind">${kindOpts}</select></div>
            <div class="full" id="eKindFieldsWrap" style="display:none">
              <label style="margin-bottom:8px">İlan Detayları</label>
              <div class="form-grid" id="eKindFields"></div>
            </div>
          ` : seg === "emlak" ? `
            <div><label for="eKind">Tür</label><select id="eKind">${kindOpts}</select></div>
            ${numField("eM2", "Brüt m²", l.m2, 'min="0"')}
            ${numField("eM2Net", "Net m²", l.m2Net, 'min="0"')}
            <div><label for="eRooms">Oda</label><input id="eRooms" type="text" maxlength="10" value="${esc(l.rooms || "")}"></div>
            ${numField("eBath", "Banyo", l.bath, 'min="0"')}
            ${numField("eAge", "Bina Yaşı", l.age, 'min="0"')}
            ${numField("eFloor", "Kat", l.floor, "")}
            ${numField("eTotalFloors", "Kat Sayısı", l.totalFloors, 'min="0"')}
            ${numField("eDues", "Aidat (₺/ay)", l.dues, 'min="0"')}
            <div><label for="eHeating">Isıtma</label><input id="eHeating" type="text" maxlength="40" value="${esc(l.heating || "")}"></div>
            <div><label for="eKitchen">Mutfak</label><input id="eKitchen" type="text" maxlength="60" value="${esc(l.kitchen || "")}"></div>
            <div><label for="eDeed">Tapu Durumu</label><input id="eDeed" type="text" maxlength="60" value="${esc(l.deed || "")}"></div>
            <div class="full"><label for="eLocality">Mahalle / Site</label><input id="eLocality" type="text" maxlength="120" value="${esc(l.locality || "")}"></div>
            <div><label style="display:flex;gap:8px;align-items:center"><input id="eSwap" type="checkbox" style="width:auto"${l.swap ? " checked" : ""}> Takas</label></div>
            <div><label style="display:flex;gap:8px;align-items:center"><input id="eCredit" type="checkbox" style="width:auto"${l.creditOk ? " checked" : ""}> Krediye uygun</label></div>
            <div class="full" id="eKindFieldsWrap" style="display:none">
              <label style="margin-bottom:8px">İlan Detayları</label>
              <div class="form-grid" id="eKindFields"></div>
            </div>
            <div class="full"><label>Özellikler</label><div class="check-grid" id="eFeats">${Object.keys(C.valuation.features).map((f) => `<label><input type="checkbox" value="${esc(f)}"${(l.features || []).includes(f) ? " checked" : ""}> ${esc(f)}</label>`).join("")}</div></div>
          ` : `
            <div><label for="eBrand">Marka</label><input id="eBrand" type="text" maxlength="30" autocomplete="off" list="eBrandList" value="${esc(l.brand || "")}"><datalist id="eBrandList">${D.brandsOf(l.kind).map((b) => `<option value="${esc(b)}"></option>`).join("")}</datalist></div>
            <div><label for="eModel">Model</label><input id="eModel" type="text" maxlength="40" autocomplete="off" list="eModelList" value="${esc(l.model || "")}"><datalist id="eModelList"></datalist></div>
            ${numField("eYear", "Model Yılı", l.year, 'min="1950"')}
            ${numField("eKm", "Kilometre", l.km, 'min="0"')}
            <div><label for="eFuel">Yakıt</label><select id="eFuel">${sel(C.vehicles.fuels, l.fuel)}</select></div>
            <div><label for="eGear">Vites</label><select id="eGear">${sel(C.vehicles.gears, l.gear)}</select></div>
            <div class="full" id="eKindFieldsWrap" style="display:none">
              <label style="margin-bottom:8px">İlan Detayları</label>
              <div class="form-grid" id="eKindFields"></div>
            </div>
            <div class="full" id="eParts" hidden></div>
          `}
          <div><label for="eSellerName">İlan Sahibi</label><input id="eSellerName" type="text" maxlength="80" value="${esc((l.seller || {}).name || "")}"></div>
          <div><label for="eSellerType">Satıcı Tipi</label><select id="eSellerType">
            <option value="sahibinden"${(l.seller || {}).type !== "ofis" ? " selected" : ""}>Sahibinden</option>
            <option value="ofis"${(l.seller || {}).type === "ofis" ? " selected" : ""}>Ofis / Galeri</option></select></div>
          <div><label for="eLicense">Yetki Belgesi No <small>(emlak ofisi)</small></label><input id="eLicense" type="text" inputmode="numeric" maxlength="12" value="${esc((l.seller || {}).license || "")}"></div>
          <div class="full"><label for="ePhone">İlan Telefonu</label><input id="ePhone" type="tel" maxlength="25" value="${esc((l.phone || {}).display || "")}" placeholder="Boş = site telefonu"></div>
          <div class="full"><label for="eDesc">Açıklama</label><textarea id="eDesc" rows="7" maxlength="4000">${esc(l.desc || "")}</textarea></div>
          <div class="full"><label for="ePhotoFile">Fotoğraflar</label>
            <div id="ePhotos" style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:10px"></div>
            <input id="ePhotoFile" type="file" accept="${photoAccept()}" multiple>
            <div class="notice" id="ePhotoStatus" style="margin-top:8px"></div>
          </div>
          <div class="full edit-actions">
            <button class="btn" id="eSave" type="button">Değişiklikleri Kaydet</button>
            <button class="btn ghost" id="eCancel" type="button">Vazgeç</button>
            <span class="notice" id="eOut"></span>
          </div>
        </div>
      </div></div>`;
    fillCitySelect($("#eCity"), false);
    $("#eCity").value = l.city || $("#eCity").value;
    fillDistrictSelect($("#eDistrict"), $("#eCity").value, false);
    $("#eDistrict").value = l.district || $("#eDistrict").value;
    $("#eCity").addEventListener("change", () => fillDistrictSelect($("#eDistrict"), $("#eCity").value, false));
    if (seg === "vasita") {
      const fillM = () => {
        $("#eModelList").innerHTML = D.modelsOf(D.canonBrand($("#eBrand").value), l.kind).map((m) => `<option value="${esc(m)}"></option>`).join("");
      };
      fillM();
      $("#eBrand").addEventListener("change", fillM);
    }
    function renderPhotos() {
      $("#ePhotos").innerHTML = photos.map((p, i) =>
        `<span style="position:relative;display:inline-block"><img src="${EMLAK.thumbOf(safePhoto(p))}" alt="Fotoğraf ${i + 1}" style="width:110px;height:78px;object-fit:cover;border-radius:8px;border:1px solid var(--border)">
         <button type="button" data-rm="${i}" aria-label="Fotoğrafı kaldır" style="position:absolute;top:-6px;right:-6px;background:var(--over);color:#fff;border:none;border-radius:999px;width:22px;height:22px;line-height:1">✕</button></span>`).join("") ||
        '<small style="color:var(--muted)">Fotoğraf yok — ilan kartında otomatik görsel kullanılır.</small>';
      $$("#ePhotos [data-rm]").forEach((b) => b.addEventListener("click", () => {
        photos.splice(+b.dataset.rm, 1);
        renderPhotos();
        ePhotoStatus();
      }));
    }
    renderPhotos();
    function ePhotoStatus(errors) {
      const el = $("#ePhotoStatus");
      if (!el) return;
      el.innerHTML = `<span>${esc(photoRuleText(photos.length))}</span>` +
        ((errors && errors.length)
          ? `<ul style="margin:8px 0 0 18px;color:var(--over)">${errors.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`
          : "");
    }
    ePhotoStatus();
    $("#ePhotoFile").addEventListener("change", async (e) => {
      const files = Array.from(e.target.files || []);
      e.target.value = "";
      const el = $("#ePhotoStatus");
      if (el) el.textContent = "Fotoğraflar işleniyor…";
      const errors = await addPhotoFiles(files, photos, renderPhotos);
      renderPhotos();
      ePhotoStatus(errors);
    });
    // Türe özel alanlar (ada/parsel/imar, kat/ısıtma, renk/kasa…) mevcut
    // değerleriyle çizilir; tür değişince yeniden çizilir.
    function eSyncKindFields() {
      const wrap = $("#eKindFieldsWrap");
      if (!wrap) return;
      const kindEl = $("#eKind");
      const kind = kindEl ? kindEl.value : l.kind;
      const defs = renderKindFields($("#eKindFields"), kind, kind === l.kind ? (l.details || {}) : {});
      wrap.style.display = defs.length ? "" : "none";
      renderParts($("#eParts"), kind, kind === l.kind ? l.parts : null, "ep_");
      applyEidsLock();
    }
    // EİDS'den doğrulanan alanlar (l.eidsLock) değiştirilemez: alan pasifleşir, altına not düşer.
    // Pasif alanın değeri yine okunur; kayıtta aynı değer gider (sunucu da ayrıca korur).
    function applyEidsLock() {
      const LOCK_ID = { city: "eCity", district: "eDistrict", locality: "eLocality", brand: "eBrand", model: "eModel", year: "eYear" };
      (Array.isArray(l.eidsLock) ? l.eidsLock : []).forEach((k) => {
        const key = String(k);
        const id = key.indexOf("details.") === 0 ? "kf_" + key.slice(8).replace(/[^\w]/g, "") : LOCK_ID[key];
        const el = id ? modal.querySelector("#" + id) : null;
        if (!el || el.dataset.eidsLocked) return;
        el.disabled = true;
        el.dataset.eidsLocked = "1";
        el.insertAdjacentHTML("afterend", `<small class="lock-note">${EMLAK.icon("shield")} EİDS'den doğrulandı, değiştirilemez</small>`);
      });
    }
    eSyncKindFields();
    applyEidsLock();
    if ($("#eKind")) $("#eKind").addEventListener("change", eSyncKindFields);

    const close = () => { modal.innerHTML = ""; };
    $("#editClose").addEventListener("click", close);
    $("#eCancel").addEventListener("click", close);
    $("#editBack").addEventListener("click", (e) => { if (e.target.id === "editBack") close(); });
    $("#eSave").addEventListener("click", async () => {
      const val = (id) => { const el = $("#" + id); return el ? el.value.trim() : ""; };
      const numv = (id) => { const v = val(id); return v === "" ? null : +v; };
      const patch = {
        title: val("eTitle"), category: $("#eCat").value,
        price: +val("ePrice") || 0, city: $("#eCity").value, district: $("#eDistrict").value,
        desc: val("eDesc"), photos: photos.slice(), thumbs: D.thumbs.of(photos),
        seller: { name: val("eSellerName") || "Sahibinden", type: $("#eSellerType").value,
          license: $("#eSellerType").value === "ofis" ? val("eLicense").replace(/\D/g, "") || undefined : undefined },
        phone: val("ePhone") ? normPhone(val("ePhone")) : null,
      };
      if (val("ePhone") && !patch.phone) { $("#eOut").innerHTML = '<span style="color:var(--over)">Telefon numarası geçersiz.</span>'; return; }
      clearFieldErrors(modal);
      for (const [id, key] of [["ePrice", "price"], ["eM2", "m2"], ["eM2Net", "m2"], ["eAge", "age"], ["eKm", "km"]]) {
        const el = $("#" + id), msg = el ? rangeError(key, val(id)) : "";
        if (msg) {
          showFieldError(el, msg);
          el.scrollIntoView({ block: "center" }); try { el.focus({ preventScroll: true }); } catch (e) { /* odak yok */ }
          $("#eOut").innerHTML = `<span style="color:var(--over)">${esc(msg)}</span>`;
          return;
        }
      }
      if (seg === "diger") {
        const kind = $("#eKind").value;
        Object.assign(patch, {
          kind, kindLabel: (D.kinds.find((k) => k.kind === kind) || {}).label || kind,
          details: collectKindFields($("#eKindFields")),
        });
      } else if (seg === "emlak") {
        const kind = $("#eKind").value;
        Object.assign(patch, {
          kind, kindLabel: (D.kinds.find((k) => k.kind === kind) || {}).label || kind,
          m2: numv("eM2"), m2Net: numv("eM2Net"), rooms: val("eRooms") || null,
          bath: numv("eBath"), age: numv("eAge"), floor: numv("eFloor"),
          totalFloors: numv("eTotalFloors"), dues: numv("eDues"),
          heating: val("eHeating") || null, kitchen: val("eKitchen") || undefined,
          deed: val("eDeed") || undefined, locality: val("eLocality") || undefined,
          swap: $("#eSwap").checked, creditOk: $("#eCredit").checked,
          features: $$("#eFeats input:checked").map((i) => i.value),
          details: collectKindFields($("#eKindFields")),
        });
      } else {
        Object.assign(patch, {
          brand: $("#eBrand").value.trim() || l.brand, model: $("#eModel").value.trim() || l.model,
          year: numv("eYear"), km: numv("eKm"),
          fuel: $("#eFuel").value, gear: $("#eGear").value,
          details: collectKindFields($("#eKindFields")),
          parts: collectParts($("#eParts")),            // boş nesne = beyan kaldırıldı
        });
      }
      const btn = $("#eSave");
      btn.disabled = true; btn.textContent = "Kaydediliyor…";
      try {
        const r = await save(patch);
        if (r && r.error) {
          $("#eOut").innerHTML = `<span style="color:var(--over)">${esc(r.error)}</span>`;
          btn.disabled = false; btn.textContent = "Değişiklikleri Kaydet";
          return;
        }
        if (r && r.photoWarning) UI.notice(r.photoWarning, "error");
        close(); // kaydeden taraf (panel / hesabım) listeyi kendisi tazeler
      } catch (e) {
        const out = $("#eOut"); // pencere kapandıysa uyarı yazacak yer kalmaz
        if (out) out.innerHTML = '<span style="color:var(--over)">Kaydedilemedi.</span>';
        btn.disabled = false; btn.textContent = "Değişiklikleri Kaydet";
      }
    });
  }

  // Satılık arsa/arazide ilanın KENDİ birim fiyatı (fiyat ÷ yüz ölçümü). Piyasa verisi değildir; sunucuda aynı kural: unitPrice().
  function unitPrice(l) {
    return l && l.segment === "emlak" && l.category === "satilik" && LAND.indexOf(l.kind) >= 0 && l.price > 0 && l.m2 > 0 ? Math.round(l.price / l.m2) : 0;
  }

  // ── İlan kartı ──────────────────────────────────────────────────────────
  function cardHTML(l) {
    const b = AI.priceBadge(l);
    const isFav = favs().includes(l.id);
    const meta = [];
    if (l.segment === "vasita") {
      meta.push(l.year, fmt(l.km) + " km", l.fuel, l.gear);
    } else {
      if (l.segment === "diger") {
        meta.push(l.kindLabel || "");                 // "Diğer": m²/oda yok
      } else {
        if (l.rooms) meta.push(l.rooms);
        if (l.m2) meta.push(fmt(l.m2) + " m²");
        if (unitPrice(l)) meta.push(fmt(unitPrice(l)) + " ₺/m²");
        if (l.age != null && LAND.indexOf(l.kind) < 0) meta.push(l.age === 0 ? "Sıfır" : l.age + " yaş");
      }
    }
    return `<article class="card reveal">
      <div class="thumb">${thumbHTML(l)}
        ${l.featured ? `<span class="badge badge-feat">${C.featured.label}</span>` : ""}
        ${b ? `<span class="badge ${b.cls}" ${l.featured ? 'style="top:40px"' : ""}>${b.label}${b.pct ? " (%" + b.pct + ")" : ""}</span>` : ""}
        <span class="badge badge-cat">${l.category === "satilik" ? "Satılık" : "Kiralık"}</span>
        <button class="fav-btn" data-fav="${esc(l.id)}" aria-label="Favorilere ekle" aria-pressed="${isFav}" style="z-index:3">${EMLAK.icon("heart", isFav ? "on" : "")}</button>
      </div>
      <div class="body">
        <div class="price">${fmtPrice(l)}${l.eidsVerified === true ? ` <span class="eids-mark" role="img" title="${esc(EIDS_BADGE_TEXT)}" aria-label="${esc(EIDS_BADGE_TEXT)}">${EMLAK.icon("shield")}</span>` : ""}</div>
        <h3>${esc(l.title)}</h3>
        <div class="meta">${meta.map(esc).join(" · ")}</div>
        <div class="loc">${EMLAK.icon("pin")} ${esc(l.city)} / ${esc(l.district)}</div>
      </div>
      <a class="overlay" href="ilan.html?id=${encodeURIComponent(l.id)}" aria-label="${esc(l.title)}"></a>
    </article>`;
  }
  function bindFavButtons(root) {
    $$("[data-fav]", root).forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.preventDefault(); e.stopPropagation();
        const on = toggleFav(btn.dataset.fav);
        btn.innerHTML = EMLAK.icon("heart", on ? "on" : "");
        btn.setAttribute("aria-pressed", on);
        if (document.body.dataset.page === "favoriler") EMLAK.app.pages.favoriler(); // sayfa-favoriler.js
      });
    });
  }
  function renderCards(el, list, emptyMsg) {
    if (!list.length) {
      el.innerHTML = `<div class="empty" style="grid-column:1/-1"><p class="empty-ic">${EMLAK.icon("search")}</p><p>${esc(emptyMsg || "Bu kriterlere uygun ilan bulunamadı.")}</p></div>`;
      return;
    }
    el.innerHTML = list.map(cardHTML).join("");
    bindFavButtons(el);
    observeReveals(el);
  }

  // Tanıtım sayfaları (emlak-ofisleri, ucretsiz-ilan-ver): yayın kilidi kapalıyken ilanın taslak olarak kaydedileceği AÇIKÇA söylenir
  // (config.launch.notice, tek kaynak). Sayfa metni statiktir ve kilitten bağımsız doğrudur; bu yalnız tek notu gösterir.
  async function lockNote(sel) {
    if (!D.hasServer()) return;
    const st = await siteStatus();
    const box = $(sel);
    if (box && st && st.publishEnabled === false && C.launch && C.launch.notice) {
      box.innerHTML = EMLAK.icon("info") + " " + esc(C.launch.notice);
      box.hidden = false;
    }
  }

  // ── Ortak başlık/menü/tema/FAB ─────────────────────────────────────────
  // Yayın kilidi açıkken: emlakçı/galerici üye çağrısı bandı + ilan-ver uyarısı (sunucu durumuna göre)
  async function initLaunchBar() {
    const L = C.launch;
    if (!L || L.enabled === false || !D.hasServer()) return;
    const page = document.body.dataset.page;
    if (["admin", "hesap", "eids-callback", "ihale", "ihale-yonetim"].indexOf(page) >= 0) return;
    const st = await siteStatus();
    if (st && st.publishEnabled === true) {
      // Yayın açıkken ana sayfa karşılama paneli "yayına hazırla" diline döner (statik metin kilitli durumu anlatır)
      const hw = $("#hwTitle");
      if (hw) { hw.textContent = "İlanını dakikalar içinde yayına hazırla"; $("#hwText").textContent = "Fotoğrafları yükle, bilgileri yaz ya da söyle. Yapay zekâ metni ve fotoğrafları düzenleyip ilanı hazırlar. Ücretsiz."; $("#hwBtn").textContent = "+ Ücretsiz ilan ver"; }
    }
    if (!st || st.publishEnabled !== false) return;
    const u = A.user();
    if (page === "ilan-ver") {
      const head = document.querySelector("main .page-head, main .container");
      if (head && !$("#launchNotice")) head.insertAdjacentHTML("afterend", `<div class="container"><div class="notice launch-notice" id="launchNotice">${EMLAK.icon("info")} ${esc(L.notice)}</div></div>`);
    }
    try { if (localStorage.getItem("emlakai.launchBarClosed") === "1") return; } catch (e) { /* depolama kapalı */ }
    if ($("#launchBar")) return;
    const bar = document.createElement("div");
    bar.className = "launch-bar"; bar.id = "launchBar"; bar.setAttribute("role", "note");
    bar.innerHTML = `<span>${EMLAK.icon("info")} ${esc(u ? (L.textMember || L.text) : L.text)}</span>
      <span class="lb-act">${u ? "" : '<a class="btn sm" href="giris.html?kayit=1">Üye ol</a>'}<a href="eids.html">Emlakçılar için rehber →</a>
      <button type="button" class="lb-x" aria-label="Kapat">✕</button></span>`;
    const hdr = document.querySelector(".site-header");
    if (hdr) hdr.insertAdjacentElement("afterend", bar); else document.body.prepend(bar);
    bar.querySelector(".lb-x").addEventListener("click", () => { bar.remove(); try { localStorage.setItem("emlakai.launchBarClosed", "1"); } catch (e) { /* depolama kapalı */ } });
  }

  function initChrome() {
    const t = $("#themeToggle");
    if (t) {
      t.setAttribute("aria-label", "Tema değiştir");
      t.addEventListener("click", () => {
        const now = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
        localStorage.setItem(themeKey, now);
        applyTheme(now);
      });
    }
    const m = $("#menuToggle");
    if (m) {
      m.setAttribute("aria-label", "Menü");
      m.setAttribute("aria-expanded", "false");
      m.setAttribute("aria-controls", "mainNav");
      m.addEventListener("click", () => {
        const open = $("#mainNav").classList.toggle("open");
        m.setAttribute("aria-expanded", open);
      });
    }
    injectAuthLink();
    injectTabBar();
    updateFavCount();
    favPriceAlert();
    // İletişim enjeksiyonu
    // Telefon/adres tanımlı değilse bu alanlar HTML'de gizli kalır (config.company.phone/address boş)
    const ph = C.company.phone;
    $$("[data-c-tel]").forEach((a) => { if (ph) { a.href = "tel:" + ph.intl; a.textContent = ph.display; a.hidden = false; } });
    $$("[data-c-need]").forEach((el) => { el.hidden = !C.company[el.dataset.cNeed]; });
    $$("[data-c-mail]").forEach((a) => { a.href = "mailto:" + C.company.email; a.textContent = C.company.email; });
    $$("[data-c-addr]").forEach((el) => { el.textContent = C.company.address; });
    $$("[data-c-title]").forEach((el) => { el.textContent = C.company.title; });
    injectSocial();
    injectSiteJsonLd();
    observeReveals(document);
  }

  // Alt bilgide sosyal profil bağlantıları: config.company.social DOLUYSA ikonlu bağlantılar (EMLAK.socialLinks: yalnız https + platformun
  // kendi alan adı + profil yolu). Boşken hiçbir şey çizilmez. Sayfalara elle eklenmez; alt bilgisi olmayan sayfada (404, yönetim) çıkmaz.
  function injectSocial() {
    const host = $(".site-footer .footer-links");
    if (!host || $(".footer-social")) return;
    const links = EMLAK.socialLinks();
    if (!links.length) return;
    const box = document.createElement("div");
    box.className = "footer-social"; box.setAttribute("role", "group"); box.setAttribute("aria-label", C.brand.name + " sosyal medya hesapları");
    box.innerHTML = links.map((x) => {
      const name = `${C.brand.name} ${x.label} hesabı (yeni sekmede açılır)`;
      return `<a class="soc-link" href="${esc(x.url)}" target="_blank" rel="me noopener" data-social="${esc(x.key)}" aria-label="${esc(name)}" title="${esc(x.label)}">${EMLAK.icon(x.icon)}</a>`;
    }).join("");
    host.insertAdjacentElement("afterend", box);
  }

  // ── SEO: JSON-LD yapılandırılmış veri (config'ten üretilir) ─────────────
  // "<" kaçırılır: içerik ileride innerHTML/SSR'a taşınsa bile </script>
  // kırılması yaşanmaz (savunma derinliği).
  const jsonLdStr = (obj) => JSON.stringify(obj).replace(/</g, "\\u003c").replace(/[\u2028\u2029]/g, (m) => (m === "\u2028" ? "\\u2028" : "\\u2029"));
  // Sunucu ön işlemede JSON-LD basıldıysa (data-sld) istemci aynısını eklemez
  // Sayfanın asıl içeriğini (ilan, liste, mağaza, ana sayfa akışı) sunucu bastı mı?
  const SERVER_CONTENT = { index: "#homeFeed a[href*='ilan.html?id=']", ilanlar: "#grid a[href*='ilan.html?id=']", ilan: "#detailRoot .detail-title", magaza: "#shopGrid .card" };
  const hasServerContent = (page) => !!(SERVER_CONTENT[page] && hasServerLd() && document.querySelector(SERVER_CONTENT[page]));
  const hasServerLd = () => !!document.querySelector('script[type="application/ld+json"][data-sld]');
  function addJsonLd(obj) {
    const s = document.createElement("script");
    s.type = "application/ld+json";
    s.textContent = jsonLdStr(obj);
    document.head.appendChild(s);
  }
  // OG meta güncelle/oluştur (ilan detayında paylaşım kartları için)
  function setMetaProp(prop, content) {
    let el = document.querySelector(`meta[property="${prop}"]`);
    if (!el) { el = document.createElement("meta"); el.setAttribute("property", prop); document.head.appendChild(el); }
    el.setAttribute("content", content);
  }
  // Üyelik bağlantısı: giriş yapılmışsa "Hesabım", değilse "Giriş Yap".
  // Tüm sayfalara tek yerden enjekte edilir (sayfalara elle eklenmez).
  // FAVORİ FİYAT ALARMI: favorideki ilanın fiyatı son ziyaretten beri düştüyse
  // bir kez bildirilir. Fiyat anlık görüntüsü localStorage'da (emlakai.favPrices).
  function favPriceAlert() {
    let snap = {};
    try { snap = JSON.parse(localStorage.getItem("emlakai.favPrices") || "{}") || {}; } catch (e) { snap = {}; }
    const ids = favs();
    const drops = [];
    const next = {};
    ids.forEach((id) => {
      const l = D.byId(id);
      if (!l || !l.price) { if (snap[id]) next[id] = snap[id]; return; }
      if (snap[id] && l.price < snap[id]) drops.push({ l, old: snap[id] });
      next[id] = l.price;
    });
    try { localStorage.setItem("emlakai.favPrices", JSON.stringify(next)); } catch (e) { return; }
    if (!drops.length || document.body.dataset.page === "admin") return;
    const t = document.createElement("div");
    t.className = "toast";
    t.setAttribute("role", "status");
    const d = drops[0];
    t.innerHTML = `${EMLAK.icon("bell")} <b>Favorinizin fiyatı düştü:</b> <a href="ilan.html?id=${encodeURIComponent(d.l.id)}">${esc(d.l.title)}</a> — ` +
      `<s>${fmt(d.old)} ₺</s> → <b>${fmt(d.l.price)} ₺</b>` + (drops.length > 1 ? ` <a href="favoriler.html">(+${drops.length - 1} ilan)</a>` : "") +
      ` <button type="button" aria-label="Kapat">✕</button>`;
    document.body.appendChild(t);
    $("button", t).addEventListener("click", () => t.remove());
    setTimeout(() => t.remove(), 12000);
  }

  function injectAuthLink() {
    const nav = $("#mainNav");
    if (!nav || $("#authLink")) return;
    const u = A.user();
    const a = document.createElement("a");
    a.id = "authLink";
    a.href = u ? "hesap.html" : "giris.html";
    a.innerHTML = u ? EMLAK.icon("user") + " " + esc((u.name || "Hesabım").split(" ")[0]) : "Giriş Yap";
    // Okunmamış mesaj rozeti (sahibinden "Mesajlarım" sayacı karşılığı)
    if (u && A.unread > 0) {
      a.href = "hesap.html#mesajlar";
      a.insertAdjacentHTML("beforeend", ` <span class="nav-badge" aria-label="${A.unread} okunmamış mesaj">${A.unread}</span>`);
    }
    if (document.body.dataset.page === (u ? "hesap" : "giris")) a.classList.add("active");
    const cta = nav.querySelector("a.cta");
    nav.insertBefore(a, cta || null);
    if (u) {
      // Üst çubukta ✉ Mesajlar (okunmamış rozetli) + hesap menüsü (ilan sahibine giden site içi mesajlar buraya düşer)
      const mi = document.createElement("a");
      mi.id = "msgLink"; mi.href = "hesap.html#mesajlar"; mi.title = "Mesajlarım"; mi.setAttribute("aria-label", "Mesajlarım");
      mi.innerHTML = EMLAK.icon("mail") + '<span class="nav-lbl">Mesajlarım</span>' + (A.unread > 0 ? ` <span class="nav-badge">${A.unread}</span>` : "");
      nav.insertBefore(mi, a);
      const menu = document.createElement("div");
      menu.className = "user-menu"; menu.id = "userMenu"; menu.hidden = true;
      menu.innerHTML = `<div class="um-head">${esc(u.name || "")}</div>
        <a href="hesap.html">Hesabım</a><a href="hesap.html">İlanlarım</a>
        <a href="hesap.html#mesajlar">Mesajlarım${A.unread > 0 ? ` <span class="nav-badge">${A.unread}</span>` : ""}</a>
        <a href="favoriler.html">Favorilerim</a><a href="ihale-olustur.html">İlanımı ihaleye çıkar</a>
        <a href="hesap.html#profil">Profil ve gizlilik</a>
        <button type="button" id="umLogout">Çıkış yap</button>`;
      document.body.appendChild(menu);
      a.addEventListener("click", (ev) => {
        if (window.innerWidth <= 860) return;           // mobilde doğrudan hesap sayfası
        ev.preventDefault();
        const r = a.getBoundingClientRect();
        menu.style.top = Math.round(r.bottom + 8 + window.scrollY) + "px";
        menu.style.right = Math.max(8, Math.round(document.documentElement.clientWidth - r.right)) + "px";
        menu.hidden = !menu.hidden;
      });
      document.addEventListener("click", (ev) => { if (!menu.hidden && !menu.contains(ev.target) && ev.target !== a && !a.contains(ev.target)) menu.hidden = true; });
      document.getElementById("umLogout").addEventListener("click", () => { A.logout(); location.href = "index.html"; });
    }
    // Yönetici yetkili üyeye panel kısayolu (diğer ziyaretçilere görünmez)
    if (u && u.role === "admin" && !$("#adminLink")) {
      const ad = document.createElement("a");
      ad.id = "adminLink";
      ad.href = "admin.html";
      ad.innerHTML = EMLAK.icon("shield") + " Yönetim";
      if (document.body.dataset.page === "admin") ad.classList.add("active");
      nav.insertBefore(ad, a);
    }
  }

  // TELEFON ALT SEKME ÇUBUĞU (≤ 760 px; görünürlük CSS'ten): Ana Sayfa · Ara · İlan Ver · Favoriler · Hesabım.
  // Oturum bağlantısı gibi TEK yerden enjekte edilir (sayfalara elle yazılmaz). Yönetim sayfalarında ve
  // ilan-ver'de (stüdyo sohbeti ilk ekrana sığsın) YOKTUR. Hamburger menü kalan bağlantılar için durur.
  const NO_TABBAR = ["admin", "ihale-yonetim", "ilan-ver"];
  function injectTabBar() {
    const page = document.body.dataset.page;
    if ($("#tabBar") || NO_TABBAR.indexOf(page) >= 0) return;
    const u = A.user();
    const unread = u && A.unread > 0 ? A.unread : 0;
    const tabs = [
      { href: "index.html", icon: "home", text: "Ana Sayfa", on: page === "index" },
      { href: "ilanlar.html", icon: "search", text: "Ara", on: page === "ilanlar" },
      { href: "ilan-ver.html", icon: "plus", text: "İlan Ver", cls: "tb-cta" },
      { href: "favoriler.html", icon: "heart", text: "Favoriler", on: page === "favoriler",
        extra: '<span class="fav-count" id="tabFavCount"></span>' },
      { href: u ? (unread ? "hesap.html#mesajlar" : "hesap.html") : "giris.html", icon: "user", text: "Hesabım", on: page === (u ? "hesap" : "giris"),
        extra: unread ? `<span class="nav-badge" aria-label="${unread} okunmamış mesaj">${unread}</span>` : "" },
    ];
    const nav = document.createElement("nav");
    nav.className = "tabbar"; nav.id = "tabBar"; nav.setAttribute("aria-label", "Alt menü");
    nav.innerHTML = tabs.map((t) => `<a href="${t.href}"${t.cls ? ` class="${t.cls}"` : ""}${t.on ? ' aria-current="page"' : ""}>` +
      `<span class="tb-ic">${EMLAK.icon(t.icon)}${t.extra || ""}</span><span class="tb-txt">${t.text}</span></a>`).join("");
    document.body.appendChild(nav);
    document.body.classList.add("has-tabbar");
    // Çubuk ekranın en altına oturur: çentikli telefonlarda güvenli alan payı (env(safe-area-inset-*)) ancak
    // viewport-fit=cover ile sıfırdan farklı gelir; yatay kenar payını style.css gövdeye verir.
    const vp = document.querySelector('meta[name="viewport"]');
    if (vp && !/viewport-fit/.test(vp.content)) vp.content += ", viewport-fit=cover";
  }

  function injectSiteJsonLd() {
    // Sunucu (AEO için) kurum + WebSite şemasını zaten STATİK basıyor; iki kez
    // eklenmesin. Statik yayında (Pages) sunucu yok → istemci enjekte eder.
    if (hasServerLd()) return;
    const url = C.seo.siteUrl;
    addJsonLd({
      "@context": "https://schema.org", "@type": "Organization",
      name: C.brand.name, legalName: C.company.legalName || C.company.title, url,
      logo: url + C.seo.ogImage, email: C.company.email,
      ...(C.company.phone ? { telephone: C.company.phone.intl } : {}),
      ...(C.company.address ? { address: { "@type": "PostalAddress", streetAddress: C.company.address, addressCountry: "TR" } } : {}),
      sameAs: [...new Set((C.seo.sameAs || []).concat(EMLAK.socialLinks().map((x) => x.url)))],
    });
    addJsonLd({
      "@context": "https://schema.org", "@type": "WebSite",
      name: C.brand.name, url, inLanguage: "tr",
      description: C.brand.tagline,
      potentialAction: {
        "@type": "SearchAction",
        target: { "@type": "EntryPoint", urlTemplate: url + "/ilanlar.html?q={search_term_string}" },
        "query-input": "required name=search_term_string",
      },
    });
  }
  function observeReveals(root) {
    // Gözlemci desteklenmiyorsa animasyonu atla, içeriği doğrudan göster
    if (typeof IntersectionObserver !== "function") {
      $$(".reveal:not(.in)", root).forEach((el) => el.classList.add("in"));
      return;
    }
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } }), { threshold: 0.08 });
    const els = $$(".reveal:not(.in)", root);
    els.forEach((el) => io.observe(el));
    // Güvenlik ağı: animasyon herhangi bir nedenle tetiklenmezse (hızlı kaydırma,
    // gözlemci desteklenmiyor, sekme arka planda) içerik gizli KALMASIN.
    setTimeout(() => els.forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.top < innerHeight * 1.5) el.classList.add("in");
    }), 1200);
  }

  // ── Trend grafiği (SVG sparkline) ───────────────────────────────────────
  function sparkline(el, pts, label, note) {
    if (!pts || !el) return;
    const w = 560, h = 130, pad = 8;
    const min = Math.min(...pts), max = Math.max(...pts);
    const x = (i) => pad + (i * (w - 2 * pad)) / (pts.length - 1);
    const y = (v) => h - pad - ((v - min) / (max - min || 1)) * (h - 2 * pad - 18);
    const path = pts.map((v, i) => (i ? "L" : "M") + x(i).toFixed(1) + " " + y(v).toFixed(1)).join(" ");
    el.innerHTML = `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
      <path d="${path} L ${x(pts.length - 1)} ${h} L ${x(0)} ${h} Z" fill="color-mix(in srgb, var(--primary) 15%, transparent)"/>
      <path d="${path}" fill="none" stroke="var(--primary)" stroke-width="2.5" stroke-linecap="round"/>
      <circle cx="${x(pts.length - 1)}" cy="${y(pts[pts.length - 1])}" r="4" fill="var(--primary)"/>
      <text x="${pad}" y="${h - 2}" font-size="11" fill="var(--muted)" font-family="system-ui">${esc(label || "")} — ${esc(note || "son 12 ay ₺/m²")}: ${fmt(pts[0])} → ${fmt(pts[pts.length - 1])}</text>
    </svg>`;
  }

  // ── Select doldurucular ─────────────────────────────────────────────────
  function fillCitySelect(sel, withAll) {
    sel.innerHTML = (withAll ? '<option value="">Tüm Şehirler</option>' : "") +
      D.cities.map((c) => `<option>${esc(c)}</option>`).join("");
  }
  function fillDistrictSelect(sel, city, withAll) {
    const ds = city ? D.districtsOf(city) : [];
    sel.innerHTML = (withAll ? '<option value="">Tüm İlçeler</option>' : '<option value="">İlçe seçin</option>') +
      ds.map((d) => `<option>${esc(d)}</option>`).join("");
  }

  // ── Ziyaret kaynağı (çerezsiz; ayrıntı docs/uyelik-yonetim.md "BÜYÜME") ─────────────────────────────
  // Paylaşım bağlantısındaki `?k=<kod>` sunucuda sayfa açılışıyla sayılır; burada yalnız (1) adres çubuğundan silinir
  // (kopyalanan adres temiz kalsın), (2) sekmenin kaynağı sessionStorage `emlakai.src`'ye yazılır — kayıt olurken günlük
  // TOPLAMA eklensin diye (üyeye yazılmaz). Kaynak: k kodu ("k:wa") ya da ilk dış yönlendiren kovası ("google"); kayıt yoksa boş.
  function captureSource() {
    let src = "";
    try {
      const sp = new URLSearchParams(location.search), k = sp.get("k");
      if (k !== null) {
        if (C.sources.codeRe.test(k)) src = "k:" + k;
        sp.delete("k");
        const qs = sp.toString();
        history.replaceState(history.state, "", location.pathname + (qs ? "?" + qs : "") + location.hash);
      }
      if (!src && !sessionStorage.getItem("emlakai.src")) {
        const b = EMLAK.sourceBucket(document.referrer, [location.hostname]);
        if (b !== "ic") src = b;
      }
      if (src) sessionStorage.setItem("emlakai.src", src);
    } catch (e) { /* depolama ya da history kapalı */ }
  }
  function sourceOfTab() { try { return sessionStorage.getItem("emlakai.src") || ""; } catch (e) { return ""; } }

  // ═════════════════════════ SAYFALAR ═════════════════════════
  // Sayfa kodu ayrı dosyalardadır (assets/sayfa-*.js; her HTML çekirdek + kendi sayfa dosyasını yükler).
  // Sayfa dosyaları ortak yardımcılara YALNIZ bu ad alanı üzerinden erişir (yeni global AÇMA) ve
  // kendini EMLAK.app.pages[<body data-page>] olarak kaydeder. Birden çok sayfanın kullandığı kod
  // çekirdekte kalır; bir sayfa dosyası yeni bir çekirdek yardımcısına ihtiyaç duyarsa buraya ekle.
  EMLAK.app = {
    clearFieldErrors, showFieldError, rangeError, promoBoxHTML, vitrinPayUrl, vitrinPaid, unitPrice, renderParts, collectParts, partsHTML,
    C, D, AI, A, $, $$, fmt, priceSuffix, fmtPrice, MD, favs, toggleFav, adminTokKey, adminLogoutKey, adminToken,
    recentIds, pushRecent, bumpViews, safePhoto, thumbHTML, esc, UI, safeJson, userPost, EIDS_BADGE_TEXT, fmtDay,
    eidsStateInfo, eidsStateHTML, eidsStart, siteStatus, listingState, stateChipHTML, journeySteps, journeyHTML, journeySummary,
    createOtp, ownerNoteText, openOwnerNote, openVitrin, ilanDraft, normPhone, LAND, floorPosOf, renderKindFields, collectKindFields,
    fillKindSelect, UPC, UP_MAX, UP_TYPES, UP_LABEL, UP_MAX_MB, photoAccept, photoRuleText, addPhotoFiles, stampPhoto,
    openConfirmModal, openListingEditor, renderCards, jsonLdStr, hasServerLd, hasServerContent, setMetaProp, observeReveals, sparkline,
    fillCitySelect, fillDistrictSelect, sourceOfTab, lockNote,
    pages: {},
  };

  // ── Başlat ──────────────────────────────────────────────────────────────
  document.addEventListener("DOMContentLoaded", async () => {
    captureSource();
    await D.init(); // sunucu API'si varsa ilanları oradan yükle
    // Oturum sunucuda hâlâ geçerli mi? (süre dolumu / askıya alınma)
    if (D.hasServer() && A.token()) await A.refresh();
    initChrome();
    const page = document.body.dataset.page;
    // SUNUCUNUN BASTIĞI İÇERİK SİLİNMEZ (23 Ara 2026): ilan verisi alınamadıysa (Google robots.txt yüzünden /api/'ye gidemiyordu;
    // yavaş telefon bağlantısı) sayfa kodu "İlan bulunamadı" basıp noindex ekliyordu. Uzun süreyle bir kez daha dene, olmazsa içerik kalsın.
    if (!D.hasServer() && hasServerContent(page)) {
      await D.init(15000);
      if (!D.hasServer()) { observeReveals(); return; }
    }
    initLaunchBar();
    const routes = EMLAK.app.pages; // sayfa dosyaları (assets/sayfa-*.js) yüklenirken kendini buraya kaydeder
    if (routes[page]) routes[page]();
  });
})();
