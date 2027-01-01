/**
 * İlan AI — ana sayfa (index.html)
 * app.js (çekirdek) dosyasından SONRA yüklenir; ortak yardımcılara yalnız EMLAK.app üzerinden erişir
 * ve kendini EMLAK.app.pages["index"] olarak kaydeder (yönlendirici <body data-page> ile çağırır).
 */
(function () {
  "use strict";
  const { C, D, AI, $, $$, fmt, esc } = EMLAK.app;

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
      const f = text ? AI.parseQuery(text, seg) : {};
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

    // SUNUCUNUN BASTIĞI ADRES KORUNUR: sunucu bu kartları dizine AÇIK sayfaya bağlar (aynı ilanları veren en özel sayfa;
    // server.js renderHomeHtml → liveSlugOf). Sabit biçimli adres (/satilik-daire, /konak) eş sayfa olabilir: açılır ama noindex'tir
    // ve canonical başka sayfayı gösterir. Kartlar burada güncel veriden yeniden çizilirken sunucunun verdiği adres aynen kullanılır;
    // sunucunun basmadığı kart (statik yayın, sayfa açıldıktan sonra gelen ilan) sabit biçime düşer.
    const srvHrefs = (el, keyOf) => {
      const m = {};
      if (el) $$("a[href]", el).forEach((a) => { const h = a.getAttribute("href") || ""; if (/^\/[a-z0-9-]+$/.test(h)) m[keyOf(a)] = h; });
      return m;
    };
    const textOf = (a, sel) => { const e = $(sel, a); return e ? e.textContent.trim() : ""; };

    // Kategori kartları — bağlantılar SEO kategori sayfalarına gider
    const catEl = $("#catGrid");
    if (catEl) {
      const catSrv = srvHrefs(catEl, (a) => textOf(a, "b"));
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
        // "Diğer" segmentinde "Satılık Hayvanlar Alemi" kulağa tuhaf gelir:
        // bu segmentte yalnız tür adı yazılır.
        const title = kd.segment === "diger" ? kd.label : `${cat === "satilik" ? "Satılık" : "Kiralık"} ${kd.label}`;
        kartlar.push({ href: catSrv[title] || `/${cat}-${slug(kd.label)}`, title, n: countOf({ category: cat, kind: k }) });
      });
      // Yalnız ilanı olan kategoriler (boş "İlan bekleniyor" kartları ciddi görünmüyordu)
      catEl.innerHTML = kartlar.filter((k) => k.n).map((k) =>
        `<a class="cat-card" href="${k.href}"><b>${esc(k.title)}</b>
          <span>${fmt(k.n)} ilan</span></a>`).join("");
    }

    // Bölge kartları: ilan sayısı + bölge ₺/m² ve kira tahmini
    const regEl = $("#regionGrid");
    if (regEl) {
      const regSrv = srvHrefs(regEl, (a) => textOf(a, "small") + "|" + textOf(a, "b"));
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
        `<a class="region-card" href="${regSrv[r.city + "|" + r.d] || "/" + bolgeSlug(r)}">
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

  EMLAK.app.pages["index"] = pageIndex;
})();
