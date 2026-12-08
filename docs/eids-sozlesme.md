# EİDS canlıya hazırlık — modül ve API sözleşmesi (8 Ara 2026)

> Bu belge paralel çalışan iş kollarının ORTAK sözleşmesidir. Sunucu (server.js, eids/service.js,
> eids/client.js, assets/config.js) ana oturumdadır; diğer kollar yalnız kendi dosyalarına yazar.

## Değişmez kurallar
- Canlı EİDS adreslerine (`eids.ticaret.gov.tr`, `ws.gtb.gov.tr`) testte/denemede İSTEK ATILMAZ. Testler yerel saplama (stub) HTTP sunucusu kullanır.
- Şifre/anahtar yalnız ENV'den okunur; koda, loga, teste, repoya yazılmaz. Authorization başlığı, parola, tam VKN, tam istek gövdesi, yetkiKodu, OTP kodu LOGLANMAZ ve hata/sonuç nesnelerine girmez.
- T.C. kimlik no ve GetKullaniciKodu yanıtındaki ad/soyad SAKLANMAZ, döndürülmez.
- Hiçbir veri silinmez. Rakam, tarih sözü, mevzuat iddiası uydurulmaz.
- Emoji YOK: ikon `EMLAK.icon("ad")` (config.js `EMLAK.ICONS`). Renk yalnız CSS değişkeni (`var(--primary)` vb.), sabit hex yazılmaz. Yeşil (`--verified`) yalnız EİDS rozeti/başarı.
- `npm run build`, `git add/commit/push` ÇALIŞTIRMA; ana oturum yapar. Kendi dosyaların dışına yazma.
- Stil: bağımlılıksız Node (>=18), CommonJS, mevcut `eids/client.js` ve `tests/eids.test.js` üslubu (Türkçe yorum, `t(name, fn)` test koşucusu, `assert`).

## Paylaşılan yardımcılar (`eids/client.js`, hazır)
`requestJson(url, {method, auth, body, timeoutMs})` → `{httpStatus, body}` | `{networkError: "TIMEOUT"|"RESET"|"UNREACHABLE"}` ·
`basicAuth(user, pass)` · `envAuth(env)` → `{username, password}` (EIDS_API_USER / EIDS_API_PASS) · `extractCodes(errors)` ·
`EidsInputError` · `UUID` · `resolvePublishUntil` · sonuç biçimi `classify()` ile aynı:
`{ outcome, code, httpStatus, errCodes, data, retry: "none"|"backoff"|"uncertain", alarm, notifyUser, userMessage }`,
outcome ∈ `OK | REJECTED | REAUTH | FIELD_ERROR | ADMIN_ALARM | TRANSIENT | UNCERTAIN | UNKNOWN`.

## ENV
`EIDS_MODE` (mock|live, varsayılan mock) · `EIDS_FIRMA_KODU` · `EIDS_API_USER` · `EIDS_API_PASS` · `EIDS_GSM_FORMAT` (10|11|12 → 5XXXXXXXXX / 05XXXXXXXXX / 905XXXXXXXXX; varsayılan 10) ·
`SMS_API_USER` · `SMS_API_PASS` · `SMS_SENDER` · isteğe bağlı adres geçersiz kılma: `EIDS_API_URL` (taşınmaz), `EIDS_ARAC_URL`, `EIDS_KULLANICI_URL`, `EIDS_HEALTH_URL`, `EIDS_OTURUM_URL`.
Yalnız test: `SMS_TEST_ECHO=1` (mock sağlayıcıda kod API yanıtında `devCode` olarak döner).

## Kol A — `sms/index.js`, `eids/identity.js`, `tests/identity.test.js`
### sms/index.js
- `normalizePhone(raw)` → `"5XXXXXXXXX"` (10 hane) | null. (`0532…`, `+90532…`, `90532…`, boşluk/tire kabul.)
- `createSmsProvider(env)` → `{ mode: "mock"|"unconfigured", send(phone10, text) → Promise<{ok, error?}> , outbox? }`.
  Sağlayıcı henüz SEÇİLMEDİ: `SMS_API_USER/PASS/SENDER` üçü de varsa bile gerçek gönderim yok → şimdilik her zaman mock; arayüz, sonradan bir `LiveSmsProvider` eklenecek biçimde yazılır (tek yerde `// TODO sağlayıcı` ile). Mock `outbox` dizisine yazar (en çok 50), konsola KOD YAZMAZ.
