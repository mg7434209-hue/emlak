# Üyelik, mesajlaşma, güven, satıcı gizliliği, yönetim paneli

> CLAUDE.md'den `@docs/uyelik-yonetim.md` ile içe aktarılır.

## Üyelik (kayıt + giriş) — server.js + giris.html + hesap.html
Sahibinden mantığı: **ilan vermek üyelik ister** (yönetici oturumu hariç).
- Şifreler `crypto.scryptSync` ile tuzlanıp `users.json`'a `scrypt$tuz$özet`
  olarak yazılır; API hiçbir yerde şifre özetini DÖNDÜRMEZ (`publicUser`).
- Oturum jetonu STATELESS: `uid.sonKullanma.HMAC` (anahtar `DATA_DIR/session.key`
  ya da `SESSION_SECRET`); sunucu yeniden başlayınca üyeler düşmez. TTL 30 gün.
  İstemci `EMLAK.auth` ile localStorage `emlakai.session`'da tutar — jeton
  tahrif edilirse sunucu reddeder (istemci verisi GÜVEN SINIRIDIR).
  ŞİFRE DEĞİŞİNCE ESKİ OTURUMLAR DÜŞER (17 Ara 2026): `user.passChangedAt` (ms). Jetonun veriliş zamanı
  `sonKullanma − SESSION_TTL`'den türetilir; `passChangedAt`'ten önce verilmiş jeton reddedilir (`userFromToken`).
  Tek yer `markPasswordChanged(u)`: Hesabım'dan şifre değişimi (yanıtta o istemciye YENİ `token` döner, `data.js
  auth.update` yazar), sıfırlama bağlantısı ve yöneticinin "şifre ata" işlemi. `SESSION_TTL` değişirse türetilen
  zaman kayar (en kötü durumda üye yeniden giriş yapar).
- Doğrulamalar (`publicUser`): `phoneVerified`, `accountKind` (gercek|tuzel), `vknMasked`, `eids:{verified, at}`;
  SMS-OTP ve e-Devlet akışı docs/eids.md'de.
- Uçlar: `/api/auth/register|login|me|update|forgot|reset`, `/api/my/listings|messages|action`,
  `/api/my/searches` (GET: kayıtlı aramalar + `newCount` + `alert` + `mailReady`; POST: kaydet ya da
  `{sid, action:"seen"|"remove"}` ya da `{sid, action:"alert", on}`). Eşleştirme `listingMatchesQuery()` ile
  yapılır — istemcideki `applyFilters`'ın sunucu karşılığıdır, filtre eklerken
  İKİSİNİ birlikte güncelle. Depo: `DATA_DIR/searches.json`.
- İlan sahibi `ownerId` ile hesaba bağlanır; ad/telefon boş bırakılırsa hesaptan
  alınır. Üye YALNIZCA kendi ilanını düzenler/siler (`/api/my/action`).
- Düzenleme ilanın durumunu DEĞİŞTİRMEZ (yönetici ön incelemesi yok). İstisna: taşınmaz no / plaka
  değişirse ilan yayından çekilir ve YENİ EİDS sorgusu açılır. EİDS'den gelen alanlar (`eidsLock`)
  düzenlemeyle değişmez (`keepLocked`).
- ÖNİZLEME: yayında olmayan ilanı sahibi ve yönetici `GET /api/listing?id=&full=1`
  ile görebilir; `ilan.html` bunu kullanıp turuncu "Önizleme" bandı + `noindex`
  ekler, görüntülenme saymaz. Yetkisiz istek 403 döner.
- ROL: üyenin `role` alanı `user` | `admin`. `admin` rolü panele şifresiz girer
  (`isAdminReq` = admin jetonu VEYA rolü admin oturum) ve nav'da "Yönetim" bağlantısı görür.
  Yönetici dahil KİMSE ilanı elle yayına alamaz (bkz. docs/eids.md). İlk yönetici: `ADMIN_EMAIL`
  ortam değişkenindeki e-posta, kutunun sahibi olduğunu KANITLAYINCA (şifre sıfırlama bağlantısıyla yeni şifre belirleyince, `user.emailProven`) admin olur; yeni kayıt ASLA kendiliğinden yönetici olmaz (e-posta kayıtta doğrulanmadığı için o adresle ilk kaydolan kişi yönetici oluyordu). Ayrıca şifreyle
  giren yönetici "Üyeler" sekmesinden "Yönetici yap" der.
- Yönetici kendi hesabını askıya alamaz/silemez/yetkisini düşüremez (sunucu engeli).
- Yönetici üyeleri panelin "Üyeler" sekmesinden yönetir: yönetici yap/yetkiyi al,
  askıya al/kaldır, şifre ata, sil (üyenin ilanları ve fotoğrafları da silinir).
- Hız sınırı: kayıt 5/saat (adres başına) + site geneli `limits.registerPerHourSite`; üye girişi 10/15 dk (adres başına) + HESAP başına `limits.loginFailsPerAccount` hatalı deneme / 15 dk. Hesabım'da yanlış "mevcut şifre" 400 döner (401 değil: istemci 401'de oturumu siler).
- Statik yayında (Pages) üyelik YOKTUR; `giris.html` uyarı gösterir, ilan verme
  eskisi gibi cihaz-yerel (localStorage) çalışır.
- HESABIM › İLANLARIM (18 Ara 2026): tablo yok; her ilan `#myList` içinde bir satır (`article.my-row[data-state]`): küçük görsel, başlık, aile çipi +
  neden + mini çizgi, TEK birincil eylem (`config.eids.states[..].action`: telefonu doğrula / e-Devlet / yetki sorgusu / yeniden sorgula / yenile /
  bilgiyi düzelt / yardım), ikincil bağlantılar (Gör-Önizle · Düzenle · Sil). Performans YALNIZ sunucudaki sayılardan: görüntülenme, mesaj sayısı,
  fotoğraf sayısı; favori sayısı sunucuda tutulmadığı için yalnız > 0 ise yazılır. Oran, sıralama, "benzer ilanlara göre" gibi türetme YAZMA.
  Aynı başlık + metinli bildirimler tek satırda "×N" olarak gruplanır. Doğrulamalar sekmesinde `#vfLine` aynı çizgiyi gösterir.
## Sunucu API'si & Yönetim Paneli (server.js + admin.html)
`server.js` statik sunucuya ek olarak ilan API'si taşır (bağımlılıksız):
- Açık uçlar: `GET/POST /api/listings`, `GET /api/listing?id=` (ilan takibi; yayında olmayan ilan yalnız sahibine/yöneticiye, diğerine 404),
  `POST /api/view` (görüntülenme), `POST /api/messages` (ilana talep/mesaj),
  `POST /api/report` (ilan şikayeti), `POST /api/login`.
