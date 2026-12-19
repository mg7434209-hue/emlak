# Ölçek: JSON dosya deposu kaç ilana kadar taşır? (19 Ara 2026)

> CLAUDE.md'den `@docs/olcek.md` ile içe aktarılır. Ölçüm aracı: `node tools/olcek-olcum.js` (geçici `DATA_DIR`, SENTETİK veri,
> gerçek veriye dokunmaz, hiçbir şey commit'lenmez). Soru: ofisler toplu ilan girerken tek süreçli Railway + JSON dosyaları + Volume yeter mi?

## Ölçülen (aynı makine, aynı betik; "önce" = bu işten önceki kod, "sonra" = bu iş)
Makine: 4 çekirdekli geliştirme ortamı, Node 22. MUTLAK süreler Railway'de farklı çıkar; büyüme eğrisi ve oranlar anlamlıdır.
Her değer tek çalıştırmadır (süreler ortanca; ±%20 oynama görüldü). Sentetik ilan: ~2,5 KB (başlık, ~1 KB açıklama, 6 fotoğraf yolu, künye, EİDS kaydı).

| Ölçüm | 500 ilan · önce | sonra | 2.000 · önce | sonra | 10.000 · önce | sonra |
|---|---:|---:|---:|---:|---:|---:|
| Açılış süresi (ms) | 120 | 128 | 218 | 215 | 626 | 728 |
| Bellek RSS: açılış / 50 istekten sonra (MB) | 62 / 111 | 66 / 113 | 91 / 239 | 103 / 158 | 186 / 893 | 191 / 270 |
| `GET /api/listings` ham (MB) | 1,24 | 1,24 | 4,96 | 4,96 | 24,82 | 24,82 |
| `GET /api/listings` brotli (MB) | 1,24 (sıkıştırma yoktu) | 0,18 | 4,96 | 0,72 | 24,82 | 3,60 |
| `GET /api/listings` süresi, brotli (ms) | 20 | 1,4 | 80 | 2 | 448 | 3,9 |
| Aynı ETag ile yeniden istek | 200 (ETag yoktu) | 304 · 0,7 ms | 200 | 304 | 200 | 304 · 0,8 ms |
| 50 eşzamanlı `GET /api/listings` (toplam ms) | 729 | 73 | 3.738 | 197 | 21.587 | 1.020 |
| Ana sayfa üretimi (ms) | 7 | 8 | 23 | 36 | 238 | 321 |
| `ilanlar.html` üretimi (ms) | 27 | 30 | 90 | 100 | 428 | 482 |
| Kategori rotası üretimi (ms) | 71 | 78 | 260 | 390 | 1.269 | 1.670 |
| Tek yazım (`saveListings`) süresi (ms) | 12 | 10 | 41 | 56 | 234 | 241 |
| `listings.json` boyutu (MB) | 1,51 | 1,31 | 6,03 | 5,26 | 30,15 | 26,30 |

Okuma:
- Düzelenler: liste ucu (önbellek + brotli + ETag/304) ve eşzamanlı yük; dosya ~%13 küçüldü (girintisiz yazım).
- DÜZELMEYENLER (bu işin kapsamı dışında, ama ölçüldü): ana sayfa / `ilanlar.html` / kategori rotası HER istekte sunucuda yeniden üretilir ve olay
  döngüsünü tutar; 10.000 ilanda kategori rotası ~1,3–1,7 sn, ana sayfa ~0,25–0,3 sn. "Sonra" sütunundaki küçük artışlar ölçüm oynamasıdır
  (bu yollara dokunulmadı). Her yazım da (`JSON.stringify` + dosya) 10.000 ilanda ~0,24 sn olay döngüsünü tutar.
- Liste yanıtının alan kırpması YAPILMADI: açıklama ilan başına ~1 KB, ama süzgeç, AI arama/analiz, favoriler, mağaza ve benzer ilanlar istemcide aynı dizi üzerinde
  çalışır; brotli ile 10.000 ilan 3,6 MB'a iniyor. Kırpma ancak istemci "liste + detayı ayrı çek" mimarisine geçince güvenlidir.
- Fotoğraf: kart başına ~320 KB yerine ~35 KB (hedef; gerçek tarayıcı denemesinde sentetik görselde 16 KB / 32 KB). 24 kartlık liste sayfası ~7,7 MB yerine ~0,8 MB hedeflenir
  (eski fotoğraflar küçük görselsiz olduğundan onlar özgün boyutla gelmeye devam eder).

## Mühendislik yargısı (ÖLÇÜM DEĞİL; eşikler tahmindir)
- ~2.000–3.000 ilan: bugünkü tasarım rahat. Bu aralıkta ilk darboğaz DİSK DEĞİL, istemcidir: tarayıcı her sayfa açılışında tüm ilanları çeker ve
  filtreyi cihazda yapar (`data.js init()` yanıtı 2,5 sn'de keser; yavaş bağlantıda sayfa yerel veriye düşüp boş görünür).
- ~5.000 ilan: brotli ~1,8 MB; mobilde ilk açılış zorlaşır. Burada liste ucunun SUNUCU taraflı süzme + sayfalamaya (`?city=&kind=&page=`) taşınması gerekir
  (şimdilik `/api/listings`'e dokunmadan, yeni uç + istemci süzgecinin sunucuya taşınması).
- ~5.000–10.000 ilan: her yazımın 0,1–0,25 sn olay döngüsünü kilitlemesi, SEO sayfalarının (ana sayfa, kategori) istek başına üretimi ve tek dosyaya
  `JSON.stringify` yüzünden eşzamanlı üyeler birbirini bekletir. Sonraki adım: veritabanı (Railway Postgres; ilan ve üye tabloları, indeksli süzme) ve SEO
  sayfalarının kısa süreli önbelleği.
- Sunucu tek süreç ve tek dosya yazıcısıdır: Railway'de ikinci kopya AÇILMAZ (iki süreç aynı JSON'a yazıp birbirini ezer). Yatay ölçekleme ancak veritabanından sonra mümkün.
- Fotoğraf deposu: 5 GB Volume. Kota: bireysel 40 MB, işletme/galeri 300 MB, site 4 GB. 4 GB'ı ~13 işletme dolu kotayla doldurur; ~320 KB fotoğraf + ~35 KB küçük görselle
  300 MB ≈ 840 fotoğraf ≈ 70 dolu ilan. Büyüme bunun üstüne çıkarsa nesne depolama (Railway Bucket/S3 uyumlu) ve kenar önbelleği (CDN) gerekir; `/u/` zaten
  değişmez adlarla `immutable` önbellekli olduğundan CDN önüne konabilir.
- Yedek: JSON + fotoğraflar tek Volume'dadır; Volume yedeği/anlık görüntüsü işletme tarafında ayrıca düzenlenmelidir (kodda yedek yoktur, yalnız yönetici JSON dışa aktarımı).

## Kodda tavanlar (config.limits)
`maxListings` 10.000 (eskiden kodda sabit 2.000: işletme davetiyle ilk günlerde dolardı), `maxMembers` 5.000, üye başına saatlik ilan (bireysel 10 · işletme/galeri 40),
IP başına saatlik ilan tavanı 120, hesap başına ilan adedi sınırı (`activeListings`, şimdilik tümü `null` = sınırsız).
