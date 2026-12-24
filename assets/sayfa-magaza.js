/**
 * İlan AI — satıcı mağazası (magaza.html)
 * app.js (çekirdek) dosyasından SONRA yüklenir; ortak yardımcılara yalnız EMLAK.app üzerinden erişir
 * ve kendini EMLAK.app.pages["magaza"] olarak kaydeder (yönlendirici <body data-page> ile çağırır).
 */
(function () {
  "use strict";
  const { C, D, AI, $, fmt, esc, renderCards, hasServerContent } = EMLAK.app;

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
    if (!j && hasServerContent("magaza")) return; // istek ulaşmadı: sunucunun bastığı mağaza kalsın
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
    // Sunucu mağazayı bastıysa başlığı da o yazmıştır (ilan sayısıyla); istemci yalnız sunucusuz/boş durumda yazar
    if (!hasServerContent("magaza")) document.title = `${sel.name} — ${ofis ? "Emlak Ofisi" : "Sahibinden"} | ${C.brand.name}`;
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

  EMLAK.app.pages["magaza"] = pageMagaza;
})();