- `createOtp({ provider, now = Date.now, secret, config })` → 
  - `request(uid, phone10)` → `{ok:true, cooldownSec}` | `{ok:false, error, retryAfterSec?}`
  - `verify(uid, phone10, code)` → `{ok:true}` | `{ok:false, error, left?}`
  - `peek(uid)` yalnız mock/test için son kodu vermez; test kodu `provider.outbox` metninden okur.
  Kurallar: 6 haneli rastgele kod (crypto), 5 dk geçerli, bellekte yalnız HMAC özeti (secret ile), en çok 5 yanlış deneme (sonra kod geçersiz), tekrar gönderim 60 sn bekleme, uid başına saatte en çok 5 gönderim, başarılı doğrulamada kayıt silinir, kod tek kullanımlık, başka telefon için istenen kod diğerinde geçmez. Hata metinleri Türkçe. SMS metni: `İlan AI doğrulama kodunuz: 123456` (marka adı parametre).
### eids/identity.js
- `buildLoginUrl({ firmaKodu, vergiNo, baseUrl })` → `https://eids.ticaret.gov.tr/oturum?firmaKodu=…` (+ `&vergiNo=` yalnız 10 haneli VKN varsa; URL-kodlu). firmaKodu UUID değilse `EidsInputError`.
- `formatGsm(phone10, fmt)` → fmt 10|11|12 (bilinmeyen → 10).
- `createStateStore({ now, ttlMs = 600000, max = 5000 })` → `issue(uid)` → 64 hex token (crypto) · `consume(token)` → `uid | null` (TEK kullanımlık, süresi dolan null, sabit zamanlı/eşleme ile; aynı uid için yeni issue eskisini geçersiz kılar) · `size()`.
- `MockIdentityClient` / `LiveIdentityClient` / `createIdentityClient(env)` (mock varsayılan; live = EIDS_MODE=live + EIDS_API_USER/PASS; eksikse `EidsInputError`).
  `getKullaniciKodu({ yetkiKodu, vergiNo, gsmNo })` → 
  `{ ok:true, kullaniciKodu }` | `{ ok:false, code, httpStatus, userMessage, retryable:false, alarm }`
  - İstek: `POST https://ws.gtb.gov.tr:8443/EidsApi/Kullanici/GetKullaniciKodu`, Basic Auth, JSON gövde `{ yetkiKodu, vergiNo: string|null (boş string ASLA), gsmNo }`. Zaman aşımı 30 sn (yetkiKodu 2 dk geçerli; OTOMATİK TEKRAR YOK).
  - Yanıt alanları İKİ adla okunur: `hataKodu`/`hataMesaji` VE `islemSonucKodu`/`islemSonucMesaji`. Başarı = HTTP 200 + `kullaniciKodu` UUID + hata kodu boş (ya da TB- ile başlamıyor).
  - Hata kodu `TB-0001…TB-0005` → `code` o kod; `userMessage` = config metni (parametre olarak verilen `messages` haritası; modül kendi içinde aşağıdaki BİREBİR metinleri varsayılan taşır) + sonunda ` (TB-000X)`.
    TB-0001 "Beklenmeyen bir hata oluştu!" · TB-0002 "Yetki kodu hatalı veya geçerlilik süresi dolmuş!" · TB-0003 "Belirtilen firmayı temsil yetkisi bulunmamaktadır!" · TB-0004 "Provizyon numarası oluşturulurken hata oluştu!" · TB-0005 "Vergi kimlik numarası ve TC kimlik numarası eşleşmemektedir."
  - 401/403 → `code:"HTTP-401|403"`, `alarm` dolu (kimlik/IP), kullanıcıya genel mesaj · 404 → alarm (uç nokta) · 5xx/ağ/zaman aşımı → `code:"HTTP-5xx"|"TIMEOUT"|"NETWORK"`, genel "tekrar deneyin" mesajı · tanınmayan → `code:"UNKNOWN"`, alarm.
  - Dönüşte `ad`/`soyad` ASLA yer almaz (test denetler).
  - Mock: `yetkiKodu` "TB0002…" gibi `TB000N` ile başlıyorsa o hata; "HTTP401"/"HTTP403"/"HTTP500"/"TIMEOUT" önekleri o durum; diğerleri başarı → `kullaniciKodu` = yetkiKodu'nun SHA-256'sından türetilen sabit UUID (v4 biçimli). `requests` dizisi (test için).
### tests/identity.test.js
Tüm yukarıdakiler + Live istemci yerel stub ile (başlık, gövde, iki alan adı, zaman aşımı, ad/soyad sızmaması, sonuç nesnesinde/yakalanan hatada parola-yetkiKodu yok). Çıkış kodu: başarısızsa 1. `node tests/identity.test.js`.

