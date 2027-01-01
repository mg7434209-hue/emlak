/**
 * İlan AI — emlak ofisleri ve galeriler sayfası (emlak-ofisleri.html)
 * app.js (çekirdek) dosyasından SONRA yüklenir; kendini EMLAK.app.pages["emlak-ofisleri"] olarak kaydeder.
 * Sayfa metni statiktir (botlar görür); burada yalnız yayın kilidi açık/kapalı bilgisine göre tek notu gösterir
 * (çekirdekteki lockNote: ucretsiz-ilan-ver.html ile ortak).
 */
(function () {
  "use strict";
  const { lockNote } = EMLAK.app;

  EMLAK.app.pages["emlak-ofisleri"] = () => lockNote("#agLock");
})();
