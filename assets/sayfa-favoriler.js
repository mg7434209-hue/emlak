/**
 * İlan AI — favoriler (favoriler.html)
 * app.js (çekirdek) dosyasından SONRA yüklenir; ortak yardımcılara yalnız EMLAK.app üzerinden erişir
 * ve kendini EMLAK.app.pages["favoriler"] olarak kaydeder (yönlendirici <body data-page> ile çağırır).
 */
(function () {
  "use strict";
  const { D, AI, $, fmt, fmtPrice, MD, favs, esc, renderCards } = EMLAK.app;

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

  EMLAK.app.pages["favoriler"] = pageFavoriler;
})();
