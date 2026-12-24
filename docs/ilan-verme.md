# İlan verme: kategori sihirbazı, türe özel alanlar, fotoğraf kotası, AI İlan Stüdyosu

> CLAUDE.md'den `@docs/ilan-verme.md` ile içe aktarılır.

## İLAN VERME AKIŞI: ÖNCE KATEGORİ, SONRA FORM (`ilan-ver.html`)
AÇILIŞ (23 Ara 2026, işletme kararı: "fazla karmaşa olmasın"): `#ivStart` tek soru sorar, "Ne ilanı vereceksiniz?" → Emlak · Araç · Ürün ve diğer. Kartların adı, alt yazısı, sırası ve
stüdyo metni/örneği YALNIZ `config.studio.start`'tadır (ad değişecekse orası). Seçim (`startSeg`) stüdyoyu, örnek metni ve kategori adımını o türe kurar; metinden başka tür çıkarsa seçim esastır
(`keepSeg`). `?tur=emlak|arac|urun` kartı atlar. Yayın yolculuğu kartı (`#yolWrap`) seçim/stüdyonun ALTINDADIR, kapalı başlar ve hesabı hazır üyede hiç görünmez. Açılışa yeni kutu EKLEME.
Form 30+ alan taşıyabildiği için tek ekranda gösterilmez:
1. **Adım 1 — `#catWizard`**: sahibinden tarzı kayan sütunlar
   (İlan Türü → Kategori/grup → Tür → Satılık/Kiralık) + "Devam" kartı.
   `sayfa-ilan-ver.js` içindeki `katalogSihirbazi()` IIFE'si çizer; seçim yolu `#wzCrumb`
   içinde kırıntı olarak yazılır. Sırası gelmemiş sütun dar ekranda gizlenir
   (`.pick-col--bos`).
2. **Adım 2 — `#ilanVerForm`**: seçim `#pSeg`/`#pKind`/`#pCat` alanlarına
   yazılır, bu üç seçici GİZLENİR (kırıntı şeridinde `#formCrumbText` +
   "Değiştir" düğmesi vardır) ve yalnız o türe ait alanlar görünür.
Üyelik kapısı açıkken sihirbaz da gizlenir. Form mantığı (collect/validate/AI)
DEĞİŞMEDİ — sihirbaz yalnızca aynı seçicileri doldurur.
## TÜRE ÖZEL İLAN ALANLARI (`config.fieldDefs` + grup `fields`)
Arsada ada/parsel/pafta/imar/KAKS/gabari, konutta kat/ısıtma/aidat/kullanım
durumu, araçta renk/kasa/motor/hasar kaydı sorulur. Tanım TEK YERDE:
`config.fieldDefs` (label + type: select|text|number|bool) ve hangi türün hangi
alanları sorduğu `config.segments` içindeki grup `fields` dizisi.
- Form (`ilan-ver.html` `#kindFields`) ve düzenleme penceresi (`#eKindFields`)
  bunları `renderKindFields()` ile çizer, `collectKindFields()` ile toplar.
  Boş bırakılan alan YAZILMAZ; bool alanlar "Var/Yok" açılır listesidir.
- İlanda `details` nesnesinde saklanır. `data.js normalizeDetails()` bir GÜVEN
  SINIRIDIR: tanımsız anahtar, seçenek dışı değer, aşırı uzun metin ATILIR.
- Künye hem istemcide hem sunucuda `details`i etiketiyle listeler.
- Köprüler: `katNo` → değerlemedeki `floorPos` (`floorPosOf()`), `binaKat` →
  `totalFloors`, `banyoSayisi` → `bath`, `isitma` → `heating`. Yeni bir alan
  değerlemeyi etkileyecekse köprüyü de ekle.
