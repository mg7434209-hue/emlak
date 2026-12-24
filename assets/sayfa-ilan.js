/**
 * İlan AI — ilan detayı (ilan.html)
 * app.js (çekirdek) dosyasından SONRA yüklenir; ortak yardımcılara yalnız EMLAK.app üzerinden erişir
 * ve kendini EMLAK.app.pages["ilan"] olarak kaydeder (yönlendirici <body data-page> ile çağırır).
 */
(function () {
  "use strict";
  const {
    C, D, AI, A, $, $$, fmt, priceSuffix, fmtPrice, MD, favs, toggleFav, adminToken, pushRecent, bumpViews, safePhoto,
    thumbHTML, esc, UI, EIDS_BADGE_TEXT, LAND, renderCards, jsonLdStr, hasServerLd, hasServerContent, setMetaProp, observeReveals,
    sparkline, unitPrice, partsHTML
  } = EMLAK.app;

  // ÖNE ÇIKAN BİLGİLER (telefonda fiyatın altındaki şerit; en çok 4 madde). Yalnız ilanın KENDİ alanları:
  // değeri olmayan madde atlanır, hiçbir şey uydurulmaz. Sunucudaki bot işlemesi (server.js keyFacts) AYNI sırayı basar.
  function keyFacts(l) {
    const has = (v) => v != null && v !== "" && v !== false;
    let f;
    if (l.segment === "vasita") {
      f = [["Yıl", l.year], ["Km", has(l.km) ? fmt(l.km) + " km" : null], ["Yakıt", l.fuel], ["Vites", l.gear]];
    } else {
      const m2 = l.m2 ? fmt(l.m2) + " m²" : null;
      if (l.segment === "emlak" && LAND.indexOf(l.kind) < 0) {
        f = [["Oda", l.rooms], ["Alan", m2], ["Bina yaşı", l.age == null ? null : (l.age === 0 ? "Sıfır" : l.age)], ["Tür", l.kindLabel]];
      } else {
        // Arsa/arazi ve "diğer": alan + tür, kalan yerlere türe özel alanlardan dolu olan ilk ikisi (maskeli numaralar hariç)
        const d = l.details || {};
        const extra = D.fieldsOfKind(l.kind).filter((x) => x.key !== "tasinmazNo" && x.key !== "plaka" && has(d[x.key]))
          .map((x) => [x.label, d[x.key] === true ? "Var" : d[x.key]]);
        f = [["Alan", m2], ["m² fiyatı", unitPrice(l) ? fmt(unitPrice(l)) + " ₺" : null], ["Tür", l.kindLabel]].concat(extra);
      }
    }
    return f.filter((x) => has(x[1])).slice(0, 4);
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
    // Sunucu ilanı bastıysa ilan YAYINDADIR: liste gecikmiş/eksik olsa da içerik silinmez, noindex eklenmez
    if (!l && hasServerContent("ilan")) return;
    if (!l) {
      const nx = document.createElement("meta");
      nx.name = "robots"; nx.content = "noindex";
      document.head.appendChild(nx);
      root.innerHTML = '<div class="empty"><p class="empty-ic">' + EMLAK.icon("info") + '</p><p>İlan bulunamadı ya da yayından kaldırılmış.</p><p style="margin-top:14px"><a class="btn" href="ilanlar.html">Tüm İlanlara Dön</a></p></div>';
      return;
    }
    const served = hasServerContent("ilan");   // sunucu bu ilanı bastı: <title>, description, canonical ve og:* onun yazdığı gibi kalır
    if (!served) document.title = l.title + " — " + C.brand.name;
    if (!preview) pushRecent(l.id);
    if (preview) { // önizleme herkese açık değil: arama motorlarına kapat
      const nx = document.createElement("meta");
      nx.name = "robots"; nx.content = "noindex, nofollow";
      document.head.appendChild(nx);
    }
    // Dinamik SEO: description, canonical, OG kartları ve ilan JSON-LD'si
    const metaDesc = document.querySelector('meta[name="description"]');
    const descText = l.segment === "vasita"
      ? `${l.title} — ${fmt(l.price)} ₺${priceSuffix(l)}, ${l.year} model, ${fmt(l.km)} km, ${l.fuel}, ${l.gear}, ${l.city}/${l.district}.`
      : `${l.title} — ${fmt(l.price)} ₺${priceSuffix(l)}${l.m2 ? ", " + fmt(l.m2) + " m²" : ""}${l.rooms ? ", " + l.rooms : ""}, ${l.city}/${l.district}.`;
    if (metaDesc && !served) metaDesc.setAttribute("content", descText);
    let canon = document.querySelector('link[rel="canonical"]');
    if (!canon) { canon = document.createElement("link"); canon.rel = "canonical"; document.head.appendChild(canon); }
    if (!served || !canon.href) canon.href = C.seo.siteUrl + "/ilan.html?id=" + encodeURIComponent(l.id);
    // Paylaşım kartları (OG) — statik jenerik değerlerin üzerine yazılır
    const webPhotos = (l.photos || []).filter((p) => safePhoto(p) && !p.startsWith("data:")).map((p) => C.seo.siteUrl + "/" + p);
    if (!served) {
      setMetaProp("og:title", document.title);
      setMetaProp("og:description", descText);
      setMetaProp("og:url", canon.href);
      if (webPhotos.length) setMetaProp("og:image", webPhotos[0]);
    }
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
    // Kategori ve bölge sayfalarına giden içerik yolu sunucuda üretilir (server.js crumbsOf): Google sayfayı çizince de kalsın
    const crumbEl = root.querySelector(".breadcrumb");
    const srvCrumb = crumbEl ? crumbEl.innerHTML : "";
    const b = AI.priceBadge(l);
    const desc = l.desc || AI.describe(l);
    const catLabel = l.category === "satilik" ? "Satılık" : "Kiralık";
    const coreRows = (l.segment === "diger" ? [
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
    ]).filter(Boolean);
    const coreLabels = new Set(coreRows.map((x) => x[0]));   // künyede aynı etiket iki kez yazılmaz (ör. "Isıtma")
    const specs = coreRows
      // Türe özel alanlar (ada/parsel/imar, kat/ısıtma, renk/kasa…) künyeye eklenir
      .concat(Object.keys(l.details || {}).map((k) => {
        const v = l.details[k];
        if (coreLabels.has(D.fieldLabel(k))) return null;   // çekirdek alan zaten gösteriyor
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
    const facts = keyFacts(l);
    // Kendi ilanı (hesap sahibi ya da bu cihazda oluşturulmuş) ve önizleme: iletişim çubuğu çıkmaz
    const meU = A.user();
    const own = !!(l.user || (meU && l.ownerId && meU.uid === l.ownerId));
    const canMsg = D.hasServer();
    const showBar = !preview && !own && (contact || canMsg);
    // Paylaşım grubu yalnız yayındaki (herkese açık) ilanda: önizlemede ve yayında olmayan ilanda çıkmaz
    const shareOk = !preview && !l.user && (!l.status || l.status === "active") && !!EMLAK.share;
    const shareSummary = l.segment === "vasita"
      ? `${l.title}\n${fmtPrice(l)} · ${l.year} · ${fmt(l.km)} km · ${l.fuel} · ${l.gear}\nKonum: ${l.city} / ${l.district}`
      : l.segment === "diger"
      ? `${l.title}\n${fmtPrice(l)} · ${l.kindLabel || ""}\nKonum: ${l.city} / ${l.district}`
      : `${l.title}\n${fmtPrice(l)}${l.rooms ? " · " + l.rooms : ""} · ${fmt(l.m2)} m²\nKonum: ${l.city} / ${l.district}${l.locality ? " · " + l.locality : ""}`;

    root.innerHTML = `
      ${preview ? `<div class="container" style="padding-top:14px"><div class="notice" style="border:1px solid var(--accent);color:var(--accent)">
        <b>Önizleme:</b> Bu ilan ${l.status === "pending" ? "henüz yayında değil" : "yayında değil"} — şu an yalnızca siz görüyorsunuz, ziyaretçilere görünmez.
      </div></div>` : ""}
      <div class="breadcrumb container">
        ${srvCrumb || `<a href="index.html">Ana Sayfa</a> › <a href="ilanlar.html">İlanlar</a> ›
        <a href="ilanlar.html?city=${encodeURIComponent(l.city)}">${esc(l.city)}</a><span class="bc-last"> › ${esc(l.title)}</span>`}
      </div>
      <div class="detail-layout dl3 container">
        <div class="detail-main">
          <h1 class="detail-title">${esc(l.title)}</h1>
          <div class="dm-media">
          <div class="gallery" id="galleryMain">${thumbHTML(l, true)}</div>
          ${(l.photos || []).length > 1 ? `<div class="photo-strip">${l.photos.map((p, i) => `<img src="${EMLAK.thumbOf(safePhoto(p))}" data-photo="${i}" alt="Fotoğraf ${i + 1}" class="${i === 0 ? "sel" : ""}">`).join("")}</div>` : ""}
          </div>
          <div class="detail-card desc-card">
            <h2>Açıklama</h2>
            <p class="desc-text">${esc(desc)}</p>
          </div>
          <div class="detail-card spec-card">
            <h2>İlan Bilgileri</h2>
            <table class="spec-table">${specs.map(([k, v]) => `<tr><td>${esc(k)}</td><td><b>${esc(v)}</b></td></tr>`).join("")}</table>
            ${(l.features || []).length ? `<div class="tags" style="margin-top:14px">${l.features.map((f) => `<span class="chip">✓ ${esc(f)}</span>`).join("")}</div>` : ""}
          </div>
          ${partsHTML(l)}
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
            <p class="notice" style="margin-bottom:12px">Mesajınız ilan sahibine iletilir; site yöneticisi de görebilir. Yanıt verip vermemek ilan sahibine bağlıdır.</p>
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
          <div class="detail-card" id="similarCard">
            <h2>Benzer İlanlar</h2>
            <div class="grid" id="similarGrid"></div>
          </div>
        </div>
        <aside class="side-card">
          <div class="sc-group sc-head">
          <div class="price">${fmtPrice(l)}</div>
          <div class="sc-loc">${EMLAK.icon("pin")} <a href="ilanlar.html?city=${encodeURIComponent(l.city)}">${esc(l.city)}</a>${l.district ? " / " + esc(l.district) : ""}${l.locality ? " / " + esc(l.locality) : ""}</div>
          <div class="eids-badge" id="eidsVerifiedBadge"${l.eidsVerified === true ? "" : " hidden"}>${EMLAK.icon("shield")} ${esc(EIDS_BADGE_TEXT)}</div>
          ${facts.length ? `<dl class="key-facts">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>` : ""}
          ${priceDrop ? `<div class="price-drop">↓ Fiyat düştü — eski fiyat <s>${fmt(priceDrop.old)} ₺</s> (%${priceDrop.pct} indirim)</div>` : ""}
          <div class="stat-line" id="statLine">${statHTML()}</div>
          ${shareOk ? `<div class="top-acts"><button class="btn ghost sm share-top" id="shareTop" type="button">${EMLAK.icon("share")} Paylaş</button>
            <a class="btn ghost sm" id="cmpTop" href="favoriler.html#karsilastir">${EMLAK.icon("compare")} Karşılaştır</a></div>` : ""}
          ${l.featured ? `<span class="chip" style="border-color:var(--accent);color:var(--accent);font-weight:700">${C.featured.label} İlan</span>` : ""}
          ${b ? `<span class="chip" style="border-color:currentColor;color:${b.key === "firsat" ? "var(--deal)" : b.key === "ustu" ? "var(--over)" : "var(--fair)"}">${b.label}${b.pct ? " — piyasadan %" + b.pct + (b.key === "firsat" ? " ucuz" : " pahalı") : ""}</span>` : ""}
          ${est ? `<div class="est-box">
              <b>AI Değerleme</b><br>
              Tahmini değer: <b class="mid">${fmt(est.mid)} ₺${priceSuffix(l)}</b><br>
              <small>Bant: ${fmt(est.low)} – ${fmt(est.high)} ₺${est.perM2 ? " · " + fmt(est.perM2) + " ₺/m²" : ""}</small>
              <div class="range-bar"><span class="dot" style="left:${dotPos}%"></span></div>
              <small style="color:var(--muted)">← ucuz | piyasa | pahalı →</small>
            </div>` : ""}
          </div>
          <div class="sc-rest">
          <div class="sc-group sc-seller">
          <div class="seller">
            <div class="avatar">${l.seller.avatar ? `<img src="${esc(l.seller.avatar)}" alt="" width="40" height="40">` : esc(l.seller.name[0])}</div>
            <div><b>${esc(l.seller.name)}</b><br><small style="color:var(--muted)">${l.seller.type === "sahibinden" ? "Bireysel Satıcı" : l.segment === "vasita" ? "Galeri" : "Emlak Ofisi"}</small>
              ${l.seller.type === "ofis" && l.seller.license ? `<br><small class="license-line">${EMLAK.icon("idcard")} Yetki Belge No: <b>${esc(l.seller.license)}</b></small>` : ""}
              ${l.ownerId ? `<br><a href="magaza.html?u=${encodeURIComponent(l.ownerId)}" class="seller-shop">Mağazasındaki tüm ilanlar →</a>` : ""}</div>
          </div>
          ${contact ? `<a class="btn" id="callBtn" href="#" data-tel="${esc(contact.intl)}" data-tel-label="${esc(contact.display)}">${EMLAK.icon("phone")} Telefonu Göster</a>` : ""}
          ${wa ? `<a class="btn ghost sc-dup" href="${esc(wa)}" target="_blank" rel="noopener">WhatsApp ile Sor</a>` : ""}
          ${l.contact && l.contact.email ? `<a class="btn ghost" href="mailto:${esc(l.contact.email)}?subject=${encodeURIComponent(l.id + " numaralı ilan")}">${EMLAK.icon("mail")} E-posta gönder</a>` : ""}
          ${D.hasServer() ? '<a class="btn sc-dup' + (contact ? " ghost" : "") + '" href="#msgCard">' + EMLAK.icon("mail") + ' Satıcıya mesaj gönder</a>' : ""}
          ${l.contact && l.contact.phone === false ? '<small style="color:var(--muted)">Satıcı telefonunu paylaşmıyor; site içi mesajla ulaşabilirsiniz.</small>' : ""}
          <button class="btn ghost" data-fav="${esc(l.id)}">${EMLAK.icon("heart", favs().includes(l.id) ? "on" : "")} ${favs().includes(l.id) ? "Favorilerde" : "Favorilere Ekle"}</button>
          ${shareOk ? EMLAK.share.groupHTML(canon.href, l.title, shareSummary) : ""}
          <button class="btn ghost sm" id="printBtn" type="button">Yazdır / PDF</button>
          ${l.user ? `<button class="btn ghost" id="removeBtn" style="color:var(--over);border-color:var(--over)">İlanı Kaldır</button>` : ""}
          </div>
          <div class="sc-group sc-safety">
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
          </div>
          ${preview ? "" : (() => { const h = EMLAK.app.promoBoxHTML(l); return h ? `<div class="sc-group sc-promo">${h}</div>` : ""; })()}
          ${MD && l.category === "satilik" && l.segment !== "diger" ? (() => {
            const cr = l.segment === "vasita" ? C.credit.vehicle : C.credit;
            return `<div class="sc-group sc-credit"><div class="est-box">
            <b>${l.segment === "vasita" ? "Taşıt Kredisi" : "Konut Kredisi"} Taksiti</b><br>
            <small>%${cr.defaultRate} aylık faiz, %${cr.maxLtv * 100} kredi ile:</small>
            <ul class="factor-list">${cr.terms.map((t) => { const m = AI.mortgage(l.price * cr.maxLtv, cr.defaultRate, t); return `<li><span>${t >= 12 && t % 12 === 0 ? t / 12 + " yıl" : t + " ay"} vade</span><b>${fmt(Math.round(m.monthly))} ₺/ay</b></li>`; }).join("")}</ul>
          </div></div>`; })() : ""}
          </div>
        </aside>
      </div>
      ${showBar ? `<div class="actbar" id="actBar" role="group" aria-label="Satıcıya ulaş">
        ${contact ? `<a class="btn" id="barCall" href="#" data-tel="${esc(contact.intl)}" data-tel-label="${esc(contact.display)}">${EMLAK.icon("phone")} Ara</a>` : ""}
        ${wa ? `<a class="btn ghost" id="barWa" href="${esc(wa)}" target="_blank" rel="noopener">${EMLAK.icon("chat")} WhatsApp</a>` : ""}
        ${canMsg ? `<a class="btn${contact ? " ghost" : ""}" id="barMsg" href="#msgCard">${EMLAK.icon("mail")} Mesaj</a>` : ""}
      </div>` : ""}`;
    // Telefonda sabit iletişim çubuğu için sayfa altına yer açılır (yükseklik style.css'te)
    document.body.classList.toggle("has-actbar", !!showBar);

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
      if (own) msgCard.style.display = "none";   // kendi ilanı
      else if (meU) {
        // Üye: ad/telefon hesaptan gelir; satıcının yanıtı Hesabım › Mesajlarım'a düşer
        ["#mName", "#mPhone", "#mMail"].forEach((sel) => { const el = $(sel, root); if (el) el.parentElement.style.display = "none"; });
        $(".notice", msgCard).textContent = `${meU.name || "Hesabınız"} adına gönderilir. Adınızı ya da telefonunuzu Hesap Bilgileri'nde gizlediyseniz satıcı görmez. Satıcı yanıt verirse Hesabım › Mesajlarım'da görürsünüz; site yöneticisi de mesajı görebilir.`;
      } else {
        $(".notice", msgCard).innerHTML = `Mesajınız ilan sahibine iletilir; site yöneticisi de görebilir. Yanıt verip vermemek ilan sahibine bağlıdır. <a href="giris.html?next=${encodeURIComponent("ilan.html?id=" + l.id)}">Giriş yaparsanız</a> yanıtı site içinde alırsınız.`;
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
          out.scrollIntoView({ block: "center" });
          return;
        }
        if (!A.user() && !EMLAK.app.normPhone(payload.phone)) {
          const bad = "Telefon numarası geçersiz görünüyor (örn. 05XX XXX XX XX).";
          out.innerHTML = `<span style="color:var(--over)">${bad}</span>`;
          const ph = $("#mPhone", root);
          if (ph) { EMLAK.app.showFieldError(ph, bad); ph.scrollIntoView({ block: "center" }); try { ph.focus({ preventScroll: true }); } catch (e) { /* odak yok */ } }
          return;
        }
        btn.disabled = true; btn.textContent = "Gönderiliyor…";
        try {
          const r = await D.sendMessage(payload);
          if (r && r.ok) {
            out.innerHTML = r.threaded
              ? '<b style="color:var(--deal)">Mesajınız iletildi ✓</b> Yanıtı <a href="hesap.html#mesajlar">Hesabım › Mesajlarım</a>\'da göreceksiniz.'
              : '<b style="color:var(--deal)">Mesajınız iletildi ✓</b> İlan sahibi yanıt verirse yazdığınız telefondan ulaşır.';
            btn.textContent = "Gönderildi ✓";
            out.scrollIntoView({ block: "center" });   // telefonda sonuç alt çubukların arkasında kalmasın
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
    if (rmBtn) rmBtn.addEventListener("click", async () => {
      if (await UI.confirm("Bu ilan kalıcı olarak kaldırılacak. Emin misiniz?", { okText: "Kaldır", danger: true })) {
        D.removeUserListing(l.id);
        location.href = "ilanlar.html";
      }
    });

    // Paylaş (WhatsApp · bağlantıyı kopyala · sistem paylaşımı): bağlantılar ?k= kaynak kodu taşır, canonical temiz kalır
    if (shareOk) {
      const so = { url: canon.href, title: l.title, no: l.id, summary: shareSummary, photo: safePhoto((l.photos || [])[0]) };
      EMLAK.share.wire(root, so);
      const st = $("#shareTop"); if (st) st.addEventListener("click", () => EMLAK.share.openShare(so));
      // Karşılaştır: ilan favorilere eklenir (yoksa) ve Favoriler sayfasındaki karşılaştırma tablosu açılır
      const ct = $("#cmpTop"); if (ct) ct.addEventListener("click", () => { if (!favs().includes(l.id)) toggleFav(l.id); });
    }
    $("#printBtn", root).addEventListener("click", () => window.print());
    // Telefonu göster: numara ilk dokunuşta açılır (toplu numara kazımaya karşı)
    // Yan karttaki düğme ile telefondaki alt çubuğun "Ara" düğmesi AYNI kuralı paylaşır: biri açınca ikisi de açılır.
    const callBtns = [$("#callBtn", root), $("#barCall", root)].filter(Boolean);
    callBtns.forEach((btn) => btn.addEventListener("click", (e) => {
      if (btn.dataset.shown) return;                // ikinci dokunuş: arar
      e.preventDefault();
      callBtns.forEach((x) => {
        x.dataset.shown = "1";
        x.href = "tel:" + x.dataset.tel;
        x.innerHTML = EMLAK.icon("phone") + " " + esc(x.dataset.telLabel);
      });
    }));
    // Alt çubuktaki "Mesaj": mesaj formuna kaydırır ve yazı alanına odaklanır (form zaten sayfada)
    const barMsg = $("#barMsg", root);
    if (barMsg) barMsg.addEventListener("click", (e) => {
      const card = $("#msgCard", root);
      if (!card || card.style.display === "none") return;
      e.preventDefault();
      card.scrollIntoView({ behavior: "smooth", block: "start" });
      // Ziyaretçide ilk alan ad, üyede (ad/telefon hesaptan gelir) mesaj kutusu
      const first = [$("#mName", root), $("#mText", root)].find((el) => el && el.offsetParent !== null);
      if (first) first.focus({ preventScroll: true });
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

  EMLAK.app.pages["ilan"] = pageIlan;
})();
