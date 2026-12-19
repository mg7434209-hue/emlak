/**
 * İlan AI — emlak ofisleri ve galeriler sayfası (emlak-ofisleri.html)
 * app.js (çekirdek) dosyasından SONRA yüklenir; kendini EMLAK.app.pages["emlak-ofisleri"] olarak kaydeder.
 * Sayfa metni statiktir (botlar görür); burada yalnız yayın kilidi açık/kapalı bilgisine göre tek notu gösterir.
 */
(function () {
  "use strict";
  const { C, D, $, esc, siteStatus } = EMLAK.app;

  async function pageEmlakOfisleri() {
    if (!D.hasServer()) return;
    const st = await siteStatus();
    const box = $("#agLock");
    // Yayın kilidi kapalıyken ilanın taslak olarak kaydedileceği AÇIKÇA söylenir (config.launch.notice, tek kaynak)
    if (box && st && st.publishEnabled === false && C.launch && C.launch.notice) {
      box.innerHTML = EMLAK.icon("info") + " " + esc(C.launch.notice);
      box.hidden = false;
    }
  }

  EMLAK.app.pages["emlak-ofisleri"] = pageEmlakOfisleri;
})();