- Admin uçları (`X-Admin-Token`): `GET /api/admin/listings`,
  `POST /api/admin/action` (`reject|remove|feature|unfeature|price|edit`; `approve` → 403),
  `GET /api/admin/messages`, `POST /api/admin/message`, `POST /api/admin/import`.
- YAYIN YALNIZ EİDS İLE: her ilan `pending` düşer ve EİDS yetki sorgusu olumlu sonuçlanınca
  `publishIfEligible()` ile yayına girer (docs/eids.md). `data.js` REAL[] TOHUM ilanları da `seedStatus`
  ("pending") ile yüklenir. Yönetici `approve` HER ZAMAN 403 (`eidsOnly`); "Yayından Kaldır" (`reject`)
  geri çeker (`rejected` = "Yayında Değil"). `adminAutoPublish` artık okunmaz. Yedekten yükleme mevcut
  ilanları önce `DATA_DIR/backups/` altına yedekler; yedekten gelen ilan geçerli EİDS onayı yoksa `pending` olur.
- HIZ SINIRI (bellek içi, IP başına): mesaj 10/saat, kayıt 5/saat, giriş 10/15 dk.
  YENİ İLAN ÜYE BAŞINADIR (19 Ara 2026; `config.limits.postsPerHour`: bireysel 10 · emlak işletmesi/galeri 40 saatte) + IP için gevşek tavan (`postsPerHourIp`, 120):
  tek IP'den çalışan ofis kendi üyeleri yüzünden engellenmez. 429 mesajı beklenecek süreyi (kayan pencereden hesaplanır) ve config'teki sayıyı söyler.
  HESAP BAŞINA İLAN ADEDİ SINIRI (`config.limits.activeListings`, tür başına; `null` = sınırsız, şimdilik hepsi null): sayı konursa sunucu reddedilmemiş ilan sayısı
  sınıra ulaşan hesabın yeni ilanını 403 `limitReached` ile reddeder (mesajda fiyat/ücret sözü YOK); `/api/my/listings` → `quota: {count, limit}`, Hesabım "İlan Hakkı N / sınır"
  kutusunu yalnız sınır varken gösterir. Toplam tavanlar `limits.maxListings` (10.000) / `maxMembers` (5.000). Testte `EMLAK_TEST_LIMITS` (JSON) config üzerine biner — CANLIDA TANIMLAMA.
  `GET /api/listings` yanıtı ilan/üye kaydı yazıldıkça (`LIST_VER`) ve en çok 60 sn sonra yenilenen önbellekten gelir (ETag/304, brotli/gzip); `pub()` çıktısı değişen
  her yol `saveListings`/`saveUsers` çağırdığı için önbellek kendiliğinden düşer — bellekte değişip kaydedilmeyen yeni bir alan eklersen o yolda da `LIST_VER++` yap. Admin token'ı ilan sınırını atlar; mesajda bal küpü alanı var.
- FOTOĞRAF: istemci base64 gönderir, sunucu `DATA_DIR/uploads` altına dosya
  yazar ve ilanda `u/<dosya>` tutar; `/u/<dosya>` uzun önbellekle servis edilir.
  İlan silinince/fotoğraf çıkarılınca dosya da silinir. Fotoğrafı ASLA
  listings.json'a base64 gömme.
- FİYAT GEÇMİŞİ: fiyat değişince eski fiyat `priceHistory`'ye yazılır; detay
  sayfası son düşüşü rozetle gösterir.
- İSTEMCİ VERİSİ GÜVEN SINIRIDIR: ilan oluştururken `ownerId`, `priceHistory`,
  `updated`, sayaçlar ve `status` sunucuda SIFIRLANIR/atanır — normalize'ın
  taşıdığına güvenme.
- Görüntülenme yazımı 5 sn'de bir toplu yapılır (`saveListingsSoon`), SIGTERM/
  SIGINT'te boşaltılır — her istekte tüm JSON'u yazma.
- HTTPS arkasındayken (`x-forwarded-proto: https`) HSTS başlığı eklenir.
- `GET /sitemap.xml` sunucuda DİNAMİK üretilir (statik dosyayı ezer; yayındaki
  ilanları da içerir). `build-seo.js`'in ürettiği statik sitemap Pages içindir.
