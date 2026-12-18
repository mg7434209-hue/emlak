# İhale (açık artırma)

> CLAUDE.md'den `@docs/ihale.md` ile içe aktarılır.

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
  Yeni ihale yönetici onayına düşer. İlan `active` (EİDS onaylı, yayında) olmalı. Yayın kilidi kapalıyken
  (`publishEnabled:false`) ihale açma ve onaylama 403; ihale sayfaları kilit notunu gösterir.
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
- BİLDİRİM (9 Ara 2026): ihale bitince (`settle` → `notifyEnded`) site içi bildirim gider: kazanana tutar + kalan bedel son günü,
  satıcıya sonuç (ya da satışsız bitti), teminatı iade edilecek katılımcılara iade notu. Başkasının teklif tutarı bildirime girmez.
  İhale bildirimleri e-postayla gönderilmez (`mail.js` yalnız şifre sıfırlama, yeni mesaj ve kayıtlı arama iletilerini gönderir). Hesabım › İlanlarım'da yayındaki ilan için "İhaleye çıkar" (`ihale-olustur.html?ilan=<id>`). Test: `tests/ihale.test.js`.
