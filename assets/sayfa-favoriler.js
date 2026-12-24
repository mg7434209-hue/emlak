/*
 * İlan AI — favoriler (favoriler.html)
 * app.js (çekirdek) yüklendikten SONRA yüklenir. Ortak yardımcıları EMLAK.app üzerinden alır
 * ve kendini EMLAK.app.pages["favoriler"] olarak kaydeder (yönlendirici <body data-page> ile çağırır).
 *
 * KARŞILAŞTIRMA: aynı bölümden (emlak / araç / ürün) en çok 4 favori yan yana. Satırlar YALNIZ ilanların kendi alanlarıdır
 * (boş alan "—"; hiçbir ilanda dolu olmayan satır çizilmez). Değerleri farklı satır işaretlenir; "Yalnız farkları göster" süzer.
 * "Çıkar" ilanı tablodan çıkarır, favorilerden silmez (yalnız bu sayfa açıkken).
 */
(function () {
  "use strict";
  const { C, D, AI, $, $$, fmt, fmtPrice, MD, favs, esc, renderCards, safePhoto, LAND } = EMLAK.app;
  const MAXC = 4;
  let seg = null, onlyDiff = false;
  const skip = new Set();
  const segOf = (l) => l.segment || "emlak";
  const has = (v) => v != null && v !== "" && v !== false;

  function rowsFor(items, segment) {
    const rows = [
      ["Fiyat", (l) => fmtPrice(l)],
      ["Konum", (l) => [l.city, l.district].filter(Boolean).join(" / ")],
      ["Tür", (l) => l.kindLabel],
    ];
    if (segment === "vasita") rows.push(
      ["Marka", (l) => l.brand], ["Model", (l) => l.model], ["Yıl", (l) => l.year],
      ["Kilometre", (l) => (l.km != null ? fmt(l.km) + " km" : null)], ["Yakıt", (l) => l.fuel], ["Vites", (l) => l.gear]);
    else if (segment === "emlak") rows.push(
      ["Alan", (l) => (l.m2 ? fmt(l.m2) + " m²" : null)],
      ["m² fiyatı", (l) => (l.category === "satilik" && l.price > 0 && l.m2 > 0 ? fmt(Math.round(l.price / l.m2)) + " ₺" : null)],
      ["Oda", (l) => (LAND.indexOf(l.kind) < 0 ? l.rooms : null)],
      ["Bina yaşı", (l) => (LAND.indexOf(l.kind) < 0 && l.age != null ? (l.age === 0 ? "Sıfır" : l.age + " yaş") : null)]);
    // Türe özel alanlar: karşılaştırılan ilanların alanlarının birleşimi (maskeli numaralar hariç)
    const seen = {};
    items.forEach((l) => D.fieldsOfKind(l.kind).forEach((f) => {
      if (f.key === "tasinmazNo" || f.key === "plaka" || seen[f.key]) return;
      seen[f.key] = 1;
      rows.push([f.label, (x) => { const v = (x.details || {})[f.key]; return v === true ? "Var" : has(v) ? String(v) : null; }]);
    }));
    if (segment === "vasita" && C.vehicleParts) rows.push([C.vehicleParts.title, (l) => D.partsSummary(l) || null]);
    if (segment === "emlak") rows.push(["Özellikler", (l) => (l.features || []).join(", ") || null]);
    if (MD) rows.push(["AI Etiketi", (l) => { const b = AI.priceBadge(l); return b ? b.label.replace("AI: ", "") : null; }]);
    return rows;
  }

  function drawCompare(list) {
    const cmp = $("#compareWrap");
    const SEGS = (C.segments || []).map((s) => s.segment);
    const count = (s) => list.filter((l) => segOf(l) === s && !skip.has(l.id)).length;
    const able = SEGS.filter((s) => count(s) >= 2);
    if (!able.length) { cmp.style.display = "none"; return; }
    if (able.indexOf(seg) < 0) seg = able.slice().sort((a, b) => count(b) - count(a))[0];
    const pool = list.filter((l) => segOf(l) === seg && !skip.has(l.id));
    const items = pool.slice(0, MAXC);
    cmp.style.display = "block";
    const label = (s) => ((C.segments || []).find((x) => x.segment === s) || {}).label || s;
    $("#compareSub").textContent = pool.length > MAXC ? `${label(seg)} favorilerinizden ilk ${MAXC} ilan yan yana (${pool.length} ilan içinden)` : `${label(seg)} favorileriniz yan yana`;
    $("#compareTools").innerHTML =
      (able.length > 1 ? able.map((s) => `<button class="btn ${s === seg ? "" : "ghost "}sm" type="button" data-cmp-seg="${esc(s)}" aria-pressed="${s === seg}">${esc(label(s))} (${count(s)})</button>`).join("") : "") +
      `<label class="cmp-diff"><input type="checkbox" id="cmpDiff"${onlyDiff ? " checked" : ""}> Yalnız farkları göster</label>`;
    const rows = rowsFor(items, seg).map(([k, fn]) => {
      const vals = items.map((l) => { const v = fn(l); return has(v) ? String(v) : ""; });
      return { k, vals, any: vals.some(Boolean), differs: vals.some((v) => v !== vals[0]) };
    }).filter((r) => r.any && (!onlyDiff || r.differs));
    const head = items.map((l) => {
      const p = (l.photos || [])[0];
      return `<th scope="col">${p ? `<img src="${esc(EMLAK.thumbOf(safePhoto(p)))}" alt="" loading="lazy" width="180" height="112">` : ""}
        <a href="ilan.html?id=${encodeURIComponent(l.id)}">${esc(l.title)}</a>
        ${pool.length > 2 || list.length > 2 ? `<br><button class="btn ghost sm" type="button" data-cmp-x="${esc(l.id)}">Çıkar</button>` : ""}</th>`;
    }).join("");
    $("#compareTable").style.setProperty("--cmp-n", String(items.length));
    $("#compareTable").innerHTML = `<thead><tr><td></td>${head}</tr></thead><tbody>` +
      (rows.length ? rows.map((r) => `<tr class="${r.differs ? "cmp-differs" : ""}"><th scope="row">${esc(r.k)}</th>${r.vals.map((v) => `<td>${v ? esc(v) : "—"}</td>`).join("")}</tr>`).join("")
        : `<tr><th scope="row"></th><td colspan="${items.length}">Bu ilanların girilen bilgileri aynı.</td></tr>`) + "</tbody>";
    $$("[data-cmp-seg]", cmp).forEach((b) => b.addEventListener("click", () => { seg = b.dataset.cmpSeg; drawCompare(list); }));
    $$("[data-cmp-x]", cmp).forEach((b) => b.addEventListener("click", () => { skip.add(b.dataset.cmpX); drawCompare(list); }));
    $("#cmpDiff").addEventListener("change", (e) => { onlyDiff = e.target.checked; drawCompare(list); });
  }

  function pageFavoriler() {
    const list = D.all().filter((l) => favs().includes(l.id));
    renderCards($("#favGrid"), list, "Henüz favori ilanınız yok. Kartlardaki kalp simgesiyle ekleyebilirsiniz.");
    drawCompare(list);
    // İlan sayfasındaki "Karşılaştır" buraya #karsilastir ile gelir: tablo varsa oraya kaydırılır
    if (location.hash === "#karsilastir" && $("#compareWrap").style.display !== "none") {
      const el = $("#karsilastir");
      setTimeout(() => { try { el.scrollIntoView({ block: "start" }); } catch (e) { /* kaydırma yok */ } }, 50);
    }
  }

  EMLAK.app.pages["favoriler"] = pageFavoriler;
})();