- Depolama: `DATA_DIR` (Railway Volume önerilir) ya da `./data` (gitignore'da):
  `listings.json`, `messages.json`, `users.json`, `session.key`, `uploads/`. İlk açılışta `data.js` REAL[]
  listesinden tohumlanır — Volume yoksa her dağıtımda sıfırlanır; panel bunu
  kırmızı uyarıyla söyler (`persistent:false`). Kalıcı ilan = Volume bağla ya
  da REAL'e işleyip commit'le; panelden JSON yedek al / yedekten yükle.
- Şifre: YALNIZ `ADMIN_PASS` ortam değişkeni (yoksa açılışta rastgele geçici şifre günlüğe yazılır).
  `admin.html` girişi İKİ SEKMELİDİR: "Yönetici Şifresi" ve "Hesabımla Giriş"
  (yalnız `role:"admin"` üyeler). Panelden çıkış `emlakai.adminPanelClosed`
  bayrağıyla işaretlenir — yönetici üyenin site oturumu düşmez.
- Panel sekmeleri: İlanlar (arama + durum filtresi, EİDS durum etiketi, yayından kaldırma, tam düzenleme
  penceresi `.modal-back`, öne çıkarma, fiyat, silme, yedek al/yükle), Mesajlar (ara/WhatsApp, okundu, sil),
  Üyeler (askıya al, şifre ata, sil), Şikayetler, İhaleler, EİDS (durum kartı, health, bağlantı testi,
  çıkış IP'si, "Yetki düştü", denetim kaydı).
- Düzenleme penceresi `openListingEditor(l, save)` ORTAKTIR: yönetim paneli
  admin ucuna, hesap sayfası `/api/my/action`'a yazar — ikisini ayırma.
- İstemci: `data.js` `init()` API'yi yoklar; yoksa (GitHub Pages) REAL +
  localStorage'a düşer, `admin.html` "statik yayın" uyarısı gösterir.
## GÜVEN & İLETİŞİM — sahibinden karşılığı (27 Eki 2026)
- MESAJLAŞMA (iki yönlü): üye alıcının mesajı `buyerId` ile konuşma olur
  (`thread[]`, `sellerRead`/`buyerRead`). Satıcı ve alıcı `Hesabım ›
  Mesajlarım` (`#convo`, `hesap.html#mesajlar`) ekranında yazışır:
  `POST /api/my/reply`, `/api/my/msgread`. Üye olmadan yazan ziyaretçiye
  site içinden yanıt verilemez (telefon/WhatsApp). Alıcı tarafına satıcının
  iletişim bilgisi DÖNMEZ. Okunmamış sayısı `unreadFor()` → `/api/auth/me`
  `unread` → menüde `.nav-badge`. Kendi ilanına mesaj 400.
- ŞİKAYET: ilan detayında "🚩 Bu ilanı şikayet et" (`POST /api/report`,
  nedenler `config.moderation.reportReasons`, IP başına 5/saat). Ham IP
  SAKLANMAZ — HMAC özeti (`who`), panele de gitmez. İlanı kendiliğinden `pending` + `reported` yapan YALNIZ telefonu doğrulanmış, askıda olmayan
  `reportThreshold` (3) FARKLI ÜYENİN açık şikayetidir (`qualifiedReporters`); üye olmayanın şikayeti yöneticiye gider ama ilanı gizlemez
  (eskiden üç sahte adresle herhangi bir ilan yayından düşürülebiliyordu). Sahibi kendi ilanını şikayet edemez. Panel "🚩 Şikayetler": Asılsız (kapatır; başka açık şikayet
  yoksa ilan geri yayına) · Yayından Kaldır (rejected + tüm şikayetler kapanır).
  Depo `DATA_DIR/reports.json`.
- EMLAKÇI YETKİ BELGESİ: Taşınmaz Ticareti Hakkında Yönetmelik gereği emlak
  segmentinde "Emlak Ofisi" ilanı `seller.license` (5-12 rakam) OLMADAN
  kabul edilmez — istemci `validate()`, sunucu ilan ekleme + üye düzenleme
  (yönetici hariç). Beyandır; ilan sayfasında "🪪 Yetki Belge No", künyede ve
  bot görünümünde yazılır. Son girilen no `emlakai.license`'ta hatırlanır.
- TELEFONU GÖSTER: ilan detayında numara ilk dokunuşta açılır (`#callBtn`
  `data-tel`), ikinci dokunuş arar. Telefondaki (≤ 760 px) sabit iletişim çubuğunun "Ara" düğmesi (`#barCall`) aynı
  kuralı paylaşır: biri açınca ikisi de açılır. Çubukta ayrıca WhatsApp ve Mesaj (mesaj formuna kaydırır) vardır;
  satıcı telefonunu gizlediyse yalnız Mesaj çıkar, kendi ilanında ve önizlemede çubuk hiç çıkmaz.
- GÜVENLİ ALIŞVERİŞ kutusu: segment başına uyarılar `config.safety`.
- İLAN NO İLE ARAMA: ana sayfa araması ve `ilanlar.html?q=` "EA…" biçimini
  görünce doğrudan ilana gider.
- FAVORİ FİYAT ALARMI: `favPriceAlert()` (initChrome) favorilerin fiyat
  anlık görüntüsünü `emlakai.favPrices`'ta tutar; düşüş varsa bir kez `.toast`.
- CEVAP VERME (23 Ara 2026; `sayfa-hesap.js drawThread`): e-postadaki düğme "Mesajı oku ve cevap ver" → `hesap.html#mesajlar-<mid>` o konuşmayı ve cevap kutusunu açar (giriş
  gerekirse `giris.html?next=` aynı yere döner; açık sayfada `hashchange` çalışır). Telefonda konuşma açıkken liste gizlenir ("← Tüm mesajlar"). Üye olmadan yazana aynı kutudaki
  metin WhatsApp'ta hazır açılır (`waNo`: yalnız cep) + "Ara". Listede henüz cevaplanmamış mesajda "Cevap ver →" yazar.
## SATICI GİZLİLİĞİ (5 Kas 2026)
Hesabım › Hesap Bilgileri › "İlanlarda nasıl görüneyim?": üye adını gizler (takma ad `alias`), telefonunu gizler,
e-postasını gösterir, profil fotoğrafı yükler/gösterir. Tercihler `user.privacy` + `user.alias` + `user.avatar`; TEK
uygulama noktası server.js `pub()` (herkese açık ilan çıktısı) ve `/api/seller`: gizli telefon `phone:null`,
`contact:{phone,email}` eklenir. Sahibine (`/api/my/*`) ve yöneticiye ham veri gider. HER ZAMAN AÇIK kanal site içi
mesajdır (satıcı Hesabım › Mesajlar'da görür, telefon paylaşmadan yanıtlar). Üye olmadan yazan ziyaretçiye site içinden
yanıt verilemez. Yeni mesajda üyeye e-posta bildirimi gider (aşağıda "E-POSTA"; e-posta ayarı yoksa yalnız okunmamış rozeti). Gizli telefonda WhatsApp/arama
düğmesi çıkmaz (`C.company.phone` tanımlıysa o site numarası görünür). Profil fotoğrafı `DATA_DIR/avatars/`, `/a/<dosya>`
(ilan fotoğrafı süpürücüsüne girmez; ≤300 KB, istemci 256 px'e küçültür). Yeni public ilan çıktısı eklersen `pub()`'dan geçir.
## İŞLETMECİ KÜNYESİ (6 Kas 2026)
Platformu işleten: **Gespa Enerji San. Tic. Ltd. Şti.** (`config.company.legalName/address/taxOffice/taxNo/mersis/kep`; KEP adresi künyede düz metindir, boşsa görünmez; `title` MARKA
"İlan AI" kalır). Footer künye satırı (`<!-- COMPANY:START/END -->`), telif satırı, KVKK/kullanım koşulları/çerez sayfalarındaki
`<span data-c-legal>` ve `<span data-c-idblock>…</span><!--/idblock-->` alanları, JSON-LD (`legalName`, `taxID`, adres) ve llms
dosyaları BURADAN build ile (`build-seo.js hydrateCompany`) doldurulur — künyeyi HTML'de elle düzeltme. İletişim e-posta/telefon
`config.company.email/phone` (tek kaynak; telefon boşsa hiçbir yerde görünmez). KVKK/koşul metinleri taslaktır, hukukçu onayı gerekir.
## ÜYE ÇAĞRISI BANDI (9 Kas 2026)
Yayın kilitliyken (`GET /api/site/status` → `publishEnabled:false`) tüm herkese açık sayfalarda üstte "Emlakçılar ve galericiler:
EİDS tamamlanınca ilan yayınlama başlayacak, şimdi ücretsiz üye olun" bandı (`initLaunchBar`, metin `config.launch`), ilan-ver'de
"ilan yayınlama kapalı, taslak kaydedilir" uyarısı ve gönderim sonrası "taslak olarak alındı" metni. TARİH SÖZÜ YOK (EİDS onayı
Bakanlığa bağlı). Kapatan kullanıcıda `emlakai.launchBarClosed`. Kayıtta `userType` (bireysel|emlak_isletmesi|galeri; beyan, yetki
vermez) ve isteğe bağlı `launchNotify` (açık rıza + tarih) saklanır; DUYURU E-POSTASI GÖNDERİLMEZ (`mail.js` yalnız üç hizmet
iletisini gönderir, `launchNotify` listesini KULLANMAZ) — duyuru için ticari ileti (İYS) kurallarına dikkat. Kilit açılınca (`LISTINGS_PUBLISH_ENABLED=true` + `EIDS_MODE=live`) bant ve uyarı kendiliğinden kalkar.
## E-POSTA: şifre sıfırlama, yeni mesaj bildirimi, kayıtlı arama bildirimi (17 Ara 2026) — `mail.js` + server.js
Yalnız bu ÜÇ hizmet iletisi gönderilir; pazarlama/duyuru iletisi YOK. Test: `tests/mail.test.js` (npm test), `tests/ui-mail.test.js` (test:ui).
- `mail.js` (yalnız sunucu; `/mail.js` 404): bağımlılıksız SMTP + süreç içi kuyruk. ENV (yalnız ENV): `SMTP_HOST` · `SMTP_PORT`
  (varsayılan 587) · `SMTP_USER` · `SMTP_PASS` · `MAIL_FROM` (gönderen adresi; yoksa ve `SMTP_USER` e-posta ise o). Görünen ad
  `config.company.title`. Biri eksikse `MAIL.ready()` false: hiçbir uç "gönderildi" DEMEZ (aşağıda her özelliğin kapalı davranışı).
  TLS ZORUNLU: 465 örtük TLS, diğer portta STARTTLS şart (sunucu sunmuyorsa kimlik doğrulanmaz, hata kalıcı); sertifika doğrulanır.
  TUZAK (23 Ara 2026): smtp.gmail.com'un IPv4 + IPv6 adresi vardır; Node adres başına varsayılan 250 ms bekler, Railway'den yanıt daha geç geldiği
  için ilk canlı deneme "sunucuya bağlanılamadı" verdi. `connectOpts()` süreyi uzatır (`autoSelectFamilyAttemptTimeout`); KALDIRMA.
  Yalnız test: `MAIL_TEST_PLAIN=1` + host 127.0.0.1/localhost → düz metin sahte sunucu; CANLIDA TANIMLAMA (başka host'ta yok sayılır).
  Başlıklardan CR/LF silinir, konu RFC 2047, gövde text/plain + sade text/html (base64); izleme pikseli/dış görsel/bağlantı izleme YOK.
  Kuyruk bellektedir (en çok 500): geçici hatada 30 sn ve 3 dk sonra yeniden (toplam 3 deneme); 5xx / kimlik / STARTTLS yok → tekrar yok.
  Süreç yeniden başlarsa kuyruktaki ileti düşer. Günlük ve durum: alıcı MASKELİ (`a***@o***.com`), jeton ve gövde HİÇ yazılmaz.
- Süre ve sınırlar `config.mail` (resetMinutes 30, forgotPerIpHour 5, forgotPerAddressHour 3, messageGapMinutes 30,
  messageMaxPerHour 20, alertEveryHours 24, alertItems 10). `resetMinutes` değişirse `kvkk.html` "Saklama süresi" metnini de değiştir.
- ŞİFRE SIFIRLAMA: `POST /api/auth/forgot {email}` → adres kayıtlı olsun olmasın AYNI 200 yanıtı (iş yanıttan sonra yapılır; hesap
  var/yok sızmaz). IP başına saatte 5 (429), adres başına saatte 3 (aşılırsa aynı yanıt, e-posta yok). E-posta ayarı yoksa 503 +
  "kullanılamıyor, `config.company.email` adresine yazın". Jeton 32 rastgele bayt; YALNIZ HMAC-SHA256 özeti + son geçerlilik saklanır
  (`user.reset = {h, exp}`), tek kullanım, yeni istek / başarılı şifre değişimi geçersiz kılar, süresi dolanlar saatlik işte silinir.
  Bağlantı `sifre-sifirla.html#t=…`: jeton adresin PARÇA kısmındadır (sunucu günlüğüne/Referer'a düşmez); `assets/sayfa-sifre.js`
  (Başarılı istekten sonra düğme `mail.forgotWaitSec` (60) sn geri sayımla kapalı kalır: üst üste basan üye hem eski bağlantıyı düşürüyor hem sınıra takılıyordu, 23 Ara 2026.)
  okur, adresten siler, `POST /api/auth/reset {token, password}` (kayıtla aynı kural: en az 8 karakter). Sayfa noindex, robots'ta yasak.
- YENİ MESAJ BİLDİRİMİ: `/api/messages` (ilan sahibine) ve `/api/my/reply` (karşı tarafa, üyeyse). E-postada yalnız ilan başlığı +
  `hesap.html#mesajlar`; ileti METNİ, gönderenin telefonu/e-postası YAZILMAZ. Alıcı okumadıkça konuşma başına 30 dk'da en çok bir
  e-posta (`message.mailAt[rol]`; alıcı okuduysa bir sonraki ileti yeniden bildirilir), üye başına saatte en çok 20. Tercih: Hesabım ›
  Hesap Bilgileri "Yeni mesajlarda e-posta gönder" (`user.notifyMessages`, varsayılan açık; `publicUser.notify.messages`).
- KAYITLI ARAMA BİLDİRİMİ: arama başına anahtar, varsayılan KAPALI; açınca `search.alert = {on, at (onay zamanı), since, sentIds}`.
  E-posta ayarı yokken açma 503. `runSearchAlerts()` saatlik + açılıştan 1 dk sonra: aramanın `since` değerinden SONRA yayına giren
  (`eidsVerifiedAt`), yayındaki, `listingMatchesQuery()` ile eşleşen, üyenin kendisine ait olmayan ilanlar; üye başına 24 saatte en çok
  BİR özet, en çok 10 ilan (başlık, fiyat, konum, bağlantı — yalnız `pub()` alanları) + "aramalarımı yönet". Durum (`since`,
  `sentIds`, `user.alertMailAt`) yalnız ileti kabul edilince ilerler. Her aramanın altında imzalı kapatma bağlantısı
  `/eposta-iptal?s=<sid>&k=<HMAC>` (giriş gerekmez; GET onay sayfası, POST kapatır; arama silinmez; robots'ta yasak).
- YÖNETİM (EİDS sekmesi, "E-posta" kartı): `GET /api/admin/mail/status` (tanımlı/eksik değişken ADLARI, bağlantı güvenliği, kuyruk,
  sayaçlar, son hata metni — DEĞER DÖNMEZ), `POST /api/admin/mail/test` (yalnız yöneticinin kendi hesap adresine ya da `ADMIN_EMAIL`'e;
  dakikada 1, saatte 5), `POST /api/admin/mail/alerts-run` (arama bildirimi işini şimdi çalıştır). `GET /api/site/status` → `mail`.
- EİDS, ihale ve açılış duyurusu bildirimleri e-postayla GÖNDERİLMEZ (site içi bildirim). E-posta adresi doğrulaması yoktur.
## VİTRİN: ilanı öne çıkarma paketleri (19 Ara 2026) — `config.vitrin` + server.js "VİTRİN" + app.js `openVitrin`
İki paket: **Ana Sayfa Vitrini** (`home`: ana sayfa akışının başı + büyük kart) ve **Üst Sıra** (`top`: ilan listesi, kategori/bölge
sayfalarında varsayılan sıralamada üstte, `ai.js rank`). Süreler `config.vitrin.weeks` (1, 2, 4 hafta).
- TANITIM DÖNEMİNDE ÜCRETSİZ, FİYAT YAZILMAZ (işletme kararı): hiç uygulanmamış bir fiyatı üstü çizili göstermek yanıltıcı indirimdir.
  Ödeme akışı YOK. Ücretli döneme geçilirse fiyat config'e eklenir ve ödeme ayrıca kurulur (satış = mesafeli hizmet sözleşmesi, fatura).
  Google sıralaması vaadi YAZILMAZ; satılan yalnız site içi görünürlüktür.
- AKIŞ: üye Hesabım › İlanlarım'da yayındaki ilanda "Vitrine çıkar" → `POST /api/my/action {action:"vitrin-request", value:{pkgs, weeks}}`
  → `l.vitrinReq`. Yönetim panelinde ilan satırındaki "Vitrin talebi" / "Vitrin" düğmesi → `POST /api/admin/action {action:"vitrin",
  value:{pkgs, weeks}}` başlatır (bitiş = şimdi + hafta), `{clear:true}` kaldırır, `{dismiss:true}` talebi kapatır. Sahibe site içi bildirim.
- VERİ: kaynak `l.vitrin = {home: bitişISO, top: bitişISO}`. Türetilen `vitrinHome`, `vitrinTop`, `featured` (= herhangi biri) YALNIZ
  `syncVitrin()` ile yazılır (başlatma, açılış, saatlik iş: süre dolunca iner). İstemci bu alanları GÖNDEREMEZ (ilan oluşturma siler,
  düzenlemeler eski değeri korur; test denetler). `pub()` `vitrin` ve `vitrinReq`'i herkese vermez; yalnız bayraklar gider.
- ÜCRETLİ DÖNEM ALTYAPISI (24 Ara 2026, işletme kararı: küçük de olsa gelir yolu hazır olsun): `config.vitrin.prices` (paket → hafta → ₺, KDV dahil; hepsi `null` =
  tanıtım dönemi, bugünkü durum, hiçbir yerde fiyat görünmez). İşletme fiyat yazınca: `vitrin-request` tutarı SUNUCUDA hesaplar (`vitrinAmount`; istemcinin tutarı okunmaz),
  talebe `amount` yazar ve `pay: {amount, url}` döner; `url` = `config.vitrin.payUrl` (işletmecinin gespaenerji.com kart ödeme sayfası) `?t=<tutar>&a=İlan AI Vitrin <ilan no>&s=<ilan no>&tek=1`.
  ÖDEME BU SİTEDE ALINMAZ ve Vitrin ödemeyle KENDİLİĞİNDEN başlamaz: yönetici ödemeyi (gespaenerji ödeme e-postası / paneli, referans = ilan no) görünce mevcut "Vitrin" düğmesiyle başlatır.
  Ücretli dönemde fiyatı yazılmamış paket/süre bileşimi 400 ile reddedilir. FİYAT YAZMADAN ÖNCE işletmenin yapacakları: fiyat kararı, hizmet satışı için ön bilgilendirme / mesafeli
  sözleşme metni (hukukçu), fatura düzeni; bunlar hazır olmadan `prices` doldurulmaz. Test: `tests/guvenlik.test.js` "VİTRİN" (`EMLAK_TEST_VITRIN_PRICES` yalnız test).
- İŞLETMECİNİN KENDİ REKLAMI (`config.promo.ges`): satılık + Antalya emlak ilanının sayfasında ve aynı koşuldaki ilanın "Gönderildi" ekranında Gespa Enerji güneş enerjisi kutusu
  ("Reklam" etiketi ve "bu sitenin işletmecisi" ibaresiyle; bağlantı `rel="sponsored noopener"`, yeni sekme, `utm_source=ilanai`). Yalnız istemcide çizilir (botlara basılmaz), dış kaynak yüklemez.
  Kutuya kaynağı olmayan rakam / tasarruf sözü YAZILMAZ; kapatmak `enabled:false`.
- ETİKET: vitrindeki ilan kartta ve detayda "Vitrin" etiketi taşır (ücretli yerleşimin açıkça belirtilmesi; kaldırma).
  AI puanı (`home.js aiScore`) vitrinden ETKİLENMEZ. Eski yönetici "Öne Çıkar" düğmesi ve ilan-ver'deki "öne çıkar" kutusu kalktı.
## İLAN DENETİMİ (19 Ara 2026) — `ai-denetim.js` + `config.moderation.check` + yönetim paneli
Şüpheli ilanı YALNIZ YÖNETİCİYE işaretleyen yardımcı. İlanı gizlemez, geciktirmez, yayına almaz, silmez, sahibine bildirim/e-posta göndermez; hiçbir `status` atamaz
(yayın yalnız EİDS olumlu yanıtıyla, `publishIfEligible`). Karar yöneticinindir: mevcut "Yayından Kaldır" düğmesi. Test: `tests/denetim.test.js` (npm test), panel: `tests/ui.test.js`.
- SONUÇ ilanda `l.mod = {h, at, flags:[{code, src:"kural"|"ai", note}], ai:"ok"|"kapali"|"bekliyor"|"hata", seenAt?}`. `h` = denetlenen içeriğin özeti (başlık, açıklama, fiyat, önceki fiyat,
  konum, nitelikler, `details`, fotoğraf ADEDİ); aynı içerik yeniden denetlenmez. `mod` YALNIZ yöneticiye gider: `pub()` siler, `/api/my/listings` ve `/api/listing?full=1` (üye) çıkarır;
  SSR, llms, `/veri/ilanlar.json`, mağaza zaten alan seçerek basar. Yeni ilan çıktısı eklersen `mod` sızmasın (test beş çıktıyı tarar). İstemci `mod` gönderemez (NORMALIZE atar; oluşturmada ayrıca silinir).
- KURALLAR (anahtarsız çalışır, `rules()`): `iletisim` (başlık/açıklamada telefon, e-posta, bağlantı) · `fiyat` (satılık < `saleMin`, kiralık > `rentMax`, önceki fiyata göre `priceJump` kat ve üstü artış/azalış —
  gerçek olay: 155.000.000 yazım hatası) · `eksik` (açıklama < `minDescChars` ya da fotoğraf yok; tek bayrakta birleşir) · `tekrar` (aynı üye + aynı normalize başlık+açıklama, reddedilmemiş başka ilan; ayrıca mevcut `dupOf`)
  · `buyukHarf` (başlık harflerinin ≥ `upperRatio`'su BÜYÜK, en az `upperMinLetters` harf). Etiketler, eşikler, sınırlar `config.moderation.check` — koda sayı/etiket gömme. EİDS onayı konum alanlarını
  yazınca içerik özeti değişir; bir sonraki düzenleme/yeniden denetimde yeniden bakılır (EİDS onayı denetimi kendiliğinden tetiklemez).
- AI (`aiCheck()`, yalnız `ANTHROPIC_API_KEY` varsa; model `DENETIM_MODEL`, varsayılan claude-opus-5-5): SADECE METİN, fotoğraf yok. Kodlar `config…aiCodes` (celiski, kisiselVeri, yaniltici, dolandiricilik, ayrimci, kategori, diger);
  modelin çıktısı güvensiz girdidir (`validateAi`: bilinmeyen kod atılır, not ≤ `noteMax`, en çok `aiMaxFlags`). Sağlayıcıya GİTMEZ: satıcı adı, telefon, e-posta, sahip kimliği, taşınmaz no, plaka (alan olarak),
  ve metne yazılmışsa telefon/e-posta/bağlantı/IBAN/9+ haneli numara/plaka (`[telefon]`, `[e-posta]`, `[bağlantı]`, `[numara]`, `[plaka]` ile maskelenir; iletişim bilgisi zaten kural bayrağıdır). Günlüğe yalnız model + belirteç sayısı yazılır.
  İstek biçimi `ai-studio.js` ile aynı (beta mesajlar, `fallbacks:"default"`, `effort:"low"`, json_schema, `thinking`/`temperature` YOK, `refusal` kontrolü). KVKK: `kvkk.html` Anthropic maddesi bunu söyler.
- ÇALIŞMA: oluşturma ve düzenleme (sahip/yönetici/yönetici fiyat değişikliği) sonrası HTTP yanıtından SONRA (`setImmediate`); kurallar her zaman, AI kuyrukta (eşzamanlılık 1) ve sitenin saatlik tavanı `aiPerHour` ile.
  Tavan aşılırsa ilan `ai:"bekliyor"` kalır, saatlik tarama (`sweep()`) alır. Açılışta `mod`u olmayan (reddedilmemiş) ilanlar için kurallar ve AI aynı yoldan çalışır (anahtar sonradan eklenirse "kapali" olanlar da alınır).
  AI hatası → `ai:"hata"`, kural bayrakları kalır, başka hiçbir şey değişmez (otomatik tekrar yok; "Yeniden denetle"). AI sonucu gelirken içerik değişmişse sonuç atılır.
  Bayraklar değişince `seenAt` düşer (yeni not = yeniden "görülmemiş"); aynıysa korunur.
- YÖNETİM: `GET /api/admin/listings` bayrakları taşır. `POST /api/admin/action` → `mod-seen` (yalnız `seenAt`), `mod-recheck` (kurallar hemen, AI arka planda). `GET /api/admin/mod/status` → `{ai, flagged, unseen, pending, lastError, lastErrorAt}`
  (`lastError` KISA ve içeriksiz). Panel: ilan satırında "Denetim notu (N)" düğmesi (görülmemişte dolu, görülmüşte sönük) → pencere (etiket + not + kaynak: AI çipi mor / "Kural" nötr; "Gördüm", "Yeniden denetle");
  durum süzgecinde "Denetim notu olanlar"; EİDS sekmesinde "İlan denetimi" kartı (AI açık/kapalı, sayılar, son hata).
- YENİ KURAL/KOD: kural `rules()`'a + etiket `config…codes`'a; AI kodu `aiCodes`'a + `systemPrompt()` açıklamasına; testte karşılığını yaz. Eşikler tahmindir, işletme onayıyla değişir.

## BÜYÜME: paylaş, QR kod, ziyaret kaynağı sayacı, günlük özet (19 Ara 2026) — `buyume.js` · `assets/paylas.js` · `assets/qr.js`
Ne yapmaz: çerez, analitik kimliği, dış betik/yazı tipi, IP/UA saklama, kişi bazlı kimlik, ziyaretçi sayısı iddiası.
- **PAYLAŞ (ilan.html)**: fiyatın altında "Paylaş" düğmesi (`#shareTop`, pencere) + yan kartta `.share-group` = WhatsApp (`wa.me/?text=` başlık + adres) · Facebook · Instagram · X · Telegram (düz bağlantı; üçüncü taraf betiği YOK). Instagram'ın web paylaşım adresi yoktur: telefonda ilan fotoğrafı sistem paylaşımıyla verilir ve bağlantı kopyalanır, bilgisayarda yalnız kopyalanır · "Bağlantıyı kopyala" · `navigator.share` varsa "Diğer uygulamalar". Önizlemede ve yayında olmayan ilanda ÇIKMAZ.
  Adresler `?k=wa|fb|ig|x|tg|kopya|paylas` taşır (`config.sources.codes`). Panoya kopyalama başarısızsa adres bildirimde yazılır (elle kopyalanır).
- **Hesabım › İlanlarım**: yalnız YAYINDAKİ ilanda "Paylaş" (aynı grup, pencerede) ve "QR kod" (pencere: QR + ilan no + başlık + adres; "Yazdır" yalnız QR kartını basar — `body.print-qr`; "SVG indir" `data:` adresiyle).
  İlanı yayında olan üyeye "Mağaza bağlantımı kopyala" ve "Mağaza QR kodu". QR adresi `…&k=qr`. QR her temada siyah-beyazdır (okuyucu için şart; tek sabit renk istisnası `style.css` `.qr-box` + `qr.js` SVG).
- **QR ÜRETİCİ** (`assets/qr.js`, bağımlılıksız, yalnız hesap.html yükler): bayt kipi, hata düzeltme M, sürüm 1–10 (≤ 213 bayt), 8 maske + ceza ile seçim, biçim/sürüm BCH. DOĞRULAMA: bağımsız çözücü zxing-cpp ile 300 rastgele
  metin (her sürüm 1–10 ve 8 maskenin hepsi, Türkçe karakter dahil) %100 çözüldü; OpenCV `QRCodeDetector` yerel ölçekte 293/300 (başarısızlar yüksek sürümlerde detektör zayıflığı; küçültülmüş görüntüde 299/300).
  Yapısal test `tests/qr.test.js` (npm test); çözücü denetimi isteğe bağlı: `QR_DECODER_PY=<zxing-cpp kurulu python> node tests/qr.test.js` (kurulum `tools/qr-dogrula.py` başlığında; depoya bağımlılık EKLENMEZ).
  Adres 213 bayttan uzunsa kod üretilmez (uyarı gösterilir).
- **ZİYARET KAYNAĞI SAYACI** (`buyume.js view()`, `server.js sendHtml`): her HTML sayfa açılışı bir kez sayılır. KAYNAK: geçerli `k` (`^[a-z0-9-]{1,24}$` → `k:<kod>`), yoksa Referer ALAN ADI kovası
  (`EMLAK.sourceBucket`, tablo `config.sources.hosts`: google, bing, yandex, instagram, facebook, whatsapp, x, youtube, tiktok, yapay-zeka, diger, direkt); site içi gezinme sayılmaz (kendi alan adı). SAYILMAYAN: HEAD, önceden yükleme/iframe,
  UA'sı "Mozilla/" ile başlamayan ya da robot/araç/önizleme anahtar sözcüğü taşıyan (Googlebot, curl, WhatsApp önizlemesi, GPTBot…), `admin.html`. Günde en çok `config.sources.maxCodesPerDay` (30) FARKLI k kodu ayrı sayılır; fazlası `diger-kod`.
  DEPO: `DATA_DIR/kaynak.json` = `{ "YYYY-MM-DD" (İstanbul günü): { "<kaynak>": n, "kayit:<kaynak>": n } }`; 120 gün tutulur, 10 sn gecikmeli yazılır, SIGTERM/SIGINT'te boşaltılır, atomik. Yalnız toplam: IP, UA, Referer adresi, kimlik YOK.
  Dosya servis edilmez (`isPublicPath` yalnız kökte `.html .txt…` + `assets/`). Okuma: `GET /api/admin/kaynak` (yalnız yönetici) → Yönetim paneli "Kaynaklar" sekmesi (7 ve 30 gün, ziyaret + üyelik, IndexNow son sonucu).
  İSTEMCİ (`app.js captureSource`): `?k=` adres çubuğundan silinir; sekmenin kaynağı sessionStorage `emlakai.src`'ye yazılır (`k:<kod>` ya da ilk dış yönlendiren kovası; cerez-politikasi.html'de yazılı).
- **KAYIT KAYNAĞI**: `giris.html` kayıtta `src` gönderir; `POST /api/auth/register` yalnız `kayit:<kaynak>` sayacını artırır — kaynak ÜYEYE YAZILMAZ (test users.json'u tarar). Geçersiz/eksik → `kayit:bilinmiyor`.
- **EMLAK OFİSLERİ SAYFASI** (`emlak-ofisleri.html`): bkz. docs/seo-aeo.md "Büyüme". `giris.html?tip=emlak_isletmesi|galeri` hesap türünü önceden seçer (yalnız seçenekteki değerler); `next=ilan-ver.html` kayıttan sonra İlan Ver'e götürür.
- **GÜNLÜK ÖZET** (`buyume.js summary()`): açılıştan ~1 dk sonra ve saatlik stdout'a TEK satır `GUNLUK-OZET {json}`. YALNIZ SAYILAR: üye toplam / son 24 sa (türe göre), ilan durumlara göre + son 24 saatte yayına giren (`eidsVerifiedAt`),
  bekleyen Vitrin talebi, açık şikayet, son 24 sa mesaj sayısı, bugün/dün açılış ve kayıt kaynaklara göre, fotoğraf MB. Ad, e-posta, telefon, başlık, ilan no, jeton YOK (test). Dışarıdan bir okuyucu satırı sunucu günlüğünden alır.
  Yeni alan eklerken kişisel veri/kimlik EKLEME; testin sızıntı listesine bak.
- **TANITIM KODLARI VE KAYNAK ADLARI (1 Oca 2027):** `tiktok` kovası = tiktok.com ve alt alan adları + Android uygulama yönlendirenleri (`com.zhiliaoapp.musically`, `com.ss.android.ugc.trill`);
  TikTok / Instagram uygulama içi tarayıcısı robot sayılmaz (test gerçek UA örneğiyle dener). Yönetim › Kaynaklar'daki okunur adlar `config.sources.bucketLabels` (kova) ve `config.sources.labels`
  (k kodu) tablolarındandır: YALNIZ gösterim, sayımı etkilemez; adı tanımsız kod "Kod: <kod>" olarak ham görünür. Tanımlı tanıtım kodları: `ig-bio`, `tt-bio` (profil bağlantıları), `ig-reklam`,
  `fb-reklam`, `tt-reklam`, `google-reklam`, `yt`, `brosur`, `4taraf` (4taraf alan adı yönlendirmesi) + paylaşım kodları (wa, fb, ig, x, tg, kopya, paylas, qr). Yeni kod = `labels`'a satır
  (kural `codeRe`: küçük harf, rakam, tire; en çok 24). Reklam / profil bağlantısı örneği: `https://www.ilanai.info/ucretsiz-ilan-ver.html?k=ig-reklam`. `GUNLUK-OZET` kovayı kendiliğinden taşır.
- **SOSYAL PROFİL BAĞLANTILARI (1 Oca 2027):** `config.company.social = { instagram, tiktok, facebook, youtube, x }` (hepsi şimdilik BOŞ; hesap açılınca tam `https://` adresi yazılır, açılmamış hesap YAZILMAZ).
  Doluyken `app.js injectSocial()` TÜM sayfaların alt bilgisine (`.footer-links`'in altına, `.footer-social`) ikonlu bağlantı enjekte eder: `rel="me noopener"`, `target="_blank"`, erişilebilir ad
  ("İlan AI Instagram hesabı (yeni sekmede açılır)"), 44 × 44 px; sayfalara elle EKLENMEZ, alt bilgisi olmayan sayfada (404, yönetim) çıkmaz. Sunucu aynı adresleri site şemasının `sameAs` alanına ekler.
  TEK KURAL `EMLAK.socialLinks` (config.js; platform tablosu `EMLAK.SOCIAL`): yalnız `https://`, platformun kendi alan adı, profil yolu; başka her değer yok sayılır. Boşken hiçbir şey çizilmez, şema değişmez.
  Yalnız test: `EMLAK_TEST_SOCIAL` (JSON) sunucudaki adresleri doldurur — CANLIDA TANIMLAMA; arayüz testi üretim koduna kanca koymadan `assets/config.js` yanıtını sekmede değiştirir.

## GÜVENLİK VE VERİ GÜVENLİĞİ (24 Ara 2026 denetimi) — `depo.js` + server.js · test `tests/guvenlik.test.js` (npm test)
- VERİ DOSYALARI (`depo.js`; ilanlar, üyeler, mesajlar, şikayetler, aramalar, bildirimler, ihaleler): yazım = geçici dosya + fsync + eski sürüm `<dosya>.bak` + yeniden adlandırma.
  Okuma: dosya HİÇ yoksa ilk kurulum; okunamıyorsa bozuk dosya `backups/<ad>.bozuk-<zaman>` olarak saklanır ve `.bak` yüklenir (günlükte `VERİ UYARISI`); `.bak` da okunamıyorsa
  sunucu AÇILMAZ ve hiçbir dosyanın üstüne yazılmaz (`VERİ DOSYASI OKUNAMADI`). Eskiden her okuma hatası "ilk kurulum" sayılıp dosyanın üstüne boş/tohum veri yazılıyor, ardından
  fotoğraf süpürücüsü "sahipsiz" fotoğrafları siliyordu. Kurtarma ya da ilk kurulum açılışında süpürücü SİLMEZ. Yeni veri dosyası eklersen `DEPO.read/write` kullan.
- ZAMANLAYICILAR: saatlik işler (`hourly()`), toplu görüntülenme yazımı, ihale turu ve ziyaretçi sayacı hata verirse süreç DÜŞMEZ (günlüğe yazılır). Yeni iş eklersen `hourly()` ile ekle.
- İSTEMCİ ADRESİ (`clientIp`): X-Forwarded-For'un SOL ucu istemcinin yazdığı değerdir, KULLANILMAZ. Railway'de önce `X-Real-IP`, yoksa XFF'nin sağdan `TRUST_PROXY_HOPS` (varsayılan 1)
  değeri; Railway dışında başlığa yalnız bağlantı aynı makineden (127.0.0.1) geliyorsa bakılır. Açılıştan sonraki 30. ve 200. istekte günlüğe `İstemci adresi kaynağı: …` yazılır
  (kaynak başına sayı + farklı adres sayısı): dağıtımdan sonra bu satıra bak; "farklı adres" 1'de kalıyorsa başlık yanlış okunuyordur. Adres gereken her yerde `clientIp(req)` kullan.
- MESAJ: hiçbir yazışma silinmez. Üye olmayan için ilan başına (`guestMessagesPerListingHour`) ve site geneli (`guestMessagesPerHourSite`) saatlik tavan; depo `maxMessages`'a ulaşınca yeni
  mesaj 503 ile reddedilir (eskiden 2000. mesajdan sonra en eski konuşmalar atılıyordu). Üye olmayanın telefonu doğrulanır (geçersizse 400).
  ALICI GİZLİLİĞİ: satıcıya giden kopyada üye alıcının `privacy` tercihi uygulanır (hideName → takma ad, hidePhone → telefon yok, showEmail değilse e-posta yok); yönetici tam bilgiyi görür.
- HERKESE / ÜYEYE GİTMEYEN ALANLAR: `dupOf` (aynı taşınmaz numaralı başka ilan; üyeye giderse numara doğrulama aracına dönüşür), `adminRemoved`, `bannedHold`, `reported` (`pub()` ve `withoutMod()`).
- ASKIYA ALMA: askıya alınan üyenin yayındaki ilanları `pending` + `bannedHold` olur (silinmez); askı kalkınca EİDS onayı geçerliyse `publishIfEligible` ile geri döner.
- SAYI SINIRLARI (`config.limits.ranges`, `checkListing`): fiyat, m², bina yaşı, km, aidat, model yılı oluşturmada ve düzenlemede (üye + yönetici) denetlenir; başlık/mahalle/marka/modeldeki
  satır sonları tek boşluğa iner. Üye düzenlemesi saatlik `editsPerHour` ile sınırlıdır. Tavan değerleri tahmindir, `config.limits`'ten değişir.
- ZİYARETÇİ SAYACI (`visitor-server.js`): uydurma 1000 tabanı kaldırıldı (tek seferlik düzeltme `base0`); "Bugün" Türkiye gününe göre sıfırlanır.
- İHALE: ilanı yayından çıkan ihale teklif almaz (409, `listingLive:false`); kiralık ilan ihaleye çıkarılamaz.

## 24 Ara 2026 — Hesabım ve ilan sayfası arayüzü
- İLANLARIM satırında görünen eylemler: TEK birincil eylem + Gör/Önizle + Düzenle; kalanlar (Paylaş, QR kod, Vitrine çıkar, İhaleye çıkar / ihaleyi yönet, Sil) "Diğer" altındadır.
  Açık ihalesi olan ilanda "İhaleye çıkar" yerine ihaleye giden bağlantı çıkar. Mağaza bağlantısı / QR düğmeleri yalnız yayında ilanı olan üyede; hepsi sıfır olan sayaç kutusu gizlenir.
- ARAMALARIM telefonda kart olarak dizilir (tablo yana taşıyordu). Okunmamış mesaj rozeti konuşma okununca menüde de güncellenir.
- İLAN SAYFASI (telefon): mesaj formuna odaklanınca sabit iletişim çubuğu gizlenir, gönderim sonucu görünür alana kaydırılır; satıcı kartındaki yinelenen ara/WhatsApp/mesaj düğmeleri,
  yan paylaş grubu ve Yazdır gizlenir (aynı işlevler çubukta ve "Paylaş" penceresindedir). Üye olmayanın telefonu gönderilmeden önce denetlenir.
- MESAJ FORMU METNİ sözü olmayan vaat içermez: "Mesajınız ilan sahibine iletilir; site yöneticisi de görebilir. Yanıt verip vermemek ilan sahibine bağlıdır."
- SUNUCU BAŞLIĞI KORUNUR: sunucu sayfayı bastıysa (`hasServerLd` / `hasServerContent`) istemci `<title>`, açıklama ve og etiketlerine DOKUNMAZ (ilan başlığından fiyat düşüyor, kapalı
  "AI değerleme" sözü ekleniyordu).

## 24 Ara 2026 — ilan silme nedeni ve arsa birim fiyatı
- İLAN SİLME NEDENİ (`config.removal`): üye YAYINDAKİ ilanını silerken tek soru sorulur (bu sitede sattım / başka yoldan sattım / vazgeçtim; `EMLAK.ui.choose`). Yayında olmayan ilanda eski onay
  penceresi açılır. Sunucu (`/api/my/action remove`, `value` = neden kimliği) yalnız günlük toplamı artırır: `buyume.js removal()` → `kaynak.json` `kaldirma:<id>`; neden ilana, üyeye ya da günlüğe
  YAZILMAZ, tanımsız değer sayılmaz. Okuma: Yönetim › Kaynaklar (üçüncü tablo) ve `GUNLUK-OZET` `ilanKaldirma`. Amaç: "İlan AI üzerinden satıldı" sayısını GERÇEK veriden bilmek; bu sayı sitede
  ancak gerçek toplam olarak ve kaynağı söylenerek kullanılabilir (uydurma yok). Neden kimlikleri yayınlandı, değiştirme.
- ARSA BİRİM FİYATI: satılık arsa / tarla / bağ-bahçe ilanında kartta ve öne çıkan bilgilerde "m² fiyatı" = ilanın kendi fiyatı ÷ yüz ölçümü (`app.js unitPrice` = `server.js unitPrice`).
  Piyasa verisi DEĞİLDİR (`config.marketData` kapalı kalır); konutta, kiralıkta ve araçta gösterilmez.
