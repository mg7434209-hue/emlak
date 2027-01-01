# CLAUDE.md — İlan AI

> Repo kök dizinindedir; Claude Code her oturum başında otomatik okur. Ayrıntılar `@docs/…` ile içe aktarılır;
> bir kuralı değiştirince İLGİLİ docs dosyasını da güncelle. Çelişkide tarihi daha yeni olan kural esastır.

## Proje
İlan AI (www.ilanai.info): **yapay zekâ destekli ilan platformu** — taşınmaz (`segment: "emlak"`) + araç (`"vasita"`), satılık/kiralık;
"diğer" segmenti var ama YAYINI KAPALI (işletme kararı, 8 Ara 2026). İşleten: Gespa Enerji San. Tic. Ltd. Şti. (künye `config.company`).
Çok sayfalı statik site: saf HTML + CSS + Vanilla JS; Node sunucu `server.js` (Railway; bağımlılık yalnız `@anthropic-ai/sdk`, AI İlan Stüdyosu
görsel analizi için, anahtar yoksa yüklenmez). `npm start` → `visitor-server.js` (ziyaretçi sayacı) → `server.js`.
Depolama JSON dosyaları `DATA_DIR`'de (Railway Volume ŞART; yoksa her dağıtımda üyeler/ilanlar/belgeler silinir).

**YAYIN = YALNIZ EİDS.** İlan, Ticaret Bakanlığı EİDS yetki sorgusu olumlu sonuçlanınca yayına girer; yönetici dahil kimse elle yayına alamaz.
Ana anahtar `LISTINGS_PUBLISH_ENABLED=true` + `EIDS_MODE=live` olmadan yayın KİLİTLİ. Ayrıntı: @docs/eids.md

