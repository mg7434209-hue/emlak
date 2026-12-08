# CLAUDE.md — İlan AI

> Repo kök dizinindedir; Claude Code her oturum başında otomatik okur.

## Proje
İlan AI: **yapay zekâ destekli, iki segmentli ilan platformu** — taşınmaz
(`segment: "emlak"`) + araç (`segment: "vasita"`), her ikisi satılık/kiralık.
Çok sayfalı statik site: saf HTML + CSS + Vanilla JS, Node statik sunucu
(`server.js`, Railway uyumlu; tek bağımlılık `@anthropic-ai/sdk` — yalnız AI
İlan Stüdyosu'nun görsel analizi için, anahtar yoksa hiç yüklenmez). AI özellikleri istemcide çalışır; sunucu
üyelik/ilan API'si ve SEO ön işlemesi yapar.
TASARIM: ana sayfa **GOOGLE SADELİĞİNDEDİR** (27 Eki 2026, kullanıcı kararı;
"premium keşif + portal" kurgusu bırakıldı). İlk ekran: büyük logo + tek
arama kutusu (yazı ya da 🎤 sesle) + segment sekmeleri + birkaç örnek +
"Ücretsiz ilan ver" / "Evim ne eder?". Altında YALNIZ iki bölüm: tek ilan
akışı (`#homeFeed`) ve kategori/bölge bağlantıları. Yeni vitrin bölümü
EKLEME — yeni sinyal (fırsat, fiyat düşüşü…) akışa rozetle girer.

Sayfalar (kök dizinde):
`index.html` (Google sadeliği: `.g-hero` arama — form `ilanlar.html?q=` ile
JS'siz de çalışır, `app.js pageIndex()` doğal dili filtreye çevirir; tek akış
`#homeFeed` = `home.js feedOf()`: günün önerisi → AI fırsat fiyatı → fiyatı
düşenler → en yeni, tekrarsız en çok 8 kart; sunucu `renderHomeHtml()` AYNI
sırayı botlar için basar; `#catGrid` + `#regionGrid` bağlantıları) · `ilanlar.html`
(segment seçicili filtreli liste; `?q=` doğal dil sorgusunu da ayrıştırır;
araçta marka/model/yıl/km/yakıt/vites filtreleri; sayfa başına 24 ilan +
`.pager` sayfalama — filtre/sıralama değişince 1. sayfaya döner) · `ilan.html?id=`
(detay: açıklama, değerleme bandı, trend (yalnız emlak), benzer ilanlar,
konut/taşıt kredisi, fiyat düştüyse `.price-drop` rozeti, sunucu varken
"Satıcıya Mesaj Gönder" formu; dinamik canonical + JSON-LD) · `ilan-ver.html`
(segment seçimli form; AI fiyat önerisi + AI başlık/açıklama yazarı + fotoğraf
yükleme + ⭐ öne çıkarma; sunucu varken ÜYELİK ister — giriş yoksa
`#ilanVerGate` üyelik kapısı gösterilir) ·
`giris.html` (üye girişi + ücretsiz kayıt; `?next=` ile geri dönüş, `?kayit=1`
kayıt sekmesini açar) · `hesap.html` (Hesabım: ilanlarım · mesajlarım · profil/şifre;
noindex + robots'ta engelli) ·
`degerleme.html` (AI değerleme: taşınmaz + araç, kredi) · `asistan.html` (EVA) ·
`rehber.html` (SSS/rehber, FAQPage JSON-LD — elle yazılır) ·
`bolge-fiyatlari.html` (ÜRETİLİR, elle düzenlenmez) · `favoriler.html` ·
`magaza.html?u=<uid>` (satıcı mağaza profili — ilanları, istatistikleri,
iletişimi; sunucuda ön işlenir, sitemap'te) ·
`404.html` · `admin.html` (yönetim paneli — menüde YOK, robots'ta engelli,
noindex; yalnızca sunucu API'si varken çalışır).
Nav menü SADE tutulur (5 öğe): Ana Sayfa · İlanlar · Değerleme · Favoriler ·
İlan Ver. Oturum bağlantısı ("Giriş Yap" / "👤 Ad") sayfalara ELLE eklenmez —
`app.js` `injectAuthLink()` her sayfada nav'a enjekte eder. İkincil sayfalar (Bölge Fiyatları · Rehber · AI Asistan) footer'daki
`.footer-links` bloğundadır; asistana ayrıca her sayfadaki FAB düğmesi götürür.
Nav/footer değişince TÜM sayfalarda + `build-seo.js` iskeletinde güncelle.

## KATEGORİ OMURGASI — SEO rotaları (server.js)
Uzantısız tek segmentli adresler kategori/lokasyon sayfasıdır:
`/manavgat-satilik-villa`, `/antalya-kiralik-daire`, `/satilik-arsa`, `/antalya`.
- `parseSeoSlug()` slug'ı şehir/ilçe/tür/kategori/segment parçalarına ayırır
  (sıra önemsiz, tanınmayan parça varsa SEO sayfası değildir → 404'e düşer).
- `seoSlugOf()` kanonik biçimi üretir (`ilce-kategori-tur`); farklı sıralı slug
  **301** ile kanoniğe yönlenir — tek adres kuralı.
- Sayfa metni VERİDEN üretilir (`seoPageTexts`): ilan sayısı, medyan fiyat,
  ortalama ₺/m², ilçe piyasa ortalaması, kira tahmini, şehir değer eğilimi →
  her sayfa özgün içerik. H1 ve giriş paragrafı ilanlar.html'e basılır.
- İstemci aynı filtreleri `<meta name="ea-filters">` üzerinden alır (CSP satır
  içi script'e izin vermez — başka yol arama).
- `seoRouteList()` yalnız İLANI OLAN kombinasyonları üretir (ince sayfa yok);
  sitemap'e ve sayfa altındaki "popüler kategoriler" iç bağlantı bloğuna girer.

## SEO / AEO — sunucu ön işlemesi (BOTLAR JS ÇALIŞTIRMAZ)
`server.js` iki sayfayı yayınlamadan önce DOLDURUR — arama motorları ve AI
tarayıcıları içeriği JS'siz görür; tarayıcıda `app.js` aynı alanları yeniden çizer:
- `/ilan.html?id=` → başlık/description/canonical/OG ilana göre yazılır,
  `#detailRoot` içine okunabilir tam içerik (h1, fiyat, foto, açıklama, künye)
  basılır, Product+RealEstateListing (araçta Car) ve BreadcrumbList JSON-LD
  `data-sld` ile eklenir. `app.js` `hasServerLd()` görünce AYNI şemayı tekrar
  enjekte etmez.
- `/ilanlar.html` → yayındaki ilanların statik kart listesi + ItemList JSON-LD +
  ilan sayısını içeren başlık/description.
- `/magaza.html?u=` → satıcı adı, tipi (ofis/bireysel), ilan kartları ve
  RealEstateAgent/Person JSON-LD basılır; `/api/seller?u=` herkese açık profil
  verir (e-posta ASLA dönmez).
- `/` (ana sayfa) → `renderHomeHtml()`: son eklenenler (`#latestTrack`),
  AI seçkisi (`#aiPicksGrid`), fırsatlar (`#dealGrid`), fiyatı düşenler
  (`#dropGrid`) ile portal blokları (`#statStrip`, `#catGrid`, `#regionGrid`)
  doldurulur + ItemList JSON-LD. AI blokları için `assets/ai.js` NODE'DA da
  yüklenir (priceBadge/rank sunucuda çalışır).
  DİKKAT: bu kapsayıcılar iskelet kutusu (`home-skeleton`) içerir; doldurma
  kalıbı TAM olarak onları eşleştirir — tembel `[\s\S]*?` ilk `</div>`'i
  yakalayıp markup'ı bozar (bir kez düştük).
- `/llms.txt` canlı yayındaki ilan listesini de ekler (AEO).
- `/sitemap.xml` ilan URL'lerine `image:image` girdileri ekler (görsel arama).

## AEO — YAPAY ZEKÂ MOTORLARINDA GÖRÜNÜRLÜK (ChatGPT, Perplexity, Gemini…)
Yanıt motorları JS çalıştırmaz, SORUYA DOĞRUDAN CEVAP veren ve SAYI içeren
metinleri alıntılar. Bu yüzden:
- **Kurum + WebSite şeması artık SUNUCUDA statik basılır** (`siteJsonLd()`),
  ve TÜM `.html` sayfaları `sendHtml()`'den geçer — eskiden yalnız `app.js`
  enjekte ediyordu, yani botlar hiç görmüyordu. Şema `RealEstateAgent` olup
  `areaServed` (config'teki şehirler) ve `knowsAbout` alanlarını taşır.
  İstemci `hasServerLd()` görünce aynısını TEKRAR EKLEMEZ.
- **Kategori/bölge sayfalarında veriden üretilen SSS** (`seoFaq()`): fiyat,
  m², kira getirisi, amortisman, en uygun ilan, ücret politikası. Metin hem
  sayfada görünür hem `FAQPage` JSON-LD olarak basılır — İKİSİ AYNI METİNDİR.
  Sayısal gerçekler `seoStats()` tek kaynağından gelir (giriş paragrafı da
  oradan beslenir; çelişki çıkmaz). Ayrıca `CollectionPage` + `dateModified`
  ile tazelik sinyali verilir.
- **`/llms-full.txt`** (sunucuda canlı, `llmsFullTxt()`; statik yedeği
  `build-seo.js` üretir): site tanıtımı, SSS cevapları, ilçe bazlı m² fiyat
  tablosu ve yayındaki TÜM ilanların künyesi — alıntılanmaya hazır düz metin.
- **`/veri/ilanlar.json`**: yayındaki ilanların makine okunur akışı (CORS açık,
  yalnız herkese açık alanlar). `llms.txt` ve `robots.txt` buna işaret eder.
- **robots.txt** AI tarayıcılarını tek tek karşılar (`AI_BOTS` listesi:
  GPTBot, OAI-SearchBot, ClaudeBot, PerplexityBot, Google-Extended, Applebot,
  Bingbot, DuckAssistBot, meta-externalagent, Amazonbot…). Bot engellenirse
  yanıtlarda kaynak gösterilemez — listeyi daraltma.
KURAL: Yeni bir sayı/iddia eklerken önce veriden hesapla; AEO metinleri
uydurma bilgi TAŞIMAZ (yanlış alıntı itibar kaybettirir).
Yeni bir sayfayı ön işlersen `sendHtml()` üzerinden gönder (CSP/HSTS başlıkları
orada).

## SEO / AEO — `build-seo.js`
`bolge-fiyatlari.html`, `sitemap.xml`, `robots.txt`, `llms.txt` bu betikle
`assets/config.js`'ten ÜRETİLİR (elle düzenleme; kaynak değişince
`npm run build` çalıştırıp çıktıyı da commit'le — `npm start` de önce build
çalıştırır). ALAN ADI TEK KAYNAKTAN: `config.seo.siteUrl` (şu an Railway adresi) değişince
`npm run build` TÜM statik sayfaların `canonical`, `og:url`, `og:image` ve elle
yazılmış JSON-LD `"item"` adreslerini yeniden yazar — HTML'lerde adres ELLE
düzeltilmez. JSON-LD:
Organization + WebSite(SearchAction) `app.js`'ten enjekte edilir; FAQPage
`rehber.html`'de statik; Dataset build ile üretilir. OG görseli:
`assets/img/og.png` (1200×630).

## TEK DOĞRU KAYNAK — `assets/config.js`
Marka, iletişim, şehir/ilçe m² piyasa fiyatları, araç marka/model taban
fiyatları ve amortisman eğrisi (`config.vehicles`), değerleme katsayıları,
kredi varsayılanları (konut + taşıt) YALNIZCA burada. Sayfalara/JS'e sayı
gömme; değişiklik = config.

### KATEGORİ AĞACI: 3 segment · 37 tür (`config.segments`)
Segmentler: **emlak** · **vasita** · **diger**. Her segment gruplara, gruplar
türlere ayrılır; `data.js` KINDS'ı bu ağaçtan üretir, form/filtre optgroup'ları
`D.groupsOf(segment)` ile çizilir. Yeni tür = yalnız config'e satır ekle.
- `fields`: emlak → m²/oda/yaş/özellikler · vasita → marka/model/yıl/km ·
  **diger → sade** (başlık, açıklama, fiyat, konum, fotoğraf).
- `valuation: false` olan türde (tüm "diger" türleri) AI DEĞERLEME YAPILMAZ:
  `estimate()` null döner, fiyat etiketi/AI analizi/kredi kutusu ve AI fiyat
  önerisi düğmesi gizlenir, `describe()` sade metin üretir. Ana sayfadaki AI
  vitrinleri (seçki, fırsatlar, günün önerisi) "diger" ilanlarını ALMAZ; son
  eklenenler ve kategori sayfalarında görünürler.
- ARSA/ARAZİ (`arsa`, `tarla`, `bagbahce` — ai.js `LAND_KINDS`, app.js `LAND`):
  oda/yaş/ısıtma sorulmaz; kira getirisi hesaplanmaz. Birim fiyat parsel
  büyüdükçe düşer (`config.valuation.landSize`: refArea 1000 m², decay 0.35) —
  yoksa 5 dönüm tarla, daire m² fiyatıyla çarpılıp saçma değer veriyordu.
- Kategori kartları listesi `app.js pageIndex()` ve `server.js renderHomeHtml`
  içinde AYNI dizidir — birini değiştirirsen diğerini de değiştir. "diger"
  türlerinde kart başlığına "Satılık/Kiralık" öneki YAZILMAZ.

### ÖNBELLEK TUZAĞI — YAYINDA BOZUK SAYFA (tekrar düşme)
HTML `no-cache` ile taze gelirken `assets/*.js|css` 24 saat önbellekteydi:
yeni dağıtımdan sonra ziyaretçi **yeni HTML + eski JS/CSS** alıyor ve sayfa
bozuk görünüyordu (kategori sihirbazı boş/stilsiz çıktı). İki katmanlı çözüm:
1. `server.js`: `.js/.css/.json/.txt` artık `Cache-Control: no-cache` + ETag
   ile servis edilir (değişmediyse 304, bedava). Görsel/font/medya uzun
   önbellekte kalır.
2. `build-seo.js` `stampAssets()`: tüm HTML'lerdeki `assets/*.js|css`
   bağlantılarına içerik özeti damgası eklenir (`app.js?v=b1f3cb66`). Dosya
   değişince damga değişir → tarayıcı yeniyi indirmek ZORUNDA kalır.
KURAL: JS/CSS değiştirdiysen `npm run build` çalıştırıp damgalı HTML'leri de
commit'le; yoksa kullanıcılar eski kodu görmeye devam eder.

### İLAN VERME AKIŞI: ÖNCE KATEGORİ, SONRA FORM (`ilan-ver.html`)
Form 30+ alan taşıyabildiği için tek ekranda gösterilmez:
1. **Adım 1 — `#catWizard`**: sahibinden tarzı kayan sütunlar
   (İlan Türü → Kategori/grup → Tür → Satılık/Kiralık) + "Devam" kartı.
   `app.js` içindeki `katalogSihirbazi()` IIFE'si çizer; seçim yolu `#wzCrumb`
   içinde kırıntı olarak yazılır. Sırası gelmemiş sütun dar ekranda gizlenir
   (`.pick-col--bos`).
2. **Adım 2 — `#ilanVerForm`**: seçim `#pSeg`/`#pKind`/`#pCat` alanlarına
   yazılır, bu üç seçici GİZLENİR (kırıntı şeridinde `#formCrumbText` +
   "Değiştir" düğmesi vardır) ve yalnız o türe ait alanlar görünür.
Üyelik kapısı açıkken sihirbaz da gizlenir. Form mantığı (collect/validate/AI)
DEĞİŞMEDİ — sihirbaz yalnızca aynı seçicileri doldurur.

### TÜRE ÖZEL İLAN ALANLARI (`config.fieldDefs` + grup `fields`)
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
- `tasinmazNo` TÜM emlak gruplarında sorulur (konut · iş yeri · arsa/arazi ·
  diğer gayrimenkul); zorunlu değildir, alıcıya güven sinyalidir.
- Balkon/Eşyalı/Site İçi "Özellikler" kutucuklarındadır; `fieldDefs`'te TEKRAR
  ETME (bir dönem iki yerde birden vardı).
- DÜZELTİLEN HATA: `data.js num()` boş değeri 0'a çeviriyordu (`+null === 0`) —
  belirtilmemiş bina yaşı "Sıfır bina" olarak yayınlanıyor ve değerlemeye sıfır
  bina katsayısı uygulanıyordu. Artık boş → null.

### Piyasa verisi: 81 İL · 474 ilçe (`config.market.cities`)
Tüm Türkiye kapsanır; değerler bölgesel ORTALAMA tahminidir (dönem
`config.seo.dataDate`). Bu tek tablo şunları besler: AI değerleme, fiyat
etiketi, kira/amortisman hesapları, `bolge-fiyatlari.html`, SEO kategori
sayfaları, SSS metinleri ve llms dosyaları. Fiyat güncellemesi = burayı
düzenle + `npm run build` + çıktıyı commit'le.
**ÇAKIŞAN İLÇE ADI TUZAĞI:** "Merkez" 51 ilde, ayrıca Gölbaşı · Edremit ·
Yenişehir · Ereğli iki ilde geçer. Bu yüzden:
- `DISTRICT_SLUGS` her slug için DİZİ tutar; `districtAmbiguous()` çakışmayı
  söyler. Kanonik adres çakışanlarda İL'i de taşır
  (`/sivas-merkez-satilik-daire`), çakışmayanda taşımaz (`/manavgat-...`).
- `parseSeoSlug()` önce İL'i okur; çakışan ilçe adı il olmadan gelirse sayfa
  ÜRETİLMEZ (404) — yanlış şehrin sayfasını açmaktansa doğrusu budur.
- `ai.js parseQuery()` aynı kuralı uygular: çakışan ilçe adı ancak il de
  yazılmışsa kabul edilir ("gölbaşı satılık villa" → il/ilçe boş).
- Ana sayfa bölge kartları (hem `app.js` hem `renderHomeHtml`) aynı kanonik
  slug'ı üretir — birini değiştirirsen diğerini de değiştir.

## Dosya mimarisi
- `assets/config.js` — konfig (yukarıda).
- `assets/data.js`   — ilan veri katmanı (`EMLAK.data`): demo/örnek ilan
  ÜRETİLMEZ, geri ekleme. İki gerçek kaynak: `REAL[]` (repoya işlenen gerçek
  ilanlar — herkese görünür; yeni ilan = listeye ekle + `npm run build` +
  commit) ve localStorage `emlakai.userListings` (yalnız o cihaz). localStorage
  bir GÜVEN SINIRIDIR: `normalizeListing` okurken her kaydı doğrular (tipler,
  fotoğraf beyaz listesi `SAFE_PHOTO`), tahrif edilmiş veriyi zararsız kılar.
  Fotoğraflar `assets/img/ilanlar/` altında ya da sunucunun yazdığı `u/<dosya>`
  yolunda (`SAFE_PHOTO` üç biçimi kabul eder: base64 · assets/img · u/).
  İlana özel `phone` alanı ara/WhatsApp düğmelerini o numaraya yönlendirir;
  `locality`, `m2Net`, `dues`, `deed`, `swap`, `creditOk`, `kitchen` isteğe
  bağlı alanlar detayda gösterilir. `views`/`favCount` taban sayılardır; detay
  sayfası üzerine cihaz içi sayaç ekler (localStorage `emlakai.views`).
  Şehir/tür/marka yardımcıları (`brands`, `modelsOf`).
- `assets/ai.js`     — AI motoru (`EMLAK.ai`): doğal dil arama (parseQuery),
  değerleme (estimate), fiyat etiketi (priceBadge), **analyze** (ilan analizi),
  açıklama üretimi (describe), benzer ilan (similar), sohbet (chat), kredi
  (mortgage), trend, öne çıkan sıralama (rank).
  - `parseQuery` şunları çıkarır: kategori/tür/şehir/ilçe/oda (+`minRooms`
    "3+1 ve üstü"), fiyat (alt/üst/aralık), m² (alt/üst/aralık), bina yaşı
    ("5 yaşından yeni"), ÖZELLİK LİSTESİ (`features[]`, eş anlamlılarla:
    asansör/otopark/eşyalı/site içi…), `creditOk`, `swap`, araç alanları ve
    SIRALAMA niyeti (`sort`: price-asc/price-desc/new/ai/m2).
    TUZAK: fiyat ayrıştırmadan önce m²/km/oda/model kalıpları sorgudan
    çıkarılır (`qp`) — yoksa "120 m2 üzeri" fiyat sanılır.
  - `estimate` ayrıca `rentMonthly`, `yieldPct`, `paybackYears` döndürür.
  - `analyze(l)` → `{summary, pros[], cons[], notes[], est, badge}`; ilan
    detayındaki `.ai-analysis` kutusunu besler (₺/m² ilçe kıyası, yaş, tapu,
    kira getirisi, amortisman).
  - `chat` site bilgisi niyetlerini de yanıtlar (üyelik, onay süreci, fotoğraf
    kuralları, güvenlik, favoriler, bölge fiyatları, kira getirisi).
- `assets/app.js`    — arayüz; sayfa yönlendirmesi `<body data-page="...">`.
  İlan listesinde: aktif filtre çipleri (`#activeChips`, tek tek kaldırılır),
  "🔔 Aramayı Kaydet" (üye girişinde görünür), "son gezdiğiniz ilanlar"
  (localStorage `emlakai.recent`, 8 kayıt). Detayda: fiyat geçmişi grafiği
  (`priceHistory` varsa), satıcının diğer ilanları ve mağaza bağlantısı.
- `assets/style.css` — tasarım sistemi (CSS değişkenleri, açık/koyu tema).
  **PALET TEK KAYNAKTAN — emlak ilan portalı teması (16 Kas 2026)**: renkler yalnız `style.css`
  `:root` (açık) ve `html[data-theme="dark"]` bloklarındadır. Açık: ana #1554B8 · koyu lacivert
  #0F2440 (`--navy`: üst bant, karşılama paneli) · CTA #D2450D (`--cta`; istenen #D9480F beyaz
  yazıda 4,30:1 kaldığı için 4,57:1'e koyulaştırıldı) · doğrulama yeşili #15803D (`--verified`,
  YALNIZ EİDS rozeti/başarı) · zemin #F5F7FA · kart #FFF · çizgi #E2E8F0 · ikincil metin #5B6B7F.
  Koyu: zemin #0B1524 · kart #13233A · ana #5B9BFF · CTA #FF7A3D. Dolu renk üstü yazı `--on-color`
  (açıkta beyaz, koyuda lacivert). `--accent` = `--primary` takma adıdır. KREM, ALTIN VE BRONZ
  YOKTUR, geri ekleme; ana sayfa koyu temayı DA izler (eski "açık kalsın" tercihi kalktı).
  "+ İlan Ver" / "Ücretsiz ilan ver" = `.btn.cta`; "İlanları bul" = ana renk. Sayfalara, JS'e ve
  `home.css`'e sabit renk (hex) YAZMA — `var(--…)` kullan; WhatsApp düğmesi de `btn ghost`
  (yeşil yalnız EİDS/başarıda). Yer tutucu ilan görseli düz `var(--navy)` + tür çizgi ikonu.
  İKONLAR: emoji YOK; `EMLAK.icon("ad")` (config.js `EMLAK.ICONS`) satır içi SVG üretir,
  yeni ikon = oraya bir satır. Kontrast taraması: 13 sayfa × 2 tema, metin ≥4,5:1 (büyük ≥3:1).
  Portal stilleri: `.hero-portal`, `.stat-strip`, `.portal-layout`, `.cat-tree`,
  `.portal-sec`, `.region-grid`, `.tool-grid`.
- `.reveal` animasyonu: `observeReveals()` gözlemci yoksa içeriği doğrudan
  gösterir ve 1,2 sn sonra ekrana yakın kalanları açar — animasyon takılsa bile
  içerik GİZLİ KALMAZ.
- Görseller: dış görsel YOK; kartlar `thumbSVG()` ile üretilen SVG yer tutucu
  kullanır. Dış siteden hotlink YAPMA (egress kısıtı).
- GÖRSEL KIRPMA KURALI: boyut/kırpma yalnız CSS'ten gelir, `thumbHTML()`
  satır içi stil YAZMAZ. Kart vitrininde `.card .thumb` 16:10 kutudur ve
  görsel mutlak konumlanıp `cover` ile kırpılır (dikey foto kartı uzatmaz);
  ilan detayındaki `.gallery img` ise `contain` — fotoğrafın TAMAMI görünür,
  kenarları kırpılmaz, artan yer yumuşak zeminle doldurulur.

## Konvansiyonlar
- Sayfa linkleri `.html` uzantılı (GitHub Pages uyumu).
- Tema/mobil menü/favori sayacı `app.js` `initChrome()` ile; iletişim
  `data-c-tel` / `data-c-mail` / `data-c-addr` öznitelikleriyle enjekte edilir.
- Yeni AI özelliği eklerken katsayıları `config.js`'e koy, koda gömme.
- localStorage anahtarları `emlakai.` önekiyle başlar.

## Fotoğraf yükleme + DEPOLAMA KOTASI (config.upload — TEK KAYNAK)
Adet/biçim/boyut kuralları `config.upload`'tadır (maxPhotos, accept, maxFileMB,
maxWidth, quality, targetKB, minQuality, preferWebp, maxStoredKB, `quota`);
`app.js` ve `server.js` AYNI değerleri okur.
- KÜÇÜLTME (istemci, `resizePhoto`): destekleniyorsa **WebP** üretilir
  (JPEG'e göre çok daha küçük); dosya `targetKB` altına inene kadar önce
  kalite `minQuality`'ye kadar düşürülür, sonra genişlik %20 azaltılır
  (en fazla 3 tur, 900px'in altına inilmez). 4 MP'lik bir fotoğraf ~300 KB olur.
- KOTA ÜÇ KATMANDIR (`config.upload.quota`, hepsi SUNUCUDA zorlanır —
  istemci yalnızca erken uyarır): fotoğraf başına `maxStoredKB`, ilan başına
  `perListingMB`, üye başına `perUserMB`, site toplamı `totalGB`. Aşan fotoğraf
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

## Üyelik (kayıt + giriş) — server.js + giris.html + hesap.html
Sahibinden mantığı: **ilan vermek üyelik ister** (yönetici oturumu hariç).
- Şifreler `crypto.scryptSync` ile tuzlanıp `users.json`'a `scrypt$tuz$özet`
  olarak yazılır; API hiçbir yerde şifre özetini DÖNDÜRMEZ (`publicUser`).
- Oturum jetonu STATELESS: `uid.sonKullanma.HMAC` (anahtar `DATA_DIR/session.key`
  ya da `SESSION_SECRET`); sunucu yeniden başlayınca üyeler düşmez. TTL 30 gün.
  İstemci `EMLAK.auth` ile localStorage `emlakai.session`'da tutar — jeton
  tahrif edilirse sunucu reddeder (istemci verisi GÜVEN SINIRIDIR).
- Uçlar: `/api/auth/register|login|me|update`, `/api/my/listings|messages|action`,
  `/api/my/searches` (GET: kayıtlı aramalar + `newCount`; POST: kaydet ya da
  `{sid, action:"seen"|"remove"}`). Eşleştirme `listingMatchesQuery()` ile
  yapılır — istemcideki `applyFilters`'ın sunucu karşılığıdır, filtre eklerken
  İKİSİNİ birlikte güncelle. Depo: `DATA_DIR/searches.json`.
- İlan sahibi `ownerId` ile hesaba bağlanır; ad/telefon boş bırakılırsa hesaptan
  alınır. Üye YALNIZCA kendi ilanını düzenler/siler (`/api/my/action`).
- Üye düzenlemesi ilanı yeniden `pending` yapar; TEK istisna `onlyPriceDrop()`
  (yalnız fiyat indirimi) — ilan yayında kalır. DİKKAT: düzenleyici fotoğraf
  listesini her zaman gönderir, bu yüzden karşılaştırma listenin VARLIĞINA değil
  içeriğine bakar.
- ÖNİZLEME: yayında olmayan ilanı sahibi ve yönetici `GET /api/listing?id=&full=1`
  ile görebilir; `ilan.html` bunu kullanıp turuncu "Önizleme" bandı + `noindex`
  ekler, görüntülenme saymaz. Yetkisiz istek 403 döner.
- ROL: üyenin `role` alanı `user` | `admin`. `admin` rolü panele şifresiz girer
  (`isAdminReq` = admin jetonu VEYA rolü admin oturum), ilanları doğrudan
  yayınlar ve nav'da "🛡 Yönetim" bağlantısı görür. İlk yönetici: `ADMIN_EMAIL`
  ortam değişkenindeki e-posta kayıt/girişte otomatik admin olur ya da şifreyle
  giren yönetici "Üyeler" sekmesinden "Yönetici yap" der.
- Yönetici kendi hesabını askıya alamaz/silemez/yetkisini düşüremez (sunucu engeli).
- Yönetici üyeleri panelin "Üyeler" sekmesinden yönetir: yönetici yap/yetkiyi al,
  askıya al/kaldır, şifre ata, sil (üyenin ilanları ve fotoğrafları da silinir).
- Hız sınırı: kayıt 5/saat, üye girişi 10/15 dk.
- Statik yayında (Pages) üyelik YOKTUR; `giris.html` uyarı gösterir, ilan verme
  eskisi gibi cihaz-yerel (localStorage) çalışır.

## Sunucu API'si & Yönetim Paneli (server.js + admin.html)
`server.js` statik sunucuya ek olarak ilan API'si taşır (bağımlılıksız):
- Açık uçlar: `GET/POST /api/listings`, `GET /api/listing?id=` (ilan takibi),
  `POST /api/view` (görüntülenme), `POST /api/messages` (ilana talep/mesaj),
  `POST /api/report` (ilan şikayeti), `POST /api/login`.
- Admin uçları (`X-Admin-Token`): `GET /api/admin/listings`,
  `POST /api/admin/action` (`approve|reject|remove|feature|unfeature|price|edit`),
  `GET /api/admin/messages`, `POST /api/admin/message`, `POST /api/admin/import`.
- ONAYSIZ YAYIN YOK (`config.moderation`): üye ilanları `pending` düşer;
  `data.js` REAL[] TOHUM ilanları da ilk açılışta `seedStatus` ("pending") ile
  yüklenir — depo tohumlaması ASLA doğrudan yayına almaz. Yönetici "✓ Yayınla"
  deyince `active` olur ve herkese görünür; "Yayından Kaldır" (`reject`) geri
  çeker (`rejected` = "Yayında Değil"). Yöneticinin KENDİ verdiği ilan
  `adminAutoPublish: true` ile doğrudan yayınlanır (false yaparsan o da kuyruğa
  girer).
- HIZ SINIRI (bellek içi, IP başına): ilan 10/saat, mesaj 10/saat, kayıt 5/saat,
  giriş 10/15 dk. Admin token'ı ilan sınırını atlar; mesajda bal küpü alanı var.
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
- Panel üç sekmelidir: İlanlar (arama + durum filtresi, onay/red, tam düzenleme
  penceresi `.modal-back`, öne çıkarma, fiyat, silme, yedek al/yükle), Mesajlar
  (ara/WhatsApp, okundu, sil) ve Üyeler (askıya al, şifre ata, sil).
- Düzenleme penceresi `openListingEditor(l, save)` ORTAKTIR: yönetim paneli
  admin ucuna, hesap sayfası `/api/my/action`'a yazar — ikisini ayırma.
- İstemci: `data.js` `init()` API'yi yoklar; yoksa (GitHub Pages) REAL +
  localStorage'a düşer, `admin.html` "statik yayın" uyarısı gösterir.

## Ana sayfa (index.html) — Google sadeliği
Üç parça, başka bölüm YOK: (1) `.g-hero` arama (style.css `.g-*`; sesli arama
`#aiMic` Web Speech API, yoksa gizlenir), (2) tek ilan akışı `#homeFeed`
(`home.js`), (3) `#catGrid` + `#regionGrid` (`app.js pageIndex()` + sunucu).
`home.css` yalnız akış kartlarını ve bağlantı ızgarasını taşır; ana sayfada
başlık çubuğunun logosu gizlidir (büyük logo aramanın üstündedir).
`npm start` artık `visitor-server.js` üzerinden çalışır (ziyaretçi sayacı
`/api/site-stats`'ı ekler, sonra `server.js`'i yükler).
TUZAK: `<link rel="icon" href="data:image/svg+xml,<svg …>">` satırındaki
kapanış tırnağı BOZULURSA tarayıcı `<body data-page="index">` özniteliğini
yutar; sayfa kimliği kaybolur, JSON-LD gövdede düz metin olarak görünür.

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
  dHash üretir. `pickPhotos` belgeyi ve benzer kareyi (`dupDistance`) ayıklar,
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
  GÜVEN SINIRI: modelin her değeri config'e göre doğrulanır (`validate()`):
  tanımsız tür/ilçe/özellik/fieldDefs seçeneği ATILIR, açıklamadan telefon ve
  bağlantı silinir. Fotoğraflar diske yazılmaz. Model tapu/kimlik görürse
  `include:false` + uyarı döner.
- Sonuç ekranında kullanıcı fotoğrafları dahil eder/çıkarır, sıralar, kapak
  seçer, "Önce/Sonra" ile düzeltmeyi karşılaştırır; "Forma Aktar" kategoriyi
  biliyorsa `wizardApi.goForm()` ile formu açar, bilmiyorsa sihirbazı açar ve
  seçim bitince `applyStudio()` formu doldurur. YAYIN yine formdan, kullanıcının
  son kontrolüyle olur — stüdyo hiçbir şeyi kendiliğinden yayınlamaz.
- SOHBETLE İLAN (mobilde varsayılan sekme, `#stChatPanel`): asistan eksik
  bilgiyi TEK TEK sorar (`studio.js` `chat.QUESTIONS` sırası: tür → satılık/
  kiralık → konum → m² → oda → yaş → kat → ısıtma → (araç: marka, yıl/km) →
  fiyat → ek özellik → fotoğraf). Cevap sorunun bağlamıyla metne eklenir
  (`contextualize`: "140" → "140 m2", "3 5" → "3. kat 5 katlı") ve metin
  BAŞTAN çözümlenir — yazı, ses ve yapıştırma aynı çözümleyiciden geçer.
  Zorunlu bilgi anlaşılmazsa bir kez daha sorulur; "geç/bilmiyorum" atlar;
  "tamam" fotoğraf adımını bitirir. Sorular bitince ilan KENDİLİĞİNDEN
  hazırlanır (`stRun`); "✓ Onayla ve İlanı Gönder" forma aktarıp yayın
  düğmesine basar (eksik alan varsa form hatayı gösterir).
- SES: mikrofon Web Speech API (`SpeechRecognition`, tr-TR; Chrome/Android,
  Safari/iOS 14.5+). Desteklenmezse 🎤 gizlenir, klavye diktesi önerilir.
  Mikrofona basınca "sesli mod" açılır: sorular `speechSynthesis` ile okunur,
  okuma bitince yeniden dinlenir. TUZAK: bazı cihazlar `onend` göndermez —
  `speak()` metin uzunluğuna göre güvenlik zamanlayıcısıyla devam eder.
  Konuşma sayıları `normalizeSpeech()` ile rakama döner ("dört milyon yedi
  yüz elli bin" → 4750000, "yüz kırk yüz yirmi" → 140 120, "üç artı bir" →
  3+1, "5 milyon altı" sayı DEĞİLDİR); `analyzeText` de bunu kullanır.
- KAMERA: `#stCam` = `accept="image/*" capture="environment"` → telefonda
  arka kamera doğrudan açılır, her çekim bir fotoğraf ekler. Galeri `#stPhotos`.
  ≤760 px'te tanıtım metinleri ve AI Asistan FAB'ı gizlenir (sohbet ilk ekrana sığsın).
- Form fotoğraf önizlemesi `.photo-order`: ilk kare kapaktır, ◀ ▶ ★ ile sıralanır.
- Açıklamalar `.desc-text` (`white-space: pre-line`) ile basılır; madde ve
  satır sonları detay sayfasında korunur.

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
  SAKLANMAZ — HMAC özeti (`who`), panele de gitmez. Farklı kişilerden
  `reportThreshold` (3) açık şikayet → ilan kendiliğinden `pending` +
  `reported`. Panel "🚩 Şikayetler": Asılsız (kapatır; başka açık şikayet
  yoksa ilan geri yayına) · Yayından Kaldır (rejected + tüm şikayetler kapanır).
  Depo `DATA_DIR/reports.json`.
- EMLAKÇI YETKİ BELGESİ: Taşınmaz Ticareti Hakkında Yönetmelik gereği emlak
  segmentinde "Emlak Ofisi" ilanı `seller.license` (5-12 rakam) OLMADAN
  kabul edilmez — istemci `validate()`, sunucu ilan ekleme + üye düzenleme
  (yönetici hariç). Beyandır; ilan sayfasında "🪪 Yetki Belge No", künyede ve
  bot görünümünde yazılır. Son girilen no `emlakai.license`'ta hatırlanır.
- TELEFONU GÖSTER: ilan detayında numara ilk dokunuşta açılır (`#callBtn`
  `data-tel`), ikinci dokunuş arar.
- GÜVENLİ ALIŞVERİŞ kutusu: segment başına uyarılar `config.safety`.
- İLAN NO İLE ARAMA: ana sayfa araması ve `ilanlar.html?q=` "EA…" biçimini
  görünce doğrudan ilana gider.
- FAVORİ FİYAT ALARMI: `favPriceAlert()` (initChrome) favorilerin fiyat
  anlık görüntüsünü `emlakai.favPrices`'ta tutar; düşüş varsa bir kez `.toast`.

## CANLIYA ALMA VE İLAN KURALLARI (31 Eki 2026)
- YAYIN DALI: GitHub'ın varsayılan dalı `claude/ai-real-estate-platform-89ai1h`'dır ve Railway oradan
  yayın yapar; özellik dalları birleştirilmeden canlıya çıkmaz (canlı site bu yüzden eski tasarımı gösteriyordu).
- TAŞINMAZ NUMARASI ZORUNLU (sahibinden kuralı): emlak ilanında `details.tasinmazNo` olmadan ilan
  kabul edilmez (yönetici hariç). Tek kural `config.fieldDefs.tasinmazNo.required` + `digits [5,12]`;
  istemci `validate()`, sunucu `needsTapuNo()`, studio sohbeti (`tapuno` sorusu) ve `readiness` aynı
  alanı okur. Yalnız RAKAM saklanır (`D.cleanTapuNo`); noktalı yazım kabul edilir. HERKESE AÇIK
  yanıtlarda (`/api/listings`, `/api/seller`, ilan künyesi, SSR) TAM GÖSTERİLMEZ — `pub()` /
  `D.maskTapuNo` yalnız son 3 hane ("•••••719"); tam hâli sahibine (`/api/my/*`) ve yöneticiye döner.
  Açıklamaya/notlara SIZDIRMA (studio `cleanNotes`, `ai-studio.js` bunu siler).
  Yeni bir public çıktı eklersen `pub()`'dan geçir. Aynı üye + aynı numara + aynı kategori → 409;
  başka üye → ilan alınır, `dupOf` ile yönetici panelinde kırmızı uyarı.
  Doğrulama BEYANDIR: TKGM erişimi yok, otomatik doğrulama iddia etme.
- ZORUNLU ALAN MEKANİZMASI: `fieldDefs[].required` → `D.requiredFields(kind)`; `section: "tapu"` alanlar
  formda "Tapu ve belgeler" bölümünde (`#tapuFields`), kalanlar `#kindFields`'ta çizilir. `default` (Takaslı =
  Hayır) yalnız yeni ilanda uygulanır. Enerji Kimlik Belgesi (`enerjiSinifi`) konut/iş yeri/bina için opsiyonel.
- İLAN VER AKIŞI: 4 adım (`#ivSteps`): Kategori (stüdyo/sihirbaz) → İlan Detayları (bölümlü form, `.fs`
  fieldset'leri) → Önizleme (`#ivPreview`, hazırlık denetimi) → Yayında (`#ivDone`). `setStep(n)` yönetir;
  hata `showError()` ile ilgili alana odaklanır. "Öne çıkar" kutusu yalnız yöneticiye görünür.
- YÖNETİCİ ŞİFRESİ repoda YOK: yalnız `ADMIN_PASS` env; tanımsızsa açılışta rastgele geçici şifre
  üretilip günlüğe yazılır. `config.admin`'e şifre YAZMA (repo açık olabilir; eski `emlak2026` bu yüzden kaldırıldı).
- KVKK/YASAL: `kvkk.html`, `kullanim-kosullari.html`, `cerez-politikasi.html` (taslak, hukukçu onayı gerekir).
  Site ÇEREZ KULLANMAZ (yalnız localStorage) → çerez bandı yok. Kayıtta onay zorunlu (`consent:true`,
  `LEGAL_VERSION` ile kayda geçer). Ziyaretçi sayacı ham IP SAKLAMAZ (tuzlu özet). Yeni veri toplarsan
  KVKK metnini de güncelle (özellikle yurt dışı aktarım: Railway, isteğe bağlı Anthropic).
- TEST: `npm test` = `tests/smoke.js` (geçici veri klasörüyle sunucuyu açar). Birleştirmeden önce yeşil olmalı.

## YAYIN İZİN LİSTESİ (server.js `isPublicPath`) — tekrar düşme
Statik sunucu eskiden kökteki HER dosyayı veriyordu: `data/session.key`
(oturum imza anahtarı → sahte yönetici jetonu), `.git/`, `server.js`,
`node_modules/`. Artık yalnız kökteki `.html .txt .xml .ico .webmanifest`
dosyaları ve `assets/` servis edilir; nokta ile başlayan yol parçası reddedilir.
Yeni yayın klasörü/uzantısı eklersen izin listesine yaz.

## Ağ Kısıtı (ÖNEMLİ)
Buluttaki Claude Code dış sitelere erişemez (egress izin listesi). Dış veri
gerekiyorsa dosya olarak repoya ekle.

## Çalıştırma & Test (commit öncesi)
- `npm test` → uçtan uca duman testi; `npm run build` → SEO çıktıları; `npm start` → build + sunucu (http://localhost:3000).
- `node -c assets/app.js && node -c assets/ai.js && node -c assets/data.js && node -c assets/config.js && node -c server.js && node -c build-seo.js`
- Sunucuyu başlatıp ana sayfaların 200 döndüğünü doğrula.

## KAYNAKSIZ PİYASA VERİSİ KAPALI (31 Eki 2026)
`config.marketData.enabled=false`: `config.market` (₺/m²), araç taban fiyatları, kira getirisi ve
trend KAYNAKSIZ tahmindir. Kapalıyken değerleme, fiyat etiketi (Fırsat/Piyasa Üstü), trend, kredi
kutusu, AI fiyat önerisi, bölge fiyatları ve SEO/llms piyasa metinleri GÖSTERİLMEZ.
`degerleme.html`, `asistan.html` (EVA), `bolge-fiyatlari.html` KALDIRILDI (server.js GONE → 301).
Nav 4 öğe: Ana Sayfa · İlanlar · Favoriler · İlan Ver. Yardım: `rehber.html` (Yardım ve İletişim).
Gerçek, kaynaklı veri gelmeden `enabled:true` YAPMA; açınca sayfa/menü/öneri düğmesi de geri eklenmeli.

## MARKA ADI (31 Eki 2026): site adı **İlan AI** (eski EmlakAI). localStorage anahtarları (`emlakai.*`) ve global `EMLAK` bilerek DEĞİŞMEDİ (oturum/favori kaybolmasın). Alan adı alınınca `config.seo.siteUrl` + server.js HOST_OK + `npm run build`.

## İHALE (açık artırma) — auctions.js + assets/ihale.js (4 Kas 2026)
Sayfalar: `ihaleler.html` (liste) · `ihale.html?id=` (canlı detay, 2,5 sn yoklama) · `ihale-olustur.html`
(satıcı formu) · `ihale-yonetim.html` (yönetici: onay, teminat). Menüde "İhale". Depo `DATA_DIR/auctions.json`.
- UYAP USULÜ UZATMA: bitişe `extendMin` (3) dk'dan az kala gelen teklif süreyi bitişten itibaren 3 dk'ya
  tamamlar; toplam uzatma `maxExtendMin` (60). Sunucu saati esastır (istemci `serverNow` farkıyla sayar).
- TEMİNAT = başlangıç bedelinin %5–%10'u (satıcı seçer), İADE EDİLEBİLİR: kaybedene iade (`refund_due`),
  kazanana mahsup (`applied_pending`), kazanıp vazgeçene irat (`forfeited`). Teminatsız (yönetici onaysız) teklif yok.
- PİLOT: teminat parası SİTEDE TUTULMAZ; üye "teminat talebi" açar (referans kodu `TMN-…`), yönetici havaleyi
  görünce "Ödeme alındı" der. GERÇEK PARA için lisanslı ödeme kuruluşu (emanet/pazar yeri) + hukuk danışmanlığı şart;
  `config.auction.depositInfo` havale bilgisi. Sonuç, tapu devri ve ödeme siteden DIŞARIDA yürür.
- Kurallar: satıcı kendi ihalesine teklif veremez; önde olan kendini artıramaz; artış adımı; isteğe bağlı GİZLİ
  asgari fiyat (karşılandı/karşılanmadı gösterilir, tutar sızmaz); teklif verenler maskeli ("A***t").
  Yeni ihale yönetici onayına düşer (yönetici açarsa doğrudan yayında). İlan `active` olmalı.
- Test için env: `AUCTION_EXT_MIN`, `AUCTION_MIN_HOURS` (yalnız tests/smoke.js kullanır).
- YÖNETİM: ihale onayları artık admin.html içinde "🔨 İhaleler" sekmesindedir (ihale.js `admin` sayfası; ihale-yonetim.html aynı içerik, yedek). Bekleyen ihale sayısı sekme rozetinde.
- İHALE BİÇİMİ + BELGELER (4 Kas 2026): ihale sayfasında "İhale biçimi ve satış koşulları" kutusu. Kazanan, ihale
  bitiminden itibaren `config.auction.payDays` (10) gün içinde kalan bedeli (tutar − teminat) öder ve tapu/devir
  yapılır; ödenmezse teminat irat (`sale`: awaiting_payment → paid | defaulted). Yönetici "Kalan bedel ödendi / tapu tamam".
  SATICI BELGELERİ ZORUNLU (`config.auction.docs`, segmente göre: tapu/ruhsat, takyidat/haciz-rehin, icra durumu).
  Satıcı beyan kutusunu işaretler, ihale `pending` açılır, belgeleri yükler (PDF/JPG/PNG/WEBP ≤ 5 MB, imza denetimli),
  yönetici hepsini görüp "Belgeleri onayla ve yayınla" der (eksik belgeyle onay 400). Belgeler `DATA_DIR/ihale-docs/`
  altındadır, HERKESE AÇIK DEĞİL: yalnız satıcı ve yönetici `GET /api/auction/doc` ile (yetki başlığıyla) görür; onaydan
  sonra değişmez. Herkese yalnız "belgeler incelenmiştir" rozeti görünür. Bu bir belge kontrolüdür, tapu/UYAP
  sorgusu DEĞİL — otomatik doğrulama iddia etme. Volume yoksa belgeler de her dağıtımda silinir.
- GERÇEK DEĞER VE MALİYET (4 Kas 2026): ihale açarken satıcı ürünün gerçek (piyasa/ekspertiz) değerini, değer dayanağını,
  KDV / tapu harcı / emlakçı komisyonu oranlarını (%) girer. İhale sayfası "başlangıç gerçek değerin %X altında",
  güncel tekliften tahmini KDV+harç+komisyon ve toplam maliyeti gösterir; liste kartında indirim yüzdesi çıkar.
  Bunlar SATICI BEYANIDIR, doğrulanmaz — sayfada öyle yazılır; "piyasa fiyatı" diye kesin iddia etme. Oranlar için
  mevzuat bilgisi koda gömülmez (tapu harcı varsayılanı 2 yalnız form ön değeri, satıcı değiştirir).
- DEĞER ONAYI (4 Kas 2026): satıcının girdiği değer yalnız BEYANDIR (`marketValue`, herkese gösterilmez). Yönetici
  panelinde (ihale-yonetim) sitedeki aynı tür + aynı il (önce aynı ilçe) yayındaki emsal ilanlar, ortalama ₺/m² ve
  öneri değer çıkar; yönetici emsalleri işaretleyip "Değeri onayla" der (`verifiedValue`, `comps` anlık görüntüsü).
  Değer onaylanmadan ihale yayına girmez. Herkese "Gerçek değer ✓ Yönetici onaylı" + dayandığı emsal ilan bağlantıları
  yayınlanır; indirim yüzdesi onaylı değerden hesaplanır. Emsal yoksa yönetici elle girer. Ekspertiz DEĞİLDİR.

## SATICI GİZLİLİĞİ (5 Kas 2026)
Hesabım › Hesap Bilgileri › "İlanlarda nasıl görüneyim?": üye adını gizler (takma ad `alias`), telefonunu gizler,
e-postasını gösterir, profil fotoğrafı yükler/gösterir. Tercihler `user.privacy` + `user.alias` + `user.avatar`; TEK
uygulama noktası server.js `pub()` (herkese açık ilan çıktısı) ve `/api/seller`: gizli telefon `phone:null`,
`contact:{phone,email}` eklenir. Sahibine (`/api/my/*`) ve yöneticiye ham veri gider. HER ZAMAN AÇIK kanal site içi
mesajdır (satıcı Hesabım › Mesajlar'da görür, telefon paylaşmadan yanıtlar). Üye olmadan yazan ziyaretçiye site içinden
yanıt verilemez. E-posta bildirimi (yeni mesaj) için SMTP YOK — okunmamış rozeti var. Gizli telefonda WhatsApp/arama
düğmesi çıkmaz (`C.company.phone` tanımlıysa o site numarası görünür). Profil fotoğrafı `DATA_DIR/avatars/`, `/a/<dosya>`
(ilan fotoğrafı süpürücüsüne girmez; ≤300 KB, istemci 256 px'e küçültür). Yeni public ilan çıktısı eklersen `pub()`'dan geçir.

## EMLAK OFİSİ İZNİ — e-Devlet EİDS (5 Kas 2026)
Emlak OFİSİ ilanında (segment emlak + seller.type "ofis") taşınmaz sahibinin e-Devlet'ten (Ticaret Bakanlığı EİDS
"Taşınmaz İlanı Yayınlama İzni") ofisin Yetki Belgesi No'suna verdiği izin şarttır. İlan AI EİDS'e BAĞLI DEĞİL, otomatik
sorgu YOK (iddia etme): form beyan kutusu + izin bitiş tarihi + izin ekranı belgesi (PDF/JPG/PNG/WEBP ≤ 3 MB, imza
denetimli) ister; `listing.eids` = {confirmed, expires, doc, verified}. Doğrulama YALNIZ yönetici "Yayınla" derken
(`approve` belgesiz/süresi dolmuşsa 400, istemci `verified` gönderemez). Belge `DATA_DIR/eids-docs/`, yalnız sahip ve
yönetici `GET /api/listing/eids-doc` ile görür; `pub()` herkese yalnız {verified, expires} verir. `expireEids()` saatlik:
izni dolan ilan `pending`e düşer; sahip Hesabım › İlanlarım › "EİDS izni yenile" ile yeni tarih+belge gönderir.
Rehber sayfası `eids.html` (taşınmaz sahibi ve emlakçı adımları). "Sahibinden" ilanda izin istenmez.
Başlıkta ✉ Mesajlar (okunmamış rozeti) + hesap menüsü (`#userMenu`); site içi mesaj ilan sahibinin Hesabım › Mesajlar'ına düşer.

## EİDS DÖNÜŞ ADRESİ (6 Kas 2026) — YOLU DEĞİŞTİRME
`GET /eids/callback?yetkiKodu=…&durum=…` (server.js `handleEidsCallback`): Bakanlığa bildirilen return URL
(`https://www.ilanai.info/eids/callback`). SEO/statik/404 yönlendirmesinden ÖNCE yakalanır. yetkiKodu geçerliyse 200
"Doğrulama işleminiz alındı", yoksa/bozuksa 400 "Geçersiz istek". Kod günlüğe YALNIZ maskeli yazılır, durum süzülür.
`eidsGetKullaniciKodu()` TODO (GetKullaniciKodu dokümanla gelecek; şimdilik çağrı yok). robots'ta `/eids/` engelli.

## YAYIN KİLİDİ — EİDS entegrasyonu bitene kadar (6 Kas 2026)
`LISTINGS_PUBLISH_ENABLED` (varsayılan KİLİTLİ: ENV yoksa/`true` değilse kilit açılmaz). Kilitliyken: yönetici dahil TÜM yeni
ilanlar `pending` (doğrudan yayına alma KALDIRILDI; `adminAutoPublish` artık okunmaz); `POST /api/admin/action approve` → 403
(`locked:true`); şikayet "asılsız" ilanı geri yayına ALMAZ; yedekten yüklemede `active` → `pending`. Admin panelinde "✓ Yayınla"
yerine pasif "⏳ EİDS entegrasyonu bekleniyor" + alt bilgi metni (`/api/admin/listings` → `publishEnabled`). Public liste/detay/sitemap/
feed/SSR hâlâ yalnız `status==="active"` olanları gösterir; MEVCUT YAYINDAKİ ilanlar değişmez/silinmez (Yayından Kaldır ile
geri çekilir). Kilidi açmak: Railway'de `LISTINGS_PUBLISH_ENABLED=true`. Test sunucusu bayrağı `true` verir; kilitli mod ayrı sunucuyla denenir.

## İŞLETMECİ KÜNYESİ (6 Kas 2026)
Platformu işleten: **Gespa Enerji San. Tic. Ltd. Şti.** (`config.company.legalName/address/taxOffice/taxNo/mersis`; `title` MARKA
"İlan AI" kalır). Footer künye satırı (`<!-- COMPANY:START/END -->`), telif satırı, KVKK/kullanım koşulları/çerez sayfalarındaki
`<span data-c-legal>` ve `<span data-c-idblock>…</span><!--/idblock-->` alanları, JSON-LD (`legalName`, `taxID`, adres) ve llms
dosyaları BURADAN build ile (`build-seo.js hydrateCompany`) doldurulur — künyeyi HTML'de elle düzeltme. İletişim e-posta/telefon
`config.company.email/phone` (tek kaynak; telefon boşsa hiçbir yerde görünmez). KVKK/koşul metinleri taslaktır, hukukçu onayı gerekir.

## ÜYE ÇAĞRISI BANDI (9 Kas 2026)
Yayın kilidi açıkken (`GET /api/site/status` → `publishEnabled:false`) tüm herkese açık sayfalarda üstte "Emlakçılar ve galericiler:
EİDS tamamlanınca ilan yayınlama başlayacak, şimdi ücretsiz üye olun" bandı (`initLaunchBar`, metin `config.launch`), ilan-ver'de
"ilan yayınlama kapalı, taslak kaydedilir" uyarısı ve gönderim sonrası "taslak olarak alındı" metni. TARİH SÖZÜ YOK (EİDS onayı
Bakanlığa bağlı). Kapatan kullanıcıda `emlakai.launchBarClosed`. Kayıtta `userType` (bireysel|emlak_isletmesi|galeri; beyan, yetki
vermez) ve isteğe bağlı `launchNotify` (açık rıza + tarih) saklanır; e-posta GÖNDERİMİ YOK (SMTP yok) — duyuru için ticari ileti
(İYS) kurallarına dikkat. Kilit açılınca (`LISTINGS_PUBLISH_ENABLED=true`) bant ve uyarı kendiliğinden kalkar.

## EİDS TAŞINMAZ API V2.3 (Ekim 2026) — `eids/` modülü (2 Ara 2026)
`EIDS_MODE` varsayılan **mock**: CANLI EİDS'E (ws.gtb.gov.tr) İSTEK ATILMAZ; testler yerel saplama sunucusuna bağlanır.
Canlı = `EIDS_MODE=live` + `EIDS_FIRMA_KODU` (UUID) + `EIDS_BASIC_USER` + `EIDS_BASIC_PASS` (+ ops. `EIDS_API_URL`, `EIDS_TIMEOUT_MS`);
eksikse sunucu "yapılandırma eksik" istemcisiyle açılır (her sorgu admin alarmı). Kimlik bilgileri YALNIZ ENV.
- `eids/client.js`: `buildBody` (vergiNo gerçek kişide null, BOŞ STRING asla; `tasinmazId` sayı > 0; `yabanciUyrukluDogrulama` yalnız true ise),
  `classify` (Mock ve Live AYNI kodu kullanır; yalnız taşıma farklı), `resolvePublishUntil`, `MockEidsClient` (taşınmaz no 9990001…9990012 senaryolu),
  `LiveEidsClient` (https, zaman aşımı 300 sn, Basic Auth). Hata ayrıştırma: `errors` içinde "ERR-" ile BAŞLAYAN öğe; metne/sıraya bağlanma.
  Eski TB-xxxx / ERR-003 / "VKN uyuşmazlığı" dalları YOK (bilinmeyen kod → admin alarmı).
- Hata politikası: ERR-004 → REDDEDILDI ("Bu taşınmaz için e-Devlet'te ilan yetkiniz bulunamadı.", ilan `rejected`, silinmez) · ERR-002 → kullanıcı
  e-Devlet'e yönlenir · ERR-100 → alan hatası bildirimi · ERR-001 / 401 / 403 / ERR-101 / 404 → KULLANICIYA DEĞİL admin'e alarm, ilan EIDS_BEKLIYOR'da `hold:"admin"`,
  tekrar YOK · 500 → 60/180/420 sn ile en çok 3 tekrar · 504/ERR-TIMEOUT/ağ zaman aşımı → sonuç BELİRSİZ: önce kendi audit kaydında aynı ilanNo için başarı ara,
  yoksa 3., 7., 15. dakikada en çok 3 tekrar (`config.eids`).
- `eids/service.js`: sorgu kullanıcıyı BLOKLAMAZ (`submit` anında `eidsCheck.state="EIDS_BEKLIYOR"`, iş arka planda); sonuç `ONAYLI | REDDEDILDI |
  KULLANICI_KODU_GEREKLI | HATALI_ALAN`; sahibe site içi bildirim (`/api/my/notifications`; SMTP yok → e-posta yok). `publish_until` = EİDS `ilanSuresi`
  (ISO tarih ya da süre) yoksa `config.eids.defaultListingDays` (30, İŞLETME ONAYI BEKLİYOR). Bu modül ilanı ASLA `active` yapmaz — yayın kilidi ve yayına
  geçiş kararı server.js'te kalır. Yeniden başlatmada `resume()` bekleyenleri sürdürür. VKN yalnız `DATA_DIR/eids-jobs.json` (0600, sonuçta silinir).
- LOG/KVKK: `DATA_DIR/eids-audit.jsonl` yalnız zaman, HTTP kodu, ERR kodu, MASKELİ kullaniciKodu, tasinmazId, ilanNo (+ başarıda konum). Authorization, parola,
  tam VKN, tam gövde YOK (test denetler). Admin → "EİDS" sekmesi: mod, askıdaki ilanlar (Yeniden dene), alarmlar, denetim kaydı, "Destek kaydını kopyala".
- Form: emlak türlerinde "Taşınmaz maliki yabancı uyruklu mu?" (`details.yabanciUyruklu`, Evet → `yabanciUyrukluDogrulama:true`). `tasinmazId` = `details.tasinmazNo`
  (tam rakam; maskeli değerden kısmi numara üretilmez) — EİDS `tasinmazId` ile aynı numara olduğu VARSAYIMDIR, ilk canlı denemeden önce teyit et.
- Uçlar (yönetici): `GET /api/admin/eids/status` · `POST …/retry` · `POST …/submit` · `POST …/test` (yalnız mock). Kullanıcıya dönük tetikleme (ilan gönderilince
  otomatik sorgu), `eids_kullanici_kodu` alımı (GetKullaniciKodu) ve durum makinesinin `status` ile birleşmesi ONAY BEKLİYOR. `eidsCheck` herkese açık çıktıdan `pub()` ile düşer.

## EİDS CANLIYA HAZIRLIK — kimlik + taşınmaz + araç + yayın kuralı (8 Ara 2026) — ÖNCEKİ EİDS BÖLÜMLERİYLE ÇELİŞKİDE BU ESASTIR
Sözleşme ve alan adları: `docs/eids-sozlesme.md`. `EIDS_MODE` varsayılan **mock**; canlıya KULLANICI geçirir. Testlerde canlı adrese istek YOK.
- ENV (yalnız ENV; koda/loga/repoya yazılmaz): `EIDS_MODE` · `EIDS_FIRMA_KODU` · `EIDS_API_USER` · `EIDS_API_PASS` (eski `EIDS_BASIC_*` de okunur) ·
  `EIDS_GSM_FORMAT` (10|11|12; GetKullaniciKodu `gsmNo` biçimi, dokümanda yok → ilk canlı testte ayarlanır) · `SMS_API_USER` · `SMS_API_PASS` · `SMS_SENDER` ·
  `LISTINGS_PUBLISH_ENABLED` (ana anahtar). Adres geçersiz kılma: `EIDS_API_URL`, `EIDS_ARAC_URL`, `EIDS_KULLANICI_URL`, `EIDS_HEALTH_URL`, `EIDS_OTURUM_URL`.
  Yalnız test: `EIDS_ALLOW_MOCK_PUBLISH=1`, `SMS_TEST_ECHO=1` — CANLIDA TANIMLAMA.
- YAYIN KURALI — TEK KAPI (`server.js publishIfEligible`; `status = "active"` ataması YALNIZ orada): ana anahtar açık + EİDS olumlu yanıtı (`eidsCheck.state=ONAYLI`) +
  `publishUntil` geçmemiş + segment emlak/vasıta. Yönetici "approve" her zaman 403 (`eidsOnly`); yönetici ön incelemesi YOK (işletme kararı), sonradan müdahale:
  şikayet, Yayından Kaldır, "Yetki düştü". `PUBLISH_ENABLED` = `LISTINGS_PUBLISH_ENABLED=true` VE (`EIDS_MODE=live` ya da test bayrağı): mock onayıyla canlıda yayın OLMAZ;
  mock modda alınmış ilan onayı (`eidsCheck.mode`) ve kullanıcı kodu (`eidsVia`) canlıda geçersiz sayılır. "Diğer" segmenti: yayın KAPALI (taslak kalır).
  Sahipsiz (yönetici şifresiyle girilen) ilan yayına giremez.
- TELEFON (`sms/index.js`): SMS-OTP (6 hane, 5 dk, 5 deneme, 60 sn bekleme, saatte 5; yalnız HMAC özeti bellekte). SAĞLAYICI SEÇİLMEDİ: mock gerçek SMS göndermez;
  `EIDS_MODE=live` iken sağlayıcı "unconfigured" olur ve kod isteği hata verir → canlıdan ÖNCE `LiveSmsProvider` yazılmalı (`// TODO sağlayıcı`).
  Telefon değişirse `phoneVerified` ve EİDS kimliği düşer. Uçlar: `POST /api/my/phone/otp|verify`.
- KİMLİK (Faz 1, `eids/identity.js`): `POST /api/eids/start` (telefon doğrulanmış olmalı; tüzelde VKN) → tek kullanımlık state + sitenin TEK çerezi
  `eids_state` (Path=/eids, 10 dk, HttpOnly, SameSite=Lax, https'te Secure) → `https://eids.ticaret.gov.tr/oturum?firmaKodu=…[&vergiNo=…]` (mock'ta doğrudan
  `/eids/callback?...yetkiKodu=mock-…`). `GET /eids/callback` (YOL SABİT): state çerezi → üye; `durum=Basarili` ise HEMEN `GetKullaniciKodu`
  (`{yetkiKodu, vergiNo|null, gsmNo}`, 30 sn, tekrar yok; yanıtta `hataKodu/hataMesaji` VE `islemSonucKodu/islemSonucMesaji` okunur) → `user.eidsKullaniciKodu` +
  `eidsVerifiedAt` → 302 `/hesabim?eids=ok` (`/hesabim` → `hesap.html`). Hata: `/hesabim?eids=hata&kod=TB-000N|OTURUM|DURUM|TELEFON|HTTP-401|GENEL…`; TB metinleri
  `config.eids.identityErrors` (Bakanlık dokümanından BİREBİR, değiştirme). Ad/soyad ve T.C. kimlik no SAKLANMAZ; kullanıcı kodu hiçbir API yanıtında dönmez.
  Hesap türü `accountKind` gercek|tuzel + `vergiNo` (API'de yalnız `vknMasked`); bunlar değişirse kimlik düşer. Doğrulama gelince üyenin bekleyen ilanları kendiliğinden sorgulanır.
- TAŞINMAZ (V2.3) + ARAÇ (V2.2, `eids/arac.js`; ERR-100 alan/firma, ERR-200 → yeniden kimlik, ERR-300 → red, ERR-400 VKN): ilan kaydedilince `requestPublish()` arka planda
  sorgu açar (kullanıcı beklemez). Olumlu yanıtta `applyEidsData()` konumu (il, ilçe, mahalle, ada, parsel) ya da aracı (marka, ticari ad, model yılı) ilana yazar ve
  `eidsLock`'a alır; `keepLocked()` üye/yönetici düzenlemesinde bu alanları korur. `publish_until = min(config.eids.defaultListingDays (30), EİDS ilanSuresi)`.
  Araçta plaka `details.plaka` (herkese maskeli: `pub()`); araç sorgusu bireysel dahil HERKESE uygulanır (gerçek kişide vergiNo null).
  401/403/404 → yöneticiye alarm + kullanıcıya yalnız GENEL mesaj. Düzenleme durumu değiştirmez; taşınmaz no / plaka değişirse ilan yayından çekilir ve YENİ sorgu açılır.
  `POST /api/my/action {action:"eids-submit"}` = yeniden dene / ilanı yenile (her zaman yeni sorgu).
- İLAN DURUMLARI (`eidsCheck.state`): EIDS_BEKLIYOR · ONAYLI · REDDEDILDI · KULLANICI_KODU_GEREKLI · HATALI_ALAN · SURESI_DOLDU · YETKI_DUSTU · DOGRULAMA_GEREKLI
  (`status` yine active|pending|rejected). `expirePublished()` saatlik: süresi dolan ilan `rejected` + SURESI_DOLDU (silinmez). Yönetici: `GET /api/admin/eids/find?q=`
  (ilan no / taşınmaz no / plaka) + `POST …/revoke` = "Yetki düştü" (Bakanlık iptal e-postaları).
- ADMIN "EİDS durumu": `GET …/status` (modlar, yapılandırma var/yok — DEĞER ASLA dönmez), `POST …/health`, `POST …/conntest` (sahte kullanıcı koduyla taşınmaz sorgusu:
  ERR-002 = bağlantı tamam, 401 = şifre hatalı, 403/zaman aşımı = IP yetkisi yok), `GET …/egress-ip` (Bakanlığa bildirilecek çıkış IP'si). Mock'ta canlıya istek atılmaz.
- ELLE BELGE AKIŞI (emlak ofisi izin ekranı) YENİ İLANLARDA KALDIRILDI; eski `listing.eids` kayıtları ve belgeleri saklanır. `adminAutoPublish`, "✓ Yayınla" yok.
- GEÇİŞ: `node tools/eids-migrate.js [--uygula] [--data=…]` (varsayılan dry-run; EİDS onaysız yayındaki ilanları `pending` + DOGRULAMA_GEREKLI yapar, önce yedek alır,
  hiçbir ilanı silmez; SUNUCU KAPALIYKEN çalıştır). LOG/KVKK: `eids-audit.jsonl` beyaz liste (zaman, HTTP, ERR, maskeli kullanıcı kodu, taşınmaz no/plaka, ilan no);
  yetkiKodu, OTP, Authorization, parola, tam VKN, gövde hiçbir yere yazılmaz. TEST: `npm test` = smoke + eids + identity + arac.
