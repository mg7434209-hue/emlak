# EİDS (Ticaret Bakanlığı Elektronik İlan Doğrulama Sistemi) — kimlik, taşınmaz, araç, yayın kuralı

> CLAUDE.md'den `@docs/eids.md` ile içe aktarılır. Kurulum sözleşmesi ve alan adları: `docs/eids-sozlesme.md`.
> Bu belge 5 Kas – 8 Ara 2026 arasındaki EİDS bölümlerinin GÜNCEL birleşimidir; elle belge akışı ve "pasif Yayınla" ARTIK YOK.

Sözleşme ve alan adları: `docs/eids-sozlesme.md`. `EIDS_MODE` varsayılan **mock**; canlıya KULLANICI geçirir. Testlerde canlı adrese istek YOK.
- ENV (yalnız ENV; koda/loga/repoya yazılmaz): `EIDS_MODE` · `EIDS_FIRMA_KODU` · `EIDS_API_USER` · `EIDS_API_PASS` (eski `EIDS_BASIC_*` de okunur) ·
  `EIDS_GSM_FORMAT` (10|11|12; GetKullaniciKodu `gsmNo` biçimi, dokümanda yok → ilk canlı testte ayarlanır) · `SMS_PROVIDER` (`verimor` veya `netgsm`) · `SMS_API_USER` · `SMS_API_PASS` · `SMS_SENDER` (onaylı SMS başlığı) ·
  `LISTINGS_PUBLISH_ENABLED` (ana anahtar). Adres geçersiz kılma: `EIDS_API_URL`, `EIDS_ARAC_URL`, `EIDS_KULLANICI_URL`, `EIDS_HEALTH_URL`, `EIDS_OTURUM_URL`, `SMS_API_URL`. İstek başlığı varsayılan olarak yalın `Content-Type: application/json` (17.12.2026 canlı bağlantı testinde `; charset=utf-8` eki HTTP 415 aldı); gerekirse `EIDS_CONTENT_TYPE` ile değiştirilir.
  İlan denetim yardımcısı AI (isteğe bağlı; EİDS ile ilgisi yok): `DENETIM_MODEL` (varsayılan claude-opus-5-5; `ANTHROPIC_API_KEY` yoksa yalnız kural denetimi çalışır) — docs/uyelik-yonetim.md "İLAN DENETİMİ".
  Yalnız test: `EIDS_ALLOW_MOCK_PUBLISH=1`, `SMS_TEST_ECHO=1`, `MAIL_TEST_PLAIN=1` — CANLIDA TANIMLAMA.
  E-posta (EİDS'ten bağımsız; ayrıntı docs/uyelik-yonetim.md "E-POSTA"): `SMTP_HOST` · `SMTP_PORT` · `SMTP_USER` · `SMTP_PASS` · `MAIL_FROM`.
  Büyüme (EİDS'ten bağımsız; docs/uyelik-yonetim.md "BÜYÜME"): `INDEXNOW` (`1` açar, `0` kapatır; yokken Railway ortamında — `RAILWAY_ENVIRONMENT` — ve yayın açıkken kendiliğinden açık) ·
  yalnız test: `INDEXNOW_URL` (yerel saplama), `INDEXNOW_DEBOUNCE_MS`, `INDEXNOW_TICK_MS`, `KAYNAK_FLUSH_MS`, `OZET_ILK_MS`, `OZET_ARALIK_MS`, `EMLAK_TEST_SOCIAL` (JSON; sosyal profil adreslerini yalnız sunucu şemasında doldurur, canlı adresler `config.company.social`'dadır) — CANLIDA TANIMLAMA.
- YAYIN KURALI — TEK KAPI (`server.js publishIfEligible`; `status = "active"` ataması YALNIZ orada): ana anahtar açık + EİDS olumlu yanıtı (`eidsCheck.state=ONAYLI`) +
  `publishUntil` geçmemiş + segment emlak/vasıta. Yönetici "approve" her zaman 403 (`eidsOnly`); yönetici ön incelemesi YOK (işletme kararı), sonradan müdahale:
  şikayet, Yayından Kaldır, "Yetki düştü". `PUBLISH_ENABLED` = `LISTINGS_PUBLISH_ENABLED=true` VE (`EIDS_MODE=live` ya da test bayrağı): mock onayıyla canlıda yayın OLMAZ;
  mock modda alınmış ilan onayı (`eidsCheck.mode`) ve kullanıcı kodu (`eidsVia`) canlıda geçersiz sayılır. "Diğer" segmenti: yayın KAPALI (taslak kalır).
  Sahipsiz (yönetici şifresiyle girilen) ilan yayına giremez.
- TELEFON (`sms/index.js`): SMS-OTP (6 hane, 5 dk, 5 deneme, 60 sn bekleme, saatte 5; yalnız HMAC özeti bellekte). Bakanlık Faz 1 dokümanı `gsmNo` için
  "firma tarafından OTP ile doğrulanmış" numara ister → canlıda gerçek SMS ŞART. Seçim: `EIDS_MODE=live` + `SMS_PROVIDER=verimor|netgsm` +
  `SMS_API_USER/PASS/SENDER` üçü birlikte; biri eksikse "unconfigured" (kod isteği hata verir, "gönderildi" DENMEZ). Mock kipte gerçek SMS ASLA gitmez.
  Hata olursa kullanıcıya genel mesaj; neden (firma kodu + açıklama, gizli değer yok) `GET /api/admin/eids/status` → `smsLastError`.
  * `VerimorSmsProvider` (seçili, 17 Ara): JSON POST `https://sms.verimor.com.tr/v2/send.json`, `username` = 12 haneli hesap no (90850…),
    `password` = OİM'de belirlenen API şifresi, `source_addr` = onaylı başlık (Verimor başlık başvurusu GESPAENERJI, Ticari Unvan; SMS metnine site adı eklenir: "… doğrulama kodunuz: 123456 - ilanai.info"), `is_commercial:false` (OTP, İYS gerekmez), `valid_for` 10 dk,
    `datacoding` otomatik (ş/ğ/ı/İ → 1). Başarı HTTP 200 + kampanya no. 400 → hata kodu metni (INSUFFICIENT_CREDITS, INVALID_SOURCE_ADDRESS…),
    401 → şifre ya da "izinli IP ayarları yapılmamış": Verimor OİM > API ayarlarında Railway çıkış IP'leri (Bakanlığa bildirilen üç IP) tanımlı olmalı. 429 = 240 istek/dk.
  * `NetgsmSmsProvider`: OTP SMS, XML POST `https://api.netgsm.com.tr/sms/send/otp`; `<code>0</code>` başarı (30 = kimlik/IP, 40/41 = başlık, 60 = OTP paketi yok).
  Testler 127.0.0.1 saplamasına gider.
  Telefon değişirse `phoneVerified` ve EİDS kimliği düşer. Uçlar: `POST /api/my/phone/otp|verify`.
- KİMLİK (Faz 1, `eids/identity.js`): `POST /api/eids/start` (telefon doğrulanmış olmalı; tüzelde VKN) → tek kullanımlık state + sitenin TEK çerezi
  `eids_state` (sunucu kaydı `DATA_DIR/eids-state.json`: yalnız özet + uid, dağıtımda kaybolmaz; Path=/eids, 10 dk, HttpOnly, SameSite=Lax, https'te Secure) → `https://eids.ticaret.gov.tr/oturum?firmaKodu=…[&vergiNo=…]` (mock'ta doğrudan
  `/eids/callback?...yetkiKodu=mock-…`). `GET /eids/callback` (YOL SABİT): state çerezi → üye; `durum=Basarili` ise HEMEN `GetKullaniciKodu`
  (`{yetkiKodu, vergiNo|null, gsmNo}`, 30 sn, tekrar yok; yanıtta `hataKodu/hataMesaji` VE `islemSonucKodu/islemSonucMesaji` okunur) → `user.eidsKullaniciKodu` +
  `eidsVerifiedAt` → 302 `/hesabim?eids=ok` (`/hesabim` → `hesap.html`). Hata: `/hesabim?eids=hata&kod=TB-000N|OTURUM|DURUM|TELEFON|HTTP-401|GENEL…`; TB metinleri
  `config.eids.identityErrors` (Bakanlık dokümanından BİREBİR, değiştirme). Ad/soyad ve T.C. kimlik no SAKLANMAZ; kullanıcı kodu hiçbir API yanıtında dönmez.
  Hesap türü `accountKind` gercek|tuzel + `vergiNo` (API'de yalnız `vknMasked`); bunlar değişirse kimlik düşer. Doğrulama gelince üyenin bekleyen ilanları kendiliğinden sorgulanır.
- TAŞINMAZ (V2.3) + ARAÇ (V2.2, `eids/arac.js`; ERR-100 alan/firma, ERR-200 → yeniden kimlik, ERR-300 → red, ERR-400 VKN): ilan kaydedilince `requestPublish()` arka planda
  sorgu açar (kullanıcı beklemez). Olumlu yanıtta `applyEidsData()` konumu (il, ilçe, mahalle, ada, parsel) ya da aracı (marka, ticari ad, model yılı) ilana yazar ve
  `eidsLock`'a alır; `keepLocked()` üye/yönetici düzenlemesinde bu alanları korur. `publish_until = min(config.eids.defaultListingDays (90), EİDS ilanSuresi)`; saat dilimi yazılmamış `ilanSuresi` tarihi Türkiye saati sayılır.
  Araçta plaka `details.plaka` (herkese maskeli: `pub()`); araç sorgusu bireysel dahil HERKESE uygulanır (gerçek kişide vergiNo null).
  401/403/404 → yöneticiye alarm + kullanıcıya yalnız GENEL mesaj. Düzenleme durumu değiştirmez; taşınmaz no / plaka değişirse ilan yayından çekilir ve YENİ sorgu açılır.
  `POST /api/my/action {action:"eids-submit"}` = yeniden dene / ilanı yenile (her zaman yeni sorgu).
- İLAN DURUMLARI (`eidsCheck.state`): EIDS_BEKLIYOR · ONAYLI · REDDEDILDI · KULLANICI_KODU_GEREKLI · HATALI_ALAN · SURESI_DOLDU · YETKI_DUSTU · DOGRULAMA_GEREKLI
  (`status` yine active|pending|rejected). `expirePublished()` saatlik: süresi dolan ilan `rejected` + SURESI_DOLDU (silinmez); yenileme sorgusu sürerken ilan en çok `config.eids.renewGraceHours` (24) saat daha yayında kalır. Yönetici: `GET /api/admin/eids/find?q=`
  (ilan no / taşınmaz no / plaka) + `POST …/revoke` = "Yetki düştü" (Bakanlık iptal e-postaları).
- ÜYEYE GÖSTERİM: yukarıdaki durumlar üyeye ham hâliyle yazılmaz; `config.eids.states` dört aileye çevirir (tamam: YAYINDA · sizde:
  KULLANICI_KODU_GEREKLI, DOGRULAMA_GEREKLI, HATALI_ALAN, SURESI_DOLDU, sorgusu açılmamış ilan · sırada: EIDS_BEKLIYOR, şikayet incelemesi, yayın
  kilidi/“diğer” taslağı · durdu: REDDEDILDI, YETKI_DUSTU, yönetici kaldırması). Kilit kapalıyken sorgu eylemi SUNULMAZ (yalnız telefon / e-Devlet hazırlığı).
  Malike ileti (`config.eids.ownerNote`) yalnız emlak + "Emlak Ofisi" ilanında ve yalnız `eids.html`'deki adımlarla; süre/sonuç sözü YAZILMAZ.
- ADMIN "EİDS durumu": `GET …/status` (modlar, yapılandırma var/yok — DEĞER ASLA dönmez), `POST …/health`, `POST …/conntest` (sahte kullanıcı koduyla taşınmaz sorgusu:
  ERR-002 = bağlantı tamam, 401 = şifre hatalı, 403/zaman aşımı = IP yetkisi yok), `GET …/egress-ip` (Bakanlığa bildirilecek çıkış IP'si). Mock'ta canlıya istek atılmaz.
- ELLE BELGE AKIŞI (emlak ofisi izin ekranı) YENİ İLANLARDA KALDIRILDI; eski `listing.eids` kayıtları ve belgeleri saklanır. `adminAutoPublish`, "✓ Yayınla" yok.
- GEÇİŞ: `node tools/eids-migrate.js [--uygula] [--data=…]` (varsayılan dry-run; EİDS onaysız yayındaki ilanları `pending` + DOGRULAMA_GEREKLI yapar, önce yedek alır,
  hiçbir ilanı silmez; SUNUCU KAPALIYKEN çalıştır). LOG/KVKK: `eids-audit.jsonl` beyaz liste (zaman, HTTP, ERR, maskeli kullanıcı kodu, taşınmaz no/plaka, ilan no);
  yetkiKodu, OTP, Authorization, parola, tam VKN, gövde hiçbir yere yazılmaz. TEST: `npm test` = smoke + eids + identity + arac.

## Değişmeyen ayrıntılar
- DÖNÜŞ ADRESİ `GET /eids/callback` Bakanlığa `https://www.ilanai.info/eids/callback` olarak bildirildi — YOLU DEĞİŞTİRME.
  SEO/statik/404 yönlendirmesinden ÖNCE yakalanır; `yetkiKodu` yoksa/bozuksa 400, POST 405. Kod günlüğe yalnız maskeli yazılır.
  robots'ta `/eids/` engelli. `ilanai.info` → `https://www.ilanai.info` 301 (server.js).
- İstemci ve sınıflandırıcı `eids/client.js` (taşınmaz V2.3): `buildBody` (vergiNo gerçek kişide null, BOŞ STRING asla; `tasinmazId` > 0;
  `yabanciUyrukluDogrulama` yalnız true ise), `classify` (Mock ve Live AYNI kodu kullanır), `requestJson` (ortak taşıma, hiçbir şey loglamaz),
  `createDiagnostics` (health + bağlantı testi). Mock senaryoları: taşınmaz no 9990001…9990013, plaka `99ERR100/200/300/400`, `99HTP401/403/404/500/504`,
  `99TMO000`; kimlikte yetkiKodu `TB000N…`, `HTTP401…`, `TIMEOUT…` önekleri.
- Hata politikası: ERR-004 → REDDEDILDI (malik yetkilendirme açıklamalı mesaj, ilan `rejected`, silinmez) · ERR-002 / araç ERR-200 → kullanıcı e-Devlet'e
  geri (kimlik düşer) · ERR-100 → alan hatası · ERR-001 / 401 / 403 / ERR-101 / 404 → yöneticiye alarm, ilan EIDS_BEKLIYOR'da `hold:"admin"`, kullanıcıya
  yalnız GENEL mesaj, tekrar YOK · 500 → 60/180/420 sn ile en çok 3 tekrar · 504 / ERR-TIMEOUT / ağ zaman aşımı → sonuç BELİRSİZ: önce kendi denetim
  kaydında (sorgu isteğinden SONRA) aynı ilanNo için başarı ara, yoksa 3., 7., 15. dakikada en çok 3 tekrar (`config.eids`). Yeniden başlatmada `resume()`.
- `eids/service.js` ilanı ASLA kendisi `active` yapmaz: olumlu yanıtta `onApproved` kancası (server.js `applyEidsData` + `publishIfEligible`) çağrılır.
  VKN yalnız `DATA_DIR/eids-jobs.json` iş kuyruğunda (0600; sonuç gelince silinir). Sahibe site içi bildirim (`/api/my/notifications`; EİDS sonuçları e-postayla gönderilmez).
- Admin "EİDS" sekmesi: durum kartı, askıdaki ilanlar ("Yeniden dene"), alarmlar, denetim kaydı ve "Destek kaydını kopyala" (zaman, HTTP, ERR, maskeli
  kullanıcı kodu, taşınmaz no / plaka, ilan no). Yönetici uçları ayrıca: `POST /api/admin/eids/retry|submit|test` (`test` ve `kullaniciKodu` ezmesi yalnız mock).
- Eski elle belge akışının kalıntıları (okunur, yeni ilanda kullanılmaz): `listing.eids` = {confirmed, expires, doc, verified}, `DATA_DIR/eids-docs/`,
  `GET /api/listing/eids-doc` (yalnız sahip/yönetici), `expireEids()`. `pub()` herkese yalnız {verified, expires} verir.

## 24 Ara 2026 — kapı sıkılaştırmaları (tests/guvenlik.test.js)
- `publishIfEligible` ayrıca `l.adminRemoved` (yönetim kaldırdı) ve askıdaki sahip için false döner; `requestPublish` yönetimin kaldırdığı ilan için sorgu AÇMAZ.
  Sahibin düzenlemesi (numara değişse bile) böyle bir ilanı geri getiremez.
- YÖNETİCİ DÜZENLEMESİ de kapıdan geçer: yönetici taşınmaz no / plakayı değiştirirse ilan yayından çekilir, eski onay silinir, yeni sorgu açılır.
- YEDEKTEN YÜKLEME: yedekteki `ONAYLI` kaydı yalnız sunucuda AYNI ilan için AYNI sorgu sonucu (`checkedAt`, numara, `publishUntil`) duruyorsa geçerlidir;
  aksi hâlde ilan `DOGRULAMA_GEREKLI` olur ve sahibi yeni sorgu açar (yanıtta `requery` sayısı). Vitrin, `adminRemoved`, `eidsVerifiedAt` yedekle geri gelir.
- Sorgu beklerken üyenin kimliği düşerse (telefon / hesap türü değişti) ilan `KULLANICI_KODU_GEREKLI` olur (eskiden yanlışlıkla HATALI_ALAN); kimlik doğrulanınca
  `KULLANICI_KODU_GEREKLI` ve `DOGRULAMA_GEREKLI` ilanlar kendiliğinden sorgulanır. İş kaydı kaybolmuş `EIDS_BEKLIYOR` ilan açılışta ve "yeniden sorgula"da yeniden kuyruğa girer.
- Üye başına günlük taşınmaz no / plaka değişikliği sınırı `config.limits.eidsKeyChangesPerDay` (her değişiklik Bakanlığa yeni sorgudur). İlan / üye silinince iş kaydı (`eids-jobs.json`, vergi no) da silinir.
- Araç ilanında plaka sunucuda da zorunludur (`checkListing`, yönetici hariç).