- Arsa/arazide oda ve bina yaşı alanları GİZLENİR, m² etiketi "Yüz Ölçümü" olur.
- `hint` ve `placeholder` isteğe bağlıdır: ipucu alanın altında `.kf-hint`
  olarak çıkar (ör. Taşınmaz (Tapu) Numarası → "Tapunuzun üzerinde ya da
  e-Devlet › Tapu Bilgilerim ekranında yazar"). Kullanıcının nereden bulacağı
  belirsiz her alana ipucu yaz.
- `tasinmazNo` TÜM emlak gruplarında sorulur ve ZORUNLUDUR (5–12 rakam; EİDS `tasinmazId` olarak
  sorgulanır). Araçta `plaka` zorunludur (EİDS Araç API `plakaNo`). İkisi de herkese açık çıktıda
  MASKELİ (`pub()`). Emlakta "Taşınmaz maliki yabancı uyruklu mu?" (`yabanciUyruklu`) alanı da sorulur.
- Balkon/Eşyalı/Site İçi "Özellikler" kutucuklarındadır; `fieldDefs`'te TEKRAR
  ETME (bir dönem iki yerde birden vardı).
- DÜZELTİLEN HATA: `data.js num()` boş değeri 0'a çeviriyordu (`+null === 0`) —
  belirtilmemiş bina yaşı "Sıfır bina" olarak yayınlanıyor ve değerlemeye sıfır
  bina katsayısı uygulanıyordu. Artık boş → null.
## Fotoğraf yükleme + DEPOLAMA KOTASI (config.upload — TEK KAYNAK)
Adet/biçim/boyut kuralları `config.upload`'tadır (maxPhotos, accept, maxFileMB,
maxWidth, quality, targetKB, minQuality, preferWebp, maxStoredKB, `quota`);
`app.js` ve `server.js` AYNI değerleri okur.
- KÜÇÜLTME (istemci, `resizePhoto`): destekleniyorsa **WebP** üretilir
  (JPEG'e göre çok daha küçük); dosya `targetKB` altına inene kadar önce
  kalite `minQuality`'ye kadar düşürülür, sonra genişlik %20 azaltılır
  (en fazla 3 tur, 900px'in altına inilmez). 4 MP'lik bir fotoğraf ~300 KB olur.
- KÜÇÜK GÖRSEL (19 Ara 2026; kart/liste/Hesabım/mağaza/favori/benzer ilan/ana sayfa akışı): tarayıcı yükleme anında `resizePhoto` ile aynı tuvalden ikinci,
  küçük kopya üretir (`config.upload.thumb`: 480 px, ~35 KB hedef; fotoğrafla AYNI biçim) ve `D.thumbs`'a (yalnız sayfa belleği) koyar; `D.submit` ve ilan düzenleme
  penceresi bunu isteğe `thumbs` dizisi olarak (`photos` ile aynı sıra, kayıtlı fotoğraf için `null`) ekler. Sunucu `u/<ad>.<ux>` yanına `u/<ad>.t.<ux>` yazar:
  YOL FOTOĞRAFTAN TÜRETİLİR (`EMLAK.thumbOf` = server `thumbNameOf`), ilan verisinde ayrıca tutulmaz. Doğrulama fotoğraftan sıkı: aynı tür, `maxStoredKB` (120) altı,
  başlık baytları (RIFF…WEBP / JPEG / PNG), ilan-üye-site kotaları; uymayan küçük görsel SESSİZCE yazılmaz (ilan kaydedilir, kartlar özgün fotoğrafı gösterir). Küçük görsel
  boyut defterine ve kotalara girer, fotoğrafla birlikte silinir (`dropPhotos`), yetim süpürücüsü onu fotoğrafın eşi sayar. `.t.` adlı dosya FOTOĞRAF olarak gösterilemez
  (`persistPhotos` reddeder). ESKİ fotoğrafların küçüğü yoktur: `/u/<ad>.t.<ux>` yoksa sunucu özgün fotoğrafı verir (kırık görsel olmaz).
  Detay galerisinin ana görseli, OG görseli, site haritası, JSON-LD ve bot gövdesi TAM fotoğrafı kullanır; detaydaki şerit önizlemeleri küçük görseldir.
  Yeni kart/liste türü eklersen `thumbHTML(l)` ya da `EMLAK.thumbOf` kullan; tam boy yalnız tek büyük görselde.
- FİLİGRAN (23 Ara 2026, işletme kararı): yeni yüklenen her fotoğrafın ve küçük görselinin ORTASINA çok silik "ilanai.info" yazısı basılır
  (`app.js stampPhoto`, ayarlar `config.upload.watermark`: metin, boy, saydamlık, renk). Tek nokta `resizePhoto`/`makeThumb`: tüm yeni fotoğraflar
  oradan geçer. Eski fotoğraflar DEĞİŞMEZ (sunucuda görsel işleme yok). AI analizine giden kopya (`studio.js thumbForAi`) filigransızdır.
  Renk fotoğrafa yakıldığı için temadan bağımsızdır (QR istisnası gibi). Kural metni (`photoRuleText`) üyeye bunu söyler. Test: ui "FİLİGRAN".
- KOTA ÜÇ KATMANDIR (`config.upload.quota`, hepsi SUNUCUDA zorlanır —
  istemci yalnızca erken uyarır): fotoğraf başına `maxStoredKB`, ilan başına
  `perListingMB`, üye başına (HESAP TÜRÜNE GÖRE: `perUserMB` bireysel 40 MB, `perUserMBByType` emlak_isletmesi/galeri 300 MB), site toplamı `totalGB` (4; Volume 5 GB).
  `userType` yalnız KAYITTA seçilir ve üye beyanıdır (doğrulanmaz; `/api/auth/update` değiştirmez, yönetici panelinde de değiştirme yoktur); işletme kotası bu yüzden
  kayıtta "emlak işletmesi/galeri" seçen herkese açıktır — doğrulama şeması kararı işletmeye aittir. Aşan fotoğraf
  YAZILMAZ; `photoWarning` ile sebebi kullanıcıya söylenir (ilanKota/uyeKota/depo).
- Depo defteri: `PHOTO_SIZES` (dosya→bayt) + `USAGE_BYTES` açılışta
  `scanUploads()` ile kurulur, her yazma/silmede güncellenir — her istekte disk
  taranmaz. `sweepOrphanPhotos()` açılışta hiçbir ilana bağlı olmayan (24 saatten
  eski) dosyaları siler. Üye kotası `userPhotoBytes(uid)` ile ilanlardan hesaplanır.
- İstek gövdesi sınırı `BODY_PHOTOS` = kota kadar (~8 MB) — sabit 16 MB değil.
- Panel: `/api/admin/listings` yanıtındaki `storage` alanı doluluk çubuğunu,
  eşik uyarısını (`warnPct`) ve en çok yer kaplayan üyeleri gösterir; üye kendi
  alanını `hesap.html` istatistiklerinde görür (`/api/my/listings` → `storage`).
- **CSP TUZAĞI (tekrar düşme):** sunucu `img-src 'self' data:` gönderir, bu
  yüzden `URL.createObjectURL()` (blob:) ile görsel ÇÖZÜLEMEZ. `decodeImage()`
  önce `createImageBitmap`, olmazsa FileReader → data: URL kullanır. Fotoğraf
  koduna blob: adres SOKMA (JSON yedeği indirmedeki blob: bağlantısı serbest).
- Atlanan hiçbir dosya SESSİZ kalmaz: istemci her dosya için neden yazar
  (HEIC/biçim/boyut/bozuk/adet), sunucu `photosDropped` + `photoWarning` döner
  ve konsola yazar. Yeni bir atlama yolu eklersen mesajını da ekle.
- Sunucu açılışta `UPLOAD_DIR`'e deneme dosyası yazar (`checkUploadDir`);
  yazamıyorsa `uploadsOk:false` döner ve panel kırmızı `#uploadWarn` gösterir.
- iPhone HEIC tarayıcıda açılmaz → kullanıcıya "En Uyumlu" ayarı önerilir.
## AI İLAN STÜDYOSU — karma bilgi → yayına hazır ilan (`ilan-ver.html`)
İlan verme sayfası STÜDYOYLA açılır (kategori sihirbazı "Formu kendim
dolduracağım" ile açılır). Kullanıcı metni karışık yapıştırır, fotoğrafları
sırasız bırakır (en çok `config.studio.maxInputPhotos`):
- `assets/studio.js` (`EMLAK.studio`, tarayıcıda): `analyzeText` serbest
  metinden tür/konum/mahalle/fiyat/m² (brüt-net, dönüm)/oda/yaş/kat/ısıtma/
  aidat/tapu/ada-parsel/imar/araç alanlarını çıkarır ve satıcı notlarını
  temizler (telefon, bağlantı, emoji, BÜYÜK HARF, "kaçırmayın" atılır; alanlara
  zaten giren cümle notlara GİRMEZ). `analyzePhoto` ışık/kontrast/netlik
  (Laplace)/çözünürlük/renk kayması ölçer, belge-ekran görüntüsü yakalar,
  dHash üretir. BELGE TESPİTİ (9 Ara 2026): eski kural (beyaz + soluk) e-Devlet tapu ekranını kaçırıyordu; artık ORTA bölgede
  (kenar bantları hariç) düz zemin oranı `flatC` + metin kenarı oranı `edgeC`, PNG ve telefon ekranı oranı da bakılır. Sentetik denemede
  tapu ekranı (açık/koyu, PNG/JPEG) yakalandı; boş beyaz oda, patlak gökyüzü, kenar bantlı ve PNG fotoğraf elenmedi. Eşikler gerçek
  fotoğraflarla ince ayar isteyebilir; belge sanılan kare kullanıcı tarafından yeniden dahil edilebilir. `pickPhotos` belgeyi ve benzer kareyi (`dupDistance`) ayıklar,
  en iyi `upload.maxPhotos` kareyi seçer, kapak + sahne sırası verir.
  `enhancePhoto` seviye + yarım beyaz dengesi + gama + canlılık + hafif
  keskinleştirme yapar (DOĞAL kalsın; abartılı HDR güveni düşürür).
  `title`/`description` bölümlü metin üretir (ÖNE ÇIKANLAR · SATICININ NOTLARI),
  `readiness` 0-100 hazırlık puanı + eksik listesi verir.
- KONUM TUZAĞI: il/ilçe SÖZCÜK SINIRIYLA aranır — "pazarlık" Pazar (Rize)
  sanılıyordu. `ai.js parseQuery` de aynı düzeltmeyi aldı.
- `ai-studio.js` (sunucu): `ANTHROPIC_API_KEY` varsa `POST /api/ai/studio`
  fotoğrafları Claude'a (`STUDIO_MODEL`, varsayılan claude-opus-5-5,
  yapılandırılmış JSON çıktı) GÖRDÜRÜR: oda etiketi, alt yazı, kalite, uygunluk,
  kapak, açıklama. Anahtar yoksa `/api/ai/status` → `vision:false`, site
  tarayıcı analiziyle çalışır. Uç üyelik ister + saatlik sınır (`aiPerHour`).
  MODEL (23 Ara 2026, işletme kararı): Opus 5.5 kalır. Opus 5.6 ve Fable "Covered Model"dir (sağlayıcı girdiyi en az 30 gün saklar); onlara geçilirse kvkk.html
  madde 4 yanlış olur. KİŞİSEL VERİ göndermeden ÖNCE ayıklanır (test `tests/studio.test.js`): `maskFor()`/`safeHints()` telefon, e-posta, IBAN, bağlantı,
  plaka, taşınmaz no ve 9+ haneyi maskeler (taşınmaz no ve plaka tarayıcının kendi çözümlemesinden forma gelir); belge/ekran görüntüsü sanılan kare
  (`analysis.doc`) gönderilmez. Kullanıcıya yalnız düğmenin altında tek cümle (`config.studio.aiNote`). `schema_enforcement_failed` yanıtı KULLANILMAZ.
  GÜVEN SINIRI: modelin her değeri config'e göre doğrulanır (`validate()`):
  tanımsız tür/ilçe/özellik/fieldDefs seçeneği ATILIR, açıklamadan telefon ve
  bağlantı silinir. Fotoğraflar diske yazılmaz. Model tapu/kimlik görürse
  `include:false` + uyarı döner.
- Sonuç ekranında kullanıcı fotoğrafları dahil eder/çıkarır, sıralar, kapak
  seçer, "Önce/Sonra" ile düzeltmeyi karşılaştırır; "Forma Aktar" kategoriyi
  biliyorsa `wizardApi.goForm()` ile formu açar, bilmiyorsa sihirbazı açar ve
  seçim bitince `applyStudio()` formu doldurur. YAYIN yine formdan, kullanıcının
  son kontrolüyle olur — stüdyo hiçbir şeyi kendiliğinden yayınlamaz.
- ARAÇ MARKA / MODEL (23 Ara 2026): `config.vehicles.catalog` (auto | moto | ticari; 166 marka, fiyatsız) + `catalogOf` (tür → liste). Yalnız `data.js` okur:
  `D.brands`, `brandsOf(kind)`, `modelsOf(brand, kind)` HER ZAMAN alfabetik; `canonBrand` ("MERCEDES-BENZ" → Mercedes; EİDS'ten gelen marka da buradan geçer),
  `sameBrand`, `modelMatch` (filtre "Corolla" → "Corolla 1.6 Vision"). Formda marka = alfabetik liste + "Diğer (listede yok)" + `#pBrandOther`; model = serbest metin +
  öneri listesi. `vehicles.brands` yalnız (kapalı) değerleme fiyatlarıdır, listelerde KULLANMA. `ai.js parseQuery` markayı SÖZCÜK SINIRIYLA arar ("208 m2 villa" Peugeot
  değildir); günlük dilde anlamı olan markalar `ambiguous`ta. `syncKindFields` taşınmaz alanlarını yalnız `seg === "emlak"` iken açar (araçta "Oda Sayısı" çıkıyordu).
- PLAKA: yazıdan (`analyzeText`) ya da fotoğraftan (`ai-studio.js`; yalnız net okunan, `normalizePlaka` kalıbına uyan) `details.plaka` alanına geçer; satıcının yazdığı
  esastır, fotoğraftan gelince "ruhsatla karşılaştırın" uyarısı çıkar. Başlık, açıklama ve notlardan SİLİNİR (herkese açık çıktıda maskeli).
- TEK EKRAN (23 Ara 2026, işletme kararı: "kullanıcıya basit gelmeli"): bir metin kutusu + fotoğraflar + tek düğme "İlanımı hazırla" (`#stRun`). Soru-cevap
  sohbeti, sekmeler ve sesli soru KALDIRILDI; geri ekleme. Sonuçta önce başlık, açıklama, fiyat ve fotoğraflar görünür; hazırlık puanı ve
  çıkarılan bilgiler kapalı `details.st-more` içindedir.
- FİYAT ÖNERİSİ (`studio.js priceHint`, `config.studio.priceHint`): satıcı fiyat yazmadıysa ve sitede YAYINDA aynı ilçe + tür + satılık/kiralık en az `min` (3)
  benzer ilan varsa ortanca ₺/m² × m² gösterilir, kaynağı ve ilan sayısı yazılır; yetmezse HİÇBİR ŞEY gösterilmez. Modelden ya da `config.market`'ten fiyat alma.
- SES: `#stMic` "Konuşarak yaz" konuşmayı metin kutusuna ekler (Web Speech API, tr-TR); destek yoksa düğme gizlenir.
  Konuşma sayıları `normalizeSpeech()` ile rakama döner ("dört milyon yedi yüz elli bin" → 4750000, "üç artı bir" → 3+1, "5 milyon altı" sayı DEĞİLDİR).
- KAMERA: `#stCam` = `accept="image/*" capture="environment"` → telefonda
  arka kamera doğrudan açılır, her çekim bir fotoğraf ekler. Galeri `#stPhotos`. Dokunmatikte ikisi yan yana EŞ düğmedir (`.st-pick`: Fotoğraf Çek · Fotoğraf Ekle), sürükle-bırak alanı yalnız farede görünür.
  ≤760 px'te tanıtım metinleri ve AI Asistan FAB'ı gizlenir (ekrana sığsın).
- Form fotoğraf önizlemesi `.photo-order`: ilk kare kapaktır, ◀ ▶ ★ ile sıralanır.
- Açıklamalar `.desc-text` (`white-space: pre-line`) ile basılır; madde ve
  satır sonları detay sayfasında korunur.

## İlan kuralları (31 Eki 2026; yayın kısmı 8 Ara 2026 EİDS kuralıyla değişti)
- YAYIN DALI: GitHub'ın varsayılan dalı `claude/ai-real-estate-platform-89ai1h`'dır ve Railway oradan
  yayın yapar; özellik dalları birleştirilmeden canlıya çıkmaz (canlı site bu yüzden eski tasarımı gösteriyordu).
- TAŞINMAZ NUMARASI ZORUNLU (sahibinden kuralı): emlak ilanında `details.tasinmazNo` olmadan ilan
  kabul edilmez (yönetici hariç). Tek kural `config.fieldDefs.tasinmazNo.required` + `digits [5,12]`;
  istemci `validate()`, sunucu `needsTapuNo()` ve stüdyonun `readiness` denetimi aynı
  alanı okur. Yalnız RAKAM saklanır (`D.cleanTapuNo`); noktalı yazım kabul edilir. HERKESE AÇIK
  yanıtlarda (`/api/listings`, `/api/seller`, ilan künyesi, SSR) TAM GÖSTERİLMEZ — `pub()` /
  `D.maskTapuNo` yalnız son 3 hane ("•••••719"); tam hâli sahibine (`/api/my/*`) ve yöneticiye döner.
  Açıklamaya/notlara SIZDIRMA (studio `cleanNotes`, `ai-studio.js` bunu siler).
  Yeni bir public çıktı eklersen `pub()`'dan geçir. Aynı üye + aynı numara + aynı kategori → 409;
  başka üye → ilan alınır, `dupOf` ile yönetici panelinde kırmızı uyarı.
  Taşınmazın yetki doğrulaması EİDS sorgusuyla yapılır (docs/eids.md); TKGM'ye erişim yok, tapu kaydı doğrulandı deme.
- ZORUNLU ALAN MEKANİZMASI: `fieldDefs[].required` → `D.requiredFields(kind)`; `section: "tapu"` alanlar
  formda "Tapu ve belgeler" bölümünde (`#tapuFields`), kalanlar `#kindFields`'ta çizilir. `default` (Takaslı =
  Hayır) yalnız yeni ilanda uygulanır. Enerji Kimlik Belgesi (`enerjiSinifi`) konut/iş yeri/bina için opsiyonel.
- İLAN VER AKIŞI: 4 adım (`#ivSteps`): Kategori (stüdyo/sihirbaz) → İlan Detayları (bölümlü form, `.fs`
  fieldset'leri) → Önizleme (`#ivPreview`, hazırlık denetimi) → Gönderildi (`#ivDone`: EİDS durumuna göre metin). `setStep(n)` yönetir;
  hata `showError()` ile ilgili alana odaklanır. "Öne çıkar" kutusu yalnız yöneticiye görünür.
- YOLCULUK KARTI VE YERİNDE DOĞRULAMA (18 Ara 2026): sayfa başında `#yolCard` = beş adımlı çizgi (CLAUDE.md "Yayın yolculuğu") + sıradaki adım
  (SMS kodu sayfadan ayrılmadan, `createOtp`; sonra "e-Devlet ile doğrula") + üç maddelik hazırlık listesi (`config.eids.prep`). Doğrulamadan da
  ilan doldurulup gönderilebilir; ilan kaydedilir, sorgu doğrulamadan sonra açılır. e-Devlet DÖNÜŞ YOLU SABİTTİR (`/eids/callback` → `/hesabim?eids=…`):
  gitmeden önce form `emlakai.ilanDraft`'a yazılır (fotoğraf saklanmaz; kullanıcı uyarılır), `sayfa-hesap.js` başarılı dönüşte bekleyen taslak varsa
  (`returnMinutes`) `ilan-ver.html?eids=ok`'a geçirir ve form geri yüklenir; hatalı dönüşte Bakanlık metni Hesabım'da gösterilir + "İlanınıza dönün".
  Form açıkken taslak kendiliğinden kaydedilir; sonraki girişte "Yarım kalan ilan" çubuğu (Devam et / Sil). İlan gönderilince taslak silinir.
- GÖNDERİLDİ EKRANI (`#ivDone`, `renderDone`): başlık duruma göre ("İlanınız gönderildi" / "…taslak olarak kaydedildi" / yalnız `active` ise
  "İlanınız yayında"), aile çipi, neden, çizgi ve sıradaki TEK eylem; sorgu sürerken `donePollSec` aralıklarıyla `GET /api/listing?id=&full=1` yoklanır.
  "Emlak Ofisi" ilanında ret/yetki bitimi durumunda "Malike gönderilecek iletiyi hazırla" çıkar. Telefonda bu ekranda düğmeler yapışkan DEĞİLDİR.
- YÖNETİCİ ŞİFRESİ repoda YOK: yalnız `ADMIN_PASS` env; tanımsızsa açılışta rastgele geçici şifre
  üretilip günlüğe yazılır. `config.admin`'e şifre YAZMA (repo açık olabilir; eski `emlak2026` bu yüzden kaldırıldı).
- KVKK/YASAL: `kvkk.html`, `kullanim-kosullari.html`, `cerez-politikasi.html` (taslak, hukukçu onayı gerekir).
  Site TEK zorunlu çerez kullanır (`eids_state`, e-Devlet dönüşü) → çerez bandı yok. Kayıtta onay zorunlu (`consent:true`,
  `LEGAL_VERSION` ile kayda geçer). Ziyaretçi sayacı ham IP SAKLAMAZ (tuzlu özet). Yeni veri toplarsan
  KVKK metnini de güncelle (özellikle yurt dışı aktarım: Railway, isteğe bağlı Anthropic).

## Fotoğraf yolu güvenliği (19 Ara 2026)
`persistPhotos()` istekte gelen `u/…` yolunu YALNIZ o ilanın mevcut fotoğrafıysa korur (`opts.keep`; yedekten yükleme `"all"`).
Yeni ilanda `u/…` yolu kabul edilmez. Eskiden başka ilanın fotoğraf yolunu yazan üye onu kendi ilanına bağlayıp ilanı silerek
dosyayı sildirebiliyordu (test: smoke "BAŞKASININ FOTOĞRAF YOLU"). Fotoğraf adedi `data.js` içinde de `config.upload.maxPhotos`'tan gelir.

## 24 Ara 2026 — arayüz denetimi düzeltmeleri (tests/ui.test.js · tests/studio.test.js)
- BÖLÜM ADLARI her yerde aynı: **Emlak · Araç · Ürün ve diğer** (`config.segments[].label`; ana sayfa sekmesinde kısa ad `short`). İç anahtarlar (`emlak`, `vasita`, `diger`) ve adresler DEĞİŞMEDİ.
- FORM HATASI ilgili alanın hemen ALTINDA da yazılır (`showError`; alan değişince kalkar). Sayı sınırları `config.limits.ranges`'ten okunur (sunucu aynı tabloyu zorlar);
  boş km `null` gider (0 yazılmaz). Araçta zorunlu alan döngüsü de çalışır: plaka `EMLAK.studio.normalizePlaka` ile denetlenir (stüdyoyla tek kural).
- AÇIKLAMA UYDURULMAZ: `ai.js describe()` yalnız satıcının girdiği alanlardan düz bir özet kurar (sıfat, iddia, "hemen arayın" yok); hiçbir şey girilmediyse "" döner.
  Stüdyoda "Ürün ve diğer": fiyata bakıp kiralık tahmini yapılmaz, başlık satıcının ilk cümlesinden gelir, emlak/araç kalıp cümlesi eklenmez.
- İŞLETME HESABI: emlak işletmesi / galeri üyesi yeni ilanda "İlanı Veren" = Emlak Ofisi olarak açılır (Yetki Belgesi No sorulsun). Kayıt formundaki "yayın başlayınca haber ver" kutusu
  KALDIRILDI (yayın açık, böyle bir ileti de gönderilmiyor); eski kayıtlardaki `launchNotify` alanı durur.
- GÖNDERİLDİ / İLANLARIM: telefonu doğrulanmamış üyede çip, neden ve eylem aynı adımı söyler (`config.eids.states.TELEFON_GEREKLI`; sunucu durumu değildir, `listingState` üretir).
  ERR-400 (vergi no) satırında eylem Hesap Bilgileri'ne gider (`accountCodes` / `accountAction`).
- ARAMA: `ai.js parseQuery(metin, ipucu)` sayfanın seçili bölümünü ipucu alır (araç sekmesindeki "2015 model üstü dizel" artık araç sorgusudur); hiçbir şey anlaşılmadıysa "anladı" notu çıkmaz.
  `ilanlar.html` süzgeçleri ve sayfa numarası adreste tutulur (geri / yenile durumu korur).

## 24 Ara 2026 — araçta boya / değişen parça ve ilan karşılaştırma
- BOYA / DEĞİŞEN PARÇA (`config.vehicleParts`: tür listesi `kinds`, durumlar, 13 parça): isteğe bağlı SATICI BEYANI. İlanda `parts: {<parça id>: <durum id>}`; `data.js normalizeParts` GÜVEN SINIRIDIR
  (tanımsız parça/durum ve uygun olmayan tür atılır; test `tests/guvenlik.test.js`). Form: `#partsWrap` içinde kapalı açılan blok (`app.js renderParts` / `collectParts`; düzenleme penceresinde `#eParts`);
  düzenlemede `parts` gönderilmezse beyan kalır, boş nesne kaldırır. İlan sayfası: `partsHTML(l)` ("Satıcı beyanı" çipiyle, ağırdan hafife gruplu) ve sunucu gövdesinde aynı liste; işaretlenmeyen parça için
  HİÇBİR ŞEY yazılmaz ("orijinal" varsayılmaz). `details`/`fieldDefs` içinde DEĞİLDİR: AI stüdyosu ve fotoğraf analizi bu alanı DOLDURMAZ (uydurma hasar bilgisi olmasın), künye tablosuna da girmez.
  Renk anlam taşımaz (kırmızı kuralı): durum adı yazıyla verilir. Yeni tür = `kinds`'e ekle; parça/durum kimlikleri kayıtlıdır, değiştirme.
- KARŞILAŞTIRMA (`favoriler.html#karsilastir`, `assets/sayfa-favoriler.js`): aynı bölümden (Emlak / Araç / Ürün) en çok 4 favori yan yana; iki bölümde de ikişer favori varsa bölüm düğmeleri çıkar.
  Satırlar yalnız ilanın kendi alanlarıdır (türe özel alanların birleşimi, araçta parça özeti `D.partsSummary`; taşınmaz no ve plaka YOK); hiçbir ilanda dolu olmayan satır çizilmez, farklı satır "≠" ile
  işaretlenir, "Yalnız farkları göster" süzer, "Çıkar" yalnız tablodan çıkarır (favori kalır). İlan sayfasındaki "Karşılaştır" (`#cmpTop`) ilanı favorilere ekler ve tabloya götürür; yeni depolama anahtarı YOK.
  Telefonda tablo sabit yerleşimlidir (`--cmp-n`), iki ilan ekrana sığar, kalanı kutunun içinde yana kayar. Yeni satır eklerken `config.marketData` kapalıyken piyasa verisi gösterme.

## 24 Ara 2026 — ilan sayfası masaüstünde üç sütun (işletme isteği: sahibinden alışkanlığı, her şey ilk ekranda)
- ≥ 1100 px: `.detail-layout.dl3` üç sütundur: **fotoğraflar** (`.dm-media`: ana görsel + 5'li küçük görsel ızgarası) · **fiyat + konum + EİDS rozeti + İlan Bilgileri tablosu** (`.sc-head` + `.spec-card`) ·
  **satıcı kartı** (`.sc-rest`: satıcı, telefon, WhatsApp, mesaj, favori, güvenlik, reklam, kredi). Başlık üstte tam genişlikte; Açıklama ve diğer kartlar altta tam genişlikte.
  CSS ızgarasıdır: `.detail-main` ve `.side-card` `display: contents` olur, 3. satır `1fr` (uzun sütunun fazlası oraya gider; fiyat ile tablo arasında boşluk açılmaz). Kurallar `style.css` sonundaki "MASAÜSTÜ" bloğunda.
- `dl3` sınıfını YALNIZ `sayfa-ilan.js` yazar; sunucunun bastığı sade gövde (botlar, veri alınamayan durum) eski tek sütun düzeninde kalır. 951–1099 px iki sütun (içerik + yan kart), 761–950 px de iki sütun
  (eskiden yan kart sayfanın sonuna düşüyordu), ≤ 760 px telefon düzeni DEĞİŞMEDİ (`.dm-media` ve `.sc-rest` orada `display: contents`; sıra CLAUDE.md "Telefon görünümü").
- Fiyatın altında konum satırı (`.sc-loc`: İl / İlçe / Mahalle) her genişlikte görünür.
  Yan karta yeni öğe eklersen `.sc-rest` içindeki bir `.sc-group`'a koy; fiyat bloğuna ait olan `.sc-head`'e.
