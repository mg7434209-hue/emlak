/**
 * İlan AI — ilan verme: stüdyo, kategori sihirbazı, form (ilan-ver.html)
 * app.js (çekirdek) dosyasından SONRA yüklenir; ortak yardımcılara yalnız EMLAK.app üzerinden erişir
 * ve kendini EMLAK.app.pages["ilan-ver"] olarak kaydeder (yönlendirici <body data-page> ile çağırır).
 */
(function () {
  "use strict";
  const {
    C, D, AI, A, $, $$, fmt, priceSuffix, adminToken, safePhoto, esc, UI, safeJson, eidsStart, normPhone, LAND,
    floorPosOf, renderKindFields, collectKindFields, fillKindSelect, UPC, UP_MAX, UP_TYPES, UP_LABEL, UP_MAX_MB,
    photoAccept, photoRuleText, addPhotoFiles, fillCitySelect, fillDistrictSelect, siteStatus, listingState, stateChipHTML,
    journeySteps, journeyHTML, journeySummary, createOtp, openOwnerNote, ilanDraft
  } = EMLAK.app;
  const EJ = C.eids || {};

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
        ? "Yönetici oturumu açık. Yönetici dahil kimse ilanı elle yayına alamaz; ilan e-Devlet (EİDS) yetki doğrulaması olumlu sonuçlanınca yayınlanır."
        : "Bilgileri girin; dilerseniz fiyatı, başlığı ve açıklamayı yapay zekâ önersin. İlanınız e-Devlet (EİDS) yetki doğrulaması olumlu sonuçlanınca tüm ziyaretçilere yayınlanır.";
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
      $("#ownerNoteRow").hidden = !on;         // malik yönergesi: yalnız emlak ofisi ilanında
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
        const pv = !!(u && u.phoneVerified === true);
        warn.hidden = !need;
        // Eksik adım BU SAYFADA tamamlanır: telefon kodu üstteki çizgi kartında, e-Devlet tek düğmeyle (yazılanlar taslak olarak saklanır)
        warn.innerHTML = need ? `${EMLAK.icon("warn")} <b>${pv ? "e-Devlet (EİDS) kimlik doğrulamanız henüz yapılmadı." : "Telefonunuz ve e-Devlet (EİDS) kimliğiniz henüz doğrulanmadı."}</b> İlanınızı yine doldurup gönderebilirsiniz; yetki sorgusunun yapılabilmesi için doğrulamayı tamamlamanız gerekir.
          <span class="eids-warn-act">${pv
            ? `<button class="btn sm" id="warnEids" type="button">${EMLAK.icon("shield")} e-Devlet ile doğrula</button>`
            : '<button class="btn sm" id="warnPhone" type="button">Telefonu doğrula</button>'}</span>
          <span id="warnOut" role="status" hidden></span>` : "";
        const we = $("#warnEids"); if (we) we.addEventListener("click", () => goEids($("#warnOut"), we));
        const wp = $("#warnPhone"); if (wp) wp.addEventListener("click", () => { const c = $("#yolCard"); if (c) c.scrollIntoView({ behavior: "smooth", block: "start" }); const b = $("#otpSend"); if (b) { try { b.focus({ preventScroll: true }); } catch (e) { /* odak yok */ } } });
      }
    }
    $("#pSellerType").addEventListener("change", syncLicense);
    $("#pSeg").addEventListener("change", syncLicense);
    $("#pLicense").addEventListener("change", () => { try { localStorage.setItem("emlakai.license", $("#pLicense").value.replace(/\D/g, "")); } catch (e) { /* depolama kapalı */ } });
    $("#ownerNoteBtn").addEventListener("click", () => openOwnerNote($("#pLicense").value));
    syncLicense();
    syncSegmentUI();

    // ── YAYIN YOLCULUĞU kartı ────────────────────────────────────────────
    // Beş adımlık çizgi (çekirdek: journeySteps/journeyHTML) + sıradaki adım + üç maddelik hazırlık listesi.
    // Telefon kodu BU SAYFADA doğrulanır (createOtp; Hesabım ile aynı kod). e-Devlet zorunlu olarak siteden çıkar:
    // gitmeden önce yazılanlar cihazda taslak olarak saklanır, dönüşte Hesabım üyeyi buraya geri getirir.
    let site = {};               // /api/site/status
    let sentListing = null;      // ilan gönderildikten sonra: 4. adım ekranı bu ilanın durumunu gösterir
    let prepOpen = null;         // hazırlık listesi açık mı (null = ilk çizimde duruma göre)
    let yolOpen = null;          // çizgi ayrıntısı açık mı
    const otp = createOtp({ onVerified: () => { syncEidsInfo(); if (sentListing) renderDone(); else renderYol(); } });
    const phoneHTML = (u) => ((u.phone && u.phone.display)
      ? `<p class="verify-val">${EMLAK.icon("phone")} ${esc(u.phone.display)}</p><div id="otpHost"></div>`
      : '<p>Hesabınızda telefon yok. <a href="hesap.html#profil">Hesabım › Hesap Bilgileri</a> bölümünden numaranızı ekleyin.</p>');
    const vknMissing = (u) => u.accountKind === "tuzel" && !u.vknMasked;
    function renderYol() {
      const wrap = $("#yolWrap"), card = $("#yolCard");
      const u = A.user();
      if (!wrap || !card || !D.hasServer() || !u || sentListing) { if (wrap) wrap.hidden = true; if (card) card.innerHTML = ""; return; }
      wrap.hidden = false;
      const locked = site.publishEnabled === false;
      const steps = journeySteps({ user: u, publishEnabled: site.publishEnabled });
      const now = (steps.find((x) => x.status === "now") || {}).key;
      let next;
      if (now === "telefon") {
        next = `<b>${EMLAK.icon("next")} Sıradaki adım: telefonunuzu doğrulayın</b>${phoneHTML(u)}
          <p>Bu adımı şimdi atlayıp ilanı doldurabilirsiniz; ilan kaydedilir, yetki sorgusu doğrulamadan sonra yapılır.</p>`;
      } else if (now === "kimlik") {
        next = `<b>${EMLAK.icon("next")} Sıradaki adım: e-Devlet ile kimliğinizi doğrulayın</b>
          <p>Ticaret Bakanlığı EİDS üzerinden e-Devlet ile kimliğinizi doğrularsınız. T.C. kimlik numaranız ve e-Devlet şifreniz İlan AI ile paylaşılmaz. Doğrulamadan sonra bu sayfaya dönersiniz; yazdıklarınız bu cihazda taslak olarak saklanır.</p>
          ${vknMissing(u) ? `<p>${EMLAK.icon("info")} Tüzel kişi hesabında önce vergi kimlik numaranızı kaydedin: <a href="hesap.html#profil">Hesabım › Doğrulamalar</a></p>` : ""}
          <div class="verify-act"><button class="btn sm" id="yolEids" type="button"${vknMissing(u) ? " disabled" : ""}>${EMLAK.icon("shield")} e-Devlet ile doğrula</button>
            <a href="eids.html" target="_blank" rel="noopener">Nasıl çalışır?</a></div>
          <p class="notice" id="yolEidsOut" role="status" hidden></p>`;
      } else next = "";                          // hesap hazır: sıradaki adım ilan bilgileridir (form aşağıda), ayrı kutu gerekmez
      const ready = u.phoneVerified === true && !!(u.eids && u.eids.verified === true);
      if (prepOpen == null) prepOpen = !ready;
      // Dar ekranda hesabı hazır üyede çizgi tek satıra kapanır (stüdyo ilk ekranda kalsın); dokununca açılır
      if (yolOpen == null) yolOpen = !ready || !window.matchMedia("(max-width: 760px)").matches;
      const prep = (EJ.prep || []).map((it) => {
        const done = it.auto === "phone" ? u.phoneVerified === true : null;      // null: üyenin kendi kontrolü (işaretli GÖSTERİLMEZ)
        return `<li class="${done ? "is-done" : ""}">${EMLAK.icon(done ? "check" : done === false ? "next" : "dot")}
          <div><span>${esc(done === false && it.todo ? it.todo : it.text)}</span>${done != null ? ` <span class="prep-word">${done ? "Tamam" : "Yapılacak"}</span>` : ""}
            ${it.hint ? `<small>${esc(it.hint)}</small>` : ""}
            ${it.key === "malik" ? '<div class="verify-act"><button class="btn ghost sm" data-owner-note type="button">Malike gönderilecek iletiyi hazırla</button> <a href="eids.html" target="_blank" rel="noopener">İzin nasıl verilir?</a></div>' : ""}</div></li>`;
      }).join("");
      card.innerHTML = `<details class="yol-more" id="yolMore"${yolOpen ? " open" : ""}>
          <summary><h2>Yayın yolculuğu</h2><span class="yol-sum">${journeyHTML(steps, { compact: true })} <small>${esc(journeySummary(steps))}</small></span></summary>
          <p class="kf-hint">İlan bu beş adım tamamlanınca yayına girer. İlk iki adım hesabınız içindir ve bir kez yapılır.${locked ? " İlan yayınlama şu an kapalı: son iki adım yayın açıldığında yapılır." : ""}${ready ? " Hesabınız hazır: ilan bilgilerini girin; gönderdiğinizde EİDS yetki sorgusu kendiliğinden yapılır." : ""}</p>
          ${journeyHTML(steps)}
        </details>
        ${next ? `<div class="yol-next" id="yolNext">${next}</div>` : ""}
        <details class="prep" id="prepBox"${prepOpen ? " open" : ""}><summary>Başlamadan önce hazır olsun</summary><ul class="prep-list">${prep}</ul></details>`;
      const ym = $("#yolMore"); ym.addEventListener("toggle", () => { yolOpen = ym.open; });
      if ($("#otpHost")) otp.mount($("#otpHost"));
      const eb = $("#yolEids"); if (eb) eb.addEventListener("click", () => goEids($("#yolEidsOut"), eb));
      const pb = $("#prepBox"); pb.addEventListener("toggle", () => { prepOpen = pb.open; });
      $$("#yolCard [data-owner-note]").forEach((b) => b.addEventListener("click", () => { let no = ""; try { no = $("#pLicense").value || localStorage.getItem("emlakai.license") || ""; } catch (e) { /* depolama kapalı */ } openOwnerNote(no); }));
    }
    // e-Devlet'e bu sayfadan gidiş: önce taslak (dönüş işaretiyle) yazılır. Fotoğraflar SAKLANMAZ; üye baştan uyarılır.
    async function goEids(out, btn) {
      if (photos.length && !(await UI.confirm("e-Devlet doğrulaması için siteden ayrılacaksınız. Yazdıklarınız bu cihazda taslak olarak saklanır; eklediğiniz fotoğraflar saklanmaz, döndüğünüzde yeniden eklemeniz gerekir. Devam edilsin mi?", { okText: "Devam et" }))) return;
      saveDraft(true);
      const err = await eidsStart(out, btn);
      if (err) saveDraft(false);               // başlatılamadı: dönüş işareti kalkar
    }

    // ── TASLAK (yalnız cihazda; çekirdek ilanDraft) ──────────────────────
    // Form açıkken yazılanlar localStorage'da tutulur (fotoğraflar hariç); ilan gönderilince silinir.
    let formOn = false;
    const DRAFT_IDS = ["pCity", "pDistrict", "pLocality", "pPrice", "pM2", "pM2Net", "pRooms", "pAge", "pBrand", "pModel", "pYear", "pKm",
      "pFuel", "pGear", "pTitle", "pDesc", "pSellerType", "pSellerName", "pPhone", "pLicense"];
    function draftData() {
      const form = {};
      let sel = null;
      if (formOn) {
        sel = { segment: $("#pSeg").value, kind: $("#pKind").value, category: $("#pCat").value };
        DRAFT_IDS.forEach((id) => { const v = $("#" + id).value; if (v) form[id] = String(v).slice(0, 4000); });
        form.kf = {};
        $$("#kindFields [data-kf], #tapuFields [data-kf]").forEach((el) => { if (el.value) form.kf[el.dataset.kf] = String(el.value).slice(0, 200); });
        form.feats = $$("#featBoxes input:checked").map((i) => i.value);
        form.photoN = photos.length;           // yalnız sayı: dönüşte "yeniden ekleyin" demek için
      }
      const st = $("#stText");
      if (st && st.value.trim()) form.stText = st.value.slice(0, 6000);
      return { sel, form };
    }
    function saveDraft(eids) {
      if (!D.hasServer() || !A.user() || sentListing) return;
      const d = draftData();
      const old = ilanDraft.read();
      if (!d.sel && eids !== true) return;     // form açılmadıysa taslak yazılmaz (yalnız e-Devlet'e gidişte dönüş işareti için)
      ilanDraft.write(Object.assign(d, { eidsAt: eids === true ? Date.now() : eids === false ? 0 : ((old && old.eidsAt) || 0) }));
    }
    let draftTimer = null;
    ["input", "change"].forEach((ev) => document.addEventListener(ev, (e) => {
      if (!formOn || !e.target.closest || !e.target.closest("#ilanVerForm")) return;
      clearTimeout(draftTimer);
      draftTimer = setTimeout(() => saveDraft(), 500);
    }));
    window.addEventListener("pagehide", () => { if (formOn) saveDraft(); });
    // Taslağı forma geri yükler. localStorage bir güven sınırıdır: kategori config'e göre doğrulanır, değerler yalnız alanlara yazılır.
    function restoreDraft(d) {
      const f = (d && d.form) || {};
      if (typeof f.stText === "string" && $("#stText")) $("#stText").value = f.stText.slice(0, 6000);
      const sel = d && d.sel;
      if (!sel || !wizardApi) return false;
      const kinds = D.segments.some((x) => x.segment === sel.segment) ? D.groupsOf(sel.segment) : [];
      if (!kinds.some((g) => g.kinds.some((k) => k.kind === sel.kind)) || ["satilik", "kiralik"].indexOf(sel.category) < 0) return false;
      wizardApi.goForm(sel.segment, sel.kind, sel.category);
      const str = (id) => (typeof f[id] === "string" ? f[id] : "");
      const pick = (id) => { const el = $("#" + id), v = str(id); if (v && [...el.options].some((o) => o.value === v)) { el.value = v; return true; } return false; };
      if (pick("pCity")) fillDistrictSelect($("#pDistrict"), $("#pCity").value, false);
      pick("pDistrict");
      if (pick("pBrand")) $("#pBrand").dispatchEvent(new Event("change"));
      ["pModel", "pRooms", "pFuel", "pGear", "pSellerType"].forEach(pick);
      ["pLocality", "pPrice", "pM2", "pM2Net", "pAge", "pYear", "pKm", "pTitle", "pDesc", "pSellerName", "pPhone", "pLicense"].forEach((id) => { if (str(id)) $("#" + id).value = str(id); });
      // Türe özel alanlar: kayıtlı metin değerleri alan tipine çevrilir (Var/Yok listesi, sayı)
      const kf = f.kf && typeof f.kf === "object" ? f.kf : {};
      const vals = {};
      D.fieldsOfKind(sel.kind).forEach((def) => {
        const v = kf[def.key];
        if (typeof v !== "string" || !v) return;
        vals[def.key] = def.type === "bool" ? v === "1" : def.type === "number" ? +v : v.slice(0, 200);
      });
      renderKindFields($("#kindFields"), sel.kind, vals, (x) => x.section !== "tapu");
      renderKindFields($("#tapuFields"), sel.kind, vals, (x) => x.section === "tapu");
      const feats = Array.isArray(f.feats) ? f.feats : [];
      $$("#featBoxes input").forEach((i) => { i.checked = feats.indexOf(i.value) >= 0; });
      syncLicense();
      return true;
    }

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
            ? "Yönetici oturumu açık. Yönetici dahil kimse ilanı elle yayına alamaz; ilan e-Devlet (EİDS) yetki doğrulaması olumlu sonuçlanınca yayınlanır."
            : "Bilgileri girin; dilerseniz fiyatı, başlığı ve açıklamayı yapay zekâ önersin. İlanınız e-Devlet (EİDS) yetki doğrulaması olumlu sonuçlanınca tüm ziyaretçilere yayınlanır.");
      };
      // Açılışta stüdyo görünür; sihirbaz "Formu kendim dolduracağım" ile açılır
      const ph0 = $(".page-head p");
      if (ph0) ph0.textContent = "Bilgilerinizi karışık halde AI İlan Stüdyosu'na verin ya da formu adım adım kendiniz doldurun. İlanınız e-Devlet (EİDS) yetki doğrulaması olumlu sonuçlanınca yayınlanır; ilan yayınlama kapalıyken taslak olarak bekler.";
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

    // ── ADIMLAR: 1 Kategori · 2 İlan Detayları · 3 Önizleme · 4 Gönderildi ────
    // 1-2 arası geçişi sihirbaz/stüdyo yönetir; 3 ve 4 burada. 4. adım "gönderildi" demektir: ilan ancak
    // EİDS yetki sorgusu olumlu sonuçlanınca "Yayında" olur (üstteki beş adımlık çizginin son adımı).
    function setStep(n) {
      formOn = n === 2 || n === 3;
      if (n >= 2) { const pb = $("#prepBox"); if (pb) pb.open = false; const db = $("#draftBarWrap"); if (db) db.hidden = true; }
      if (formOn) saveDraft();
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

    // ── 4. ADIM EKRANI: "İlanınız gönderildi" + durum ailesi çipi + neden + beş adımlık çizgi + TEK sonraki adım ──
    let doneInfo = null;
    const getMine = async (id) => {
      const { j } = await safeJson("api/listing?id=" + encodeURIComponent(id) + "&full=1", { headers: { "X-User-Token": A.token() } });
      return j && j.listing && j.listing.id === id ? j.listing : null;
    };
    const FAMILY_ICON = { tamam: "check", sizde: "next", sirada: "clock", durdu: "xcircle" };
    function renderDone(note) {
      const l = sentListing, u = A.user() || {};
      if (!l || !doneInfo) return;
      const ctx = { user: u, publishEnabled: site.publishEnabled };
      const ls = l.ownerless ? { key: "SAHIPSIZ", family: "sirada", label: "Taslak", action: null, text: "", owner: false, until: "" } : listingState(l, ctx);
      const live = l.status === "active";
      const draft = ls.key === "TASLAK_KILIT" || ls.key === "TASLAK_DIGER";
      const steps = l.ownerless || l.segment === "diger" ? null : journeySteps(Object.assign({ listing: l, state: ls }, ctx));
      let act = "";
      if (l.ownerless) act = "";
      else if (ls.action === "telefon") act = `<b>${EMLAK.icon("next")} Sıradaki adım: telefonunuzu doğrulayın</b>${phoneHTML(u)}`;
      else if (ls.action === "kimlik") act = `<b>${EMLAK.icon("next")} Sıradaki adım: e-Devlet ile kimliğinizi doğrulayın</b>
          <p>T.C. kimlik numaranız ve e-Devlet şifreniz İlan AI ile paylaşılmaz. Doğrulamadan sonra Hesabım sayfasına dönersiniz${draft ? "." : "; bu ilan için yetki sorgusu kendiliğinden başlar."}</p>
          <div class="verify-act"><button class="btn sm" id="ivDoneEids" type="button"${vknMissing(u) ? " disabled" : ""}>${EMLAK.icon("shield")} ${esc(ls.actionLabel)}</button>
            <a href="eids.html" target="_blank" rel="noopener">Nasıl çalışır?</a></div>
          ${vknMissing(u) ? `<p>${EMLAK.icon("info")} Tüzel kişi hesabında önce vergi kimlik numaranızı kaydedin: <a href="hesap.html#profil">Hesabım › Doğrulamalar</a></p>` : ""}`;
      else if (ls.action === "duzelt") act = `<div class="verify-act"><a class="btn sm" href="hesap.html">${esc(ls.actionLabel)}</a></div><p>Düzeltmeyi Hesabım › İlanlarım'da yapabilirsiniz.</p>`;
      else if (ls.action === "yardim") act = `<div class="verify-act"><a class="btn sm" href="rehber.html">${esc(ls.actionLabel)}</a></div>`;
      else if (ls.action) act = `<div class="verify-act"><button class="btn sm" id="ivDoneQuery" type="button">${esc(ls.actionLabel)}</button></div>`;
      if (ls.owner) act += `<div class="verify-act"><button class="btn ghost sm" id="ivDoneOwner" type="button">${EMLAK.icon("send")} Malike ileti gönder</button> <a href="eids.html" target="_blank" rel="noopener">İzin nasıl verilir?</a></div>`;
      const why = l.ownerless ? "Bu ilan bir üye hesabına bağlı olmadığı için EİDS yetki sorgusu yapılamaz ve yayına giremez." : ls.text;
      $("#ivDoneBody").innerHTML = `
        <div class="ivd-check is-${esc(ls.family)}" aria-hidden="true">${EMLAK.icon(FAMILY_ICON[ls.family] || "check")}</div>
        <h2>${live ? "İlanınız yayında" : draft ? "İlanınız taslak olarak kaydedildi" : "İlanınız gönderildi"}</h2>
        <p>İlan numaranız <b>${esc(l.id)}</b>${doneInfo.photosSaved ? ` · ${esc(doneInfo.photosSaved)} fotoğraf yüklendi` : ""}.${live || draft ? "" : " Henüz yayında değil: ilan, EİDS yetki sorgusu olumlu sonuçlanınca yayına girer."}</p>
        <div class="ivd-state" id="ivDoneState" data-state="${esc(ls.key)}">
          <p>${stateChipHTML(ls)}${ls.until ? ` <small>bitiş: ${esc(ls.until)}</small>` : ""}</p>
          ${why ? `<p class="ivd-why">${esc(why)}</p>` : ""}
          ${steps ? journeyHTML(steps) : ""}
          ${act ? `<div class="yol-next">${act}<p class="notice" id="ivDoneOut" role="status" hidden></p></div>` : ""}
          ${note ? `<p class="kf-hint">${esc(note)}</p>` : ""}
        </div>
        ${doneInfo.photoWarning ? `<p class="iv-error">${EMLAK.icon("warn")} ${esc(doneInfo.photoWarning)}</p>` : ""}
        <div class="iv-actions" style="justify-content:center">
          <a class="btn${act ? " ghost" : ""}" href="hesap.html">İlanlarım</a>
          <a class="btn ghost" href="ilan.html?id=${encodeURIComponent(l.id)}">İlanı ${live ? "gör" : "önizle"}</a>
          <a class="btn ghost" href="ilan-ver.html">Yeni ilan ver</a>
        </div>`;
      if ($("#otpHost")) otp.mount($("#otpHost"));
      const eb = $("#ivDoneEids"); if (eb) eb.addEventListener("click", () => eidsStart($("#ivDoneOut"), eb));
      const ob = $("#ivDoneOwner"); if (ob) ob.addEventListener("click", () => openOwnerNote(l.seller && l.seller.license));
      const qb = $("#ivDoneQuery");
      if (qb) qb.addEventListener("click", async () => {
        qb.disabled = true;
        const r = await A.myAction(l.id, "eids-submit");
        if (r && r.ok) { sentListing = (await getMine(l.id)) || sentListing; renderDone(); pollDone(); return; }
        qb.disabled = false;
        const out = $("#ivDoneOut"); out.hidden = false;
        out.innerHTML = `<span class="eids-err">${EMLAK.icon("warn")} ${esc((r && r.error) || "İşlem tamamlanamadı.")}</span>`;
      });
    }
    // Sorgu arka planda yürür: sonucu birkaç kez yokla (config.eids.donePollSec); sonra Hesabım › İlanlarım'dan izlenir
    let pollRun = 0;
    async function pollDone() {
      const run = ++pollRun;
      const busy = () => !!(sentListing && sentListing.eidsCheck && sentListing.eidsCheck.state === "EIDS_BEKLIYOR" && !sentListing.eidsCheck.hold);
      if (!A.user() || !busy()) return;
      for (const sec of (EJ.donePollSec || [])) {
        await new Promise((ok) => setTimeout(ok, sec * 1000));
        if (run !== pollRun) return;
        const cur = await getMine(sentListing.id);
        if (!cur || run !== pollRun) return;
        sentListing = cur;
        await A.refresh();                     // sorgu kimliği düşürmüş olabilir (ERR-002): çizgi gerçek durumu göstersin
        if (!busy()) { renderDone(); return; }
      }
      renderDone("Sorgu sürüyor. Sonucu Hesabım › İlanlarım'da ve bildirimlerinizde görürsünüz; bu sayfada beklemeniz gerekmez.");
    }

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
            // Gönderildi ≠ yayında: 4. adım ekranı ilanın GERÇEK durumunu gösterir (durum ailesi çipi + çizgi + tek sonraki adım)
            ilanDraft.clear();
            doneInfo = { id: r.id, photosSaved: r.photosSaved, photoWarning: r.photoWarning || "", segment: l.segment };
            sentListing = (A.user() && await getMine(r.id)) ||
              { id: r.id, status: r.status, segment: l.segment, seller: l.seller, eidsCheck: r.eids && r.eids.state ? { state: r.eids.state } : null, ownerless: !A.user() };
            if (r.publishEnabled != null) site = Object.assign({}, site, { publishEnabled: r.publishEnabled });
            renderYol();                       // üstteki kart kapanır: çizgi artık 4. adım ekranında (ilanla birlikte)
            renderDone();
            setStep(4);
            window.scrollTo({ top: $("#ivSteps").offsetTop - 20, behavior: "smooth" });
            pollDone();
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
    let stAiOk = null;      // yapay zekâ uyarısına bu ziyarette verilen yanıt (true/false); saklanmaz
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
          : "Analiz tarayıcınızda yapılır; fotoğraflarınız siz ilanı gönderene dek hiçbir yere gönderilmez.";
        const nt = $("#stAiNote");
        nt.hidden = !stVision;
        $("span", nt).textContent = SC.aiNote || "";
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
          const canAi = stVision && (A.token() || adminToken()) && (text.trim() || stItems.some((it) => !it.analysis.doc));
          if (canAi && stAiOk === null) stAiOk = await EMLAK.ui.confirm(SC.aiConfirm, { title: "Yapay zekâ ile hazırlansın mı?", okText: SC.aiYes, noText: SC.aiNo });
          if (canAi && !stAiOk) stAiOk = null;      // bu kez istemedi; sonraki denemede yeniden sorulur
          else if (canAi) {
            prog(55, "Görsel AI fotoğrafları ve metni inceliyor… (30–60 sn sürebilir)");
            const docs = stItems.filter((it) => it.analysis.doc).length;     // belge/ekran görüntüsü sağlayıcıya GİTMEZ
            if (docs) stWarn.push(`Belgeye benzeyen ${docs} fotoğraf yapay zekâya gönderilmedi.`);
            const pool = stItems.filter((it) => !it.analysis.doc).sort((x, y) => y.analysis.score - x.analysis.score).slice(0, SC.aiMaxImages || 12);
            const images = [];
            for (const it of pool) images.push(await ST.thumbForAi(it.file));
            try {
              const headers = { "Content-Type": "application/json" };
              if (A.token()) headers["X-User-Token"] = A.token();
              if (adminToken()) headers["X-Admin-Token"] = adminToken();
              const hints = Object.assign({}, stBase);
              delete hints.notes; delete hints.phone;
              const r = await fetch("/api/ai/studio", { method: "POST", headers, body: JSON.stringify({ text, images, hints, ok: true }) });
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
              ${it.useFixed ? `<span class="st-tag fix">${EMLAK.icon("sparkle")} Düzeltildi</span>` : ""}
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
            if (sel.length >= UP_MAX) { UI.notice(`En fazla ${UP_MAX} fotoğraf seçilebilir; önce birini çıkarın.`, "error"); return; }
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

    // ── Açılış: çizgi kartı + e-Devlet dönüşü / yarım kalan taslak ───────────
    if (D.hasServer() && me) {
      renderYol();
      siteStatus().then((st) => { site = st || {}; if (!sentListing) renderYol(); });
      const fromEids = new URLSearchParams(location.search).get("eids") === "ok";   // Hesabım'ın geri getirdiği dönüş
      if (fromEids) { try { history.replaceState(null, "", "ilan-ver.html"); } catch (e) { /* adres aynen kalır */ } }
      const d = ilanDraft.read();
      const back = !!d && (fromEids || ilanDraft.returning());
      if (d && d.eidsAt) ilanDraft.write(Object.assign({}, d, { eidsAt: 0 }));        // dönüş işareti tek kullanımlıktır
      if (back) {
        const restored = restoreDraft(d);
        if (!d.sel) ilanDraft.clear();
        // "Doğrulandı" yalnız sunucudaki gerçek duruma göre söylenir (adresteki işarete göre DEĞİL)
        const ok = !!(me.eids && me.eids.verified === true);
        const photoNote = restored && d.form.photoN ? " Fotoğraflar saklanmadı; lütfen yeniden ekleyin." : "";
        if (restored) {
          ivNote(ok ? `<b>${EMLAK.icon("shield")} e-Devlet (EİDS) kimlik doğrulamanız tamamlandı.</b> Yazdıklarınız geri yüklendi; kaldığınız yerden devam edebilirsiniz.${photoNote}`
            : `<b>Yazdıklarınız geri yüklendi.</b> e-Devlet doğrulamanız tamamlanmadı; yukarıdaki uyarıdan yeniden deneyebilirsiniz.${photoNote}`);
        } else if (ok) {
          const box = $("#ivReturn");
          box.hidden = false;
          box.innerHTML = `<div class="notice eids-return ok" role="status">${EMLAK.icon("shield")} <b>e-Devlet (EİDS) kimlik doğrulamanız tamamlandı.</b> Artık ilan bilgilerini girebilirsiniz.</div>`;
        }
      } else if (d && d.sel) {
        // Yarım kalan ilan: kendiliğinden açılmaz, üye seçer
        const kind = (D.kinds.find((k) => k.kind === d.sel.kind) || {}).label || "";
        const wrap = $("#draftBarWrap");
        wrap.hidden = false;
        $("#draftBar").innerHTML = `<span>${EMLAK.icon("pencil")} <b>Yarım kalan ilanınız var</b>${kind ? ": " + esc((d.sel.category === "kiralik" ? "Kiralık " : "Satılık ") + kind) : ""}. Yazdıklarınız bu cihazda taslak olarak duruyor.</span>
          <span class="draft-act"><button class="btn sm" id="draftGo" type="button">Devam et</button><button class="btn ghost sm" id="draftDrop" type="button">Taslağı sil</button></span>`;
        $("#draftGo").addEventListener("click", () => {
          wrap.hidden = true;
          if (restoreDraft(d)) ivNote(`<b>Taslağınız geri yüklendi.</b> Bilgileri kontrol edip devam edin.${d.form.photoN ? " Fotoğraflar saklanmadı; lütfen yeniden ekleyin." : ""}`);
        });
        $("#draftDrop").addEventListener("click", () => { ilanDraft.clear(); wrap.hidden = true; });
      }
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

  EMLAK.app.pages["ilan-ver"] = pageIlanVer;
})();
