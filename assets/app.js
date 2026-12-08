/**
 * İlan AI — arayüz mantığı
 * Sayfa yönlendirmesi <body data-page="..."> özniteliğiyle yapılır.
 */
(function () {
  "use strict";
  const C = EMLAK.config, D = EMLAK.data, AI = EMLAK.ai, A = EMLAK.auth;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const fmt = AI.fmtNum;
  const priceSuffix = (l) => (l.category === "kiralik" ? (l.segment === "vasita" ? "/gün" : "/ay") : "");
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
    const el = $("#favCount");
    if (!el) return;
    const n = favs().length;
    el.textContent = n;
    el.style.display = n ? "grid" : "none";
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
      return `<img src="${p}" alt="${esc(l.title)}" loading="lazy">`;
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
    ` · fotoğraflar otomatik küçültülür (yaklaşık ${UPC.targetKB || 320} KB)`;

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

  // Fotoğrafı küçültüp base64'e çevirir; çözülemezse null döner (çağıran uyarır).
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
        let q = UPC.quality || 0.82;
        out = cv.toDataURL(mime, q);
        while (dataUrlKB(out) > targetKB && q > minQ) {
          q = Math.max(minQ, q - 0.1);
          out = cv.toDataURL(mime, q);
        }
        if (dataUrlKB(out) <= targetKB || width <= 900) break;
        width = Math.round(width * 0.8); // hâlâ büyükse çözünürlüğü düşür
      }
      if (src.close) src.close(); // ImageBitmap belleğini bırak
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
            <div><label for="eBrand">Marka</label><select id="eBrand">${sel(D.brands, l.brand)}</select></div>
            <div><label for="eModel">Model</label><select id="eModel"></select></div>
            ${numField("eYear", "Model Yılı", l.year, 'min="1950"')}
            ${numField("eKm", "Kilometre", l.km, 'min="0"')}
            <div><label for="eFuel">Yakıt</label><select id="eFuel">${sel(C.vehicles.fuels, l.fuel)}</select></div>
            <div><label for="eGear">Vites</label><select id="eGear">${sel(C.vehicles.gears, l.gear)}</select></div>
            <div class="full" id="eKindFieldsWrap" style="display:none">
              <label style="margin-bottom:8px">İlan Detayları</label>
              <div class="form-grid" id="eKindFields"></div>
            </div>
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
          <div class="full" style="display:flex;gap:10px;flex-wrap:wrap">
            <button class="btn" id="eSave" type="button">Değişiklikleri Kaydet</button>
            <button class="btn ghost" id="eCancel" type="button">Vazgeç</button>
            <span class="notice" id="eOut" style="flex:1"></span>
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
        $("#eModel").innerHTML = D.modelsOf($("#eBrand").value).map((m) => `<option${m === l.model ? " selected" : ""}>${esc(m)}</option>`).join("");
      };
      fillM();
      $("#eBrand").addEventListener("change", fillM);
    }
    function renderPhotos() {
      $("#ePhotos").innerHTML = photos.map((p, i) =>
        `<span style="position:relative;display:inline-block"><img src="${safePhoto(p)}" alt="Fotoğraf ${i + 1}" style="width:110px;height:78px;object-fit:cover;border-radius:8px;border:1px solid var(--border)">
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
        desc: val("eDesc"), photos: photos.slice(),
        seller: { name: val("eSellerName") || "Sahibinden", type: $("#eSellerType").value,
          license: $("#eSellerType").value === "ofis" ? val("eLicense").replace(/\D/g, "") || undefined : undefined },
        phone: val("ePhone") ? normPhone(val("ePhone")) : null,
      };
      if (val("ePhone") && !patch.phone) { $("#eOut").innerHTML = '<span style="color:var(--over)">Telefon numarası geçersiz.</span>'; return; }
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
          brand: $("#eBrand").value, model: $("#eModel").value,
          year: numv("eYear"), km: numv("eKm"),
          fuel: $("#eFuel").value, gear: $("#eGear").value,
          details: collectKindFields($("#eKindFields")),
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
        if (r && r.photoWarning) alert(r.photoWarning);
        close(); // kaydeden taraf (panel / hesabım) listeyi kendisi tazeler
      } catch (e) {
        const out = $("#eOut"); // pencere kapandıysa uyarı yazacak yer kalmaz
        if (out) out.innerHTML = '<span style="color:var(--over)">Kaydedilemedi.</span>';
        btn.disabled = false; btn.textContent = "Değişiklikleri Kaydet";
      }
    });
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
        if (document.body.dataset.page === "favoriler") pageFavoriler();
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

  // ── Ortak başlık/menü/tema/FAB ─────────────────────────────────────────
  // Yayın kilidi açıkken: emlakçı/galerici üye çağrısı bandı + ilan-ver uyarısı (sunucu durumuna göre)
  async function initLaunchBar() {
    const L = C.launch;
    if (!L || L.enabled === false || !D.hasServer()) return;
    const page = document.body.dataset.page;
    if (["admin", "hesap", "eids-callback", "ihale", "ihale-yonetim"].indexOf(page) >= 0) return;
    let st = null;
    try { st = await (await fetch("api/site/status")).json(); } catch (e) { return; }
    window.EMLAK_STATUS = st || {};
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
    updateFavCount();
    injectAuthLink();
    favPriceAlert();
    // İletişim enjeksiyonu
    // Telefon/adres tanımlı değilse bu alanlar HTML'de gizli kalır (config.company.phone/address boş)
    const ph = C.company.phone;
    $$("[data-c-tel]").forEach((a) => { if (ph) { a.href = "tel:" + ph.intl; a.textContent = ph.display; a.hidden = false; } });
    $$("[data-c-need]").forEach((el) => { el.hidden = !C.company[el.dataset.cNeed]; });
    $$("[data-c-mail]").forEach((a) => { a.href = "mailto:" + C.company.email; a.textContent = C.company.email; });
    $$("[data-c-addr]").forEach((el) => { el.textContent = C.company.address; });
    $$("[data-c-title]").forEach((el) => { el.textContent = C.company.title; });
    injectSiteJsonLd();
    observeReveals(document);
  }

  // ── SEO: JSON-LD yapılandırılmış veri (config'ten üretilir) ─────────────
  // "<" kaçırılır: içerik ileride innerHTML/SSR'a taşınsa bile </script>
  // kırılması yaşanmaz (savunma derinliği).
  const jsonLdStr = (obj) => JSON.stringify(obj).replace(/</g, "\\u003c").replace(/[\u2028\u2029]/g, (m) => (m === "\u2028" ? "\\u2028" : "\\u2029"));
  // Sunucu ön işlemede JSON-LD basıldıysa (data-sld) istemci aynısını eklemez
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
      mi.innerHTML = EMLAK.icon("mail") + (A.unread > 0 ? ` <span class="nav-badge">${A.unread}</span>` : "");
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
      sameAs: C.seo.sameAs,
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

  // ═════════════════════════ SAYFALAR ═════════════════════════

  // ── Ana sayfa (Google sadeliği: logo + tek arama kutusu) ───────────────
  function pageIndex() {
    let seg = "emlak";
    // Dar ekranda kısa örnek: uzun yer tutucu kutuda kesiliyordu
    const narrow = window.matchMedia && matchMedia("(max-width: 560px)").matches;
    const PH = narrow ? {
      emlak: "Örn. Manavgat 3+1 daire",
      vasita: "Örn. 2020 otomatik Corolla",
      diger: "Örn. traktör, özel ders",
    } : {
      emlak: "Örn. Manavgat'ta 5 milyon altı 3+1 daire",
      vasita: "Örn. 2020 üstü dizel otomatik Corolla",
      diger: "Örn. traktör, iş makinesi, özel ders",
    };
    const input = $("#aiQuery");
    input.placeholder = PH.emlak;
    $$("#segTabs .tab-btn").forEach((b) => {
      b.setAttribute("aria-selected", b.classList.contains("active"));
      b.addEventListener("click", () => {
        $$("#segTabs .tab-btn").forEach((x) => { x.classList.remove("active"); x.setAttribute("aria-selected", "false"); });
        b.classList.add("active");
        b.setAttribute("aria-selected", "true");
        seg = b.dataset.seg;
        input.placeholder = PH[seg] || PH.emlak;
        input.focus();
      });
    });
    const doSearch = () => {
      const text = input.value.trim();
      // İlan numarası yazıldıysa doğrudan ilana git ("EA1001", "#EAMV8…")
      const no = text.replace(/^#|\s+/g, "").toUpperCase();
      if (/^EA[0-9A-Z]{3,}$/.test(no)) { location.href = "ilan.html?id=" + encodeURIComponent(no); return; }
      const f = text ? AI.parseQuery(text) : {};
      if (!f.segment) f.segment = seg;
      location.href = "ilanlar.html?" + AI.filtersToQS(f) + (text ? "&q=" + encodeURIComponent(text) : "");
    };
    // Form gönderimi JS'siz de çalışır (ilanlar.html?q= doğal dil sorgusunu ayrıştırır)
    const form = $("#gSearch");
    if (form) form.addEventListener("submit", (e) => { e.preventDefault(); doSearch(); });
    else {
      $("#aiSearchBtn").addEventListener("click", doSearch);
      input.addEventListener("keydown", (e) => { if (e.key === "Enter") doSearch(); });
    }
    // Sesle arama: Web Speech API (Chrome/Android, Safari/iOS 14.5+); yoksa 🎤 gizlenir
    const mic = $("#aiMic");
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (mic && !SR) mic.hidden = true;
    if (mic && SR) {
      let rec = null;
      mic.addEventListener("click", () => {
        if (rec) { try { rec.stop(); } catch (e) { /* zaten durdu */ } return; }
        try {
          rec = new SR();
          rec.lang = "tr-TR"; rec.interimResults = true; rec.maxAlternatives = 1;
          let finalText = "";
          mic.classList.add("on"); mic.setAttribute("aria-label", "Dinleniyor… durdurmak için dokunun");
          input.placeholder = "Dinliyorum…";
          rec.onresult = (e) => {
            let interim = "";
            for (let i = e.resultIndex; i < e.results.length; i++) {
              if (e.results[i].isFinal) finalText += e.results[i][0].transcript; else interim += e.results[i][0].transcript;
            }
            input.value = (finalText + " " + interim).trim();
          };
          rec.onerror = (e) => {
            if (e.error === "not-allowed" || e.error === "service-not-allowed") input.placeholder = "Mikrofon izni verilmedi — yazarak arayabilirsiniz";
          };
          rec.onend = () => {
            rec = null;
            mic.classList.remove("on"); mic.setAttribute("aria-label", "Sesle ara");
            if (finalText.trim()) { input.value = finalText.trim(); doSearch(); }
            else if (input.placeholder === "Dinliyorum…") input.placeholder = PH[seg] || PH.emlak;
          };
          rec.start();
        } catch (e) { rec = null; mic.classList.remove("on"); }
      });
    }
    if (!window.matchMedia || !matchMedia("(pointer: coarse)").matches) input.focus(); // telefonda klavye fırlamasın

    // ── Portal blokları (ana sayfadaki keşif vitrinlerini home.js doldurur;
    // burada kategori/bölge/istatistik/popüler arama blokları doldurulur).
    // Her blok yalnızca sayfada VARSA çizilir — sayfa düzeni değişse de kırılmaz.
    const all = D.all();
    const active = all.filter((l) => !l.status || l.status === "active");
    const slug = (v) => String(v || "").toLocaleLowerCase("tr-TR")
      .replace(/ı/g, "i").replace(/ş/g, "s").replace(/ğ/g, "g").replace(/ü/g, "u").replace(/ö/g, "o").replace(/ç/g, "c")
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const countOf = (f) => active.filter((l) =>
      (!f.category || l.category === f.category) && (!f.kind || l.kind === f.kind) &&
      (!f.segment || (l.segment || "emlak") === f.segment) && (!f.city || l.city === f.city)).length;

    const statEl = $("#statStrip");
    if (statEl) {
      const emlak = active.filter((l) => (l.segment || "emlak") === "emlak");
      const perM2 = (() => {
        const v = emlak.filter((l) => l.m2 && l.category === "satilik").map((l) => l.price / l.m2);
        return v.length ? Math.round(v.reduce((a, c) => a + c, 0) / v.length) : 0;
      })();
      statEl.innerHTML = [
        ["Yayındaki ilan", fmt(active.length)],
        ["Bölge", fmt(new Set(active.map((l) => l.city + "/" + l.district)).size || Object.keys(C.market.cities).length)],
        ["Ortalama ₺/m²", perM2 ? fmt(perM2) : "—"],
        ["AI analizi", "Her ilanda"],
      ].map(([k, v]) => `<div class="stat-box"><b>${esc(String(v))}</b><span>${esc(k)}</span></div>`).join("");
    }

    // Kategori kartları — bağlantılar SEO kategori sayfalarına gider
    const catEl = $("#catGrid");
    if (catEl) {
      // Üç segment de temsil edilsin (server renderHomeHtml ile AYNI liste).
      const kartlar = [];
      [["satilik", "daire"], ["satilik", "villa"], ["satilik", "mustakil"], ["satilik", "yazlik"],
       ["satilik", "dukkan"], ["satilik", "ofis"], ["satilik", "arsa"], ["satilik", "tarla"],
       ["kiralik", "daire"], ["kiralik", "villa"], ["kiralik", "dukkan"], ["kiralik", "ofis"],
       ["satilik", "otomobil"], ["satilik", "suv"], ["satilik", "motosiklet"], ["satilik", "ticari"],
       ["satilik", "ikinciel"], ["satilik", "ismakinesi"], ["satilik", "hayvan"], ["satilik", "hizmet"],
      ].forEach(([cat, k]) => {
        const kd = D.kinds.find((x) => x.kind === k);
        if (!kd) return;
        kartlar.push({
          href: `/${cat}-${slug(kd.label)}`,
          // "Diğer" segmentinde "Satılık Hayvanlar Alemi" kulağa tuhaf gelir:
          // bu segmentte yalnız tür adı yazılır.
          title: kd.segment === "diger" ? kd.label
            : `${cat === "satilik" ? "Satılık" : "Kiralık"} ${kd.label}`,
          n: countOf({ category: cat, kind: k }),
        });
      });
      // Yalnız ilanı olan kategoriler (boş "İlan bekleniyor" kartları ciddi görünmüyordu)
      catEl.innerHTML = kartlar.filter((k) => k.n).map((k) =>
        `<a class="cat-card" href="${k.href}"><b>${esc(k.title)}</b>
          <span>${fmt(k.n)} ilan</span></a>`).join("");
    }

    // Bölge kartları: ilan sayısı + bölge ₺/m² ve kira tahmini
    const regEl = $("#regionGrid");
    if (regEl) {
      const bolgeler = [];
      D.cities.forEach((city) => {
        D.districtsOf(city).forEach((d) => {
          bolgeler.push({
            city, d, n: active.filter((l) => l.city === city && l.district === d).length,
            perM2: C.market.cities[city].districts[d],
          });
        });
      });
      bolgeler.sort((a, b) => (b.n - a.n) || (b.perM2 - a.perM2));
      // 81 ilde ilçe adları çakışır ("Merkez" 51 ilde) — çakışanda adres İL'i
      // de taşır, sunucudaki seoSlugOf ile AYNI kanonik biçim.
      const ilceSayac = {};
      D.cities.forEach((c) => D.districtsOf(c).forEach((d) => { ilceSayac[d] = (ilceSayac[d] || 0) + 1; }));
      const bolgeSlug = (r) => (ilceSayac[r.d] > 1 ? slug(r.city) + "-" + slug(r.d) : slug(r.d));
      // Yalnız ilanı olan bölgeler; ₺/m² ve kira satırı YOK (kaynaksız tahmindi)
      regEl.innerHTML = bolgeler.filter((r) => r.n).slice(0, 12).map((r) =>
        `<a class="region-card" href="/${bolgeSlug(r)}">
          <b>${esc(r.d)}</b><small>${esc(r.city)}</small>
          <div class="rc-count">${fmt(r.n)} ilan</div>
        </a>`).join("");
    }

    // Henüz hiç ilan yoksa kategori/bölge bölümü tümüyle gizlenir
    const links = $(".home-links");
    if (links && catEl && regEl && !catEl.children.length && !regEl.children.length) links.hidden = true;

    // Popüler doğal dil aramaları
    const popEl = $("#popularTags");
    if (popEl) {
      popEl.innerHTML = [
        "Manavgat'ta 10 milyon altı deniz manzaralı villa",
        "Antalya kiralık 2+1 daire",
        "krediye uygun 5 yaşından yeni 3+1",
        "en ucuz satılık arsa",
        "2020 üstü otomatik dizel araç",
        "havuzlu site içinde eşyalı daire",
      ].map((q) => `<a class="chip" href="ilanlar.html?q=${encodeURIComponent(q)}">${esc(q)}</a>`).join("");
    }
  }

  // ── İlanlar ────────────────────────────────────────────────────────────
  function pageIlanlar() {
    // SEO kategori sayfası (/manavgat-satilik-villa) filtreleri <meta> ile gelir
    const seoMeta = document.querySelector('meta[name="ea-filters"]');
    const seoQs = new URLSearchParams(seoMeta ? seoMeta.content : "");
    const qs = new URLSearchParams(location.search);
    seoQs.forEach((v, k) => { if (!qs.has(k)) qs.set(k, v); });
    const f = {};
    ["segment", "category", "kind", "city", "district", "rooms", "feature", "brand", "model", "fuel", "gear"].forEach((k) => { if (qs.get(k)) f[k] = qs.get(k); });
    if (qs.get("min")) f.minPrice = +qs.get("min");
    if (qs.get("max")) f.maxPrice = +qs.get("max");
    // Arayüzde alanı olmayan ama AI aramasının üretebildiği filtreler
    const extra = {};
    if (qs.get("features")) extra.features = qs.get("features").split("|").filter(Boolean);
    if (qs.get("minM2")) extra.minM2 = +qs.get("minM2");
    if (qs.get("maxM2")) extra.maxM2 = +qs.get("maxM2");
    if (qs.get("maxAge")) extra.maxAge = +qs.get("maxAge");
    if (qs.get("minRooms")) extra.minRooms = qs.get("minRooms");
    if (qs.get("creditOk")) extra.creditOk = true;
    if (qs.get("swap")) extra.swap = true;
    if (qs.get("minYear")) f.minYear = +qs.get("minYear");
    if (qs.get("maxKm")) f.maxKm = +qs.get("maxKm");
    const rawQ = qs.get("q");
    // ?q=EA1001 → ilan numarası araması: doğrudan ilana git
    const qNo = String(rawQ || "").replace(/^#|\s+/g, "").toUpperCase();
    if (/^EA[0-9A-Z]{3,}$/.test(qNo)) { location.replace("ilan.html?id=" + encodeURIComponent(qNo)); return; }
    // Yalnızca ?q= ile gelinirse (arama motoru SearchAction / dış bağlantı)
    // doğal dil sorgusunu ayrıştırıp filtrelere dönüştür; açık paramlar önceliklidir.
    if (rawQ) {
      const parsed = AI.parseQuery(rawQ);
      ["segment", "category", "kind", "city", "district", "rooms", "feature", "minPrice", "maxPrice", "brand", "model", "minYear", "maxKm", "fuel", "gear"].forEach((k) => {
        if (f[k] == null && parsed[k] != null) f[k] = parsed[k];
      });
      ["features", "minM2", "maxM2", "maxAge", "minRooms", "creditOk", "swap"].forEach((k) => {
        if (extra[k] == null && parsed[k] != null) extra[k] = parsed[k];
      });
      if (!qs.get("sort") && parsed.sort) f.sort = parsed.sort;
    }
    if (qs.get("sort")) f.sort = qs.get("sort");
    if (!f.segment) f.segment = "emlak";

    // Filtre alanlarını doldur
    fillCitySelect($("#fCity"), true);
    fillDistrictSelect($("#fDistrict"), f.city || "", true);
    $("#fSeg").innerHTML = D.segments.map((sg) => `<option value="${sg.segment}">${esc(sg.label)}</option>`).join("");
    fillKindSelect($("#fKind"), "emlak", { allLabel: "Tüm Türler" });
    $("#fBrand").innerHTML = '<option value="">Tüm Markalar</option>' + D.brands.map((b) => `<option>${esc(b)}</option>`).join("");
    $("#fFuel").innerHTML = '<option value="">Tümü</option>' + C.vehicles.fuels.map((x) => `<option>${esc(x)}</option>`).join("");
    $("#fGear").innerHTML = '<option value="">Tümü</option>' + C.vehicles.gears.map((x) => `<option>${esc(x)}</option>`).join("");
    function fillModels() {
      const models = $("#fBrand").value ? D.modelsOf($("#fBrand").value) : [];
      $("#fModel").innerHTML = '<option value="">Tüm Modeller</option>' + models.map((m) => `<option>${esc(m)}</option>`).join("");
    }
    fillModels();

    $("#fSeg").value = f.segment;
    if (f.category) $("#fCat").value = f.category;
    if (f.city) $("#fCity").value = f.city;
    if (f.district) $("#fDistrict").value = f.district;
    if (f.kind) $("#fKind").value = f.kind;
    if (f.rooms) $("#fRooms").value = f.rooms;
    if (f.minPrice) $("#fMin").value = f.minPrice;
    if (f.maxPrice) $("#fMax").value = f.maxPrice;
    if (f.brand) { $("#fBrand").value = f.brand; fillModels(); }
    if (f.model) $("#fModel").value = f.model;
    if (f.minYear) $("#fMinYear").value = f.minYear;
    if (f.maxKm != null) $("#fMaxKm").value = f.maxKm;
    if (f.fuel) $("#fFuel").value = f.fuel;
    if (f.gear) $("#fGear").value = f.gear;

    // Segmente göre filtre alanlarını göster/gizle
    function syncSegmentUI() {
      const seg = $("#fSeg").value;
      $$(".f-emlak").forEach((el) => { el.style.display = seg === "emlak" ? "" : "none"; });
      $$(".f-vasita").forEach((el) => { el.style.display = seg === "vasita" ? "" : "none"; });
      // Tür listesi seçili segmente göre yenilenir; başka segmentin türü
      // seçili kalırsa filtre boş sonuç verirdi.
      const kindEl = $("#fKind");
      if (kindEl && kindEl.dataset.seg !== seg) {
        const eski = kindEl.value;
        fillKindSelect(kindEl, seg, { allLabel: "Tüm Türler", value: D.segmentOf(eski) === seg ? eski : "" });
        kindEl.dataset.seg = seg;
      }
      const m2opt = document.querySelector('#fSort option[value="m2"]');
      m2opt.hidden = seg !== "emlak";
      if (m2opt.hidden && $("#fSort").value === "m2") $("#fSort").value = "new";
    }
    syncSegmentUI();

    $("#fCity").addEventListener("change", () => fillDistrictSelect($("#fDistrict"), $("#fCity").value, true));
    $("#fBrand").addEventListener("change", fillModels);

    if (f.sort) { const o = document.querySelector(`#fSort option[value="${f.sort}"]`); if (o) $("#fSort").value = f.sort; }
    if (rawQ) {
      // AI'nin sorgudan çıkardığı ölçütleri kullanıcıya AÇIKÇA göster
      const human = [];
      if (f.category) human.push(f.category === "satilik" ? "satılık" : "kiralık");
      if (f.kind) human.push((D.kinds.find((k) => k.kind === f.kind) || {}).label || f.kind);
      if (f.city) human.push(f.city + (f.district ? " / " + f.district : ""));
      if (f.rooms) human.push(f.rooms);
      if (extra.minRooms) human.push(extra.minRooms + " ve üstü");
      if (f.minPrice) human.push(fmt(f.minPrice) + " ₺ üzeri");
      if (f.maxPrice) human.push(fmt(f.maxPrice) + " ₺ altı");
      if (extra.minM2) human.push(extra.minM2 + " m² üzeri");
      if (extra.maxM2) human.push(extra.maxM2 + " m² altı");
      if (extra.maxAge != null) human.push("en fazla " + extra.maxAge + " yaşında");
      if (extra.creditOk) human.push("krediye uygun");
      if (extra.swap) human.push("takaslı");
      (extra.features || []).forEach((x) => human.push(x));
      if (f.brand) human.push(f.brand + (f.model ? " " + f.model : ""));
      if (f.minYear) human.push(f.minYear + " ve üzeri model");
      if (f.maxKm != null) human.push(fmt(f.maxKm) + " km altı");
      $("#aiNote").style.display = "block";
      $("#aiNote").innerHTML = `<b>AI aramanızı anladı:</b> "${esc(rawQ)}"` +
        (human.length ? ` → <b>${human.map(esc).join("</b> · <b>")}</b>` : "") +
        `. Filtreleri dilediğiniz gibi değiştirebilirsiniz.`;
    }

    function currentFilters() {
      const seg = $("#fSeg").value;
      const g = { segment: seg };
      if ($("#fCat").value) g.category = $("#fCat").value;
      if ($("#fCity").value) g.city = $("#fCity").value;
      if ($("#fDistrict").value) g.district = $("#fDistrict").value;
      if ($("#fMin").value) g.minPrice = +$("#fMin").value;
      if ($("#fMax").value) g.maxPrice = +$("#fMax").value;
      if (seg === "emlak") {
        if ($("#fKind").value) g.kind = $("#fKind").value;
        if ($("#fRooms").value) g.rooms = $("#fRooms").value;
        if (f.feature) g.feature = f.feature;
      } else {
        if ($("#fBrand").value) g.brand = $("#fBrand").value;
        if ($("#fModel").value) g.model = $("#fModel").value;
        if ($("#fMinYear").value) g.minYear = +$("#fMinYear").value;
        if ($("#fMaxKm").value) g.maxKm = +$("#fMaxKm").value;
        if ($("#fFuel").value) g.fuel = $("#fFuel").value;
        if ($("#fGear").value) g.gear = $("#fGear").value;
      }
      return Object.assign(g, extra); // AI'den gelen ek ölçütler korunur
    }
    const PER_PAGE = 24; // sayfa başına ilan (sahibinden benzeri sayfalama)
    let page = Math.max(1, +qs.get("sayfa") || 1);
    // Aktif filtreleri çip olarak göster; ✕ ile tek tek kaldırılabilir
    function renderChips() {
      const el = $("#activeChips");
      if (!el) return;
      const chips = [];
      const add = (label, clear) => chips.push({ label, clear });
      const L = {
        fCat: { satilik: "Satılık", kiralik: "Kiralık" },
      };
      if ($("#fCat").value) add(L.fCat[$("#fCat").value], () => { $("#fCat").value = ""; });
      if ($("#fCity").value) add($("#fCity").value, () => { $("#fCity").value = ""; fillDistrictSelect($("#fDistrict"), "", true); });
      if ($("#fDistrict").value) add($("#fDistrict").value, () => { $("#fDistrict").value = ""; });
      if ($("#fKind").value) add((D.kinds.find((k) => k.kind === $("#fKind").value) || {}).label, () => { $("#fKind").value = ""; });
      if ($("#fRooms").value) add($("#fRooms").value, () => { $("#fRooms").value = ""; });
      if ($("#fMin").value) add(fmt(+$("#fMin").value) + " ₺ üzeri", () => { $("#fMin").value = ""; });
      if ($("#fMax").value) add(fmt(+$("#fMax").value) + " ₺ altı", () => { $("#fMax").value = ""; });
      if ($("#fBrand").value) add($("#fBrand").value, () => { $("#fBrand").value = ""; });
      if ($("#fModel").value) add($("#fModel").value, () => { $("#fModel").value = ""; });
      if ($("#fFuel").value) add($("#fFuel").value, () => { $("#fFuel").value = ""; });
      if ($("#fGear").value) add($("#fGear").value, () => { $("#fGear").value = ""; });
      if ($("#fMinYear").value) add($("#fMinYear").value + "+ model", () => { $("#fMinYear").value = ""; });
      if ($("#fMaxKm").value) add(fmt(+$("#fMaxKm").value) + " km altı", () => { $("#fMaxKm").value = ""; });
      (extra.features || []).forEach((x) => add(x, () => { extra.features = extra.features.filter((y) => y !== x); }));
      if (extra.minM2) add(extra.minM2 + " m² üzeri", () => { delete extra.minM2; });
      if (extra.maxM2) add(extra.maxM2 + " m² altı", () => { delete extra.maxM2; });
      if (extra.maxAge != null) add("en fazla " + extra.maxAge + " yaş", () => { delete extra.maxAge; });
      if (extra.minRooms) add(extra.minRooms + " ve üstü", () => { delete extra.minRooms; });
      if (extra.creditOk) add("Krediye uygun", () => { delete extra.creditOk; });
      if (extra.swap) add("Takaslı", () => { delete extra.swap; });
      el.innerHTML = chips.length
        ? chips.map((c, i) => `<button class="chip" data-chip="${i}" type="button">${esc(c.label)} ✕</button>`).join("") +
          `<button class="chip" data-chip="all" type="button" style="border-color:var(--over);color:var(--over)">Tümünü temizle</button>`
        : "";
      $$("#activeChips [data-chip]").forEach((b2) => b2.addEventListener("click", () => {
        if (b2.dataset.chip === "all") { location.href = "ilanlar.html?segment=" + $("#fSeg").value; return; }
        chips[+b2.dataset.chip].clear();
        run();
      }));
    }

    // Son gezdiğiniz ilanlar (bu cihazda)
    function renderRecent() {
      const ids = recentIds();
      const wrap = $("#recentWrap");
      if (!wrap || !ids.length) return;
      const items = ids.map((id) => D.byId(id)).filter(Boolean).slice(0, 4);
      if (!items.length) return;
      wrap.style.display = "";
      renderCards($("#recentGrid"), items);
    }

    function run(keepPage) {
      if (!keepPage) page = 1;
      let list = AI.applyFilters(D.all(), currentFilters());
      const sort = $("#fSort").value;
      if (sort === "price-asc") list.sort((a, b) => a.price - b.price);
      else if (sort === "price-desc") list.sort((a, b) => b.price - a.price);
      else if (sort === "m2") list.sort((a, b) => (b.m2 || 0) - (a.m2 || 0));
      else if (sort === "ai") {
        list = list.map((l) => ({ l, b: AI.priceBadge(l) }))
          .sort((a, b) => (b.b && b.b.key === "firsat" ? b.b.pct : -(b.b ? b.b.pct : 0)) - (a.b && a.b.key === "firsat" ? a.b.pct : -(a.b ? a.b.pct : 0)))
          .map((x) => x.l);
      } else {
        list.sort((a, b) => new Date(b.date) - new Date(a.date));
        list = AI.rank(list); // öne çıkan ilanlar varsayılan sıralamada önce gelir
      }
      const pages = Math.max(1, Math.ceil(list.length / PER_PAGE));
      if (page > pages) page = pages;
      const slice = list.slice((page - 1) * PER_PAGE, page * PER_PAGE);
      $("#count").textContent = fmt(list.length) + " ilan bulundu" +
        (pages > 1 ? ` · sayfa ${page}/${pages}` : "");
      // Boş durum mesajı: segmentte hiç ilan yoksa filtre önerme, ilan vermeye yönlendir
      const seg = $("#fSeg").value;
      const segCount = D.all().filter((x) => (x.segment || "emlak") === seg).length;
      renderChips();
      renderPager(pages);
      renderCards($("#grid"), slice, segCount === 0
        ? (seg === "vasita" ? "Araç" : "Taşınmaz") + " segmentinde henüz yayında ilan yok. Yayınlanan ilanlar geldikçe burada listelenir."
        : "Bu kriterlere uygun ilan bulunamadı. Filtreleri genişletmeyi deneyin.");
    }
    // Sayfalama düğmeleri: ‹ önceki · 1 2 3 … · sonraki ›
    function renderPager(pages) {
      const el = $("#pager");
      if (!el) return;
      if (pages < 2) { el.innerHTML = ""; return; }
      const nums = [];
      for (let i = 1; i <= pages; i++) {
        if (i === 1 || i === pages || Math.abs(i - page) <= 2) nums.push(i);
        else if (nums[nums.length - 1] !== "…") nums.push("…");
      }
      el.innerHTML =
        `<button class="btn ghost sm" data-p="${page - 1}"${page === 1 ? " disabled" : ""}>‹ Önceki</button>` +
        nums.map((n) => n === "…" ? '<span class="pager-gap">…</span>'
          : `<button class="btn ${n === page ? "" : "ghost"} sm" data-p="${n}" aria-current="${n === page}">${n}</button>`).join("") +
        `<button class="btn ghost sm" data-p="${page + 1}"${page === pages ? " disabled" : ""}>Sonraki ›</button>`;
      $$("#pager [data-p]").forEach((b) => b.addEventListener("click", () => {
        page = Math.min(pages, Math.max(1, +b.dataset.p));
        run(true);
        window.scrollTo({ top: 0, behavior: "smooth" });
      }));
    }
    $("#fSeg").addEventListener("change", () => { syncSegmentUI(); run(); });
    const ft = $("#filtersToggle");
    if (ft) {
      ft.setAttribute("aria-expanded", "false");
      ft.addEventListener("click", () => {
        const open = $(".filters").classList.toggle("open");
        ft.setAttribute("aria-expanded", open);
      });
    }
    // Aramayı kaydet (üye girişi varsa): mevcut filtreler ada dönüştürülür
    const ssBtn = $("#saveSearchBtn");
    if (ssBtn && D.hasServer() && A.user()) {
      ssBtn.style.display = "";
      ssBtn.addEventListener("click", async () => {
        const g = currentFilters();
        const parts = [
          g.city ? g.city + (g.district ? " / " + g.district : "") : "",
          g.category === "kiralik" ? "Kiralık" : g.category === "satilik" ? "Satılık" : "",
          g.kind ? (D.kinds.find((k) => k.kind === g.kind) || {}).label : (g.segment === "vasita" ? "Araç" : ""),
          g.rooms || "", g.brand ? g.brand + (g.model ? " " + g.model : "") : "",
          g.maxPrice ? fmt(g.maxPrice) + " ₺ altı" : "",
        ].filter(Boolean);
        const name = parts.join(" · ") || "Tüm ilanlar";
        const qs = AI.filtersToQS(g);
        ssBtn.disabled = true; ssBtn.textContent = "Kaydediliyor…";
        const r = await A.saveSearch(name, qs);
        ssBtn.innerHTML = EMLAK.icon("bell") + (r && r.ok ? " Kaydedildi" : " Aramayı Kaydet");
        if (r && r.error) alert(r.error);
        ssBtn.disabled = !(r && r.error);
      });
    }
    $("#applyBtn").addEventListener("click", () => run());
    $("#fSort").addEventListener("change", () => run());
    $("#clearBtn").addEventListener("click", () => { location.href = "ilanlar.html?segment=" + $("#fSeg").value; });
    ["fCat", "fCity", "fDistrict", "fKind", "fRooms", "fBrand", "fModel", "fFuel", "fGear"].forEach((id) => $("#" + id).addEventListener("change", () => run()));
    run(true);
    renderRecent();
  }

  // ── İlan detay ──────────────────────────────────────────────────────────
  async function pageIlan() {
    const id = new URLSearchParams(location.search).get("id");
    let l = id && D.byId(id);
    const root = $("#detailRoot");
    // Yayında olmayan ilan: sahibi ya da yönetici ÖNİZLEYEBİLİR (sunucu doğrular)
    let preview = false;
    // Önizleme yalnızca oturumu olan ziyaretçi için denenir (oturumsuz
    // ziyaretçide gereksiz 403 isteği yapılmaz).
    if (!l && id && D.hasServer() && (A.token() || adminToken())) {
      const p = await D.previewListing(id, adminToken());
      if (p) { l = p; preview = true; }
    }
    if (!l) {
      const nx = document.createElement("meta");
      nx.name = "robots"; nx.content = "noindex";
      document.head.appendChild(nx);
      root.innerHTML = '<div class="empty"><p class="empty-ic">' + EMLAK.icon("info") + '</p><p>İlan bulunamadı ya da yayından kaldırılmış.</p><p style="margin-top:14px"><a class="btn" href="ilanlar.html">Tüm İlanlara Dön</a></p></div>';
      return;
    }
    document.title = l.title + " — " + C.brand.name;
    if (!preview) pushRecent(l.id);
    if (preview) { // önizleme herkese açık değil: arama motorlarına kapat
      const nx = document.createElement("meta");
      nx.name = "robots"; nx.content = "noindex, nofollow";
      document.head.appendChild(nx);
    }
    // Dinamik SEO: description, canonical, OG kartları ve ilan JSON-LD'si
    const metaDesc = document.querySelector('meta[name="description"]');
    const descText = l.segment === "vasita"
      ? `${l.title} — ${fmt(l.price)} ₺${priceSuffix(l)}, ${l.year} model, ${fmt(l.km)} km, ${l.fuel}, ${l.gear}, ${l.city}/${l.district}. AI değerleme ve fiyat analiziyle.`
      : `${l.title} — ${fmt(l.price)} ₺${priceSuffix(l)}${l.m2 ? ", " + fmt(l.m2) + " m²" : ""}${l.rooms ? ", " + l.rooms : ""}, ${l.city}/${l.district}. AI değerleme ve fiyat analiziyle.`;
    if (metaDesc) metaDesc.setAttribute("content", descText);
    let canon = document.querySelector('link[rel="canonical"]');
    if (!canon) { canon = document.createElement("link"); canon.rel = "canonical"; document.head.appendChild(canon); }
    canon.href = C.seo.siteUrl + "/ilan.html?id=" + encodeURIComponent(l.id);
    // Paylaşım kartları (OG) — statik jenerik değerlerin üzerine yazılır
    const webPhotos = (l.photos || []).filter((p) => safePhoto(p) && !p.startsWith("data:")).map((p) => C.seo.siteUrl + "/" + p);
    setMetaProp("og:title", document.title);
    setMetaProp("og:description", descText);
    setMetaProp("og:url", canon.href);
    if (webPhotos.length) setMetaProp("og:image", webPhotos[0]);
    // JSON-LD: araç → Car (Product alt tipi, offers geçerli); taşınmaz →
    // Product + RealEstateListing çoklu tip (offers) ve about: Accommodation
    const offer = {
      "@type": "Offer", price: l.price, priceCurrency: "TRY",
      availability: "https://schema.org/InStock", url: canon.href,
      ...(l.category === "kiralik" ? { priceSpecification: { "@type": "UnitPriceSpecification", price: l.price, priceCurrency: "TRY", unitCode: l.segment === "vasita" ? "DAY" : "MON" } } : {}),
    };
    const address = { "@type": "PostalAddress", addressLocality: l.district, addressRegion: l.city, addressCountry: "TR" };
    const ld = document.createElement("script");
    ld.type = "application/ld+json";
    ld.dataset.skip = hasServerLd() ? "1" : ""; // sunucu bastıysa eklenmez
    ld.textContent = jsonLdStr(l.segment === "vasita" ? {
      "@context": "https://schema.org", "@type": "Car",
      name: l.title, url: canon.href, description: descText,
      brand: { "@type": "Brand", name: l.brand }, model: l.model,
      vehicleModelDate: String(l.year || ""),
      mileageFromOdometer: { "@type": "QuantitativeValue", value: l.km, unitCode: "KMT" },
      fuelType: l.fuel, vehicleTransmission: l.gear,
      offers: offer,
      image: webPhotos.length ? webPhotos : undefined,
    } : {
      "@context": "https://schema.org", "@type": ["Product", "RealEstateListing"],
      name: l.title, url: canon.href, description: descText,
      datePosted: l.date, offers: offer,
      about: {
        "@type": "Accommodation", name: l.title, address,
        ...(l.m2 ? { floorSize: { "@type": "QuantitativeValue", value: l.m2, unitCode: "MTK" } } : {}),
        ...(l.rooms ? { numberOfRooms: l.rooms } : {}),
      },
      image: webPhotos.length ? webPhotos : undefined,
    });
    if (!ld.dataset.skip) document.head.appendChild(ld);
    const ldBc = document.createElement("script");
    ldBc.type = "application/ld+json";
    ldBc.textContent = jsonLdStr({
      "@context": "https://schema.org", "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Ana Sayfa", item: C.seo.siteUrl + "/" },
        { "@type": "ListItem", position: 2, name: "İlanlar", item: C.seo.siteUrl + "/ilanlar.html" },
        { "@type": "ListItem", position: 3, name: l.title, item: canon.href },
      ],
    });
    if (!hasServerLd()) document.head.appendChild(ldBc);

    const est = AI.estimate(l);
    const b = AI.priceBadge(l);
    const desc = l.desc || AI.describe(l);
    const catLabel = l.category === "satilik" ? "Satılık" : "Kiralık";
    const specs = (l.segment === "diger" ? [
      ["İlan No", l.id], ["Kategori", catLabel],
      ["Tür", l.kindLabel], ["Konum", l.city + " / " + l.district],
      l.locality && ["Mahalle / Semt", l.locality],
      ["İlan Tarihi", new Date(l.date).toLocaleDateString("tr-TR")],
    ] : l.segment === "vasita" ? [
      ["İlan No", l.id], ["Kategori", catLabel],
      ["Marka", l.brand], ["Model", l.model],
      ["Model Yılı", l.year], ["Kilometre", fmt(l.km) + " km"],
      ["Yakıt", l.fuel], ["Vites", l.gear],
      ["Konum", l.city + " / " + l.district],
      ["İlan Tarihi", new Date(l.date).toLocaleDateString("tr-TR")],
    ] : [
      ["İlan No", l.id], ["Kategori", catLabel],
      ["Tür", l.kindLabel], ["Konum", l.city + " / " + l.district],
      l.locality && ["Mahalle / Site", l.locality],
      ["Alan (Brüt)", fmt(l.m2) + " m²"],
      l.m2Net && ["Alan (Net)", fmt(l.m2Net) + " m²"],
      l.rooms && ["Oda Sayısı", l.rooms], l.bath && LAND.indexOf(l.kind) < 0 && ["Banyo", l.bath],
      l.age != null && LAND.indexOf(l.kind) < 0 && ["Bina Yaşı", l.age === 0 ? "Sıfır" : l.age],
      l.floor != null && ["Kat", l.floor + (l.totalFloors ? " / " + l.totalFloors : "")],
      l.totalFloors && l.floor == null && ["Kat Sayısı", l.totalFloors],
      l.heating && ["Isıtma", l.heating],
      l.kitchen && ["Mutfak", l.kitchen],
      l.dues != null && ["Aidat", fmt(l.dues) + " ₺/ay"],
      l.deed && ["Tapu Durumu", l.deed],
      l.creditOk != null && ["Krediye Uygun", l.creditOk ? "Evet" : "Hayır"],
      l.swap != null && ["Takas", l.swap ? "Evet" : "Hayır"],
      ["İlan Tarihi", new Date(l.date).toLocaleDateString("tr-TR")],
    ])
      // Türe özel alanlar (ada/parsel/imar, kat/ısıtma, renk/kasa…) künyeye eklenir
      .concat(Object.keys(l.details || {}).map((k) => {
        const v = l.details[k];
        // Taşınmaz numarası tam gösterilmez (sahte ilan için kopyalanmasın): "Beyan edildi (•••••719)"
        if (k === "tasinmazNo") return [D.fieldLabel(k), `Beyan edildi (${D.maskTapuNo(v) || v})`];
        return [D.fieldLabel(k), v === true ? "Var" : String(v)];
      }))
      .filter(Boolean);

    const dotPos = est ? Math.max(4, Math.min(96, 50 + ((l.price / est.mid - 1) / 0.25) * 50)) : 50;
    const contact = l.phone || C.company.phone || null; // ilana özel telefon; yoksa site telefonu; o da yoksa yalnız mesaj
    // İstatistikler: sunucu varsa görüntülenme sunucuda sayılır (IP başına
    // 12 saatte bir); statik yayında cihaz içi sayaç ilanın tabanına eklenir.
    let totalViews = (l.views || 0) + (D.hasServer() ? 0 : bumpViews(l.id));
    const statHTML = () => `${EMLAK.icon("eye")} ${fmt(totalViews)} görüntülenme &nbsp;·&nbsp; ${EMLAK.icon("heart")} ${fmt((l.favCount || 0) + (favs().includes(l.id) ? 1 : 0))} favori`;
    // Fiyat geçmişi: son değişiklikte fiyat düştüyse rozet göster (sahibinden mantığı)
    const prevPrice = (l.priceHistory || []).length ? l.priceHistory[l.priceHistory.length - 1].price : null;
    const priceDrop = prevPrice && prevPrice > l.price
      ? { old: prevPrice, pct: Math.round((1 - l.price / prevPrice) * 100) } : null;
    const wa = contact && contact.wa ? "https://wa.me/" + contact.wa + "?text=" + encodeURIComponent(`Merhaba, ${l.id} numaralı "${l.title}" ilanı hakkında bilgi almak istiyorum.`) : "";

    root.innerHTML = `
      ${preview ? `<div class="container" style="padding-top:14px"><div class="notice" style="border:1px solid var(--accent);color:var(--accent)">
        <b>Önizleme:</b> Bu ilan ${l.status === "pending" ? "yönetici onayı bekliyor" : "yayında değil"} — şu an yalnızca siz görüyorsunuz, ziyaretçilere görünmez.
      </div></div>` : ""}
      <div class="breadcrumb container">
        <a href="index.html">Ana Sayfa</a> › <a href="ilanlar.html">İlanlar</a> ›
        <a href="ilanlar.html?city=${encodeURIComponent(l.city)}">${esc(l.city)}</a> › ${esc(l.title)}
      </div>
      <div class="detail-layout container">
        <div>
          <h1 class="detail-title">${esc(l.title)}</h1>
          <div class="gallery" id="galleryMain">${thumbHTML(l, true)}</div>
          ${(l.photos || []).length > 1 ? `<div class="photo-strip">${l.photos.map((p, i) => `<img src="${safePhoto(p)}" data-photo="${i}" alt="Fotoğraf ${i + 1}" class="${i === 0 ? "sel" : ""}">`).join("")}</div>` : ""}
          <div class="detail-card">
            <h2>Açıklama</h2>
            <p class="desc-text">${esc(desc)}</p>
          </div>
          <div class="detail-card">
            <h2>İlan Bilgileri</h2>
            <table class="spec-table">${specs.map(([k, v]) => `<tr><td>${esc(k)}</td><td><b>${esc(v)}</b></td></tr>`).join("")}</table>
            ${(l.features || []).length ? `<div class="tags" style="margin-top:14px">${l.features.map((f) => `<span class="chip">✓ ${esc(f)}</span>`).join("")}</div>` : ""}
          </div>
          ${(l.priceHistory || []).length ? `<div class="detail-card">
            <h2>Bu ilanın fiyat geçmişi</h2>
            <div id="priceHistChart"></div>
            <table class="spec-table" style="margin-top:10px">
              ${l.priceHistory.map((h) => `<tr><td>${new Date(h.date).toLocaleDateString("tr-TR")}</td><td><b>${fmt(h.price)} ₺</b></td></tr>`).join("")}
              <tr><td>Güncel</td><td><b>${fmt(l.price)} ₺</b></td></tr>
            </table>
          </div>` : ""}
          ${MD && l.segment !== "vasita" ? `<div class="detail-card">
            <h2>${esc(l.district)} Fiyat Eğilimi</h2>
            <div id="trendChart"></div>
          </div>` : ""}
          ${(() => {
            const an = AI.analyze(l);
            if (!an) return "";
            const li = (arr, sym, color) => arr.map((x) => `<li><span style="color:${color}">${sym}</span> ${esc(x)}</li>`).join("");
            return `<div class="detail-card ai-analysis">
            <h2>${EMLAK.icon("sparkle")} AI Analizi</h2>
            <p>${esc(an.summary)}</p>
            <div class="ai-cols">
              <div><b>Artılar</b><ul class="ai-list">${li(an.pros, "✓", "var(--deal)")}</ul></div>
              <div><b>Dikkat</b><ul class="ai-list">${li(an.cons, "!", "var(--over)")}</ul></div>
            </div>
            ${an.notes.length ? `<ul class="ai-list ai-notes">${an.notes.map((n) => `<li>· ${esc(n)}</li>`).join("")}</ul>` : ""}
            <p class="notice" style="margin-top:12px">Bu analiz bölge ortalamaları ve ilan bilgilerinden otomatik üretilir; resmi ekspertiz yerine geçmez.</p>
          </div>`;
          })()}
          <div class="detail-card" id="msgCard" style="display:none">
            <h2>Satıcıya Mesaj Gönder</h2>
            <p class="notice" style="margin-bottom:12px">Bilgileriniz yalnızca bu ilan için ilan sahibine iletilir; en kısa sürede size dönüş yapılır.</p>
            <div class="form-grid">
              <div><label for="mName">Adınız Soyadınız</label><input id="mName" type="text" maxlength="80" autocomplete="name"></div>
              <div><label for="mPhone">Telefonunuz</label><input id="mPhone" type="tel" maxlength="25" autocomplete="tel" placeholder="örn. 05XX XXX XX XX"></div>
              <div class="full"><label for="mMail">E-posta (isteğe bağlı)</label><input id="mMail" type="email" maxlength="120" autocomplete="email"></div>
              <div class="full"><label for="mText">Mesajınız</label><textarea id="mText" rows="4" maxlength="1200"></textarea></div>
              <div class="full" style="position:absolute;left:-9999px" aria-hidden="true">
                <label for="mHp">Bu alanı boş bırakın</label><input id="mHp" type="text" tabindex="-1" autocomplete="off">
              </div>
              <div class="full"><button class="btn" id="msgSend" type="button" style="width:100%">Mesajı Gönder</button></div>
              <div class="full notice" id="msgOut"></div>
            </div>
          </div>
          ${l.ownerId ? `<div class="detail-card" id="sellerCard" style="display:none">
            <h2>Satıcının diğer ilanları</h2>
            <div class="grid" id="sellerGrid"></div>
            <p style="margin-top:12px"><a class="btn ghost sm" href="magaza.html?u=${encodeURIComponent(l.ownerId)}">Mağazaya git →</a></p>
          </div>` : ""}
          <div class="detail-card">
            <h2>Benzer İlanlar</h2>
            <div class="grid" id="similarGrid"></div>
          </div>
        </div>
        <aside class="side-card">
          <div class="price">${fmtPrice(l)}</div>
          <div class="eids-badge" id="eidsVerifiedBadge"${l.eidsVerified === true ? "" : " hidden"}>${EMLAK.icon("shield")} ${esc(EIDS_BADGE_TEXT)}</div>
          ${priceDrop ? `<div class="price-drop">↓ Fiyat düştü — eski fiyat <s>${fmt(priceDrop.old)} ₺</s> (%${priceDrop.pct} indirim)</div>` : ""}
          <div class="stat-line" id="statLine">${statHTML()}</div>
          ${l.featured ? `<span class="chip" style="border-color:var(--accent);color:var(--accent);font-weight:700">${C.featured.label} İlan</span>` : ""}
          ${b ? `<span class="chip" style="border-color:currentColor;color:${b.key === "firsat" ? "var(--deal)" : b.key === "ustu" ? "var(--over)" : "var(--fair)"}">${b.label}${b.pct ? " — piyasadan %" + b.pct + (b.key === "firsat" ? " ucuz" : " pahalı") : ""}</span>` : ""}
          ${est ? `<div class="est-box">
              <b>AI Değerleme</b><br>
              Tahmini değer: <b class="mid">${fmt(est.mid)} ₺${priceSuffix(l)}</b><br>
              <small>Bant: ${fmt(est.low)} – ${fmt(est.high)} ₺${est.perM2 ? " · " + fmt(est.perM2) + " ₺/m²" : ""}</small>
              <div class="range-bar"><span class="dot" style="left:${dotPos}%"></span></div>
              <small style="color:var(--muted)">← ucuz | piyasa | pahalı →</small>
            </div>` : ""}
          <div class="seller">
            <div class="avatar">${l.seller.avatar ? `<img src="${esc(l.seller.avatar)}" alt="" width="40" height="40">` : esc(l.seller.name[0])}</div>
            <div><b>${esc(l.seller.name)}</b><br><small style="color:var(--muted)">${l.seller.type === "sahibinden" ? "Bireysel Satıcı" : l.segment === "vasita" ? "Galeri" : "Emlak Ofisi"}</small>
              ${l.seller.type === "ofis" && l.seller.license ? `<br><small class="license-line">${EMLAK.icon("idcard")} Yetki Belge No: <b>${esc(l.seller.license)}</b></small>` : ""}
              ${l.ownerId ? `<br><a href="magaza.html?u=${encodeURIComponent(l.ownerId)}" style="font-size:0.85rem">Mağazasındaki tüm ilanlar →</a>` : ""}</div>
          </div>
          ${contact ? `<a class="btn" id="callBtn" href="#" data-tel="${esc(contact.intl)}" data-tel-label="${esc(contact.display)}">${EMLAK.icon("phone")} Telefonu Göster</a>` : ""}
          ${wa ? `<a class="btn ghost" href="${esc(wa)}" target="_blank" rel="noopener">WhatsApp ile Sor</a>` : ""}
          ${l.contact && l.contact.email ? `<a class="btn ghost" href="mailto:${esc(l.contact.email)}?subject=${encodeURIComponent(l.id + " numaralı ilan")}">${EMLAK.icon("mail")} E-posta gönder</a>` : ""}
          ${D.hasServer() ? '<a class="btn' + (contact ? " ghost" : "") + '" href="#msgCard">' + EMLAK.icon("mail") + ' Satıcıya mesaj gönder</a>' : ""}
          ${l.contact && l.contact.phone === false ? '<small style="color:var(--muted)">Satıcı telefonunu paylaşmıyor; site içi mesajla ulaşabilirsiniz.</small>' : ""}
          <button class="btn ghost" data-fav="${esc(l.id)}">${EMLAK.icon("heart", favs().includes(l.id) ? "on" : "")} ${favs().includes(l.id) ? "Favorilerde" : "Favorilere Ekle"}</button>
          <div style="display:flex;gap:8px">
            <button class="btn ghost sm" id="shareBtn" type="button" style="flex:1">Paylaş</button>
            <button class="btn ghost sm" id="printBtn" type="button" style="flex:1">Yazdır / PDF</button>
          </div>
          ${l.user ? `<button class="btn ghost" id="removeBtn" style="color:var(--over);border-color:var(--over)">İlanı Kaldır</button>` : ""}
          <div class="safety-box">
            <b>${EMLAK.icon("shield")} Güvenli alışveriş</b>
            <ul>${((C.safety || {})[l.segment || "emlak"] || []).map((t) => `<li>${esc(t)}</li>`).join("")}</ul>
            ${D.hasServer() && !preview ? `<button class="link-btn" id="reportOpen" type="button">${EMLAK.icon("flag")} Bu ilanı şikayet et</button>` : ""}
          </div>
          <div class="report-box" id="reportBox" hidden>
            <b>İlanı şikayet et</b>
            <label for="rReason">Neden?</label>
            <select id="rReason"><option value="">Seçin</option>${((C.moderation || {}).reportReasons || []).map((r) => `<option>${esc(r)}</option>`).join("")}</select>
            <label for="rNote">Açıklama (isteğe bağlı)</label>
            <textarea id="rNote" rows="3" maxlength="600"></textarea>
            <input id="rHp" type="text" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-9999px">
            <button class="btn sm" id="reportSend" type="button">Şikayeti Gönder</button>
            <div class="notice" id="reportOut"></div>
          </div>
          ${MD && l.category === "satilik" && l.segment !== "diger" ? (() => {
            const cr = l.segment === "vasita" ? C.credit.vehicle : C.credit;
            return `<div class="est-box">
            <b>${l.segment === "vasita" ? "Taşıt Kredisi" : "Konut Kredisi"} Taksiti</b><br>
            <small>%${cr.defaultRate} aylık faiz, %${cr.maxLtv * 100} kredi ile:</small>
            <ul class="factor-list">${cr.terms.map((t) => { const m = AI.mortgage(l.price * cr.maxLtv, cr.defaultRate, t); return `<li><span>${t >= 12 && t % 12 === 0 ? t / 12 + " yıl" : t + " ay"} vade</span><b>${fmt(Math.round(m.monthly))} ₺/ay</b></li>`; }).join("")}</ul>
          </div>`; })() : ""}
        </aside>
      </div>`;

    // Sunucu varsa görüntülenmeyi sunucuda say ve güncel değeri göster
    if (D.hasServer() && !preview) {
      D.countView(l.id).then((v) => {
        if (v != null) { totalViews = v; $("#statLine").innerHTML = statHTML(); }
      });
      // EİDS rozeti: ilan nesnesinde alan yoksa (istemci normalize süzgeci) sunucudaki ham kayda bakılır
      if (l.eidsVerified !== true) {
        D.statusOf(l.id).then((j) => {
          const v = j && (j.eidsVerified === true || (j.listing && j.listing.eidsVerified === true));
          const el = $("#eidsVerifiedBadge");
          if (v && el) el.hidden = false;
        }).catch(() => {});
      }
      const msgCard = $("#msgCard", root);
      msgCard.style.display = "";
      const meU = A.user();
      if (meU && l.ownerId && meU.uid === l.ownerId) msgCard.style.display = "none";   // kendi ilanı
      else if (meU) {
        // Üye: ad/telefon hesaptan gelir; satıcının yanıtı Hesabım › Mesajlarım'a düşer
        ["#mName", "#mPhone", "#mMail"].forEach((sel) => { const el = $(sel, root); if (el) el.parentElement.style.display = "none"; });
        $(".notice", msgCard).textContent = `${meU.name || "Hesabınız"} adına gönderilir. Satıcının yanıtını Hesabım › Mesajlarım'da görür, oradan yazışmaya devam edersiniz.`;
      } else {
        $(".notice", msgCard).innerHTML = `Bilgileriniz yalnızca ilan sahibine iletilir. <a href="giris.html?next=${encodeURIComponent("ilan.html?id=" + l.id)}">Giriş yaparsanız</a> yanıtı site içinde alırsınız.`;
      }
      $("#msgSend", root).addEventListener("click", async () => {
        const out = $("#msgOut", root), btn = $("#msgSend", root);
        const payload = {
          id: l.id, name: $("#mName", root).value.trim(),
          phone: $("#mPhone", root).value.trim(), email: $("#mMail", root).value.trim(),
          message: $("#mText", root).value.trim(), hp: $("#mHp", root).value,
        };
        if (!payload.message || (!A.user() && (!payload.name || !payload.phone))) {
          out.innerHTML = '<span style="color:var(--over)">Ad, telefon ve mesaj alanlarını doldurun.</span>';
          return;
        }
        btn.disabled = true; btn.textContent = "Gönderiliyor…";
        try {
          const r = await D.sendMessage(payload);
          if (r && r.ok) {
            out.innerHTML = r.threaded
              ? '<b style="color:var(--deal)">Mesajınız iletildi ✓</b> Yanıtı <a href="hesap.html#mesajlar">Hesabım › Mesajlarım</a>\'da göreceksiniz.'
              : '<b style="color:var(--deal)">Mesajınız iletildi ✓</b> İlan sahibi en kısa sürede size dönecek.';
            btn.textContent = "Gönderildi ✓";
            return;
          }
          out.innerHTML = `<span style="color:var(--over)">${esc((r && r.error) || "Mesaj gönderilemedi.")}</span>`;
        } catch (e) {
          out.innerHTML = '<span style="color:var(--over)">Sunucuya ulaşılamadı, lütfen tekrar deneyin.</span>';
        }
        btn.disabled = false; btn.textContent = "Mesajı Gönder";
      });
    }

    // Satıcının diğer ilanları (mağaza vitrininden ilk 4)
    if (l.ownerId && D.hasServer()) {
      fetch("api/seller?u=" + encodeURIComponent(l.ownerId)).then((r) => r.json()).then((j) => {
        const others = ((j && j.listings) || []).map(D.normalize).filter((x) => x && x.id !== l.id).slice(0, 4);
        if (!others.length) return;
        $("#sellerCard").style.display = "";
        renderCards($("#sellerGrid"), others);
      }).catch(() => {});
    }

    if ((l.priceHistory || []).length) {
      sparkline($("#priceHistChart"), l.priceHistory.map((h) => h.price).concat(l.price), "İlan fiyatı", "₺ değişimi");
    }
    if ($("#trendChart")) sparkline($("#trendChart"), AI.trend(l.city, l.district), l.city + " / " + l.district);
    renderCards($("#similarGrid"), AI.similar(l, D.all(), 4));
    $$(".photo-strip img", root).forEach((im) => im.addEventListener("click", () => {
      $("#galleryMain").innerHTML = `<img src="${safePhoto(l.photos[+im.dataset.photo])}" alt="${esc(l.title)}">`;
      $$(".photo-strip img", root).forEach((x) => x.classList.remove("sel"));
      im.classList.add("sel");
    }));
    const favBtn = $(".side-card [data-fav]", root);
    favBtn.addEventListener("click", () => {
      { const favOn = toggleFav(l.id); favBtn.innerHTML = EMLAK.icon("heart", favOn ? "on" : "") + (favOn ? " Favorilerde" : " Favorilere Ekle"); }
      $("#statLine").innerHTML = statHTML();
    });
    const rmBtn = $("#removeBtn", root);
    if (rmBtn) rmBtn.addEventListener("click", () => {
      if (confirm("Bu ilan kalıcı olarak kaldırılacak. Emin misiniz?")) {
        D.removeUserListing(l.id);
        location.href = "ilanlar.html";
      }
    });

    // Paylaş: özet metin + bağlantı (mobilde sistem paylaşımı, masaüstünde pano)
    const shareBtn = $("#shareBtn", root);
    shareBtn.addEventListener("click", async () => {
      const summary = l.segment === "vasita"
        ? `${l.title}\n${fmtPrice(l)} · ${l.year} · ${fmt(l.km)} km · ${l.fuel} · ${l.gear}\nKonum: ${l.city} / ${l.district}`
        : l.segment === "diger"
        ? `${l.title}\n${fmtPrice(l)} · ${l.kindLabel || ""}\nKonum: ${l.city} / ${l.district}`
        : `${l.title}\n${fmtPrice(l)}${l.rooms ? " · " + l.rooms : ""} · ${fmt(l.m2)} m²\nKonum: ${l.city} / ${l.district}${l.locality ? " · " + l.locality : ""}`;
      const url = canon.href;
      try {
        if (navigator.share) { await navigator.share({ title: l.title, text: summary, url }); return; }
        await navigator.clipboard.writeText(summary + "\n" + url);
        shareBtn.textContent = "Kopyalandı ✓";
        setTimeout(() => { shareBtn.textContent = "Paylaş"; }, 1800);
      } catch (e) { /* kullanıcı paylaşımı iptal etti */ }
    });
    $("#printBtn", root).addEventListener("click", () => window.print());
    // Telefonu göster: numara ilk dokunuşta açılır (toplu numara kazımaya karşı)
    const callBtn = $("#callBtn", root);
    if (callBtn) callBtn.addEventListener("click", (e) => {
      if (callBtn.dataset.shown) return;            // ikinci dokunuş: arar
      e.preventDefault();
      callBtn.dataset.shown = "1";
      callBtn.href = "tel:" + callBtn.dataset.tel;
      callBtn.innerHTML = EMLAK.icon("phone") + " " + esc(callBtn.dataset.telLabel);
    });
    // Şikayet
    const rOpen = $("#reportOpen", root);
    if (rOpen) {
      rOpen.addEventListener("click", () => { const bx = $("#reportBox", root); bx.hidden = !bx.hidden; });
      $("#reportSend", root).addEventListener("click", async () => {
        const out = $("#reportOut", root);
        const reason = $("#rReason", root).value;
        if (!reason) { out.innerHTML = '<span style="color:var(--over)">Bir neden seçin.</span>'; return; }
        try {
          const r = await D.report({ id: l.id, reason, note: $("#rNote", root).value.trim(), hp: $("#rHp", root).value });
          if (r && r.ok) {
            out.innerHTML = '<b style="color:var(--deal)">Teşekkürler, şikayetiniz alındı ✓</b> Ekibimiz ilanı inceleyecek.';
            $("#reportSend", root).disabled = true;
            return;
          }
          out.innerHTML = `<span style="color:var(--over)">${esc((r && r.error) || "Gönderilemedi.")}</span>`;
        } catch (e) { out.innerHTML = '<span style="color:var(--over)">Sunucuya ulaşılamadı.</span>'; }
      });
    }
    observeReveals(root);
  }

  // ── İlan ver ────────────────────────────────────────────────────────────
  function pageIlanVer() {
    // Sunucu varsa ilan vermek üyelik ister (yönetici oturumu hariç):
    // giriş yoksa form gizlenir, üyelik kapısı gösterilir.
    const me = A.user();
    if (D.hasServer() && !me && !adminToken()) {
      $("#ilanVerGate").style.display = "";
      $("#ilanVerForm").style.display = "none";
      const wizEl = $("#catWizard");
      if (wizEl) wizEl.style.display = "none";   // kategori seçici de kapanır
      const stEl = $("#studio");
      if (stEl) stEl.style.display = "none";     // AI stüdyosu da kapanır
      const stepsEl = $("#ivSteps");
      if (stepsEl) stepsEl.style.display = "none";
      const ph = $(".page-head p");
      if (ph) ph.textContent = "İlan vermek için ücretsiz hesabınızla giriş yapın.";
      return;
    }
    if (D.hasServer()) {
      const ph = $(".page-head p");
      if (ph) ph.textContent = adminToken()
        ? "Yönetici oturumu açık: yayınladığınız ilanlar onay beklemeden herkese açılır."
        : "Bilgileri girin; dilerseniz fiyatı, başlığı ve açıklamayı yapay zekâ önersin. İlanınız yönetici onayından sonra tüm ziyaretçilere yayınlanır.";
    }
    fillCitySelect($("#pCity"), false);
    fillDistrictSelect($("#pDistrict"), $("#pCity").value, false);
    $("#pCity").addEventListener("change", () => fillDistrictSelect($("#pDistrict"), $("#pCity").value, false));
    $("#pSeg").innerHTML = D.segments.map((sg) => `<option value="${sg.segment}">${esc(sg.label)}</option>`).join("");
    fillKindSelect($("#pKind"), "emlak");
    $("#featBoxes").innerHTML = Object.keys(C.valuation.features)
      .map((f) => `<label><input type="checkbox" value="${esc(f)}"> ${esc(f)}</label>`).join("");
    $("#pBrand").innerHTML = D.brands.map((b) => `<option>${esc(b)}</option>`).join("");
    $("#pFuel").innerHTML = C.vehicles.fuels.map((x) => `<option>${esc(x)}</option>`).join("");
    $("#pGear").innerHTML = C.vehicles.gears.map((x) => `<option>${esc(x)}</option>`).join("");
    function fillPModels() {
      $("#pModel").innerHTML = D.modelsOf($("#pBrand").value).map((m) => `<option>${esc(m)}</option>`).join("");
    }
    fillPModels();
    $("#pBrand").addEventListener("change", fillPModels);

    // Segment geçişi (Taşınmaz / Araç)
    function syncSegmentUI() {
      const seg = $("#pSeg").value;
      $$(".p-emlak").forEach((el) => { el.style.display = seg === "emlak" ? "" : "none"; });
      $$(".p-vasita").forEach((el) => { el.style.display = seg === "vasita" ? "" : "none"; });
      const kindEl = $("#pKind");
      if (kindEl && kindEl.dataset.seg !== seg) { fillKindSelect(kindEl, seg); kindEl.dataset.seg = seg; }
      syncKindFields();
      // "Diğer" segmentinde piyasa verisi yok → AI fiyat önerisi anlamsız.
      const sug = $("#suggestBtn");
      if (sug) sug.style.display = seg === "diger" ? "none" : "";   // düğme yalnız piyasa verisi açıkken HTML'e eklenir
      const sugOut = $("#suggestOut");
      if (sugOut && seg === "diger") { sugOut.textContent = ""; sugOut.hidden = true; }
    }
    // Türe özel alanlar (arsada ada/parsel/imar, konutta kat/ısıtma/aidat…)
    function syncKindFields() {
      const wrap = $("#kindFieldsWrap");
      if (!wrap) return;
      const kind = $("#pKind").value;
      const defs = renderKindFields($("#kindFields"), kind, null, (f) => f.section !== "tapu");
      const tapuDefs = renderKindFields($("#tapuFields"), kind, null, (f) => f.section === "tapu");
      wrap.style.display = defs.length ? "" : "none";
      $("#tapuWrap").style.display = tapuDefs.length ? "" : "none";
      const seg0 = $("#pSeg").value;
      $("#fsMainTitle").textContent = seg0 === "vasita" ? "Araç bilgileri" : seg0 === "diger" ? "İlan bilgileri" : (LAND.indexOf(kind) >= 0 ? "Arazi bilgileri" : "Taşınmaz bilgileri");
      // Arsa/arazide oda ve bina yaşı sorulmaz (ai.js ile aynı kural)
      const arazi = LAND.indexOf(kind) >= 0;
      [["#pRooms", arazi], ["#pAge", arazi], ["#pM2Net", arazi]].forEach(([sel, gizle]) => {
        const el = $(sel);
        if (el && el.parentElement) el.parentElement.style.display = gizle ? "none" : "";
      });
      const m2Label = $("#pM2") && $("#pM2").parentElement.querySelector("label");
      if (m2Label) m2Label.innerHTML = (arazi ? "Yüz Ölçümü (m²)" : "Alan (m²)") + ' <span class="req">*</span>';
    }
    $("#pKind").addEventListener("change", syncKindFields);
    $("#pSeg").addEventListener("change", syncSegmentUI);
    // Yetki belgesi: yalnız emlak + emlak ofisi ilanında sorulur; son girilen hatırlanır
    function syncLicense() {
      const on = $("#pSeg").value === "emlak" && $("#pSellerType").value === "ofis";
      $("#pLicenseWrap").hidden = !on;
      $("#licenseHint").hidden = !on;
      syncEidsInfo();
      if (on && !$("#pLicense").value) { try { $("#pLicense").value = localStorage.getItem("emlakai.license") || ""; } catch (e) { /* depolama kapalı */ } }
    }
    // EİDS bilgi notu (emlak + araç) ve "diğer" kategorisinde yayın kapalı notu; kullanıcı e-Devlet doğrulaması yapmadıysa uyarı
    const EIDS_NOTE = {
      emlak: "İlanınız, e-Devlet (EİDS) yetki doğrulaması olumlu sonuçlandığında yayınlanır. Konum (il, ilçe, mahalle, ada, parsel) bilgileri EİDS'den gelen bilgiyle güncellenir ve değiştirilemez.",
      vasita: "İlanınız, e-Devlet (EİDS) yetki doğrulaması olumlu sonuçlandığında yayınlanır. Araç (marka, model, yıl) bilgileri EİDS'den gelen bilgiyle güncellenir ve değiştirilemez.",
      diger: "Bu kategoride ilan yayını şimdilik kapalıdır; ilanınız taslak olarak kaydedilir.",
    };
    function syncEidsInfo() {
      const seg = $("#pSeg").value;
      const info = $("#eidsInfo");
      if (info) {
        info.hidden = !D.hasServer() || !EIDS_NOTE[seg];
        info.innerHTML = EIDS_NOTE[seg] ? EMLAK.icon(seg === "diger" ? "info" : "shield") + " " + esc(EIDS_NOTE[seg]) +
          (seg === "diger" ? "" : ' <a href="eids.html" target="_blank" rel="noopener">Nasıl çalışır?</a>') : "";
      }
      const pn = $("#ivPrevNote");
      if (pn && D.hasServer()) pn.textContent = seg === "diger" ? EIDS_NOTE.diger
        : "İlanınız kaydedilir ve e-Devlet (EİDS) yetki doğrulaması olumlu sonuçlandığında yayınlanır. Durumunu Hesabım › İlanlarım'dan izleyebilirsiniz.";
      const warn = $("#eidsUserWarn");
      if (warn) {
        const u = A.user();
        const need = D.hasServer() && u && u.eids && u.eids.verified !== true && (seg === "emlak" || seg === "vasita");
        warn.hidden = !need;
        warn.innerHTML = need ? `${EMLAK.icon("warn")} <b>e-Devlet (EİDS) kimlik doğrulamanız henüz yapılmadı.</b> İlanınızı yine doldurup taslak olarak kaydedebilirsiniz; yayınlanabilmesi için önce doğrulamayı tamamlayın. <a href="hesap.html#profil">Hesabım › Doğrulamalar</a>` : "";
      }
    }
    $("#pSellerType").addEventListener("change", syncLicense);
    $("#pSeg").addEventListener("change", syncLicense);
    $("#pLicense").addEventListener("change", () => { try { localStorage.setItem("emlakai.license", $("#pLicense").value.replace(/\D/g, "")); } catch (e) { /* depolama kapalı */ } });
    syncLicense();
    syncSegmentUI();

    // ── ADIM ADIM KATEGORİ SEÇİCİ ────────────────────────────────────────
    // Form 30+ alan taşıyabiliyor; hepsini birden göstermek yerine önce
    // kategori sorulur (İlan Türü → Kategori → Tür → Durum), sonra YALNIZCA
    // o türe ait alanlarla form açılır. Seçimler gizlenen #pSeg/#pKind/#pCat
    // alanlarına yazılır — formun geri kalanı değişmeden çalışmaya devam eder.
    // Stüdyo kategoriyi kendisi bulduysa formu doğrudan açar (wizardApi.goForm);
    // bulamadıysa sihirbazı açar ve seçim bitince stüdyo verisi forma dolar.
    let wizardApi = null;
    let pendingStudio = null;
    let autoPublish = false;     // stüdyodaki "Önizlemeye geç"
    (function katalogSihirbazi() {
      const wiz = $("#catWizard");
      const form = $("#ilanVerForm");
      if (!wiz || !form) return;
      const secim = { segment: "", group: "", kind: "", category: "" };
      const liste = (el, items, secili, onPick, bosMetin) => {
        // Sırası gelmemiş sütun mobilde gizlenir (sayfa uzamasın)
        if (el.parentElement) el.parentElement.classList.toggle("pick-col--bos", !items.length);
        if (!items.length) {
          el.innerHTML = `<li class="pick-empty">${esc(bosMetin || "Önceki adımı seçin")}</li>`;
          return;
        }
        el.innerHTML = items.map((it) =>
          `<li role="option" tabindex="0" data-v="${esc(it.v)}" aria-selected="${it.v === secili}">${esc(it.t)}</li>`).join("");
        $$("li[data-v]", el).forEach((li) => {
          const sec = () => onPick(li.dataset.v);
          li.addEventListener("click", sec);
          li.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); sec(); } });
        });
      };
      const gruplar = () => (secim.segment ? D.groupsOf(secim.segment) : []);
      const turler = () => {
        const g = gruplar().find((x) => x.label === secim.group);
        return g ? g.kinds : [];
      };
      function ciz() {
        liste($("#wzSeg"), D.segments.map((sg) => ({ v: sg.segment, t: sg.label })), secim.segment,
          (v) => { secim.segment = v; secim.group = secim.kind = secim.category = ""; ciz(); });
        liste($("#wzGroup"), gruplar().map((g) => ({ v: g.label, t: g.label })), secim.group,
          (v) => { secim.group = v; secim.kind = secim.category = ""; ciz(); }, "İlan türünü seçin");
        liste($("#wzKind"), turler().map((k) => ({ v: k.kind, t: k.label })), secim.kind,
          (v) => { secim.kind = v; secim.category = ""; ciz(); }, "Kategori seçin");
        liste($("#wzCat"), secim.kind ? [{ v: "satilik", t: "Satılık" }, { v: "kiralik", t: "Kiralık" }] : [],
          secim.category, (v) => { secim.category = v; ciz(); }, "Tür seçin");
        $("#wzDone").classList.toggle("on", !!secim.category);
        const yol = [
          D.segments.find((x) => x.segment === secim.segment),
          secim.group ? { label: secim.group } : null,
          turler().find((k) => k.kind === secim.kind),
          secim.category ? { label: secim.category === "satilik" ? "Satılık" : "Kiralık" } : null,
        ].filter(Boolean).map((x) => esc(x.label));
        $("#wzCrumb").innerHTML = yol.length ? yol.map((x, i) => (i === yol.length - 1 ? `<b>${x}</b>` : x)).join(" › ") : "Bir kategori seçerek başlayın.";
      }
      function formaGec() {
        $("#pSeg").value = secim.segment;
        $("#pSeg").dispatchEvent(new Event("change"));
        $("#pKind").value = secim.kind;
        $("#pKind").dispatchEvent(new Event("change"));
        $("#pCat").value = secim.category;
        // Kategori bilgisi üstteki şeritte durur; form ızgarasında tekrar etmez.
        [["#pSeg", 1], ["#pKind", 1], ["#pCat", 1]].forEach(([sel]) => {
          const el = $(sel);
          if (el && el.parentElement) el.parentElement.style.display = "none";
        });
        $("#formCrumbText").innerHTML = $("#wzCrumb").innerHTML;
        wiz.style.display = "none";
        form.style.display = "";
        setStep(2);
        basMetni(false);
        const st = $("#studio");
        if (st) st.style.display = "none";
        window.scrollTo({ top: form.offsetTop - 70, behavior: "smooth" });
        if (pendingStudio) { const p = pendingStudio; pendingStudio = null; applyStudio(p); }
      }
      // Sayfa açıklaması adıma göre değişir
      const basMetni = (adim1) => {
        const ph = $(".page-head p");
        if (!ph) return;
        ph.textContent = adim1
          ? "Önce ilanınızın kategorisini seçin; ardından yalnızca o türe ait alanlar sorulur."
          : (adminToken()
            ? "Yönetici oturumu açık: yayınladığınız ilanlar onay beklemeden herkese açılır."
            : "Bilgileri girin; dilerseniz fiyatı, başlığı ve açıklamayı yapay zekâ önersin. İlanınız yönetici onayından sonra tüm ziyaretçilere yayınlanır.");
      };
      // Açılışta stüdyo görünür; sihirbaz "Formu kendim dolduracağım" ile açılır
      const ph0 = $(".page-head p");
      if (ph0) ph0.textContent = "Bilgilerinizi karışık halde AI İlan Stüdyosu'na verin ya da formu adım adım kendiniz doldurun. İlanınız yönetici onayına gönderilir; ilan yayınlama kapalıyken taslak olarak bekler.";
      $("#wzGo").addEventListener("click", formaGec);
      $("#crumbChange").addEventListener("click", () => {
        form.style.display = "none";
        wiz.style.display = "";
        setStep(1);
        basMetni(true);
        window.scrollTo({ top: wiz.offsetTop - 70, behavior: "smooth" });
      });
      ciz();
      wizardApi = {
        // Kategori biliniyorsa sihirbaz atlanır, form açılır
        goForm(seg, kind, cat) {
          const g = D.groupsOf(seg).find((x) => x.kinds.some((k) => k.kind === kind));
          Object.assign(secim, { segment: seg, group: g ? g.label : "", kind, category: cat });
          ciz();
          formaGec();
        },
        // Eksik kategori: sihirbaz bilinen kısımla açılır
        open(seg, kind) {
          const g = seg && kind ? D.groupsOf(seg).find((x) => x.kinds.some((k) => k.kind === kind)) : null;
          Object.assign(secim, { segment: seg || "", group: g ? g.label : "", kind: g ? kind : "", category: "" });
          ciz();
          form.style.display = "none";
          wiz.style.display = "";
          basMetni(true);
          window.scrollTo({ top: wiz.offsetTop - 70, behavior: "smooth" });
        },
      };
    })();

    // Hesap bilgileri ön-doldurulur (kullanıcı değiştirebilir)
    if (me) {
      if (!$("#pSellerName").value) $("#pSellerName").value = me.name || "";
      if (!$("#pPhone").value && me.phone) $("#pPhone").value = me.phone.display || "";
    }

    // Fotoğraf yükleme: kurallar config.upload'tan; atlanan her dosya bildirilir
    const photos = [];
    const pInput = $("#pPhotos");
    pInput.accept = photoAccept();
    const pLabel = document.querySelector('label[for="pPhotos"]');
    if (pLabel) pLabel.textContent = `Fotoğraflar (en fazla ${UP_MAX} adet · ${UP_LABEL})`;
    function photoStatus(errors) {
      const el = $("#photoStatus");
      if (!el) return;
      el.innerHTML = `<span>${esc(photoRuleText(photos.length))}</span>` +
        ((errors && errors.length)
          ? `<ul style="margin:8px 0 0 18px;color:var(--over)">${errors.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`
          : "");
    }
    pInput.addEventListener("change", async (e) => {
      const files = Array.from(e.target.files || []);
      e.target.value = "";
      const el = $("#photoStatus");
      if (el) el.textContent = "Fotoğraflar işleniyor…";
      const errors = await addPhotoFiles(files, photos, renderPhotoPreview);
      renderPhotoPreview();
      photoStatus(errors);
    });
    photoStatus();
    // Önizleme: ilk fotoğraf KAPAKTIR; oklarla sıra değişir, ★ kapak yapar.
    function renderPhotoPreview() {
      $("#photoPreview").innerHTML = photos.map((p, i) =>
        `<figure class="po-item${i === 0 ? " is-cover" : ""}"><img src="${safePhoto(p)}" alt="Fotoğraf ${i + 1}">
         ${i === 0 ? '<span class="po-cover">Kapak</span>' : ""}
         <button type="button" class="po-rm" data-rm="${i}" aria-label="Fotoğraf ${i + 1}'i kaldır">✕</button>
         <div class="po-bar">
           <button type="button" data-mv="${i}" data-d="-1" aria-label="Sola taşı"${i === 0 ? " disabled" : ""}>◀</button>
           ${i ? `<button type="button" data-cv="${i}" aria-label="Kapak yap">${EMLAK.icon("star")}</button>` : ""}
           <button type="button" data-mv="${i}" data-d="1" aria-label="Sağa taşı"${i === photos.length - 1 ? " disabled" : ""}>▶</button>
         </div></figure>`).join("");
      $$("#photoPreview [data-rm]").forEach((b) => b.addEventListener("click", () => {
        photos.splice(+b.dataset.rm, 1);
        renderPhotoPreview();
        photoStatus();
      }));
      $$("#photoPreview [data-mv]").forEach((b) => b.addEventListener("click", () => {
        const i = +b.dataset.mv, j = i + +b.dataset.d;
        if (j < 0 || j >= photos.length) return;
        [photos[i], photos[j]] = [photos[j], photos[i]];
        renderPhotoPreview();
      }));
      $$("#photoPreview [data-cv]").forEach((b) => b.addEventListener("click", () => {
        photos.unshift(photos.splice(+b.dataset.cv, 1)[0]);
        renderPhotoPreview();
      }));
    }

    // Alanlar iki kapsayıcıdadır (yapı bilgileri + tapu bölümü); taşınmaz numarası yalnız rakama indirilir
    function collectDetails() {
      const d = Object.assign({}, collectKindFields($("#kindFields")), collectKindFields($("#tapuFields")));
      if (d.tasinmazNo != null) { const c = D.cleanTapuNo(d.tasinmazNo); if (c) d.tasinmazNo = c; else delete d.tasinmazNo; }
      return d;
    }
    function collect() {
      const seg = $("#pSeg").value;
      const sellerType = $("#pSellerType").value;
      const sellerName = $("#pSellerName").value.trim() || (sellerType === "ofis" ? "Emlak Ofisi" : "Sahibinden");
      const base = {
        // Türe özel alanlar (config.fieldDefs) — boş bırakılanlar yazılmaz
        details: collectDetails(),
        segment: seg,
        category: $("#pCat").value,
        city: $("#pCity").value, district: $("#pDistrict").value,
        price: +$("#pPrice").value || 0,
        title: $("#pTitle").value.trim(),
        desc: $("#pDesc").value.trim(),
        photos: photos.slice(),
        featured: $("#pFeatured").checked,
        seller: { name: sellerName, type: sellerType,
          license: sellerType === "ofis" ? ($("#pLicense").value || "").replace(/\D/g, "") || undefined : undefined },
        phone: normPhone($("#pPhone").value),
        locality: ($("#pLocality").value || "").trim().slice(0, 120) || undefined,
      };
      if (seg === "vasita") {
        // Seçilen araç türü korunur (eskiden her araç "Otomobil" kaydediliyordu:
        // motosiklet, SUV, karavan ilanları yanlış kategoriye düşüyordu)
        const vKind = $("#pKind").value || "otomobil";
        return Object.assign(base, {
          kind: vKind, kindLabel: (D.kinds.find((k) => k.kind === vKind) || {}).label || "Otomobil",
          brand: $("#pBrand").value, model: $("#pModel").value,
          year: +$("#pYear").value || 0, km: +$("#pKm").value || 0,
          fuel: $("#pFuel").value, gear: $("#pGear").value,
          m2: null, rooms: null, bath: null, age: null,
          floorPos: null, floor: null, totalFloors: null, heating: null,
          features: [],
        });
      }
      const kind = $("#pKind").value;
      const kindLabel = (D.kinds.find((k) => k.kind === kind) || {}).label || kind;
      // "Diğer" segmenti: gayrimenkul alanları sorulmaz, boş geçilir.
      if (seg === "diger") {
        return Object.assign(base, {
          kind, kindLabel,
          m2: null, rooms: null, bath: null, age: null, floorPos: null,
          floor: null, totalFloors: null, heating: null, features: [],
        });
      }
      return Object.assign(base, {
        kind, kindLabel,
        m2: +$("#pM2").value || 0,
        m2Net: LAND.indexOf(kind) >= 0 ? undefined : (+$("#pM2Net").value || undefined),
        rooms: LAND.indexOf(kind) >= 0 ? null : $("#pRooms").value || null,
        // Boş bırakılan bina yaşı null kalır ("Sıfır bina" varsayılmaz,
        // değerlemeye yaş katsayısı uygulanmaz)
        age: LAND.indexOf(kind) >= 0 || $("#pAge").value === "" ? null : Math.max(0, +$("#pAge").value || 0),
        // Banyo, ısıtma ve kat bilgisi türe özel alanlardan (details) gelir;
        // varsayılan DEĞER UYDURULMAZ. Değerleme kat konumu katsayısını
        // kullandığı için "Bulunduğu Kat" seçimi floorPos'a çevrilir.
        bath: base.details.banyoSayisi || null,
        floorPos: floorPosOf(base.details.katNo),
        floor: null, totalFloors: base.details.binaKat || null,
        heating: base.details.isitma || null,
        features: $$("#featBoxes input:checked").map((i) => i.value),
      });
    }

    // Doğrulama: ilk hatalı alanı `bad` selector'ıyla işaretler (showError odaklar).
    // soft=true: AI önerisi / yazarı için yalnız konum ve ölçü bilgisi aranır (zorunlu belgeler değil).
    let bad = null;
    function validate(l, soft) {
      const fail = (msg, sel) => { bad = sel || null; return msg; };
      bad = null;
      if (!l.district) return fail("Lütfen ilçe seçin.", "#pDistrict");
      if (!l.price && !soft) return fail("Fiyat girin (ya da “AI fiyat önerisi al”ı kullanın).", "#pPrice");
      if (l.segment === "diger") {
        if ($("#pPhone").value.trim() && !l.phone) return fail("Telefon numarası geçersiz görünüyor (örn. 05XX XXX XX XX).", "#pPhone");
        return null;   // sade form: başlık/fiyat/konum yeterli
      }
      if (l.segment === "vasita") {
        if (!l.brand || !l.model) return fail("Marka ve model seçin.", "#pBrand");
        if (!l.year || l.year < C.vehicles.minYear || l.year > new Date().getFullYear() + 1) return fail("Geçerli bir model yılı girin.", "#pYear");
        if (l.km == null || l.km < 0) return fail("Geçerli bir kilometre girin.", "#pKm");
      } else {
        if (!l.m2 || l.m2 < 10) return fail(LAND.indexOf(l.kind) >= 0 ? "Geçerli bir yüz ölçümü (m²) girin." : "Geçerli bir m² girin.", "#pM2");
        if (l.m2Net && l.m2Net > l.m2) return fail("Net alan brüt alandan büyük olamaz.", "#pM2Net");
        if (soft) return null;
        // ZORUNLU ALANLAR (config.fieldDefs[].required): taşınmaz numarası vb.
        for (const f of D.requiredFields(l.kind)) {
          const el = $("#kf_" + f.key);
          const raw = el ? (el.value || "").trim() : "";
          if (!raw) return fail(`${f.label} zorunludur. ${f.hint ? f.hint.split(".")[0] + "." : ""}`, "#kf_" + f.key);
          if (f.key === "tasinmazNo" && !D.cleanTapuNo(raw)) {
            return fail("Taşınmaz numarası yalnız rakamlardan oluşmalı ve 5–12 haneli olmalı (örn. 103555719).", "#kf_tasinmazNo");
          }
        }
        // Taşınmaz Ticareti Hakkında Yönetmelik: emlak işletmesi ilanında yetki belgesi no zorunlu
        if (l.seller.type === "ofis" && !/^\d{5,12}$/.test(l.seller.license || "")) {
          return fail("Emlak ofisi ilanlarında Yetki Belgesi Numarası zorunludur (yalnız rakam).", "#pLicense");
        }
      }
      if (soft) return null;
      if ($("#pPhone").value.trim() && !l.phone) return fail("Telefon numarası geçersiz görünüyor (örn. 05XX XXX XX XX).", "#pPhone");
      return null;
    }
    // Hata gösterimi: kırmızı bant + ilgili alan işaretlenip odaklanır
    function showError(msg, box) {
      const el = $(box || "#ivError");
      $$(".invalid").forEach((x) => x.classList.remove("invalid"));
      el.className = "iv-error";
      el.textContent = msg;
      el.hidden = false;
      const f = bad ? $(bad) : null;
      if (f) { f.classList.add("invalid"); try { f.focus({ preventScroll: true }); } catch (e) { /* odak yok */ } }
      (f || el).scrollIntoView({ behavior: "smooth", block: "center" });
    }
    function ivNote(html) {            // olumlu bilgi bandı (stüdyodan aktarıldı vb.)
      const el = $("#ivError");
      el.className = "iv-error iv-ok";
      el.innerHTML = html;
      el.hidden = false;
    }
    document.addEventListener("input", (e) => {
      if (e.target.classList && e.target.classList.contains("invalid")) e.target.classList.remove("invalid");
    });

    // AI fiyat önerisi
    if ($("#suggestBtn")) $("#suggestBtn").addEventListener("click", () => {
      const l = collect();
      const out = $("#suggestOut");
      out.hidden = false;
      // Fiyat boşken de çalışmalı: yalnız konum ve alan/araç bilgisi gerekir
      l.price = l.price || 1;
      const err = validate(l);
      if (err && bad !== "#pPrice") { out.innerHTML = `<span style="color:var(--over)">${esc(err)}</span>`; return; }
      const est = AI.estimate(l);
      if (!est) { out.textContent = "Bu seçim için piyasa verisi bulunamadı."; return; }
      out.innerHTML = `AI fiyat önerisi: <b>${fmt(est.low)} – ${fmt(est.high)} ₺${priceSuffix(l)}</b> (orta nokta ${fmt(est.mid)} ₺). Hızlı satış için bandın altını, pazarlık payı için üstünü seçebilirsiniz.`;
      if (!$("#pPrice").value) $("#pPrice").value = est.mid;
    });

    function autoTitle(l) {
      const catLabel = l.category === "satilik" ? "Satılık" : "Kiralık";
      if (l.segment === "vasita") return `${l.year} ${l.brand} ${l.model} ${catLabel}`;
      return `${l.district} ${l.rooms ? l.rooms + " " : ""}${catLabel} ${l.kindLabel}` + ((l.features || []).includes("Deniz Manzarası") ? " — Deniz Manzaralı" : "");
    }

    // AI başlık + açıklama
    $("#writeBtn").addEventListener("click", () => {
      const l = collect();
      const err = validate(l, true);
      if (err) { showError(err); return; }
      l.id = "TMP" + Date.now();
      $("#pTitle").value = autoTitle(l);
      $("#pDesc").value = AI.describe(l);
    });

    // ── ADIMLAR: 1 Kategori · 2 İlan Detayları · 3 Önizleme · 4 Yayında ────
    // 1-2 arası geçişi sihirbaz/stüdyo yönetir; 3 ve 4 burada.
    function setStep(n) {
      $$("#ivSteps li").forEach((li) => {
        const k = +li.dataset.s;
        li.classList.toggle("on", k === n);
        li.classList.toggle("done", k < n);
      });
      $("#ivPreview").hidden = n !== 3;
      $("#ivDone").hidden = n !== 4;
      if (n === 3 || n === 4) $("#ilanVerForm").style.display = "none";
      else if (n === 2) $("#ilanVerForm").style.display = "";
    }
    // Yönetici/yönetici üye: öne çıkarma kutusu yalnız onlara (üye için etkisizdi, karışıklık yaratıyordu)
    if (adminToken() || (me && me.role === "admin")) $("#pFeaturedWrap").hidden = false;


    // Önizleme: ilan sayfasındaki görünümün özeti + hazırlık denetimi (engelleyici değil)
    function buildPreview(l) {
      const photos = (l.photos || []).filter((x) => safePhoto(x));
      const title = l.title || autoTitle(l);
      const desc = l.desc || (() => { l.id = l.id || "TMP"; return AI.describe(l); })();
      const catLabel = l.category === "satilik" ? "Satılık" : "Kiralık";
      const facts = [["İlan Türü", `${catLabel} ${l.kindLabel}`], ["Konum", [l.city, l.district, l.locality].filter(Boolean).join(" / ")]];
      if (l.segment === "vasita") {
        facts.push(["Araç", [l.year, l.brand, l.model].filter(Boolean).join(" ")], ["Kilometre", fmt(l.km) + " km"], ["Yakıt / Vites", [l.fuel, l.gear].filter(Boolean).join(" · ")]);
      } else if (l.segment === "emlak") {
        facts.push(["Alan", fmt(l.m2) + " m²" + (l.m2Net ? ` (net ${fmt(l.m2Net)} m²)` : "")]);
        if (l.rooms) facts.push(["Oda", l.rooms]);
        if (l.age != null) facts.push(["Bina Yaşı", l.age === 0 ? "Sıfır" : String(l.age)]);
      }
      Object.keys(l.details || {}).forEach((k) => {
        const v = l.details[k];
        facts.push([D.fieldLabel(k), k === "tasinmazNo" ? `Beyan edildi (${D.maskTapuNo(v)})` : v === true ? "Var" : String(v)]);
      });
      if ((l.features || []).length) facts.push(["Özellikler", l.features.join(", ")]);
      facts.push(["İlanı Veren", l.seller.type === "ofis" ? `${l.seller.name} (Emlak Ofisi${l.seller.license ? " · Yetki No " + l.seller.license : ""})` : l.seller.name]);
      const checks = [
        [true, "Zorunlu alanlar tamam"],
        [photos.length >= 4, photos.length >= 4 ? `${photos.length} fotoğraf` : `Fotoğraf ${photos.length}/4 — en az 4 öneririz`],
        [(l.desc || "").length >= 120, (l.desc || "").length >= 120 ? "Açıklama ayrıntılı" : "Açıklama kısa/boş — otomatik yazılacak"],
        [!!l.phone || !!(A.user() && A.user().phone), "İletişim telefonu"],
      ];
      const b = l.price && l.segment !== "diger" ? AI.priceBadge(Object.assign({}, l, { id: l.id || "TMP" })) : null;
      if (b) checks.push([b.key !== "ustu", b.key === "ustu" ? `Fiyat piyasanın %${b.pct} üstünde` : "Fiyat piyasa bandında"]);
      $("#ivPrevBody").innerHTML = `
        <div class="ivp-media">
          ${photos[0] ? `<img class="ivp-cover" src="${safePhoto(photos[0])}" alt="Kapak fotoğrafı">` : '<div class="ivp-nophoto">Fotoğraf eklenmedi</div>'}
          ${photos.length > 1 ? `<div class="ivp-thumbs">${photos.slice(1, 7).map((x, i) => `<img src="${safePhoto(x)}" alt="Fotoğraf ${i + 2}">`).join("")}</div>` : ""}
        </div>
        <div class="ivp-info">
          <div class="ivp-price">${fmt(l.price)} ₺${priceSuffix(l)}</div>
          <h3>${esc(title)}</h3>
          <dl class="ivp-facts">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>
          <div class="ivp-desc desc-text">${esc(desc)}</div>
        </div>
        <aside class="ivp-check"><b>Yayına hazırlık</b>
          <ul>${checks.map(([ok, t]) => `<li class="${ok ? "ok" : "warn"}">${ok ? "✓" : "!"} ${esc(t)}</li>`).join("")}</ul>
          <button class="link-ai" id="ivPrevEdit" type="button">Bilgileri düzenle</button>
        </aside>`;
      $("#ivPrevEdit").addEventListener("click", () => setStep(2));
    }
    $("#toPreview").addEventListener("click", () => {
      const l = collect();
      const err = validate(l);
      if (err) { setStep(2); showError(err); return; }
      $("#ivError").hidden = true;
      $("#ivError2").hidden = true;
      buildPreview(l);
      setStep(3);
      window.scrollTo({ top: $("#ivSteps").offsetTop - 20, behavior: "smooth" });
    });
    $("#backEdit").addEventListener("click", () => { setStep(2); window.scrollTo({ top: $("#ilanVerForm").offsetTop - 70, behavior: "smooth" }); });

    // Gönder — sunucu varsa oraya gönderilir (onaylı yayın akışı); statik yayında cihaz-yerel kayda düşer.
    $("#publishBtn").addEventListener("click", async () => {
      const l = collect();
      const err = validate(l);
      if (err) { setStep(2); showError(err); return; }
      l.title = l.title || autoTitle(l);
      l.desc = l.desc || null;
      const e2 = (msg) => { const el = $("#ivError2"); el.className = "iv-error"; el.textContent = msg; el.hidden = false; el.scrollIntoView({ behavior: "smooth", block: "center" }); };
      if (D.hasServer()) {
        const btn = $("#publishBtn");
        btn.disabled = true; btn.textContent = "Gönderiliyor…";
        try {
          const r = await D.submit(l, adminToken());
          if (r && r.ok) {
            if (r.status === "active" && !r.photoWarning) { location.href = "ilan.html?id=" + encodeURIComponent(r.id); return; }
            // Sunucu bazı fotoğrafları kaydedemediyse SESSİZ kalma, söyle
            const warn = r.photoWarning ? `<p class="iv-error">${EMLAK.icon("warn")} ${esc(r.photoWarning)}</p>` : "";
            // Sonuç ekranı sunucunun EİDS durumuna göre yazılır (r.eids.state); kilit kapalıysa "taslak" metni
            const locked = (r.publishEnabled === false) || (r.publishEnabled == null && window.EMLAK_STATUS && window.EMLAK_STATUS.publishEnabled === false);
            const est = r.eids && r.eids.state;
            const live = r.status === "active";
            let head = "İlanınız alındı", body = "";
            if (live) head = "İlanınız yayında";
            else if (l.segment === "diger") {
              head = "İlanınız taslak olarak kaydedildi";
              body = `<p>${esc(EIDS_NOTE.diger)} Hesabım › İlanlarım'dan önizleyebilir, düzenleyebilirsiniz.</p>`;
            } else if (locked) {
              head = "İlanınız taslak olarak alındı";
              body = "<p><b>İlanınız taslak olarak kaydedildi.</b> İlan yayınlama, EİDS entegrasyonu tamamlanana kadar kapalıdır; yayına alınabilir hâle gelince size ulaşılacaktır (yayın garantisi değildir). Hesabım › İlanlarım'dan önizleyebilir, düzenleyebilirsiniz.</p>" +
                (est === "KULLANICI_KODU_GEREKLI" ? '<p>Hazırlık için e-Devlet (EİDS) kimlik doğrulamanızı <a href="hesap.html#profil">Hesabım › Doğrulamalar</a> bölümünden şimdiden yapabilirsiniz.</p>' : "");
            } else if (est === "KULLANICI_KODU_GEREKLI") {
              head = "e-Devlet doğrulaması gerekli";
              body = `<p>İlanınız kaydedildi; yayınlanabilmesi için e-Devlet (EİDS) kimlik doğrulamanızı tamamlamanız gerekiyor. Doğrulamadan sonra Hesabım › İlanlarım'dan yetki sorgusunu başlatabilirsiniz.</p>
                <p><button class="btn" id="ivDoneEids" type="button">${EMLAK.icon("shield")} e-Devlet ile doğrula</button></p>
                <p class="notice" id="ivDoneOut" role="status" hidden></p>`;
            } else if (est === "EIDS_BEKLIYOR") {
              head = "İlanınız alındı — EİDS doğrulaması bekleniyor";
              body = "<p>e-Devlet (EİDS) yetki sorgusu arka planda yapılıyor. Olumlu sonuçlanırsa ilanınız yayınlanır; sonucu Hesabım › İlanlarım'dan ve bildirimlerinizden izleyebilirsiniz.</p>";
            } else if (est) {
              const inf = eidsStateInfo({ status: r.status, eidsCheck: { state: est } });
              body = `<p>EİDS durumu: <b>${esc(inf ? inf.text : est)}</b>. Ayrıntıyı ve yapmanız gerekeni Hesabım › İlanlarım'da görebilirsiniz.</p>`;
            } else {
              body = "<p>İlanınız, e-Devlet (EİDS) yetki doğrulaması olumlu sonuçlandığında yayına girer. Durumunu Hesabım › İlanlarım'dan izleyebilir, ilanı önizleyip düzenleyebilirsiniz.</p>";
            }
            $("#ivDoneBody").innerHTML = `
              <div class="ivd-check" aria-hidden="true">${EMLAK.icon("check")}</div>
              <h2>${esc(head)}</h2>
              <p>İlan numaranız <b>${esc(r.id)}</b>${r.photosSaved ? ` · ${esc(r.photosSaved)} fotoğraf yüklendi` : ""}.</p>
              ${body}
              ${warn}
              <div class="iv-actions" style="justify-content:center">
                <a class="btn" href="hesap.html">İlanlarım</a>
                <a class="btn ghost" href="ilan.html?id=${encodeURIComponent(r.id)}">İlanı ${live ? "gör" : "önizle"}</a>
                <a class="btn ghost" href="ilan-ver.html">Yeni ilan ver</a>
              </div>`;
            { const eb = $("#ivDoneEids"); if (eb) eb.addEventListener("click", () => eidsStart($("#ivDoneOut"), eb)); }
            setStep(4);
            window.scrollTo({ top: $("#ivSteps").offsetTop - 20, behavior: "smooth" });
            return;
          }
          if (r && r.error && /giriş/i.test(r.error)) { location.href = "giris.html?next=ilan-ver.html"; return; }
          // Sunucu doğrulaması (ör. taşınmaz numarası, yetki belgesi) → formda ilgili alanı göster
          if (r && r.error && /taşınmaz numarası/i.test(r.error)) { bad = "#kf_tasinmazNo"; setStep(2); showError(r.error); }
          else if (r && r.error && /yetki belgesi/i.test(r.error)) { bad = "#pLicense"; setStep(2); showError(r.error); }
          else e2((r && r.error) || "İlan gönderilemedi, lütfen tekrar deneyin.");
        } catch (e) {
          e2("Sunucuya ulaşılamadı, lütfen tekrar deneyin.");
        }
        btn.disabled = false; btn.textContent = "İlanı Gönder";
        return;
      }
      const saved = D.saveUserListing(l);
      if (!saved) { // depolama kotası aşıldı (fotoğraflar çok yer kaplıyor)
        e2("İlan kaydedilemedi: fotoğraflar cihaz depolamasına sığmadı. Birkaç fotoğrafı kaldırıp yeniden deneyin.");
        return;
      }
      location.href = "ilan.html?id=" + encodeURIComponent(saved.id);
    });

    // ── AI İLAN STÜDYOSU ─────────────────────────────────────────────────
    // Karışık metin + sırasız fotoğraf → analiz (assets/studio.js; sunucuda
    // ANTHROPIC_API_KEY varsa ayrıca Claude görsel analizi) → sonuç ekranı →
    // forma aktarma. Yayınlama yine formdan, kullanıcının son kontrolüyle olur.
    const ST = EMLAK.studio;
    const SC = C.studio || {};
    const stIn = [];        // {id, file, prev}
    let stItems = [];       // analiz edilmiş fotoğraflar
    let stBase = null;      // metin (+AI) analizi
    let stWarn = [];
    let stVision = false;
    let stSeq = 0;
    function stDraft() {
      const b = stBase || {};
      const det = Object.assign({}, b.details || {});
      return {
        id: "TMP" + Date.now(), segment: b.segment || "", kind: b.kind || "",
        kindLabel: ST.kindLabel(b.kind) || "İlan", category: b.category || "",
        city: b.city || "", district: b.district || "", locality: b.locality || "",
        price: b.price || 0, m2: b.m2 || 0, m2Net: b.m2Net || 0, rooms: b.rooms || null,
        age: b.age == null ? null : b.age, brand: b.brand || "", model: b.model || "",
        year: b.year || 0, km: b.km == null ? null : b.km, fuel: b.fuel || "", gear: b.gear || "",
        details: det, features: (b.features || []).slice(), phone: b.phone || "",
        bath: det.banyoSayisi || null, heating: det.isitma || null,
        floorPos: floorPosOf(det.katNo), totalFloors: det.binaKat || null,
        notes: b.notes || [],
      };
    }
    function stSelected() { return stItems.filter((it) => it.selected).sort((a, b) => a.pos - b.pos); }
    if (ST && $("#studio")) {
      const MAXIN = SC.maxInputPhotos || 30;
      $("#stPhotoRule").textContent = `— en fazla ${MAXIN} adet · ${UP_LABEL}`;
      const setMode = () => {
        $("#stMode").textContent = stVision
          ? "Görsel AI açık: fotoğraflar ayrıca yapay zekâyla incelenir"
          : "Analiz tarayıcınızda yapılır; fotoğraflarınız siz yayınlayana dek hiçbir yere gönderilmez.";
      };
      setMode();
      if (D.hasServer()) {
        fetch("/api/ai/status").then((r) => r.json()).then((j) => { stVision = !!(j && j.vision); setMode(); }).catch(() => {});
      }
      const inStatus = (msgs) => {
        const el = $("#stInThumbs");
        el.innerHTML = stIn.map((f, i) =>
          `<span class="st-in"><img src="${f.prev || ""}" alt="Seçilen fotoğraf ${i + 1}"><button type="button" data-sr="${f.id}" aria-label="Kaldır">✕</button></span>`).join("") +
          (msgs && msgs.length ? `<ul class="st-errs">${msgs.map((m) => `<li>${esc(m)}</li>`).join("")}</ul>` : "");
        $$("[data-sr]", el).forEach((b) => b.addEventListener("click", () => {
          const i = stIn.findIndex((x) => String(x.id) === b.dataset.sr);
          if (i >= 0) stIn.splice(i, 1);
          inStatus();
        }));
      };
      async function stAdd(files) {
        const msgs = [];
        for (const file of Array.from(files || [])) {
          const name = file.name || "dosya";
          if (stIn.length >= MAXIN) { msgs.push(`En fazla ${MAXIN} fotoğraf; “${name}” ve sonrası alınmadı.`); break; }
          if (/\.(heic|heif)$/i.test(name) || /heic|heif/i.test(file.type || "")) {
            msgs.push(`“${name}” iPhone HEIC biçiminde; tarayıcı açamıyor. Ayarlar › Kamera › Biçimler › “En Uyumlu” seçip yeniden çekin.`);
            continue;
          }
          if (UP_TYPES.indexOf((file.type || "").toLowerCase()) < 0 && !/\.(jpe?g|png|webp|bmp)$/i.test(name)) {
            msgs.push(`“${name}” desteklenmeyen biçim (${UP_LABEL}).`); continue;
          }
          if (file.size > UP_MAX_MB * 1024 * 1024) { msgs.push(`“${name}” ${UP_MAX_MB} MB sınırını aşıyor.`); continue; }
          const prev = await ST.preview(file);
          if (!prev) { msgs.push(`“${name}” açılamadı — dosya bozuk olabilir.`); continue; }
          stIn.push({ id: ++stSeq, file, prev });
          inStatus(msgs);
        }
        inStatus(msgs);
        chatPhotosAdded();
      }
      $("#stPhotos").addEventListener("change", (e) => { const f = Array.from(e.target.files || []); e.target.value = ""; stAdd(f); });
      // Kamera: telefonda arka kamerayı doğrudan açar (capture="environment");
      // masaüstünde dosya seçici olarak davranır. Her çekim bir fotoğraf ekler.
      $("#stCam").addEventListener("change", (e) => { const f = Array.from(e.target.files || []); e.target.value = ""; stAdd(f); });
      const drop = $("#stDrop");
      ["dragenter", "dragover"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("on"); }));
      ["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("on"); }));
      drop.addEventListener("drop", (e) => stAdd(e.dataTransfer && e.dataTransfer.files));
      $("#stSkip").addEventListener("click", () => { if (wizardApi) wizardApi.open(); });

      // ── SOHBETLE İLAN: asistan sorar, kullanıcı yazar ya da konuşur ──────
      // Her cevap sorunun bağlamıyla birikmiş metne eklenir (ST.chat.contextualize)
      // ve metin baştan çözümlenir; bilgiler tamamlanınca ilan KENDİLİĞİNDEN
      // hazırlanır (stRun). Gönderim yine kullanıcının onayıyla olur.
      const CH = ST.chat;
      const MINP = SC.minPhotos || 2;
      const convo = { text: "", asked: new Set(), tries: {}, cur: null, prev: null, started: false, done: false };
      const chatBox = $("#stChat");
      const cctx = () => ({ asked: convo.asked, photos: stIn.length, minPhotos: MINP });
      function bubble(who, text) {
        const el = document.createElement("div");
        el.className = "st-msg " + who;
        el.textContent = text;
        chatBox.appendChild(el);
        chatBox.scrollTop = chatBox.scrollHeight;
        return el;
      }
      // Sesli soru (speechSynthesis): Türkçe ses varsa o kullanılır
      let ttsOn = false, voiceMode = false;
      const canTts = "speechSynthesis" in window && typeof SpeechSynthesisUtterance === "function";
      function speak(text, then) {
        if (!ttsOn || !canTts) { if (then) then(); return; }
        // Bazı cihazlar onend'i hiç göndermez (ses yok / arka plan): döngü
        // takılmasın diye metin uzunluğuna göre bir güvenlik zamanlayıcısı var.
        let fired = false;
        const done = () => { if (fired) return; fired = true; clearTimeout(guard); if (then) then(); };
        const guard = setTimeout(done, Math.min(20000, 1500 + text.length * 75));
        try {
          window.speechSynthesis.cancel();
          const u = new SpeechSynthesisUtterance(text.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "").replace(/“|”/g, ""));
          u.lang = "tr-TR";
          const v = window.speechSynthesis.getVoices().find((x) => /^tr/i.test(x.lang));
          if (v) u.voice = v;
          u.onend = done;
          u.onerror = done;
          window.speechSynthesis.speak(u);
        } catch (e) { done(); }
      }
      function botSay(text) {
        bubble("bot", text);
        speak(text, () => { if (voiceMode && !convo.done) listen(); });
      }
      const setTts = (on) => {
        ttsOn = on && canTts;
        const b = $("#stTts");
        b.setAttribute("aria-pressed", String(ttsOn));
        b.innerHTML = EMLAK.icon(ttsOn ? "volume" : "mute") + (ttsOn ? " Sesli soru: açık" : " Sesli soru: kapalı");
      };
      if (!canTts) $("#stTts").hidden = true;
      $("#stTts").addEventListener("click", () => { setTts(!ttsOn); if (!ttsOn && canTts) window.speechSynthesis.cancel(); });

      function askNext() {
        const r = ST.analyzeText(convo.text);
        const q = CH.nextQuestion(r, cctx());
        convo.cur = q;
        if (q) { botSay(q.ask(r)); return; }
        finishChat();
      }
      function startChat() {
        if (convo.started) return;
        convo.started = true;
        bubble("bot", "Ben ilan asistanınız. Birkaç soru soracağım; yazarak ya da mikrofon düğmesiyle konuşarak cevaplayabilirsiniz. İsterseniz her şeyi tek seferde de anlatabilirsiniz.");
        askNext();
      }
      function finishChat() {
        const r = ST.analyzeText(convo.text);
        const miss = CH.missingRequired(r, cctx());
        if (miss.length) {
          // zorunlu bilgi eksikse bir kez daha sorulur
          const q = miss[0];
          convo.asked.delete(q.key);
          convo.cur = q;
          botSay("Bir bilgi eksik kaldı. " + q.ask(r));
          return;
        }
        convo.done = true;
        convo.cur = null;
        stopListening();
        botSay(stIn.length
          ? "Harika, her şey hazır! Fotoğrafları analiz edip ilanınızı oluşturuyorum…"
          : "Bilgiler tamam. Fotoğraf eklemediniz; ilanı şimdilik fotoğrafsız oluşturuyorum, sonra ekleyebilirsiniz…");
        setTimeout(stRun, 300);
      }
      function handleAnswer(raw) {
        const answer = String(raw || "").trim();
        if (!answer) return;
        if (!convo.started) startChat();
        bubble("me", answer);
        if (convo.done) {
          // ilan hazırlandıktan sonra gelen ek bilgi: metne eklenir, ilan yeniden yazılır
          convo.text += "\n" + CH.normalizeSpeech(answer);
          $("#stText").value = convo.text.trim();
          bubble("bot", "Ekledim; ilanı güncelliyorum…");
          setTimeout(stRun, 200);
          return;
        }
        const q = convo.cur;
        if (CH.isDone(answer) && (!q || q.photo || answer.split(/\s+/).length <= 2)) {
          if (q) convo.asked.add(q.key);
          askNext();
          return;
        }
        const x = CH.contextualize(q, answer);
        if (x) {
          convo.text += "\n" + x;
          $("#stText").value = convo.text.trim();
        }
        const r = ST.analyzeText(convo.text);
        const got = CH.learned(convo.prev, r);
        convo.prev = r;
        if (q) {
          const still = !q.photo && !q.has(r, cctx());
          // anlaşılmayan zorunlu cevap bir kez yeniden sorulur, sonra geçilir
          convo.tries[q.key] = (convo.tries[q.key] || 0) + 1;
          if (!(x && still && q.required && convo.tries[q.key] < 2)) convo.asked.add(q.key);
        }
        if (got.length) bubble("bot", "Anladım: " + got.join(" · ") + ".");
        else if (!x) bubble("bot", "Peki, bunu geçiyorum.");
        else if (q && !q.photo && !q.has(r, cctx()) && !convo.asked.has(q.key)) bubble("bot", "Tam anlayamadım, bir kez daha söyler misiniz?");
        else bubble("bot", "Not aldım.");
        if (convo.cur === q) askNext();
      }
      // Fotoğraf eklendiğinde sohbette bildir (aynı anda seçilenler tek mesaj)
      let photoNoteT = null;
      function chatPhotosAdded() {
        if (!convo.started || convo.done) return;
        clearTimeout(photoNoteT);
        photoNoteT = setTimeout(() => {
          const n = stIn.length;
          bubble("bot", `${n} fotoğraf hazır.` + (n >= MINP
            ? " Daha fazla çekebilir ya da “tamam” diyebilirsiniz."
            : ` En az ${MINP} fotoğraf öneririm; çekmeye devam edin.`));
        }, 400);
      }

      // Mikrofon: Web Speech API (Chrome/Android, Safari/iOS 14.5+). Yoksa
      // klavyedeki dikte tuşu önerilir.
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      let rec = null, listening = false;
      function stopListening() { voiceMode = false; if (rec && listening) { try { rec.stop(); } catch (e) { /* zaten durdu */ } } }
      function listen() {
        if (!SR || listening) return;
        try {
          rec = new SR();
          rec.lang = "tr-TR";
          rec.interimResults = true;
          rec.continuous = false;
          rec.maxAlternatives = 1;
          let finalText = "";
          rec.onresult = (e) => {
            let interim = "";
            for (let i = e.resultIndex; i < e.results.length; i++) {
              if (e.results[i].isFinal) finalText += e.results[i][0].transcript;
              else interim += e.results[i][0].transcript;
            }
            $("#stSay").value = (finalText + " " + interim).trim();
          };
          rec.onerror = (e) => {
            if (e.error === "not-allowed" || e.error === "service-not-allowed") {
              voiceMode = false;
              bubble("bot", "Mikrofon izni verilmedi. Tarayıcının adres çubuğundaki kilit simgesinden mikrofona izin verin ya da yazarak devam edin.");
            }
          };
          rec.onend = () => {
            listening = false;
            $("#stMic").classList.remove("on");
            const t = finalText.trim();
            $("#stSay").value = "";
            if (t) handleAnswer(t);
          };
          rec.start();
          listening = true;
          $("#stMic").classList.add("on");
        } catch (e) { listening = false; }
      }
      if (!SR) {
        $("#stMic").hidden = true;
        $("#stVoiceNote").textContent = "Bu tarayıcı sesle cevaplamayı desteklemiyor; telefon klavyenizdeki mikrofon dikte tuşuyla konuşarak da yazabilirsiniz.";
      }
      $("#stMic").addEventListener("click", () => {
        if (listening) { stopListening(); return; }
        if (!convo.started) startChat();
        voiceMode = true;
        if (canTts && !ttsOn) setTts(true);     // sesli sohbet: sorular da okunur
        listen();
      });
      const send = () => { const v = $("#stSay").value; $("#stSay").value = ""; handleAnswer(v); };
      $("#stSend").addEventListener("click", send);
      $("#stSay").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); send(); } });
      $("#stMake").addEventListener("click", () => { convo.done = true; stopListening(); stRun(); });

      // Sekmeler: telefonda (dokunmatik/dar ekran) sohbet, masaüstünde metin
      function setTab(mode) {
        const chatOn = mode === "chat";
        $("#stChatPanel").hidden = !chatOn;
        $("#stPastePanel").hidden = chatOn;
        $("#stRun").hidden = chatOn;
        $("#stTabChat").setAttribute("aria-selected", String(chatOn));
        $("#stTabPaste").setAttribute("aria-selected", String(!chatOn));
        if (chatOn) {
          // yapıştırılmış metin varsa sohbet onun üstüne kurulur
          if (!convo.started && $("#stText").value.trim()) convo.text = $("#stText").value;
          startChat();
        } else stopListening();
      }
      $("#stTabChat").addEventListener("click", () => setTab("chat"));
      $("#stTabPaste").addEventListener("click", () => setTab("paste"));
      $("#stText").addEventListener("input", () => { if (!convo.started) convo.text = $("#stText").value; });
      const mobile = window.matchMedia && (matchMedia("(pointer: coarse)").matches || matchMedia("(max-width: 760px)").matches);
      setTab(mobile ? "chat" : "paste");


      const prog = (pct, text) => {
        $("#stProgress").hidden = false;
        $("#stBar").style.width = Math.round(pct) + "%";
        $("#stStep").textContent = text;
      };

      async function stRun() {
        const text = $("#stText").value || "";
        if (!text.trim() && !stIn.length) {
          prog(0, "Analiz için ilan bilgisi yazın ya da fotoğraf ekleyin.");
          return;
        }
        const btn = $("#stRun");
        btn.disabled = true;
        stWarn = [];
        try {
          prog(4, "Metin çözümleniyor…");
          stBase = ST.analyzeText(text);
          stItems = [];
          const skipped = [];
          for (let i = 0; i < stIn.length; i++) {
            prog(6 + (i / Math.max(1, stIn.length)) * 44, `Fotoğraf ${i + 1}/${stIn.length}: ışık, netlik ve çözünürlük ölçülüyor…`);
            const a = await ST.analyzePhoto(stIn[i].file, stBase.segment);
            if (!a) { skipped.push(stIn[i].file.name || "fotoğraf"); continue; }
            stItems.push({ id: stIn[i].id, file: stIn[i].file, prev: stIn[i].prev, analysis: a });
          }
          if (skipped.length) stWarn.push(`Açılamayan fotoğraflar atlandı: ${skipped.join(", ")}`);

          // Görsel AI (isteğe bağlı): en iyi puanlı kareler küçültülüp gönderilir
          if (stVision && (A.token() || adminToken())) {
            prog(55, "Görsel AI fotoğrafları ve metni inceliyor… (30–60 sn sürebilir)");
            const pool = stItems.slice().sort((x, y) => y.analysis.score - x.analysis.score).slice(0, SC.aiMaxImages || 12);
            const images = [];
            for (const it of pool) images.push(await ST.thumbForAi(it.file));
            try {
              const headers = { "Content-Type": "application/json" };
              if (A.token()) headers["X-User-Token"] = A.token();
              if (adminToken()) headers["X-Admin-Token"] = adminToken();
              const hints = Object.assign({}, stBase);
              delete hints.notes; delete hints.phone;
              const r = await fetch("/api/ai/studio", { method: "POST", headers, body: JSON.stringify({ text, images, hints }) });
              const j = await r.json().catch(() => ({}));
              if (r.ok && j.result) {
                const ai = j.result;
                stBase = ST.mergeAi(stBase, ai);
                (ai.photos || []).forEach((p) => {
                  const it = pool[p.index];
                  if (it) it.ai = { label: p.label, caption: p.caption, quality: p.quality, include: p.include, issues: p.issues };
                });
                if (Number.isInteger(ai.coverIndex) && pool[ai.coverIndex]) pool[ai.coverIndex].aiCover = true;
                stWarn = stWarn.concat(ai.warnings || []);
              } else {
                stWarn.push((j && j.error) || "Görsel AI şu an yanıt vermedi; tarayıcı analizi kullanıldı.");
              }
            } catch (e) {
              stWarn.push("Görsel AI'ye ulaşılamadı; tarayıcı analizi kullanıldı.");
            }
          }

          prog(75, "Kopya kareler ayıklanıyor, kapak seçiliyor…");
          const chosen = ST.pickPhotos(stItems, stBase.segment, UP_MAX);
          const aiCover = chosen.find((it) => it.aiCover);
          if (aiCover && aiCover !== chosen[0]) { chosen.splice(chosen.indexOf(aiCover), 1); chosen.unshift(aiCover); }
          chosen.forEach((it, i) => { it.pos = i; it.cover = i === 0; });
          stItems.filter((it) => !it.selected).forEach((it, i) => { it.pos = 1000 + i; });

          let n = 0;
          const fixList = chosen.filter((it) => it.analysis.needsFix);
          for (const it of fixList) {
            prog(80 + (n++ / Math.max(1, fixList.length)) * 18, `Işık ve renk düzeltiliyor (${n}/${fixList.length})…`);
            await stFix(it);
          }
          stCompose(true);
          prog(100, "Hazır ✓ — aşağıdan kontrol edin.");
          if (!$("#stChatPanel").hidden) {
            convo.done = true;
            const rd = ST.readiness(Object.assign(stDraft(), { desc: $("#stDesc").value, accountPhone: me && me.phone }), stSelected());
            bubble("bot", `İlanınız hazır ✓ Yayına hazırlık puanı ${rd.score}/100. Aşağıda başlığı, açıklamayı ve fotoğraf sırasını görebilirsiniz; uygunsa “Önizlemeye geç”e dokunun. Bir şey eklemek isterseniz buraya yazın ya da söyleyin.`);
          }
          $("#stResult").hidden = false;
          $("#stResult").scrollIntoView({ behavior: "smooth", block: "start" });
        } catch (e) {
          prog(0, "Analiz sırasında bir sorun oluştu; lütfen tekrar deneyin.");
        }
        btn.disabled = false;
      }
      async function stFix(it) {
        const f = await ST.enhancePhoto(it.file, D.hasServer() ? (UPC.maxWidth || 1400) : 900);
        if (!f) return;
        it.fixed = f;
        it.fixedPrev = await ST.preview(f);
        it.useFixed = true;
      }

      // Başlık/açıklama üretimi (rewrite=true: kullanıcının düzenlemesini ezer)
      function stCompose(rewrite) {
        const l = stDraft();
        if (rewrite || !$("#stTitle").value.trim()) $("#stTitle").value = stBase.aiTitle || ST.title(l);
        if (rewrite || !$("#stDesc").value.trim()) $("#stDesc").value = stBase.aiDescription || ST.description(l, l.notes);
        stRender();
      }

      const FACTS = [
        ["Tür", (l) => l.kindLabel !== "İlan" ? l.kindLabel : ""],
        ["Durum", (l) => l.category === "satilik" ? "Satılık" : l.category === "kiralik" ? "Kiralık" : ""],
        ["Konum", (l) => [l.city, l.district].filter(Boolean).join(" / ")],
        ["Mahalle", (l) => l.locality],
        ["Fiyat", (l) => l.price ? fmt(l.price) + " ₺" : ""],
        ["Alan", (l) => l.segment === "emlak" && l.m2 ? fmt(l.m2) + " m²" + (l.m2Net ? ` (net ${fmt(l.m2Net)})` : "") : null],
        ["Oda", (l) => l.segment === "emlak" && LAND.indexOf(l.kind) < 0 ? l.rooms : null],
        ["Bina yaşı", (l) => l.segment === "emlak" && LAND.indexOf(l.kind) < 0 ? (l.age == null ? "" : l.age === 0 ? "Sıfır" : String(l.age)) : null],
        ["Araç", (l) => l.segment === "vasita" ? [l.year, l.brand, l.model].filter(Boolean).join(" ") : null],
        ["Kilometre", (l) => l.segment === "vasita" ? (l.km != null ? fmt(l.km) + " km" : "") : null],
        ["Yakıt / vites", (l) => l.segment === "vasita" ? [l.fuel, l.gear].filter(Boolean).join(" · ") : null],
        ["Telefon", (l) => l.phone],
      ];
      function stRender() {
        const l = stDraft();
        l.title = $("#stTitle").value; l.desc = $("#stDesc").value;
        const sel = stSelected();
        // Hazırlık puanı
        const rd = ST.readiness(Object.assign({}, l, { accountPhone: me && me.phone }), sel);
        const sc = $("#stScore");
        sc.querySelector("b").textContent = rd.score;
        sc.className = "st-score " + (rd.score >= 80 ? "good" : rd.score >= 55 ? "mid" : "low");
        sc.style.setProperty("--p", rd.score);
        $("#stChecks").innerHTML = rd.items.map((x) =>
          `<li class="${x.ok ? "ok" : "no"}">${x.ok ? "✓" : "!"} ${esc(x.text)}${!x.ok && x.fix ? ` <small>— ${esc(x.fix)}</small>` : ""}</li>`).join("");
        const warns = stWarn.concat(stBase.categoryGuessed ? ["İlanın satılık/kiralık olduğu metinde yazmıyor; fiyata bakılarak tahmin edildi — kontrol edin."] : []);
        $("#stWarnings").hidden = !warns.length;
        $("#stWarnings").innerHTML = warns.length ? "<b>Kontrol etmeniz gerekenler</b><ul>" + warns.map((w) => `<li>${esc(w)}</li>`).join("") + "</ul>" : "";
        // Çıkarılan bilgiler
        const facts = FACTS.map(([k, fn]) => [k, fn(l)]).filter(([, v]) => v !== null);
        const det = Object.keys(l.details).map((k) => [C.fieldDefs[k] ? C.fieldDefs[k].label : k,
          l.details[k] === true ? "Var" : String(l.details[k])]);
        $("#stFacts").innerHTML = facts.concat(det).map(([k, v]) =>
          `<span class="st-fact${v ? "" : " miss"}"><small>${esc(k)}</small>${v ? esc(v) : "eksik"}</span>`).join("") +
          (l.features.length ? `<span class="st-fact"><small>Özellikler</small>${esc(l.features.join(", "))}</span>` : "");
        // Fotoğraflar
        $("#stPhotoSum").textContent = stItems.length
          ? `— ${stItems.length} fotoğraftan ${sel.length} tanesi seçildi`
          : "— fotoğraf eklenmedi";
        const ordered = sel.concat(stItems.filter((it) => !it.selected));
        $("#stPhotos2").innerHTML = ordered.map((it) => {
          const a = it.analysis;
          const label = (it.ai && it.ai.label) || a.scene + (a.sceneGuess && !it.ai ? " (tahmin)" : "");
          const issues = ((it.ai && it.ai.issues) || []).concat(a.issues).slice(0, 4);
          const q = it.ai ? Math.round(a.score * 0.5 + it.ai.quality * 5) : a.score;
          const src = it.useFixed && it.fixedPrev ? it.fixedPrev : it.prev;
          const i = sel.indexOf(it);
          return `<figure class="st-ph${it.selected ? "" : " off"}${it.cover ? " cover" : ""}">
            <div class="st-ph-img"><img src="${src}" alt="${esc(label)}">
              ${it.cover ? '<span class="st-tag cover">Kapak</span>' : ""}
              ${it.useFixed ? '<span class="st-tag fix">${EMLAK.icon("sparkle")} Düzeltildi</span>' : ""}
              <span class="st-q ${q >= 75 ? "good" : q >= 50 ? "mid" : "low"}">${q}</span></div>
            <figcaption><b>${esc(label)}</b>
              ${it.ai && it.ai.caption ? `<span>${esc(it.ai.caption)}</span>` : ""}
              ${it.reason ? `<em>${esc(it.reason)}</em>` : issues.length ? `<em>${esc(issues.join(" · "))}</em>` : "<em class=\"ok\">Net ve aydınlık</em>"}
            </figcaption>
            <div class="st-ph-bar">
              ${it.selected ? `<button type="button" data-a="mv" data-d="-1" data-id="${it.id}"${i <= 0 ? " disabled" : ""} aria-label="Öne al">◀</button>
              ${it.cover ? "" : `<button type="button" data-a="cv" data-id="${it.id}">${EMLAK.icon("star")} Kapak</button>`}
              <button type="button" data-a="mv" data-d="1" data-id="${it.id}"${i === sel.length - 1 ? " disabled" : ""} aria-label="Geri al">▶</button>` : ""}
              ${it.fixed ? `<button type="button" data-a="ba" data-id="${it.id}">${it.useFixed ? "Önce" : "Sonra"}</button>`
                : it.selected ? `<button type="button" data-a="fx" data-id="${it.id}">${EMLAK.icon("sparkle")} Düzelt</button>` : ""}
              <button type="button" data-a="tg" data-id="${it.id}">${it.selected ? "Çıkar" : "Dahil et"}</button>
            </div></figure>`;
        }).join("");
      }
      $("#stPhotos2").addEventListener("click", async (e) => {
        const b = e.target.closest("button[data-a]");
        if (!b) return;
        const it = stItems.find((x) => String(x.id) === b.dataset.id);
        if (!it) return;
        const sel = stSelected();
        const reorder = (list) => list.forEach((x, i) => { x.pos = i; x.cover = i === 0; });
        if (b.dataset.a === "mv") {
          const i = sel.indexOf(it), j = i + +b.dataset.d;
          if (j < 0 || j >= sel.length) return;
          [sel[i], sel[j]] = [sel[j], sel[i]];
          reorder(sel);
        } else if (b.dataset.a === "cv") {
          sel.splice(sel.indexOf(it), 1); sel.unshift(it); reorder(sel);
        } else if (b.dataset.a === "tg") {
          if (it.selected) { it.selected = false; it.cover = false; it.pos = 1000; it.reason = it.reason || "Sizin tarafınızdan çıkarıldı"; reorder(sel.filter((x) => x !== it)); }
          else {
            if (sel.length >= UP_MAX) { alert(`En fazla ${UP_MAX} fotoğraf seçilebilir; önce birini çıkarın.`); return; }
            it.selected = true; it.reason = ""; sel.push(it); reorder(sel);
          }
        } else if (b.dataset.a === "ba") {
          it.useFixed = !it.useFixed;
        } else if (b.dataset.a === "fx") {
          b.disabled = true; b.textContent = "…";
          await stFix(it);
        }
        stRender();
      });
      $("#stRun").addEventListener("click", stRun);
      $("#stRerun").addEventListener("click", () => { if (stBase) { delete stBase.aiTitle; delete stBase.aiDescription; stCompose(true); } });
      ["input", "change"].forEach((ev) => {
        $("#stTitle").addEventListener(ev, () => { if (stBase) stRender(); });
        $("#stDesc").addEventListener(ev, () => { if (stBase) stRender(); });
      });
      $("#stPublish").addEventListener("click", () => { autoPublish = true; $("#stApply").click(); });
      $("#stApply").addEventListener("click", () => {
        if (!stBase) return;
        const l = stDraft();
        l.title = $("#stTitle").value.trim();
        l.desc = $("#stDesc").value.trim();
        l.files = stSelected().map((it) => (it.useFixed && it.fixed ? it.fixed : it.file));
        if (l.segment && l.kind && l.category && wizardApi) {
          pendingStudio = l;
          wizardApi.goForm(l.segment, l.kind, l.category);
        } else if (wizardApi) {
          pendingStudio = l;          // kategori seçilince forma dolar
          wizardApi.open(l.segment, l.kind);
          $("#wzCrumb").innerHTML = "Stüdyo ilan türünü metinden çıkaramadı — lütfen kategoriyi seçin; diğer bilgiler korunuyor.";
        }
      });
    }

    // Stüdyo sonucunu forma yazar (kategori formaGec ile zaten ayarlanmıştır).
    async function applyStudio(l) {
      const setVal = (sel, v) => { const el = $(sel); if (el && v != null && v !== "" && v !== 0) el.value = v; };
      if (l.city && C.market.cities[l.city]) {
        $("#pCity").value = l.city;
        fillDistrictSelect($("#pDistrict"), l.city, false);
        if (l.district) $("#pDistrict").value = l.district;
      }
      setVal("#pLocality", l.locality);
      setVal("#pPrice", l.price);
      const seg = $("#pSeg").value;
      if (seg === "emlak") {
        setVal("#pM2", l.m2);
        setVal("#pM2Net", l.m2Net);
        if (l.rooms) {
          const r = $("#pRooms");
          if (![...r.options].some((o) => o.value === l.rooms)) r.insertAdjacentHTML("beforeend", `<option>${esc(l.rooms)}</option>`);
          r.value = l.rooms;
        }
        if (l.age != null) $("#pAge").value = l.age;
        $$("#featBoxes input").forEach((i) => { if (l.features.indexOf(i.value) >= 0) i.checked = true; });
      } else if (seg === "vasita") {
        if (l.brand && D.brands.indexOf(l.brand) >= 0) {
          $("#pBrand").value = l.brand;
          $("#pBrand").dispatchEvent(new Event("change"));
          if (l.model) $("#pModel").value = l.model;
        }
        setVal("#pYear", l.year);
        if (l.km != null) $("#pKm").value = l.km;
        setVal("#pFuel", l.fuel);
        setVal("#pGear", l.gear);
      }
      // Türe özel alanlar: yalnız bu türün tanımlı alanları dolar
      // Varsayılanlar (Takaslı = Hayır) stüdyo verisinde yoksa korunur
      const det = Object.assign({}, l.details);
      D.fieldsOfKind($("#pKind").value).forEach((f) => { if (f.default !== undefined && det[f.key] === undefined) det[f.key] = f.default; });
      renderKindFields($("#kindFields"), $("#pKind").value, det, (f) => f.section !== "tapu");
      renderKindFields($("#tapuFields"), $("#pKind").value, det, (f) => f.section === "tapu");
      if (l.phone && !$("#pPhone").value.trim()) $("#pPhone").value = l.phone;
      $("#pTitle").value = l.title || "";
      $("#pDesc").value = l.desc || "";
      ivNote("Fotoğraflar hazırlanıyor…");
      photos.length = 0;
      const errors = await addPhotoFiles(l.files || [], photos, renderPhotoPreview);
      renderPhotoPreview();
      photoStatus(errors);
      if (autoPublish) {
        autoPublish = false;
        // Önizlemeye geç: zorunlu alan (ör. taşınmaz numarası) eksikse form o alanı gösterir
        $("#toPreview").click();
        return;
      }
      ivNote(`<b>${EMLAK.icon("sparkle")} Stüdyodan aktarıldı.</b> Bilgileri ve fotoğraf sırasını kontrol edin; eksik alanları tamamlayıp <b>Önizleme</b>'ye geçin.` +
        (l.price ? "" : " Fiyat girilmedi — “AI fiyat önerisi al” ile bant görebilirsiniz."));
    }
  }

  // ── Giriş / Üye ol ──────────────────────────────────────────────────────
  function pageGiris() {
    const next = new URLSearchParams(location.search).get("next");
    const goNext = () => { location.href = /^[a-z-]+\.html$/.test(next || "") ? next : "hesap.html"; };
    if (!D.hasServer()) {
      $("#authStatic").style.display = "";
      $("#loginForm").style.display = "none";
      $("#registerForm").style.display = "none";
      $("#authTabs").style.display = "none";
      return;
    }
    if (A.user()) { goNext(); return; }
    if (new URLSearchParams(location.search).get("kayit") === "1") selectTab("register");

    function selectTab(name) {
      $$("#authTabs .tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
      $("#loginForm").style.display = name === "login" ? "" : "none";
      $("#registerForm").style.display = name === "register" ? "" : "none";
    }
    $$("#authTabs .tab-btn").forEach((b) => b.addEventListener("click", () => selectTab(b.dataset.tab)));

    async function run(btn, outEl, fn) {
      const out = $(outEl), b = $(btn);
      const label = b.textContent;
      b.disabled = true; b.textContent = "Lütfen bekleyin…";
      try {
        const r = await fn();
        if (r && r.token) { goNext(); return; }
        out.innerHTML = `<span style="color:var(--over)">${esc((r && r.error) || "İşlem tamamlanamadı.")}</span>`;
      } catch (e) {
        out.innerHTML = '<span style="color:var(--over)">Sunucuya ulaşılamadı, lütfen tekrar deneyin.</span>';
      }
      b.disabled = false; b.textContent = label;
    }

    $("#loginSubmit").addEventListener("click", () => {
      const email = $("#lEmail").value.trim(), pass = $("#lPass").value;
      if (!email || !pass) {
        $("#loginOut").innerHTML = '<span style="color:var(--over)">E-posta ve şifrenizi girin.</span>';
        return;
      }
      run("#loginSubmit", "#loginOut", () => A.login(email, pass));
    });
    $("#lPass").addEventListener("keydown", (e) => { if (e.key === "Enter") $("#loginSubmit").click(); });

    $("#registerSubmit").addEventListener("click", () => {
      const payload = {
        name: $("#rName").value.trim(), email: $("#rEmail").value.trim(),
        phone: $("#rPhone").value.trim(), password: $("#rPass").value,
        userType: $("#rType").value, launchNotify: $("#rNotify").checked,
      };
      const out = $("#registerOut");
      if (!payload.name || !payload.email || !payload.phone || !payload.password) {
        out.innerHTML = '<span style="color:var(--over)">Tüm alanları doldurun.</span>'; return;
      }
      if (payload.password.length < 8) {
        out.innerHTML = '<span style="color:var(--over)">Şifre en az 8 karakter olmalı.</span>'; return;
      }
      if (!normPhone(payload.phone)) {
        out.innerHTML = '<span style="color:var(--over)">Telefon numarası geçersiz (örn. 05XX XXX XX XX).</span>'; return;
      }
      if (!$("#rTerms").checked) {
        out.innerHTML = '<span style="color:var(--over)">Devam etmek için Kullanım Koşulları ve KVKK Aydınlatma Metni onayını işaretleyin.</span>'; return;
      }
      payload.consent = true;
      run("#registerSubmit", "#registerOut", () => A.register(payload));
    });
    $("#rPass").addEventListener("keydown", (e) => { if (e.key === "Enter") $("#registerSubmit").click(); });
  }

  // ── Hesabım: ilanlarım, mesajlarım, hesap bilgileri ─────────────────────
  function pageHesap() {
    // e-Devlet (EİDS) dönüşü: /hesabim?eids=ok | ?eids=hata&kod=TB-0002 (kod yalnız harf/rakam/tire olarak okunur)
    const qs = new URLSearchParams(location.search);
    const eidsRet = qs.get("eids");
    (() => {
      const box = $("#eidsReturn");
      if (!box || (eidsRet !== "ok" && eidsRet !== "hata")) return;
      box.hidden = false;
      if (eidsRet === "ok") {
        box.innerHTML = `<div class="notice eids-return ok" role="status">${EMLAK.icon("shield")} <b>e-Devlet (EİDS) kimlik doğrulamanız tamamlandı.</b> Artık taşınmaz ve araç ilanlarınız için yetki sorgusu yapılabilir.</div>`;
        return;
      }
      const kod = String(qs.get("kod") || "").replace(/[^A-Za-z0-9-]/g, "").slice(0, 20);
      const E = (C.eids || {});
      const oturum = kod === "OTURUM";
      const text = oturum ? "Oturum bulunamadı ya da süresi doldu; giriş yapıp yeniden deneyin."
        : ((E.identityErrors || {})[kod] || E.identityGeneric || "e-Devlet doğrulaması tamamlanamadı. Lütfen tekrar deneyin.");
      const canRetry = D.hasServer() && !!A.user();
      box.innerHTML = `<div class="notice eids-return bad" role="alert">${EMLAK.icon("warn")} <b>${esc(text)}</b>${kod && !oturum ? " (" + esc(kod) + ")" : ""}
        <div class="eids-return-act">${canRetry
          ? '<button class="btn sm" id="eidsRetryBtn" type="button">Tekrar dene</button>'
          : '<a class="btn sm" href="giris.html?next=hesap.html%23profil">Giriş yap</a>'}</div>
        <p id="eidsRetryOut" role="status" hidden></p></div>`;
      const rb = $("#eidsRetryBtn");
      if (rb) rb.addEventListener("click", () => eidsStart($("#eidsRetryOut"), rb));
    })();
    if (!D.hasServer() || !A.user()) {
      $("#hesapGate").style.display = "";
      return;
    }
    $("#hesapWrap").style.display = "";
    // Site içi bildirimler (EİDS sonucu vb.): açılınca okundu sayılır
    (async () => {
      const box = $("#notifBox"); if (!box) return;
      try {
        const r = await (await fetch("api/my/notifications", { headers: { "X-User-Token": A.token() } })).json();
        const list = (r && r.notifications) || [];
        if (!list.length) return;
        box.innerHTML = `<div class="notice"><b>${EMLAK.icon("bell")} Bildirimler</b>${list.slice(0, 5).map((n) => `<p style="margin:8px 0 0${n.read ? ";opacity:.8" : ""}"><b>${esc(n.title)}</b> — ${esc(n.text)} <small style="color:var(--muted)">${esc(new Date(n.at).toLocaleString("tr-TR"))}</small></p>`).join("")}</div>`;
        if (r.unread) fetch("api/my/notifications", { method: "POST", headers: { "X-User-Token": A.token() } }).catch(() => {});
      } catch (e) { /* bildirimler alınamadı: sayfa çalışır */ }
    })();
    const STATUS = {
      active: ["Yayında", "var(--deal)"], pending: ["Beklemede", "var(--accent)"],
      rejected: ["Yayınlanmadı", "var(--over)"],
    };
    let listings = [], messages = [], searches = [];
    // İlanlarım altındaki durum satırı (alert yerine)
    function myNote(msg, bad) {
      const el = $("#myOut"); if (!el) return;
      el.hidden = !msg;
      el.innerHTML = msg ? `<span class="${bad ? "eids-err" : ""}">${bad ? EMLAK.icon("warn") + " " : ""}${esc(msg)}</span>` : "";
      if (msg) el.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }

    // ── Doğrulamalar: telefon (SMS kodu) → hesap türü / VKN → e-Devlet (EİDS)
    let otpTimer = null, otpOpen = false, otpDev = "", otpMsg = null;
    function renderVerify() {
      const u = A.user() || {};
      if (!$("#verifyBox")) return;
      const phone = (u.phone && u.phone.display) || "";
      const pv = u.phoneVerified === true;
      const tuzel = u.accountKind === "tuzel";
      const hasVkn = !!u.vknMasked;
      const ev = !!(u.eids && u.eids.verified === true);
      const state = (ok, text) => `<span class="verify-state ${ok ? "ok" : "no"}">${EMLAK.icon(ok ? "check" : "info")} ${esc(text)}</span>`;
      // 1) Telefon
      $("#vfPhone").innerHTML = `<div class="verify-top"><b>1. Telefon</b>${phone ? state(pv, pv ? "Doğrulandı" : "Doğrulanmadı") : ""}</div>
        ${phone ? `<p class="verify-val">${EMLAK.icon("phone")} ${esc(phone)}</p>` : '<p class="muted">Hesabınızda telefon yok. Aşağıdaki Telefon alanına numaranızı yazıp “Bilgileri Kaydet” deyin.</p>'}
        ${phone && !pv ? `<div class="verify-act">
            <button class="btn sm" id="otpSend" type="button">${otpOpen ? "Kodu yeniden gönder" : "Kod gönder"}</button>
            <span class="otp-row" id="otpRow"${otpOpen ? "" : " hidden"}>
              <label class="sr-only" for="otpCode">6 haneli doğrulama kodu</label>
              <input id="otpCode" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="6 haneli kod">
              <button class="btn sm ghost" id="otpVerify" type="button">Doğrula</button>
            </span></div>
          <p class="kf-hint">Numaranıza SMS ile tek kullanımlık bir kod gönderilir.</p>
          ${otpDev ? `<p class="kf-hint" id="otpDev">Test modu kodu: <b>${esc(otpDev)}</b></p>` : ""}
          <p class="notice" id="otpOut" role="status"${otpMsg ? "" : " hidden"}>${otpMsg ? `<span class="${otpMsg.bad ? "eids-err" : ""}">${esc(otpMsg.text)}</span>` : ""}</p>` : ""}`;
      const sendBtn = $("#otpSend");
      if (sendBtn) {
        sendBtn.addEventListener("click", sendOtp);
        if (otpLeft() > 0) tickOtp();
        $("#otpVerify").addEventListener("click", verifyOtp);
        $("#otpCode").addEventListener("keydown", (e) => { if (e.key === "Enter") verifyOtp(); });
      }
      // 2) Hesap türü + VKN
      $("#uKind").value = tuzel ? "tuzel" : "gercek";
      syncVkn();
      // 3) e-Devlet
      const why = !phone ? "Önce hesabınıza telefon ekleyin ve doğrulayın."
        : !pv ? "Önce telefonunuzu doğrulayın (1. adım)."
        : (tuzel && !hasVkn) ? "Tüzel kişi hesabında önce vergi kimlik numaranızı girip kaydedin (2. adım)." : "";
      const at = ev && u.eids.at ? new Date(u.eids.at) : null;
      $("#vfEids").innerHTML = `<div class="verify-top"><b>3. e-Devlet (EİDS)</b>${ev ? "" : state(false, "Doğrulanmadı")}</div>
        ${ev ? `<p class="eids-badge">${EMLAK.icon("shield")} EİDS kimlik doğrulaması yapıldı${at && !isNaN(at) ? " · " + esc(at.toLocaleDateString("tr-TR")) : ""}</p>` : '<p class="muted">Ticaret Bakanlığı EİDS üzerinden e-Devlet ile kimliğinizi doğrularsınız. T.C. kimlik numaranız ve e-Devlet şifreniz İlan AI ile paylaşılmaz.</p>'}
        <div class="verify-act"><button class="btn sm${ev ? " ghost" : ""}" id="eidsGo" type="button"${why ? " disabled" : ""}>${EMLAK.icon("shield")} ${ev ? "Yeniden doğrula" : "e-Devlet ile doğrula"}</button>
          <a href="eids.html" target="_blank" rel="noopener">Nasıl çalışır?</a></div>
        ${why ? `<p class="kf-hint verify-why">${EMLAK.icon("info")} ${esc(why)}</p>` : ""}
        <p class="notice" id="eidsGoOut" role="status" hidden></p>`;
      $("#eidsGo").addEventListener("click", () => eidsStart($("#eidsGoOut"), $("#eidsGo")));
    }
    function syncVkn() {
      const u = A.user() || {};
      const tuzel = $("#uKind").value === "tuzel";
      $("#uVknWrap").hidden = !tuzel;
      $("#uVknHint").textContent = u.vknMasked ? "Kayıtlı: " + u.vknMasked + " — değiştirmek için yeni numarayı yazın." : "Yalnız rakam, 10 hane.";
    }
    let otpUntil = 0;
    const otpLeft = () => Math.max(0, Math.ceil((otpUntil - Date.now()) / 1000));
    function tickOtp() {
      clearInterval(otpTimer);
      const paint = () => {
        const b = $("#otpSend"); if (!b) { clearInterval(otpTimer); return; }
        const n = otpLeft();
        b.disabled = n > 0;
        b.textContent = n > 0 ? "Yeniden gönder (" + n + " sn)" : (otpOpen ? "Kodu yeniden gönder" : "Kod gönder");
        if (n <= 0) clearInterval(otpTimer);
      };
      paint();
      otpTimer = setInterval(paint, 1000);
    }
    async function sendOtp() {
      const b = $("#otpSend"); if (b) b.disabled = true;
      const { j } = await userPost("api/my/phone/otp", {});
      if (j && j.ok) {
        otpOpen = true;
        otpDev = j.devCode ? String(j.devCode).slice(0, 12) : "";
        otpUntil = Date.now() + (Number(j.cooldownSec) > 0 ? Number(j.cooldownSec) : 60) * 1000;
        otpMsg = { text: "Kod gönderildi. Telefonunuza gelen 6 haneli kodu girin." };
      } else {
        // Bekleme süresi dönüyorsa az önce bir kod gönderilmiştir (ör. sayfa yenilendi): kod girişi açık kalsın
        if (j && Number(j.retryAfterSec) > 0) { otpUntil = Date.now() + Number(j.retryAfterSec) * 1000; otpOpen = true; }
        otpMsg = { text: (j && j.error) || "Kod gönderilemedi.", bad: true };
      }
      renderVerify();
      const c = $("#otpCode"); if (c && otpOpen) c.focus();
    }
    async function verifyOtp() {
      const code = ($("#otpCode").value || "").replace(/\D/g, "");
      if (code.length !== 6) { otpMsg = { text: "6 haneli kodu girin.", bad: true }; const o = $("#otpOut"); o.hidden = false; o.innerHTML = '<span class="eids-err">6 haneli kodu girin.</span>'; return; }
      const vb = $("#otpVerify"); vb.disabled = true;
      const { j } = await userPost("api/my/phone/verify", { code });
      if (j && j.ok) {
        otpOpen = false; otpDev = ""; otpMsg = null; otpUntil = 0; clearInterval(otpTimer);
        await A.refresh();   // oturumdaki kullanıcı nesnesini tazeler (phoneVerified)
        renderVerify();
        return;
      }
      otpMsg = { text: ((j && j.error) || "Kod doğrulanamadı.") + (j && j.left != null && !/kalan/i.test(j.error || "") ? " Kalan deneme: " + Number(j.left) + "." : ""), bad: true };
      renderVerify();
    }
    $("#uKind").addEventListener("change", syncVkn);
    $("#uKindSave").addEventListener("click", async () => {
      const out = $("#uKindOut");
      const kind = $("#uKind").value === "tuzel" ? "tuzel" : "gercek";
      const vkn = ($("#uVkn").value || "").replace(/\D/g, "");
      const u = A.user() || {};
      const say = (msg, bad) => { out.hidden = false; out.innerHTML = `<span class="${bad ? "eids-err" : "eids-okmsg"}">${esc(msg)}</span>`; };
      const payload = { accountKind: kind };
      if (kind === "tuzel") {
        if (vkn) { if (vkn.length !== 10) return say("Vergi kimlik numarası 10 haneli olmalıdır.", true); payload.vergiNo = vkn; }
        else if (!u.vknMasked) return say("Tüzel kişi hesabında vergi kimlik numarası zorunludur.", true);
      }
      const r = await A.update(payload);
      if (r && r.ok) { $("#uVkn").value = ""; say("Hesap türü kaydedildi."); renderVerify(); }
      else say((r && r.error) || "Kaydedilemedi.", true);
    });

    async function refresh() {
      const [a, b, sr] = await Promise.all([A.myListings(), A.myMessages(), A.mySearches()]);
      searches = (sr && sr.searches) || [];
      if (!a || a.error) { // oturum düştü
        $("#hesapWrap").style.display = "none";
        $("#hesapGate").style.display = "";
        return;
      }
      listings = a.listings || [];
      messages = (b && b.messages) || [];
      sent = (b && b.sent) || [];
      const u = A.user() || {};
      $("#hesapWelcome").textContent = (u.name || "") + " · " + (u.email || "");
      $("#myStats").innerHTML = [
        ["Yayında", listings.filter((l) => l.status === "active").length],
        ["Bekleyen", listings.filter((l) => l.status === "pending").length],
        ["Toplam Görüntülenme", listings.reduce((t, l) => t + (l.views || 0), 0)],
        ["Mesaj", messages.length + sent.length],
        ["Kayıtlı Arama", searches.length],
      ].map(([k, v]) => `<div class="stat-box"><b>${fmt(v)}</b><span>${esc(k)}</span></div>`).join("")
        // Fotoğraf alanı: üye kotasını dolmadan görsün.
        + (a.storage ? (() => {
          const mb = (x) => (x / 1048576).toFixed(1);
          const pct = a.storage.quotaBytes ? Math.min(100, Math.round(a.storage.usedBytes / a.storage.quotaBytes * 100)) : 0;
          return `<div class="stat-box"><b>${mb(a.storage.usedBytes)} / ${mb(a.storage.quotaBytes)} MB</b>` +
            `<span>Fotoğraf Alanı (%${pct})</span></div>`;
        })() : "");
      updateMsgBadge();
      const yeni = searches.reduce((t, x) => t + (x.newCount || 0), 0);
      $("#mySearchBadge").textContent = yeni ? "(" + yeni + " yeni)" : (searches.length ? "(" + searches.length + ")" : "");
      renderListings();
      renderMessages();
      renderSearches();
      $("#uName").value = u.name || "";
      $("#uPhone").value = (u.phone && u.phone.display) || "";
      const pv = u.privacy || {};
      $("#uAlias").value = u.alias || ""; $("#uHideName").checked = !!pv.hideName; $("#uHidePhone").checked = !!pv.hidePhone;
      $("#uShowEmail").checked = !!pv.showEmail; $("#uShowAvatar").checked = !!pv.showAvatar;
      $("#uAvatarImg").innerHTML = u.avatar ? `<img src="${esc(u.avatar)}" alt="" width="64" height="64">` : EMLAK.icon("user");
      $("#uEmail").value = u.email || "";
      renderVerify();
    }

    function renderListings() {
      $("#myCount").textContent = listings.length + " ilan";
      $("#myTable").innerHTML = '<tr><th>İlan</th><th>Fiyat</th><th>Durum</th><th style="text-align:right">İşlem</th></tr>' +
        (listings.length ? listings.map((l) => {
          const [sl, sc] = STATUS[l.status] || ["—", "var(--muted)"];
          const es = l.eidsCheck || null;
          // EİDS durumuna göre tek eylem: e-Devlet doğrulaması / yeniden dene / ilanı yenile (hepsi "eids-submit")
          const renewDays = Number((C.eids || {}).renewBeforeDays) || 0;
          const until = es && es.publishUntil ? new Date(es.publishUntil).getTime() : NaN;
          const nearEnd = es && es.state === "ONAYLI" && !isNaN(until) && renewDays > 0 && until - Date.now() <= renewDays * 86400000;
          const eidsAct = !es ? null
            : es.state === "KULLANICI_KODU_GEREKLI" ? ["verify", "e-Devlet ile doğrula"]
            : ["HATALI_ALAN", "DOGRULAMA_GEREKLI", "REDDEDILDI"].indexOf(es.state) >= 0 ? ["submit", "Yeniden dene"]
            : (es.state === "SURESI_DOLDU" || nearEnd) ? ["submit", "İlanı yenile"] : null;
          return `<tr>
            <td>${l.status === "active"
              ? `<a href="ilan.html?id=${encodeURIComponent(l.id)}"><b>${esc(l.title)}</b></a>`
              : `<b>${esc(l.title)}</b> <a href="ilan.html?id=${encodeURIComponent(l.id)}" style="font-size:0.85rem">(önizle)</a>`}<br>
              <small style="color:var(--muted)">${esc(l.id)} · ${esc(l.city)}/${esc(l.district)} · ${new Date(l.date).toLocaleDateString("tr-TR")} · ${EMLAK.icon("eye")} ${fmt(l.views || 0)}${(l.photos || []).length ? " · " + EMLAK.icon("camera") + " " + l.photos.length : " · fotoğrafsız"}${l.featured ? " · " + EMLAK.icon("star") : ""}</small></td>
            <td><b>${fmt(l.price)} ₺${priceSuffix(l)}</b></td>
            <td class="my-state">${es && es.state === "ONAYLI" && l.status === "active" ? "" : `<span style="color:${sc};font-weight:700">${sl}</span>`}${eidsStateHTML(l)}</td>
            <td style="text-align:right" class="my-acts">
              ${eidsAct ? `<button class="btn sm" data-eids-act="${eidsAct[0]}" data-id="${esc(l.id)}" type="button">${esc(eidsAct[1])}</button>` : ""}
              <button class="btn ghost sm" data-my="edit" data-id="${esc(l.id)}">Düzenle</button>
              <button class="btn ghost sm" data-my="remove" data-id="${esc(l.id)}" style="color:var(--over);border-color:var(--over)">Sil</button>
            </td></tr>`;
        }).join("") : '<tr><td colspan="4" style="text-align:center;color:var(--muted);padding:24px">Henüz ilanınız yok. <a href="ilan-ver.html">İlk ilanınızı verin →</a></td></tr>');
      $$("#myTable [data-eids-act]").forEach((b) => b.addEventListener("click", async () => {
        if (b.dataset.eidsAct === "verify") { myNote(""); const e = await eidsStart($("#myOut"), b); if (e) $("#myOut").scrollIntoView({ behavior: "smooth", block: "nearest" }); return; }
        b.disabled = true;
        const r = await A.myAction(b.dataset.id, "eids-submit");
        if (r && r.ok) { await refresh(); myNote("EİDS yetki sorgusu başlatıldı. Sonuç bu tabloda ve bildirimlerinizde görünecek."); return; }
        b.disabled = false;
        const NEED = { phone: "Önce telefonunuzu doğrulayın (Hesap Bilgileri › Doğrulamalar).", vkn: "Önce vergi kimlik numaranızı kaydedin (Hesap Bilgileri › Doğrulamalar).", eids: "Önce e-Devlet (EİDS) kimlik doğrulamasını tamamlayın (Hesap Bilgileri › Doğrulamalar).", config: "EİDS sorgusu şu an kullanılamıyor. Lütfen daha sonra tekrar deneyin." };
        myNote((r && (NEED[r.need] || r.error)) || "İşlem tamamlanamadı.", true);
      }));
      $$("#myTable [data-my]").forEach((btn) => btn.addEventListener("click", async () => {
        const l = listings.find((x) => x.id === btn.dataset.id);
        if (!l) return;
        if (btn.dataset.my === "remove") {
          if (!confirm("İlan kalıcı olarak silinecek. Emin misiniz?")) return;
          const r = await A.myAction(l.id, "remove");
          if (r && r.error) alert(r.error);
          refresh();
          return;
        }
        openListingEditor(l, (patch) => A.myAction(l.id, "edit", patch).then((r) => {
          if (!r || !r.error) {
            refresh();
            if (r && r.status === "pending") myNote("İlan güncellendi. Değişiklik, yeniden doğrulama tamamlandığında yayına girer.");
          }
          return r;
        }));
      }));
    }

    // ── Mesajlarım: gelen (satıcı) + gönderdiklerim (alıcı) tek konuşma listesinde
    let sent = [], openMid = null;
    const convos = () => messages.map((m) => ({ m, role: "seller", unread: m.sellerRead !== true }))
      .concat(sent.map((m) => ({ m, role: "buyer", unread: m.buyerRead === false })))
      .sort((x, y) => new Date(lastAt(y.m)) - new Date(lastAt(x.m)));
    const lastAt = (m) => ((m.thread || []).slice(-1)[0] || m).date;
    const lastText = (m) => ((m.thread || []).slice(-1)[0] || { text: m.message }).text;
    function renderMessages() {
      const list = convos();
      $("#convoList").innerHTML = list.length ? list.map(({ m, role, unread }) => `
        <button type="button" class="convo-item${unread ? " unread" : ""}${m.mid === openMid ? " on" : ""}" data-mid="${esc(m.mid)}">
          <span class="convo-who">${role === "seller" ? EMLAK.icon("inbox") + " " + esc(m.name || "Ziyaretçi") : EMLAK.icon("send") + " Satıcıya"}${unread ? ' <i class="dot"></i>' : ""}</span>
          <span class="convo-title">${esc(m.listingTitle || m.listingId)}</span>
          <span class="convo-last">${esc(String(lastText(m)).slice(0, 80))}</span>
          <small>${new Date(lastAt(m)).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" })}</small>
        </button>`).join("") : '<p class="convo-empty">Henüz mesajınız yok. İlan sayfalarındaki “Satıcıya Mesaj Gönder” ile yazışma başlatabilirsiniz.</p>';
      $$("#convoList .convo-item").forEach((bt) => bt.addEventListener("click", () => openConvo(bt.dataset.mid)));
      if (openMid) drawThread();
    }
    function drawThread() {
      const c = convos().find((x) => x.m.mid === openMid);
      const box = $("#convoThread");
      if (!c) { box.innerHTML = '<p class="convo-empty">Bir konuşma seçin.</p>'; return; }
      const { m, role } = c;
      // İlk mesaj alıcıdandır; thread girdileri sırayla
      const items = [{ from: "buyer", text: m.message, date: m.date }].concat(m.thread || []);
      const canReply = role === "buyer" || !!m.buyerId;
      box.innerHTML = `
        <div class="convo-head"><a href="ilan.html?id=${encodeURIComponent(m.listingId)}"><b>${esc(m.listingTitle || m.listingId)}</b></a>
          ${role === "seller" ? `<small>${esc(m.name || "")}${m.phone ? ` · <a href="tel:${esc(String(m.phone).replace(/[^\d+]/g, ""))}">${esc(m.phone)}</a>` : ""}</small>` : ""}</div>
        <div class="convo-msgs" id="convoMsgs">${items.map((it) => `
          <div class="cmsg ${it.from === role ? "me" : "them"}">${esc(it.text)}<small>${new Date(it.date).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" })}</small></div>`).join("")}</div>
        ${canReply ? `<div class="convo-reply"><textarea id="convoText" rows="2" maxlength="1200" placeholder="Yanıtınızı yazın…"></textarea>
          <button class="btn sm" id="convoSend" type="button">Gönder</button></div>`
          : `<p class="notice">Bu kişi üye olmadan yazdı; telefon ya da WhatsApp ile dönebilirsiniz.
             ${m.phone ? `<a class="btn sm ghost" style="margin-top:8px" target="_blank" rel="noopener" href="https://wa.me/${esc(String(m.phone).replace(/\D/g, "").replace(/^0/, "90"))}">WhatsApp</a>` : ""}</p>`}`;
      const msgsEl = $("#convoMsgs");
      msgsEl.scrollTop = msgsEl.scrollHeight;
      const send = $("#convoSend");
      if (send) send.addEventListener("click", async () => {
        const t = $("#convoText").value.trim();
        if (!t) return;
        send.disabled = true;
        const r = await A.myReply(m.mid, t);
        send.disabled = false;
        if (r && r.ok) { m.thread = r.thread; renderMessages(); }
        else alert((r && r.error) || "Gönderilemedi.");
      });
    }
    async function openConvo(mid) {
      openMid = mid;
      const c = convos().find((x) => x.m.mid === mid);
      if (c && c.unread) {
        if (c.role === "seller") c.m.sellerRead = true; else c.m.buyerRead = true;
        A.myMsgRead(mid);
        updateMsgBadge();
      }
      renderMessages();
    }
    function updateMsgBadge() {
      const n = convos().filter((x) => x.unread).length;
      $("#myMsgBadge").textContent = n ? "(" + n + " yeni)" : (convos().length ? "(" + convos().length + ")" : "");
    }

    $$("#myTabs .tab-btn").forEach((b) => b.addEventListener("click", () => {
      $$("#myTabs .tab-btn").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      $("#myListingsTab").style.display = b.dataset.tab === "listings" ? "" : "none";
      $("#myMessagesTab").style.display = b.dataset.tab === "messages" ? "" : "none";
      $("#mySearchesTab").style.display = b.dataset.tab === "searches" ? "" : "none";
      $("#myProfileTab").style.display = b.dataset.tab === "profile" ? "" : "none";
    }));
    { const tabOf = { "#mesajlar": "messages", "#profil": "profile", "#aramalar": "searches" }[location.hash] || (eidsRet ? "profile" : "");
      if (tabOf) { const t = $('#myTabs [data-tab="' + tabOf + '"]'); if (t) t.click(); } }


    // Kayıtlı aramalar tablosu
    function renderSearches() {
      $("#mySearchTable").innerHTML = '<tr><th>Arama</th><th>Sonuç</th><th style="text-align:right">İşlem</th></tr>' +
        (searches.length ? searches.map((x) => `<tr>
          <td><b>${esc(x.name)}</b><br><small style="color:var(--muted)">${new Date(x.created).toLocaleDateString("tr-TR")} tarihinde kaydedildi</small></td>
          <td>${fmt(x.total || 0)} ilan${x.newCount ? ` <span class="badge badge-deal" style="position:static;display:inline-block">${x.newCount} yeni</span>` : ""}</td>
          <td style="text-align:right;white-space:nowrap">
            <a class="btn sm" href="ilanlar.html?${esc(x.qs)}" data-seen="${esc(x.sid)}">Sonuçları Aç</a>
            <button class="btn ghost sm" data-search="${esc(x.sid)}" style="color:var(--over);border-color:var(--over)">Sil</button>
          </td></tr>`).join("")
          : '<tr><td colspan="3" style="text-align:center;color:var(--muted);padding:24px">Kayıtlı aramanız yok. <a href="ilanlar.html">İlanlar</a> sayfasında filtreleyip “Aramayı Kaydet” deyin.</td></tr>');
      $$("#mySearchTable [data-seen]").forEach((a2) => a2.addEventListener("click", () => {
        A.searchAction(a2.dataset.seen, "seen"); // sonuçlar açıldı → "yeni" sayacı sıfırlanır
      }));
      $$("#mySearchTable [data-search]").forEach((b2) => b2.addEventListener("click", async () => {
        if (!confirm("Kayıtlı arama silinsin mi?")) return;
        await A.searchAction(b2.dataset.search, "remove");
        refresh();
      }));
    }

    $("#uSave").addEventListener("click", async () => {
      const out = $("#uOut");
      const r = await A.update({ name: $("#uName").value.trim(), phone: $("#uPhone").value.trim(),
        alias: $("#uAlias").value.trim(),
        privacy: { hideName: $("#uHideName").checked, hidePhone: $("#uHidePhone").checked, showEmail: $("#uShowEmail").checked, showAvatar: $("#uShowAvatar").checked } });
      out.innerHTML = r && r.ok
        ? '<b style="color:var(--deal)">Bilgileriniz güncellendi ✓</b>'
        : `<span style="color:var(--over)">${esc((r && r.error) || "Güncellenemedi.")}</span>`;
      if (r && r.ok) { const a = $("#authLink"); if (a) a.innerHTML = EMLAK.icon("user") + " " + esc((r.user.name || "").split(" ")[0]); }
      if (r && r.ok) { otpOpen = false; otpDev = ""; otpMsg = null; renderVerify(); }   // telefon değiştiyse doğrulama sıfırlanır
    });
    // Profil fotoğrafı: tarayıcıda 256 px'e küçültülüp yüklenir
    $("#uAvatarFile").addEventListener("change", async (e) => {
      const f = e.target.files && e.target.files[0]; e.target.value = "";
      if (!f) return;
      const out = $("#uOut");
      try {
        const bmp = await createImageBitmap(f);
        const s = Math.min(1, 256 / Math.max(bmp.width, bmp.height));
        const c = document.createElement("canvas"); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
        c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
        const r = await A.avatar(c.toDataURL("image/jpeg", 0.85));
        if (r && r.ok) { $("#uAvatarImg").innerHTML = `<img src="${esc(r.user.avatar)}" alt="" width="64" height="64">`; out.innerHTML = '<b style="color:var(--deal)">Fotoğraf yüklendi ✓ (ilanlarda görünmesi için “Fotoğrafımı göster” kutusunu işaretleyin)</b>'; }
        else out.innerHTML = `<span style="color:var(--over)">${esc((r && r.error) || "Yüklenemedi.")}</span>`;
      } catch (err) { out.innerHTML = '<span style="color:var(--over)">Fotoğraf açılamadı.</span>'; }
    });
    $("#uAvatarDel").addEventListener("click", async () => {
      const r = await A.avatar(null);
      if (r && r.ok) $("#uAvatarImg").innerHTML = EMLAK.icon("user");
    });
    $("#uPassSave").addEventListener("click", async () => {
      const out = $("#uPassOut");
      const r = await A.update({ currentPassword: $("#uPass0").value, newPassword: $("#uPass1").value });
      out.innerHTML = r && r.ok
        ? '<b style="color:var(--deal)">Şifreniz güncellendi ✓</b>'
        : `<span style="color:var(--over)">${esc((r && r.error) || "Güncellenemedi.")}</span>`;
      if (r && r.ok) { $("#uPass0").value = ""; $("#uPass1").value = ""; }
    });
    $("#uLogout").addEventListener("click", () => { A.logout(); location.href = "index.html"; });

    refresh();
  }

  // ── Mağaza (satıcı profili) ─────────────────────────────────────────────
  async function pageMagaza() {
    const uid = new URLSearchParams(location.search).get("u");
    const grid = $("#shopGrid");
    if (!uid || !D.hasServer()) {
      $("#shopEmpty").style.display = "";
      $("#shopEmpty").textContent = "Mağaza bilgisi yalnızca canlı sitede görüntülenebilir.";
      grid.innerHTML = "";
      return;
    }
    let j = null;
    try { j = await (await fetch("api/seller?u=" + encodeURIComponent(uid))).json(); } catch (e) { /* yok */ }
    if (!j || !j.seller) {
      document.title = "Mağaza bulunamadı — " + C.brand.name;
      $("#shopName").textContent = "Mağaza bulunamadı";
      $("#shopMeta").textContent = "Bu satıcı hesabı kaldırılmış ya da askıya alınmış olabilir.";
      grid.innerHTML = "";
      return;
    }
    const sel = j.seller;
    const list = (j.listings || []).map(D.normalize).filter(Boolean);
    const ofis = sel.type === "ofis";
    document.title = `${sel.name} — ${ofis ? "Emlak Ofisi" : "Sahibinden"} | ${C.brand.name}`;
    $("#shopName").textContent = sel.name;
    if (sel.avatar && /^a\/[\w.-]+$/.test(sel.avatar)) $("#shopName").insertAdjacentHTML("beforebegin", `<img class="shop-avatar" src="${esc(sel.avatar)}" alt="" width="56" height="56">`);
    $("#shopMeta").innerHTML = `${ofis ? EMLAK.icon("office") + " <b>Emlak Ofisi</b>" : EMLAK.icon("user") + " <b>Bireysel Satıcı</b>"} · ` +
      `Üyelik: ${new Date(sel.since).toLocaleDateString("tr-TR")} · ${fmt(sel.count)} yayında ilan`;
    $("#shopCrumb").innerHTML = `<a href="index.html">Ana Sayfa</a> › <a href="ilanlar.html">İlanlar</a> › ${esc(sel.name)}`;
    $("#shopStats").innerHTML = [
      ["Yayında İlan", fmt(sel.count)],
      ["Toplam Görüntülenme", fmt(sel.views || 0)],
      ["Şehir", [...new Set(list.map((l) => l.city))].join(", ") || "—"],
      ["Üyelik", new Date(sel.since).getFullYear()],
    ].map(([k, v]) => `<div class="stat-box"><b>${esc(String(v))}</b><span>${esc(k)}</span></div>`).join("");
    $("#shopCount").textContent = list.length + " ilan";
    if (sel.phone && sel.phone.intl) {
      const btn = $("#shopCall");
      btn.style.display = "";
      btn.href = "tel:" + sel.phone.intl;
      btn.innerHTML = EMLAK.icon("phone") + " " + esc(sel.phone.display);
    }
    if (!list.length) $("#shopEmpty").style.display = "";
    renderCards(grid, AI.rank(list.slice()), "Bu satıcının yayında ilanı bulunmuyor.");
  }

  // ── Değerleme ───────────────────────────────────────────────────────────
  function pageDegerleme() {
    fillCitySelect($("#vCity"), false);
    fillDistrictSelect($("#vDistrict"), $("#vCity").value, false);
    $("#vCity").addEventListener("change", () => fillDistrictSelect($("#vDistrict"), $("#vCity").value, false));
    $("#vKind").innerHTML = D.kinds.map((k) => `<option value="${k.kind}">${esc(k.label)}</option>`).join("");
    $("#vFeatBoxes").innerHTML = Object.keys(C.valuation.features)
      .map((f) => `<label><input type="checkbox" value="${esc(f)}"> ${esc(f)}</label>`).join("");
    $("#vBrand").innerHTML = D.brands.map((b) => `<option>${esc(b)}</option>`).join("");
    $("#vFuel").innerHTML = C.vehicles.fuels.map((x) => `<option>${esc(x)}</option>`).join("");
    $("#vGear").innerHTML = C.vehicles.gears.map((x) => `<option>${esc(x)}</option>`).join("");
    function fillVModels() {
      $("#vModel").innerHTML = D.modelsOf($("#vBrand").value).map((m) => `<option>${esc(m)}</option>`).join("");
    }
    fillVModels();
    $("#vBrand").addEventListener("change", fillVModels);

    function syncSegmentUI() {
      const seg = $("#vSeg").value;
      $$(".v-emlak").forEach((el) => { el.style.display = seg === "emlak" ? "" : "none"; });
      $$(".v-vasita").forEach((el) => { el.style.display = seg === "vasita" ? "" : "none"; });
      $("#vCatKira").textContent = seg === "vasita" ? "Günlük Kiralama Değeri" : "Kira Değeri (aylık)";
      $("#vResult").style.display = "none";
    }
    $("#vSeg").addEventListener("change", syncSegmentUI);
    syncSegmentUI();

    $("#vBtn").addEventListener("click", () => {
      const seg = $("#vSeg").value;
      const panel = $("#vResult");
      let p;
      if (seg === "vasita") {
        p = {
          segment: "vasita",
          brand: $("#vBrand").value, model: $("#vModel").value,
          year: +$("#vYear").value || 0, km: +$("#vKm").value || 0,
          fuel: $("#vFuel").value, gear: $("#vGear").value,
          category: $("#vCat").value,
        };
        if (!p.year || p.year < C.vehicles.minYear || p.year > new Date().getFullYear() + 1) {
          panel.style.display = "block";
          panel.innerHTML = '<p style="color:var(--over)">Lütfen geçerli bir model yılı girin.</p>';
          return;
        }
      } else {
        p = {
          city: $("#vCity").value, district: $("#vDistrict").value,
          kind: $("#vKind").value, category: $("#vCat").value,
          m2: +$("#vM2").value || 0, rooms: $("#vRooms").value || null,
          age: +$("#vAge").value || 0, floorPos: null,
          features: $$("#vFeatBoxes input:checked").map((i) => i.value),
        };
        if (!p.district || !p.m2) {
          panel.style.display = "block";
          panel.innerHTML = '<p style="color:var(--over)">Lütfen ilçe ve m² bilgisini girin.</p>';
          return;
        }
      }
      const est = AI.estimate(p);
      if (!est) { panel.style.display = "block"; panel.innerHTML = "<p>Bu seçim için piyasa verisi yok.</p>"; return; }
      const unit = p.category === "kiralik" ? (seg === "vasita" ? " ₺/gün" : " ₺/ay") : " ₺";
      panel.style.display = "block";
      panel.innerHTML = `
        <p style="color:var(--muted)">Yapay zekâ değerleme sonucu (güven: %${est.confidence})</p>
        <div class="big">${fmt(est.low)} – ${fmt(est.high)}${unit}</div>
        <p>Orta nokta: <b>${fmt(est.mid)}${unit}</b>${est.perM2 ? ` · Birim değer: <b>${fmt(est.perM2)} ₺/m²</b>` : ""}</p>
        <ul class="factor-list">${est.factors.map((f) => `<li><span>${esc(f.label)}</span><b>${esc(f.unit ? fmt(f.effect) + " " + f.unit : f.effect)}</b></li>`).join("")}</ul>
        ${seg === "emlak" ? '<h3 style="margin:18px 0 6px">Bölge fiyat eğilimi</h3><div id="vTrend"></div>' : ""}
        <p class="notice" style="margin-top:12px">Bu değerleme piyasa ortalamalarına dayalı bir tahmindir; kesin değer için ${seg === "vasita" ? "ekspertiz" : "yerinde ekspertiz"} gerekir.</p>`;
      if (seg === "emlak") sparkline($("#vTrend"), AI.trend(p.city, p.district), p.city + " / " + p.district);
      panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });

    // Kredi hesaplayıcı — kredi türüne göre oran ve vadeler config'ten gelir
    function syncCreditUI() {
      const cr = $("#kType").value === "vasita" ? C.credit.vehicle : C.credit;
      $("#kRate").value = cr.defaultRate;
      $("#kTerm").innerHTML = cr.terms.map((t, i) =>
        `<option value="${t}"${i === 1 ? " selected" : ""}>${t >= 12 && t % 12 === 0 ? t / 12 + " yıl (" + t + " ay)" : t + " ay"}</option>`).join("");
    }
    $("#kType").addEventListener("change", syncCreditUI);
    syncCreditUI();
    $("#kBtn").addEventListener("click", () => {
      const amount = +$("#kAmount").value || 0;
      const rate = +$("#kRate").value || 0;
      const months = +$("#kTerm").value;
      const out = $("#kOut");
      if (amount < 10000) { out.innerHTML = '<span style="color:var(--over)">Geçerli bir kredi tutarı girin.</span>'; return; }
      const m = AI.mortgage(amount, rate, months);
      out.innerHTML = `Aylık taksit: <b style="font-size:1.3rem;color:var(--primary)">${fmt(Math.round(m.monthly))} ₺</b><br>
        Toplam geri ödeme: <b>${fmt(Math.round(m.total))} ₺</b> · Toplam faiz: <b>${fmt(Math.round(m.interest))} ₺</b>
        <p class="notice" style="margin-top:8px">Bilgi amaçlıdır; bankaların güncel oranları farklılık gösterebilir.</p>`;
    });
  }

  // ── Asistan ─────────────────────────────────────────────────────────────
  function pageAsistan() {
    const box = $("#chatBox"), input = $("#chatText");
    function push(cls, html) {
      const d = document.createElement("div");
      d.className = "msg " + cls;
      d.innerHTML = html;
      box.appendChild(d);
      box.scrollTop = box.scrollHeight;
      return d;
    }
    function botReply(text) {
      const typing = push("bot", '<span class="typing"><i></i><i></i><i></i></span>');
      setTimeout(() => {
        const r = EMLAK.ai.chat(text);
        let html = esc(r.reply);
        if (r.listings) {
          html += r.listings.map((l) => {
            const info = l.segment === "vasita"
              ? `${l.year} · ${fmt(l.km)} km${l.fuel ? " · " + l.fuel : ""}`
              : `${fmt(l.m2)} m²${l.rooms ? " · " + l.rooms : ""}`;
            return `<a class="mini-card" href="ilan.html?id=${encodeURIComponent(l.id)}">
            <b>${fmtPrice(l)}</b> — ${esc(l.title)}<br><small>${EMLAK.icon("pin")} ${esc(l.city)} / ${esc(l.district)} · ${esc(info)}</small></a>`;
          }).join("");
        }
        if (r.action) html += `<a class="mini-card" style="text-align:center;font-weight:700;color:var(--primary)" href="${r.action.href}">${esc(r.action.label)} →</a>`;
        typing.innerHTML = html;
        box.scrollTop = box.scrollHeight;
      }, 450 + Math.random() * 500);
    }
    function send() {
      const t = input.value.trim();
      if (!t) return;
      push("user", esc(t));
      input.value = "";
      botReply(t);
    }
    $("#chatSend").addEventListener("click", send);
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") send(); });
    $$(".chip[data-ask]").forEach((c) => c.addEventListener("click", () => { input.value = c.textContent; send(); }));
    push("bot", `Merhaba! Ben <b>${esc(C.assistant.name)}</b>, ${esc(C.brand.name)}'nin yapay zekâ asistanıyım. Doğal dille yazın: taşınmaz ya da araç ilanı bulayım, değer tahmin edeyim, kredi hesaplayayım.`);
  }

  // ── Favoriler ───────────────────────────────────────────────────────────
  function pageFavoriler() {
    const list = D.all().filter((l) => favs().includes(l.id));
    renderCards($("#favGrid"), list, "Henüz favori ilanınız yok. Kartlardaki kalp simgesiyle ekleyebilirsiniz.");
    const cmp = $("#compareWrap");
    if (list.length >= 2) {
      cmp.style.display = "block";
      const four = list.slice(0, 4);
      const allVasita = four.every((l) => l.segment === "vasita");
      const allEmlak = four.every((l) => l.segment !== "vasita");
      // Satır kümesi segmente göre: karışık listede yalnızca ortak satırlar
      const rows = [
        ["Fiyat", (l) => fmtPrice(l)],
        ["Konum", (l) => l.city + " / " + l.district],
      ];
      if (allEmlak) rows.push(
        ["Tür", (l) => l.kindLabel],
        ["Alan", (l) => (l.m2 ? fmt(l.m2) + " m²" : "—")],
        ["₺/m²", (l) => (l.m2 ? fmt(Math.round(l.price / l.m2)) : "—")],
        ["Oda", (l) => l.rooms || "—"],
        ["Yaş", (l) => (l.age != null ? l.age : "—")],
      );
      if (allVasita) rows.push(
        ["Marka / Model", (l) => l.brand + " " + l.model],
        ["Yıl", (l) => l.year || "—"],
        ["Kilometre", (l) => (l.km != null ? fmt(l.km) + " km" : "—")],
        ["Yakıt", (l) => l.fuel || "—"],
        ["Vites", (l) => l.gear || "—"],
      );
      if (MD) rows.push(["AI Etiketi", (l) => { const b = AI.priceBadge(l); return b ? b.label.replace("AI: ", "") : "—"; }]);
      $("#compareTable").innerHTML =
        "<tr><td></td>" + four.map((l) => `<td><b><a href="ilan.html?id=${encodeURIComponent(l.id)}">${esc(l.title)}</a></b></td>`).join("") + "</tr>" +
        rows.map(([k, fn]) => `<tr><td>${esc(k)}</td>` + four.map((l) => `<td>${esc(fn(l))}</td>`).join("") + "</tr>").join("");
    } else cmp.style.display = "none";
  }

  // ── Yönetim paneli (admin.html) ─────────────────────────────────────────
  function pageAdmin() {
    let reports = [];          // şikayetler (refresh doldurur)
    if (!D.hasServer()) {
      $("#staticWrap").style.display = "block";
      $("#loginWrap").style.display = "none";
      return;
    }
    const show = (logged) => {
      $("#loginWrap").style.display = logged ? "none" : "";
      $("#panelWrap").style.display = logged ? "" : "none";
    };
    // İlanlar yalnız EİDS olumlu yanıtıyla yayına girer; panelde elle "Yayınla" yoktur.
    const NOTE_EIDS = `İlanlar yalnız EİDS olumlu yanıtıyla yayına girer; yönetici dahil kimse elle yayına alamaz.
      Yayından kaldırma, şikayet ve 'yetki düştü' işlemleri sizdedir.`;
    // Hata fırlatmayan sürüm (uç henüz yoksa / JSON değilse {error} döner); 401 → giriş ekranı
    async function apiS(pathname, opts) {
      const r = await safeJson(pathname, Object.assign({
        headers: { "Content-Type": "application/json", "X-Admin-Token": adminToken(), "X-User-Token": A.token() },
      }, opts));
      if (r.status === 401) { sessionStorage.removeItem(adminTokKey); show(false); }
      return r.j;
    }
    async function api(pathname, opts) {
      // Yetki iki kaynaktan gelebilir: admin şifre jetonu ya da yönetici üye oturumu
      const r = await fetch(pathname, Object.assign({
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Token": adminToken(),
          "X-User-Token": A.token(),
        },
      }, opts));
      if (r.status === 401) { sessionStorage.removeItem(adminTokKey); show(false); throw new Error("unauthorized"); }

      return r.json();
    }
    let rows = [], msgs = [], users = [];
    const STATUS = {
      active: ["Yayında", "var(--deal)"],
      pending: ["Beklemede", "var(--accent)"],
      rejected: ["Yayında Değil", "var(--over)"],
    };

    // Fotoğraf deposu doluluk kutusu (kota config.upload.quota'dan gelir).
    function renderStorage(st) {
      const box = $("#storageBox");
      if (!box) return;
      if (!st) { box.style.display = "none"; return; }
      box.style.display = "";
      const mb = (b) => (b / 1048576).toFixed(b < 10485760 ? 1 : 0) + " MB";
      const pct = Math.min(100, st.usedPct || 0);
      const fill = $("#storageFill");
      fill.style.width = pct + "%";
      fill.style.background = pct >= 95 ? "var(--over)" : pct >= (st.warnPct || 80) ? "var(--accent)" : "var(--deal)";
      $("#storageTxt").textContent =
        `${mb(st.usedBytes)} / ${mb(st.siteQuotaBytes)} kullanıldı (%${pct}) · ${st.files} dosya · ` +
        `üye başına ${mb(st.userQuotaBytes)}, ilan başına ${mb(st.listingQuotaBytes)} sınır`;
      $("#storageTop").innerHTML = (st.topUsers || []).length
        ? "<b>En çok yer kaplayanlar:</b> " + st.topUsers.slice(0, 5).map((u) =>
            `${esc(u.name || u.uid)} — ${mb(u.bytes)} (${u.listings} ilan)`).join(" · ")
        : "";
      const warn = $("#storageWarn");
      if (warn) {
        warn.style.display = pct >= (st.warnPct || 80) ? "" : "none";
        const t = $("#storageWarnTxt");
        if (t) t.textContent = `${mb(st.usedBytes)} / ${mb(st.siteQuotaBytes)} (%${pct}). ` +
          "Eski ilanların fotoğraflarını temizleyin ya da Volume boyutunu büyütün.";
      }
    }

    async function refresh() {
      const j = await api("api/admin/listings", { method: "GET" });
      rows = j.listings || [];
      { const note = $("#adminNote"); if (note) note.textContent = NOTE_EIDS; }
      // Kalıcılık uyarısı: Railway'de Volume + DATA_DIR yoksa her dağıtımda
      // ilanlar/mesajlar sıfırlanır — yedek almak şart.
      const warn = $("#persistWarn");
      if (warn) warn.style.display = j.persistent === false ? "" : "none";
      // Fotoğraf dizini yazılamıyorsa en tepede kırmızı uyarı
      const uw = $("#uploadWarn");
      if (uw) {
        uw.style.display = j.uploadsOk === false ? "" : "none";
        const ue = $("#uploadErr");
        if (ue) ue.textContent = (j.uploadsError || "bilinmiyor") + " · " + (j.uploadDir || "");
      }
      renderStorage(j.storage);
      try {
        const m = await api("api/admin/messages", { method: "GET" });
        msgs = m.messages || [];
      } catch (e) { msgs = []; }
      try {
        const uu = await api("api/admin/users", { method: "GET" });
        users = uu.users || [];
      } catch (e) { users = []; }
      try {
        const rr = await api("api/admin/reports", { method: "GET" });
        reports = rr.reports || [];
      } catch (e) { reports = []; }
      renderReports();
      const unread = msgs.filter((m) => !m.read).length;
      const stats = [
        ["Yayında", rows.filter((l) => l.status === "active").length],
        ["Bekleyen", rows.filter((l) => l.status === "pending").length],
        ["Öne Çıkan", rows.filter((l) => l.featured && l.status === "active").length],
        ["Toplam Görüntülenme", rows.reduce((a, l) => a + (l.views || 0), 0)],
        ["Okunmamış Mesaj", unread],
        ["Üye", users.length],
      ];
      $("#adminStats").innerHTML = stats.map(([k, v]) => `<div class="stat-box"><b>${fmt(v)}</b><span>${esc(k)}</span></div>`).join("");
      $("#msgBadge").textContent = unread ? "(" + unread + ")" : "";
      $("#userBadge").textContent = users.length ? "(" + users.length + ")" : "";
      render();
      renderMsgs();
      renderUsers();
    }

    // İlan sahibi etiketi: üye hesabı varsa adı/e-postası, yoksa yönetici girişi
    function ownerLabel(l) {
      const u = users.find((x) => x.uid === l.ownerId);
      return u ? u.name + " (" + u.email + ")" : (l.ownerId ? "üye silinmiş" : "yönetici");
    }

    // ── İlan listesi ─────────────────────────────────────────────────────
    function render() {
      const f = $("#adminFilter").value;
      const q = $("#adminSearch").value.trim().toLocaleLowerCase("tr");
      const list = rows.filter((l) => (!f || l.status === f) &&
        (!q || (l.title || "").toLocaleLowerCase("tr").includes(q) || l.id.toLowerCase().includes(q)));
      $("#adminCount").textContent = list.length + " ilan";
      $("#adminTable").innerHTML = '<tr><th>İlan</th><th>Fiyat</th><th>Durum</th><th style="text-align:right">İşlem</th></tr>' +
        (list.length ? list.map((l) => {
          const [sl, sc] = STATUS[l.status] || ["—", "var(--muted)"];
          return `<tr>
            <td><a href="ilan.html?id=${encodeURIComponent(l.id)}" target="_blank" rel="noopener"><b>${esc(l.title)}</b></a><br>
              <small style="color:var(--muted)">${esc(l.id)} · ${l.segment === "vasita" ? "Araç" : "Taşınmaz"} · ${esc(l.city)}/${esc(l.district)} · ${esc(ownerLabel(l))} · ${new Date(l.date).toLocaleDateString("tr-TR")} · ${EMLAK.icon("eye")} ${fmt(l.views || 0)}${(l.photos || []).length ? " · " + EMLAK.icon("camera") + " " + l.photos.length : " · fotoğrafsız"}${l.featured ? " · " + EMLAK.icon("star") + " Öne Çıkan" : ""}</small>
              ${(l.details || {}).tasinmazNo ? `<br><small>${EMLAK.icon("idcard")} Taşınmaz No: <b>${esc(l.details.tasinmazNo)}</b>${(l.seller || {}).license ? " · Yetki No: <b>" + esc(l.seller.license) + "</b>" : ""}</small>` : (l.segment || "emlak") === "emlak" ? '<br><small style="color:var(--over)">' + EMLAK.icon("warn") + ' Taşınmaz numarası yok</small>' : ""}
              ${(l.dupOf || []).length ? `<br><small style="color:var(--over);font-weight:700">${EMLAK.icon("warn")} Aynı taşınmaz numarası başka ilanda: ${esc(l.dupOf.join(", "))} — onaylamadan önce kontrol edin</small>` : ""}
              ${l.reported ? '<br><small style="color:var(--over);font-weight:700">' + EMLAK.icon("flag") + ' Şikayetler nedeniyle incelemede</small>' : ""}
              ${l.eids && l.eids.expires ? `<br><small class="muted">Eski (elle yüklenen) izin belgesi · bitiş ${esc(fmtDay(l.eids.expires + "T12:00:00"))} · <a href="#" data-eids-open="${esc(l.id)}">Belgeyi aç</a></small>` : ""}</td>
            <td><b>${fmt(l.price)} ₺${priceSuffix(l)}</b></td>
            <td class="my-state"><span style="color:${sc};font-weight:700">${sl}</span>${eidsStateHTML(l) || ((l.segment || "emlak") !== "diger" && l.status !== "active" ? '<small class="eids-msg">EİDS sorgusu yok</small>' : "")}</td>
            <td style="text-align:right;white-space:nowrap">
              ${l.status === "pending" ? `<button class="btn ghost sm" data-act="reject" data-id="${esc(l.id)}">Reddet</button>` : ""}
              ${l.status === "active" ? `<button class="btn ghost sm" data-act="reject" data-id="${esc(l.id)}">Yayından Kaldır</button>` : ""}
              ${l.status === "active" ? `<button class="btn ghost sm" data-act="${l.featured ? "unfeature" : "feature"}" data-id="${esc(l.id)}">${EMLAK.icon("star")} ${l.featured ? "Kaldır" : "Öne Çıkar"}</button>` : ""}
              <button class="btn ghost sm" data-act="edit" data-id="${esc(l.id)}">Düzenle</button>
              <button class="btn ghost sm" data-act="remove" data-id="${esc(l.id)}" style="color:var(--over);border-color:var(--over)">Sil</button>
            </td></tr>`;
        }).join("") : '<tr><td colspan="4" style="text-align:center;color:var(--muted);padding:24px">Bu durumda ilan yok.</td></tr>');
      $$("#adminTable [data-eids-open]").forEach((a) => a.addEventListener("click", async (e) => {
        e.preventDefault();
        const r = await fetch("api/listing/eids-doc?id=" + encodeURIComponent(a.dataset.eidsOpen), { headers: { "X-Admin-Token": adminToken(), "X-User-Token": A.token() } });
        if (!r.ok) { alert("Belge açılamadı."); return; }
        const url = URL.createObjectURL(await r.blob()); window.open(url, "_blank"); setTimeout(() => URL.revokeObjectURL(url), 60000);
      }));
      $$("#adminTable [data-act]").forEach((b) => b.addEventListener("click", async () => {
        const act = b.dataset.act, id = b.dataset.id;
        if (act === "edit") {
          const l = rows.find((x) => x.id === id);
          openListingEditor(l, (patch) =>
            api("api/admin/action", { method: "POST", body: JSON.stringify({ id: l.id, action: "edit", value: patch }) })
              .then((r) => { if (!r || !r.error) refresh().catch(() => {}); return r; }));
          return;
        }
        const l0 = rows.find((x) => x.id === id);
        if (act === "reject" && l0 && l0.status === "active" &&
            !confirm("İlan yayından kaldırılacak ve ziyaretçilere görünmeyecek. Emin misiniz?")) return;
        if (act === "remove" && !confirm("İlan kalıcı olarak silinecek. Emin misiniz?")) return;
        try {
          const r = await api("api/admin/action", { method: "POST", body: JSON.stringify({ id, action: act }) });
          if (r && r.error) alert(r.error);
        } catch (e) { /* 401 → giriş ekranına döner */ }
        refresh().catch(() => {});
      }));
    }

    // ── Mesajlar ─────────────────────────────────────────────────────────
    function renderMsgs() {
      const only = $("#msgFilter").value;
      const list = msgs.filter((m) => (only !== "new" || !m.read));
      $("#msgCount").textContent = list.length + " mesaj";
      $("#msgTable").innerHTML = '<tr><th>Gönderen</th><th>Mesaj</th><th style="text-align:right">İşlem</th></tr>' +
        (list.length ? list.map((m) => `<tr${m.read ? "" : ' style="background:color-mix(in srgb, var(--primary) 6%, transparent)"'}>
          <td><b>${esc(m.name)}</b><br>
            <a href="tel:${esc(String(m.phone).replace(/[^\d+]/g, ""))}">${esc(m.phone)}</a>
            ${m.email ? `<br><a href="mailto:${esc(m.email)}">${esc(m.email)}</a>` : ""}
            <br><small style="color:var(--muted)">${new Date(m.date).toLocaleString("tr-TR")}</small></td>
          <td>${esc(m.message)}<br><small style="color:var(--muted)">İlan: <a href="ilan.html?id=${encodeURIComponent(m.listingId)}" target="_blank" rel="noopener">${esc(m.listingTitle || m.listingId)}</a></small></td>
          <td style="text-align:right;white-space:nowrap">
            <a class="btn sm ghost" href="https://wa.me/${esc(String(m.phone).replace(/\D/g, "").replace(/^0/, "90"))}" target="_blank" rel="noopener">WhatsApp</a>
            <button class="btn ghost sm" data-msg="${esc(m.mid)}" data-mact="${m.read ? "unread" : "read"}">${m.read ? "Okunmadı" : "Okundu"}</button>
            <button class="btn ghost sm" data-msg="${esc(m.mid)}" data-mact="remove" style="color:var(--over);border-color:var(--over)">Sil</button>
          </td></tr>`).join("")
          : '<tr><td colspan="3" style="text-align:center;color:var(--muted);padding:24px">Henüz mesaj yok.</td></tr>');
      $$("#msgTable [data-msg]").forEach((b) => b.addEventListener("click", async () => {
        if (b.dataset.mact === "remove" && !confirm("Mesaj silinecek. Emin misiniz?")) return;
        try {
          await api("api/admin/message", { method: "POST", body: JSON.stringify({ id: b.dataset.msg, action: b.dataset.mact }) });
        } catch (e) { /* 401 */ }
        refresh().catch(() => {});
      }));
    }

    // ── Üyeler ───────────────────────────────────────────────────────────
    function renderUsers() {
      const q = $("#userSearch").value.trim().toLocaleLowerCase("tr");
      const list = users.filter((u) => !q ||
        (u.name || "").toLocaleLowerCase("tr").includes(q) || (u.email || "").includes(q));
      $("#userCount").textContent = list.length + " üye";
      $("#userTable").innerHTML = '<tr><th>Üye</th><th>İlan</th><th>Durum</th><th style="text-align:right">İşlem</th></tr>' +
        (list.length ? list.map((u) => `<tr>
          <td><b>${esc(u.name)}</b>${u.role === "admin" ? ' <span class="chip" style="padding:2px 8px">yönetici</span>' : ""}<br>
            <small style="color:var(--muted)"><a href="mailto:${esc(u.email)}">${esc(u.email)}</a>${u.phone && u.phone.display ? " · " + esc(u.phone.display) : ""}<br>
            Kayıt: ${new Date(u.created).toLocaleDateString("tr-TR")}${u.lastLogin ? " · Son giriş: " + new Date(u.lastLogin).toLocaleDateString("tr-TR") : ""}</small></td>
          <td>${fmt(u.listings)}</td>
          <td><span style="color:${u.banned ? "var(--over)" : "var(--deal)"};font-weight:700">${u.banned ? "Askıda" : "Aktif"}</span></td>
          <td style="text-align:right;white-space:nowrap">
            <button class="btn ghost sm" data-user="${esc(u.uid)}" data-uact="${u.role === "admin" ? "unadmin" : "admin"}">${u.role === "admin" ? "Yetkiyi al" : "Yönetici yap"}</button>
            <button class="btn ghost sm" data-user="${esc(u.uid)}" data-uact="${u.banned ? "unban" : "ban"}">${u.banned ? "Askıyı kaldır" : "Askıya al"}</button>
            <button class="btn ghost sm" data-user="${esc(u.uid)}" data-uact="password">Şifre ata</button>
            <button class="btn ghost sm" data-user="${esc(u.uid)}" data-uact="remove" style="color:var(--over);border-color:var(--over)">Sil</button>
          </td></tr>`).join("")
          : '<tr><td colspan="4" style="text-align:center;color:var(--muted);padding:24px">Henüz üye yok.</td></tr>');
      $$("#userTable [data-user]").forEach((b) => b.addEventListener("click", async () => {
        const act = b.dataset.uact;
        let value;
        if (act === "password") {
          value = prompt("Bu üye için yeni şifre (en az 8 karakter):");
          if (!value) return;
        }
        if (act === "admin" && !confirm("Bu üyeye YÖNETİCİ yetkisi verilecek: ilanları onaylayabilir, silebilir ve üyeleri yönetebilir. Emin misiniz?")) return;
        if (act === "remove" && !confirm("Üye ve TÜM ilanları kalıcı olarak silinecek. Emin misiniz?")) return;
        try {
          const r = await api("api/admin/user", { method: "POST", body: JSON.stringify({ id: b.dataset.user, action: act, value }) });
          if (r && r.error) alert(r.error);
          else if (act === "password") alert("Yeni şifre atandı. Üyeye güvenli bir kanaldan iletin.");
        } catch (e) { /* 401 */ }
        refresh().catch(() => {});
      }));
    }

    // Sekmeler
    $$("#adminTabs .tab-btn").forEach((b) => b.addEventListener("click", () => {
      $$("#adminTabs .tab-btn").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      $("#tabListings").style.display = b.dataset.tab === "listings" ? "" : "none";
      $("#tabMessages").style.display = b.dataset.tab === "messages" ? "" : "none";
      $("#tabUsers").style.display = b.dataset.tab === "users" ? "" : "none";
      $("#tabReports").style.display = b.dataset.tab === "reports" ? "" : "none";
      if ($("#tabAuctions")) $("#tabAuctions").style.display = b.dataset.tab === "auctions" ? "" : "none";
      if ($("#tabEids")) { $("#tabEids").style.display = b.dataset.tab === "eids" ? "" : "none"; if (b.dataset.tab === "eids") loadEids().catch(() => {}); }
    }));
    // ── EİDS: durum kartı (mod, yapılandırma, health, bağlantı testi, çıkış IP'si), "yetki düştü",
    //    askıdaki sorgular, alarmlar, denetim kaydı, destek kaydı kopyala
    const E_MODE = { mock: "MOCK — canlı EİDS'e istek atılmıyor", live: "CANLI", "live-yapilandirma-eksik": "CANLI mod yapılandırması eksik (EIDS_* ENV)", unconfigured: "Yapılandırılmadı" };
    const modeLabel = (m) => (m == null || m === "" ? "—" : (E_MODE[m] || String(m)));
    async function loadEids() {
      const box = $("#eidsAdmin");
      const r = await apiS("api/admin/eids/status");
      if (!r || r.error) { box.innerHTML = `<div class="home-empty">EİDS durumu alınamadı.${r && r.error ? " " + esc(r.error) : ""}</div>`; return; }
      const when = (s) => { const d = new Date(s); return isNaN(d) ? "" : d.toLocaleString("tr-TR"); };
      const held = Array.isArray(r.held) ? r.held : [], alarms = Array.isArray(r.alarms) ? r.alarms : [], recent = Array.isArray(r.recent) ? r.recent : [];
      const cf = r.configured || {}, md = r.modes || {};
      const apiAuth = cf.apiAuth != null ? cf.apiAuth : cf.basicAuth;
      const yn = (v, a, b) => (v == null ? "—" : v ? a : b);
      const cell = (k, v, cls) => `<div class="es-cell"><span>${esc(k)}</span><b${cls ? ` class="${cls}"` : ""}>${esc(v)}</b></div>`;
      $("#eidsBadge").textContent = held.length ? "(" + held.length + ")" : "";
      box.innerHTML = `
        <div class="detail-card eids-status" id="eidsStatusCard">
          <h3>${EMLAK.icon("shield")} EİDS durumu</h3>
          <div class="es-grid">
            ${cell("Genel mod", modeLabel(r.mode))}
            ${cell("İlan yayını", yn(r.publishEnabled, "Açık", "Kapalı (LISTINGS_PUBLISH_ENABLED)"), r.publishEnabled === false ? "es-bad" : "")}
            ${cell("Taşınmaz API", modeLabel(md.tasinmaz))}
            ${cell("Araç API", modeLabel(md.arac))}
            ${cell("Kimlik (e-Devlet)", modeLabel(md.kimlik))}
            ${cell("SMS", modeLabel(md.sms))}
            ${cell("Firma kodu", yn(cf.firmaKod, "Tanımlı", "Yok"), cf.firmaKod === false ? "es-bad" : "")}
            ${cell("API kimlik bilgisi", yn(apiAuth, "Tanımlı", "Yok"), apiAuth === false ? "es-bad" : "")}
            ${cell("SMS yapılandırması", yn(cf.sms, "Tanımlı", "Yok"))}
            ${cell("GSM biçimi", r.gsmFormat == null ? "—" : String(r.gsmFormat) + " hane")}
            ${cell("Bekleyen sorgu", r.pending == null ? "—" : String(r.pending))}
            ${cell("Zamanlanmış", r.queued == null ? "—" : String(r.queued))}
          </div>
          <div class="es-tools">
            <button class="btn ghost sm" id="eidsHealthBtn" type="button">Health</button>
            <button class="btn ghost sm" id="eidsConnBtn" type="button">Bağlantı testi</button>
            <button class="btn ghost sm" id="eidsIpBtn" type="button">Çıkış IP'si</button>
          </div>
          <p class="notice" id="eidsToolOut" role="status" hidden></p>
        </div>
        <div class="detail-card eids-status" id="eidsRevokeCard">
          <h3>${EMLAK.icon("ban")} Yetki düştü</h3>
          <p class="muted">Taşınmaz sahibi ya da araç sahibi yetkiyi geri aldıysa ilanı bulun ve yayından düşürün. İlan silinmez.</p>
          <div class="es-find"><label class="sr-only" for="eidsFindQ">İlan no, taşınmaz no ya da plaka</label>
            <input id="eidsFindQ" type="search" maxlength="40" placeholder="İlan no / taşınmaz no / plaka" autocomplete="off">
            <button class="btn sm" id="eidsFindBtn" type="button">${EMLAK.icon("search")} Ara</button></div>
          <div id="eidsFindOut"></div>
        </div>
        ${held.length ? `<h3 class="es-h">${EMLAK.icon("warn")} Yönetici müdahalesi bekleyen ilanlar</h3><div class="es-scroll"><table class="admin-table"><tr><th>İlan</th><th>Neden</th><th></th></tr>${held.map((h) =>
          `<tr><td>${esc(h.id)}</td><td>${esc(h.reason || "")}</td><td style="text-align:right"><button class="btn ghost sm" data-eids-retry="${esc(h.id)}" type="button">Yeniden dene</button></td></tr>`).join("")}</table></div>` : ""}
        ${alarms.length ? `<h3 class="es-h">${EMLAK.icon("bell")} Son alarmlar</h3><ul>${alarms.slice(0, 8).map((a) => `<li><small>${esc(when(a.at))}</small> · <b>${esc(a.err || "")}</b> · ${esc(a.ilanNo || "")} — ${esc(a.alarm || "")}</li>`).join("")}</ul>` : ""}
        <h3 class="es-h">Denetim kaydı (son ${recent.length})</h3>
        <div class="es-scroll"><table class="admin-table"><tr><th>Zaman</th><th>İlan</th><th>Taşınmaz / plaka</th><th>HTTP</th><th>ERR</th><th>Sonuç</th><th></th></tr>${recent.length ? recent.map((e, i) =>
          `<tr><td><small>${esc(when(e.at))}</small></td><td>${esc(e.ilanNo || "")}</td><td>${esc(e.tasinmazId == null ? (e.plaka || "") : e.tasinmazId)}</td><td>${esc(e.httpStatus == null ? "" : e.httpStatus)}</td><td>${esc(e.err || "")}</td><td>${esc(e.outcome || e.type || "")}</td><td style="text-align:right">${e.support ? `<button class="btn ghost sm" data-eids-copy="${i}" type="button">Destek kaydını kopyala</button>` : ""}</td></tr>`).join("") : '<tr><td colspan="7" style="color:var(--muted)">Henüz sorgu yok.</td></tr>'}</table></div>`;

      const toolOut = (html) => { const o = $("#eidsToolOut"); o.hidden = false; o.innerHTML = html; };
      const mockNote = (m) => (m === "mock" ? ' <span class="muted">MOCK — canlıya istek atılmadı</span>' : "");
      const busy = async (btn, fn) => { btn.disabled = true; try { await fn(); } finally { btn.disabled = false; } };
      $("#eidsHealthBtn").addEventListener("click", (ev) => busy(ev.currentTarget, async () => {
        const x = await apiS("api/admin/eids/health", { method: "POST", body: "{}" });
        if (!x || x.error) return toolOut(`<span class="eids-err">${EMLAK.icon("warn")} Health: ${esc((x && x.error) || "yanıt alınamadı")}</span>`);
        toolOut(`<b class="${x.ok ? "eids-okmsg" : "eids-err"}">${EMLAK.icon(x.ok ? "check" : "warn")} Health: ${x.ok ? "çalışıyor" : "yanıt vermedi"}</b>` +
          ` · mod ${esc(modeLabel(x.mode))}${x.httpStatus != null ? " · HTTP " + esc(x.httpStatus) : ""}${x.ms != null ? " · " + esc(x.ms) + " ms" : ""}${x.note ? " · " + esc(x.note) : ""}${mockNote(x.mode)}`);
      }));
      $("#eidsConnBtn").addEventListener("click", (ev) => busy(ev.currentTarget, async () => {
        const x = await apiS("api/admin/eids/conntest", { method: "POST", body: "{}" });
        if (!x || x.error) return toolOut(`<span class="eids-err">${EMLAK.icon("warn")} Bağlantı testi: ${esc((x && x.error) || "yanıt alınamadı")}</span>`);
        const ok = x.result === "ok";
        const FALLBACK = { ok: "Bağlantı tamam", auth: "Şifre hatalı", ip: "IP yetkisi yok", other: "Beklenmeyen yanıt" };
        toolOut(`<b class="${ok ? "eids-okmsg" : "eids-err"}">${EMLAK.icon(ok ? "check" : "warn")} ${esc(x.label || FALLBACK[x.result] || "Sonuç bilinmiyor")}</b>` +
          `${x.httpStatus != null ? " · HTTP " + esc(x.httpStatus) : ""}${x.code ? " · " + esc(x.code) : ""}${mockNote(x.mode)}`);
      }));
      $("#eidsIpBtn").addEventListener("click", (ev) => busy(ev.currentTarget, async () => {
        const x = await apiS("api/admin/eids/egress-ip", { method: "GET" });
        if (!x || x.error || !x.ip) return toolOut(`<span class="eids-err">${EMLAK.icon("warn")} Çıkış IP'si alınamadı${x && x.error ? ": " + esc(x.error) : "."}</span>`);
        toolOut(`Sunucunun çıkış IP'si: <b>${esc(x.ip)}</b> <span class="muted">(EİDS tarafında yetkilendirilen IP ile aynı olmalı)</span>`);
      }));

      // Yetki düştü: ara → satırda düğme → onay penceresi → revoke
      async function findRun() {
        const q = $("#eidsFindQ").value.trim();
        const out = $("#eidsFindOut");
        if (q.length < 2) { out.innerHTML = '<p class="kf-hint">En az 2 karakter yazın.</p>'; return; }
        out.innerHTML = '<p class="kf-hint">Aranıyor…</p>';
        const x = await apiS("api/admin/eids/find?q=" + encodeURIComponent(q), { method: "GET" });
        if (!x || x.error) { out.innerHTML = `<p class="notice"><span class="eids-err">${EMLAK.icon("warn")} ${esc((x && x.error) || "Arama yapılamadı.")}</span></p>`; return; }
        const list = Array.isArray(x.listings) ? x.listings : [];
        const ST = { active: "Yayında", pending: "Beklemede", rejected: "Yayında değil" };
        out.innerHTML = list.length ? `<div class="es-scroll"><table class="admin-table"><tr><th>İlan</th><th>Taşınmaz no / plaka</th><th>Durum</th><th></th></tr>${list.map((l) => `<tr>
            <td><b>${esc(l.title || "")}</b><br><small class="muted">${esc(l.id)} · ${l.segment === "vasita" ? "Araç" : "Taşınmaz"}${l.owner ? " · " + esc(typeof l.owner === "object" ? (l.owner.name || l.owner.email || "") : l.owner) : ""}</small></td>
            <td>${esc(l.tasinmazNo || l.plaka || "")}</td>
            <td class="my-state">${esc(ST[l.status] || l.status || "")}${eidsStateHTML({ status: l.status, eidsCheck: l.eidsState ? { state: l.eidsState } : null })}</td>
            <td style="text-align:right">${l.eidsState === "YETKI_DUSTU" ? "" : `<button class="btn ghost sm es-danger" data-eids-revoke="${esc(l.id)}" type="button">Yetki düştü</button>`}</td></tr>`).join("")}</table></div>`
          : '<p class="kf-hint">Eşleşen ilan bulunamadı.</p>';
        $$("#eidsFindOut [data-eids-revoke]").forEach((bt) => bt.addEventListener("click", () => {
          const l = list.find((y) => y.id === bt.dataset.eidsRevoke) || { id: bt.dataset.eidsRevoke };
          openConfirmModal({
            title: "Yetki düştü — " + l.id,
            text: `“${l.title || l.id}” ilanı 'yetki düştü' olarak işaretlenecek ve yayından düşecek. İlan silinmez; sahibi yeniden doğrulama yapabilir.`,
            noteLabel: "Not (isteğe bağlı)", okText: "Yetki düştü olarak işaretle",
            onOk: async (note) => {
              const y = await apiS("api/admin/eids/revoke", { method: "POST", body: JSON.stringify({ id: l.id, note }) });
              if (!y || !y.ok) return (y && y.error) || "İşlem tamamlanamadı.";
              findRun(); refresh().catch(() => {});
              return null;
            },
          });
        }));
      }
      $("#eidsFindBtn").addEventListener("click", findRun);
      $("#eidsFindQ").addEventListener("keydown", (e) => { if (e.key === "Enter") findRun(); });

      $$("#eidsAdmin [data-eids-retry]").forEach((bt) => bt.addEventListener("click", async () => {
        bt.disabled = true;
        const x = await apiS("api/admin/eids/retry", { method: "POST", body: JSON.stringify({ id: bt.dataset.eidsRetry }) });
        if (x && x.error) { bt.disabled = false; bt.insertAdjacentHTML("afterend", ` <small class="eids-err">${esc(x.error)}</small>`); return; }
        loadEids().catch(() => {});
      }));
      $$("#eidsAdmin [data-eids-copy]").forEach((bt) => bt.addEventListener("click", async () => {
        const text = String(recent[Number(bt.dataset.eidsCopy)].support || "");
        try { await navigator.clipboard.writeText(text); } catch (e) { const ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select(); try { document.execCommand("copy"); } catch (e2) { /* kopyalanamadı */ } document.body.removeChild(ta); }
        const old = bt.textContent; bt.textContent = "Kopyalandı"; setTimeout(() => { bt.textContent = old; }, 1500);
      }));
    }
    // ── Şikayetler
    function renderReports() {
      const open = reports.filter((r) => r.status === "open");
      $("#repBadge").textContent = open.length ? "(" + open.length + ")" : "";
      const ST = { active: "Yayında", pending: "İncelemede", rejected: "Kaldırıldı" };
      $("#repTable").innerHTML = '<tr><th>İlan</th><th>Neden</th><th>Durum</th><th style="text-align:right">İşlem</th></tr>' +
        (reports.length ? reports.map((r) => `<tr${r.status === "open" ? "" : ' style="opacity:.55"'}>
          <td><a href="ilan.html?id=${encodeURIComponent(r.listingId)}" target="_blank" rel="noopener"><b>${esc(r.listingTitle || r.listingId)}</b></a>
            <br><small style="color:var(--muted)">${esc(r.listingId)} · ${new Date(r.date).toLocaleString("tr-TR")}${r.uid ? " · üye" : ""}</small></td>
          <td>${esc(r.reason)}${r.note ? `<br><small>${esc(r.note)}</small>` : ""}</td>
          <td>${r.status === "open" ? '<b style="color:var(--over)">Açık</b>' : "Kapandı"}<br><small>İlan: ${esc(ST[r.listingStatus] || r.listingStatus)}</small></td>
          <td style="text-align:right;white-space:nowrap">${r.status === "open" ? `
            <button class="btn ghost sm" data-rep="dismiss" data-id="${esc(r.rid)}">Asılsız</button>
            <button class="btn ghost sm" data-rep="reject" data-id="${esc(r.rid)}" style="color:var(--over);border-color:var(--over)">Yayından Kaldır</button>` : ""}</td></tr>`).join("")
          : '<tr><td colspan="4" style="text-align:center;color:var(--muted);padding:24px">Şikayet yok.</td></tr>');
      $$("#repTable [data-rep]").forEach((bt) => bt.addEventListener("click", async () => {
        if (bt.dataset.rep === "reject" && !confirm("İlan yayından kaldırılacak. Emin misiniz?")) return;
        const r = await api("api/admin/report", { method: "POST", body: JSON.stringify({ rid: bt.dataset.id, action: bt.dataset.rep }) });
        if (r && r.error) alert(r.error);
        refresh();
      }));
    }
    $("#userSearch").addEventListener("input", renderUsers);

    $("#adminFilter").addEventListener("change", render);
    $("#adminSearch").addEventListener("input", render);
    $("#msgFilter").addEventListener("change", renderMsgs);
    $("#loginBtn").addEventListener("click", async () => {
      try {
        const r = await fetch("api/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pass: $("#adminPass").value }) });
        const j = await r.json();
        if (!j.token) { $("#loginOut").innerHTML = `<span style="color:var(--over)">${esc(j.error || "Giriş başarısız.")}</span>`; return; }
        sessionStorage.setItem(adminTokKey, j.token);
        $("#adminPass").value = "";
        show(true);
        refresh().catch(() => {});
      } catch (e) {
        $("#loginOut").innerHTML = '<span style="color:var(--over)">Sunucuya ulaşılamadı.</span>';
      }
    });
    $("#adminPass").addEventListener("keydown", (e) => { if (e.key === "Enter") $("#loginBtn").click(); });

    // Giriş yolu seçimi: yönetici şifresi ↔ yönetici yetkili üye hesabı
    $$("#adminLoginTabs .tab-btn").forEach((b) => b.addEventListener("click", () => {
      $$("#adminLoginTabs .tab-btn").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      $("#passLogin").style.display = b.dataset.mode === "pass" ? "" : "none";
      $("#userLogin").style.display = b.dataset.mode === "user" ? "" : "none";
    }));

    // Üye hesabıyla giriş: rolü "admin" olan hesaplar panele girer
    async function userLogin() {
      const out = $("#userLoginOut"), btn = $("#userLoginBtn");
      const email = $("#admEmail").value.trim(), pass = $("#admPass2").value;
      if (!email || !pass) { out.innerHTML = '<span style="color:var(--over)">E-posta ve şifrenizi girin.</span>'; return; }
      btn.disabled = true; btn.textContent = "Giriş yapılıyor…";
      try {
        const r = await A.login(email, pass);
        if (!r || !r.token) {
          out.innerHTML = `<span style="color:var(--over)">${esc((r && r.error) || "Giriş başarısız.")}</span>`;
        } else if ((r.user || {}).role !== "admin") {
          out.innerHTML = '<span style="color:var(--over)">Bu hesabın yönetici yetkisi yok. Yetkiyi mevcut bir yönetici “Üyeler” sekmesinden verebilir.</span>';
        } else {
          sessionStorage.removeItem(adminLogoutKey);
          $("#admPass2").value = "";
          show(true);
          refresh().catch(() => {});
        }
      } catch (e) {
        out.innerHTML = '<span style="color:var(--over)">Sunucuya ulaşılamadı.</span>';
      }
      btn.disabled = false; btn.textContent = "Hesabımla Giriş Yap";
    }
    $("#userLoginBtn").addEventListener("click", userLogin);
    $("#admPass2").addEventListener("keydown", (e) => { if (e.key === "Enter") userLogin(); });

    $("#logoutBtn").addEventListener("click", () => {
      sessionStorage.removeItem(adminTokKey);
      // Yönetici üye oturumu site genelinde açık kalır; panel kapanır
      sessionStorage.setItem(adminLogoutKey, "1");
      show(false);
    });
    $("#exportBtn").addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(rows, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "emlakai-ilanlar-yedek.json";
      a.click();
      URL.revokeObjectURL(a.href);
    });
    // Yedekten geri yükleme (Volume yoksa dağıtım sonrası ilanları geri getirir)
    $("#importBtn").addEventListener("click", () => $("#importFile").click());
    $("#importFile").addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = "";
      if (!file) return;
      if (!confirm("Yedekteki ilanlar mevcut ilan listesinin YERİNE yüklenecek (mevcut liste önce sunucuda yedeklenir). Devam edilsin mi?")) return;
      try {
        const parsed = JSON.parse(await file.text());
        const listings = Array.isArray(parsed) ? parsed : parsed.listings;
        const r = await api("api/admin/import", { method: "POST", body: JSON.stringify({ listings }) });
        if (r && r.error) alert(r.error);
        else alert(r.count + " ilan geri yüklendi. Önceki " + r.before + " ilanın yedeği sunucuda saklandı (backups/" + r.backup + ").");
      } catch (err) { alert("Yedek dosyası okunamadı."); }
      refresh().catch(() => {});
    });
    const isAdminUser = () => ((A.user() || {}).role === "admin");
    const panelClosed = () => sessionStorage.getItem(adminLogoutKey) === "1";
    if ((adminToken() || isAdminUser()) && !panelClosed()) {
      show(true);
      refresh().catch(() => show(false));
    } else {
      show(false);
      if (isAdminUser()) { // hesabı zaten yönetici: "Hesabımla Giriş" sekmesini öne al
        const tab = document.querySelector('#adminLoginTabs [data-mode="user"]');
        if (tab) tab.click();
        $("#admEmail").value = (A.user() || {}).email || "";
      }
    }
  }

  // ── Başlat ──────────────────────────────────────────────────────────────
  document.addEventListener("DOMContentLoaded", async () => {
    await D.init(); // sunucu API'si varsa ilanları oradan yükle
    // Oturum sunucuda hâlâ geçerli mi? (süre dolumu / askıya alınma)
    if (D.hasServer() && A.token()) await A.refresh();
    initChrome();
    const page = document.body.dataset.page;
    initLaunchBar();
    const routes = {
      index: pageIndex, ilanlar: pageIlanlar, ilan: pageIlan,
      "ilan-ver": pageIlanVer, degerleme: pageDegerleme,
      giris: pageGiris, hesap: pageHesap, magaza: pageMagaza,
      asistan: pageAsistan, favoriler: pageFavoriler, admin: pageAdmin,
    };
    if (routes[page]) routes[page]();
  });
})();
