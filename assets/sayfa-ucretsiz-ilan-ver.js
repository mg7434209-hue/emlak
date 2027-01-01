/**
 * İlan AI — bireysel ilan verenler için açılış sayfası (ucretsiz-ilan-ver.html)
 * app.js (çekirdek) dosyasından SONRA yüklenir; kendini EMLAK.app.pages["ucretsiz-ilan-ver"] olarak kaydeder.
 * Sayfa metni statiktir (botlar görür; sayılar, adımlar ve SSS şeması build-seo.js ile config'ten basılır);
 * burada yalnız yayın kilidi kapalıysa tek not gösterilir (çekirdekteki lockNote: emlak-ofisleri.html ile ortak).
 */
(function () {
  "use strict";
  const { lockNote } = EMLAK.app;

  EMLAK.app.pages["ucretsiz-ilan-ver"] = () => lockNote("#agLock");
})();
