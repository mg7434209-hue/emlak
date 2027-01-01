# SEO / AEO — ön işleme, kategori rotaları, build

> CLAUDE.md'den `@docs/seo-aeo.md` ile içe aktarılır.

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
  `#detailRoot` içine okunabilir tam içerik (h1, foto, fiyat, öne çıkan bilgiler `dl.key-facts`, açıklama, künye;
  sıra istemcinin telefonda çizdiğiyle aynı, `keyFacts()` iki tarafta AYNI kural)
  basılır, Product+RealEstateListing (araçta Car) ve BreadcrumbList JSON-LD
  `data-sld` ile eklenir. `app.js` `hasServerLd()` görünce AYNI şemayı tekrar
  enjekte etmez.
- `/ilanlar.html` → yayındaki ilanların statik kart listesi + ItemList JSON-LD +
  ilan sayısını içeren başlık/description.
- `/magaza.html?u=` → satıcı adı, tipi (ofis/bireysel), ilan kartları ve
  RealEstateAgent/Person JSON-LD basılır; `/api/seller?u=` herkese açık profil
  verir (e-posta ASLA dönmez).
- `/` (ana sayfa) → `renderHomeHtml()`: tek ilan akışı (`#homeFeed`, `home.js feedOf()` ile AYNI sıra)
  ile `#catGrid` + `#regionGrid` bağlantıları doldurulur + ItemList JSON-LD. AI sıralaması için
  `assets/ai.js` NODE'DA da yüklenir.
  DİKKAT: `#homeFeed` iskelet kutuları (`home-skeleton`) içerir; doldurma kalıbı TAM olarak onları
  eşleştirir — tembel `[\s\S]*?` ilk `</div>`'i yakalayıp markup'ı bozar (bir kez düştük).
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
`sitemap.xml`, `robots.txt`, `llms.txt` bu betikle
`assets/config.js`'ten ÜRETİLİR (elle düzenleme; kaynak değişince
`npm run build` çalıştırıp çıktıyı da commit'le — `npm start` de önce build
çalıştırır). ALAN ADI TEK KAYNAKTAN: `config.seo.siteUrl` (`https://www.ilanai.info`) değişince
`npm run build` TÜM statik sayfaların `canonical`, `og:url`, `og:image` ve elle
yazılmış JSON-LD `"item"` adreslerini yeniden yazar — HTML'lerde adres ELLE
düzeltilmez. JSON-LD:
Kurum + WebSite şeması sunucuda (`siteJsonLd()`) basılır; FAQPage `rehber.html`'de statik
(görünen `<details class="faq-item">` metniyle AYNI olmalı; soruyu değiştirince JSON-LD'yi de değiştir).
`bolge-fiyatlari.html` artık ÜRETİLMEZ (piyasa verisi kapalı; adres 301). OG görseli:
`assets/img/og.png` (1200×630).
## 17 Ara 2026 — dizin hijyeni ve tutarlılık (tests/seo.test.js denetler)
- **robots.txt:** bir bot yalnız kendi adının geçtiği grubu okur, `*` grubunu YOK SAYAR. Yasak yollar (`/admin.html`, `/hesap.html`,
  `/stil-rehberi.html`, `/eids/`, `/api/`) bu yüzden `build-seo.js` `DISALLOW` ile HER bot grubuna yazılır. Yeni yasak yol = `DISALLOW` dizisine ekle.
- **noindex, follow** (sayfa kullanıcıya aynı görünür; `sendHtml` ayrıca `X-Robots-Tag` yazar): ilanı OLMAYAN kategori/bölge rotası,
  yayında olmayan/bilinmeyen `ilan.html?id=`, geçerli satıcısız `magaza.html`, `giris.html` (statik meta). İlan gelince rota kendiliğinden açılır.
- **Site haritası** noindex sayfa İÇERMEZ (favoriler, giriş, `?u=`'suz mağaza çıkarıldı) — Search Console "noindex ile işaretli gönderilen URL" hatası vermesin.
- **Yayın kuralı metinleri:** AI/SSS metinlerinde "yönetici onayı/incelemesi" YAZILMAZ; doğrusu "EİDS yetki doğrulaması olumlu sonuçlanınca yayına girer"
  (`docs/eids.md`: yönetici ön incelemesi YOK). llms dosyaları, `seoFaq`, `llmsFullTxt`, `rehber.html` (görünen + JSON-LD), ana sayfa description.
- **Önbellek:** `?v=` damgalı `assets/*.js|css` → `public, max-age=31536000, immutable`; damgasız istek `no-cache` + ETag (önbellek tuzağı kuralı korunur).
  Damgayı `server.js stampAssets()` SUNUM ANINDA ekler (`sendHtml` + 404 sayfası; özet dosya başına önbellekli). Repodaki HTML damgasızdır;
  `build-seo.js` damga YAZMAZ, kalmış olanı siler. Statik barındırmada (sunucusuz) damga olmaz.
## 19 Ara 2026 — AEO/SEO denetimi (tests/seo.test.js + smoke.js denetler)
- **Tam plaka herkese açık HTML'e girmez:** ilan sayfasının sunucuda basılan künyesi `details.plaka`'yı `pub()` ile AYNI maskeyle yazar (`07 ABC •••`). Yeni sunucu çıktısı eklersen taşınmaz no / plakayı maskele.
- **Meta description 70–160 karakter:** `listingMetaDesc()` ilanın açıklaması kısaysa ilan özetiyle tamamlar, uzunsa sözcük sınırında keser; kategori/bölge sayfası `clipWords(…,160)`; başlık > 60 ise adet parantezi düşer. Statik sayfalarda açıklama ≤ 160, başlık ≤ 60 (test).
- **Paylaşım etiketleri:** `build-seo.js hydrateSocial()` dizine açık sayfalarda eksik `og:*` + `twitter:card` etiketlerini başlık/açıklamadan ekler (`SOCIAL_PAGES` listesi). Yeni dizine açık sayfa → bu listeye ekle.
- **Şema:** ilan Product/Car'a `sku` (= ilan no) ve geçerli `publishUntil` varsa `offers.priceValidUntil` eklendi; yoksa alan YAZILMAZ. `aggregateRating`/`review` yok (test).
- **Sıkıştırma:** `sendBody()` HTML, sitemap, llms.txt, llms-full.txt, veri akışına brotli (yoksa gzip) + `Vary` + zayıf ETag/304 uygular; statik JS/CSS/JSON/SVG için brotli dosya başına bir kez sıkıştırılıp bellekte tutulur (`BR_CACHE`, ETag değişince yenilenir).
- **Yazı tipi önyüklemesi** (`FONT_PRELOAD`) sunum anında `sendHtml`'de eklenir; repodaki HTML'e YAZILMAZ (damga kuralı gibi). Detaydaki ilk fotoğraf `fetchpriority="high"`, diğerleri `loading="lazy"`.
- **Vitrin:** şema, ItemList ve llms listelerinde sıralama/kalite iddiası yok (ana sayfa ItemList'i "son eklenen" = tarihe göre). Botlara basılan kartlarda ve detay künyesinde "Vitrin ilanı" yerleşim etiketi bulunur (istemciyle uyumlu); `veri/ilanlar.json` her ilanda `vitrin: true|false` taşır; llms-full.txt Vitrin'in yalnız site içi yerleşim olduğunu söyler (fiyat/Google sırası vaadi YOK).
- **llms-full.txt:** `config.marketData.enabled=false` iken "piyasa değerleri bölgesel ortalamadır / ekspertiz" notu yazılmaz.
- **Sitemap:** `changefreq` sayfaya göre (yasal sayfalar yearly); `veri/ilanlar.json` fotoğrafı `photoUrl()` ile (data: URL elenir).

## Büyüme: emlak ofisleri sayfası, IndexNow, `k` parametresi (19 Ara 2026; tests/seo.test.js · tests/buyume.test.js denetler)
- **`emlak-ofisleri.html`** (dizine açık; sitemap, llms.txt, llms-full.txt, `SOCIAL_PAGES`, TÜM footer'lar, `build-seo.js` iskeleti): içerik YALNIZ sitenin gerçekten yaptığı şeylerdir; her cümlenin kod/config dayanağı
  raporda ve docs/uyelik-yonetim.md "BÜYÜME"de. Sayılar `<span data-c="…">` işaretleriyle, beş adım `<!--JOURNEY:START/END-->` arasında, FAQPage + BreadcrumbList `<!--FAQLD:START/END-->` arasında
  `build-seo.js hydrateAgency()` ile her build'de yeniden yazılır (elle düzeltme ezilir). FAQPage metni GÖRÜNEN `details.faq-item` metninden üretilir → ikisi aynıdır (test). Fiyat, üstünlük ya da kanıtsız sayı YAZILMAZ (test arar).
  Başlık ≤ 60, açıklama 70–160, SSS 5–7. Yeni iddia = önce kodda doğrula, sonra yaz; yayın kilidi kapalıysa sayfa JS ile `config.launch.notice` gösterir (statik metin kilitten bağımsız doğrudur).
- **IndexNow** (`buyume.js`): kökte `<32 hex>.txt` anahtar dosyası (anahtar HERKESE AÇIKTIR; `config.indexnow.key`, dosya adı + içerik aynı; değiştirmek için yeni dosya koy, eskisini sil).
  İlan yayına girince / yayından çıkınca (silinen dahil) ilan adresi + sahibinin mağaza adresi kuyruğa girer; ~60 sn gecikmeli, en çok 100 adresle `config.indexnow.endpoint`'e POST edilir
  (`{host, key, keyLocation, urlList}`, host `config.seo.siteUrl`'den). YAYIN KAPISINA DOKUNMAZ: sunucu `status === "active"` kümesini 20 sn'de bir karşılaştırır (önceki durum `DATA_DIR/indexnow-durum.json`;
  yeniden başlatma sırasındaki değişiklikler de yakalanır, ilk kurulumda mevcut durum taban alınır). Etkin: `INDEXNOW=1` ya da Railway ortamı (`RAILWAY_ENVIRONMENT` / `RAILWAY_ENVIRONMENT_NAME` / `RAILWAY_PROJECT_ID` değişkenlerinden biri) VE yayın açık; `INDEXNOW=0` kapatır.
  Hata tek satır günlüğe yazılır (`IndexNow: N adres bildirilemedi (HTTP …)`), yayını geciktirmez/bozmaz. Son sonuç yönetim panelinde Kaynaklar sekmesi. Testler `INDEXNOW_URL` ile YEREL saplamaya gider; gerçek dış adrese istek atılmaz.
- **`?k=<kod>`** (`wa` `kopya` `paylas` `qr`): paylaşılan ilan/mağaza bağlantıları kaynak kodu taşır. CANONICAL, og:url, site haritası ve şemalar HER ZAMAN `k`sız kalır (sunucu bunları istek adresinden değil
  veriden üretir; test denetler); istemci (`app.js captureSource`) sayfa açılınca `k`yı `history.replaceState` ile adres çubuğundan siler.

## EİDS rehber sayfaları (19 Ara 2026) — `eids-hata-mesajlari.html` · `tasinmaz-numarasi.html` · `emlakci-malik-eids-izni.html`
Amaç: ilan veren herkesin karşılaştığı EİDS hata mesajlarını ve "nasıl yapılır" sorularını arayanları üyeliğe/İlan Ver'e getirmek. Slug'lar YAYINLANDI, değiştirme (değişecekse server.js'e 301). Çapalar (`#tb-0001`…`#tb-0005`, `#oturum`, `#err-002`, `#err-004`, `#err-100`, `#arac-err-100|200|300|400`, `#genel-mesaj`) bağlantı olarak paylaşılır, DEĞİŞTİRME.
- KURAL: sayfada repoda kaynağı olmayan hiçbir şey yazılmaz (madde no, tarih, süre, ücret, başka sitelerin davranışı, e-Devlet menü yolu — `eids.html`/config dışında). Test tarih/ücret/mevzuat sözcüğü arar. Yeni bilgi = önce kaynak (config, kod, docs), sonra sayfa.
- ÜRETİM: `build-seo.js hydrateGuide` her build'de yeniden yazar: `<p data-msg="tb:TB-000N|tas:ERR-…|arac:ERR-…|identity:generic">` (TB metni `config.eids.identityErrors`; ERR metni `eids/client.js classify` / `eids/arac.js classifyArac`), `<b data-state>` (config.eids.states etiketi), `<b data-action>` (config.eids.actions), `<span data-c>` (fieldDefs ipucu/etiket/hane sınırı), `<!--OWNERSTEPS-->` + `<!--OWNERNOTE-->` (config.eids.ownerNote). SSS şeması + BreadcrumbList `faqLd()` ile görünen `details.faq-item` metninden (emlak-ofisleri ile aynı mekanizma). Elle yazılan iki mesaj (OTURUM, genel mesaj) testte kaynak dosyayla karşılaştırılır.
- İki yeni hata kodu/mesaj eklersen: `eidsMessages()` + sayfada bölüm + test listesi. Meta açıklamadaki "5–12" `fieldDefs.tasinmazNo.digits` ile testte eşlenir.
- Testler: `tests/seo.test.js` (başlık/açıklama, tek h1, FAQ=şema, TB metinleri config ile BİREBİR, ERR metinleri istemci kodundan, çapalar, bağlantılar çözülüyor, site haritası/llms) ve `tests/ui.test.js` (açık/koyu × 1280/390, 44 px, çapa başlığın altında kalmaz).

## Arama motoru kaydı ve tek adres (21 Ara 2026)
- ÖLÇÜM (Railway HTTP kayıtları, 30 gün): Googlebot yalnız `/`, `index.html`, `giris.html` ve `robots.txt` açtı; `sitemap.xml`'i ve hiçbir ilan sayfasını AÇMADI → site Google Search Console'a eklenmemişti.
  Aynı dönemde botlar `emlak-production.up.railway.app` adresini de tarıyordu (GPTBot site haritasını oradan 30 kez çekti) → yinelenen içerik.
- `*.up.railway.app` GET/HEAD istekleri artık aynı yol + sorguyla `config.seo.siteUrl`'e 301 (POST'a dokunulmaz). `/favicon.ico` → `/assets/img/favicon.svg` 301 (eskiden 404).
- SAHİPLİK DOĞRULAMASI: önerilen yol DNS TXT kaydı (Search Console "Alan adı" mülkü; kod gerekmez). Yedek: `config.seo.verification.{google,bing,yandex}` → `sendHtml` her sayfanın `<head>`'ine
  ilgili meta etiketini basar (boşken basılmaz; değer yalnız harf/rakam/-_). Değer gizli değildir.
- GOOGLE SEARCH CONSOLE (21 Ara 2026): "URL ön eki" mülkü `https://www.ilanai.info/`, yöntem HTML dosyası → kökte `google26e8a302ff887c04.html`
  (içerik Google'ın verdiği tek satır, BİREBİR). SİLME, DEĞİŞTİRME: doğrulama sürekli denetlenir, dosya kalkarsa sahiplik düşer. Test (smoke) içeriği
  sunucu yanıtıyla karşılaştırır; seo.test sayfa kontrollerinden `google<hex>.html` dosyalarını hariç tutar. Site haritasına GİRMEZ.
  Ayrıca aynı mülkün HTML etiketi değeri `config.seo.verification.google`'dadır (iki yöntem birlikte durur; biri bozulursa öteki doğrular). Smoke testi ana sayfada TEK etiket arar.
- GOOGLE SAYFAYI ÇİZERKEN İLANI "BULUNAMADI" SANIYORDU (23 Ara 2026, Search Console canlı testi: 2 ilanda "noindex etiketi"): `robots.txt` `/api/`'yi yasakladığı için
  Google `/api/listings`'i alamıyor, `sayfa-ilan.js` sunucunun bastığı ilanı silip noindex ekliyordu. İki katmanlı çözüm, İKİSİNİ DE KORU:
  1) `build-seo.js` her bot grubuna `Allow: /api/listings · site/status · seller · auctions · auction?` yazar (özel uçlar yasak kalır); tüm `/api/` yanıtları `X-Robots-Tag: noindex` taşır.
  2) `app.js hasServerContent(page)`: sunucu asıl içeriği bastıysa ve veri alınamadıysa sayfa kodu ÇALIŞMAZ (15 sn'lik ikinci denemeden sonra), içerik kalır; `home.js`, `sayfa-ilan.js`,
  `sayfa-magaza.js` aynı kuralı uygular. Yeni ön işlenen sayfa eklersen `SERVER_CONTENT` tablosuna yaz. Test: ui "ilan verisi alınamazsa…", seo "robots.txt".

## Yayında ilanla görünürlük ve telefon hızı (23 Ara 2026; tests/seo-ilan.test.js denetler)
- **İçerik yolu** `crumbsOf(l)`: Ana Sayfa › İlanlar › İl › İlçe Satılık Tür (› Satılık Marka). İlan sayfası böylece kategori/bölge sayfalarına bağlanır (eskiden hiç bağlantı yoktu); BreadcrumbList aynı diziden
  üretilir. `sayfa-ilan.js` sunucunun bastığı yolu KORUR (`srvCrumb`). Gövdede ayrıca benzer 6 ilan ve satıcının mağaza bağlantısı basılır.
- **Araç markası sayfaları** `/satilik-<marka>`, `/<il>-satilik-<marka>` (+ tür): `BRAND_SLUGS` = `data.js brands`. Marka yalnız satılık/kiralık ile ve araç bağlamında sayfa olur; site haritasına yalnız ilanı olan girer.
- **Kart** `ssrCard()`: ana sayfa, liste, kategori ve mağaza AYNI kartı basar (küçük görsel + alt; ilki `fetchpriority=high`, kalanı lazy). Ana sayfada büyük vitrin fotoğrafı `preload` edilir (seçim `home.js renderShow` ile AYNI).
- **Site haritası**: kategori, marka ve mağaza adreslerinin `lastmod`u oradaki en yeni ilanın tarihidir.
- **Mağaza** adı `shopIdentity()`'den gelir (API ile aynı): adını gizleyen üyenin gerçek adı başlıkta ve şemada sızıyordu. İlanı olmayan mağaza noindex.
- Başlık 60 karakteri aşınca marka eki düşer (fiyat görünsün). Araç kategorilerinin SSS'inde plaka sorusu vardır, taşınmaz numarası değil.
- ÖLÇÜM (390 px, yavaş 4G + 4× CPU, 15 ilan; önce → sonra): liste LCP 2,2 → 1,1 sn · kategori 2,1 → 1,0 · ana sayfa 3,1 → 2,1 · mağaza kayması 0,20 → 0,04 · İlan Ver kayması 0,24 → 0 · sayfa başına ~80 KB daha az.

## 24 Ara 2026 — görünürlük denetimi düzeltmeleri (tests/seo-ilan.test.js S1–S10 · tests/seo.test.js)
Yukarıdaki eski bölümlerle çelişen yerde BU bölüm esastır.
- **Metin yerleştirme (güvenlik):** üyeden ya da veriden gelen metin `String.replace`'e DEĞİŞTİRME METNİ olarak verilmez (`$'`, `$&`, `` $` ``, `$1` sayfa
  parçalarını kopyalıyordu). `putIn(html, aranan, metin)` ya da işlevli `replace(re, () => metin)` kullan. Başlık, meta, llms.txt, llms-full.txt, veri akışı ve
  site haritasına giden ilan başlığı `titleOf(l)` ile TEK SATIRA iner (`oneLine`); llms.txt'te köşeli ayraç yuvarlak ayraca çevrilir.
- **Adres ⇄ süzgeç (`seo-rota.js`, yalnız sunucu; `/seo-rota.js` 404):** `parseSeoSlug` adresi sözcüklere böler ve BÜTÜN bölünme yollarını dener; kural:
  `seoSlugOf(f)`'in ürettiği her adres aynı süzgece geri okunur (test 150 binden çok birleşimi dener). Eskiden "bag-bahce" → Bahçe ilçesi, "can-am" → Çan ilçesi
  sanılıyor, site haritasındaki adres 404 veriyordu. İl yazılmışsa ilçe o ilde olmalıdır (`/antalya-kadikoy` 404). Tür adresi her zaman tablodaki etiketten gelir.
  Yeni il/ilçe/tür/marka eklenince test çakışmayı kendiliğinden yakalar; çakışırsa `seoSlugOf`'a ayırıcı (il adı) ekle ve eski adrese 301 yaz.
- **Dizine giren kategori/bölge sayfaları (`seoRoutes()`):** aday biçimler `/il` · `/ilçe` · `/kategori-tür` · `/il-kategori-tür` · `/ilçe-kategori-tür` ·
  `/ilçe-kategori` · `/kategori-marka` · `/il-kategori-marka`. KURAL: AYNI İLAN KÜMESİNİ veren adaylardan yalnız EN ÖZEL olan dizine açıktır ve site haritasına
  girer ("en özel" = en çok süzgeç taşıyan; eşitlikte ilçe > tür > marka > kategori > il taşıyan; o da eşitse adres alfabetik sırada önce gelen). Aynı kümeyi
  veren diğer her adres (aday olsun olmasın) açılır ama `noindex, follow` + canonical/og:url ile o sayfaya işaret eder. Küme değişince seçim kendiliğinden değişir.
  Sunucunun bastığı iç bağlantılar (ilan içerik yolu, ana sayfa kategori/bölge kartları, "ilgili kategoriler") YALNIZ dizine açık sayfaya gider; eş sayfanın
  içerik yolu adımı basılmaz. `/satilik`, `/kiralik`, `/il-kategori` gibi aday olmayan biçimler site haritasına girmez, onlara iç bağlantı da verilmez.
  "İlgili kategoriler" sayfaya göre sıralanır (aynı ilçe > aynı il > aynı tür/marka > aynı kategori; eşitlikte ilanı çok olan); `ilanlar.html`'de ilanı çok olanlar.
  İSTEMCİ (1 Oca 2027, eski "kalan iş" kapandı): `sayfa-anasayfa.js` kategori / bölge kartlarını yeniden çizerken SUNUCUNUN BASTIĞI adresi korur (kart başlığıyla eşler; yeni uç yok).
  Sunucunun basmadığı kart (statik yayın, sayfa açıldıktan sonra gelen ilan) sabit biçime (`/kategori-tür`, `/ilçe`) düşer; o adres eş sayfaysa noindex + canonical ile doğru sayfaya gider. Test: ui "ana sayfa kategori / bölge kartları".
- **Sayılar tek kaynaktan (`seoStats`):** başlık, giriş cümlesi, açıklama, `#count`, ItemList ve SSS aynı `count`'u yazar. İstatistik GRUP başınadır
  (satılık/kiralık × taşınmaz/araç); bir grupta fiyatı yazılı en az `config.studio.priceHint.min` (3) ilan yoksa o grup için ortanca ve fiyat sorusu YAZILMAZ.
  Ortanca gerçek ortancadır (çift sayıda ortadaki iki fiyatın ortalaması). ₺/m² ve ortalama büyüklük yalnız TEK TÜR taşınmaz sayfasında ve en az 3 ölçülü ilanla.
  Türü/segmenti olmayan sayfanın adı "… İlanlar"dır ("Taşınmaz" denmez: sayfada araç da olabilir).
- **Kiralık fiyat birimi:** sunucu çıktılarında yalnız kiralık TAŞINMAZDA "/ay" (`priceUnit`); kiralık araçta birim yazılmaz, veri akışında `periyot: null`
  (ilan formu dönemi sormuyor). İstemci (`app.js priceSuffix`, `home.js`, `ai.js`) ve arama bildirimi e-postası da aynı kuralı uygular.
- **Çakışan ilçe adı:** başlık, H1, içerik yolu, SSS, bağlantı etiketi ve mağaza açıklamasında `placeName()` → "Sivas Merkez" (yalın "Merkez" yok).
- **`ilan.html?id=` durum kodu:** yayındaki ilan 200; bilinmeyen ya da hiç yayınlanmamış ilan 404; bir kez yayınlanıp (`eidsVerifiedAt`) kalkan ilan 410.
  Gövde aynı kabuktur (sahip/yönetici önizlemesi istemcide jetonla çizilir) ve `noindex` kalır. Kimliksiz `ilan.html` 200.
- **Şema:** konut → `Apartment` / `House`; arsa, iş yeri, diğer taşınmaz → `Place` (kat alanı yerine `additionalProperty` "Alan"); `numberOfRooms` yalnız sayıysa,
  "3+1" `additionalProperty` "Oda sayısı"; araç → `Car` / `Motorcycle` / `Vehicle`, boş marka/model/yıl/km yazılmaz, konum `offers.availableAtOrFrom`,
  `itemCondition` yalnız hasarlı araçta; kiralıkta `offers.businessFunction` LeaseOut. Mağaza: emlak ofisi `RealEstateAgent`, galeri `AutoDealer` (başlıkta "Galeri"),
  diğer `Person`. Site şemasında `priceRange` yok, `sameAs` yalnız doluysa. ItemList adları sayfanın adıdır. `aggregateRating`/`review` yok.
- **Sunum anında eklenen head etiketleri (`sendHtml`; repodaki HTML'e YAZILMAZ, test denetler):** `twitter:image` (= og:image), `og:image:width/height`
  (yalnız `assets/img/og.png`, 1200 × 630), eksikse `og:type`, `<link rel="apple-touch-icon" href="/assets/img/apple-touch-icon.png">`. İlan sayfasında `og:type=product`.
  Kökteki `/apple-touch-icon*.png` istekleri aynı 180 × 180 dosyayı alır (site simgesi `--navy` zeminde; simge değişirse dosyayı yeniden üret).
- **Benzer ilanlar (sunucu gövdesi):** aynı tür + aynı il (aynı ilçe başta) → aynı tür → aynı il → aynı segmentin kalanı; eşitlikte yeni ilan, sonra ilan no.
  Aynı segmentten ilan yoksa başlık "Son eklenen ilanlar" olur.
- **`rehber.html` SSS şeması** artık build ile görünen sorulardan üretilir (`<!--FAQLD:START/END-->`, `faqLd`); şemayı elle yazma. Çerez cümlesi sunucudaki
  `eids_state` süresiyle (10 dk) testte eşlenir. Alt bilgi cümlesi: "İlan bilgileri ilan sahibinin beyanıdır; yapay zekâ yalnızca ilan metnini ve fotoğrafları hazırlamaya yardım eder."

## Açılış sayfası `ucretsiz-ilan-ver.html` ve sosyal profiller (1 Oca 2027; tests/seo.test.js · tests/buyume.test.js · tests/ui.test.js denetler)
- **Amaç:** "ücretsiz ilan ver / ücretsiz emlak ilanı ver / ücretsiz araba ilanı ver" arayan bireysel kullanıcı ve reklamdan gelen ziyaretçi (reklam bağlantısı `…/ucretsiz-ilan-ver.html?k=<kod>`;
  kodlar docs/uyelik-yonetim.md "BÜYÜME"). Dizine açık; site haritası (statik + sunucu), llms.txt, llms-full.txt (statik + sunucu), `SOCIAL_PAGES`, TÜM footer'lar + `build-seo.js` iskeleti;
  iç bağlantı: rehber.html ("İlan vermeye başlayın" kartı), emlak-ofisleri.html, ilan-ver.html üyelik kapısı. Slug YAYINLANDI, değiştirme (değişecekse server.js'e 301).
- **Üretim:** `build-seo.js hydrateLanding` (emlak-ofisleri ile ORTAK, `LANDING_PAGES`): `<span data-c="…">` (emlak-sub · arac-sub · diger-title · diger-note = `config.studio.start`; studio-photos =
  `studio.maxInputPhotos`; photos = `upload.maxPhotos`; ai-note = `studio.aiNote`; tasinmaz-hint = `fieldDefs.tasinmazNo.hint`; listing-days = `eids.defaultListingDays`; vitrin-free-l = `vitrin.freeNote`),
  `<!--JOURNEY:START/END-->` (`eids.journey`), `<!--PREP:START/END-->` (`eids.prep`; `todo` varsa o), FAQPage + BreadcrumbList görünen `details.faq-item` metninden. Kullanılan anahtarın config değeri boşsa build DURUR.
  Yayın kilidi kapalıyken sayfa JS'i (`sayfa-ucretsiz-ilan-ver.js` → çekirdekteki `lockNote`, emlak-ofisleri ile ortak) `config.launch.notice` gösterir; statik metin kilitten bağımsız doğrudur.
- **İddia → dayanak** (yeni cümle = önce kodda doğrula, sonra yaz; test fiyat / süre sözü / üstünlük / rakip adı / tarih arar):
  üyelik ve ilan ücretsiz → `kullanim-kosullari.html` "Üyelik ücretsizdir", ilan oluşturma yolunda ödeme adımı yok (`POST /api/listings`), `limits.activeListings` hepsi null, `vitrin.prices` hepsi null
  (üçü testte; biri değişirse sayfadaki "ücretsiz" / "fiyat yayınlanmamıştır" cümleleri de değişmeli) · taşınmaz no ve plaka zorunlu → `fieldDefs.*.required` · beş adım, doğrulamadan gönderme →
  `eids.journey`, docs/ilan-verme.md "YOLCULUK KARTI" · elle yayın yok → `publishIfEligible` · yapay zekâ yardımı, "Konuşarak yaz", "İlanımı hazırla" → `ilan-ver.html`, `assets/studio.js` ·
  Paylaş seçenekleri ve QR kod → `assets/paylas.js`, `sayfa-hesap.js` ("Diğer" menüsü) · ad / telefon gizleme, site içi mesaj → `pub()`, docs/uyelik-yonetim.md "SATICI GİZLİLİĞİ" ·
  taşınmaz no son 3 hane, plaka maskeli → `fieldDefs` ipuçları, `pub()` · tek zorunlu çerez → `cerez-politikasi.html` · boya / değişen beyanı → `config.vehicleParts` · yayın süresi → `eids.defaultListingDays`.
- **Sosyal profiller → `sameAs`:** `siteSameAs()` = `config.seo.sameAs` + `EMLAK.socialLinks(config.company.social)` (yalnız https, platformun kendi alan adı, profil yolu; tekrarsız). İkisi de boşken alan yazılmaz
  (şema değişmez). İstemci yedeği (`app.js injectSiteJsonLd`) aynı birleşimi kullanır. Alt bilgi ikonları sunucuda BASILMAZ (`app.js injectSocial`); ayrıntı docs/uyelik-yonetim.md "BÜYÜME".