Sayfalar (kök dizinde, `.html` uzantılı): `index.html` (ana sayfa) · `ilanlar.html` (filtreli liste, `?q=` doğal dil, 24'lük sayfalama) ·
`ilan.html?id=` (detay; EİDS rozeti, mesaj formu, benzer ilanlar) · `ilan-ver.html` (stüdyo + kategori sihirbazı + form; üyelik ister) ·
`giris.html` · `sifre-sifirla.html` (e-postadaki bağlantıyla yeni şifre; noindex, robots'ta engelli) · `hesap.html` (Hesabım: ilanlarım · mesajlarım · aramalarım · hesap bilgileri + Doğrulamalar; `/hesabim` buraya 302) ·
`favoriler.html` · `magaza.html?u=` (satıcı profili, sunucuda ön işlenir) · `ihaleler.html` `ihale.html?id=` `ihale-olustur.html` `ihale-yonetim.html` ·
`rehber.html` (Yardım ve İletişim, SSS + FAQPage JSON-LD) · `eids.html` (emlakçı/malik EİDS rehberi) · `kvkk.html` `kullanim-kosullari.html`
`cerez-politikasi.html` (taslak, hukukçu onayı gerekir) · `404.html` · `admin.html` (menüde yok, robots'ta engelli) ·
`stil-rehberi.html` (bileşen başvuru sayfası: renk rolleri, düğmeler, çipler, form alanları, kart; menüde yok, noindex, robots'ta engelli, sitemap dışı).
TANITIM (AÇILIŞ) SAYFALARI, dizine AÇIK; sayılar/adımlar/hazırlık listesi/SSS şeması `build-seo.js hydrateLanding` ile config'ten ve görünen sorulardan (`LANDING_PAGES`; metni elle düzeltme, build ezer); footer bağlantıları TÜM sayfalarda + `build-seo.js` iskeletinde:
`emlak-ofisleri.html` (emlak ofisleri ve galeriler; CTA `giris.html?kayit=1&tip=emlak_isletmesi|galeri&next=ilan-ver.html`) ·
`ucretsiz-ilan-ver.html` (bireysel ilan veren ve reklamdan gelen ziyaretçi, "ücretsiz ilan ver" aramaları; CTA `giris.html?kayit=1&next=ilan-ver.html`; her cümlenin kod/config dayanağı docs/seo-aeo.md "Açılış sayfası"nda, "ücretsiz" sözünün dayanağı testte).
EİDS REHBER KÜMESİ (dizine açık, arama trafiği için; ayrıntı docs/seo-aeo.md "EİDS rehber sayfaları"): `eids-hata-mesajlari.html` (TB/ERR mesajları, kararlı çapalar) · `tasinmaz-numarasi.html` (taşınmaz no + plaka) · `emlakci-malik-eids-izni.html` (malik izni). Statik sayfa, sayfa JS'i YOK; Bakanlık/hata metinleri `build-seo.js hydrateGuide` ile config ve `eids/*.js`'ten basılır — metni elle düzeltme.
KALDIRILDI (server.js GONE → 301): `degerleme.html`, `asistan.html`, `bolge-fiyatlari.html`.
Nav: Ana Sayfa · İlanlar · İhale · Favoriler · + İlan Ver (CTA); oturum bağlantısı, ✉ Mesajlar ve hesap menüsü `app.js injectAuthLink()`
ile ENJEKTE edilir (sayfalara elle eklenmez). Footer: Ücretsiz ilan ver · Emlak ofisleri ve galeriler · Yardım ve İletişim · e-posta · yasal bağlantılar · `<!-- COMPANY -->` künyesi (build doldurur).
SOSYAL PROFİLLER: `config.company.social` (instagram, tiktok, facebook, youtube, x; şimdilik BOŞ) doluyken `app.js injectSocial()` alt bilgiye ikonlu bağlantı ENJEKTE eder
(sayfalara elle eklenmez) ve sunucu site şemasının `sameAs` alanına ekler; tek kural `EMLAK.socialLinks` (config.js: yalnız https + platformun alan adı + profil yolu). Boşken hiçbir şey çizilmez.
Nav/footer değişince TÜM sayfalarda + `build-seo.js` iskeletinde güncelle.
TELEFON (≤ 760 px) alt sekme çubuğu da ENJEKTE edilir (`app.js injectTabBar()`, `.tabbar`): Ana Sayfa · Ara · İlan Ver (`--cta`) ·
Favoriler (sayaç) · Hesabım (oturum yoksa `giris.html`; okunmamış mesaj rozeti). `admin`, `ihale-yonetim` ve `ilan-ver` sayfalarında YOKTUR
(`NO_TABBAR`); hamburger menü kalan bağlantılar için durur. Ayrıntı: aşağıda "Telefon görünümü".

## Ana sayfa (`index.html`)
İki kolonlu açılış: solda başlık + arama kutusu (segment sekmeleri, `#aiQuery` doğal dil, `#aiMic` sesli arama, örnek çipler; form
`ilanlar.html?q=` ile JS'siz de çalışır), sağda `#heroShow` (yayındaki en iyi fotoğraflı ilan büyük kart; yoksa lacivert karşılama paneli —
statik metin kilitli durumu anlatır, yayın açıkken `sayfa-anasayfa.js` "yayına hazırla" diline çevirir). Altında YALNIZ tek ilan akışı `#homeFeed`
(`home.js feedOf()`; sunucu `renderHomeHtml()` AYNI sırayı botlar için basar) ve `#catGrid` + `#regionGrid` bağlantıları. Yeni vitrin bölümü
EKLEME. Kategori kartları dizisi `sayfa-anasayfa.js pageIndex()` ve `server.js renderHomeHtml` içinde AYNIDIR. Üst duyuru bandı (`initLaunchBar`,
`config.launch`) yayın kilitliyken görünür.
TUZAK: `<link rel="icon">` satırındaki tırnak bozulursa `<body data-page>` yutulur (favicon artık `assets/img/favicon.svg` dosyası).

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
- Kategori kartları listesi `sayfa-anasayfa.js pageIndex()` ve `server.js renderHomeHtml`
  içinde AYNI dizidir — birini değiştirirsen diğerini de değiştir. "diger"
  türlerinde kart başlığına "Satılık/Kiralık" öneki YAZILMAZ.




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
- Ana sayfa bölge kartları (hem `sayfa-anasayfa.js` hem `renderHomeHtml`) aynı kanonik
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
- `assets/app.js`    — arayüz ÇEKİRDEĞİ (her sayfa yükler, ~58 KB): ortak yardımcılar, chrome (`initChrome`, `injectAuthLink`,
  `initLaunchBar`), `EMLAK.ui` pencereleri, kart/görsel (`cardHTML`, `thumbHTML`), EİDS ortakları, fotoğraf yükleme, türe özel alanlar
  (`renderKindFields`), ilan düzenleme penceresi (`openListingEditor`) ve `<body data-page="...">` yönlendiricisi.
- YAYIN YOLCULUĞU (18 Ara 2026; çekirdekte, `EMLAK.app`): TEK beş adımlı çizgi (Telefon doğrulama → e-Devlet kimliği → İlan bilgileri →
  EİDS yetki sorgusu → Yayında; adlar `config.eids.journey`, adım sözcükleri `stepWords`). `journeySteps(ctx)` gerçek durumdan üretir,
  `journeyHTML(steps, {compact})` çizer (ilan-ver kartı, gönderildi ekranı, Hesabım › Doğrulamalar, İlanlarım satırında mini). Başka çizgi YAZMA.
  İLAN DURUMU DÖRT AİLE: `config.eids.states` (sunucu durumu → aile `tamam|sizde|sirada|durdu` + etiket + neden + tek birincil eylem);
  `listingState(l, ctx)` çözer, `stateChipHTML` / `EMLAK.chip(aile, etiket)` basar. Üyeye görünen her yerde bu tablo kullanılır; teknik
  etiket (`eidsStateInfo`) yalnız yönetim panelinde. Yeni sunucu durumu = tabloya satır + ui testindeki eşleme. "Yayında" sözü YALNIZ
  `status === "active"` iken; gönderim sonrası ekranın adı "Gönderildi". Ortaklar: `createOtp()` (SMS kodu; Hesabım ve ilan-ver aynı kod),
  `openOwnerNote()` (malike ileti: `config.eids.ownerNote`, metin eids.html adımlarıyla AYNI; `wa.me/?text=` + kopyala), `ilanDraft`
  (localStorage `emlakai.ilanDraft`: form alanları, FOTOĞRAFSIZ, taşınmaz no/plaka dahil; yalnız o cihaz, `draftDays` sonra silinir), `siteStatus()`.
- `assets/sayfa-*.js` — SAYFA KODU (17 Ara 2026 bölmesi; her HTML çekirdek + YALNIZ kendi dosyasını yükler, `app.js`'ten SONRA):
  `sayfa-anasayfa.js` (index) · `sayfa-ilanlar.js` (ilanlar + kategori rotaları) · `sayfa-ilan.js` (detay) · `sayfa-ilan-ver.js` (stüdyo,
  sihirbaz, form; en büyüğü) · `sayfa-giris.js` · `sayfa-sifre.js` (sifre-sifirla) · `sayfa-hesap.js` · `sayfa-magaza.js` · `sayfa-favoriler.js` · `sayfa-admin.js`.
  Her dosya tek IIFE'dir: ortak yardımcıları `const { … } = EMLAK.app;` ile alır (YENİ GLOBAL AÇMA) ve kendini
  `EMLAK.app.pages["<data-page>"]` olarak kaydeder. Birden çok sayfanın kullandığı kod çekirdekte kalır; sayfa dosyasının ihtiyaç duyduğu
  yeni çekirdek yardımcısı `app.js` sonundaki `EMLAK.app = { … }` listesine eklenir. Yeni sayfa = yeni `sayfa-x.js` + HTML'de `app.js`'in
  hemen altına `<script>` (test `seo.test.js` bağlantıyı denetler; bağlanmazsa sayfa SESSİZCE boş kalır). Sayfa kodu çekirdek
  değişkenine yazmaz; bir sayfa başka sayfanın işlevini çağırmaz.
  İlan listesinde: aktif filtre çipleri (`#activeChips`, tek tek kaldırılır),
  "Aramayı Kaydet" (üye girişinde görünür), "son gezdiğiniz ilanlar"
  (localStorage `emlakai.recent`, 8 kayıt). Detayda: fiyat geçmişi grafiği
  (`priceHistory` varsa), satıcının diğer ilanları ve mağaza bağlantısı.
- `assets/style.css` — tasarım sistemi (CSS değişkenleri, açık/koyu tema).
  **PALET TEK KAYNAKTAN — emlak ilan portalı teması (16 Kas 2026)**: renkler yalnız `style.css`
  `:root` (açık) ve `html[data-theme="dark"]` bloklarındadır. Açık: ana #1554B8 · koyu lacivert
  #0F2440 (`--navy`: üst bant, karşılama paneli) · CTA #D2450D (`--cta`; istenen #D9480F beyaz
  yazıda 4,30:1 kaldığı için 4,57:1'e koyulaştırıldı) · doğrulama yeşili #15803D (`--verified`,
  YALNIZ EİDS rozeti/başarı) · zemin #F5F7FA · kart #FFF · çizgi #E2E8F0 · ikincil metin #5B6B7F.
  Koyu: zemin #0B1524 · kart #13233A · ana #5B9BFF · CTA #FF7A3D. Dolu renk üstü yazı `--on-color`
  (açıkta beyaz, koyuda lacivert). `--accent` = `--primary` takma adıdır.
  ROLLER (17 Ara 2026): `--ai` mor #8A22BF / koyu #D6A4FF + zemin `--ai-bg` (YALNIZ yapay zekânın ürettiği ya da çıkardığı şey) ·
  `--border-strong` #7D8DA3 / koyu #6F86A6 (form alanı sınırı; kartta ≥ 3:1 — `input, select, textarea` bunu kullanır, `--border`
  yalnız ayırıcı çizgidir) · açık zeminler `--verified-bg` (#EAF8EF; istenen #E7F6EC'de yeşil 4,49:1 kaldı) · `--info-bg` (ana mavi
  yazının zemini) · `--danger-bg`. KURAL: yeşil yalnız EİDS/başarı, mor yalnız AI, kırmızı yalnız hata/geri dönüşsüz işlem, turuncu
  yalnız İlan Ver/Teklif Ver; renk tek başına anlam taşımaz (simge + sözcük). Rol çiftlerini `tests/kontrast.test.js` denetler
  (metin ≥ 4,5:1, alan sınırı ≥ 3:1, iki tema); palete rol eklersen çiftini teste yaz.
  `--deal` HÂLÂ `--verified` takma adı: fiyat yargısı (AI çıkarımı, `--ai` olmalı) dışında ~25 başarı durumunda da kullanılıyor
  ("Yayında", `.eids-ok`, `.license-line`, onay tikleri…); başarı kullanımları `--verified`'a taşınmadan `--ai` yapma, hepsi mor olur.
  ÇİPLER: kaynak dili `.src-chip` + `.src-resmi|.src-beyan|.src-ai` (köşeli), durum `.state-chip` + `.st-tamam|.st-sizde|.st-sirada|
  .st-durdu` (hap); JS'te `EMLAK.chip("resmi")` / `EMLAK.chip("tamam", "Yayında")` (config.js `EMLAK.CHIPS`: sınıf + simge + sözcük
  tek yerde). Örnekler `stil-rehberi.html`; oradaki statik işaretleme `EMLAK.chip()` çıktısıyla AYNI olmalı (ui testi denetler).
  İLK BOYAMA: `assets/erken.js` (sunucu `sendHtml` stilden önce ekler, repodaki HTML'e yazılmaz) temayı ve `data-uye="yok"`u yazar; beyaz
  parlamayı ve İlan Ver'de stüdyo → üyelik kapısı kaymasını önler. Türkçe harfler (ĞğİŞş₺) `inter-turkce-wght-normal.woff2`'de (3 KB); 85 KB'lik latin-ext yalnız başka dilin harfi geçerse iner.
  YAZI TİPİ: Inter kendi sunucumuzdan (`assets/fonts/`, değişken ağırlık woff2: latin + turkce + latin-ext; `@font-face` style.css başında,
  lisans `LICENSE-Inter.txt`). Dış yazı tipi/CDN YOK. `.woff2` bir yıl önbellekte: dosya değişirse ADI da değişmeli.
  KREM, ALTIN VE BRONZ
  YOKTUR, geri ekleme; ana sayfa koyu temayı DA izler (eski "açık kalsın" tercihi kalktı).
  "+ İlan Ver" / "Ücretsiz ilan ver" = `.btn.cta`; "İlanları bul" = ana renk. Sayfalara, JS'e ve
  `home.css`'e sabit renk (hex) YAZMA — `var(--…)` kullan; WhatsApp düğmesi de `btn ghost`
  (yeşil yalnız EİDS/başarıda). Yer tutucu ilan görseli düz `var(--navy)` + tür çizgi ikonu.
  İKONLAR: emoji YOK; `EMLAK.icon("ad")` (config.js `EMLAK.ICONS`) satır içi SVG üretir,
  yeni ikon = oraya bir satır. Kontrast taraması: 13 sayfa × 2 tema, metin ≥4,5:1 (büyük ≥3:1).
  Portal stilleri: `.hero-portal`, `.stat-strip`, `.portal-layout`, `.cat-tree`,
  `.portal-sec`, `.region-grid`, `.tool-grid`.
- TELEFON GÖRÜNÜMÜ (≤ 760 px, 18 Ara 2026): kuralların HEPSİ `style.css` sonundaki "TELEFON" bölümündedir (`@media screen and
  (max-width: 760px)`; `home.css` ve `ihale.css` kendi sınıfları için aynı koşulla birer blok taşır). Masaüstü (≥ 1024 px) etkilenmez;
  1440 px ekran görüntüleri değişiklik öncesiyle piksel düzeyinde karşılaştırıldı.
  * ALT ÇUBUKLAR: `.tabbar` (sabit, 57 px) ve yalnız ilan detayında onun hemen üstünde `.actbar` (61 px; `sayfa-ilan.js`). Gövde
    `has-tabbar` / `has-actbar` sınıflarıyla `--tabbar-h` / `--actbar-h` kadar alt boşluk alır; `.toast` çubukların üstünde durur;
    `.modal-back` açıkken çubuklar gizlenir. Yeni sabit alt öğe eklersen bu iki değişkeni kullan. Güvenli alan: `env(safe-area-inset-*)`
    (`injectTabBar` meta viewport'a `viewport-fit=cover` ekler; gövde yatay payı alır).
  * İLAN DETAYI SIRASI: galeri → fiyat → EİDS rozeti → öne çıkan bilgiler (`.key-facts`, en çok 4 madde; `sayfa-ilan.js keyFacts()` =
    `server.js keyFacts()`, yalnız ilanın dolu alanları) → açıklama → künye → satıcı → güvenlik → mesaj formu → diğer ilanlar. Yan kart
    `.sc-group` gruplarına bölünmüştür (`sc-head` · `sc-seller` · `sc-safety` · `sc-credit`): masaüstünde görünmez sarmalayıcı, telefonda
    `display: contents` + `order`. Yan karta yeni öğe eklersen bir gruba koy. İletişim çubuğu: Ara (`#callBtn` ile AYNI aç-sonra-ara
    kuralı) · WhatsApp · Mesaj; telefon gizliyse yalnız Mesaj; kendi ilanında ve önizlemede yok.
  * DOKUNMA HEDEFİ ≥ 44 × 44 px: düğme, alan, sekme, menü öğesi, tıklanır çip, kalp düğmesi (görünen daire aynı, dokunma alanı 44).
    Kapsam dışı: cümle içi bağlantı, kırıntı, alt bilgi bağlantısı. Yeni tıklanır bileşeni bölümdeki seçici listesine ekle.
  * YAZI ÖLÇEĞİ: gövde 16 px · ikincil metin 14 px · rozet, sekme ve adım etiketi 12 px; 12 px altı YOK. Satır içi `font-size` YAZMA
    (telefon bölümü ezemez); sınıf ver ve listeye ekle. `tests/ui.test.js` 390 px'te dört sayfada 44 px ve 12 px kurallarını denetler.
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

## Önbellek tuzağı ve yayın izin listesi (tekrar düşme)
- VARLIK DAMGASI SUNUM ANINDA (17 Ara 2026): `server.js stampAssets()` HTML'i gönderirken (`sendHtml` + 404 sayfası) `assets/*.js|css`
  bağlantılarına `?v=<içerik özeti>` ekler; özet dosya başına önbelleklidir (boyut/mtime değişince yenilenir). REPODAKİ HTML DAMGASIZDIR:
  `?v=` yazma, `npm run build` kalanı siler (test denetler). JS/CSS değişince HTML'e dokunmak GEREKMEZ (eskiden her değişiklik tüm HTML'leri
  değiştirip dalları çakıştırıyordu). Damgalı istek `immutable` 1 yıl; damgasız `.js/.css/.json/.txt` `no-cache` + ETag. HTML'i `sendHtml`
  dışında bir yoldan gönderirsen `stampAssets()`'ten geçir; yoksa ziyaretçi yeni HTML + önbellekteki eski JS ile kalabilir.
- `isPublicPath`: yalnız kökteki `.html .txt .xml .ico .webmanifest` ve `assets/` servis edilir; `data/`, `eids/`, `sms/`, `tools/`, `docs/`,
  `tests/`, sunucu kodu ve nokta ile başlayan yollar 404 (test denetler). Yeni yayın klasörü eklersen izin listesine yaz.

## Değişmez kurallar
- TEK KAYNAK `assets/config.js`; sayfalara/JS'e sayı, metin kuralı, renk gömme. Renkler yalnız `style.css` değişkenleri; emoji YOK (`EMLAK.icon`).
- Şifre/anahtar YALNIZ ENV (`ADMIN_PASS`, `SESSION_SECRET`, `EIDS_*`, `SMS_*`, `SMTP_*`, `ANTHROPIC_API_KEY`); koda, loga, repoya YAZILMAZ.
- E-posta (`mail.js`): yalnız üç hizmet iletisi (şifre sıfırlama, yeni mesaj, kayıtlı arama bildirimi); pazarlama/duyuru YOK. Ayar yoksa
  hiçbir yer "gönderildi" demez. Günlüğe tam adres, jeton, gövde yazılmaz. Ayrıntı docs/uyelik-yonetim.md "E-POSTA".
- KVKK: T.C. kimlik no ve e-Devlet ad/soyadı SAKLANMAZ; ham IP saklanmaz (tuzlu özet); taşınmaz no / plaka herkese MASKELİ (`pub()`);
  yeni herkese açık ilan çıktısı `pub()`'dan geçer. Yeni veri toplarsan `kvkk.html`'i de güncelle (yurt dışı aktarım: Railway, isteğe bağlı Anthropic).
  Site TEK bir zorunlu çerez kullanır: `eids_state` (e-Devlet dönüşü, 10 dk, HttpOnly); başka çerez/analitik yok (`cerez-politikasi.html`).
- Uydurma YOK: rakam, tarih sözü, mevzuat iddiası, yorum, sağlayıcı adı yazılmaz. AI/EİDS doğrulaması olmadan "doğrulandı" denmez.
  `config.marketData.enabled=false`: kaynaksız piyasa verisi (değerleme, fiyat etiketi, trend, kredi, bölge fiyatları) GÖSTERİLMEZ; gerçek kaynak
  gelmeden açma.
- Hiçbir kullanıcı verisi silinmez: ilan "yayından kaldırma" = `rejected`; toplu değişiklik betikleri önce dry-run ve yedek.
  Veri dosyaları YALNIZ `depo.js` (`DEPO.read/write`) ile okunur/yazılır: okunamayan dosyanın üstüne yazılmaz, `.bak` yüklenir, o da yoksa sunucu açılmaz.
- İstemci adresi YALNIZ `clientIp(req)` ile alınır (X-Forwarded-For'un sol ucu güvenilmez). Yönetici dahil hiçbir düzenleme / yedekten yükleme EİDS kapısını aşamaz;
  yönetimin kaldırdığı (`adminRemoved`) ilan sahibinin düzenlemesiyle geri gelmez. Ayrıntı: docs/uyelik-yonetim.md "GÜVENLİK VE VERİ GÜVENLİĞİ".
- Marka **İlan AI** (eski EmlakAI); localStorage `emlakai.*` anahtarları ve global `EMLAK` bilerek DEĞİŞMEDİ.
- Alan adı: `config.seo.siteUrl` = `https://www.ilanai.info` (canonical/OG/sitemap buradan; değişirse `npm run build`).
  `HOST_OK` ve `ilanai.info → www` 301 hazır.

## Canlıya alma
- Railway varsayılan dal `claude/ai-real-estate-platform-89ai1h`'dan yayın yapar; özellik dalları birleştirilmeden canlıya çıkmaz.
- Buluttaki Claude Code dış sitelere erişemez (egress kısıtı); dış veri gerekiyorsa dosya olarak repoya ekle. Canlı EİDS/SMS'e testte istek ATILMAZ.

## Çalıştırma & test (commit öncesi)
- `npm test` = `tests/smoke.js` (sunucuyu geçici veriyle açar) + `tests/guvenlik.test.js` (güvenlik ve veri güvenliği) + `tests/eids.test.js` + `tests/identity.test.js` + `tests/arac.test.js` + `tests/seo-ilan.test.js` (yayında ilanla: bağlantılar, marka sayfaları, görseller). Birleştirmeden önce yeşil.
- `npm run build` → SEO çıktıları + künye/canonical eşitleme (varlık damgası YAZMAZ, kalanı siler); `npm start` → build + sunucu (http://localhost:3000).
- `npm test` ayrıca `tests/ihale.test.js`, `tests/seo.test.js`, `tests/kontrast.test.js` (palet rol çiftleri, tarayıcısız), `tests/mail.test.js`
  (e-posta; sahte SMTP 127.0.0.1). Arayüz: `npm run test:ui` (`tests/ui.test.js` + `tests/ui-mail.test.js`, Playwright; yoksa atlanır) — sayfalar açık/koyu ×
  1280/390 px hatasız ve taşmasız, OTP → e-Devlet → EİDS yayını + rozet, TB hata metni, yönetim (Yayınla yok, Yetki düştü), üye CSV,
  tarayıcı alert/confirm/prompt kutusunun HİÇ açılmaması (yeni kod `EMLAK.ui.notice/confirm/prompt` kullanır), belge tespiti,
  yayın yolculuğu (yeni üye 390 px: yerinde OTP → e-Devlet → ilan-ver'e dönüş, gönderildi ≠ yayında, durum → aile eşlemesi, Hesabım satırları),
  telefon (390×844): detayda fiyat ilk ekranda + sıra, iletişim çubuğu, alt sekme çubuğu, 44 px dokunma hedefleri;
  ui-mail: şifremi unuttum → e-postadaki bağlantıyla yeni şifre → giriş, e-posta tercihleri, yönetimde E-posta kartı.
- Görsel değişiklikte ayrıca ekran görüntüsüyle bak (kontrast ≥ 4,5:1).

## Ayrıntılı belgeler
- EİDS, SMS-OTP, yayın kuralı, ENV listesi: @docs/eids.md (kurulum sözleşmesi: `docs/eids-sozlesme.md`)
- İlan verme, türe özel alanlar, fotoğraf kotası (hesap türüne göre) ve KÜÇÜK GÖRSEL (`u/<ad>.t.<ux>`, kartlar `EMLAK.thumbOf` kullanır), AI İlan Stüdyosu: @docs/ilan-verme.md
- Üyelik, mesajlaşma, şikayet, satıcı gizliliği, yönetim paneli, künye, üye çağrısı bandı, e-posta: @docs/uyelik-yonetim.md
- SEO/AEO, kategori rotaları, `build-seo.js`: @docs/seo-aeo.md
- İhale: @docs/ihale.md
- Vitrin (öne çıkarma paketleri: Ana Sayfa Vitrini, Üst Sıra; tanıtım döneminde ücretsiz, fiyat yazılmaz): docs/uyelik-yonetim.md "VİTRİN"
- İlan denetim yardımcısı (şüpheli ilanı YALNIZ yöneticiye işaretler; durum/yayın/sahip bildirimi değiştirmez; `ai-denetim.js`, `l.mod` herkese/üyeye gitmez): docs/uyelik-yonetim.md "İLAN DENETİMİ"
- Ölçek ölçümü ve JSON deposunun sınırları (`tools/olcek-olcum.js`, ilan hız sınırı üye başına, `config.limits`, `GET /api/listings` önbelleği): @docs/olcek.md
- BÜYÜME (paylaş + QR kod, çerezsiz ziyaret kaynağı sayacı `?k=`, IndexNow, `GUNLUK-OZET` günlük satırı; `buyume.js`, `assets/paylas.js`, `assets/qr.js`): docs/uyelik-yonetim.md "BÜYÜME"; IndexNow ve landing: docs/seo-aeo.md "Büyüme"
- Açık işler listesi: `docs/eksikler.md`