## Kol B — `eids/arac.js`, `tools/eids-migrate.js`, `tests/arac.test.js`
### eids/arac.js (Araç API V2.2)
- `normalizePlaka(raw)` → büyük harf, boşluksuz (`"07 abc 123"` → `"07ABC123"`), Türkçe harf I/İ düzeltmesi; geçersizse null. Kabul kalıbı `^\d{2}[A-Z]{1,3}\d{2,5}$`.
- `maskPlaka(p)` → `"07 ABC •••"` benzeri (il kodu + harfler açık, rakamlar gizli).
- `buildAracBody({ kullaniciKodu, vergiNo, plakaNo, ilanNo }, firmaKod)` → `{ firmaKod, kullaniciKodu, vergiNo: string|null, plakaNo, ilanNo }`; UUID/plaka/VKN (10 hane ya da null; boş string → null) doğrulaması, hata `EidsInputError`.
- `classifyArac(raw)` → ortak sonuç biçimi. Başarı = HTTP 200 + (gövdede ya da `body.data` içinde) `markaAdi` dolu; `data = { markaAdi, ticariAdi, modelYili (sayı|null), ilanSuresi }`.
  Hatalar (`errors` dizisinde ERR- ile BAŞLAYAN öğe; ayrıca tekil `hataKodu` alanı da okunur) — kullanıcı mesajı Türkçe ve KODU GÖSTERİR:
  - ERR-100 istek modeli/firma kodu hatası → `FIELD_ERROR`, notifyUser, alarm da dolu (firma kodu olabilir), tekrar yok
  - ERR-200 kullanıcı kodu hatalı → `REAUTH` (kullanıcı e-Devlet doğrulamasına geri gönderilir)
  - ERR-300 yetki bulunamadı → `REJECTED` ("Bu araç için ilan yetkiniz bulunamadı (ERR-300)…" + araç sahibinin e-Devlet'ten yetki vermesi gerektiği)
  - ERR-400 VKN uyuşmazlığı → `FIELD_ERROR` (hesaptaki vergi numarasını kontrol edin)
  - 401/403/404 → `ADMIN_ALARM`, `notifyUser:true`, genel kullanıcı mesajı, alarm · 500 → `TRANSIENT` retry "backoff" · 504 / ERR-TIMEOUT / ağ zaman aşımı → `UNCERTAIN` retry "uncertain" · diğer → `UNKNOWN` + alarm
- `MockAracClient` (plaka senaryoları: `07OK…` başarı varsayılan; `99ERR100`, `99ERR200`, `99ERR300`, `99ERR400`, `99HTTP401`, `99HTTP500X2` (iki kez 500 sonra başarı), `99TIMEOUT`; `requests` dizisi) / `LiveAracClient` (`POST https://ws.gtb.gov.tr:8443/EidsAracApi`, Basic Auth, zaman aşımı 300 sn) / `createAracClient(env)`; her ikisinde `check(input)` ve `mode`.
### tools/eids-migrate.js
`node tools/eids-migrate.js [--uygula] [--data=<DATA_DIR>]` — varsayılan DRY-RUN. `listings.json` içinde `status:"active"` olup `eidsCheck.state !== "ONAYLI"` olan ilanları listeler; `--uygula` ile önce `backups/listings-<zaman>.json` yedeği alır, sonra bu ilanları `status:"pending"` yapar ve `legacy: { wasActive: true, at }` + `eidsCheck: { state: "DOGRULAMA_GEREKLI", message: "İlanınızın yeniden yayınlanması için EİDS yetki doğrulaması gerekiyor." }` yazar. HİÇBİR ilan silinmez; ikinci çalıştırmada değişiklik 0. Çıktı: kaç ilan, kimlikler. Modül olarak da `run({dataDir, apply, now})` dışa aktarır (test için).
### tests/arac.test.js — hepsi, Live için yerel stub, geçiş betiği için geçici klasör.

## Kol C — ön yüz ve metinler (`assets/app.js`, `assets/style.css`, `hesap.html`, `ilan-ver.html`, `ilan.html`, `admin.html`, `eids.html`, `kvkk.html`, `cerez-politikasi.html`, `kullanim-kosullari.html`)
Sunucu uçları ana oturumda yazılıyor; aşağıdaki sözleşmeye göre kodla. `config.js`'e dokunma (ikon/metin gerekirse rapora yaz).
### Kullanıcı nesnesi (`/api/auth/me`, login/register/update yanıtlarında `user`)
Ek alanlar: `phoneVerified: bool` · `accountKind: "gercek"|"tuzel"` · `vknMasked: ""|"•••••••890"` · `eids: { verified: bool, at: ISO|null }`.
### Uçlar (hepsi `X-User-Token` ister; hata `{error}`)
- `POST /api/auth/update` ek alanlar: `accountKind`, `vergiNo` (tüzelde 10 hane zorunlu). Telefon değişirse `phoneVerified=false`, `eids.verified=false` olur.
- `POST /api/my/phone/otp` `{}` → `{ok:true, cooldownSec, devCode?}` | 400/429 `{error, retryAfterSec?}` (hesaptaki telefona gider)
- `POST /api/my/phone/verify` `{code}` → `{ok:true, user}` | 400 `{error, left?}`
- `POST /api/eids/start` `{}` → `{ok:true, url}` | 400 `{error, need: "phone"|"vkn"|"config"}`; başarıda tarayıcı `location.href = url`.
- Dönüş: sunucu `/hesabim?eids=ok` ya da `/hesabim?eids=hata&kod=TB-0002` (ya da `kod=OTURUM|GENEL|HTTP-401…`) adresine yönlendirir; `/hesabim` → `hesap.html` (sorgu korunur). hesap.html: `eids=ok` → başarı kutusu; `eids=hata` → `EMLAK.config.eids.identityErrors[kod]` metni (yoksa `identityGeneric`) + kod parantez içinde + "Tekrar dene" düğmesi (`/api/eids/start`). `kod=OTURUM` → "Oturum bulunamadı ya da süresi doldu; giriş yapıp yeniden deneyin."
- `GET /api/my/listings` ilanlarında: `eidsCheck: { state, message, publishUntil, checkedAt }` (state ∈ `EIDS_BEKLIYOR | ONAYLI | REDDEDILDI | KULLANICI_KODU_GEREKLI | HATALI_ALAN | SURESI_DOLDU | YETKI_DUSTU | DOGRULAMA_GEREKLI`) ve `eidsLock: string[]` (kilitli alanlar: `"city","district","locality","details.adaNo","details.parselNo"` ya da `"brand","model","year"`).
- `POST /api/my/action` yeni eylem `{id, action:"eids-submit"}` → `{ok:true, state}` | 400 `{error, need?}` — hem "yeniden dene" hem "ilanı yenile" budur.
- `POST /api/listings` yanıtı: `{id, status, eids: { state } | null, publishEnabled}`.
- Herkese açık ilan (`/api/listings`, ilan detayı): `eidsVerified: true` ve `publishUntil` (yalnız yayındaki ilanda). `details.plaka` maskeli gelir.
### hesap.html (Hesap Bilgileri) — "Doğrulamalar" kutusu
1) Telefon: numara + durum; doğrulanmamışsa "Kod gönder" → 6 haneli giriş + "Doğrula" (bekleme sayacı, `devCode` gelirse küçük notla göster). 2) Hesap türü (Gerçek kişi / Tüzel kişi) + tüzelde VKN alanı. 3) "e-Devlet ile doğrula" düğmesi: telefon doğrulanmadan (ve tüzelde VKN girilmeden) `disabled` + nedenini söyleyen not; doğrulanmışsa yeşil "EİDS kimlik doğrulaması yapıldı · <tarih>" + "Yeniden doğrula".
İlanlarım tablosu: EİDS durum etiketi (`eidsCheck.state` → Türkçe: "EİDS doğrulaması bekleniyor", "Yayında (bitiş: tarih)", "Reddedildi", "e-Devlet doğrulaması gerekli", "Bilgileri düzeltin", "Süresi doldu", "Yetki düştü", "Yeniden doğrulama gerekli") + `message`; duruma göre düğme: "e-Devlet ile doğrula" (KULLANICI_KODU_GEREKLI) / "Yeniden dene" (HATALI_ALAN, DOGRULAMA_GEREKLI, REDDEDILDI) / "İlanı yenile" (SURESI_DOLDU ya da bitişe `config.eids.renewBeforeDays` gün kala) → `eids-submit`. Eski "EİDS izni yenile" (prompt'lu elle belge akışı) düğmesi KALDIRILIR.
Düzenleme penceresi (`openListingEditor`): `l.eidsLock` içindeki alanlar `disabled` + "EİDS'den doğrulandı, değiştirilemez" notu.
### ilan-ver.html
- Elle belge kutusu (`#eidsBox`, `#pEidsOk`, `#pEidsExp`, `#pEidsDoc`) ve doğrulaması KALDIRILIR (yeni ilanda istenmez). Yerine emlak ve araç ilanında bilgi notu: "İlanınız, e-Devlet (EİDS) yetki doğrulaması olumlu sonuçlandığında yayınlanır. Konum (il, ilçe, mahalle, ada, parsel) / araç (marka, model, yıl) bilgileri EİDS'den gelen bilgiyle güncellenir ve değiştirilemez."
- Kullanıcı `eids.verified` değilse formun üstünde uyarı + Hesabım bağlantısı (ilan yine taslak olarak kaydedilebilir).
- Gönderim sonrası ekranı (`#ivDone`) `r.eids.state`'e göre: bekleniyor / e-Devlet doğrulaması gerekli / (kilit kapalıysa mevcut "taslak" metni). "Diğer" segmentinde: "Bu kategoride ilan yayını şimdilik kapalıdır; ilanınız taslak olarak kaydedilir."
### ilan.html (detay) — `l.eidsVerified` ise fiyat kutusunda yeşil rozet: `EMLAK.icon("shield")` + "EİDS'den yetki doğrulaması yapıldı" (sınıf `.eids-badge`, renk `var(--verified)`); liste kartlarında küçük kalkan ikonu (title aynı metin).
### admin.html + app.js admin
- İlanlar tablosu: "Yayınla" (approve) düğmesi ve kilit notları KALDIRILIR; yerine EİDS durum etiketi. Alt bilgi: "İlanlar yalnız EİDS olumlu yanıtıyla yayına girer; yönetici dahil kimse elle yayına alamaz. Yayından kaldırma, şikayet ve 'yetki düştü' işlemleri sizdedir."
- "EİDS" sekmesi üstüne **EİDS durumu** kartı (mevcut liste/denetim kaydı altında kalır):
  - `GET /api/admin/eids/status` → mevcut alanlar + `publishEnabled`, `gsmFormat`, `configured: { firmaKod, apiAuth, sms }`, `modes: { tasinmaz, arac, kimlik, sms }`
  - "Health" düğmesi → `POST /api/admin/eids/health` → `{ mode, ok, httpStatus, ms, note }`
  - "Bağlantı testi" → `POST /api/admin/eids/conntest` → `{ mode, result: "ok"|"auth"|"ip"|"other", label, httpStatus, code }` (label sunucudan: "Bağlantı tamam" / "Şifre hatalı" / "IP yetkisi yok" / …); mock modda "MOCK — canlıya istek atılmadı" notu gösterilir.
  - "Çıkış IP'si" → `GET /api/admin/eids/egress-ip` → `{ ip }` | `{ error }`
  - **Yetki düştü**: arama kutusu (ilan no / taşınmaz no / plaka) → `GET /api/admin/eids/find?q=` → `{ listings: [{ id, title, status, segment, tasinmazNo, plaka, eidsState, owner }] }`; satırda "Yetki düştü" → onay penceresi → `POST /api/admin/eids/revoke` `{id, note}` → `{ok}`.
### Metinler
- `cerez-politikasi.html`: site artık TEK bir zorunlu çerez kullanır: `eids_state` (e-Devlet yönlendirmesinden dönüşte oturumu eşleştirmek için; 10 dk; HttpOnly, Secure, SameSite=Lax; izleme/analitik değil). Başka çerez yok.
- `kvkk.html`: yeni işlenen veriler — doğrulanmış telefon (SMS ile tek kullanımlık kod; kod saklanmaz), SMS hizmet sağlayıcısına numara aktarımı (sağlayıcı seçildiğinde adı yazılacak — AD UYDURMA), EİDS kullanıcı kodu ve doğrulama zamanı, tüzel kişilerde VKN, taşınmaz no / plaka ile Ticaret Bakanlığı EİDS'e yapılan yetki sorgusu (aktarılanlar: firma kodu, kullanıcı kodu, VKN, taşınmaz no/plaka, ilan no, GSM no), EİDS denetim kaydı (zaman, sonuç kodu, maskeli kullanıcı kodu, taşınmaz no/plaka, ilan no), site içi bildirimler. T.C. kimlik no ve e-Devlet'ten dönen ad/soyad SAKLANMAZ. Saklama süresi bilinmiyorsa uydurma ("hesap silinene kadar" gibi koddaki davranışı yaz). "Son güncelleme" tarihini 8 Aralık 2026 yap (üç yasal sayfada). Metinler taslaktır notu kalsın.
- `eids.html` rehberi: yeni akışa göre güncelle (telefon doğrula → e-Devlet ile doğrula → ilan ver → otomatik yetki sorgusu → yayın; emlak ofisi/malik yetkilendirme adımı ERR-004 açıklaması olarak kalır; elle belge yükleme anlatımı kaldırılır). Tarih sözü yok.
