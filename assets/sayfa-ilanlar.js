/**
 * İlan AI — ilan listesi ve kategori/bölge sayfaları (ilanlar.html)
 * app.js (çekirdek) dosyasından SONRA yüklenir; ortak yardımcılara yalnız EMLAK.app üzerinden erişir
 * ve kendini EMLAK.app.pages["ilanlar"] olarak kaydeder (yönlendirici <body data-page> ile çağırır).
 */
(function () {
  "use strict";
  const { C, D, AI, A, $, $$, fmt, recentIds, esc, UI, fillKindSelect, renderCards, fillCitySelect, fillDistrictSelect } = EMLAK.app;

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
      const parsed = AI.parseQuery(rawQ, f.segment);   // adresteki bölüm (ana sayfada seçilen sekme) ipucudur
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
    $("#fBrand").innerHTML = '<option value="">Tüm Markalar</option>' + D.brands.concat(Array.from(new Set(D.all().map((l) => (l.segment === "vasita" && l.brand) || "").filter((b) => b && D.brands.indexOf(b) < 0))).sort((a, b) => a.localeCompare(b, "tr"))).map((b) => `<option>${esc(b)}</option>`).join("");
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
      if (f.fuel) human.push(f.fuel);
      if (f.gear) human.push(f.gear);
      // Sorgudan hiçbir ölçüt çıkmadıysa "anladı" denmez (liste zaten süzülmemiştir)
      if (human.length) {
        $("#aiNote").style.display = "block";
        $("#aiNote").innerHTML = `<b>AI aramanızı anladı:</b> "${esc(rawQ)}" → <b>${human.map(esc).join("</b> · <b>")}</b>` +
          `. Filtreleri dilediğiniz gibi değiştirebilirsiniz.`;
      }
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
        if (b2.dataset.chip === "all") { clearAll(); return; }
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
      syncUrl();
      renderCards($("#grid"), slice, segCount === 0
        ? ((D.segments.find((x) => x.segment === seg) || {}).label || "Bu") + " bölümünde henüz yayında ilan yok. Yayınlanan ilanlar geldikçe burada listelenir."
        : "Bu kriterlere uygun ilan bulunamadı. Filtreleri genişletmeyi deneyin.");
    }
    // Süzgeçler ve sayfa numarası adreste tutulur (geri / yenile aynı listeyi açar). Kategori rotasında (/manavgat-satilik-villa)
    // rotanın kendi süzgeçleri adrese yazılmaz. canonical sunucudan gelir, dokunulmaz.
    function syncUrl() {
      if (!history.replaceState) return;
      const g = currentFilters(); g.sort = $("#fSort").value === "new" ? "" : $("#fSort").value;
      const p = new URLSearchParams(AI.filtersToQS(g));
      if (page > 1) p.set("sayfa", page);
      if (seoMeta) seoQs.forEach((v, k) => { if (p.get(k) === v) p.delete(k); });
      else if (p.get("segment") === "emlak") p.delete("segment");   // varsayılan bölüm
      const s = p.toString();
      try { history.replaceState(null, "", location.pathname + (s ? "?" + s : "") + location.hash); } catch (e) { /* file:// */ }
    }
    // "Temizle": bölüm dışındaki her süzgeç ve arama sorgusu kalkar (kategori rotasında düz listeye dönülür)
    function clearAll() {
      const seg = $("#fSeg").value;
      location.href = "ilanlar.html" + (seg && seg !== "emlak" ? "?segment=" + encodeURIComponent(seg) : "");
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
        if (r && r.error) UI.notice(r.error, "error");
        ssBtn.disabled = !(r && r.error);
      });
    }
    // "Uygula": dar ekranda süzgeç kutusu kapanır ve sonuç sayısına kaydırılır (kutunun altında kalan sonuçlar görünsün)
    $("#applyBtn").addEventListener("click", () => {
      run();
      const box = $(".filters");
      if (box.classList.contains("open")) {
        box.classList.remove("open");
        if (ft) ft.setAttribute("aria-expanded", "false");
        $("#count").scrollIntoView({ block: "start" });
      }
    });
    $("#fSort").addEventListener("change", () => run());
    $("#clearBtn").addEventListener("click", clearAll);
    ["fCat", "fCity", "fDistrict", "fKind", "fRooms", "fBrand", "fModel", "fFuel", "fGear"].forEach((id) => $("#" + id).addEventListener("change", () => run()));
    run(true);
    renderRecent();
  }

  EMLAK.app.pages["ilanlar"] = pageIlanlar;
})();
