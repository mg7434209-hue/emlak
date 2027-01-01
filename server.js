/**
 * İlan AI — statik dosya sunucusu + ilan API'si (Railway için)
 * Bağımlılık gerektirmez: Node.js'in yerleşik modülleriyle çalışır.
 *
 * API (sahibinden benzeri onaylı yayın akışı):
 *   POST /api/login              {pass} → {token}    (admin girişi)
 *   GET  /api/listings           → {listings:[...aktif...]}  (herkese açık)
 *   POST /api/listings           ilan gönder → pending (admin token'la → active)
 *   POST /api/auth/register      {name,email,phone,password} → {token,user}
 *   POST /api/auth/login         {email,password} → {token,user}
 *   GET  /api/auth/me            (X-User-Token) → {user}
 *   POST /api/auth/update        (X-User-Token) profil / şifre değiştirme
 *   POST /api/auth/forgot        {email} → şifre sıfırlama bağlantısı e-postası (yanıt hesabın varlığını söylemez)
 *   POST /api/auth/reset         {token, password} → e-postadaki tek kullanımlık jetonla yeni şifre
 *   GET|POST /eposta-iptal?s=&k= → kayıtlı arama e-posta bildirimini kapat (imzalı bağlantı, giriş gerekmez)
 *   GET  /api/admin/mail/status  (token) · POST /api/admin/mail/test · POST /api/admin/mail/alerts-run
 *   GET  /api/admin/mod/status   (token) → ilan denetim yardımcısı durumu · POST /api/admin/action mod-seen | mod-recheck
 *   GET  /api/my/listings        (X-User-Token) → kendi ilanları (tüm durumlar)
 *   POST /api/my/action          (X-User-Token) {id, action: edit|remove}
 *   GET  /api/my/messages        (X-User-Token) → kendi ilanlarına gelen mesajlar
 *   GET  /api/listing?id=        → {status} (ilan takibi: gönderilen ilanın durumu)
 *   POST /api/view               {id} → görüntülenme sayacı (IP+ilan başına 12 saat)
 *   POST /api/messages           {id, name, phone, message} → satıcıya mesaj (lead)
 *   GET  /api/admin/listings     (token) → tüm ilanlar (pending dahil)
 *   POST /api/admin/action       (token) {id, action, value}
 *        action: approve | reject | remove | feature | unfeature | price | edit
 *   GET  /api/admin/messages     (token) → gelen mesajlar
 *   POST /api/admin/message      (token) {id, action: read|remove}
 *   POST /api/admin/import       (token) {listings} → yedekten geri yükle
 *   GET  /api/admin/users        (token) → üyeler
 *   POST /api/admin/user         (token) {id, action: ban|unban|remove|admin|unadmin|password}
 *   GET  /api/ai/status          → {vision} (Claude görsel analizi açık mı)
 *   POST /api/my/reply           (X-User-Token) {mid, text} → konuşmaya yanıt (satıcı/alıcı)
 *   POST /api/my/msgread         (X-User-Token) {mid} → okundu
 *   POST /api/report             {id, reason, note} → ilan şikayeti (eşikte otomatik incelemeye)
 *   GET  /api/admin/reports      (token) → şikayetler
 *   POST /api/admin/report       (token) {rid, action: dismiss|reject}
 *   POST /api/ai/studio          (X-User-Token) {text, images, hints} → AI İlan Stüdyosu
 *
 * SEO/AEO: /ilan.html?id= ve /ilanlar.html sunucuda ÖN İŞLENİR (bot'lar JS
 * çalıştırmaz) — başlık, açıklama, canonical/OG, JSON-LD ve okunabilir içerik
 * HTML'e statik basılır; tarayıcıda app.js aynı alanları yeniden çizer.
 *
 * Fotoğraflar: istemci base64 gönderir, sunucu DATA_DIR/uploads altına dosya
 * olarak yazar ve ilanda `u/<dosya>` yolunu tutar (/u/... ile servis edilir).
 *
 * Depolama: DATA_DIR (Railway Volume önerilir) ya da ./data altında
 * listings.json. İlk açılışta assets/data.js REAL[] listesinden tohumlanır.
 * Admin şifresi: YALNIZ ADMIN_PASS ortam değişkeni. Depoda şifre YOKTUR (repo açık
 * olabilir); değişken tanımlı değilse açılışta rastgele geçici şifre üretilip günlüğe yazılır.
 */
const http = require("http");
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const crypto = require("crypto");

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;

// ── Config + veri katmanını tarayıcı taklidiyle yükle (normalize için) ────
global.window = global;
global.localStorage = { getItem: () => null, setItem: () => {} };
new Function(fs.readFileSync(path.join(ROOT, "assets/config.js"), "utf8"))();
new Function(fs.readFileSync(path.join(ROOT, "assets/data.js"), "utf8"))();
// AI motoru sunucuda da çalışır: ana sayfadaki "AI seçkisi / fırsat / fiyat
// düşenler" blokları bot görünümünde de dolu gelsin diye.
try { new Function(fs.readFileSync(path.join(ROOT, "assets/ai.js"), "utf8"))(); }
catch (e) { console.error("ai.js sunucuda yüklenemedi:", e.message); }
const CONF = global.EMLAK.config;
// Yalnız test: sosyal profil adresleri ortam değişkeninden (CANLIDA TANIMLAMA; canlı adresler config.company.social'dadır)
if (process.env.EMLAK_TEST_SOCIAL) { try { CONF.company.social = JSON.parse(process.env.EMLAK_TEST_SOCIAL); } catch (e) { console.warn("EMLAK_TEST_SOCIAL okunamadı."); } }
// AI İlan Stüdyosu: ANTHROPIC_API_KEY yoksa kapalıdır, site tarayıcı analiziyle çalışır.
const STUDIO = require("./ai-studio.js");
const NORMALIZE = global.EMLAK.data.normalize;
const EDATA = global.EMLAK.data;
// Piyasa verisi (kaynaksız ₺/m² tablosu) KAPALI: ondan türeyen hiçbir değerleme/etiket/kira/eğilim metni yayınlanmaz
const MD = !!(CONF.marketData && CONF.marketData.enabled);
// Yasal metinlerin sürümü (kvkk / kullanım koşulları güncellenince değiştir): üyenin onayı bu sürümle kaydedilir
const LEGAL_VERSION = "2026-12-23";
// YAYIN KİLİDİ: EİDS entegrasyonu tamamlanana kadar HİÇBİR ilan yayına alınamaz (yönetici dahil).
// Varsayılan KİLİTLİ: ENV yoksa ya da "true" değilse kilit açılmaz. Açmak = LISTINGS_PUBLISH_ENABLED=true.
// ANA ANAHTAR: LISTINGS_PUBLISH_ENABLED=true. Ek güvenlik: EİDS mock moddayken (sahte onay) ilan YAYINA GİRMEZ;
// yalnız EIDS_MODE=live iken — ya da testlerde EIDS_ALLOW_MOCK_PUBLISH=1 ile — kilit açılır.
const EIDS_LIVE = String(process.env.EIDS_MODE || "mock").trim().toLowerCase() === "live";
const PUBLISH_ENABLED = String(process.env.LISTINGS_PUBLISH_ENABLED || "false").trim().toLowerCase() === "true" &&
  (EIDS_LIVE || process.env.EIDS_ALLOW_MOCK_PUBLISH === "1");
if (String(process.env.LISTINGS_PUBLISH_ENABLED || "").trim().toLowerCase() === "true" && !PUBLISH_ENABLED) {
  console.warn("UYARI: LISTINGS_PUBLISH_ENABLED=true ama EIDS_MODE canlı değil → ilan yayını KAPALI kalır (mock onayıyla yayın yapılmaz).");
}
const PUBLISH_LOCK_MSG = "İlan yayınlama, EİDS entegrasyonu tamamlanana kadar kilitli.";

// ── TAŞINMAZ NUMARASI (zorunlu; sahibinden.com ile aynı kural) ──────────────
// Emlakta ilan, tapudaki taşınmaz numarası OLMADAN kabul edilmez. Numara herkese
// açık yanıtlarda TAM GÖSTERİLMEZ (son 3 hane): açık olursa başkasının taşınmazı
// için sahte ilan vermek kolaylaşır. Tam hâli yalnız sahibine ve yöneticiye döner.
const needsTapuNo = (l) => (l.segment || "emlak") === "emlak" &&
  EDATA.requiredFields(l.kind).some((f) => f.key === "tasinmazNo");
// İstemciden gelen ham gövdede numarayı rakama indirir (normalize'dan ÖNCE)
function cleanTapuIn(b) {
  if (b && b.details && typeof b.details === "object" && b.details.tasinmazNo != null) {
    b.details = Object.assign({}, b.details, { tasinmazNo: EDATA.cleanTapuNo(b.details.tasinmazNo) });
  }
  return b;
}
// SUNUCU TARAFI ALAN DENETİMİ (oluşturma + düzenleme). Sınırlar config.limits.ranges; hata metni ya da "" döner.
// Eskiden sayı alanlarında sınır yoktu: eksi fiyatlı ilan yayına girebiliyordu. Başlıktaki satır sonları tek boşluğa iner.
const PLAKA_MSG = "Plaka zorunludur (örn. 07 ABC 123). Ruhsatınızda yazar.";
function tidyListing(l) {
  if (l) ["title", "locality", "brand", "model"].forEach((k) => { if (typeof l[k] === "string") l[k] = l[k].replace(/\s+/g, " ").trim(); });
  return l;
}
// Plaka, formunda plaka ZORUNLU olan türlerde istenir (config.fieldDefs.plaka.required + türün alan listesi): form ile sunucu aynı kuralı okur
const needsPlaka = (l) => l.segment === "vasita" && EDATA.requiredFields(l.kind).some((f) => f.key === "plaka");
function checkListing(l, isAdmin) {
  const R = LIMITS.ranges || {};
  tidyListing(l);
  const bad = (v, r) => v != null && r && !(Number.isFinite(v) && v >= r[0] && v <= r[1]);
  if (!Number.isFinite(l.price) || bad(l.price, R.price || [1, 1e12])) return "Fiyat geçerli değil. 1 ₺ ile " + new Intl.NumberFormat("tr-TR").format((R.price || [1, 1e12])[1]) + " ₺ arasında bir tutar girin.";
  if (l.m2 != null && l.m2 !== 0 && bad(l.m2, R.m2)) return "Alan (m²) geçerli değil.";
  if (l.m2 != null && l.m2 < 0) return "Alan (m²) geçerli değil.";
  if (l.m2Net != null && (l.m2Net < 0 || (l.m2Net !== 0 && bad(l.m2Net, R.m2)))) return "Net alan (m²) geçerli değil.";
  if (bad(l.age, R.age)) return "Bina yaşı geçerli değil.";
  if (bad(l.km, R.km)) return "Kilometre geçerli değil.";
  if (l.dues != null && (l.dues < 0 || bad(l.dues, R.price && [0, R.price[1]]))) return "Aidat geçerli değil.";
  if (l.year != null && l.segment === "vasita") {
    const minY = (CONF.vehicles && CONF.vehicles.minYear) || 1950;
    if (!(l.year >= minY && l.year <= new Date().getFullYear() + 1)) return "Model yılı geçerli değil.";
  }
  if (!isAdmin && needsPlaka(l) && !ARAC.normalizePlaka((l.details || {}).plaka)) return PLAKA_MSG;
  return "";
}
const TAPU_MSG = "Taşınmaz numarası zorunludur (yalnız rakam). Tapu senedinizin üzerinde ya da e-Devlet › Tapu Bilgilerim ekranında yazar.";
// Aynı numara + aynı kategori başka ilanda mı? Aynı üyeden → engel; başka üyeden → yönetici incelemesi.
// Yönetimin kaldırdığı ilanın taşınmaz no / plakasıyla AYNI üye yeni ilan açamaz, başka ilanını da o numaraya çeviremez
// (kaldırma kararı yeni ilanla aşılmasın). `eidsKeyOf` aşağıda tanımlıdır; bu işlev yalnız istek anında çağrılır.
function removedByAdmin(l) {
  const k = eidsKeyOf(l);
  if (!k || !l.ownerId) return null;
  const hit = LISTINGS.find((x) => x.id !== l.id && x.adminRemoved && x.ownerId === l.ownerId && (x.segment || "emlak") === (l.segment || "emlak") && eidsKeyOf(x) === k);
  return hit ? hit.id : null;
}
const REMOVED_MSG = "Bu taşınmaz / araç için ilanınız yönetim tarafından yayından kaldırıldı. Yeniden yayınlamak için Yardım ve İletişim üzerinden bize yazın.";
function tapuConflict(l) {
  const no = l.details && l.details.tasinmazNo;
  if (!no || !/^\d+$/.test(no)) return { hard: null, ids: [] };
  const others = LISTINGS.filter((x) => x.id !== l.id && x.status !== "rejected" && x.category === l.category &&
    x.details && x.details.tasinmazNo === no);
  const own = others.find((x) => l.ownerId && x.ownerId === l.ownerId);
  return { hard: own ? own.id : null, ids: others.map((x) => x.id) };
}
// Herkese açık görünüm: taşınmaz numarası maskeli, iç alanlar yok
// ── VİTRİN (ücretli öne çıkarma; tanıtım döneminde ücretsiz, yönetim başlatır) ─────────────────────────────
// Kaynak l.vitrin = { home: bitişISO, top: bitişISO }. Türetilen bayraklar (vitrinHome, vitrinTop, featured) YALNIZ buradan
// yazılır; istemci gönderemez. Süre dolunca saatlik iş bayrakları indirir. Paket ve süre listesi config.vitrin.
const VITRIN = CONF.vitrin || { packages: [], weeks: [] };
// Yalnız test: fiyat tablosu ortam değişkeninden (CANLIDA TANIMLAMA; canlı fiyat config.vitrin.prices'tadır)
if (process.env.EMLAK_TEST_VITRIN_PRICES) { try { VITRIN.prices = JSON.parse(process.env.EMLAK_TEST_VITRIN_PRICES); } catch (e) { console.warn("EMLAK_TEST_VITRIN_PRICES okunamadı."); } }
// ÜCRETLİ VİTRİN (config.vitrin.prices; ₺, KDV dahil). Seçilen paketlerden BİRİNİN bile fiyatı yoksa (null) tanıtım dönemi geçerlidir: tutar null, ödeme istenmez.
// Fiyat sunucuda hesaplanır; istemciden gelen tutar okunmaz. Ödeme sitede ALINMAZ: üye işletmecinin ödeme sayfasına (config.vitrin.payUrl) gider,
// yönetici ödemeyi görünce Vitrin'i panelden başlatır (yayın kuralına dokunmaz; Vitrin yalnız yayındaki ilanda site içi yerleşimdir).
function vitrinAmount(pick) {
  const P = VITRIN.prices || {};
  let sum = 0;
  for (const id of pick.pkgs) { const v = P[id] && P[id][pick.weeks]; if (!(Number.isFinite(v) && v > 0)) return null; sum += v; }
  return sum;
}
// Ücretli dönem açık mı: tabloda en az bir fiyat yazılıysa.
const vitrinPaidMode = () => Object.values(VITRIN.prices || {}).some((w) => w && Object.values(w).some((v) => Number.isFinite(v) && v > 0));
function vitrinPayUrl(l, amount) {
  const base = String(VITRIN.payUrl || "");
  if (!amount || !/^https:\/\//.test(base)) return "";
  return base + "?t=" + amount + "&a=" + encodeURIComponent("İlan AI Vitrin " + l.id) + "&s=" + encodeURIComponent(l.id) + "&tek=1";
}
const VITRIN_IDS = (VITRIN.packages || []).map((x) => x.id);
function syncVitrin(l) {
  const v = l.vitrin || {};
  const on = (k) => typeof v[k] === "string" && Date.parse(v[k]) > Date.now();
  const home = on("home"), top = on("top"), feat = home || top;
  const changed = !!l.vitrinHome !== home || !!l.vitrinTop !== top || !!l.featured !== feat;
  l.vitrinHome = home; l.vitrinTop = top; l.featured = feat;
  return changed;
}
function syncAllVitrin() {
  let n = 0;
  for (const l of LISTINGS) if (syncVitrin(l)) n++;
  if (n) saveListings(LISTINGS);
}
function vitrinPick(b) {
  const pkgs = (Array.isArray(b && b.pkgs) ? b.pkgs : []).filter((x, i, a) => VITRIN_IDS.indexOf(x) >= 0 && a.indexOf(x) === i);
  const weeks = (VITRIN.weeks || []).indexOf(+(b && b.weeks)) >= 0 ? +b.weeks : 0;
  return pkgs.length && weeks ? { pkgs, weeks } : null;
}
const vitrinTitles = (pkgs) => pkgs.map((id) => ((VITRIN.packages || []).find((x) => x.id === id) || {}).title || id).join(" + ");

// Üyenin kendi ilanında bile denetim notu (mod) görünmez; yalnız yönetici
// Üyeye giden kendi ilanı: denetim notu ve "aynı taşınmaz numaralı başka ilan" bilgisi (dupOf) çıkarılır. dupOf üyeye giderse, tahmin ettiği
// numarayla ilan açan biri başkasının ilanının (maskeli) taşınmaz numarasını doğrulayabilir.
const withoutMod = (l) => { if (!l || (!l.mod && !l.dupOf)) return l; const o = Object.assign({}, l); delete o.mod; delete o.dupOf; return o; };
function pub(l) {
  if (!l) return l;
  let o = l;
  if (l.details && l.details.tasinmazNo) {
    o = Object.assign({}, l, { details: Object.assign({}, l.details, { tasinmazNo: EDATA.maskTapuNo(l.details.tasinmazNo) }) });
  }
  // SATICI GİZLİLİĞİ: ilan sahibi adını / telefonunu gizleyebilir, fotoğraf ve e-posta göstermeyi seçebilir.
  // Her zaman açık kalan kanal site içi mesajdır. Sahibine ve yöneticiye giden yanıtlar pub()'dan geçmez.
  const owner = l.ownerId ? USERS.find((x) => x.uid === l.ownerId) : null;
  if (owner) {
    const pv = owner.privacy || {};
    const seller = Object.assign({}, o.seller);
    if (pv.hideName) seller.name = ownerAlias(owner, seller.type);
    if (pv.showAvatar && owner.avatar) seller.avatar = owner.avatar;
    o = Object.assign({}, o, { seller, contact: { phone: !pv.hidePhone, email: pv.showEmail ? owner.email : "" } });
    if (pv.hidePhone) o.phone = null;
  }
  if (o === l) o = Object.assign({}, l);
  // EİDS: herkese yalnız "yetki doğrulaması yapıldı" + bitiş; sorgu durumu/sonucu sahibe ve yöneticiye
  delete o.eidsVerified; delete o.publishUntil;        // rozet yalnız burada, sunucudaki gerçek durumdan üretilir
  if (l.status === "active" && l.eidsCheck && l.eidsCheck.state === "ONAYLI") { o.eidsVerified = true; if (l.publishUntil) o.publishUntil = l.publishUntil; }
  delete o.eidsCheck; delete o.eidsLock; delete o.legacy;
  delete o.vitrin; delete o.vitrinReq;                 // herkese yalnız türetilen bayraklar (vitrinHome/vitrinTop) gider
  delete o.mod;                                        // denetim notları YALNIZ yöneticiye (ai-denetim.js)
  delete o.dupOf; delete o.adminRemoved; delete o.bannedHold; delete o.reported;   // aynı taşınmaz numaralı başka ilan bilgisi ve yönetim işaretleri yalnız yöneticiye
  if (o.details && o.details.plaka) o.details = Object.assign({}, o.details, { plaka: ARAC.maskPlaka(ARAC.normalizePlaka(o.details.plaka) || "") || "•••" });
  // EİDS: herkese yalnız "doğrulandı + bitiş tarihi" görünür (belge yolu asla)
  if (o.eids) o = Object.assign({}, o, { eids: o.eids.verified ? { verified: true, expires: o.eids.expires } : undefined });
  return o;
}
const ownerAlias = (owner, type) => str(owner.alias, 40) || (type === "ofis" ? "Emlak Ofisi" : "Bireysel Satıcı");
const SEED = global.EMLAK.data.all(); // Node ortamında yalnız REAL[]
const DEPO = require("./depo");

// ── İlan deposu (JSON dosyası; Railway'de kalıcılık için Volume + DATA_DIR) ─
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, "data");
const STORE = path.join(DATA_DIR, "listings.json");
const MOD = (CONF && CONF.moderation) || {};
// OKUMA KURALI (depo.js): yalnız dosya HİÇ yoksa ilk kurulum sayılır. Okunamayan dosyanın üstüne yazılmaz; bir önceki sürüm (.bak) yüklenir,
// o da yoksa sunucu açılmaz. Eskiden her okuma hatası "ilk kurulum" sayılıp tohum veri dosyanın üstüne yazılıyordu.
let SEEDED_THIS_BOOT = false;
function loadListings() {
  return DEPO.read(STORE, () => {
    SEEDED_THIS_BOOT = true;
    // İlk açılış: repodaki gerçek ilanlarla (REAL) tohumla (config.moderation.seedStatus).
    const seeded = SEED.map((l) => Object.assign({}, l, { status: MOD.seedStatus || "pending" }));
    saveListings(seeded);
    return seeded;
  }, Array.isArray);
}
// Herkese açık ilan listesinin (GET /api/listings) önbelleği bu sayaca bağlıdır: ilan ya da üye kaydı her yazıldığında artar.
let LIST_VER = 0;
function saveListings(list) {
  LIST_VER++;
  DEPO.write(STORE, JSON.stringify(list));   // kompakt: girintili yazım dosyayı ~%20 şişirip yazım süresini uzatıyordu (docs/olcek.md)
}
let LISTINGS = loadListings();

// Görüntülenme sayacı sık değişir; her istekte tüm dosyayı yazmak yerine
// 5 saniyede bir toplu yazılır (kapanışta da boşaltılır).
let saveTimer = null;
function saveListingsSoon() {
  if (saveTimer) return;
  // Zamanlayıcıdaki yazma hatası süreci düşürmesin (disk dolu vb.): bir sonraki yazımda yeniden denenir.
  saveTimer = setTimeout(() => { saveTimer = null; try { saveListings(LISTINGS); } catch (e) { console.error("İlan dosyası yazılamadı:", e.code || e.message); } }, 5000);
}
function flushListings() {
  if (!saveTimer) return;
  clearTimeout(saveTimer); saveTimer = null;
  try { saveListings(LISTINGS); } catch (e) {}
}
// BÜYÜME (buyume.js): kaynak sayacı da kapanışta boşaltılır
const flushGrowth = () => { try { if (typeof GROWTH !== "undefined") GROWTH.flush(); } catch (e) { /* kapanış */ } };
process.on("SIGTERM", () => { flushListings(); flushGrowth(); process.exit(0); });
process.on("SIGINT", () => { flushListings(); flushGrowth(); process.exit(0); });

// ── İlan denetim yardımcısı (ai-denetim.js): şüpheli ilanı YALNIZ yöneticiye işaretler (l.mod). Durum/yayın/bildirim değiştirmez. ──
const MODCHK = require("./ai-denetim.js").create({ listings: () => LISTINGS, saveSoon: () => saveListingsSoon() });

// ── Fotoğraf deposu: base64 → dosya (DATA_DIR/uploads, /u/<dosya> ile servis) ─
const UPLOAD_DIR = path.join(DATA_DIR, "uploads");
const AVATAR_DIR = path.join(DATA_DIR, "avatars");     // profil fotoğrafları (ilan fotoğrafı süpürücüsünden ayrı)
const EIDS_DIR = path.join(DATA_DIR, "eids-docs");     // e-Devlet (EİDS) izin belgeleri — HERKESE AÇIK DEĞİL
const isOfisEmlak = (l) => (l.segment || "emlak") === "emlak" && !!(l.seller && l.seller.type === "ofis");
const eidsExpired = (e) => !e || !(Date.parse(e.expires + "T23:59:59Z") > Date.now());
// ESKİ elle izin belgesi akışı (5 Kas 2026) yeni ilanlarda KALDIRILDI; eski kayıtlar (`listing.eids`, EIDS_DIR) okunur ve saklanır.
// Yetki artık EİDS API sorgusuyla doğrulanır (docs/eids.md).
// İzin süresi dolan emlak ofisi ilanı kendiliğinden yayından kalkar (yeniden onay bekler)
function expireEids() {
  let n = 0;
  LISTINGS.forEach((l) => {
    if (l.status === "active" && isOfisEmlak(l) && l.eids && eidsExpired(l.eids)) {
      l.status = "pending"; l.eids.verified = false; l.eids.expired = true; n++;
    }
  });
  if (n) { saveListings(LISTINGS); console.log("EİDS izni dolan ilan yayından alındı:", n); }
}
const DATA_URI = /^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=]+)$/;
const EXT_OF = { png: ".png", jpg: ".jpg", jpeg: ".jpg", webp: ".webp" };
const UP = (CONF && CONF.upload) || {};
const MAX_PHOTOS = UP.maxPhotos || 6;
const MAX_PHOTO_BYTES = (UP.maxStoredKB || 900) * 1024;
// DEPOLAMA KOTASI (config.upload.quota) — disk kontrolden çıkmasın diye üç kat:
// ilan başına, ÜYE başına ve SİTE toplamı. Aşan fotoğraf yazılmaz, sebebi söylenir.
const QUOTA = UP.quota || {};
const LISTING_QUOTA = (QUOTA.perListingMB || 5) * 1024 * 1024;
const USER_QUOTA = (QUOTA.perUserMB || 40) * 1024 * 1024;      // bireysel (hesap türüne özel değer yoksa varsayılan)
const SITE_QUOTA = (QUOTA.totalGB || 2) * 1024 * 1024 * 1024;
// Hesap türüne göre üye kotası (config.upload.quota.perUserMBByType). Tür bilinmiyorsa bireysel.
function userQuotaOf(u) {
  const mb = u && QUOTA.perUserMBByType && QUOTA.perUserMBByType[u.userType];
  return mb > 0 ? mb * 1024 * 1024 : USER_QUOTA;
}
const userByUid = (uid) => (uid ? USERS.find((x) => x.uid === uid) : null);
// KÜÇÜK GÖRSEL: `u/<ad>.<uzantı>` → `u/<ad>.t.<uzantı>`. Yol fotoğraf yolundan türetilir; ilan verisinde ayrıca tutulmaz.
const THUMB_CFG = UP.thumb || {};
const MAX_THUMB_BYTES = (THUMB_CFG.maxStoredKB || 120) * 1024;
const thumbNameOf = (name) => {
  const m = /^([\w.-]+?)\.(webp|jpg|png)$/.exec(String(name || ""));
  return m && !/\.t$/.test(m[1]) ? m[1] + ".t." + m[2] : null;
};
// Başlık baytları: etiketi webp/jpeg/png olan ama başka içerik taşıyan dosya yazılmasın.
function magicOk(buf, mime) {
  if (mime === "webp") return buf.length > 12 && buf.toString("latin1", 0, 4) === "RIFF" && buf.toString("latin1", 8, 12) === "WEBP";
  if (mime === "png") return buf.length > 8 && buf[0] === 0x89 && buf.toString("latin1", 1, 4) === "PNG";
  return buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff; // jpg / jpeg
}

// ÜYE BAZLI SINIRLAR (config.limits). Testte EMLAK_TEST_LIMITS (JSON) config üzerine biner — CANLIDA TANIMLAMA.
const LIMITS = (() => {
  const base = JSON.parse(JSON.stringify(CONF.limits || {}));
  if (process.env.EMLAK_TEST_LIMITS) {
    try {
      const o = JSON.parse(process.env.EMLAK_TEST_LIMITS);
      ["postsPerHour", "activeListings"].forEach((k) => { if (o[k]) base[k] = Object.assign({}, base[k], o[k]); });
      ["postsPerHourIp", "maxListings", "maxMembers", "registerPerHourSite", "loginFailsPerAccount", "guestMessagesPerListingHour", "guestMessagesPerHourSite",
        "maxMessages", "maxReports", "editsPerHour", "eidsKeyChangesPerDay"].forEach((k) => { if (o[k] != null) base[k] = o[k]; });
    } catch (e) { console.warn("EMLAK_TEST_LIMITS okunamadı."); }
  }
  return base;
})();
const typeOf = (u) => (u && ["emlak_isletmesi", "galeri"].includes(u.userType) ? u.userType : "bireysel");
const postsPerHourOf = (u) => (LIMITS.postsPerHour && LIMITS.postsPerHour[typeOf(u)]) || 10;
// Hesabın ücretsiz ilan adedi sınırı: null/yok = sınırsız. Sayılan = reddedilmemiş ilanlar (yayında + yayına hazırlanan).
const activeLimitOf = (u) => { const v = LIMITS.activeListings && LIMITS.activeListings[typeOf(u)]; return Number.isFinite(v) && v >= 0 ? v : null; };
const countOwned = (uid) => { let n = 0; for (const l of LISTINGS) if (l.ownerId === uid && l.status !== "rejected") n++; return n; };
const minutesText = (ms) => { const m = Math.max(1, Math.ceil(ms / 60000)); return m >= 60 ? "yaklaşık 1 saat" : m + " dakika"; };

// Yüklenen dosyaların boyut defteri: yazınca eklenir, silinince düşülür.
// Böylece her istekte disk taranmaz.
const PHOTO_SIZES = new Map(); // dosya adı -> bayt
let USAGE_BYTES = 0;
function scanUploads() {
  PHOTO_SIZES.clear(); USAGE_BYTES = 0;
  try {
    for (const name of fs.readdirSync(UPLOAD_DIR)) {
      if (name.startsWith(".")) continue;
      try {
        const st = fs.statSync(path.join(UPLOAD_DIR, name));
        if (!st.isFile()) continue;
        PHOTO_SIZES.set(name, st.size); USAGE_BYTES += st.size;
      } catch (e) { /* yarışta silinmiş olabilir */ }
    }
  } catch (e) { /* dizin yok */ }
  return USAGE_BYTES;
}
const noteWrite = (name, size) => { PHOTO_SIZES.set(name, size); USAGE_BYTES += size; };
function noteDelete(name) {
  const size = PHOTO_SIZES.get(name) || 0;
  PHOTO_SIZES.delete(name); USAGE_BYTES = Math.max(0, USAGE_BYTES - size);
}
const photoBytesOf = (photos) => (photos || []).reduce((t, p) => {
  if (typeof p !== "string" || p.indexOf("u/") !== 0) return t;
  const n = p.slice(2), tn = thumbNameOf(n);
  return t + (PHOTO_SIZES.get(n) || 0) + (tn ? (PHOTO_SIZES.get(tn) || 0) : 0);   // küçük görsel de kotaya girer
}, 0);
// Bir üyenin (belirtilen ilan HARİÇ) toplam fotoğraf alanı.
function userPhotoBytes(uid, exceptId) {
  if (!uid) return 0;
  let sum = 0;
  for (const l of LISTINGS) {
    if (l.ownerId !== uid || (exceptId && l.id === exceptId)) continue;
    sum += photoBytesOf(l.photos);
  }
  return sum;
}
// Panel/istatistik için depolama özeti (en çok yer kaplayan üyelerle birlikte).
function storageStats() {
  const byUser = new Map();
  for (const l of LISTINGS) {
    const b = photoBytesOf(l.photos);
    if (!b) continue;
    const key = l.ownerId || "(üyesiz)";
    const cur = byUser.get(key) || { bytes: 0, listings: 0, name: (l.seller && l.seller.name) || "", type: (userByUid(l.ownerId) || {}).userType || "bireysel", quota: userQuotaOf(userByUid(l.ownerId)) };
    cur.bytes += b; cur.listings += 1;
    byUser.set(key, cur);
  }
  const top = [...byUser.entries()]
    .map(([uid, v]) => ({ uid, name: v.name, bytes: v.bytes, listings: v.listings, type: v.type, quotaBytes: v.quota }))
    .sort((x, y) => y.bytes - x.bytes).slice(0, 10);
  return {
    usedBytes: USAGE_BYTES, files: PHOTO_SIZES.size,
    siteQuotaBytes: SITE_QUOTA, userQuotaBytes: USER_QUOTA, listingQuotaBytes: LISTING_QUOTA,
    userQuotaByType: Object.assign({ bireysel: USER_QUOTA }, Object.fromEntries(Object.keys(QUOTA.perUserMBByType || {}).map((k) => [k, userQuotaOf({ userType: k })]))),
    usedPct: SITE_QUOTA ? Math.round((USAGE_BYTES / SITE_QUOTA) * 100) : 0,
    warnPct: QUOTA.warnPct || 80, topUsers: top,
  };
}

const BODY_PHOTOS = Math.ceil(MAX_PHOTOS * (MAX_PHOTO_BYTES + MAX_THUMB_BYTES) * 1.4) + 512 * 1024; // fotoğraflı istek gövdesi sınırı
// Yükleme dizini açılışta hazırlanır ve GERÇEKTEN yazılabilir mi denenir —
// yazılamıyorsa fotoğraflar sessizce kaybolmasın, panel/istemci haber alsın.
let UPLOADS_OK = false, UPLOADS_ERR = "";
function checkUploadDir() {
  try {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    const probe = path.join(UPLOAD_DIR, ".probe");
    fs.writeFileSync(probe, "ok");
    fs.unlinkSync(probe);
    UPLOADS_OK = true; UPLOADS_ERR = "";
  } catch (e) {
    UPLOADS_OK = false; UPLOADS_ERR = e.code || String(e.message || e);
    console.error("UYARI: fotoğraf dizini yazılamıyor (" + UPLOAD_DIR + "):", UPLOADS_ERR);
  }
  return UPLOADS_OK;
}
checkUploadDir();

// base64 fotoğrafları dosyaya yazar.
// Dönüş: { photos:[yollar], dropped:n, reason:"..."|null } — atlanan varsa
// çağıran bunu istemciye BİLDİRİR (eskiden sessizce yutuluyordu).
// opts: { ownerId } — üye kotası bunun üzerinden hesaplanır (yoksa yalnız
// ilan ve site sınırları uygulanır).
function persistPhotos(id, photos, opts) {
  const out = [];
  let dropped = 0, reason = null;
  const note = (r) => { dropped++; if (!reason) reason = r; };
  const ownerId = opts && opts.ownerId;
  const userQuota = userQuotaOf(userByUid(ownerId));          // hesap türüne göre
  const thumbs = opts && Array.isArray(opts.thumbs) ? opts.thumbs : [];
  const keep = opts && opts.keep ? (opts.keep === "all" ? "all" : new Set(opts.keep)) : null;
  // Bu ilanın KORUNAN (yeniden gönderilen) dosyaları da bütçeye sayılır;
  // üye kotasında bu ilan hariç tutulur, yerine burada hesaplanan yeni toplam girer.
  let listingBytes = 0;
  const otherBytes = userPhotoBytes(ownerId, id);
  (photos || []).slice(0, MAX_PHOTOS).forEach((p, i) => {
    if (typeof p !== "string") { note("bicim"); return; }
    if (/^u\/[\w.-]+$/.test(p) && /\.t\.(webp|jpg|png)$/.test(p)) { note("bicim"); return; }   // küçük görsel dosyası fotoğraf olarak gösterilemez
    // Yüklenmiş dosya yolu (u/…) YALNIZ bu ilanın mevcut fotoğrafıysa korunur (opts.keep). Aksi hâlde başka ilanın
    // fotoğraf yolunu yazan biri onu kendi ilanına bağlayıp ilanı silerek dosyayı sildirebilirdi.
    if (/^u\/[\w.-]+$/.test(p) && !(keep === "all" || (keep && keep.has(p)))) { note("bicim"); return; }
    if (/^u\/[\w.-]+$/.test(p) || /^assets\/img\//.test(p)) { // zaten dosya
      listingBytes += photoBytesOf([p]);
      out.push(p); return;
    }
    const m = DATA_URI.exec(p);
    if (!m) { note("bicim"); return; }
    const buf = Buffer.from(m[2], "base64");
    if (!buf.length) { note("bicim"); return; }
    if (buf.length > MAX_PHOTO_BYTES) { note("boyut"); return; }
    if (listingBytes + buf.length > LISTING_QUOTA) { note("ilanKota"); return; }
    if (ownerId && otherBytes + listingBytes + buf.length > userQuota) { note("uyeKota"); return; }
    if (USAGE_BYTES + buf.length > SITE_QUOTA) { note("depo"); return; }
    const name = id + "-" + (i + 1) + "-" + crypto.randomBytes(3).toString("hex") + (EXT_OF[m[1]] || ".jpg");
    try {
      if (!UPLOADS_OK && !checkUploadDir()) throw new Error(UPLOADS_ERR || "disk");
      fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
      noteWrite(name, buf.length);
      listingBytes += buf.length;
      out.push("u/" + name);
      // Küçük görsel (isteğe bağlı): fotoğrafla AYNI tür, başlık baytı doğru, sınır içinde, kotalar içinde. Olmazsa ilan
      // yine kaydedilir; kartlar o fotoğrafın özgününü gösterir (uyarı gerekmez).
      const tm = typeof thumbs[i] === "string" ? DATA_URI.exec(thumbs[i]) : null;
      const tn = thumbNameOf(name);
      if (tm && tn && (tm[1] === "jpg" ? "jpeg" : tm[1]) === (m[1] === "jpg" ? "jpeg" : m[1])) {
        const tb = Buffer.from(tm[2], "base64");
        if (tb.length && tb.length <= MAX_THUMB_BYTES && magicOk(tb, tm[1]) &&
            listingBytes + tb.length <= LISTING_QUOTA && (!ownerId || otherBytes + listingBytes + tb.length <= userQuota) &&
            USAGE_BYTES + tb.length <= SITE_QUOTA) {
          try { fs.writeFileSync(path.join(UPLOAD_DIR, tn), tb); noteWrite(tn, tb.length); listingBytes += tb.length; }
          catch (e) { console.error("Küçük görsel yazılamadı:", tn, e.code || e.message); }
        }
      }
    } catch (e) {
      UPLOADS_OK = false;
      note("disk");
      console.error("Fotoğraf yazılamadı:", name, e.code || e.message);
    }
  });
  if ((photos || []).length > MAX_PHOTOS) { dropped += photos.length - MAX_PHOTOS; if (!reason) reason = "adet"; }
  return { photos: out, dropped, reason };
}
const PHOTO_MSG = {
  disk: "Fotoğraflar sunucuya kaydedilemedi (depolama sorunu). İlan fotoğrafsız kaydedildi; yönetici depolamayı düzelttikten sonra fotoğraf ekleyebilirsiniz.",
  boyut: "Bazı fotoğraflar çok büyük olduğu için eklenemedi (fotoğraf başına en fazla " + Math.round(MAX_PHOTO_BYTES / 1024) + " KB).",
  bicim: "Bazı dosyalar desteklenmeyen biçimde olduğu için eklenemedi (yalnızca JPG, PNG, WEBP).",
  adet: "En fazla " + MAX_PHOTOS + " fotoğraf eklenebilir; fazlası atlandı.",
  ilanKota: "İlan başına fotoğraf alanı (" + Math.round(LISTING_QUOTA / 1048576) + " MB) doldu; kalan fotoğraflar eklenmedi.",
  uyeKota: "Hesabınızın fotoğraf alanı doldu. Eski ilanlarınızdan fotoğraf silerek yer açabilir ya da bizimle iletişime geçebilirsiniz.",
  depo: "Sitenin fotoğraf deposu doldu; fotoğraflar şimdilik kaydedilemiyor. Yönetici bilgilendirildi, lütfen daha sonra tekrar deneyin.",
};
const photoWarning = (r) => (r.dropped ? { photosDropped: r.dropped, photoWarning: PHOTO_MSG[r.reason] || PHOTO_MSG.bicim } : null);
function dropPhotos(photos) {
  (photos || []).forEach((p) => {
    if (!/^u\/[\w.-]+$/.test(p)) return;
    const name = p.slice(2);
    try { fs.unlinkSync(path.join(UPLOAD_DIR, name)); } catch (e) {}
    noteDelete(name);
    const tn = thumbNameOf(name);                      // küçük görseli de sil (eski fotoğraflarda yoktur)
    if (tn && PHOTO_SIZES.has(tn)) { try { fs.unlinkSync(path.join(UPLOAD_DIR, tn)); } catch (e) {} noteDelete(tn); }
  });
}

// Açılışta: boyut defterini kur ve HİÇBİR ilana bağlı olmayan (yetim) dosyaları
// temizle — ilan silinirken yazma hatası olsa bile disk şişmesin. Yeni yazılmış
// dosyalar (24 saatten yeni) korunur; kayıt akışının ortasında olabilirler.
const SWEEP_LOCK = path.join(DATA_DIR, "foto-supurme.kilit");
function sweepOrphanPhotos() {
  scanUploads();
  const used = new Set();
  for (const l of LISTINGS) for (const p of l.photos || []) {
    if (typeof p === "string" && p.indexOf("u/") === 0) { used.add(p.slice(2)); const tn = thumbNameOf(p.slice(2)); if (tn) used.add(tn); }
  }
  const limit = Date.now() - 24 * 3600 * 1000;
  let freed = 0, n = 0;
  // İlan dosyası bu açılışta yedekten kurtarıldıysa ya da ilk kurulum gibi boş açıldıysa "sahipsiz" görünen fotoğraflar aslında
  // kaybolan ilanlara ait olabilir: SİLME. (Eskiden bozuk dosyayla açılan sunucu bütün fotoğrafları süpürüyordu.)
  // Koruma KALICIDIR: kilit dosyası (DATA_DIR/foto-supurme.kilit) durdukça sonraki açılışlarda da silinmez; yalnız yönetici kaldırır
  // (POST /api/admin/photos/sweep-unlock), çünkü kaybolan ilan dosyası elle geri yüklenebilir ve fotoğraflar o zaman yeniden gerekir.
  const orphans = [...PHOTO_SIZES.keys()].filter((n) => !used.has(n)).length;
  if ((DEPO.recovered.length > 0 || SEEDED_THIS_BOOT) && orphans) { try { fs.writeFileSync(SWEEP_LOCK, new Date().toISOString() + " " + orphans + "\n"); } catch (e) { /* aşağıda yine silinmez */ } }
  const unsafe = DEPO.recovered.length > 0 || SEEDED_THIS_BOOT || fs.existsSync(SWEEP_LOCK);
  if (unsafe && orphans) console.error("VERİ UYARISI: fotoğraf süpürme KİLİTLİ (ilan dosyası kurtarıldı / yeniden kuruldu); " + orphans + " sahipsiz fotoğraf SİLİNMEDİ. Veriyi denetledikten sonra yönetim ucu ile kilidi kaldırın.");
  for (const name of [...PHOTO_SIZES.keys()]) {
    if (unsafe) break;
    if (used.has(name)) continue;
    const file = path.join(UPLOAD_DIR, name);
    try {
      if (fs.statSync(file).mtimeMs > limit) continue;
      const size = PHOTO_SIZES.get(name) || 0;
      fs.unlinkSync(file);
      noteDelete(name); freed += size; n += 1;
    } catch (e) { /* yoksay */ }
  }
  if (n) console.log("Yetim fotoğraf temizlendi:", n, "dosya,", Math.round(freed / 1024), "KB");
  console.log("Fotoğraf deposu:", Math.round(USAGE_BYTES / 1048576) + " MB / " +
    Math.round(SITE_QUOTA / 1048576) + " MB (" + PHOTO_SIZES.size + " dosya)");
}

// ── Mesajlar (ilan sahibine gelen talepler) ───────────────────────────────
const MSG_STORE = path.join(DATA_DIR, "messages.json");
function loadMessages() {
  return DEPO.read(MSG_STORE, () => [], Array.isArray);
}
function saveMessages(list) {
  DEPO.write(MSG_STORE, JSON.stringify(list, null, 1));
}
let MESSAGES = loadMessages();

// ── İlan şikayetleri (güven & güvenlik) ─────────────────────────────────
// Ziyaretçi ilanı şikayet eder; farklı kişilerden config.moderation.
// reportThreshold kadar AÇIK şikayet gelince ilan kendiliğinden yönetici
// incelemesine düşer. Ham IP SAKLANMAZ — tuzlu özet tutulur (KVKK).
const REPORT_STORE = path.join(DATA_DIR, "reports.json");
// İlanı kendiliğinden incelemeye alan şikayetçiler: telefonu doğrulanmış, askıda olmayan farklı üyeler
function qualifiedReporters(listingId) {
  const set = new Set();
  REPORTS.forEach((r) => {
    if (r.listingId !== listingId || r.status !== "open" || !r.uid) return;
    const m = USERS.find((x) => x.uid === r.uid);
    if (m && !m.banned && m.phoneVerified) set.add(r.uid);
  });
  return set;
}
function loadReports() {
  return DEPO.read(REPORT_STORE, () => [], Array.isArray);
}
function saveReports(list) {
  DEPO.write(REPORT_STORE, JSON.stringify(list, null, 1));
}
let REPORTS = loadReports();

// Mesaj okunmamış sayısı: satıcı tarafında kendi ilanlarına gelen ve
// okumadığı konuşmalar + alıcı tarafında yanıt gelmiş konuşmalar.
function unreadFor(uid) {
  if (!uid) return 0;
  const own = new Set(LISTINGS.filter((l) => l.ownerId === uid).map((l) => l.id));
  return MESSAGES.filter((m) => (own.has(m.listingId) && m.sellerRead !== true) ||
    (m.buyerId === uid && m.buyerRead === false)).length;
}

// ── Üyelik: kullanıcı hesapları (kayıt + giriş) ───────────────────────────
// Şifreler scrypt ile tuzlanarak saklanır; oturum jetonu HMAC ile imzalanır
// (sunucu yeniden başlayınca kullanıcılar düşmez, gizli anahtar DATA_DIR'de).
const USER_STORE = path.join(DATA_DIR, "users.json");
function loadUsers() {
  return DEPO.read(USER_STORE, () => [], Array.isArray);
}
function saveUsers(list) {
  LIST_VER++;                                    // gizlilik tercihi / takma ad / avatar değişince herkese açık liste yeniden üretilir
  DEPO.write(USER_STORE, JSON.stringify(list, null, 1), { mode: 0o600 });
}
let USERS = loadUsers();

const SECRET_FILE = path.join(DATA_DIR, "session.key");
function loadSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  try { return fs.readFileSync(SECRET_FILE, "utf8").trim(); } catch (e) {}
  const key = crypto.randomBytes(32).toString("hex");
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(SECRET_FILE, key, { mode: 0o600 });
  } catch (e) { /* yazılamadı: jetonlar yeniden başlatmada geçersiz olur */ }
  return key;
}
const SESSION_SECRET = loadSecret();
const SESSION_TTL = 30 * 24 * 60 * 60 * 1000; // 30 gün

function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString("hex");
  return "scrypt$" + salt + "$" + crypto.scryptSync(pw, salt, 64).toString("hex");
}
function verifyPassword(pw, stored) {
  const parts = String(stored || "").split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const calc = crypto.scryptSync(pw, parts[1], 64).toString("hex");
  return timingSafeEq(calc, parts[2]);
}
// ŞİFRE DEĞİŞİNCE ESKİ OTURUMLAR DÜŞER: jeton durumsuzdur (uid.sonKullanma.HMAC); veriliş zamanı
// sonKullanma − SESSION_TTL'den türetilir ve üyenin passChangedAt değerinden SONRA olmalıdır.
// (SESSION_TTL değiştirilirse eski jetonların türetilen veriliş zamanı kayar: en kötü durumda üye yeniden giriş yapar.)
function signSession(uid) {
  const u = USERS.find((x) => x.uid === uid);
  const iat = Math.max(Date.now(), u && u.passChangedAt ? u.passChangedAt + 1 : 0);
  const payload = uid + "." + (iat + SESSION_TTL);
  const sig = crypto.createHmac("sha256", SESSION_SECRET).update(payload).digest("hex").slice(0, 32);
  return payload + "." + sig;
}
function userFromToken(token) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) return null;
  const payload = parts[0] + "." + parts[1];
  const sig = crypto.createHmac("sha256", SESSION_SECRET).update(payload).digest("hex").slice(0, 32);
  if (!timingSafeEq(sig, parts[2])) return null;
  if (!(+parts[1] > Date.now())) return null;
  const u = USERS.find((x) => x.uid === parts[0]);
  if (u && u.passChangedAt && (+parts[1] - SESSION_TTL) <= u.passChangedAt) return null;   // şifre değişmeden önce verilmiş jeton
  return u && !u.banned ? u : null;
}
/** Şifre her değiştiğinde (üye, sıfırlama bağlantısı, yönetici ataması): eski oturumlar ve bekleyen sıfırlama bağlantısı geçersiz. */
function markPasswordChanged(u) { u.passChangedAt = Date.now(); delete u.reset; }
const currentUser = (req) => userFromToken(req.headers["x-user-token"] || "");
// Panel yetkisi iki yoldan gelir: admin şifresiyle alınan jeton ya da rolü
// "admin" olan üye oturumu (üyeler panelden yönetici yapılır).
const isAdminReq = (req) => checkToken(req) || ((currentUser(req) || {}).role === "admin");
// Mağazada görünen ad ve satıcı tipi: /api/seller ve sunucunun bastığı magaza.html AYNI kuralı kullanır (adını gizleyen üyenin gerçek adı hiçbir yerde çıkmaz)
function shopIdentity(u, listings) {
  const type = listings.some((l) => (l.seller || {}).type === "ofis") ? "ofis" : "sahibinden";
  return { type, name: (u.privacy || {}).hideName ? ownerAlias(u, type) : u.name };
}
const publicUser = (u) => ({ uid: u.uid, name: u.name, email: u.email, phone: u.phone || "", role: u.role || "user",
  privacy: { hideName: !!(u.privacy || {}).hideName, hidePhone: !!(u.privacy || {}).hidePhone, showEmail: !!(u.privacy || {}).showEmail, showAvatar: !!(u.privacy || {}).showAvatar },
  alias: u.alias || "", avatar: u.avatar || "", userType: u.userType || "bireysel",
  // Doğrulamalar: telefon (SMS-OTP), hesap türü, EİDS kimlik. VKN yalnız maskeli; kullanıcı kodu ASLA dönmez.
  phoneVerified: !!u.phoneVerified, accountKind: u.accountKind === "tuzel" ? "tuzel" : "gercek",
  vknMasked: u.vergiNo ? "•••••••" + String(u.vergiNo).slice(-3) : "",
  eids: { verified: !!u.eidsKullaniciKodu, at: u.eidsKullaniciKodu ? (u.eidsVerifiedAt || null) : null },
  // E-posta tercihi: yeni mesaj bildirimi varsayılan AÇIK (hizmet iletisi), üye kapatabilir
  notify: { messages: u.notifyMessages !== false } });
const phone10 = (u) => (u && u.phone && u.phone.wa ? String(u.phone.wa).slice(-10) : null);
function resetEidsIdentity(u) { delete u.eidsKullaniciKodu; delete u.eidsVerifiedAt; delete u.eidsVia; }
// Canlıya geçişte mock modda alınmış (sahte) kullanıcı kodları geçersizdir: kullanıcı e-Devlet ile yeniden doğrular.
if (EIDS_LIVE) { let nMock = 0; USERS.forEach((u) => { if (u.eidsKullaniciKodu && u.eidsVia !== "live") { resetEidsIdentity(u); nMock++; } }); if (nMock) { saveUsers(USERS); console.log("Mock EİDS kimliği temizlenen üye:", nMock); } }
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@.]+(\.[^\s@.]+)+$/;
const normEmail = (v) => String(v || "").trim().toLowerCase().slice(0, 120);
// Telefonu normalize eder: "05XX XXX XX XX" → {display, intl, wa} (yoksa null)
function normPhoneSrv(raw) {
  let d = String(raw || "").replace(/\D/g, "");
  if (d.startsWith("90")) d = d.slice(2);
  if (d.startsWith("0")) d = d.slice(1);
  if (d.length !== 10) return null;
  return {
    display: "0" + d.replace(/(\d{3})(\d{3})(\d{2})(\d{2})/, "$1 $2 $3 $4"),
    intl: "+90" + d, wa: "90" + d,
  };
}

// ── Kayıtlı aramalar: üye bir aramayı kaydeder, YENİ ilan sayısını görür ─────
const SEARCH_STORE = path.join(DATA_DIR, "searches.json");
function loadSearches() {
  return DEPO.read(SEARCH_STORE, () => [], Array.isArray);
}
function saveSearches(list) {
  DEPO.write(SEARCH_STORE, JSON.stringify(list, null, 1));
}
let SEARCHES = loadSearches();

// Kayıtlı aramanın sorgu dizesini ilanla eşleştirir (istemcideki applyFilters'ın
// sunucu karşılığı — yeni ilan sayacı bununla hesaplanır).
function listingMatchesQuery(l, qs) {
  const p = new URLSearchParams(qs || "");
  const eq = (k, v) => !p.get(k) || p.get(k) === String(v == null ? "" : v);
  if (!eq("segment", l.segment || "emlak")) return false;
  if (!eq("category", l.category) || !eq("kind", l.kind)) return false;
  if (!eq("city", l.city) || !eq("district", l.district) || !eq("rooms", l.rooms)) return false;
  if (p.get("brand") && !EDATA.sameBrand(l.brand, p.get("brand"))) return false;
  if (p.get("model") && !EDATA.modelMatch(l.model, p.get("model"))) return false;
  if (!eq("fuel", l.fuel) || !eq("gear", l.gear)) return false;
  const num = (k) => (p.get(k) === null ? null : +p.get(k));
  const min = num("min"), max = num("max"), minM2 = num("minM2"), maxM2 = num("maxM2");
  const maxAge = num("maxAge"), minYear = num("minYear"), maxKm = num("maxKm");
  if (min != null && !(l.price >= min)) return false;
  if (max != null && !(l.price <= max)) return false;
  if (minM2 != null && !(l.m2 >= minM2)) return false;
  if (maxM2 != null && !(l.m2 <= maxM2)) return false;
  if (maxAge != null && !(l.age != null && l.age <= maxAge)) return false;
  if (minYear != null && !(l.year >= minYear)) return false;
  if (maxKm != null && !(l.km <= maxKm)) return false;
  if (p.get("creditOk") && l.creditOk !== true) return false;
  if (p.get("swap") && l.swap !== true) return false;
  const feats = (p.get("features") || p.get("feature") || "").split("|").filter(Boolean);
  if (feats.length && !feats.every((f) => (l.features || []).includes(f))) return false;
  return true;
}

// ── Basit hız sınırı (bellek içi; IP + kova başına saatlik) ───────────────
const HITS = new Map(); // "kova|ip" → [zaman damgaları]
// Anahtar bazlı çekirdek: { ok, retryMs } döner (retryMs = en eski vuruşun pencereden çıkmasına kalan süre).
function hitLimit(key, max, windowMs) {
  const now = Date.now();
  const hits = (HITS.get(key) || []).filter((t) => now - t < windowMs);
  if (HITS.size > 20000) trimHits(now);  // bellek tavanı: tümünü silmek sınırları herkes için sıfırlıyordu
  if (hits.length >= max) { HITS.set(key, hits); return { ok: false, retryMs: Math.max(1000, windowMs - (now - hits[0])) }; }
  hits.push(now);
  HITS.set(key, hits);
  return { ok: true, retryMs: 0 };
}
// Sınırı TÜKETMEDEN bakar (başarısız girişleri saymak için: önce bak, hata olursa hitLimit ile say).
function peekLimit(key, max, windowMs) {
  const now = Date.now();
  return (HITS.get(key) || []).filter((t) => now - t < windowMs).length < max;
}
function trimHits(now) {
  for (const [k, v] of HITS) if (!v.length || now - v[v.length - 1] > 24 * 3600 * 1000) HITS.delete(k);
  if (HITS.size > 20000) { let n = HITS.size - 15000; for (const k of HITS.keys()) { if (n-- <= 0) break; HITS.delete(k); } }
}
// İSTEMCİ ADRESİ. Vekil sunucu (Railway) arkasında soket adresi vekilindir; gerçek adres başlıkta gelir. X-Forwarded-For'un SOL ucunu
// istemci kendisi yazabilir: eskiden o değer kullanıldığı için bütün IP başına sınırlar (giriş, kayıt, mesaj, şikayet) sahte başlıkla aşılabiliyordu.
// Kural: başlığa yalnız GÜVENİLEN bir vekilden geldiyse bakılır. Önce X-Real-IP (vekil yazar), yoksa X-Forwarded-For'un SAĞDAN
// TRUST_PROXY_HOPS'uncu değeri (vekilin eklediği). Varsayılan adım: Railway ortamında 1; başka yerde yalnız bağlantı aynı makineden
// (127.0.0.1: yerel vekil ve testler) geliyorsa 1, internetten doğrudan gelen bağlantıda 0 (başlık yok sayılır, soket adresi kullanılır).
// Hangi kaynağın kullanıldığı açılıştan sonraki ilk isteklerde günlüğe yazılır ("İstemci adresi kaynağı: …"), böylece canlıda doğrulanır.
const ON_RAILWAY = !!(process.env.RAILWAY_ENVIRONMENT || process.env.RAILWAY_ENVIRONMENT_NAME || process.env.RAILWAY_PROJECT_ID);
const PROXY_HOPS_ENV = /^\d$/.test(String(process.env.TRUST_PROXY_HOPS || "")) ? Number(process.env.TRUST_PROXY_HOPS) : null;
const PROXY_HOPS = PROXY_HOPS_ENV != null ? PROXY_HOPS_ENV : (ON_RAILWAY ? 1 : 0);
const IP_RE = /^[0-9a-fA-F:.]{3,45}$/;
const LOOPBACK = /^(127\.|::1$|::ffff:127\.)/;
function clientIpInfo(req) {
  const sock = (req.socket && req.socket.remoteAddress) || "?";
  const hops = PROXY_HOPS || (PROXY_HOPS_ENV == null && LOOPBACK.test(sock) ? 1 : 0);
  if (!hops) return { ip: sock, src: "soket" };
  const real = String(req.headers["x-real-ip"] || "").trim();
  if (IP_RE.test(real)) return { ip: real, src: "x-real-ip" };
  const xff = String(req.headers["x-forwarded-for"] || "").split(",").map((x) => x.trim()).filter(Boolean);
  const pick = xff[xff.length - hops];
  if (pick && IP_RE.test(pick)) return { ip: pick, src: "xff" };
  return { ip: sock, src: "soket" };
}
const clientIp = (req) => clientIpInfo(req).ip;
global.EMLAK_clientIp = clientIp;                    // visitor-server.js aynı kuralı kullanır
// Canlı doğrulama: ilk 200 istekte kaynak başına sayı + farklı adres sayısı (adresler tuzlu özetle sayılır, yazılmaz).
const IP_PROBE = { n: 0, src: {}, seen: new Set(), done: false };
function probeIp(req) {
  if (IP_PROBE.done) return;
  const i = clientIpInfo(req);
  IP_PROBE.n++; IP_PROBE.src[i.src] = (IP_PROBE.src[i.src] || 0) + 1;
  IP_PROBE.seen.add(crypto.createHash("sha256").update(i.ip).digest("hex").slice(0, 12));
  if (IP_PROBE.n === 30 || IP_PROBE.n === 200) {
    console.log("İstemci adresi kaynağı: " + JSON.stringify(IP_PROBE.src) + " · " + IP_PROBE.n + " istekte " + IP_PROBE.seen.size + " farklı adres (vekil adımı: " + PROXY_HOPS + ")");
    if (IP_PROBE.n === 200) { IP_PROBE.done = true; IP_PROBE.seen.clear(); }
  }
}
function rateLimit(req, bucket, max, windowMs) {
  return hitLimit(bucket + "|" + clientIp(req), max, windowMs).ok;
}
// Görüntülenme tekilleştirme: aynı IP aynı ilanı 12 saatte bir sayar
const VIEW_SEEN = new Map();
const VIEW_TTL = 12 * 60 * 60 * 1000;

const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");

// ── Admin oturumları (bellek içi token; yeniden başlatınca sıfırlanır) ────
// Eskiden config.js'te varsayılan bir şifre vardı (açık depoda herkes görürdü).
// Artık yalnız ortam değişkeni; yoksa her açılışta RASTGELE geçici şifre üretilir
// ve günlüğe yazılır — yönetici kilitlenmez, ama kimse tahmin edemez.
const ADMIN_PASS_SET = !!process.env.ADMIN_PASS;
const ADMIN_PASS = process.env.ADMIN_PASS || crypto.randomBytes(9).toString("base64url");
if (!ADMIN_PASS_SET) {
  console.warn("⚠ ADMIN_PASS tanımlı değil. Bu açılış için GEÇİCİ yönetici şifresi: " + ADMIN_PASS +
    "  (Railway › Variables › ADMIN_PASS ile kalıcı bir şifre belirleyin; ayrıca ADMIN_EMAIL tanımlayabilirsiniz.)");
}
// Bu e-posta ile açılan/giren hesap otomatik yönetici olur (ilk kurulum kolaylığı)
const ADMIN_EMAIL = String(process.env.ADMIN_EMAIL || "").trim().toLowerCase();
const TOKENS = new Map(); // token → sonGeçerlilik (ms)
const TOKEN_TTL = 12 * 60 * 60 * 1000; // 12 saat
function checkToken(req) {
  const t = req.headers["x-admin-token"] || "";
  const exp = TOKENS.get(t);
  if (!exp || exp < Date.now()) { TOKENS.delete(t); return false; }
  return true;
}
function timingSafeEq(a, b) {
  const ba = Buffer.from(String(a)), bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(body);
}
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) { reject(new Error("too-large")); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")); }
      catch (e) { reject(new Error("bad-json")); }
    });
    req.on("error", reject);
  });
}

// ── İhale (açık artırma) modülü: auctions.js ────────────────────────────
const AUCTIONS = require("./auctions.js").create({
  DATA_DIR, CONF, sendJson, readBody, currentUser, isAdminReq, rateLimit, str,
  listing: (id) => LISTINGS.find((x) => x.id === id),
  listings: () => LISTINGS,
  publishEnabled: () => PUBLISH_ENABLED,
  notify: (uid, n) => pushNotification(uid, n),
});

// ── EİDS Taşınmaz API V2.3 (mock/live) + arka plan servisi: eids/ ──────────
// Varsayılan EIDS_MODE=mock: canlı EİDS'e istek ATILMAZ. Canlı için EIDS_MODE=live + EIDS_FIRMA_KODU
// EIDS_BASIC_USER EIDS_BASIC_PASS (EIDS_API_URL isteğe bağlı) — hepsi yalnız ENV.
const EIDS_LIB = require("./eids/client.js");
const ARAC = require("./eids/arac.js");
const IDENTITY = require("./eids/identity.js");
const SMS = require("./sms/index.js");
const brokenClient = (what) => ({ mode: "live-yapilandirma-eksik", check: async () => ({ outcome: "ADMIN_ALARM", code: "CONFIG", httpStatus: null, errCodes: [], data: null, retry: "none", alarm: "EİDS canlı mod yapılandırması eksik/hatalı (" + what + "; EIDS_* ENV).", notifyUser: true, userMessage: EIDS_LIB.GENERIC_MESSAGE }) });
const safeCreate = (fn, what) => { try { return fn(); } catch (e) { console.error("EİDS canlı mod kurulamadı (" + what + "): " + (e && e.message ? e.message : "yapılandırma eksik")); return null; } };
const EIDS_CLIENT = safeCreate(() => EIDS_LIB.createClient(process.env), "taşınmaz") || brokenClient("taşınmaz");
const ARAC_CLIENT = safeCreate(() => ARAC.createAracClient(process.env), "araç") || brokenClient("araç");
const IDENTITY_CLIENT = safeCreate(() => IDENTITY.createIdentityClient(process.env), "kimlik") ||
  { mode: "live-yapilandirma-eksik", getKullaniciKodu: async () => ({ ok: false, code: "CONFIG", httpStatus: null, userMessage: CONF.eids.identityGeneric, retryable: false, alarm: "EİDS kimlik istemcisi yapılandırması eksik (EIDS_* ENV)." }) };
const EIDS_DIAG = EIDS_LIB.createDiagnostics(process.env);
const EIDS_STATE = IDENTITY.createStateStore({ ttlMs: 10 * 60 * 1000, file: path.join(DATA_DIR, "eids-state.json") });
const SMS_PROVIDER = SMS.createSmsProvider(process.env);
const OTP = SMS.createOtp({ provider: SMS_PROVIDER, secret: SESSION_SECRET, config: { brand: CONF.brand.name, site: String(CONF.seo.siteUrl || "").replace(/^https?:\/\/(www\.)?/i, "").replace(/\/.*$/, "") } });
const GSM_FORMAT = [10, 11, 12].indexOf(Number(process.env.EIDS_GSM_FORMAT)) >= 0 ? Number(process.env.EIDS_GSM_FORMAT) : 10;
const NOTIFS_FILE = path.join(DATA_DIR, "notifications.json");
let NOTIFS = [];
try { NOTIFS = DEPO.read(NOTIFS_FILE, () => [], Array.isArray); } catch (e) { NOTIFS = []; console.error("Bildirim dosyası okunamadı; bildirimler boş başlatıldı."); }
function pushNotification(uid, n) {
  if (!uid) return;
  const list = NOTIFS.filter((x) => x.uid === uid);
  if (list.length >= 100) NOTIFS = NOTIFS.filter((x) => x !== list[0]);
  NOTIFS.push({ id: "N" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), uid, at: new Date().toISOString(), type: String(n.type || ""), title: String(n.title || "").slice(0, 120), text: String(n.text || "").slice(0, 400), ilanId: n.ilanId || null, read: false });
  try { DEPO.write(NOTIFS_FILE, JSON.stringify(NOTIFS)); } catch (e) { /* bildirim kaybı ilan akışını durdurmaz */ }
}
// ── E-POSTA (mail.js): şifre sıfırlama · yeni mesaj bildirimi · kayıtlı arama bildirimi ─────────────
// Yalnız bu ÜÇ hizmet iletisi gönderilir; pazarlama/duyuru iletisi YOKTUR (launchNotify listesi kullanılmaz).
// Ayar YALNIZ ENV (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM). Ayar yoksa MAIL.ready() false:
// hiçbir uç "gönderildi" demez. Süreler/sınırlar config.mail'dedir. Günlüğe adres, jeton, gövde yazılmaz.
const MAIL_LIB = require("./mail.js");
const MAIL = MAIL_LIB.create(process.env, { fromName: CONF.company.title });
const MAILC = CONF.mail || {};
const RESET_MIN = MAILC.resetMinutes || 30;
const MSG_MAIL_GAP = (MAILC.messageGapMinutes || 30) * 60 * 1000;
const ALERT_EVERY = (MAILC.alertEveryHours || 24) * 60 * 60 * 1000;
const ALERT_ITEMS = MAILC.alertItems || 10;
console.log("E-posta gönderimi: " + (MAIL.ready() ? "açık" : "kapalı (eksik: " + MAIL.status().missing.join(", ") + ")"));
const MAIL_FOOT = CONF.company.title + " · " + String(CONF.company.legalName || "").replace(/\.$/, "") + ". Bu ileti hesabınızla ilgili bir hizmet bildirimidir.";
const MAIL_OFF_MSG = "E-posta gönderimi şu an kullanılamıyor.";
let mailTestAt = 0;   // deneme e-postası: dakikada bir
/** Üyeye hizmet iletisi. Dönüş: kuyruğa alındı mı (gönderildi demek DEĞİLDİR; sonuç cb ile gelir). */
function mailUser(u, kind, subject, heading, blocks, footer, cb) {
  if (!u || !u.email || !MAIL.ready()) { if (cb) cb(new Error("mail-kapali")); return false; }
  const body = MAIL_LIB.compose({ heading, blocks, footer: (footer ? footer + " " : "") + MAIL_FOOT });
  return MAIL.send({ to: u.email, subject, text: body.text, html: body.html, kind }, cb);
}
// Adres başına hız sınırı (bellek içi; anahtar adresin özeti — adres bellekte de düz tutulmaz)
const ADDR_HITS = new Map();
function addrLimit(bucket, email, max, windowMs) {
  const key = bucket + "|" + crypto.createHmac("sha256", SESSION_SECRET).update("addr|" + email).digest("hex").slice(0, 24);
  const now = Date.now();
  const hits = (ADDR_HITS.get(key) || []).filter((t) => now - t < windowMs);
  if (ADDR_HITS.size > 5000) ADDR_HITS.clear();
  if (hits.length >= max) { ADDR_HITS.set(key, hits); return false; }
  hits.push(now); ADDR_HITS.set(key, hits);
  return true;
}
// Şifre sıfırlama: jetonun kendisi SAKLANMAZ, yalnız HMAC-SHA256 özeti + son geçerlilik (tek kullanım, RESET_MIN dk)
const resetDigest = (token) => crypto.createHmac("sha256", SESSION_SECRET).update("reset|" + token).digest("hex");
function sendResetMail(u) {
  const token = crypto.randomBytes(32).toString("base64url");
  u.reset = { h: resetDigest(token), exp: Date.now() + RESET_MIN * 60 * 1000 };   // yeni istek eskisini geçersiz kılar
  saveUsers(USERS);
  // Jeton adresin PARÇA (#) kısmındadır: sunucu günlüklerine ve Referer başlığına düşmez
  mailUser(u, "sifre", "Şifre sıfırlama bağlantınız", "Şifrenizi sıfırlayın", [
    { p: CONF.company.title + " hesabınız için şifre sıfırlama isteği aldık. Yeni şifrenizi aşağıdaki bağlantıdan belirleyebilirsiniz." },
    { link: { label: "Yeni şifre belirle", url: SITE + "/sifre-sifirla.html#t=" + token } },
    { p: "Bağlantı " + RESET_MIN + " dakika geçerlidir ve yalnızca bir kez kullanılabilir. Bu isteği siz yapmadıysanız bu e-postayı yok sayın; şifreniz değişmez." },
  ]);
}
function purgeExpiredResets() {
  let n = 0; const now = Date.now();
  USERS.forEach((u) => { if (u.reset && !(u.reset.exp > now)) { delete u.reset; n++; } });
  if (n) saveUsers(USERS);
}
// Yeni mesaj bildirimi: ileti METNİ, gönderenin telefonu ve e-postası e-postaya YAZILMAZ; yalnız ilan başlığı + bağlantı.
// Alıcı okumadığı sürece konuşma başına MSG_MAIL_GAP içinde en çok bir e-posta (wasRead: önceki iletileri okumuş muydu).
function notifyMessageMail(m, l, toRole, wasRead) {
  const uid = toRole === "seller" ? (l && l.ownerId) : m.buyerId;
  const u = uid ? USERS.find((x) => x.uid === uid) : null;
  if (!u || u.banned || u.notifyMessages === false || !MAIL.ready()) return false;
  const now = Date.now();
  m.mailAt = m.mailAt || {};
  if (!wasRead && m.mailAt[toRole] && now - m.mailAt[toRole] < MSG_MAIL_GAP) return false;
  // Üst sınır: her yeni ileti ayrı konuşma açabildiği için alıcı başına saatlik tavan (site, e-posta yağdırma aracı olmasın)
  if (!addrLimit("mesaj", u.email, MAILC.messageMaxPerHour || 20, 60 * 60 * 1000)) return false;
  m.mailAt[toRole] = now;
  const title = str(m.listingTitle || (l && l.title) || "", 80);
  return mailUser(u, "mesaj", "Yeni mesajınız var" + (title ? ": " + title : ""), "Yeni mesajınız var", [
    { p: (title ? "“" + title + "” ilanıyla ilgili konuşmanızda" : "Bir konuşmanızda") + " yeni bir mesaj var." },
    { link: { label: "Mesajı oku ve cevap ver", url: SITE + "/hesap.html#mesajlar-" + m.mid } },
    { p: "Güvenliğiniz için mesajın metni bu e-postada yer almaz." },
  ], "Bu bildirimi Hesabım › Hesap Bilgileri bölümünden kapatabilirsiniz.");
}
// Kayıtlı arama bildirimi: arama başına AÇIK talep (varsayılan kapalı, onay zamanı saklanır). Saatlik iş, aramanın
// son bildiriminden sonra YAYINA GİREN ilanları listingMatchesQuery() ile bulur; üye başına ALERT_EVERY içinde en çok
// BİR özet e-postası, en çok ALERT_ITEMS ilan (yalnız pub() alanları). Durum yalnız ileti kabul edilince ilerler.
const unsubSig = (x) => crypto.createHmac("sha256", SESSION_SECRET).update("unsub|" + x.sid + "|" + x.uid).digest("hex").slice(0, 32);
const unsubUrl = (x) => SITE + "/eposta-iptal?s=" + encodeURIComponent(x.sid) + "&k=" + unsubSig(x);
const activatedAt = (l) => Date.parse(l.eidsVerifiedAt || l.date) || 0;   // yayına giriş: EİDS olumlu yanıt zamanı
const ALERT_PENDING = new Set();   // kuyrukta özeti bekleyen üyeler (aynı özet iki kez kuyruğa girmesin)
function runSearchAlerts() {
  purgeExpiredResets();
  if (!MAIL.ready()) return { ok: false, queued: 0, reason: "mail-kapali" };
  const now = Date.now(), nowIso = new Date(now).toISOString();
  const active = LISTINGS.filter((l) => l.status === "active");
  const byUser = new Map();
  SEARCHES.forEach((x) => { if (x.alert && x.alert.on === true) { if (!byUser.has(x.uid)) byUser.set(x.uid, []); byUser.get(x.uid).push(x); } });
  let queued = 0;
  byUser.forEach((list, uid) => {
    const u = USERS.find((x) => x.uid === uid);
    if (!u || u.banned || ALERT_PENDING.has(uid)) return;
    if (u.alertMailAt && now - Date.parse(u.alertMailAt) < ALERT_EVERY) return;
    const groups = []; let room = ALERT_ITEMS;
    list.forEach((x) => {
      const since = Date.parse(x.alert.since || x.alert.at) || now;
      const sent = new Set(x.alert.sentIds || []);
      const hits = active.filter((l) => l.ownerId !== uid && activatedAt(l) > since && !sent.has(l.id) && listingMatchesQuery(l, x.qs))
        .sort((a, b) => activatedAt(b) - activatedAt(a));
      if (!hits.length) return;
      groups.push({ x, hits, shown: hits.slice(0, Math.max(0, room)) });
      room -= Math.min(room, hits.length);
    });
    if (!groups.length) return;
    const blocks = [{ p: "Bildirim açtığınız kayıtlı aramalarınıza uyan yeni ilanlar yayına girdi." }];
    let total = 0;
    groups.forEach((g) => {
      total += g.hits.length;
      blocks.push({ p: "“" + str(g.x.name, 80) + "” aramanıza uyan " + g.hits.length + " yeni ilan:" });
      if (g.shown.length) blocks.push({ list: g.shown.map(pub).map((l) => ({ title: l.title, sub: trNum(l.price) + " ₺" + priceUnit(l) + " · " + [l.city, l.district].filter(Boolean).join(" / "), url: listingUrl(l) })) });
      if (g.hits.length > g.shown.length) blocks.push({ p: "Bu aramada " + (g.hits.length - g.shown.length) + " ilan daha var." });
      blocks.push({ link: { label: "Bu aramanın tüm sonuçları", url: SITE + "/ilanlar.html?" + new URLSearchParams(g.x.qs).toString() } });
      blocks.push({ link: { label: "Bu aramanın e-postalarını kapat", url: unsubUrl(g.x) } });
    });
    blocks.push({ link: { label: "Aramalarımı yönet", url: SITE + "/hesap.html#aramalar" } });
    ALERT_PENDING.add(uid);
    const ok = mailUser(u, "arama", "Kayıtlı aramanıza uyan " + total + " yeni ilan", "Aramanıza uyan yeni ilanlar", blocks,
      "Bu e-postayı, ilgili kayıtlı arama için bildirimi siz açtığınız için aldınız.", (err) => {
        ALERT_PENDING.delete(uid);
        if (err || USERS.indexOf(u) < 0) return;               // gönderilemedi: durum ilerlemez, sonraki çalışmada yeniden denenir
        u.alertMailAt = new Date().toISOString();
        groups.forEach((g) => {
          if (SEARCHES.indexOf(g.x) < 0 || !g.x.alert) return;
          g.x.alert.since = nowIso; g.x.alert.lastMailAt = u.alertMailAt;
          g.x.alert.sentIds = (g.x.alert.sentIds || []).concat(g.hits.map((l) => l.id)).slice(-300);
        });
        saveUsers(USERS); saveSearches(SEARCHES);
      });
    if (ok) queued++; else ALERT_PENDING.delete(uid);
  });
  return { ok: true, queued };
}
// "Bu aramanın e-postalarını kapat": imzalı bağlantı, giriş gerekmez. GET onay sayfası gösterir, POST kapatır.
function unsubPage(title, text, form) {
  return '<!DOCTYPE html>\n<html lang="tr"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">' +
    "<title>" + htmlEsc(title) + " | " + htmlEsc(CONF.brand.name) + '</title><meta name="robots" content="noindex, nofollow">' +
    '<link rel="stylesheet" href="/assets/style.css"></head><body data-page="eposta-iptal"><main class="container section" style="max-width:560px;padding-top:60px;text-align:center">' +
    '<h1 style="font-size:1.5rem">' + htmlEsc(title) + '</h1><p style="color:var(--muted);margin:14px 0 24px">' + htmlEsc(text) + "</p>" + (form || "") +
    '<p style="margin-top:18px"><a class="btn ghost" href="/hesap.html#aramalar">Aramalarımı yönet</a> <a class="btn ghost" href="/">Ana sayfa</a></p></main></body></html>';
}
function handleUnsubscribe(req, res) {
  const out = (code, html) => {
    res.writeHead(code, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": CSP, "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer" });
    res.end(req.method === "HEAD" ? undefined : stampAssets(html));
  };
  if (["GET", "HEAD", "POST"].indexOf(req.method) < 0) { res.writeHead(405, { Allow: "GET, HEAD, POST", "Content-Type": "text/plain; charset=utf-8" }); return res.end("Method Not Allowed"); }
  if (!rateLimit(req, "unsub", 60, 60 * 60 * 1000)) return out(429, unsubPage("Çok fazla deneme", "Lütfen daha sonra tekrar deneyin."));
  const sid = String(req.__query.get("s") || "").slice(0, 40), k = String(req.__query.get("k") || "").slice(0, 64);
  const x = /^[a-f0-9]{32}$/.test(k) ? SEARCHES.find((y) => y.sid === sid && timingSafeEq(unsubSig(y), k)) : null;
  if (!x) return out(404, unsubPage("Bağlantı geçersiz", "Bu bağlantı geçersiz ya da arama artık kayıtlı değil. Bildirimlerinizi Hesabım › Aramalarım bölümünden yönetebilirsiniz."));
  const name = "“" + str(x.name, 80) + "”";
  if (req.method === "POST") {
    if (x.alert && x.alert.on) { x.alert = Object.assign({}, x.alert, { on: false, offAt: new Date().toISOString() }); saveSearches(SEARCHES); }
    return out(200, unsubPage("E-posta bildirimi kapatıldı", name + " araması için artık e-posta gönderilmeyecek. Kayıtlı aramanız silinmedi; bildirimi Hesabım › Aramalarım bölümünden yeniden açabilirsiniz."));
  }
  if (!(x.alert && x.alert.on)) return out(200, unsubPage("Bildirim zaten kapalı", name + " araması için e-posta bildirimi kapalı."));
  return out(200, unsubPage("E-posta bildirimini kapat", name + " aramasına uyan yeni ilanlar için e-posta gönderilmesin mi?",
    '<form method="post" action="/eposta-iptal?s=' + encodeURIComponent(sid) + "&amp;k=" + k + '"><button class="btn" type="submit">Bu aramanın e-postalarını kapat</button></form>'));
}

const EIDS_SVC = require("./eids/service.js");
const EIDS = EIDS_SVC.create({
  dataDir: DATA_DIR, client: EIDS_CLIENT, aracClient: ARAC_CLIENT, normalizePlaka: ARAC.normalizePlaka, config: CONF.eids,
  onApproved: (l, data, api) => { applyEidsData(l, data, api); return publishIfEligible(l); },
  onReauth: (uid) => { const u = USERS.find((x) => x.uid === uid); if (u) { resetEidsIdentity(u); saveUsers(USERS); } },
  getListing: (id) => LISTINGS.find((x) => x.id === id),
  getUser: (uid) => USERS.find((x) => x.uid === uid),
  saveListings: () => saveListings(LISTINGS),
  notify: pushNotification,
});

// ── YAYIN KURALI — TEK KAPI ─────────────────────────────────────────────────────────
// Bir ilan YALNIZ şu koşulların tümüyle yayında olabilir: ana anahtar açık + EİDS olumlu yanıtı (ONAYLI) +
// publish_until geçmemiş + kategori EİDS kapsamında (emlak/vasıta). `status = "active"` ataması YALNIZ buradadır.
const eidsApiOf = (l) => (l.segment === "emlak" ? "tasinmaz" : l.segment === "vasita" ? "arac" : null);   // "diger": yayın şimdilik kapalı
const eidsKeyOf = (l) => (l.segment === "vasita" ? (ARAC.normalizePlaka((l.details || {}).plaka) || "") : String((l.details || {}).tasinmazNo || ""));
function eligibleForPublish(l) {
  return PUBLISH_ENABLED && !!eidsApiOf(l) && !!l.eidsCheck && l.eidsCheck.state === "ONAYLI" &&
    (!EIDS_LIVE || l.eidsCheck.mode === "live") &&            // mock modda alınmış onay canlıda geçmez
    typeof l.publishUntil === "string" && Date.parse(l.publishUntil) > Date.now();
}
function publishIfEligible(l) {
  if (!eligibleForPublish(l)) return false;
  const owner = l.ownerId ? USERS.find((x) => x.uid === l.ownerId) : null;
  if (!owner || owner.banned || l.reported || l.adminRemoved) return false;   // yönetimin kaldırdığı ilan sahibinin düzenlemesiyle geri gelemez
  delete l.bannedHold;
  l.status = "active";
  return true;
}
const trEq = (a, b) => String(a || "").toLocaleLowerCase("tr-TR").trim() === String(b || "").toLocaleLowerCase("tr-TR").trim();
const trTitle = (v) => String(v || "").toLocaleLowerCase("tr-TR").replace(/(^|[\s\-\/.(])(\p{L})/gu, (m, a, b) => a + b.toLocaleUpperCase("tr-TR")).trim();
/** EİDS'den dönen bilgiler ilana yazılır ve KİLİTLENİR (kullanıcı/yönetici düzenlemesi değiştiremez). */
function applyEidsData(l, data, api) {
  const lock = [];
  if (api === "arac") {
    if (data.markaAdi) { l.brand = EDATA.canonBrand(data.markaAdi) || trTitle(data.markaAdi); lock.push("brand"); }
    if (data.ticariAdi) { l.model = trTitle(data.ticariAdi); lock.push("model"); }
    if (Number(data.modelYili) > 1900) { l.year = Number(data.modelYili); lock.push("year"); }
  } else {
    const cities = (CONF.market && CONF.market.cities) || {};
    if (data.il) { const key = Object.keys(cities).find((c) => trEq(c, data.il)); l.city = key || trTitle(data.il); lock.push("city"); }
    if (data.ilce) {
      const dmap = (cities[l.city] && (cities[l.city].districts || cities[l.city])) || {};
      const dk = Object.keys(dmap).find((d) => trEq(d, data.ilce));
      l.district = dk || trTitle(data.ilce); lock.push("district");
    }
    if (data.mahalle) { l.locality = trTitle(data.mahalle); lock.push("locality"); }
    l.details = Object.assign({}, l.details);
    if (data.ada != null && data.ada !== "") { l.details.adaNo = String(data.ada).slice(0, 20); lock.push("details.adaNo"); }
    if (data.parsel != null && data.parsel !== "") { l.details.parselNo = String(data.parsel).slice(0, 20); lock.push("details.parselNo"); }
  }
  l.eidsLock = lock;
  l.publishUntil = l.eidsCheck.publishUntil;
  l.eidsVerifiedAt = l.eidsCheck.checkedAt;
}
/** Düzenlemede kilitli alanlar eski (EİDS) değerinde kalır. */
function keepLocked(prev, merged) {
  if (!merged || !Array.isArray(prev.eidsLock)) return merged;
  prev.eidsLock.forEach((f) => {
    if (f.indexOf("details.") === 0) { const k = f.slice(8); merged.details = Object.assign({}, merged.details); merged.details[k] = (prev.details || {})[k]; }
    else merged[f] = prev[f];
  });
  return merged;
}
/** İlan için EİDS yetki sorgusu açar (arka plan). Kilit kapalıysa / kategori kapsam dışıysa null. */
function requestPublish(l, opts) {
  if (!PUBLISH_ENABLED || !eidsApiOf(l) || l.adminRemoved) return null;   // yönetimin kaldırdığı ilan için sorgu açılmaz
  const u = l.ownerId ? USERS.find((x) => x.uid === l.ownerId) : null;
  if (!u) return null;                                // sahipsiz (yönetici şifresiyle girilen) ilan yayına giremez
  return EIDS.submit(l.id, { vergiNo: u.accountKind === "tuzel" ? (u.vergiNo || null) : null, silent: !!(opts && opts.silent) });
}
const RENEW_GRACE_MS = ((CONF.eids && CONF.eids.renewGraceHours) || 24) * 3600 * 1000;
/** Askıya alınan üyenin ilanı yayında kalmaz (silinmez: `pending` + bannedHold; askı kalkınca EİDS onayı geçerliyse geri döner). */
function holdOwnerless() {
  let n = 0;
  LISTINGS.forEach((l) => {
    if (l.status !== "active") return;
    const o = l.ownerId ? USERS.find((x) => x.uid === l.ownerId) : null;
    if (o && o.banned) { l.status = "pending"; l.bannedHold = true; n++; }
  });
  if (n) { saveListings(LISTINGS); console.log("Sahibi askıda olan ilan yayından alındı:", n); }
  return n;
}
/** Günlük iş (saatlik çalışır): publish_until geçen ilan yayından kalkar (silinmez); sahibi "İlanı yenile" ile yeni sorgu açar. */
function expirePublished() {
  let n = 0;
  const now = Date.now();
  LISTINGS.forEach((l) => {
    // Yenileme sorgusu sürerken ilan yayında kalır, ama en çok renewGraceHours: askıda kalan sorgu ilanı süresiz yayında tutmasın.
    const waiting = l.eidsCheck && l.eidsCheck.state === "EIDS_BEKLIYOR";
    const until = typeof l.publishUntil === "string" ? Date.parse(l.publishUntil) : NaN;
    if (l.status === "active" && until <= now && !(waiting && until + RENEW_GRACE_MS > now)) {
      l.status = "rejected";
      l.eidsCheck = Object.assign({}, l.eidsCheck, { state: "SURESI_DOLDU", message: "İlan süresi doldu. Yeniden yayınlamak için ilanı yenileyin (yeni EİDS yetki sorgusu yapılır)." });
      pushNotification(l.ownerId, { type: "eids_sure", title: "İlan süreniz doldu", text: "“" + l.title + "” yayından kaldırıldı. Hesabım › İlanlarım'dan yenileyebilirsiniz.", ilanId: l.id });
      n++;
    }
  });
  if (n) { saveListings(LISTINGS); console.log("Süresi dolan ilan yayından kaldırıldı:", n); }
  return n;
}
/** Bakanlık iptal bildirimi: yönetici tek tıkla "yetki düştü" yapar. */
function revokeListing(l, note) {
  EIDS.cancel(l.id);
  l.status = "rejected";
  l.eidsCheck = Object.assign({}, l.eidsCheck, { state: "YETKI_DUSTU", message: "Bu ilan için EİDS yetkisi sona erdiği bildirildi; ilan yayından kaldırıldı.", revokedAt: new Date().toISOString() });
  delete l.publishUntil;
  EIDS.audit({ type: "note", ilanNo: l.id, tasinmazId: l.segment === "emlak" ? Number((l.details || {}).tasinmazNo) || null : null, plaka: l.segment === "vasita" ? ARAC.normalizePlaka((l.details || {}).plaka) : null, note: "Yetki düştü (yönetici)" + (note ? ": " + String(note).slice(0, 120) : "") });
  pushNotification(l.ownerId, { type: "eids_yetki", title: "İlan yayından kaldırıldı", text: "“" + l.title + "” için EİDS yetkisinin sona erdiği bildirildi. Yetki yeniden verilirse Hesabım › İlanlarım'dan yeniden deneyebilirsiniz.", ilanId: l.id });
  saveListings(LISTINGS);
}
const cookieOf = (req, name) => { const m = new RegExp("(?:^|;\\s*)" + name + "=([^;]*)").exec(String(req.headers.cookie || "")); return m ? m[1] : ""; };

async function handleApi(req, res, urlPath) {
  if (/^\/api\/(auctions?|my\/auctions|admin\/auctions?)(\/|$)/.test(urlPath)) {
    const done = await AUCTIONS.handle(req, res, urlPath);
    if (done !== false) return;
  }
  // ── AI İlan Stüdyosu (ai-studio.js) ───────────────────────────────────
  // GET /api/ai/status — Claude görsel analizi açık mı (ANTHROPIC_API_KEY)
  // GET /api/site/status — herkese açık: ilan yayınlama kilitli mi? (üye çağrısı bandı ve ilan-ver uyarısı için)
  if (urlPath === "/api/site/status" && req.method === "GET") {
    return sendJson(res, 200, { publishEnabled: PUBLISH_ENABLED, mail: MAIL.ready() });
  }
  if (urlPath === "/api/ai/status" && req.method === "GET") {
    return sendJson(res, 200, { vision: STUDIO.available() });
  }
  // POST /api/ai/studio {text, images:[dataURL], hints} — üyelik ister
  // (maliyetli uç: üye başına hız sınırı); fotoğraflar diske yazılmaz.
  if (urlPath === "/api/ai/studio" && req.method === "POST") {
    const user = currentUser(req);
    const admin = isAdminReq(req);
    if (!user && !admin) return sendJson(res, 401, { error: "AI analizi için giriş yapın." });
    const SC = CONF.studio || {};
    if (!admin && !rateLimit(req, "studio", SC.aiPerHour || 12, 60 * 60 * 1000)) {
      return sendJson(res, 429, { error: "Saatlik AI analiz sınırına ulaştınız; tarayıcı analizi kullanılıyor." });
    }
    const b = await readBody(req, (SC.aiBodyMB || 8) * 1024 * 1024);
    const r = await STUDIO.analyze(b);
    return sendJson(res, r.ok ? 200 : (r.code || 500), r.ok ? r : { error: r.error });
  }

  // ── Üyelik uçları ─────────────────────────────────────────────────────
  // POST /api/auth/register — yeni hesap
  if (urlPath === "/api/auth/register" && req.method === "POST") {
    if (!rateLimit(req, "reg", 5, 60 * 60 * 1000)) {
      return sendJson(res, 429, { error: "Çok fazla kayıt denemesi. Daha sonra tekrar deneyin." });
    }
    const b = await readBody(req, 8192);
    const name = str(b.name, 80), email = normEmail(b.email), pw = String(b.password || "");
    const phone = normPhoneSrv(b.phone);
    // Kullanım Koşulları + KVKK Aydınlatma Metni onayı zorunlu (kayıt altına alınır)
    if (b.consent !== true) return sendJson(res, 400, { error: "Kullanım Koşulları ve KVKK Aydınlatma Metni'ni onaylamanız gerekir." });
    if (name.length < 2) return sendJson(res, 400, { error: "Ad soyad en az 2 karakter olmalı." });
    if (!EMAIL_RE.test(email)) return sendJson(res, 400, { error: "Geçerli bir e-posta girin." });
    if (pw.length < 8) return sendJson(res, 400, { error: "Şifre en az 8 karakter olmalı." });
    if (!phone) return sendJson(res, 400, { error: "Geçerli bir telefon girin (örn. 05XX XXX XX XX)." });
    if (USERS.some((u) => u.email === email)) return sendJson(res, 409, { error: "Bu e-posta ile zaten bir hesap var. Giriş yapın." });
    if (USERS.length >= (LIMITS.maxMembers || 5000)) return sendJson(res, 429, { error: "Üye kapasitesi dolu." });
    // Site geneli saatlik tavan: adres başına sınır aşılsa bile üye dosyası sahte kayıtla doldurulamasın
    if (!hitLimit("reg-site", LIMITS.registerPerHourSite || 300, 60 * 60 * 1000).ok) return sendJson(res, 429, { error: "Şu an çok fazla kayıt isteği var. Biraz sonra tekrar deneyin." });
    const u = {
      uid: "U" + Date.now().toString(36).toUpperCase() + crypto.randomBytes(2).toString("hex").toUpperCase(),
      name, email, phone, pass: hashPassword(pw),
      role: "user",                                    // yeni hesap ASLA kendiliğinden yönetici olmaz (e-posta kayıtta doğrulanmaz)
      created: new Date().toISOString(),
      consent: { at: new Date().toISOString(), v: LEGAL_VERSION },
      // Hesap türü (EİDS hazırlığı): kullanıcı beyanıdır, yayın yetkisi VERMEZ
      userType: ["bireysel", "emlak_isletmesi", "galeri"].includes(b.userType) ? b.userType : "bireysel",
      // Yayınlama açıldığında haber verilsin izni (ticari ileti onayı): açık rıza, tarihli kayıt
      ...(b.launchNotify === true ? { launchNotify: { at: new Date().toISOString() } } : {}),
    };
    USERS.push(u);
    saveUsers(USERS);
    GROWTH.registration(b.src);   // yalnız günlük toplam: kaynak üyeye YAZILMAZ
    return sendJson(res, 200, { ok: true, token: signSession(u.uid), user: publicUser(u) });
  }

  // POST /api/auth/login — e-posta + şifre
  if (urlPath === "/api/auth/login" && req.method === "POST") {
    if (!rateLimit(req, "ulogin", 10, 15 * 60 * 1000)) {
      return sendJson(res, 429, { error: "Çok fazla deneme. 15 dakika sonra tekrar deneyin." });
    }
    const b = await readBody(req, 4096);
    const em = normEmail(b.email);
    // HESAP başına başarısız deneme sınırı: adres değiştirerek tek hesaba sınırsız şifre denenemesin
    const failKey = "ulogin-hesap|" + em, failMax = LIMITS.loginFailsPerAccount || 50;
    if (!peekLimit(failKey, failMax, 15 * 60 * 1000)) return sendJson(res, 429, { error: "Bu hesap için çok fazla hatalı deneme yapıldı. 15 dakika sonra tekrar deneyin ya da “Şifremi unuttum”u kullanın." });
    const u = USERS.find((x) => x.email === em);
    if (!u || !verifyPassword(String(b.password || ""), u.pass)) {
      hitLimit(failKey, failMax, 15 * 60 * 1000);
      return sendJson(res, 401, { error: "E-posta ya da şifre hatalı." });
    }
    if (u.banned) return sendJson(res, 403, { error: "Hesabınız askıya alınmış. Bizimle iletişime geçin." });
    // ADMIN_EMAIL: yalnız e-posta kutusunun sahibi olduğu KANITLANMIŞ hesap yönetici olur (şifre sıfırlama bağlantısı o kutuya gider).
    // Eskiden bu adresle ilk kaydolan kişi, adres kendisinin olmasa da yönetici oluyordu.
    if (ADMIN_EMAIL && u.email === ADMIN_EMAIL && u.emailProven) u.role = "admin";
    u.lastLogin = new Date().toISOString();
    saveUsers(USERS);
    return sendJson(res, 200, { ok: true, token: signSession(u.uid), user: publicUser(u) });
  }

  // POST /api/auth/forgot {email} — şifre sıfırlama bağlantısı iste. Adres kayıtlı olsun olmasın AYNI yanıt
  // (hesap var/yok sızdırılmaz); IP ve adres başına hız sınırı. E-posta ayarı yoksa DÜRÜSTÇE "kullanılamıyor" denir.
  if (urlPath === "/api/auth/forgot" && req.method === "POST") {
    if (!rateLimit(req, "forgot", MAILC.forgotPerIpHour || 5, 60 * 60 * 1000)) {
      return sendJson(res, 429, { error: "Kısa sürede çok fazla istek gönderildi. Hesabınız varsa bağlantı e-postanıza gelmiş olabilir: gelen kutunuza ve istenmeyen klasörüne bakın, birden çok varsa EN SON geleni kullanın. Gelmediyse bir saat sonra yeniden deneyin." });
    }
    const b = await readBody(req, 2048);
    const email = normEmail(b.email);
    if (!EMAIL_RE.test(email)) return sendJson(res, 400, { error: "Geçerli bir e-posta girin." });
    if (!MAIL.ready()) {
      return sendJson(res, 503, { mail: false, error: MAIL_OFF_MSG + " Şifre sıfırlama bağlantısı gönderilemiyor; lütfen " + CONF.company.email + " adresine yazın." });
    }
    // Yanıt süresi de aynı kalsın diye iş yanıttan SONRA yapılır
    setImmediate(() => {
      try {
        const u = USERS.find((x) => x.email === email && !x.banned);
        if (u && addrLimit("forgot", email, MAILC.forgotPerAddressHour || 3, 60 * 60 * 1000)) sendResetMail(u);
      } catch (e) { console.error("Şifre sıfırlama isteği işlenemedi."); }
    });
    return sendJson(res, 200, { ok: true, message: "Bu e-posta adresiyle kayıtlı bir hesap varsa şifre sıfırlama bağlantısı e-postayla gönderilir. Bağlantı " + RESET_MIN + " dakika geçerlidir; birden çok istek gönderirseniz yalnız EN SON gelen bağlantı çalışır. Birkaç dakika içinde gelmezse istenmeyen klasörünüze bakın." });
  }

  // POST /api/auth/reset {token, password} — bağlantıdaki tek kullanımlık jetonla yeni şifre (kayıtla aynı şifre kuralı)
  if (urlPath === "/api/auth/reset" && req.method === "POST") {
    if (!rateLimit(req, "reset", 10, 15 * 60 * 1000)) {
      return sendJson(res, 429, { error: "Çok fazla deneme. 15 dakika sonra tekrar deneyin." });
    }
    const b = await readBody(req, 4096);
    const token = String(b.token || ""), pw = String(b.password || "");
    const BAD = "Bağlantı geçersiz ya da süresi dolmuş. Giriş sayfasından yeni bir şifre sıfırlama bağlantısı isteyin.";
    if (!/^[A-Za-z0-9_-]{40,64}$/.test(token)) return sendJson(res, 400, { error: BAD, invalid: true });
    const h = resetDigest(token);
    const u = USERS.find((x) => x.reset && typeof x.reset.h === "string" && timingSafeEq(x.reset.h, h));
    if (!u || u.banned || !(u.reset.exp > Date.now())) {
      if (u && !(u.reset.exp > Date.now())) { delete u.reset; saveUsers(USERS); }
      return sendJson(res, 400, { error: BAD, invalid: true });
    }
    if (pw.length < 8) return sendJson(res, 400, { error: "Şifre en az 8 karakter olmalı." });
    u.pass = hashPassword(pw);
    markPasswordChanged(u);          // jeton tek kullanımlık; açık tüm oturumlar düşer
    u.emailProven = true;            // bağlantı yalnız o e-posta kutusuna gider: kutunun sahibi olduğu kanıtlandı
    HITS.delete("ulogin-hesap|" + u.email);   // hatalı deneme kilidi kalkar: hesabın sahibi başkasının denemeleri yüzünden dışarıda kalmasın
    if (ADMIN_EMAIL && u.email === ADMIN_EMAIL) u.role = "admin";
    saveUsers(USERS);
    return sendJson(res, 200, { ok: true });
  }

  // GET /api/auth/me — oturum doğrulama
  if (urlPath === "/api/auth/me" && req.method === "GET") {
    const u = currentUser(req);
    if (!u) return sendJson(res, 401, { error: "Oturum geçersiz." });
    return sendJson(res, 200, { user: publicUser(u), unread: unreadFor(u.uid) });
  }

  // POST /api/auth/update — profil ve şifre güncelleme
  if (urlPath === "/api/auth/update" && req.method === "POST") {
    const u = currentUser(req);
    if (!u) return sendJson(res, 401, { error: "Oturum geçersiz." });
    const b = await readBody(req, 8192);
    let passChanged = false;
    if (b.newPassword != null) {
      if (!hitLimit("pwchg|" + u.uid, 10, 15 * 60 * 1000).ok) return sendJson(res, 429, { error: "Çok fazla deneme. 15 dakika sonra tekrar deneyin." });
      if (!verifyPassword(String(b.currentPassword || ""), u.pass)) {
        // 400: istemci her 401'de oturumu siler; yanlış yazılan mevcut şifre üyeyi sessizce oturumdan düşürüyordu
        return sendJson(res, 400, { error: "Mevcut şifre hatalı." });
      }
      if (String(b.newPassword).length < 8) return sendJson(res, 400, { error: "Yeni şifre en az 8 karakter olmalı." });
      u.pass = hashPassword(String(b.newPassword));
      markPasswordChanged(u);        // diğer cihazlardaki oturumlar düşer; bu istemciye yeni jeton verilir (aşağıda)
      passChanged = true;
    }
    if (typeof b.notifyMessages === "boolean") u.notifyMessages = b.notifyMessages;
    if (b.name != null) {
      const name = str(b.name, 80);
      if (name.length < 2) return sendJson(res, 400, { error: "Ad soyad en az 2 karakter olmalı." });
      u.name = name;
    }
    if (b.phone != null) {
      const ph = normPhoneSrv(b.phone);
      if (!ph) return sendJson(res, 400, { error: "Geçerli bir telefon girin." });
      if (!u.phone || u.phone.intl !== ph.intl) {     // numara değişti: SMS doğrulaması ve EİDS kimliği (o numarayla alındı) düşer
        u.phoneVerified = false; delete u.phoneVerifiedAt; resetEidsIdentity(u);
      }
      u.phone = ph;
    }
    if (b.accountKind != null || b.vergiNo != null) {
      const kind = b.accountKind != null ? (b.accountKind === "tuzel" ? "tuzel" : "gercek") : (u.accountKind || "gercek");
      let vkn = kind === "tuzel" ? (b.vergiNo != null ? String(b.vergiNo).replace(/\D/g, "") : (u.vergiNo || "")) : "";
      if (b.vergiNo != null && /•/.test(String(b.vergiNo))) vkn = u.vergiNo || "";          // maskeli değer geri gelirse eskisi korunur
      if (kind === "tuzel" && !/^\d{10}$/.test(vkn)) return sendJson(res, 400, { error: "Tüzel kişi hesabında 10 haneli vergi kimlik numarası zorunludur." });
      if ((u.accountKind || "gercek") !== kind || (u.vergiNo || "") !== vkn) resetEidsIdentity(u);   // kimlik bu bilgilerle doğrulanır
      u.accountKind = kind;
      if (vkn) u.vergiNo = vkn; else delete u.vergiNo;
    }
    if (b.privacy && typeof b.privacy === "object") {
      u.privacy = { hideName: b.privacy.hideName === true, hidePhone: b.privacy.hidePhone === true,
        showEmail: b.privacy.showEmail === true, showAvatar: b.privacy.showAvatar === true };
    }
    if (b.alias != null) u.alias = str(b.alias, 40);
    saveUsers(USERS);
    return sendJson(res, 200, Object.assign({ ok: true, user: publicUser(u) }, passChanged ? { token: signSession(u.uid) } : {}));
  }

  // GET /api/listing/eids-doc?id= — EİDS izin belgesini yalnız ilan sahibi ve yönetici açar
  if (urlPath === "/api/listing/eids-doc" && req.method === "GET") {
    const l = LISTINGS.find((x) => x.id === String(req.__query.get("id") || ""));
    const me = currentUser(req);
    if (!l || !((me && l.ownerId === me.uid) || isAdminReq(req))) return sendJson(res, 403, { error: "Yetkisiz." });
    if (!l.eids || !l.eids.doc) return sendJson(res, 404, { error: "Belge yok." });
    let data; try { data = fs.readFileSync(path.join(EIDS_DIR, path.basename(l.eids.doc.file))); } catch (e) { return sendJson(res, 404, { error: "Dosya bulunamadı." }); }
    res.writeHead(200, { "Content-Type": l.eids.doc.mime, "Content-Length": data.length, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Disposition": "inline" });
    return res.end(data);
  }

  // POST /api/auth/avatar {data} | {remove:true} — profil fotoğrafı (isteğe bağlı, ilanlarda yalnız "göster" seçiliyse görünür)
  if (urlPath === "/api/auth/avatar" && req.method === "POST") {
    const u = currentUser(req);
    if (!u) return sendJson(res, 401, { error: "Oturum geçersiz." });
    if (!rateLimit(req, "avatar", 20, 60 * 60 * 1000)) return sendJson(res, 429, { error: "Çok fazla deneme." });
    let b; try { b = await readBody(req, 600 * 1024); } catch (e) { return sendJson(res, 413, { error: "Fotoğraf çok büyük." }); }
    const drop = () => { if (u.avatar) { try { fs.unlinkSync(path.join(AVATAR_DIR, path.basename(u.avatar))); } catch (e) { /* yok */ } u.avatar = ""; } };
    if (b.remove === true) { drop(); saveUsers(USERS); return sendJson(res, 200, { ok: true, user: publicUser(u) }); }
    const m = DATA_URI.exec(String(b.data || ""));
    if (!m) return sendJson(res, 400, { error: "Yalnızca JPG, PNG ya da WEBP yükleyebilirsiniz." });
    const buf = Buffer.from(m[2], "base64");
    if (!buf.length || buf.length > 300 * 1024) return sendJson(res, 413, { error: "Fotoğraf en fazla 300 KB olmalı." });
    try {
      fs.mkdirSync(AVATAR_DIR, { recursive: true });
      const name = u.uid + "-" + crypto.randomBytes(3).toString("hex") + (EXT_OF[m[1]] || ".jpg");
      drop();
      fs.writeFileSync(path.join(AVATAR_DIR, name), buf);
      u.avatar = "a/" + name;
      saveUsers(USERS);
    } catch (e) { return sendJson(res, 500, { error: "Fotoğraf kaydedilemedi." }); }
    return sendJson(res, 200, { ok: true, user: publicUser(u) });
  }

  // POST /api/login — admin girişi
  if (urlPath === "/api/login" && req.method === "POST") {
    if (!rateLimit(req, "login", 10, 15 * 60 * 1000)) {
      return sendJson(res, 429, { error: "Çok fazla deneme. 15 dakika sonra tekrar deneyin." });
    }
    const b = await readBody(req, 4096);
    if (!ADMIN_PASS || !timingSafeEq(b.pass || "", ADMIN_PASS)) {
      return sendJson(res, 401, { error: "Şifre hatalı." });
    }
    const token = crypto.randomBytes(24).toString("hex");
    TOKENS.set(token, Date.now() + TOKEN_TTL);
    return sendJson(res, 200, { ok: true, token });
  }

  // GET /api/listings — herkese açık: yalnız aktif ilanlar
  if (urlPath === "/api/listings" && req.method === "GET") {
    return sendListCached(req, res);
  }

  // POST /api/listings — ilan gönder (herkes; admin token'la doğrudan aktif)
  if (urlPath === "/api/listings" && req.method === "POST") {
    const user = currentUser(req);
    const isAdmin = checkToken(req) || (user && user.role === "admin");
    // İlan vermek üyelik ister (yönetici oturumu hariç)
    if (!isAdmin && !user) {
      return sendJson(res, 401, { error: "İlan vermek için giriş yapın ya da ücretsiz hesap oluşturun." });
    }
    // Hız sınırı ÜYE başınadır (hesap türüne göre, config.limits.postsPerHour); IP için ayrı, daha gevşek bir tavan vardır:
    // tek IP'den çalışan bir ofis kendi üyeleri yüzünden engellenmesin, ama tek kaynaktan toplu yükleme de durdurulsun.
    if (!isAdmin) {
      const per = postsPerHourOf(user);
      const rm = hitLimit("post-u|" + user.uid, per, 60 * 60 * 1000);
      if (!rm.ok) {
        return sendJson(res, 429, { error: "Saatlik yeni ilan sınırına (saatte " + per + " ilan) ulaştınız. " + minutesText(rm.retryMs) + " sonra devam edebilirsiniz." });
      }
      const ri = hitLimit("post-ip|" + clientIp(req), LIMITS.postsPerHourIp || 120, 60 * 60 * 1000);
      if (!ri.ok) {
        return sendJson(res, 429, { error: "Bu bağlantıdan çok sayıda ilan gönderildi. " + minutesText(ri.retryMs) + " sonra tekrar deneyin." });
      }
    }
    const b = await readBody(req, BODY_PHOTOS); // fotoğraflar base64
    const l = tidyListing(NORMALIZE(cleanTapuIn(b)));   // boşluk temizliği zorunlu alan denetiminden ÖNCE (yalnız boşluktan oluşan başlık geçmesin)
    if (!l) return sendJson(res, 400, { error: "Geçersiz ilan verisi." });
    if (!l.title || !l.price || !l.district) return sendJson(res, 400, { error: "Başlık, fiyat ve ilçe zorunludur." });
    { const err = checkListing(l, isAdmin); if (err) return sendJson(res, 400, { error: err }); }
    // Taşınmaz numarası zorunlu (yönetici hariç); aynı üyenin aynı taşınmaza ikinci ilanı engellenir
    if (!isAdmin && needsTapuNo(l) && !(l.details && /^\d{5,12}$/.test(l.details.tasinmazNo || ""))) {
      return sendJson(res, 400, { error: TAPU_MSG });
    }
    // Taşınmaz Ticareti Hakkında Yönetmelik: emlak işletmesi ilanında yetki belgesi no
    if (!isAdmin && (l.segment || "emlak") === "emlak" && l.seller && l.seller.type === "ofis" &&
        !/^\d{5,12}$/.test(l.seller.license || "")) {
      return sendJson(res, 400, { error: "Emlak ofisi ilanlarında Yetki Belgesi Numarası zorunludur." });
    }
    if (LISTINGS.length >= (LIMITS.maxListings || 10000)) return sendJson(res, 429, { error: "İlan kapasitesi dolu." });
    // Hesap başına ilan adedi sınırı (config.limits.activeListings; null = sınırsız). Yönetici ve üyesiz yönetici oturumu hariç.
    if (!isAdmin && user) {
      const cap = activeLimitOf(user);
      if (cap != null && countOwned(user.uid) >= cap) {
        return sendJson(res, 403, { error: "Hesabınızdaki ilan sınırına (" + cap + " ilan) ulaştınız. Yeni ilan eklemek için mevcut ilanlarınızdan birini kaldırın ya da bizimle iletişime geçin.", limitReached: true, limit: cap, count: countOwned(user.uid) });
      }
    }
    // İstemcinin GÖNDEREMEYECEĞİ alanlar: sahiplik, sayaçlar, fiyat geçmişi.
    // (normalize bunları taşıyabilir; burada kesin olarak sunucu belirler.)
    delete l.user; delete l.ownerId; delete l.priceHistory; delete l.updated;
    l.id = "EA" + Date.now().toString(36).toUpperCase() + crypto.randomBytes(2).toString("hex").toUpperCase();
    l.date = new Date().toISOString();
    if (user) l.ownerId = user.uid;                  // çakışma denetimi sahibi bilsin (aşağıda yeniden atanır)
    const tc = tapuConflict(l);
    if (tc.hard) return sendJson(res, 409, { error: "Bu taşınmaz numarasıyla zaten bir ilanınız var (" + tc.hard + "). Mevcut ilanı Hesabım › İlanlarım'dan düzenleyin." });
    if (tc.ids.length) l.dupOf = tc.ids;             // yönetici panelinde uyarı çıkar
    if (!isAdmin && removedByAdmin(l)) return sendJson(res, 409, { error: REMOVED_MSG });
    // Yönetici dahil HERKESİN ilanı Onay Bekliyor'a düşer; doğrudan yayına alma yok.
    l.status = "pending";
    l.views = 0; l.favCount = 0;
    if (user) {
      // İlan sahibi hesaba bağlanır; ad ve telefon boş bırakılırsa hesaptan alınır
      // (NORMALIZE boş adı "Sahibinden"e çevirdiği için ham gövdeye bakılır).
      const rawSeller = b.seller && typeof b.seller === "object" ? b.seller : {};
      const rawName = str(rawSeller.name, 80);
      l.ownerId = user.uid;
      l.seller = { name: rawName || user.name, type: rawSeller.type === "ofis" ? "ofis" : "sahibinden" };
      if (l.seller.type === "ofis" && rawSeller.license) l.seller.license = String(rawSeller.license).replace(/\D/g, "").slice(0, 12);
      if (!l.phone && user.phone) l.phone = user.phone;
    }
    delete l.eids; delete l.eidsCheck; delete l.eidsLock; delete l.publishUntil; delete l.eidsVerifiedAt; delete l.legacy;   // istemci doğrulama durumu gönderemez
    // (Elle "EİDS izin belgesi" akışı yeni ilanlarda KALDIRILDI: yetki, EİDS API sorgusuyla doğrulanır.)
    const ph = persistPhotos(l.id, b.photos, { ownerId: l.ownerId, thumbs: b.thumbs }); // base64 → DATA_DIR/uploads dosyaları
    l.photos = ph.photos;
    delete l.vitrin; delete l.vitrinReq; l.featured = false; l.vitrinHome = false; l.vitrinTop = false;   // vitrin yalnız yönetim kararıyla (syncVitrin)
    delete l.mod; delete l.adminRemoved; delete l.bannedHold; delete l.reported;                         // denetim notunu ve yönetim işaretlerini istemci yazamaz
    LISTINGS.unshift(l);
    saveListings(LISTINGS);
    MODCHK.schedule(l.id);                                                                               // yanıttan sonra, arka planda
    const eq = requestPublish(l, { silent: true });   // arka planda EİDS sorgusu (kullanıcı beklemez)
    return sendJson(res, 200, Object.assign(
      { ok: true, id: l.id, status: l.status, photosSaved: l.photos.length, eids: eq ? { state: eq.state } : null, publishEnabled: PUBLISH_ENABLED },
      photoWarning(ph)));
  }

  // GET /api/listing?id=[&full=1] — ilan takibi; full=1 ile SAHİBİ ya da
  // yönetici henüz yayınlanmamış ilanın tamamını önizleyebilir.
  if (urlPath === "/api/listing" && req.method === "GET") {
    const id = String(req.__query.get("id") || "");
    const l = LISTINGS.find((x) => x.id === id);
    if (!l) return sendJson(res, 404, { error: "İlan bulunamadı." });
    if (req.__query.get("full") === "1") {
      const me = currentUser(req);
      const mine = me && l.ownerId && l.ownerId === me.uid;
      if (!mine && !isAdminReq(req)) return sendJson(res, 403, { error: "Bu ilanı görüntüleme yetkiniz yok." });
      return sendJson(res, 200, { listing: isAdminReq(req) ? l : withoutMod(l) });
    }
    // Yayında olmayan ilanın varlığı/başlığı/fiyatı herkese açık DEĞİLDİR: yalnız sahibi ya da yönetici görür.
    if (l.status !== "active") {
      const me = currentUser(req);
      if (!((me && l.ownerId && l.ownerId === me.uid) || isAdminReq(req))) return sendJson(res, 404, { error: "İlan bulunamadı." });
    }
    return sendJson(res, 200, {
      id: l.id, status: l.status, title: l.title, price: l.price,
      date: l.date, featured: !!l.featured, views: l.views || 0,
    });
  }

  // GET /api/seller?u= — satıcı mağaza profili (herkese açık, özel bilgi yok)
  if (urlPath === "/api/seller" && req.method === "GET") {
    const uid = String(req.__query.get("u") || "");
    const u = USERS.find((x) => x.uid === uid && !x.banned);
    const listings = LISTINGS.filter((l) => l.status === "active" && l.ownerId === uid);
    if (!u) return sendJson(res, 404, { error: "Satıcı bulunamadı." });
    const { name, type } = shopIdentity(u, listings);
    return sendBody(req, res, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff" }, JSON.stringify({
      seller: {
        uid: u.uid, name, type,
        since: u.created, count: listings.length,
        avatar: (u.privacy || {}).showAvatar && u.avatar ? u.avatar : "",
        email: (u.privacy || {}).showEmail ? u.email : "",
        views: listings.reduce((t, l) => t + (l.views || 0), 0),
        phone: (u.privacy || {}).hidePhone ? null : (listings.length ? (listings[0].phone || u.phone || null) : null),
      },
      listings: listings.map(pub),
    }));
  }

  // POST /api/view — görüntülenme sayacı (IP + ilan başına 12 saatte bir)
  if (urlPath === "/api/view" && req.method === "POST") {
    const b = await readBody(req, 512);
    const l = LISTINGS.find((x) => x.id === b.id && x.status === "active");
    if (!l) return sendJson(res, 404, { error: "İlan bulunamadı." });
    const ip = clientIp(req);
    const key = ip + "|" + l.id;
    const now = Date.now();
    if (VIEW_SEEN.size > 20000) { for (const [k, t] of VIEW_SEEN) if (!(t > now - VIEW_TTL)) VIEW_SEEN.delete(k); if (VIEW_SEEN.size > 20000) VIEW_SEEN.clear(); }
    if (!(VIEW_SEEN.get(key) > now - VIEW_TTL)) {
      VIEW_SEEN.set(key, now);
      l.views = (l.views || 0) + 1;
      saveListingsSoon();
    }
    return sendJson(res, 200, { ok: true, views: l.views || 0 });
  }

  // POST /api/messages — ilana mesaj/talep bırak (yönetim panelinde görünür)
  if (urlPath === "/api/messages" && req.method === "POST") {
    if (!rateLimit(req, "msg", 10, 60 * 60 * 1000)) {
      return sendJson(res, 429, { error: "Çok fazla mesaj gönderdiniz. Daha sonra tekrar deneyin." });
    }
    const b = await readBody(req, 16 * 1024);
    const l = LISTINGS.find((x) => x.id === b.id && x.status === "active");
    if (!l) return sendJson(res, 404, { error: "İlan bulunamadı." });
    // Üye ise konuşma hesabına bağlanır: satıcının yanıtı site içinde gelir.
    const u = currentUser(req);
    if (u && l.ownerId === u.uid) return sendJson(res, 400, { error: "Kendi ilanınıza mesaj gönderemezsiniz." });
    const name = str(b.name, 80) || (u && u.name) || "";
    const rawPhone = str(b.phone, 25);
    // Türkiye numarası tek biçime çevrilir; yabancı numara (+49…, +7…) rakam sayısı tutuyorsa olduğu gibi kabul edilir (yabancı alıcılar da yazar)
    const intl = /^\+?\d{10,15}$/.test(rawPhone.replace(/[\s().-]/g, "")) ? { display: rawPhone.replace(/[\s().-]/g, "") } : null;
    const np = rawPhone ? (normPhoneSrv(rawPhone) || intl) : null;
    if (rawPhone && !np) return sendJson(res, 400, { error: "Geçerli bir telefon girin (örn. 05XX XXX XX XX)." });
    const phone = (np && np.display) || (u && u.phone && u.phone.display) || "";
    const text = str(b.message, 1200);
    if (!name || !text || (!phone && !u)) return sendJson(res, 400, { error: "Ad, telefon ve mesaj zorunludur." });
    if (b.hp) return sendJson(res, 200, { ok: true }); // bal küpü: bot doldurur, sessizce yut
    // HİÇBİR YAZIŞMA SİLİNMEZ. Eskiden 2000. mesajdan sonra en eski konuşmalar atılıyordu: üye olmadan gönderilen bir mesaj seli herkesin
    // yazışmasını silebiliyordu. Artık üye olmayanlar için ilan başına ve site geneli saatlik tavan var; depo dolarsa yeni mesaj reddedilir.
    if (!u && (!hitLimit("msg-ilan|" + l.id, LIMITS.guestMessagesPerListingHour || 30, 60 * 60 * 1000).ok ||
               !hitLimit("msg-site", LIMITS.guestMessagesPerHourSite || 300, 60 * 60 * 1000).ok)) {
      return sendJson(res, 429, { error: "Şu an çok fazla mesaj gönderiliyor. Biraz sonra tekrar deneyin ya da üye girişi yaparak yazın." });
    }
    if (MESSAGES.length >= (LIMITS.maxMessages || 20000)) {
      console.error("Mesaj deposu dolu (" + MESSAGES.length + "): yeni mesaj reddedildi.");
      return sendJson(res, 503, { error: "Mesaj şu an alınamıyor. Lütfen ilan sahibine telefonla ulaşın." });
    }
    MESSAGES.unshift({
      mid: "M" + Date.now().toString(36).toUpperCase() + crypto.randomBytes(2).toString("hex").toUpperCase(),
      listingId: l.id, listingTitle: l.title, name, phone, email: str(b.email, 120) || (u && u.email) || "",
      message: text, date: new Date().toISOString(), read: false,
      buyerId: u ? u.uid : undefined, thread: [], sellerRead: false, buyerRead: true,
    });
    notifyMessageMail(MESSAGES[0], l, "seller", false);     // ilan sahibine e-posta (tercihi açıksa; ileti metni gitmez)
    saveMessages(MESSAGES);
    return sendJson(res, 200, { ok: true, threaded: !!u });
  }

  // ── Üyenin kendi ilanları ve mesajları ────────────────────────────────
  // ── Telefon doğrulama (SMS-OTP) ──
  if (urlPath === "/api/my/phone/otp" && req.method === "POST") {
    const me = currentUser(req);
    if (!me) return sendJson(res, 401, { error: "Giriş gerekli." });
    const p10 = phone10(me);
    if (!p10) return sendJson(res, 400, { error: "Önce hesabınıza geçerli bir cep telefonu ekleyin." });
    if (me.phoneVerified) return sendJson(res, 400, { error: "Telefonunuz zaten doğrulanmış." });
    if (!rateLimit(req, "otp", 10, 60 * 60 * 1000)) return sendJson(res, 429, { error: "Çok fazla deneme. Biraz sonra tekrar deneyin." });
    const q = await OTP.request(me.uid, p10);
    if (!q.ok) return sendJson(res, q.retryAfterSec ? 429 : 400, { error: q.error, retryAfterSec: q.retryAfterSec });
    const out = { ok: true, cooldownSec: q.cooldownSec };
    // Yalnız test: mock sağlayıcıda kod yanıtta döner (canlı sağlayıcıda ASLA)
    if (SMS_PROVIDER.echo === true && SMS_PROVIDER.mode === "mock" && SMS_PROVIDER.outbox && SMS_PROVIDER.outbox.length) {
      const m = /(\d{6})/.exec(String(SMS_PROVIDER.outbox[SMS_PROVIDER.outbox.length - 1].text || ""));
      if (m) out.devCode = m[1];
    }
    return sendJson(res, 200, out);
  }
  if (urlPath === "/api/my/phone/verify" && req.method === "POST") {
    const me = currentUser(req);
    if (!me) return sendJson(res, 401, { error: "Giriş gerekli." });
    const b = await readBody(req, 512);
    const p10 = phone10(me);
    if (!p10) return sendJson(res, 400, { error: "Hesabınızda telefon yok." });
    if (!rateLimit(req, "otpv", 30, 60 * 60 * 1000)) return sendJson(res, 429, { error: "Çok fazla deneme. Biraz sonra tekrar deneyin." });
    const v = await OTP.verify(me.uid, p10, String(b.code || "").replace(/\D/g, "").slice(0, 6));
    if (!v.ok) return sendJson(res, 400, { error: v.error, left: v.left });
    me.phoneVerified = true; me.phoneVerifiedAt = new Date().toISOString();
    saveUsers(USERS);
    return sendJson(res, 200, { ok: true, user: publicUser(me) });
  }
  // ── EİDS kimlik (Faz 1): e-Devlet'e yönlendirme. Dönüş: GET /eids/callback ──
  if (urlPath === "/api/eids/start" && req.method === "POST") {
    const me = currentUser(req);
    if (!me) return sendJson(res, 401, { error: "Giriş gerekli." });
    if (!me.phoneVerified || !phone10(me)) return sendJson(res, 400, { error: "Önce telefonunuzu SMS ile doğrulayın.", need: "phone" });
    if (me.accountKind === "tuzel" && !/^\d{10}$/.test(me.vergiNo || "")) return sendJson(res, 400, { error: "Tüzel kişi hesabında önce vergi kimlik numaranızı girin.", need: "vkn" });
    if (!rateLimit(req, "eidsstart", 10, 60 * 60 * 1000)) return sendJson(res, 429, { error: "Çok fazla deneme. Biraz sonra tekrar deneyin." });
    let url;
    if (EIDS_LIVE) {
      try { url = IDENTITY.buildLoginUrl({ firmaKodu: process.env.EIDS_FIRMA_KODU, vergiNo: me.accountKind === "tuzel" ? me.vergiNo : null, baseUrl: process.env.EIDS_OTURUM_URL || undefined }); }
      catch (e) { EIDS.alarm("CONFIG", "EIDS_FIRMA_KODU tanımsız/hatalı: e-Devlet yönlendirmesi yapılamıyor."); return sendJson(res, 400, { error: "e-Devlet doğrulaması şu anda kullanılamıyor.", need: "config" }); }
    } else {
      // MOCK: e-Devlet'e gidilmez; dönüş adresi sahte bir yetki koduyla doğrudan açılır
      url = "/eids/callback?durum=Basarili&yetkiKodu=mock-" + crypto.randomBytes(12).toString("hex");
    }
    // Dönüşte kimin geldiğini bilmek için tek kullanımlık state: sitenin TEK çerezi (zorunlu, 10 dk, HttpOnly)
    const state = EIDS_STATE.issue(me.uid);
    const secure = req.headers["x-forwarded-proto"] === "https" ? "; Secure" : "";
    res.setHeader("Set-Cookie", "eids_state=" + state + "; Path=/eids; Max-Age=600; HttpOnly; SameSite=Lax" + secure);
    return sendJson(res, 200, { ok: true, url });
  }

  // GET/POST /api/my/notifications — site içi bildirimler (EİDS sonucu vb.); bunlar e-postayla gönderilmez
  if (urlPath === "/api/my/notifications") {
    const me = currentUser(req);
    if (!me) return sendJson(res, 401, { error: "Giriş gerekli." });
    if (req.method === "POST") {
      NOTIFS.forEach((x) => { if (x.uid === me.uid) x.read = true; });
      try { DEPO.write(NOTIFS_FILE, JSON.stringify(NOTIFS)); } catch (e) { /* yazılamadı */ }
      return sendJson(res, 200, { ok: true });
    }
    const mine = NOTIFS.filter((x) => x.uid === me.uid).slice(-30).reverse();
    return sendJson(res, 200, { notifications: mine.map((x) => ({ id: x.id, at: x.at, type: x.type, title: x.title, text: x.text, ilanId: x.ilanId, read: x.read })), unread: mine.filter((x) => !x.read).length });
  }

  if (urlPath === "/api/my/listings" && req.method === "GET") {
    const u = currentUser(req);
    if (!u) return sendJson(res, 401, { error: "Oturum geçersiz." });
    return sendJson(res, 200, {
      listings: LISTINGS.filter((l) => l.ownerId === u.uid).map(withoutMod),
      // Üye kendi fotoğraf alanını görsün (kota dolmadan haberi olsun).
      storage: { usedBytes: userPhotoBytes(u.uid), quotaBytes: userQuotaOf(u) },
      // Hesap başına ilan adedi: sınır yoksa limit null (arayüz "N / sınır" yazmaz)
      quota: { count: countOwned(u.uid), limit: activeLimitOf(u) },
    });
  }

  if (urlPath === "/api/my/messages" && req.method === "GET") {
    const u = currentUser(req);
    if (!u) return sendJson(res, 401, { error: "Oturum geçersiz." });
    const own = new Set(LISTINGS.filter((l) => l.ownerId === u.uid).map((l) => l.id));
    // messages = gelen kutusu (satıcı), sent = gönderdiklerim (alıcı).
    // Alıcı tarafında satıcıya ait iletişim bilgisi DÖNMEZ; yalnız konuşma.
    const sent = MESSAGES.filter((m) => m.buyerId === u.uid).map((m) => ({
      mid: m.mid, listingId: m.listingId, listingTitle: m.listingTitle, message: m.message,
      date: m.date, thread: m.thread || [], buyerRead: m.buyerRead !== false,
    }));
    // Satıcıya giden kopyada ÜYE alıcının gizlilik tercihi uygulanır (adını / telefonunu gizleyen üye mesaj atınca da gizli kalır).
    const forSeller = (m) => {
      const bu = m.buyerId ? USERS.find((x) => x.uid === m.buyerId) : null;
      if (!bu) return m;
      const pv = bu.privacy || {}, o = Object.assign({}, m);
      if (pv.hideName) o.name = str(bu.alias, 40) || "Üye";
      if (pv.hidePhone) o.phone = "";
      if (!pv.showEmail) o.email = "";
      return o;
    };
    return sendJson(res, 200, { messages: MESSAGES.filter((m) => own.has(m.listingId)).map(forSeller), sent, unread: unreadFor(u.uid) });
  }

  // POST /api/my/reply {mid, text} — konuşmaya yanıt (satıcı ya da alıcı)
  if (urlPath === "/api/my/reply" && req.method === "POST") {
    const u = currentUser(req);
    if (!u) return sendJson(res, 401, { error: "Oturum geçersiz." });
    if (!rateLimit(req, "reply", 60, 60 * 60 * 1000)) {
      return sendJson(res, 429, { error: "Çok fazla mesaj gönderdiniz. Biraz sonra tekrar deneyin." });
    }
    const b = await readBody(req, 8 * 1024);
    const m = MESSAGES.find((x) => x.mid === b.mid);
    if (!m) return sendJson(res, 404, { error: "Konuşma bulunamadı." });
    const l = LISTINGS.find((x) => x.id === m.listingId);
    const role = l && l.ownerId === u.uid ? "seller" : m.buyerId === u.uid ? "buyer" : "";
    if (!role) return sendJson(res, 403, { error: "Bu konuşmaya yazamazsınız." });
    if (role === "seller" && !m.buyerId) {
      return sendJson(res, 400, { error: "Bu kişi üye olmadan yazmış; telefon ya da WhatsApp ile dönün." });
    }
    const text = str(b.text, 1200);
    if (!text) return sendJson(res, 400, { error: "Mesaj boş olamaz." });
    if ((m.thread || []).length >= 1000) return sendJson(res, 400, { error: "Bu konuşma çok uzadı. İlan sayfasından yeni bir mesajla devam edin." });   // eski yanıtlar SİLİNMEZ
    m.thread = (m.thread || []).concat({ from: role, text, date: new Date().toISOString() });
    const toRole = role === "seller" ? "buyer" : "seller";
    const wasRead = toRole === "buyer" ? m.buyerRead !== false : m.sellerRead === true;   // karşı taraf öncekileri okumuş muydu
    if (role === "seller") { m.buyerRead = false; m.sellerRead = true; }
    else { m.sellerRead = false; m.buyerRead = true; }
    notifyMessageMail(m, l, toRole, wasRead);
    saveMessages(MESSAGES);
    return sendJson(res, 200, { ok: true, thread: m.thread });
  }

  // POST /api/my/msgread {mid} — konuşmayı kendi tarafında okundu işaretle
  if (urlPath === "/api/my/msgread" && req.method === "POST") {
    const u = currentUser(req);
    if (!u) return sendJson(res, 401, { error: "Oturum geçersiz." });
    const b = await readBody(req, 2048);
    const m = MESSAGES.find((x) => x.mid === b.mid);
    if (!m) return sendJson(res, 404, { error: "Konuşma bulunamadı." });
    const l = LISTINGS.find((x) => x.id === m.listingId);
    if (l && l.ownerId === u.uid) m.sellerRead = true;
    else if (m.buyerId === u.uid) m.buyerRead = true;
    else return sendJson(res, 403, { error: "Yetkisiz." });
    saveMessages(MESSAGES);
    return sendJson(res, 200, { ok: true, unread: unreadFor(u.uid) });
  }

  // POST /api/report {id, reason, note} — ilan şikayeti (herkese açık, hız sınırlı)
  if (urlPath === "/api/report" && req.method === "POST") {
    if (!rateLimit(req, "report", 5, 60 * 60 * 1000)) {
      return sendJson(res, 429, { error: "Çok fazla şikayet gönderdiniz. Daha sonra tekrar deneyin." });
    }
    const b = await readBody(req, 4096);
    if (b.hp) return sendJson(res, 200, { ok: true }); // bal küpü
    const l = LISTINGS.find((x) => x.id === b.id && x.status === "active");
    if (!l) return sendJson(res, 404, { error: "İlan bulunamadı." });
    const reasons = (MOD.reportReasons || []);
    const reason = reasons.indexOf(b.reason) >= 0 ? b.reason : "";
    if (!reason) return sendJson(res, 400, { error: "Bir şikayet nedeni seçin." });
    const ip = clientIp(req);
    const who = crypto.createHmac("sha256", SESSION_SECRET).update("report|" + ip).digest("hex").slice(0, 20);
    const u = currentUser(req);
    if (u && l.ownerId === u.uid) return sendJson(res, 400, { error: "Kendi ilanınızı şikayet edemezsiniz." });
    if (REPORTS.some((r) => r.listingId === l.id && r.status === "open" && (u ? r.uid === u.uid : (!r.uid && r.who === who)))) {
      return sendJson(res, 200, { ok: true, duplicate: true });
    }
    // Açık şikayet silinmez: depo dolunca önce en eski KAPANMIŞ kayıt çıkar; yoksa üye olmayanın yeni şikayeti alınmaz.
    if (REPORTS.length >= (LIMITS.maxReports || 5000)) {
      let k = -1; for (let j = REPORTS.length - 1; j >= 0; j--) if (REPORTS[j].status !== "open") { k = j; break; }
      if (k >= 0) REPORTS.splice(k, 1);
      else if (!u) return sendJson(res, 429, { error: "Şikayet şu an alınamıyor. Yardım ve İletişim sayfasından bize yazabilirsiniz." });
    }
    // Üye olmayanlardan aynı ilana en çok 20 açık şikayet tutulur (yönetici zaten görür; sel depoyu doldurmasın)
    if (!u && REPORTS.filter((r) => r.listingId === l.id && r.status === "open" && !r.uid).length >= 20) return sendJson(res, 200, { ok: true, duplicate: true });
    REPORTS.unshift({
      rid: "R" + Date.now().toString(36).toUpperCase() + crypto.randomBytes(2).toString("hex").toUpperCase(),
      listingId: l.id, listingTitle: l.title, reason, note: str(b.note, 600),
      who, uid: u ? u.uid : undefined, date: new Date().toISOString(), status: "open",
    });
    // Eşik: yalnız TELEFONU DOĞRULANMIŞ farklı üyelerin açık şikayetleri ilanı kendiliğinden incelemeye alır. Üye olmayanın şikayeti
    // yöneticiye gider ama ilanı gizlemez: eskiden üç sahte adresle herhangi bir ilan yayından düşürülebiliyordu.
    let hidden = false;
    if (qualifiedReporters(l.id).size >= (MOD.reportThreshold || 3)) {
      l.status = "pending"; l.reported = true; hidden = true;
      saveListings(LISTINGS);
    }
    saveReports(REPORTS);
    return sendJson(res, 200, { ok: true, hidden });
  }

  // GET /api/my/searches — kayıtlı aramalar + her biri için YENİ ilan sayısı
  if (urlPath === "/api/my/searches" && req.method === "GET") {
    const u = currentUser(req);
    if (!u) return sendJson(res, 401, { error: "Oturum geçersiz." });
    const active = LISTINGS.filter((l) => l.status === "active");
    return sendJson(res, 200, {
      searches: SEARCHES.filter((x) => x.uid === u.uid).map((x) => {
        const hits = active.filter((l) => listingMatchesQuery(l, x.qs));
        return Object.assign({}, x, {
          total: hits.length,
          newCount: hits.filter((l) => new Date(l.date) > new Date(x.lastSeen || x.created)).length,
          alert: { on: !!(x.alert && x.alert.on), at: (x.alert && x.alert.at) || null },   // iç alanlar (sentIds) dönmez
        });
      }),
      mailReady: MAIL.ready(),
    });
  }

  // POST /api/my/searches — {name, qs} kaydet · {sid, action:"seen"|"remove"}
  if (urlPath === "/api/my/searches" && req.method === "POST") {
    const u = currentUser(req);
    if (!u) return sendJson(res, 401, { error: "Oturum geçersiz." });
    const b = await readBody(req, 8192);
    // {sid, action:"alert", on} — bu aramaya uyan yeni ilanlar için e-posta bildirimi (varsayılan KAPALI; açma = üyenin açık talebi)
    if (b.action === "alert") {
      const x = SEARCHES.find((y) => y.sid === b.sid && y.uid === u.uid);
      if (!x) return sendJson(res, 404, { error: "Arama bulunamadı." });
      const now = new Date().toISOString();
      if (b.on === true) {
        if (!MAIL.ready()) return sendJson(res, 503, { error: MAIL_OFF_MSG + " Bildirim açılamadı." });
        if (!(x.alert && x.alert.on)) x.alert = { on: true, at: now, since: now, sentIds: (x.alert && x.alert.sentIds) || [] };   // at = onay zamanı
      } else if (x.alert && x.alert.on) {
        x.alert = Object.assign({}, x.alert, { on: false, offAt: now });
      }
      saveSearches(SEARCHES);
      return sendJson(res, 200, { ok: true, alert: { on: !!(x.alert && x.alert.on), at: (x.alert && x.alert.at) || null } });
    }
    if (b.action === "remove" || b.action === "seen") {
      const i = SEARCHES.findIndex((x) => x.sid === b.sid && x.uid === u.uid);
      if (i < 0) return sendJson(res, 404, { error: "Arama bulunamadı." });
      if (b.action === "remove") SEARCHES.splice(i, 1);
      else SEARCHES[i].lastSeen = new Date().toISOString();
      saveSearches(SEARCHES);
      return sendJson(res, 200, { ok: true });
    }
    const qs = str(b.qs, 500).replace(/^\?/, "");
    const name = str(b.name, 80) || "Kayıtlı arama";
    if (!qs) return sendJson(res, 400, { error: "Kaydedilecek arama ölçütü yok." });
    if (SEARCHES.filter((x) => x.uid === u.uid).length >= 30) {
      return sendJson(res, 429, { error: "En fazla 30 arama kaydedebilirsiniz." });
    }
    if (SEARCHES.some((x) => x.uid === u.uid && x.qs === qs)) {
      return sendJson(res, 409, { error: "Bu arama zaten kayıtlı." });
    }
    const now = new Date().toISOString();
    SEARCHES.push({ sid: "S" + Date.now().toString(36).toUpperCase(), uid: u.uid, name, qs, created: now, lastSeen: now });
    saveSearches(SEARCHES);
    return sendJson(res, 200, { ok: true });
  }

  // POST /api/my/action — {id, action: edit|remove}
  if (urlPath === "/api/my/action" && req.method === "POST") {
    const u = currentUser(req);
    if (!u) return sendJson(res, 401, { error: "Oturum geçersiz." });
    const b = await readBody(req, BODY_PHOTOS);
    const i = LISTINGS.findIndex((l) => l.id === b.id && l.ownerId === u.uid);
    if (i < 0) return sendJson(res, 404, { error: "İlan bulunamadı." });
    const l = LISTINGS[i];
    if (b.action === "remove") {
      if (l.status === "active") GROWTH.removal(b.value);   // yalnız günlük toplam: neden ilana ya da üyeye yazılmaz
      EIDS.cancel(l.id);                              // bekleyen sorgu kuyruğunda vergi no kalmasın
      dropPhotos(l.photos);
      LISTINGS.splice(i, 1);
      saveListings(LISTINGS);
      return sendJson(res, 200, { ok: true });
    }
    if (b.action === "vitrin-request") {              // üye vitrin talep eder; başlatma yönetimdedir (tanıtım döneminde ücretsiz)
      const pick = vitrinPick(b.value);
      if (!pick) return sendJson(res, 400, { error: "Paket ve süre seçin." });
      if (l.status !== "active") return sendJson(res, 400, { error: "Vitrin yalnız yayındaki ilan için talep edilebilir." });
      if (!rateLimit(req, "vitrin", 10, 60 * 60 * 1000)) return sendJson(res, 429, { error: "Çok fazla deneme. Biraz sonra tekrar deneyin." });
      const amount = vitrinAmount(pick);
      // Ücretli dönemde fiyatı yazılmamış paket/süre bileşimi satışta değildir (yarım fiyatla ya da bedelsiz talep açılmaz)
      if (!amount && vitrinPaidMode()) return sendJson(res, 400, { error: "Seçtiğiniz paket bu süre için sunulmuyor. Başka bir süre seçin." });
      l.vitrinReq = Object.assign({ pkgs: pick.pkgs, weeks: pick.weeks, at: new Date().toISOString() }, amount ? { amount } : {});
      saveListings(LISTINGS);
      return sendJson(res, 200, { ok: true, pay: amount ? { amount, url: vitrinPayUrl(l, amount) } : null });
    }
    if (b.action === "eids-submit") {                // "yeniden dene" ve "ilanı yenile": her ikisi de YENİ EİDS sorgusudur
      if (!PUBLISH_ENABLED) return sendJson(res, 403, { error: PUBLISH_LOCK_MSG, locked: true });
      if (l.adminRemoved) return sendJson(res, 403, { error: "Bu ilan yönetim tarafından yayından kaldırıldı; Yardım ve İletişim üzerinden bize yazın." });
      if (!eidsApiOf(l)) return sendJson(res, 400, { error: "Bu kategoride ilan yayını şimdilik kapalıdır." });
      // Sorgu gerçekten kuyruktaysa bekle; iş kaydı kaybolmuşsa (EIDS_BEKLIYOR ama iş yok) yeni sorgu açılır, ilan çıkmaza girmesin
      if (l.eidsCheck && l.eidsCheck.state === "EIDS_BEKLIYOR" && !l.eidsCheck.hold && EIDS.hasJob(l.id)) return sendJson(res, 200, { ok: true, state: "EIDS_BEKLIYOR" });
      if (!rateLimit(req, "eidsq", 20, 60 * 60 * 1000)) return sendJson(res, 429, { error: "Çok fazla deneme. Biraz sonra tekrar deneyin." });
      if (!u.eidsKullaniciKodu) return sendJson(res, 400, { error: "Önce Hesabım sayfasından e-Devlet (EİDS) ile kimlik doğrulaması yapın.", need: "eids" });
      const q = requestPublish(l, {});
      if (!q || !q.ok) return sendJson(res, 400, { error: (q && q.error) || "EİDS sorgusu başlatılamadı.", state: q && q.state });
      return sendJson(res, 200, { ok: true, state: q.state });
    }
    if (b.action !== "edit") return sendJson(res, 400, { error: "Bilinmeyen eylem." });
    const patch = b.value && typeof b.value === "object" ? b.value : null;
    if (!patch) return sendJson(res, 400, { error: "Geçersiz düzenleme verisi." });
    { const rm = hitLimit("edit|" + u.uid, LIMITS.editsPerHour || 60, 60 * 60 * 1000);
      if (!rm.ok) return sendJson(res, 429, { error: "Çok sık düzenleme yapıldı. " + minutesText(rm.retryMs) + " sonra tekrar deneyin." }); }
    const merged = tidyListing(keepLocked(l, NORMALIZE(Object.assign({}, l, cleanTapuIn(patch)))));
    if (!merged || !merged.title || !merged.price || !merged.district) {
      return sendJson(res, 400, { error: "Başlık, fiyat ve ilçe zorunludur." });
    }
    { const err = checkListing(merged, false); if (err) return sendJson(res, 400, { error: err }); }
    if (needsTapuNo(merged) && !(merged.details && /^\d{5,12}$/.test(merged.details.tasinmazNo || ""))) {
      return sendJson(res, 400, { error: TAPU_MSG });
    }
    { const tc = tapuConflict(Object.assign({}, merged, { id: l.id, ownerId: l.ownerId }));
      if (tc.hard) return sendJson(res, 409, { error: "Bu taşınmaz numarasıyla zaten başka bir ilanınız var (" + tc.hard + ")." });
      if (tc.ids.length) merged.dupOf = tc.ids; else delete merged.dupOf; }
    if ((merged.segment || "emlak") === "emlak" && merged.seller && merged.seller.type === "ofis" &&
        !/^\d{5,12}$/.test(merged.seller.license || "")) {
      return sendJson(res, 400, { error: "Emlak ofisi ilanlarında Yetki Belgesi Numarası zorunludur." });
    }
    delete merged.eids;                                // istemci "doğrulandı" gönderemez
    const newEids = l.eids;                            // eski elle belge kaydı SAKLANIR (yeni akışta kullanılmaz)
    const keyChanged = eidsKeyOf(merged) !== eidsKeyOf(l);   // taşınmaz no / plaka değişti → önceki yetki bu ilan için geçersiz
    // Her numara değişikliği Bakanlığa yeni bir sorgu açar: üye başına günlük tavan (deneme-yanılmayla numara taraması olmasın)
    if (keyChanged && removedByAdmin(Object.assign({}, merged, { id: l.id, ownerId: l.ownerId }))) return sendJson(res, 409, { error: REMOVED_MSG });
    if (keyChanged) {
      const rk = hitLimit("eidskey|" + u.uid, LIMITS.eidsKeyChangesPerDay || 10, 24 * 60 * 60 * 1000);
      if (!rk.ok) return sendJson(res, 429, { error: "Taşınmaz numarası / plaka bugün çok kez değiştirildi. Yarın tekrar deneyin ya da bize yazın." });
    }
    const ph = Array.isArray(patch.photos) ? persistPhotos(l.id, patch.photos, { ownerId: l.ownerId, thumbs: patch.thumbs, keep: l.photos || [] }) : null;
    const keptPhotos = ph ? ph.photos : l.photos;
    if (ph) dropPhotos((l.photos || []).filter((x) => keptPhotos.indexOf(x) < 0));
    pushPriceHistory(l, merged.price);
    const hist = l.priceHistory;
    Object.assign(l, merged, {
      eids: newEids,
      dupOf: merged.dupOf,
      id: l.id, date: l.date, ownerId: l.ownerId, views: l.views || 0,
      favCount: l.favCount || 0, photos: keptPhotos, priceHistory: hist,
      // Yönetici ön incelemesi yok: düzenleme ilanın durumunu DEĞİŞTİRMEZ. Tek istisna taşınmaz no / plaka
      // değişimidir: yetki o numara için verildiğinden ilan yayından çekilir ve YENİ EİDS sorgusu açılır.
      // Yönetimin kaldırdığı ilan düzenlemeyle geri gelmez (durumu ve işareti korunur; yeni sorgu da açılmaz).
      status: keyChanged && !l.adminRemoved ? "pending" : l.status,
      eidsCheck: l.eidsCheck, eidsLock: l.eidsLock, publishUntil: l.publishUntil, eidsVerifiedAt: l.eidsVerifiedAt, legacy: l.legacy,
      adminRemoved: l.adminRemoved, bannedHold: l.bannedHold, reported: l.reported, mod: l.mod, vitrin: l.vitrin, vitrinReq: l.vitrinReq,
      featured: l.featured, vitrinHome: l.vitrinHome, vitrinTop: l.vitrinTop, updated: new Date().toISOString(),
    });
    let eq = null;
    if (keyChanged) { delete l.eidsLock; delete l.publishUntil; delete l.eidsVerifiedAt; delete l.eidsCheck; EIDS.cancel(l.id); if (!l.adminRemoved) eq = requestPublish(l, { silent: true }); }
    saveListings(LISTINGS);
    MODCHK.schedule(l.id);                             // içerik değiştiyse denetim yeniden çalışır (özet aynıysa atlanır)
    return sendJson(res, 200, Object.assign(
      { ok: true, status: l.status, photosSaved: l.photos.length, eids: eq ? { state: eq.state } : null },
      ph ? photoWarning(ph) : null));
  }

  // Buradan sonrası admin ister (şifre jetonu ya da yönetici rolü)
  if (!isAdminReq(req)) return sendJson(res, 401, { error: "Yetkisiz." });

  // ── Ziyaret kaynakları (yalnız günlük toplamlar) + IndexNow son sonucu ──
  if (urlPath === "/api/admin/kaynak" && req.method === "GET") return sendJson(res, 200, GROWTH.report());

  // ── E-posta durumu (yapılandırma var/yok, kuyruk, son hata METNİ — değerler ASLA dönmez) ──
  const mailTestTarget = () => { const me = currentUser(req); return (me && me.role === "admin" && me.email) || ADMIN_EMAIL || ""; };
  if (urlPath === "/api/admin/mail/status" && req.method === "GET") {
    const to = mailTestTarget();
    return sendJson(res, 200, Object.assign(MAIL.status(), { testTo: to ? MAIL.mask(to) : null,
      alertSearches: SEARCHES.filter((x) => x.alert && x.alert.on).length }));
  }
  // POST /api/admin/mail/test — deneme e-postası YALNIZ yöneticinin kendi hesap adresine / ADMIN_EMAIL'e (serbest alıcı yok)
  if (urlPath === "/api/admin/mail/test" && req.method === "POST") {
    if (!MAIL.ready()) return sendJson(res, 503, { error: "E-posta ayarı eksik (" + MAIL.status().missing.join(", ") + "); deneme e-postası gönderilemedi." });
    const to = mailTestTarget();
    if (!to) return sendJson(res, 400, { error: "Deneme e-postası yalnız yöneticinin kendi hesap adresine ya da ADMIN_EMAIL adresine gönderilir; ikisi de yok. Yönetici hesabınızla giriş yapın ya da ADMIN_EMAIL tanımlayın." });
    if (!rateLimit(req, "mailtest", 5, 60 * 60 * 1000) || Date.now() - mailTestAt < 60 * 1000) {
      return sendJson(res, 429, { error: "Deneme e-postası dakikada bir (saatte en çok 5) gönderilebilir." });
    }
    mailTestAt = Date.now();
    const body = MAIL_LIB.compose({ heading: "Deneme e-postası", blocks: [{ p: CONF.company.title + " e-posta ayarı çalışıyor. Bu ileti yönetim panelinden istenen bir denemedir." }], footer: MAIL_FOOT });
    const queued = MAIL.send({ to, subject: CONF.company.title + " deneme e-postası", text: body.text, html: body.html, kind: "deneme" });
    if (!queued) return sendJson(res, 500, { error: "Deneme e-postası kuyruğa alınamadı: " + ((MAIL.status().lastError || {}).reason || "bilinmeyen neden") });
    return sendJson(res, 200, { ok: true, queued: true, to: MAIL.mask(to) });   // sonuç (gönderildi / hata) durum kartında görünür
  }
  // GET /api/admin/mod/status — ilan denetim yardımcısı durumu (AI açık mı, işaretli/yeni/bekleyen ilan sayısı, son hata KISA metni)
  if (urlPath === "/api/admin/mod/status" && req.method === "GET") return sendJson(res, 200, MODCHK.status());
  // POST /api/admin/mail/alerts-run — kayıtlı arama bildirimi işini şimdi çalıştır (normalde saatlik)
  if (urlPath === "/api/admin/mail/alerts-run" && req.method === "POST") {
    return sendJson(res, 200, runSearchAlerts());
  }

  // ── EİDS (mock/live) yönetimi ──
  if (urlPath === "/api/admin/eids/status" && req.method === "GET") {
    const st = EIDS.status();
    const hasAuth = !!((process.env.EIDS_API_USER || process.env.EIDS_BASIC_USER) && (process.env.EIDS_API_PASS || process.env.EIDS_BASIC_PASS));
    return sendJson(res, 200, Object.assign(st, {
      mode: EIDS_LIVE ? (EIDS_CLIENT.mode === "live" ? "live" : EIDS_CLIENT.mode) : "mock",
      publishEnabled: PUBLISH_ENABLED, gsmFormat: GSM_FORMAT,
      configured: { firmaKod: EIDS_LIB.UUID.test(String(process.env.EIDS_FIRMA_KODU || "")), apiAuth: hasAuth, basicAuth: hasAuth,
        sms: !!(process.env.SMS_API_USER && process.env.SMS_API_PASS && process.env.SMS_SENDER),
        smsProvider: String(process.env.SMS_PROVIDER || "").trim().toLowerCase() || null },
      modes: { tasinmaz: EIDS_CLIENT.mode, arac: ARAC_CLIENT.mode, kimlik: IDENTITY_CLIENT.mode, sms: SMS_PROVIDER.mode },
      // Son SMS hatası (yalnız Netgsm kodu + açıklama; telefon, kod, şifre YOK)
      smsLastError: SMS_PROVIDER.lastError || null,
    }));
  }
  if (urlPath === "/api/admin/eids/health" && req.method === "POST") {
    return sendJson(res, 200, await EIDS_DIAG.health());
  }
  if (urlPath === "/api/admin/eids/conntest" && req.method === "POST") {
    const t = await EIDS_DIAG.connTest();
    EIDS.audit({ type: "note", ilanNo: "BAGLANTI-TESTI", httpStatus: t.httpStatus, err: t.code, note: "Bağlantı testi: " + t.label, mode: t.mode });
    return sendJson(res, 200, t);
  }
  if (urlPath === "/api/admin/eids/egress-ip" && req.method === "GET") {
    // Bakanlığa bildirilecek çıkış IP'si. Dış servise yalnız boş bir GET gider (kişisel veri yok).
    const ipr = await EIDS_LIB.requestJson(process.env.EIDS_IP_ECHO_URL || "https://api.ipify.org?format=json", { method: "GET", timeoutMs: 10000 });
    const ip = ipr && ipr.body && typeof ipr.body.ip === "string" && /^[0-9a-fA-F:.]{3,45}$/.test(ipr.body.ip) ? ipr.body.ip : null;
    return sendJson(res, 200, ip ? { ip } : { error: "Çıkış IP'si öğrenilemedi." });
  }
  if (urlPath === "/api/admin/eids/find" && req.method === "GET") {
    const q = String(req.__query.get("q") || "").trim().slice(0, 40);
    if (q.length < 3) return sendJson(res, 200, { listings: [] });
    const qd = q.replace(/\D/g, ""), qp = ARAC.normalizePlaka(q), qi = q.toUpperCase();
    const hit = LISTINGS.filter((l) => l.id.toUpperCase() === qi || l.id.toUpperCase().indexOf(qi) >= 0 ||
      (qd.length >= 5 && String((l.details || {}).tasinmazNo || "") === qd) ||
      (qp && ARAC.normalizePlaka((l.details || {}).plaka) === qp)).slice(0, 20);
    return sendJson(res, 200, { listings: hit.map((l) => {
      const o = l.ownerId ? USERS.find((x) => x.uid === l.ownerId) : null;
      return { id: l.id, title: l.title, status: l.status, segment: l.segment, tasinmazNo: (l.details || {}).tasinmazNo || "", plaka: ARAC.normalizePlaka((l.details || {}).plaka) || "",
        eidsState: (l.eidsCheck || {}).state || "", owner: o ? o.name : "" };
    }) });
  }
  if (urlPath === "/api/admin/eids/revoke" && req.method === "POST") {
    const b = await readBody(req, 2048);
    const l = LISTINGS.find((x) => x.id === String(b.id || ""));
    if (!l) return sendJson(res, 404, { error: "İlan bulunamadı." });
    revokeListing(l, str(b.note, 200));
    return sendJson(res, 200, { ok: true });
  }
  if (urlPath === "/api/admin/eids/retry" && req.method === "POST") {
    const b = await readBody(req, 2048);
    const r = EIDS.retryNow(String(b.id || ""));
    return sendJson(res, r.ok ? 200 : 400, r);
  }
  if (urlPath === "/api/admin/eids/submit" && req.method === "POST") {
    const b = await readBody(req, 2048);
    const mock = EIDS_CLIENT.mode === "mock";
    // kullaniciKodu override yalnız mock'ta (deneme); canlıda hesaptaki e-Devlet kodu kullanılır
    const r = EIDS.submit(String(b.id || ""), { vergiNo: b.vergiNo, tasinmazId: b.tasinmazId, yabanci: b.yabanci === true ? true : undefined, kullaniciKodu: mock ? b.kullaniciKodu : undefined });
    return sendJson(res, r.ok ? 200 : 400, r);
  }
  if (urlPath === "/api/admin/eids/test" && req.method === "POST") {
    if (EIDS_CLIENT.mode !== "mock") return sendJson(res, 403, { error: "Test ucu yalnız EIDS_MODE=mock iken açıktır (canlı EİDS'e istek atılmaz)." });
    const b = await readBody(req, 2048);
    try {
      const r = await EIDS.probe({ kullaniciKodu: b.kullaniciKodu, vergiNo: b.vergiNo, tasinmazId: b.tasinmazId, ilanNo: "probe", yabanciUyrukluDogrulama: b.yabanci === true });
      return sendJson(res, 200, { outcome: r.outcome, code: r.code, httpStatus: r.httpStatus, data: r.data });
    } catch (e) { return sendJson(res, 400, { error: e && e.message }); }
  }

  // GET /api/admin/listings — tümü (pending/rejected dahil)
  if (urlPath === "/api/admin/listings" && req.method === "GET") {
    // persistent=false → DATA_DIR ayarlı değil: dağıtımda veriler silinebilir
    return sendJson(res, 200, {
      listings: LISTINGS,
      publishEnabled: PUBLISH_ENABLED,
      persistent: !!process.env.DATA_DIR,
      uploadsOk: UPLOADS_OK, uploadsError: UPLOADS_ERR, uploadDir: UPLOAD_DIR,
      storage: storageStats(),
    });
  }

  // POST /api/admin/action — {id, action, value}
  if (urlPath === "/api/admin/action" && req.method === "POST") {
    const b = await readBody(req, BODY_PHOTOS); // "edit" fotoğraf taşıyabilir
    let editPhotoResult = null;
    const i = LISTINGS.findIndex((l) => l.id === b.id);
    if (i < 0) return sendJson(res, 404, { error: "İlan bulunamadı." });
    const l = LISTINGS[i];
    switch (b.action) {
      case "approve":
        // YAYIN KURALI: ilan yalnız EİDS olumlu yanıtıyla yayına girer (publishIfEligible). Yönetici dahil kimse elle yayına alamaz.
        return sendJson(res, 403, { error: "İlanlar yalnız EİDS olumlu yanıtıyla yayına girer; elle yayına alma kapalıdır.", eidsOnly: true, locked: !PUBLISH_ENABLED });
      case "reject": l.status = "rejected"; l.adminRemoved = new Date().toISOString(); EIDS.cancel(l.id); break;
      case "remove": dropPhotos(l.photos); EIDS.cancel(l.id); LISTINGS.splice(i, 1); break;
      case "vitrin": {                                   // { pkgs:[...], weeks } başlatır/yeniler · { clear:true } kaldırır · { dismiss:true } talebi kapatır
        const v = b.value && typeof b.value === "object" ? b.value : {};
        if (v.dismiss) { delete l.vitrinReq; break; }
        if (v.clear) { delete l.vitrin; delete l.vitrinReq; syncVitrin(l); break; }
        const pick = vitrinPick(v);
        if (!pick) return sendJson(res, 400, { error: "Paket ve süre seçin." });
        if (l.status !== "active") return sendJson(res, 400, { error: "Yalnız yayındaki ilan vitrine çıkarılabilir." });
        const until = new Date(Date.now() + pick.weeks * 7 * 86400000).toISOString();
        l.vitrin = Object.assign({}, l.vitrin);
        pick.pkgs.forEach((k) => { l.vitrin[k] = until; });
        delete l.vitrinReq;
        syncVitrin(l);
        if (l.ownerId) pushNotification(l.ownerId, { type: "vitrin", title: "İlanınız vitrinde", text: "“" + l.title + "” için " + vitrinTitles(pick.pkgs) + " başlatıldı (" + pick.weeks + " hafta).", ilanId: l.id });
        break;
      }
      case "price": {
        const p = Math.round(+b.value);
        if (!Number.isFinite(p) || p <= 0) return sendJson(res, 400, { error: "Geçersiz fiyat." });
        pushPriceHistory(l, p);
        l.price = p; MODCHK.schedule(l.id); break;
      }
      case "mod-seen":                                   // denetim notunu "gördüm" işaretle (yalnız yönetici; ilanı etkilemez)
        if (l.mod) l.mod.seenAt = new Date().toISOString();
        break;
      case "mod-recheck":                                // yeniden denetle: kurallar hemen, AI arka planda
        MODCHK.schedule(l.id, { force: true, sync: true });
        break;
      case "edit": {
        const patch = b.value && typeof b.value === "object" ? b.value : null;
        if (!patch) return sendJson(res, 400, { error: "Geçersiz düzenleme verisi." });
        // Düzenlenebilir alanlar birleştirilip normalize edilir; kimlik ve
        // sayaç alanları ilanın kendisinden korunur.
        const merged = tidyListing(keepLocked(l, NORMALIZE(Object.assign({}, l, cleanTapuIn(patch)))));
        if (!merged || !merged.title || !merged.price || !merged.district) {
          return sendJson(res, 400, { error: "Başlık, fiyat ve ilçe zorunludur." });
        }
        { const err = checkListing(merged, true); if (err) return sendJson(res, 400, { error: err }); }
        { const tc = tapuConflict(Object.assign({}, merged, { id: l.id, ownerId: l.ownerId }));
          if (tc.ids.length) merged.dupOf = tc.ids; else delete merged.dupOf; }
        const aKeyChanged = eidsKeyOf(merged) !== eidsKeyOf(l);   // yönetici de numarayı değiştirirse önceki EİDS onayı geçersizdir
        const aph = Array.isArray(patch.photos) ? persistPhotos(l.id, patch.photos, { ownerId: l.ownerId, thumbs: patch.thumbs, keep: l.photos || [] }) : null;
        const keptPhotos = aph ? aph.photos : l.photos;
        if (aph) dropPhotos((l.photos || []).filter((x) => keptPhotos.indexOf(x) < 0));
        editPhotoResult = aph;
        pushPriceHistory(l, merged.price);
        const hist = l.priceHistory;
        Object.assign(l, merged, {
          eids: l.eids,                                  // belge yolu ve doğrulama normalize ile ezilmesin
          eidsCheck: l.eidsCheck, eidsLock: l.eidsLock, publishUntil: l.publishUntil, eidsVerifiedAt: l.eidsVerifiedAt, legacy: l.legacy,
          dupOf: merged.dupOf,
          id: l.id, date: l.date, status: l.status, ownerId: l.ownerId, views: l.views || 0,
          adminRemoved: l.adminRemoved, bannedHold: l.bannedHold, reported: l.reported, mod: l.mod, vitrin: l.vitrin, vitrinReq: l.vitrinReq,
          featured: l.featured, vitrinHome: l.vitrinHome, vitrinTop: l.vitrinTop,
          favCount: l.favCount || 0, photos: keptPhotos, priceHistory: hist,
          updated: new Date().toISOString(),
        });
        if (aKeyChanged) {                               // YAYIN = YALNIZ EİDS: yeni numara için yeni sorgu; sonuç gelene dek ilan yayında değil
          if (l.status === "active") l.status = "pending";
          delete l.eidsLock; delete l.publishUntil; delete l.eidsVerifiedAt; delete l.eidsCheck; EIDS.cancel(l.id);
          if (!l.adminRemoved) requestPublish(l, { silent: true });
        }
        MODCHK.schedule(l.id);
        break;
      }
      default: return sendJson(res, 400, { error: "Bilinmeyen eylem." });
    }
    saveListings(LISTINGS);
    return sendJson(res, 200, Object.assign({ ok: true },
      editPhotoResult ? photoWarning(editPhotoResult) : null));
  }

  // GET /api/admin/messages — gelen mesajlar
  if (urlPath === "/api/admin/messages" && req.method === "GET") {
    return sendJson(res, 200, { messages: MESSAGES });
  }

  // POST /api/admin/message — {id, action: read|unread|remove}
  if (urlPath === "/api/admin/message" && req.method === "POST") {
    const b = await readBody(req, 4096);
    const i = MESSAGES.findIndex((m) => m.mid === b.id);
    if (i < 0) return sendJson(res, 404, { error: "Mesaj bulunamadı." });
    if (b.action === "remove") MESSAGES.splice(i, 1);
    else if (b.action === "read") MESSAGES[i].read = true;
    else if (b.action === "unread") MESSAGES[i].read = false;
    else return sendJson(res, 400, { error: "Bilinmeyen eylem." });
    saveMessages(MESSAGES);
    return sendJson(res, 200, { ok: true });
  }

  // GET /api/admin/reports — şikayetler (ilan durumu ile)
  if (urlPath === "/api/admin/reports" && req.method === "GET") {
    if (!isAdminReq(req)) return sendJson(res, 401, { error: "Yetkisiz." });
    return sendJson(res, 200, { reports: REPORTS.map((r) => {
      const l = LISTINGS.find((x) => x.id === r.listingId);
      return Object.assign({}, r, { who: undefined, listingStatus: l ? l.status : "silinmiş" });
    }) });
  }
  // POST /api/admin/report {rid, action: dismiss|reject}
  //  dismiss: şikayeti kapat; ilan şikayetle gizlendiyse ve başka açık şikayet yoksa geri yayına al
  //  reject : ilanı yayından kaldır, ilana ait tüm şikayetleri kapat
  if (urlPath === "/api/admin/report" && req.method === "POST") {
    if (!isAdminReq(req)) return sendJson(res, 401, { error: "Yetkisiz." });
    const b = await readBody(req, 2048);
    const r = REPORTS.find((x) => x.rid === b.rid);
    if (!r) return sendJson(res, 404, { error: "Şikayet bulunamadı." });
    const l = LISTINGS.find((x) => x.id === r.listingId);
    if (b.action === "dismiss") {
      r.status = "closed";
      const stillOpen = qualifiedReporters(r.listingId).size >= (MOD.reportThreshold || 3);
      // İlan yalnız GEÇERLİ bir EİDS onayı varsa geri yayına döner (publishIfEligible); yoksa beklemede kalır
      if (l && l.reported && !stillOpen && l.status === "pending") { delete l.reported; publishIfEligible(l); saveListings(LISTINGS); }
    } else if (b.action === "reject") {
      REPORTS.forEach((x) => { if (x.listingId === r.listingId) x.status = "closed"; });
      if (l) { l.status = "rejected"; l.adminRemoved = new Date().toISOString(); delete l.reported; saveListings(LISTINGS); }
    } else return sendJson(res, 400, { error: "Bilinmeyen eylem." });
    saveReports(REPORTS);
    return sendJson(res, 200, { ok: true });
  }

  // GET /api/admin/users — üye listesi (şifre özeti ASLA dönmez)
  if (urlPath === "/api/admin/users" && req.method === "GET") {
    return sendJson(res, 200, {
      users: USERS.map((u) => Object.assign(publicUser(u), {
        created: u.created, lastLogin: u.lastLogin || null, banned: !!u.banned,
        listings: LISTINGS.filter((l) => l.ownerId === u.uid).length,
        launchNotifyAt: u.launchNotify && u.launchNotify.at ? u.launchNotify.at : null,   // açık rıza tarihi (duyuru izni)
      })),
    });
  }

  // POST /api/admin/user — {id, action: ban|unban|remove|admin|unadmin|password}
  if (urlPath === "/api/admin/user" && req.method === "POST") {
    const b = await readBody(req, 4096);
    const i = USERS.findIndex((u) => u.uid === b.id);
    if (i < 0) return sendJson(res, 404, { error: "Üye bulunamadı." });
    const u = USERS[i];
    // Oturumdaki yönetici kendi yetkisini düşüremez / kendini silemez
    const self = currentUser(req);
    if (self && self.uid === u.uid && ["unadmin", "remove", "ban"].includes(b.action)) {
      return sendJson(res, 400, { error: "Kendi hesabınız üzerinde bu işlemi yapamazsınız." });
    }
    switch (b.action) {
      case "ban": u.banned = true; holdOwnerless(); break;          // askıdaki üyenin ilanı yayında kalmaz (silinmez)
      case "unban":
        u.banned = false;
        { let n = 0; LISTINGS.forEach((l) => { if (l.ownerId === u.uid && l.bannedHold) { delete l.bannedHold; if (publishIfEligible(l)) n++; } }); saveListings(LISTINGS); }
        break;
      case "admin": u.role = "admin"; break;
      case "unadmin": u.role = "user"; break;
      case "password": {
        const pw = String(b.value || "");
        if (pw.length < 8) return sendJson(res, 400, { error: "Şifre en az 8 karakter olmalı." });
        u.pass = hashPassword(pw);
        markPasswordChanged(u);      // üyenin açık oturumları düşer
        break;
      }
      case "remove": {
        // Üye silinince ilanları da kaldırılır (fotoğraflarıyla birlikte)
        for (let k = LISTINGS.length - 1; k >= 0; k--) {
          if (LISTINGS[k].ownerId === u.uid) { EIDS.cancel(LISTINGS[k].id); dropPhotos(LISTINGS[k].photos); LISTINGS.splice(k, 1); }
        }
        for (let k = SEARCHES.length - 1; k >= 0; k--) if (SEARCHES[k].uid === u.uid) SEARCHES.splice(k, 1);
        saveSearches(SEARCHES);
        USERS.splice(i, 1);
        saveListings(LISTINGS);
        break;
      }
      default: return sendJson(res, 400, { error: "Bilinmeyen eylem." });
    }
    saveUsers(USERS);
    return sendJson(res, 200, { ok: true });
  }

  // POST /api/admin/photos/sweep-unlock — fotoğraf süpürme kilidini kaldırır (veri kurtarma sonrası, yönetici ilanları denetleyince)
  if (urlPath === "/api/admin/photos/sweep-unlock" && req.method === "POST") {
    let had = false;
    try { had = fs.existsSync(SWEEP_LOCK); if (had) fs.unlinkSync(SWEEP_LOCK); } catch (e) { return sendJson(res, 500, { error: "Kilit kaldırılamadı." }); }
    return sendJson(res, 200, { ok: true, wasLocked: had });
  }

  // POST /api/admin/import — JSON yedeğinden geri yükleme (depoyu değiştirir)
  if (urlPath === "/api/admin/import" && req.method === "POST") {
    const b = await readBody(req, 24 * 1024 * 1024);
    if (!Array.isArray(b.listings)) return sendJson(res, 400, { error: "Geçersiz yedek dosyası." });
    const fresh = [];
    const cur = new Map(LISTINGS.map((x) => [x.id, x]));
    let requery = 0;
    b.listings.slice(0, LIMITS.maxListings || 10000).forEach((raw) => {
      const l = NORMALIZE(raw);
      if (!l || !l.id || !l.title) return;
      l.status = ["active", "pending", "rejected"].includes(raw.status) ? raw.status : "pending";
      if (raw.eidsLock && Array.isArray(raw.eidsLock)) l.eidsLock = raw.eidsLock.filter((x) => typeof x === "string").slice(0, 8);
      if (typeof raw.publishUntil === "string") l.publishUntil = raw.publishUntil;
      if (raw.eidsCheck && typeof raw.eidsCheck === "object" && EIDS_SVC.STATES.indexOf(raw.eidsCheck.state) >= 0) l.eidsCheck = raw.eidsCheck;
      // Sunucunun tuttuğu alanlar yedekle birlikte geri gelir (yedek yalnız yöneticiden alınır): vitrin, yönetim işaretleri, doğrulama zamanı
      if (typeof raw.eidsVerifiedAt === "string") l.eidsVerifiedAt = raw.eidsVerifiedAt;
      if (typeof raw.adminRemoved === "string") l.adminRemoved = raw.adminRemoved;
      if (raw.bannedHold === true) l.bannedHold = true;
      if (raw.reported === true) l.reported = true;
      if (raw.vitrin && typeof raw.vitrin === "object") l.vitrin = { home: typeof raw.vitrin.home === "string" ? raw.vitrin.home : undefined, top: typeof raw.vitrin.top === "string" ? raw.vitrin.top : undefined };
      if (raw.vitrinReq && typeof raw.vitrinReq === "object" && vitrinPick(raw.vitrinReq)) l.vitrinReq = Object.assign(vitrinPick(raw.vitrinReq), { at: String(raw.vitrinReq.at || "") });
      // YAYIN = YALNIZ EİDS. Yedekteki "onaylı" kaydı yalnız şu an sunucuda AYNI ilan için AYNI sorgu sonucu duruyorsa geçerlidir;
      // aksi hâlde (silinmiş ilanın geri yüklenmesi, elle düzenlenmiş yedek) ilan yayına girmez, sahibi yeni yetki sorgusu açar.
      const was = cur.get(l.id), ck = l.eidsCheck;
      const same = !!(ck && was && was.eidsCheck && was.eidsCheck.state === "ONAYLI" && ck.state === "ONAYLI" &&
        was.eidsCheck.checkedAt === ck.checkedAt && eidsKeyOf(was) === eidsKeyOf(l) && was.publishUntil === l.publishUntil);
      if (ck && ck.state === "ONAYLI" && !same) {
        l.eidsCheck = { state: "DOGRULAMA_GEREKLI", message: "İlan yedekten geri yüklendi. Yayına girmesi için yeni EİDS yetki sorgusu gerekir." };
        delete l.publishUntil; delete l.eidsLock; delete l.eidsVerifiedAt; requery++;
      }
      if (l.status === "active" && (!eligibleForPublish(l) || l.adminRemoved)) l.status = "pending";   // yedekten de EİDS onayı olmadan yayına alınamaz
      l.photos = persistPhotos(l.id, raw.photos, { ownerId: l.ownerId, keep: "all" }).photos;   // yedekten yükleme (yalnız yönetici)
      if (Array.isArray(raw.priceHistory)) l.priceHistory = raw.priceHistory.slice(0, 10);
      fresh.push(l);
    });
    if (!fresh.length) return sendJson(res, 400, { error: "Yedekte geçerli ilan yok." });
    // Mevcut depo SİLİNMEZ: değiştirmeden önce zaman damgalı yedeği DATA_DIR/backups'a alınır.
    let backup = "";
    try {
      const dir = path.join(DATA_DIR, "backups");
      fs.mkdirSync(dir, { recursive: true });
      backup = "listings-" + new Date().toISOString().replace(/[:.]/g, "-") + ".json";
      fs.writeFileSync(path.join(dir, backup), JSON.stringify(LISTINGS));
    } catch (e) { return sendJson(res, 500, { error: "Mevcut ilanların yedeği alınamadı; yükleme yapılmadı." }); }
    const before = LISTINGS.length;
    LISTINGS = fresh;
    syncAllVitrin();
    holdOwnerless();                                   // yedek askıdan önce alınmış olabilir
    saveListings(LISTINGS);
    MODCHK.sweep();
    return sendJson(res, 200, { ok: true, count: fresh.length, before, backup, requery });
  }

  return sendJson(res, 404, { error: "Bulunamadı." });
}

// Fiyat geçmişi: değişiklikte eski fiyat kaydedilir (detayda "fiyat düştü").
function pushPriceHistory(l, newPrice) {
  if (!Number.isFinite(newPrice) || newPrice === l.price) return;
  l.priceHistory = (l.priceHistory || []).slice(-9);
  l.priceHistory.push({ price: l.price, date: new Date().toISOString() });
}

// ── Sunucu tarafı içerik basımı (SEO/AEO) ────────────────────────────────
const htmlEsc = (v) => String(v == null ? "" : v)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const trNum = (n) => new Intl.NumberFormat("tr-TR").format(Math.round(n || 0));
const SITE = (CONF.seo.siteUrl || "").replace(/\/$/, "");
// Sunucunun bastığı sayfalarda, llms metinlerinde ve veri akışında fiyat birimi: yalnız kiralık TAŞINMAZDA "/ay".
// İlan formu kiralık araçta fiyatın günlük mü aylık mı olduğunu SORMUYOR; veri söylemediği için birim yazılmaz.
const priceUnit = (l) => (l.category === "kiralik" && (l.segment || "emlak") === "emlak" ? "/ay" : "");
const listingUrl = (l) => SITE + "/ilan.html?id=" + encodeURIComponent(l.id);
const photoUrl = (p) => (/^https?:/.test(p) ? p : SITE + "/" + p);
// Üyenin yazdığı metin başlığa, meta etiketine, llms metnine ve veri akışına TEK SATIR olarak girer:
// satır sonu taşıyan bir başlık llms-full.txt'e sahte "## başlık" satırı ekleyebiliyordu.
const oneLine = (v) => String(v == null ? "" : v).replace(/[\s\u0085\u2028\u2029]+/g, " ").trim();
const titleOf = (l) => oneLine(l.title);

// ── BÜYÜME: ziyaret kaynağı sayacı (çerezsiz, toplam), IndexNow, günlük özet satırı (ayrıntı: buyume.js) ──
const GROWTH = require("./buyume.js")({
  CONF, SITE, DATA_DIR, publishEnabled: PUBLISH_ENABLED,
  listings: () => LISTINGS, users: () => USERS, messages: () => MESSAGES, reports: () => REPORTS, usageBytes: () => USAGE_BYTES,
  modStatus: () => MODCHK.status(),     // günlük özete denetim notu SAYILARI (içerik yok)
});

// İlanın tek cümlelik özeti — meta description ve llms.txt bunu kullanır (yalnız ilanın dolu alanları)
function listingSummary(l) {
  const has = (v) => v != null && v !== "";
  const bits = l.segment === "vasita"
    ? [has(l.year) ? l.year + " model" : "", has(l.km) ? trNum(l.km) + " km" : "", l.fuel, l.gear]
    : [l.m2 ? trNum(l.m2) + " m²" : "", l.rooms, l.kindLabel,
       l.age != null ? (l.age === 0 ? "sıfır bina" : l.age + " yaşında") : ""];
  return oneLine([l.category === "satilik" ? "Satılık" : "Kiralık"].concat(bits,
    [[l.city, l.district].filter(Boolean).join("/"), trNum(l.price) + " ₺" + priceUnit(l)]).filter(Boolean).join(" · "));
}

// Meta description 70–160 karakter olsun (arama sonucu kırpılmasın, boş/kısa kalmasın): ilanın kendi açıklaması kısaysa
// özetle tamamlanır, uzunsa sözcük sınırında kesilir. Yalnız ilanın kendi alanları kullanılır.
function clipWords(t, max) {
  t = String(t || "").replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const sp = cut.lastIndexOf(" ");
  return (sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,;:.\-–—]+$/, "") + "…";
}
function listingMetaDesc(l) {
  let d = String(l.desc || "").replace(/\s+/g, " ").trim();
  const sum = listingSummary(l);
  if (!d) d = sum;
  else if (d.length < 70) d = d.replace(/[.\s]+$/, "") + ". " + sum;
  return clipWords(d, 160);
}

// schema.org türleri (temkinli): konut → Apartment / House; arsa, iş yeri ve diğer taşınmaz → Place (oda/kat alanı iddiası yok);
// araç → Car / Motorcycle / Vehicle. Bilinmeyen alan YAZILMAZ (boş marka, boş model yılı, metin oda sayısı şemayı geçersiz kılıyordu).
const LD_HOME = { daire: "Apartment", residence: "Apartment", villa: "House", mustakil: "House", yazlik: "House" };
const LD_VEHICLE = { otomobil: "Car", suv: "Car", elektrikli: "Car", klasik: "Car", motosiklet: "Motorcycle" };
const ldAddress = (l) => (l.city || l.district ? {
  "@type": "PostalAddress", ...(l.district ? { addressLocality: l.district } : {}), ...(l.city ? { addressRegion: l.city } : {}), addressCountry: "TR",
} : null);
function listingJsonLd(l) {
  const has = (v) => v != null && v !== "";
  const url = listingUrl(l), name = titleOf(l), seg = l.segment || "emlak";
  const images = (l.photos || []).filter((p) => !String(p).startsWith("data:")).map(photoUrl);
  const address = ldAddress(l);
  const offer = {
    "@type": "Offer", price: l.price, priceCurrency: "TRY", url,
    availability: "https://schema.org/InStock",
  };
  if (l.category === "kiralik") offer.businessFunction = "http://purl.org/goodrelations/v1#LeaseOut";
  // Yayın süresi (EİDS'ten gelen publishUntil) teklifin geçerlilik sonudur; yoksa alan YAZILMAZ
  if (l.publishUntil && Date.parse(l.publishUntil) > Date.now()) offer.priceValidUntil = String(l.publishUntil).slice(0, 10);
  const description = l.desc || listingSummary(l);
  let base;
  if (seg === "vasita") {
    if (address) offer.availableAtOrFrom = { "@type": "Place", address };
    const brand = EDATA.canonBrand(l.brand) || oneLine(l.brand);
    const damaged = l.kind === "hasarli" || (l.details || {}).hasarKaydi === "Var";
    base = {
      "@context": "https://schema.org", "@type": LD_VEHICLE[l.kind] || "Vehicle",
      name, url, description, sku: l.id,
      ...(brand ? { brand: { "@type": "Brand", name: brand } } : {}),
      ...(has(l.model) ? { model: oneLine(l.model) } : {}),
      ...(has(l.year) ? { vehicleModelDate: String(l.year) } : {}),
      ...(has(l.km) ? { mileageFromOdometer: { "@type": "QuantitativeValue", value: l.km, unitCode: "KMT" } } : {}),
      ...(has(l.fuel) ? { fuelType: l.fuel } : {}),
      ...(has(l.gear) ? { vehicleTransmission: l.gear } : {}),
      ...(damaged ? { itemCondition: "https://schema.org/DamagedCondition" } : {}),   // yalnız biliniyorsa (hasarlı araç / ağır hasar kaydı)
      offers: offer,
    };
  } else if (seg === "emlak") {
    const home = LD_HOME[l.kind];
    const roomsNum = /^\d{1,3}$/.test(String(l.rooms || "")) ? Number(l.rooms) : null;
    const props = [];
    if (has(l.rooms) && roomsNum == null) props.push({ "@type": "PropertyValue", name: "Oda sayısı", value: String(l.rooms) });   // "3+1" sayı değildir
    if (!home && l.m2) props.push({ "@type": "PropertyValue", name: "Alan", value: l.m2, unitCode: "MTK" });
    base = {
      "@context": "https://schema.org", "@type": ["Product", "RealEstateListing"],
      name, url, description, sku: l.id,
      ...(l.date ? { datePosted: l.date } : {}),
      offers: offer,
      about: {
        "@type": home || "Place", name,
        ...(address ? { address } : {}),
        ...(home && l.m2 ? { floorSize: { "@type": "QuantitativeValue", value: l.m2, unitCode: "MTK" } } : {}),
        ...(home && roomsNum != null ? { numberOfRooms: roomsNum } : {}),
        ...(props.length ? { additionalProperty: props } : {}),
      },
    };
  } else {
    if (address) offer.availableAtOrFrom = { "@type": "Place", address };
    base = { "@context": "https://schema.org", "@type": "Product", name, url, description, sku: l.id, offers: offer };
  }
  if (images.length) base.image = images;
  return base;
}

const jsonLdTag = (obj) =>
  `<script type="application/ld+json" data-sld>${JSON.stringify(obj).replace(/</g, "\\u003c")}</script>`;

// GÜVENLİK: üyeden ya da veriden gelen metin String.replace'in DEĞİŞTİRME METNİ olarak verilmez; "$'", "$&", "$`", "$1" kalıpları
// sayfanın geri kalanını metnin içine kopyalıyordu (ilan başlığıyla kalıcı yönlendirme etiketi basılabildi). Her yerde işlev kullanılır.
const putIn = (html, find, text) => html.replace(find, () => text);
// <head>'de tek bir meta etiketini yazar: varsa içeriği değişir, yoksa </head> öncesine eklenir; değer boşsa etiket kaldırılır
function setMeta(html, attr, value) {
  const re = new RegExp("<meta " + attr.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ' content="[^"]*">\\s*');
  if (value == null || value === "") return html.replace(re, () => "");
  const tag = `<meta ${attr} content="${htmlEsc(value)}">`;
  return re.test(html) ? html.replace(re, () => tag + "\n  ") : html.replace("</head>", () => tag + "\n</head>");
}
const OG_DEFAULT = SITE + CONF.seo.ogImage;      // assets/img/og.png: 1200 × 630 (docs/seo-aeo.md); başka görselin boyutu bilinmez, yazılmaz
const htmlUnesc = (v) => String(v || "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
// Paylaşım görseli etiketleri: twitter:image = og:image; genişlik/yükseklik yalnız boyutu bilinen varsayılan görselde
function socialImageMeta(html) {
  const img = htmlUnesc((html.match(/<meta property="og:image" content="([^"]*)">/) || [])[1]);
  const known = img === OG_DEFAULT;
  html = setMeta(html, 'name="twitter:image"', img);
  html = setMeta(html, 'property="og:image:width"', known ? "1200" : "");
  return setMeta(html, 'property="og:image:height"', known ? "630" : "");
}

// <head> içindeki başlık/açıklama/canonical/OG etiketlerini değiştirir (adres her zaman veriden gelir, istekten değil)
function setHead(html, { title, desc, url, image, type }) {
  const T = htmlEsc(oneLine(title)), D = htmlEsc(oneLine(desc)), U = htmlEsc(url), I = htmlEsc(image);
  const put = (re, val) => { html = html.replace(re, (m, a, b) => a + val + b); };
  html = html.replace(/<title>[\s\S]*?<\/title>/, () => `<title>${T}</title>`);
  put(/(<meta name="description" content=")[^"]*(")/, D);
  put(/(<link rel="canonical" href=")[^"]*(")/, U);
  put(/(<meta property="og:url" content=")[^"]*(")/, U);
  put(/(<meta property="og:title" content=")[^"]*(")/, T);
  put(/(<meta property="og:description" content=")[^"]*(")/, D);
  put(/(<meta property="og:image" content=")[^"]*(")/, I);
  html = setMeta(html, 'property="og:type"', type || "website");
  return socialImageMeta(html);
}

// Satılık arsa/arazide ilanın KENDİ birim fiyatı (fiyat ÷ yüz ölçümü); piyasa verisi değildir. İstemcide app.js unitPrice() AYNI kural.
function unitPrice(l) {
  return l && (l.segment || "emlak") === "emlak" && l.category === "satilik" && ["arsa", "tarla", "bagbahce"].indexOf(l.kind) >= 0 && l.price > 0 && l.m2 > 0 ? Math.round(l.price / l.m2) : 0;
}

// Öne çıkan bilgiler (en çok 4 madde, yalnız ilanın kendi alanları): istemcideki sayfa-ilan.js keyFacts() ile AYNI sıra ve kural
function keyFacts(l) {
  const has = (v) => v != null && v !== "" && v !== false;
  let f;
  if (l.segment === "vasita") {
    f = [["Yıl", l.year], ["Km", has(l.km) ? trNum(l.km) + " km" : null], ["Yakıt", l.fuel], ["Vites", l.gear]];
  } else {
    const m2 = l.m2 ? trNum(l.m2) + " m²" : null;
    if ((l.segment || "emlak") === "emlak" && ["arsa", "tarla", "bagbahce"].indexOf(l.kind) < 0) {
      f = [["Oda", l.rooms], ["Alan", m2], ["Bina yaşı", l.age == null ? null : (l.age === 0 ? "Sıfır" : l.age)], ["Tür", l.kindLabel]];
    } else {
      const d = l.details || {};
      const extra = EDATA.fieldsOfKind(l.kind).filter((x) => x.key !== "tasinmazNo" && x.key !== "plaka" && has(d[x.key]))
        .map((x) => [x.label, d[x.key] === true ? "Var" : d[x.key]]);
      f = [["Alan", m2], ["m² fiyatı", unitPrice(l) ? trNum(unitPrice(l)) + " ₺" : null], ["Tür", l.kindLabel]].concat(extra);
    }
  }
  return f.filter((x) => has(x[1])).slice(0, 4);
}

// İlan sayfasının altındaki bağlantılar: önce aynı tür + aynı il (aynı ilçe en başta), sonra aynı tür, sonra aynı il;
// eşitlikte yeni ilan önce, o da eşitse ilan no. Aynı segmentten hiç ilan yoksa liste "benzer" diye sunulmaz (son eklenenler yazılır).
function similarListings(l, max) {
  const seg = (x) => x.segment || "emlak";
  const others = LISTINGS.filter((x) => x.status === "active" && x.id !== l.id);
  const tier = (x) => {
    const kind = x.kind === l.kind && x.category === l.category, city = !!l.city && x.city === l.city;
    if (kind && city) return x.district === l.district ? 0 : 1;
    if (kind) return 2;
    if (city) return x.category === l.category ? 3 : 4;
    return 5;
  };
  const byNew = (a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0) || String(a.id).localeCompare(String(b.id));
  const same = others.filter((x) => seg(x) === seg(l));
  if (same.length) return { similar: true, items: same.map((x) => [tier(x), x]).sort((a, b) => a[0] - b[0] || byNew(a[1], b[1])).slice(0, max).map((x) => x[1]) };
  return { similar: false, items: others.sort(byNew).slice(0, max) };
}

// /ilan.html?id= → ilanın kendisi statik olarak basılır
function renderListingHtml(html, l) {
  const name = titleOf(l), unit = priceUnit(l);
  let title = name + " — " + trNum(l.price) + " ₺" + unit;
  if (title.length <= 60 - CONF.brand.name.length - 3) title += " | " + CONF.brand.name;   // uzun başlıkta marka düşer: arama sonucunda fiyat görünsün
  const desc = listingMetaDesc(l);
  const img = (l.photos || []).find((p) => !String(p).startsWith("data:"));
  html = setHead(html, {
    title, desc, url: listingUrl(l), type: "product",
    image: img ? photoUrl(img) : OG_DEFAULT,
  });
  const specs = (l.segment === "vasita" ? [
    ["İlan No", l.id], ["Kategori", l.category === "satilik" ? "Satılık" : "Kiralık"], ["Yerleşim", l.featured ? "Vitrin ilanı (site içi öne çıkarma)" : ""],
    ["Marka", l.brand], ["Model", l.model], ["Model Yılı", l.year],
    ["Kilometre", l.km != null ? trNum(l.km) + " km" : ""], ["Yakıt", l.fuel], ["Vites", l.gear],
    ["Konum", [l.city, l.district].filter(Boolean).join(" / ")],
  ] : [
    ["İlan No", l.id], ["Kategori", l.category === "satilik" ? "Satılık" : "Kiralık"], ["Yerleşim", l.featured ? "Vitrin ilanı (site içi öne çıkarma)" : ""],
    ["Tür", l.kindLabel], ["Konum", [l.city, l.district].filter(Boolean).join(" / ")], ["Mahalle / Site", l.locality],
    ["Alan (Brüt)", l.m2 ? trNum(l.m2) + " m²" : ""], ["Alan (Net)", l.m2Net ? trNum(l.m2Net) + " m²" : ""],
    ["Oda Sayısı", l.rooms], ["Banyo", l.bath], ["Bina Yaşı", l.age == null ? "" : (l.age === 0 ? "Sıfır" : l.age)],
    ["Isıtma", l.heating], ["Mutfak", l.kitchen], ["Aidat", l.dues ? trNum(l.dues) + " ₺/ay" : ""],
    ["Tapu Durumu", l.deed], ["Krediye Uygun", l.creditOk == null ? "" : (l.creditOk ? "Evet" : "Hayır")],
    ["Takas", l.swap == null ? "" : (l.swap ? "Evet" : "Hayır")],
    ["İlan Veren", l.seller ? (l.seller.type === "ofis" ? "Emlak Ofisi" : "Sahibinden") : ""],
    ["Yetki Belge No", l.seller && l.seller.type === "ofis" ? l.seller.license : ""],
  ]).concat(Object.keys(l.details || {}).map((k) => [
    (CONF.fieldDefs[k] || {}).label || k,
    k === "tasinmazNo" ? "Beyan edildi (" + EDATA.maskTapuNo(l.details[k]) + ")"
      : k === "plaka" ? (ARAC.maskPlaka(ARAC.normalizePlaka(l.details[k]) || "") || "•••")   // pub() ile AYNI maske: tam plaka herkese açık HTML'e girmez
      : l.details[k] === true ? "Var" : String(l.details[k]),
  ])).filter(([, v]) => v !== "" && v != null);

  // Botların ve JS'siz ziyaretçinin okuyabileceği tam içerik; sayfa-ilan.js üzerine yazar.
  // Sıra istemcinin telefonda çizdiğiyle aynıdır: başlık → fotoğraflar → fiyat → öne çıkan bilgiler → açıklama → künye.
  const facts = keyFacts(l);
  const crumbs = crumbsOf(l);
  const near = similarListings(l, 6);
  const body = `
      <div class="breadcrumb container">${crumbs.map((c) => `<a href="${c.path}">${htmlEsc(c.name)}</a>`).join(" › ")}<span class="bc-last"> › ${htmlEsc(name)}</span></div>
      <div class="detail-layout container">
        <div class="detail-main">
          <h1 class="detail-title">${htmlEsc(name)}</h1>
          ${(l.photos || []).filter((p) => !String(p).startsWith("data:")).slice(0, 4).map((p, i) =>
            `<img src="${htmlEsc(p)}" alt="${htmlEsc(name)} — fotoğraf ${i + 1}" width="480" height="300"${i === 0 ? ' fetchpriority="high"' : ' loading="lazy"'} style="max-width:100%;border-radius:12px;margin-bottom:8px">`).join("")}
          <p class="price" style="font-size:1.4rem;font-weight:800">${trNum(l.price)} ₺${unit}</p>
          ${facts.length ? `<dl class="key-facts">${facts.map(([k, v]) => `<div><dt>${htmlEsc(k)}</dt><dd>${htmlEsc(v)}</dd></div>`).join("")}</dl>` : ""}
          <div class="detail-card"><h2>Açıklama</h2><p class="desc-text">${htmlEsc(l.desc || listingSummary(l))}</p></div>
          <div class="detail-card"><h2>İlan Bilgileri</h2>
            <table class="spec-table">${specs.map(([k, v]) => `<tr><td>${htmlEsc(k)}</td><td><b>${htmlEsc(v)}</b></td></tr>`).join("")}</table>
            ${(l.features || []).length ? `<p>Öne çıkan özellikler: ${htmlEsc(l.features.join(", "))}.</p>` : ""}
          </div>
          ${(() => { const g = EDATA.partsOf(l); return g.length ? `<div class="detail-card parts-card"><h2>${htmlEsc(CONF.vehicleParts.title)} (satıcı beyanı)</h2>
            <ul class="parts-list">${g.map((x) => `<li><b>${htmlEsc(x.label)}</b> <span>${htmlEsc(x.parts.join(", "))}</span></li>`).join("")}</ul>
            <p class="kf-hint">${htmlEsc(CONF.vehicleParts.note)}</p></div>` : ""; })()}
          ${l.ownerId ? `<p><a href="magaza.html?u=${encodeURIComponent(l.ownerId)}">Satıcının tüm ilanları</a></p>` : ""}
          ${near.items.length ? `<div class="detail-card"><h2>${near.similar ? "Benzer ilanlar" : "Son eklenen ilanlar"}</h2><ul>${near.items.map((x) => `<li><a href="ilan.html?id=${encodeURIComponent(x.id)}">${htmlEsc(titleOf(x))}</a> — ${trNum(x.price)} ₺${priceUnit(x)}, ${htmlEsc([x.district, x.city].filter(Boolean).join(" / "))}</li>`).join("")}</ul></div>` : ""}
        </div>
      </div>`;
  const ld = jsonLdTag(listingJsonLd(l)) + jsonLdTag({
    "@context": "https://schema.org", "@type": "BreadcrumbList",
    itemListElement: crumbs.map((c) => ({ name: c.name, item: SITE + c.path })).concat({ name, item: listingUrl(l) })
      .map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, item: c.item })),
  });
  html = putIn(html, "</head>", ld + "\n</head>");
  return putIn(html, '<main id="detailRoot"></main>', `<main id="detailRoot">${body}</main>`);
}

// Sunucunun bastığı kart: istemci kartıyla aynı 16:10 kutu + küçük görsel. İlk görsel öncelikli, kalanı lazy (görsel arama + ilk boyama).
function ssrCard(l, i) {
  const p = (l.photos || []).find((x) => typeof x === "string" && !x.startsWith("data:"));
  const href = `ilan.html?id=${encodeURIComponent(l.id)}`;
  const name = htmlEsc(titleOf(l));
  return `
          <article class="card">
            ${p ? `<a class="thumb" href="${href}" tabindex="-1" aria-hidden="true" style="display:block"><img src="${htmlEsc(global.EMLAK.thumbOf(p))}" alt="${name}" width="480" height="300"${i === 0 ? ' fetchpriority="high"' : ' loading="lazy"'}></a>` : ""}
            <div class="body">
              <div class="price">${trNum(l.price)} ₺${priceUnit(l)}</div>
              <h3><a href="${href}">${name}</a></h3>
              <div class="meta">${l.featured ? "Vitrin ilanı · " : ""}${htmlEsc(listingSummary(l))}</div>
            </div>
          </article>`;
}

// İlanın içerik yolu: Ana Sayfa › İlanlar › Antalya › Manavgat Satılık Daire › (Satılık Marka). Yalnız DİZİNE AÇIK kategori/bölge
// sayfaları yola girer (aynı ilan kümesini veren eş sayfa noindex'tir; ona iç bağlantı verilmez — bkz. seoRoutes).
function crumbsOf(l) {
  const kindLabel = (SEO_ROTA.KIND_BY_ID[l.kind] || {}).label || l.kindLabel;
  const cat = l.category === "kiralik" ? "Kiralık" : "Satılık";
  const out = [{ name: "Ana Sayfa", path: "/" }, { name: "İlanlar", path: "/ilanlar.html" }];
  const live = seoRoutes().live;
  const push = (name, f) => { const slug = seoSlugOf(f); if (slug && live.has(slug)) out.push({ name: oneLine(name), path: "/" + slug }); };
  if (l.city) push(l.city, { city: l.city });
  push(`${placeName(l) || ""} ${cat} ${kindLabel || ""}`, { city: l.city, district: l.district, category: l.category, kind: l.kind });
  const b = l.segment === "vasita" && EDATA.canonBrand(l.brand);
  if (b) push(`${cat} ${b}`, { category: l.category, brand: b, segment: "vasita" });
  return out;
}

// /ilanlar.html → yayındaki ilanların statik listesi + ItemList JSON-LD. Kategori/bölge sayfası aynı işlevi kendi adı ve sayısıyla çağırır.
function renderListHtml(html, list, opts) {
  opts = opts || {};
  const count = opts.count == null ? list.length : opts.count;
  const top = list.slice(0, 50);
  const cards = top.map(ssrCard).join("");
  const ld = jsonLdTag({
    "@context": "https://schema.org", "@type": "ItemList",
    name: opts.name || "Yayındaki satılık ve kiralık ilanlar — " + CONF.brand.name,
    numberOfItems: count,
    itemListElement: top.map((l, i) => ({
      "@type": "ListItem", position: i + 1, url: listingUrl(l), name: titleOf(l),
    })),
  });
  if (!opts.keepHead) {
    const desc = count
      ? `${count} yayında ilan: satılık ve kiralık konut, iş yeri, arsa ve araç. Filtrele ya da doğal dille ara.`
      : "Satılık ve kiralık taşınmaz ile araç ilanları; filtrele ya da doğal dille ara.";
    html = setHead(html, {
      title: `İlanlar (${count}) — Satılık & Kiralık | ${CONF.brand.name}`,
      desc, url: SITE + "/ilanlar.html", image: OG_DEFAULT,
    });
  }
  html = putIn(html, "</head>", ld + "\n</head>");
  html = putIn(html, '<div class="grid" id="grid"></div>', `<div class="grid" id="grid">${cards}</div>`);
  html = putIn(html, '<span class="count" id="count">—</span>', `<span class="count" id="count">${count} ilan bulundu</span>`);
  return putIn(html, "</main>", (opts.before || "") + popularLinksHtml(opts.context || null, opts.slug || "") + "\n  </main>");
}

// AEO: kurum kimliği ve site araması HER sunucu sayfasına STATİK basılır —
// botlar JS çalıştırmadığı için app.js'in enjekte ettiği şema onlara ulaşmıyordu.
// `data-sld` işaretli olduğundan istemci aynısını tekrar eklemez.
// Kurum şemasının `sameAs` alanı: config.seo.sameAs + config.company.social'daki GEÇERLİ profil adresleri (EMLAK.socialLinks: yalnız https,
// platformun kendi alan adı, profil yolu). İkisi de boşsa alan hiç yazılmaz (şema değişmez).
function siteSameAs() {
  return [...new Set((CONF.seo.sameAs || []).concat(global.EMLAK.socialLinks(CONF.company.social).map((x) => x.url)))];
}
function siteJsonLd() {
  // 81 ilin tamamı kapsamda: şemayı şişirmemek için ülke + en büyük iller.
  const sehirler = Object.keys(CONF.market.cities);
  const oneCikan = ["İstanbul", "Ankara", "İzmir", "Antalya", "Bursa", "Muğla", "Mersin", "Kocaeli"]
    .filter((c) => sehirler.indexOf(c) >= 0);
  return jsonLdTag({
    "@context": "https://schema.org", "@type": "RealEstateAgent",
    "@id": SITE + "/#kurum",
    name: CONF.brand.name, legalName: CONF.company.legalName || CONF.company.title, url: SITE,
    ...(CONF.company.taxNo ? { taxID: CONF.company.taxNo } : {}),
    logo: SITE + CONF.seo.ogImage, image: SITE + CONF.seo.ogImage,
    description: CONF.brand.tagline,
    email: CONF.company.email,
    ...(CONF.company.phone ? { telephone: CONF.company.phone.intl } : {}),
    ...(CONF.company.address ? { address: { "@type": "PostalAddress", streetAddress: CONF.company.address, addressLocality: "Manavgat", addressRegion: "Antalya", addressCountry: "TR" } } : {}),
    areaServed: [{ "@type": "Country", name: "Türkiye" }]
      .concat(oneCikan.map((c) => ({ "@type": "City", name: c }))),
    knowsAbout: [
      "satılık daire", "kiralık daire", "villa", "arsa", "iş yeri", "ikinci el araç",
      "emlak ilanı", "araç ilanı",
    ],
    knowsLanguage: "tr-TR",
    // fiyat aralığı (priceRange) yazılmaz: site ilan platformudur, kendi fiyatı yoktur. sameAs yalnız doluysa yazılır.
    ...(siteSameAs().length ? { sameAs: siteSameAs() } : {}),
  }) + jsonLdTag({
    "@context": "https://schema.org", "@type": "WebSite",
    "@id": SITE + "/#site",
    name: CONF.brand.name, url: SITE, inLanguage: "tr-TR",
    description: CONF.brand.tagline,
    publisher: { "@id": SITE + "/#kurum" },
    potentialAction: {
      "@type": "SearchAction",
      target: { "@type": "EntryPoint", urlTemplate: SITE + "/ilanlar.html?q={search_term_string}" },
      "query-input": "required name=search_term_string",
    },
  });
}

// ── Varlık damgası (SUNUM ANINDA): HTML'deki assets/*.js|css bağlantılarına ?v=<içerik özeti> eklenir ──
// Eskiden build-seo.js damgayı repodaki HTML'lere yazıyordu; tek bir JS/CSS değişikliği TÜM HTML
// dosyalarını değiştiriyor, paralel dallar her seferinde çakışıyordu. Artık repodaki HTML damgasızdır,
// damga burada eklenir. Özet dosya başına önbellekte tutulur; boyut ya da değişiklik zamanı
// değişince yeniden hesaplanır (her istekte dosya okunmaz, yalnız stat çağrılır).
const ASSET_STAMPS = new Map(); // "assets/app.js" → { size, mtimeMs, hash }
function assetStamp(rel) {
  try {
    if (rel.indexOf("..") >= 0) return "";
    const file = safeJoin(ROOT, rel);
    if (!file) return "";
    const st = fs.statSync(file);
    const hit = ASSET_STAMPS.get(rel);
    if (hit && hit.size === st.size && hit.mtimeMs === st.mtimeMs) return hit.hash;
    const hash = crypto.createHash("sha1").update(fs.readFileSync(file)).digest("hex").slice(0, 8);
    ASSET_STAMPS.set(rel, { size: st.size, mtimeMs: st.mtimeMs, hash });
    return hash;
  } catch (e) { return ""; } // dosya yoksa bağlantı damgasız kalır
}
function stampAssets(html) {
  return html.replace(/(src|href)="(\/?assets\/[\w./-]+\.(?:js|css))(?:\?v=[A-Za-z0-9]+)?"/g, (m, attr, rel) => {
    const h = assetStamp(rel.replace(/^\//, ""));
    return attr + '="' + rel + (h ? "?v=" + h : "") + '"';
  });
}

// İnce/boş sayfa dizine girmesin (soft-404 ve ince içerik cezası): sayfa
// kullanıcıya aynı görünür, yalnız arama motorlarına "dizine ekleme, bağlantıları izle" denir.
function noindexHtml(html) {
  if (/<meta name="robots"/i.test(html)) return html.replace(/<meta name="robots"[^>]*>/i, '<meta name="robots" content="noindex, follow">');
  return html.replace("</head>", '<meta name="robots" content="noindex, follow">\n</head>');
}

// Sıkıştırma (bağımlılıksız): tarayıcı br destekliyorsa brotli, yoksa gzip. Vary + zayıf ETag (içerik özetinden) → 304.
// Dinamik metinler (HTML, sitemap, llms*, veri) buradan geçer; statik dosyalar aşağıdaki akış koduna bakar.
function pickEncoding(req) {
  const a = String(req.headers["accept-encoding"] || "");
  return /\bbr\b/.test(a) ? "br" : /\bgzip\b/.test(a) ? "gzip" : "";
}
function encodeBuffer(buf, enc, cb) {
  if (enc === "br") return zlib.brotliCompress(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: buf.length } }, cb);
  return zlib.gzip(buf, cb);
}
// GET /api/listings: pub() eşlemeli yanıt ilan/üye kaydı değişmedikçe bir kez üretilir ve sıkıştırılır (LIST_VER, en çok 60 sn:
// görüntülenme sayacı gibi bellekte değişen alanlar da sonunda yansısın). ETag + 304: tarayıcı değişmediyse gövde indirmez.
let LIST_CACHE = null;
function listCacheEntry() {
  const now = Date.now();
  if (LIST_CACHE && LIST_CACHE.ver === LIST_VER && now - LIST_CACHE.at < 60 * 1000) return LIST_CACHE;
  const body = Buffer.from(JSON.stringify({ listings: LISTINGS.filter((l) => l.status === "active").map(pub) }), "utf8");
  LIST_CACHE = { ver: LIST_VER, at: now, body, etag: 'W/"' + crypto.createHash("sha1").update(body).digest("base64url").slice(0, 22) + '"', enc: {} };
  return LIST_CACHE;
}
function sendListCached(req, res) {
  const c = listCacheEntry();
  const headers = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff", ETag: c.etag, Vary: "Accept-Encoding" };
  if (req.headers["if-none-match"] === c.etag) { delete headers["Content-Type"]; res.writeHead(304, headers); return res.end(); }
  const enc = pickEncoding(req);
  if (!enc) { res.writeHead(200, headers); return res.end(c.body); }
  if (!c.enc[enc]) {                                   // sıkıştırma bir kez, aynı anda gelen istekler aynı sözü bekler
    c.enc[enc] = new Promise((resolve) => encodeBuffer(c.body, enc, (e, out) => resolve(e ? null : out)));
  }
  c.enc[enc].then((out) => {
    if (!out) { res.writeHead(200, headers); return res.end(c.body); }
    headers["Content-Encoding"] = enc;
    res.writeHead(200, headers);
    res.end(out);
  });
}
function sendBody(req, res, headers, body) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body), "utf8");
  const etag = 'W/"' + crypto.createHash("sha1").update(buf).digest("base64url").slice(0, 22) + '"';
  headers = Object.assign({}, headers, { ETag: etag, Vary: "Accept-Encoding" });
  if (req.headers["if-none-match"] === etag) {
    delete headers["Content-Type"];
    res.writeHead(304, headers);
    return res.end();
  }
  const enc = buf.length > 512 ? pickEncoding(req) : "";
  if (!enc) { res.writeHead(200, headers); return res.end(buf); }
  encodeBuffer(buf, enc, (e, out) => {
    if (e) { res.writeHead(200, headers); return res.end(buf); }
    headers["Content-Encoding"] = enc;
    res.writeHead(200, headers);
    res.end(out);
  });
}

// Inter yazı tipi önyüklemesi: ilk boyamada gecikmesin (HTML'de elle yazılmaz; sunum anında eklenir, damga gibi)
const FONT_PRELOAD = ["inter-latin-wght-normal.woff2", "inter-turkce-wght-normal.woff2"]
  .map((f) => `<link rel="preload" href="/assets/fonts/${f}" as="font" type="font/woff2" crossorigin>`).join("\n");

// iPhone / iPad ana ekran simgesi (180 × 180 PNG; kökteki /apple-touch-icon*.png istekleri de aynı dosyayı alır)
const TOUCH_ICON = "assets/img/apple-touch-icon.png";
const TOUCH_ICON_LINK = `<link rel="apple-touch-icon" href="/${TOUCH_ICON}">`;
// Arama motoru sahiplik etiketleri (config.seo.verification; boş değer basılmaz, değer yalnız harf/rakam/-_)
const VERIFY_META = (() => {
  const v = (CONF.seo && CONF.seo.verification) || {};
  const names = { google: "google-site-verification", bing: "msvalidate.01", yandex: "yandex-verification" };
  return Object.keys(names).filter((k) => /^[\w-]{8,128}$/.test(String(v[k] || "")))
    .map((k) => `<meta name="${names[k]}" content="${v[k]}">`).join("\n");
})();
// Ön işlenmiş HTML'i (br/gzip'leyerek) gönderir
function sendHtml(req, res, html) {
  GROWTH.view(req, req.__path);
  if (VERIFY_META && html.indexOf('name="google-site-verification"') < 0 && html.indexOf('name="msvalidate.01"') < 0) html = html.replace("</head>", () => VERIFY_META + "\n</head>");
  if (html.indexOf(SITE + "/#kurum") < 0) html = html.replace("</head>", () => siteJsonLd() + "\n</head>");
  // Paylaşım etiketleri ve iPhone ana ekran simgesi SUNUM ANINDA eklenir (repodaki HTML'e yazılmaz; yazı tipi önyüklemesi gibi)
  if (html.indexOf('property="og:image"') >= 0) {
    if (html.indexOf('property="og:type"') < 0) html = setMeta(html, 'property="og:type"', "website");
    if (html.indexOf('name="twitter:image"') < 0) html = socialImageMeta(html);
  }
  if (html.indexOf('rel="apple-touch-icon"') < 0) html = html.replace("</head>", () => TOUCH_ICON_LINK + "\n</head>");
  if (html.indexOf("assets/erken.js") < 0) html = html.replace(/(<link rel="stylesheet" href="assets\/style\.css)/, '<script src="assets/erken.js"></script>\n  $1');
  html = stampAssets(html);
  if (html.indexOf('rel="preload" href="/assets/fonts/') < 0 && /<link rel="stylesheet" href="assets\/style\.css/.test(html)) {
    html = html.replace(/(<link rel="stylesheet" href="assets\/style\.css)/, FONT_PRELOAD + "\n  $1");
  }
  const headers = {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-cache",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": CSP,
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Frame-Options": "DENY",
  };
  { const rm = /<meta name="robots" content="(noindex[^"]*)"/i.exec(html);   // başlık, sayfadaki etiketle AYNI şeyi söyler (hesap.html: nofollow)
    if (rm) headers["X-Robots-Tag"] = /nofollow/i.test(rm[1]) ? "noindex, nofollow" : "noindex, follow"; }
  if (req.headers["x-forwarded-proto"] === "https") {
    headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains";
  }
  sendBody(req, res, headers, html);
}

// ── SEO rotaları: /manavgat-satilik-villa gibi kategori + lokasyon sayfaları ─
// Bunlar ilanlar.html'i filtreli ve kendine özgü metinle sunar; her biri arama
// motorları için ayrı bir giriş kapısıdır (kategori omurgası).
// Adres ⇄ süzgeç çevirisi seo-rota.js'tedir (saf işlevler; test her il × ilçe × kategori × tür × marka birleşimini dener).
const SEO_ROTA = require("./seo-rota.js").create({ CONF, EDATA });
const { parseSeoSlug, seoSlugOf, placeName } = SEO_ROTA;

const seoMatches = (f) => LISTINGS.filter((l) => l.status === "active" &&
  (!f.city || l.city === f.city) && (!f.district || l.district === f.district) &&
  (!f.category || l.category === f.category) && (!f.kind || l.kind === f.kind) && (!f.brand || EDATA.sameBrand(l.brand, f.brand)) &&
  (!f.segment || (l.segment || "emlak") === f.segment));
const setKeyOf = (list) => list.map((l) => l.id).join(",");

// ── Hangi kategori/bölge sayfası dizine girer? (ince ve yinelenen sayfa kuralı) ──
// Aday biçimler: /il · /ilçe · /kategori-tür · /il-kategori-tür · /ilçe-kategori-tür · /ilçe-kategori · /kategori-marka · /il-kategori-marka.
// KURAL: AYNI İLAN KÜMESİNİ veren adaylardan yalnız EN ÖZEL olan dizine açıktır ve site haritasına girer; ötekiler (ve aday olmayan
// eş kümeli her adres) "noindex, follow" + canonical ile ona işaret eder, sayfa yine açılır. "En özel" = en çok süzgeç taşıyan;
// eşitlikte ilçe > tür > marka > kategori > il taşıyan, o da eşitse adres alfabetik sırada önce gelen. Küme değişince seçim kendiliğinden değişir.
// Sunucunun bastığı iç bağlantılar (içerik yolu, ana sayfa kartları, "ilgili kategoriler") yalnız dizine açık sayfaya gider.
let ROUTE_CACHE = null;
function seoRoutes() {
  const active = LISTINGS.filter((l) => l.status === "active");
  let h = 0;
  for (const l of active) { const id = String(l.id); for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0; }
  const sig = LIST_VER + ":" + active.length + ":" + h;
  if (ROUTE_CACHE && ROUTE_CACHE.sig === sig) return ROUTE_CACHE;
  const all = new Map();   // adres → { slug, f, ids, last, spec, weight }
  const add = (f, l) => {
    const slug = seoSlugOf(f);
    if (!slug) return;
    let e = all.get(slug);
    if (!e) {
      e = { slug, f, ids: [], last: "",
        spec: ["city", "district", "category", "kind", "brand"].filter((k) => f[k]).length,
        weight: (f.district ? 16 : 0) + (f.kind ? 8 : 0) + (f.brand ? 4 : 0) + (f.category ? 2 : 0) + (f.city ? 1 : 0) };
      all.set(slug, e);
    }
    e.ids.push(l.id);
    const d = String(l.updated || l.date || "").slice(0, 10);
    if (d > e.last) e.last = d;
  };
  active.forEach((l) => {
    // Yalnız tablolarda karşılığı olan değerler adres üretir (adres her zaman geri okunabilsin; sayfa aynı kümeyi göstersin)
    const cd = l.city && CONF.market.cities[l.city];
    const city = cd ? l.city : "", district = cd && l.district && cd.districts[l.district] != null ? l.district : "";
    const kd = SEO_ROTA.KIND_BY_ID[l.kind];
    const category = l.category === "satilik" || l.category === "kiralik" ? l.category : "";
    const kind = kd ? { kind: kd.kind, kindLabel: kd.label } : null;
    const brand = (l.segment || "emlak") === "vasita" ? EDATA.canonBrand(l.brand) : "";
    if (city) add({ city }, l);
    if (district) add({ city, district }, l);
    if (category && kind) {
      add(Object.assign({ category }, kind), l);
      if (city) add(Object.assign({ city, category }, kind), l);
      if (district) add(Object.assign({ city, district, category }, kind), l);
    }
    if (district && category) add({ city, district, category }, l);
    if (brand && category) {
      add({ category, brand, segment: "vasita" }, l);
      if (city) add({ city, category, brand, segment: "vasita" }, l);
    }
  });
  const repByKey = new Map();
  for (const e of all.values()) {
    e.key = e.ids.join(",");
    const r = repByKey.get(e.key);
    if (!r || e.spec > r.spec || (e.spec === r.spec && (e.weight > r.weight || (e.weight === r.weight && e.slug < r.slug)))) repByKey.set(e.key, e);
  }
  const list = [...repByKey.values()].sort((a, b) => b.ids.length - a.ids.length || b.spec - a.spec || (a.slug < b.slug ? -1 : 1));
  ROUTE_CACHE = { sig, all, repByKey, list, live: new Map(list.map((e) => [e.slug, e])) };
  return ROUTE_CACHE;
}
// Bir süzgecin dizine açık karşılığı: aynı ilan kümesini veren en özel sayfanın adresi (yoksa "")
function liveSlugOf(f) {
  const R = seoRoutes(), e = R.all.get(seoSlugOf(f));
  const rep = e ? R.repByKey.get(e.key) : null;
  return rep ? rep.slug : "";
}

// ── Sayfanın SAYISAL gerçekleri — başlık, giriş metni, SSS (AEO) ve ItemList AYNI işlevden beslenir ──
// İlanlar GRUPLARA ayrılır (satılık / kiralık × taşınmaz / araç): kiralık ile satılık, araç ile daire aynı ortancaya girmez.
// Bir grupta fiyatı yazılı en az STAT_MIN ilan yoksa o grup için istatistik ve fiyat sorusu YAZILMAZ (tek ilanın "ortancası" istatistik değildir).
// ₺/m² ve ortalama büyüklük yalnız TEK TÜR taşınmaz sayfasında verilir (tarla ile daire aynı ortalamaya girmez).
const STAT_MIN = (CONF.studio && CONF.studio.priceHint && CONF.studio.priceHint.min) || 3;   // sitedeki fiyat önerisiyle aynı alt sınır
const medianOf = (sorted) => {
  const n = sorted.length;
  return n ? (n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2) : 0;
};
const SEG_WORD = { emlak: "taşınmaz", vasita: "araç", diger: "diğer" };
function seoStats(f, list) {
  const place = placeName(f);
  const yer = f.district ? (place !== f.district ? place : `${f.district}, ${f.city}`) : (f.city || "Türkiye geneli");
  const kindTur = f.kindLabel || (f.brand ? "" : f.segment === "vasita" ? "Araç" : "");
  const tur = [f.brand, kindTur].filter(Boolean).join(" ");
  const turL = [f.brand, kindTur.toLocaleLowerCase("tr-TR")].filter(Boolean).join(" ");   // marka adı küçük harfe çevrilmez
  const cat = f.category === "kiralik" ? "Kiralık" : f.category === "satilik" ? "Satılık" : "Satılık & Kiralık";
  const avg = (v) => Math.round(v.reduce((a, c) => a + c, 0) / v.length);
  const groups = [];
  ["emlak", "vasita", "diger"].forEach((seg) => ["satilik", "kiralik"].forEach((c) => {
    const items = list.filter((l) => (l.segment || "emlak") === seg && l.category === c);
    if (!items.length) return;
    const g = { seg, cat: c, n: items.length, label: (c === "kiralik" ? "kiralık " : "satılık ") + SEG_WORD[seg] + (seg === "diger" ? " ilan" : ""),
      unit: c === "kiralik" && seg === "emlak" ? " ₺/ay" : " ₺", stats: null };
    const priced = items.filter((l) => Number.isFinite(l.price) && l.price > 0)
      .sort((a, b) => a.price - b.price || (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0) || String(a.id).localeCompare(String(b.id)));
    if (priced.length >= STAT_MIN) {
      const prices = priced.map((l) => l.price);
      g.stats = { n: prices.length, med: Math.round(medianOf(prices)), min: prices[0], max: prices[prices.length - 1], cheapest: priced[0], perM2: 0, m2Avg: 0 };
      if (seg === "emlak" && f.kind) {
        const sized = priced.filter((l) => l.m2 > 0);
        if (sized.length >= STAT_MIN) {
          g.stats.m2Avg = avg(sized.map((l) => l.m2));
          if (c === "satilik") g.stats.perM2 = avg(sized.map((l) => l.price / l.m2));
        }
      }
    }
    groups.push(g);
  }));
  const cityData = MD && f.city && CONF.market.cities[f.city];
  const bolge = MD && cityData && f.district ? cityData.districts[f.district] : null;
  const dates = list.map((l) => new Date(l.updated || l.date)).filter((d) => !isNaN(d));
  return { count: list.length, groups, single: groups.length === 1 ? groups[0] : null, place, yer, tur, turL, cat, cityData, bolge, list,
    updated: dates.length ? new Date(Math.max(...dates)) : new Date() };
}
// "2 satılık taşınmaz, 1 satılık araç" (birden çok grup varsa sayıların dökümü; toplamı st.count'tur)
const groupBreakdown = (st) => st.groups.map((g) => `${g.n} ${g.label}`).join(", ");

// Sayfaya özgü başlık/açıklama/giriş metni — veriden üretilir, her sayfa özgün
function seoPageTexts(f, list, st) {
  st = st || seoStats(f, list);
  const { yer, tur, turL, cat, cityData, bolge, count, place } = st;
  const catL = cat.toLocaleLowerCase("tr-TR");
  const diger = f.segment === "diger" && !f.kind;
  const h1 = [place, cat, tur ? tur + " İlanları" : (diger ? "Diğer İlanlar" : "İlanlar")].filter(Boolean).join(" ");
  const aranan = [catL, turL || (diger ? "diğer ilan" : "ilan")].join(" ");
  const sentences = [
    (place ? `${yer} bölgesinde` : "Türkiye genelinde") + ` ${aranan} arayanlar için ` +
      (count ? `şu anda <b>${count} ilan</b> yayında.` : "henüz yayında ilan bulunmuyor."),
    st.groups.length > 1 ? `Dağılım: ${htmlEsc(groupBreakdown(st))}.` : "",
  ];
  st.groups.forEach((g) => {
    if (!g.stats) return;
    sentences.push((st.single ? "Bu ilanların" : `${g.stats.n} ${htmlEsc(g.label)} ilanının`) + ` ortanca fiyatı <b>${trNum(g.stats.med)}${g.unit}</b>.`);
    if (g.stats.perM2) sentences.push(`Ortalama birim fiyat <b>${trNum(g.stats.perM2)} ₺/m²</b>.`);
  });
  if (bolge) sentences.push(`${htmlEsc(place)} için piyasa ortalamamız <b>${trNum(bolge)} ₺/m²</b>; tahmini aylık kira ` +
    `<b>${trNum(bolge * CONF.market.rentYieldMonthly)} ₺/m²</b>.`);
  if (cityData) sentences.push(`${f.city} genelinde yıllık reel değer artış eğilimi yaklaşık <b>%${cityData.yieldTrend}</b>.`);
  const g1 = st.single && st.single.stats ? st.single : null;
  const title = `${h1}${count ? " (" + count + ")" : ""} | ${CONF.brand.name}`;
  const desc = [place ? yer : "", catL, turL ? turL + " ilanları" : (diger ? "diğer ilanlar" : "ilanlar")].filter(Boolean).join(" ") +
    (count ? `: ${count} ilan yayında` : "") +
    (g1 ? `, ortanca fiyat ${trNum(g1.stats.med)}${g1.unit}` : "") +
    (g1 && g1.stats.perM2 ? `, ortalama ${trNum(g1.stats.perM2)} ₺/m²` : "") +
    ". Doğal dil arama ve ücretsiz ilan verme ile.";
  return { h1, intro: sentences.filter(Boolean).join(" "), title, desc: clipWords(desc.charAt(0).toLocaleUpperCase("tr-TR") + desc.slice(1), 160) };
}

// ── AEO: llms-full.txt — yapay zekâ motorları için tam metin özet ────────
// Yanıt motorları JS çalıştırmaz ve uzun HTML'i seyreltir; bu düz metin dosya
// sitenin TÜM gerçeklerini (ilanlar, ilçe fiyatları, SSS cevapları) tek yerde,
// alıntılanmaya hazır biçimde verir. Üyenin yazdığı her metin TEK SATIRA indirilir (satır sonuyla sahte başlık eklenemez).
function llmsFullTxt() {
  const active = LISTINGS.filter((l) => l.status === "active");
  const bugun = new Date().toISOString().slice(0, 10);
  const L = [];
  L.push("# " + CONF.brand.name + " — tam site özeti (llms-full.txt)");
  L.push("");
  L.push("> " + CONF.brand.tagline + ". Bu dosya yapay zekâ arama motorları ve asistanlar için hazırlanmıştır;");
  L.push("> içerikteki sayılar sitedeki canlı verinin aynısıdır. Alıntılarken kaynak: " + SITE);
  L.push("> Güncelleme: " + bugun + " · Yayındaki ilan sayısı: " + active.length);
  L.push("");
  L.push("## Site hakkında");
  L.push("");
  L.push("- Ad: " + CONF.brand.name + " (" + SITE + ")");
  L.push("- Ne yapar: satılık ve kiralık taşınmaz (konut, iş yeri, arsa), ve araç ilanlarını yayınlar.");
  L.push("- Ücretsiz araçlar: doğal dil arama; ilan verirken yapay zekâ metinden ve fotoğraflardan ilanı hazırlar.");
  L.push("- Emlak ilanlarında tapudaki taşınmaz numarası zorunludur; emlak ofisleri yetki belgesi numarasını belirtir.");
  L.push("- Bazı ilanlar \"Vitrin\" etiketiyle ana sayfada ve listelerde üst sırada gösterilir. Bu, sitenin kendi sayfalarındaki yerleşimdir; ilanın kalitesi, doğruluğu ya da arama motorlarındaki sırası hakkında bir değerlendirme değildir.");
  L.push("- İlan vermek ÜCRETSİZDİR; emlak ve araç ilanları Ticaret Bakanlığı'nın e-Devlet tabanlı EİDS yetki doğrulaması olumlu sonuçlanınca yayına girer (elle yayına alma yoktur).");
  L.push("- Bireysel ilan verenler için bilgi sayfası: " + SITE + "/ucretsiz-ilan-ver.html (emlak ve araç ilanı verme adımları, hazırlık, yapay zekâ ilan hazırlama yardımı, paylaşma ve QR kod, gizlilik).");
  L.push("- Emlak ofisleri ve galeriler için ayrı bilgi sayfası: " + SITE + "/emlak-ofisleri.html (işletme hesabı, EİDS doğrulama adımları, mağaza sayfası, Vitrin paketleri).");
  L.push("- EİDS rehberleri: " + SITE + "/eids-hata-mesajlari.html (TB ve ERR hata mesajlarının anlamı) · " + SITE + "/tasinmaz-numarasi.html (taşınmaz numarası ve plaka) · " + SITE + "/emlakci-malik-eids-izni.html (emlak ofisi ve malik izni).");
  if (CONF.company.legalName) L.push("- İşletmeci: " + CONF.company.legalName + " (" + CONF.company.taxOffice + " V.D. " + CONF.company.taxNo + " · MERSİS " + CONF.company.mersis + ")");
  L.push("- İletişim: " + (CONF.company.phone ? CONF.company.phone.display + " · " : "") + CONF.company.email);
  if (CONF.company.address) L.push("- Adres: " + CONF.company.address);
  L.push("");
  L.push("## Sık sorulan sorular (cevaplarıyla)");
  L.push("");
  const sss = [
    ["İlan AI nedir?", CONF.brand.name + ", satılık ve kiralık taşınmaz ile araç ilanlarının yayınlandığı bir ilan platformudur; ilan sahibi ile alıcı arasındaki sözleşmenin tarafı değildir."],
    ["İlan vermek ücretli mi?", "Hayır, ücretsizdir. Ücretsiz üyelik açıp ilan formunu doldurmak yeterlidir; yapay zekâ metinden ve fotoğraflardan ilanı hazırlamaya yardım eder. İlanlar, Ticaret Bakanlığı'nın e-Devlet tabanlı EİDS yetki doğrulaması olumlu sonuçlanınca yayına girer."],
    ["Doğal dille arama yapabilir miyim?", "Evet. \"Manavgat'ta 5 milyon altı deniz manzaralı villa\" gibi bir cümle yazdığınızda şehir, ilçe, tür, oda, fiyat, m², bina yaşı ve özellikler ayrıştırılıp filtreye çevrilir."],
    ["İlanlar güncel mi?", "Evet; ilanlar üyeler tarafından girilir, EİDS yetki doğrulamasıyla yayına girer ve fiyat değişiklikleri fiyat geçmişinde tutulur. Bu dosyadaki liste " + bugun + " tarihinde üretilmiştir."],
  ];
  sss.forEach(([q, a2]) => { L.push("### " + q); L.push(""); L.push(a2); L.push(""); });
  if (MD) L.push("## İlçe bazlı konut m² fiyatları (" + CONF.seo.dataDate + ")");
  if (MD) L.push("");
  if (MD) Object.entries(CONF.market.cities).forEach(([city, cd]) => {
    const rows = Object.entries(cd.districts).sort((a2, b2) => b2[1] - a2[1]);
    L.push("### " + city + " (yıllık reel değer eğilimi ~%" + cd.yieldTrend + ")");
    L.push("");
    rows.forEach(([d, v]) => L.push("- " + city + " / " + d + ": " + trNum(v) + " TL/m² · 100 m² tahmini değer " +
      trNum(v * 100) + " TL · tahmini aylık kira " + trNum(Math.round(v * 100 * CONF.market.rentYieldMonthly)) + " TL"));
    L.push("");
  });
  if (active.length) {
    L.push("## Yayındaki ilanlar (" + active.length + " adet, " + bugun + ")");
    L.push("");
    active.slice(0, 300).forEach((l) => {
      L.push("### " + titleOf(l));
      L.push("");
      L.push("- Adres (URL): " + listingUrl(l));
      L.push("- Fiyat: " + trNum(l.price) + " TL" + (priceUnit(l) ? " / ay" : ""));
      L.push("- Konum: " + oneLine([l.district, l.city].filter(Boolean).join(", ") + (l.locality ? " (" + l.locality + ")" : "")));
      L.push("- Özet: " + listingSummary(l));
      if (l.m2 && l.category === "satilik" && (l.segment || "emlak") === "emlak") L.push("- Birim fiyat: " + trNum(Math.round(l.price / l.m2)) + " TL/m²");
      if (l.desc) L.push("- Açıklama: " + oneLine(l.desc).slice(0, 400));
      L.push("- Güncelleme: " + oneLine(String(l.updated || l.date).slice(0, 10)));
      L.push("");
    });
  }
  L.push("## Makine okunur veri");
  L.push("");
  L.push("- İlan akışı (JSON): " + SITE + "/veri/ilanlar.json");
  L.push("- Site haritası: " + SITE + "/sitemap.xml");
  L.push("");
  if (MD) {   // piyasa verisi kapalıyken (config.marketData.enabled=false) böyle bir not da yazılmaz: hiçbir bölge ortalaması verilmiyor
    L.push("Not: Piyasa değerleri bölgesel ortalamadır; bilgi amaçlıdır, yatırım tavsiyesi değildir.");
    L.push("Kesin değerleme için yerinde ekspertiz gerekir.");
  } else {
    L.push("Not: Listelenen fiyatlar ilan sahiplerinin beyan ettiği fiyatlardır; bilgi amaçlıdır.");
  }
  return L.join("\n") + "\n";
}
// llms.txt'in canlı eki: yayındaki ilanlar (başlık tek satır; köşeli ayraç Markdown bağlantısını bozamaz)
function llmsListingLines(active) {
  return active.slice(0, 100).map((l) => `- [${titleOf(l).replace(/\[/g, "(").replace(/\]/g, ")")}](${listingUrl(l)}): ${listingSummary(l)}`).join("\n");
}

// ── AEO: veriden üretilen SSS (yanıt motorları için) ─────────────────────
// Yapay zekâ arama motorları (ChatGPT, Perplexity, Gemini, Copilot) SORUYA
// DOĞRUDAN CEVAP veren, sayı içeren ve kaynağı belli metinleri alıntılar.
// Bu blok hem SAYFADA görünür (ziyaretçi de okur) hem FAQPage JSON-LD olarak
// basılır — ikisi AYNI metindir (uydurma yanıt riski yok, veri canlıdır).
// Fiyat soruları grup başınadır ve yalnız seoStats'ın istatistik verdiği gruplar için yazılır.
function seoFaq(f, list, st) {
  st = st || seoStats(f, list);
  const { yer, turL, cat, cityData, bolge, place, count } = st;
  const catL = cat.toLocaleLowerCase("tr-TR");
  const cap = (s) => s.charAt(0).toLocaleUpperCase("tr-TR") + s.slice(1);
  const where = place ? `${yer} bölgesinde` : "Türkiye genelinde";
  const yerQ = place ? yer + " " : "";
  // Sayfa tek gruba aitse sayfanın kendi adı ("satılık daire"), değilse grubun adı ("satılık taşınmaz") kullanılır
  const subject = (g) => (st.single && f.category && turL ? `${catL} ${turL}` : g.label);
  const qa = [];
  const stated = st.groups.filter((g) => g.stats);
  stated.forEach((g) => {
    const s = g.stats, u = g.unit, ad = subject(g);
    qa.push([
      cap(`${yerQ}${ad} fiyatları ne kadar?`),
      `${where} ${CONF.brand.name}'de yayında olan ${s.n} ${ad} ilanının ortanca fiyatı ` +
      `${trNum(s.med)}${u}. Fiyatlar ${trNum(s.min)}${u} ile ${trNum(s.max)}${u} arasında` +
      (s.perM2 ? `; ortalama birim fiyat ${trNum(s.perM2)} ₺/m²` : "") +
      (s.m2Avg ? `${s.perM2 ? "," : ";"} ortalama büyüklük ${trNum(s.m2Avg)} m²` : "") + ". " +
      `Veriler ${st.updated.toLocaleDateString("tr-TR")} tarihinde güncellendi.`,
    ]);
  });
  if (!stated.length) {
    const aranan = turL ? `${catL} ${turL} ilanı` : `${catL} ilan`;
    qa.push([
      cap(`${yerQ}${aranan} var mı?`),
      count
        ? `Evet. ${where} şu anda ${count} ilan yayında` + (st.groups.length > 1 ? ` (${groupBreakdown(st)})` : "") + ". İlanlar bu sayfada listelenir."
        : `${where} şu anda yayında ${aranan} bulunmuyor. ` +
          `${CONF.brand.name}'de ilan vermek ücretsizdir; yayınlanan ilanlar bu sayfada listelenir.`,
    ]);
  }
  if (bolge) {
    qa.push([
      `${place} bölgesinde konut m² fiyatı ne kadar?`,
      `${place} için piyasa ortalaması ${trNum(bolge)} ₺/m². ` +
      `Bu değere göre 100 m² bir konutun tahmini değeri ${trNum(bolge * 100)} ₺, ` +
      `tahmini aylık kirası ${trNum(Math.round(bolge * 100 * CONF.market.rentYieldMonthly))} ₺'dir.`,
    ]);
    if (f.category !== "kiralik") {
      const kira = bolge * 100 * CONF.market.rentYieldMonthly;
      const yil = Math.round((bolge * 100) / (kira * 12));
      qa.push([
        `${place} bölgesinde ev almak yatırım olarak mantıklı mı?`,
        `${place} bölgesinde 100 m² bir konut için tahmini yıllık kira geliri ${trNum(Math.round(kira * 12))} ₺, ` +
        `brüt kira getirisi yaklaşık %${((kira * 12) / (bolge * 100) * 100).toFixed(1)} ve kendini amorti etme süresi ` +
        `yaklaşık ${yil} yıldır` +
        (cityData ? `. ${f.city} genelinde yıllık reel değer artış eğilimi yaklaşık %${cityData.yieldTrend}` : "") +
        `. Bu tahminler bilgi amaçlıdır, yatırım tavsiyesi değildir.`,
      ]);
    }
  }
  if (st.single && st.single.stats) {
    const g = st.single, c = g.stats.cheapest, ad = subject(g);
    qa.push([
      cap(`${place ? yer + " bölgesindeki" : "Sitedeki"} en düşük fiyatlı ${ad} ilanı hangisi?`),
      `Şu anda en düşük fiyatlı ilan “${titleOf(c)}” — ${trNum(c.price)}${g.unit}` +
      (c.m2 && g.seg === "emlak" ? `, ${trNum(c.m2)} m²` : "") + (c.rooms && g.seg === "emlak" ? `, ${oneLine(c.rooms)}` : "") +
      `. İlan adresi: ${listingUrl(c)}`,
    ]);
  }
  qa.push([
    `${CONF.brand.name}'de ilan vermek ücretli mi?`,
    `Hayır, ${CONF.brand.name}'de ilan vermek ücretsizdir. Ücretsiz üyelik açıp ilan formunu doldurmanız yeterli; ` +
    `yapay zekâ ilan metnini ve fotoğrafları hazırlamanıza yardım eder. ` +
    `Her ilan, Ticaret Bakanlığı'nın e-Devlet tabanlı EİDS yetki doğrulaması olumlu sonuçlanınca yayına girer.`,
  ]);
  // Hangi zorunlu alan sorusu? Sayfa (ya da sayfadaki ilanlar) araçsa plaka, taşınmazsa taşınmaz numarası; ikisi de varsa ikisi de
  const fSeg = f.segment || (f.kind ? EDATA.segmentOf(f.kind) : "");
  const segs = new Set(fSeg ? [fSeg] : st.groups.map((g) => g.seg));
  if (segs.has("vasita")) qa.push([
    `${CONF.brand.name}'de araç ilanında plaka neden isteniyor?`,
    `Ticaret Bakanlığı'nın EİDS yetki sorgusu plakayla yapılır; ilan ancak sorgu olumlu sonuçlanınca yayına girer. ` +
    `Plakanın tamamı yalnızca ilan sahibine ve yöneticiye görünür, yayında maskeli gösterilir.`,
  ]);
  if (segs.has("emlak") || !segs.size) qa.push([
    `${CONF.brand.name}'de taşınmaz numarası neden isteniyor?`,
    `Emlak ilanlarında tapudaki taşınmaz numarası zorunludur: ilanın gerçek bir taşınmaza ait olduğunu göstermeye ` +
    `yardım eder ve sahte ilanı zorlaştırır. Numaranın tamamı yalnızca ilan sahibine ve yöneticiye görünür; ` +
    `yayında yalnızca son 3 hanesi gösterilir.`,
  ]);
  const html = `<div class="container section" style="padding-top:0">
      <div class="detail-card">
        <h2 style="font-size:1.05rem">${htmlEsc(yer)} — sık sorulan sorular</h2>
        ${qa.map(([q, a2]) => `<details class="faq-item" style="margin-top:10px">
          <summary style="font-weight:700;cursor:pointer">${htmlEsc(q)}</summary>
          <p style="margin-top:6px;color:var(--muted)">${htmlEsc(a2)}</p>
        </details>`).join("")}
      </div>
    </div>`;
  const ld = jsonLdTag({
    "@context": "https://schema.org", "@type": "FAQPage",
    mainEntity: qa.map(([q, a2]) => ({
      "@type": "Question", name: q,
      acceptedAnswer: { "@type": "Answer", text: a2 },
    })),
  });
  return { html, ld, qa };
}

// İç bağlantı bloğu: arama motorlarının kategori sayfalarını bulmasını sağlar ve ziyaretçiye hızlı geçiş verir.
// Yalnız DİZİNE AÇIK sayfalar (seoRoutes) listelenir. Sıra sayfaya göredir: aynı ilçe, aynı il, aynı tür/marka, aynı kategori önce;
// eşitlikte ilanı çok olan önce. Bağlam yoksa (ilanlar.html) ilanı en çok olanlar.
function popularLinksHtml(ctx, current) {
  const near = (f) => (!ctx ? 0
    : (ctx.district && f.district === ctx.district && f.city === ctx.city ? 8 : 0) + (ctx.city && f.city === ctx.city ? 4 : 0) +
      (ctx.kind && f.kind === ctx.kind ? 2 : 0) + (ctx.brand && f.brand === ctx.brand ? 2 : 0) + (ctx.category && f.category === ctx.category ? 1 : 0));
  const rows = seoRoutes().list.filter((e) => e.slug !== current).map((e) => [near(e.f), e])
    .sort((a, b) => b[0] - a[0] || b[1].ids.length - a[1].ids.length || (a[1].slug < b[1].slug ? -1 : 1)).slice(0, 24).map((x) => x[1]);
  if (!rows.length) return "";
  const label = (f) => [placeName(f), f.category === "kiralik" ? "Kiralık" : f.category === "satilik" ? "Satılık" : "", f.brand,
    f.brand ? "" : f.kindLabel || (f.segment === "vasita" ? "Araç" : f.segment === "diger" ? "Diğer" : "")].filter(Boolean).join(" ");
  return `<div class="container section" style="padding-top:0">
      <div class="detail-card">
        <h2 style="font-size:1.05rem">${ctx ? "İlgili kategoriler ve bölgeler" : "Popüler kategoriler ve bölgeler"}</h2>
        <div class="tags" style="margin-top:10px">
          ${rows.map((e) => `<a class="chip" href="/${e.slug}">${htmlEsc(label(e.f))}</a>`).join("")}
        </div>
      </div>
    </div>`;
}

// opts.canonical: aynı ilan kümesini veren dizine açık sayfanın adresi (bu sayfa onun eşiyse); canonical ve og:url ona yazılır
function renderSeoPage(html, f, list, opts) {
  opts = opts || {};
  const st = seoStats(f, list);
  const t = seoPageTexts(f, list, st);
  const slug = seoSlugOf(f), url = SITE + "/" + slug;
  const faq = seoFaq(f, list, st);
  html = renderListHtml(html, list, { name: t.h1, count: st.count, keepHead: true, before: faq.html, context: f, slug });       // kartlar + ItemList + SSS + ilgili bağlantılar
  let title = t.title;                                                         // başlık ≤ 60: önce adet parantezi, sonra marka eki düşer
  if (title.length > 60) title = `${t.h1} | ${CONF.brand.name}`;
  if (title.length > 60) title = clipWords(t.h1, 60);
  html = setHead(html, { title, desc: t.desc, url: opts.canonical ? SITE + "/" + opts.canonical : url, image: OG_DEFAULT });
  const crumbs = [{ name: "Ana Sayfa", item: SITE + "/" }, { name: "İlanlar", item: SITE + "/ilanlar.html" }];
  const citySlug = f.city ? seoSlugOf({ city: f.city }) : "";
  if (citySlug && citySlug !== slug && seoRoutes().live.has(citySlug)) crumbs.push({ name: f.city, item: SITE + "/" + citySlug });
  crumbs.push({ name: t.h1, item: url });
  const trail = `<div class="breadcrumb container">${crumbs.slice(0, -1).map((c) => `<a href="${c.item.slice(SITE.length) || "/"}">${htmlEsc(c.name)}</a> › `).join("")}${htmlEsc(t.h1)}</div>`;
  const ld = jsonLdTag({
    "@context": "https://schema.org", "@type": "BreadcrumbList",
    itemListElement: crumbs.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, item: c.item })),
  }) + jsonLdTag({
    // Tazelik + kapsam sinyali: yanıt motorları "güncel mi?" diye bakar.
    "@context": "https://schema.org", "@type": "CollectionPage",
    name: t.h1, url, description: t.desc,
    inLanguage: "tr-TR",
    dateModified: st.updated.toISOString(),
    isPartOf: { "@type": "WebSite", name: CONF.brand.name, url: SITE },
    about: [...new Set([f.city, st.place, t.h1].filter(Boolean))].map((n) => ({ "@type": "Thing", name: n })),
    provider: { "@type": "Organization", name: CONF.brand.name, url: SITE },
  });
  // İstemci aynı filtreleri uygulasın diye (satır içi script CSP'de yasak)
  const meta = `<meta name="ea-filters" content="${htmlEsc(new URLSearchParams(
    Object.fromEntries(Object.entries({ segment: f.segment, category: f.category, kind: f.kind, brand: f.brand, city: f.city, district: f.district })
      .filter(([, v]) => v))).toString())}">`;
  html = putIn(html, "</head>", meta + ld + faq.ld + "\n</head>");
  html = putIn(html, "<main>", "<main>\n    " + trail);
  html = putIn(html, "<h1>İlanlar</h1>", `<h1>${htmlEsc(t.h1)}</h1>`);
  return putIn(html, "<p>Filtrelerle daraltın ya da doğal dille arayın.</p>", `<p>${t.intro}</p>`);
}

// Ana sayfa: keşif vitrinlerini tarayıcıda home.js doldurur (bot'lar JS
// çalıştırmaz) — bu yüzden son ilanlar, kategori/bölge blokları ve istatistik
// şeridi sunucuda basılır; JS yüklenince istemci aynı alanları tazeler.
function renderHomeHtml(html) {
  const active = LISTINGS.filter((l) => l.status === "active");
  const byDate = active.slice().sort((a, b) => new Date(b.date) - new Date(a.date));
  const kinds = global.EMLAK.data.kinds;
  const card = (l) => ssrCard(l, 1);      // ana sayfada öncelik büyük vitrin fotoğrafındadır (aşağıda preload)
  const countOf = (f) => active.filter((l) =>
    (!f.category || l.category === f.category) && (!f.kind || l.kind === f.kind) &&
    (!f.segment || (l.segment || "emlak") === f.segment) && (!f.city || l.city === f.city)).length;

  // Kategori kartları: üç segment de temsil edilir (emlak · vasıta · diğer).
  const CAT_CARDS = [
    ["satilik", "daire"], ["satilik", "villa"], ["satilik", "mustakil"], ["satilik", "yazlik"],
    ["satilik", "dukkan"], ["satilik", "ofis"], ["satilik", "arsa"], ["satilik", "tarla"],
    ["kiralik", "daire"], ["kiralik", "villa"], ["kiralik", "dukkan"], ["kiralik", "ofis"],
    ["satilik", "otomobil"], ["satilik", "suv"], ["satilik", "motosiklet"], ["satilik", "ticari"],
    ["satilik", "ikinciel"], ["satilik", "ismakinesi"], ["satilik", "hayvan"], ["satilik", "hizmet"],
  ];
  // Kartın adresi: o kümenin dizine açık sayfası (aynı ilanları veren en özel sayfa); yoksa kendi kanonik adresi
  const hrefOf = (f) => "/" + (liveSlugOf(f) || seoSlugOf(f));
  const catCards = CAT_CARDS.map(([cat, k]) => {
    const kd = kinds.find((x) => x.kind === k);
    if (!kd) return "";
    const n = countOf({ category: cat, kind: k });
    if (!n) return "";                       // ilanı olmayan kategori listelenmez ("İlan bekleniyor" kartları boş görünüyordu)
    // "Diğer" segmentinde kategori öneki yazılmaz (bkz. sayfa-anasayfa.js pageIndex)
    const label = kd.segment === "diger" ? "" : (cat === "satilik" ? "Satılık " : "Kiralık ");
    return `<a class="cat-card" href="${hrefOf({ category: cat, kind: k })}"><b>${htmlEsc(label + kd.label)}</b>` +
      `<span>${trNum(n)} ilan</span></a>`;
  }).join("");

  const regions = [];
  Object.keys(CONF.market.cities).forEach((city) => {
    Object.keys(CONF.market.cities[city].districts).forEach((d) => {
      regions.push({ city, d, n: active.filter((l) => l.city === city && l.district === d).length,
        perM2: CONF.market.cities[city].districts[d] });
    });
  });
  regions.sort((a, b) => (b.n - a.n) || (b.perM2 - a.perM2));
  // Yalnız ilanı olan bölgeler; ₺/m² ve kira satırı YOK (kaynaksız tahmindi)
  const regionCards = regions.filter((r) => r.n > 0).slice(0, 12).map((r) => `
          <a class="region-card" href="${hrefOf({ city: r.city, district: r.d })}"><b>${htmlEsc(r.d)}</b><small>${htmlEsc(r.city)}</small>
            <div class="rc-count">${trNum(r.n)} ilan</div></a>`).join("");

  const desc = active.length
    ? `${active.length} yayında ilan: satılık ve kiralık daire, villa, iş yeri, arsa ve araç. ` +
      `Doğal dille arayın, ücretsiz ilan verin — ${CONF.brand.name}.`
    : "Satılık ve kiralık taşınmaz ile araç ilanları; doğal dille arayın, ücretsiz ilan verin.";
  html = setHead(html, {
    title: `${CONF.brand.name} — Satılık & Kiralık Emlak ve Araç İlanları`,
    desc, url: SITE + "/", image: OG_DEFAULT,
  });
  const ld = active.length ? jsonLdTag({
    "@context": "https://schema.org", "@type": "ItemList",
    name: "Son eklenen satılık ve kiralık ilanlar — " + CONF.brand.name,
    numberOfItems: Math.min(12, byDate.length),
    itemListElement: byDate.slice(0, 12).map((l, i) => ({
      "@type": "ListItem", position: i + 1, url: listingUrl(l), name: titleOf(l),
    })),
  }) : "";
  // TEK AKIŞ — istemcideki home.js feedOf() ile AYNI sıra: günün önerisi →
  // AI fırsat fiyatı → fiyatı düşenler → en yeni; tekrar yok, en çok 8 kart.
  // Bot görünümü için sunucuda hesaplanır (AI motoru Node'da yüklü).
  const ai = global.EMLAK.ai;
  const valuable = active.filter((l) => (l.segment || "emlak") !== "diger");
  const feed = [];
  const seen = new Set();
  const push = (l) => { if (feed.length < 8 && !seen.has(l.id)) { seen.add(l.id); feed.push(l); } };
  active.filter((l) => l.vitrinHome).sort((a, b) => new Date(b.date) - new Date(a.date)).forEach(push);   // Ana Sayfa Vitrini önce (home.js ile AYNI)
  if (ai && valuable.length) {
    const ranked = ai.rank(valuable.slice());
    push(ranked[Math.floor(Date.now() / 86400000) % ranked.length]);
    valuable.map((l) => ({ l, b: ai.priceBadge(l) })).filter((x) => x.b && x.b.key === "firsat")
      .sort((a, b) => b.b.pct - a.b.pct).forEach((x) => push(x.l));
  }
  active.filter((l) => (l.priceHistory || []).some((h) => h.price > l.price))
    .sort((a, b) => new Date(b.updated || b.date) - new Date(a.updated || a.date)).forEach(push);
  byDate.forEach(push);
  // DİKKAT: kapsayıcının içinde yalnızca iskelet kutuları vardır; kapanış
  // etiketini şaşırmamak için TAM olarak onlar eşleştirilir (tembel [\s\S]*?
  // ilk </div>'i yakalayıp markup'ı bozuyordu).
  html = html.replace(
    /(<div class="home-grid" id="homeFeed">)(?:\s*<div class="home-skeleton"><\/div>)*(\s*<\/div>)/,
    (m, a2, b2) => a2 + feed.map(card).join("") + b2);

  // Büyük vitrin fotoğrafı (home.js renderShow ile AYNI seçim) erkenden istenir: telefonda en büyük görselin gelişini hızlandırır
  const show = active.filter((l) => /^(u|assets\/img)\//.test(String((l.photos || [])[0] || "")))
    .sort((a, b) => (b.vitrinHome ? 1 : 0) - (a.vitrinHome ? 1 : 0) || new Date(b.date) - new Date(a.date))[0];
  const preload = show ? `<link rel="preload" as="image" href="${htmlEsc(show.photos[0])}" fetchpriority="high">\n` : "";
  let out = putIn(html, "</head>", preload + ld + "\n</head>");
  out = putIn(out, '<div class="cat-grid" id="catGrid"></div>', `<div class="cat-grid" id="catGrid">${catCards}</div>`);
  out = putIn(out, '<div class="region-grid" id="regionGrid"></div>', `<div class="region-grid" id="regionGrid">${regionCards}</div>`);
  // Henüz hiç ilan yoksa kategori/bölge bölümü boş kartlarla dolmasın: bütünüyle kalkar
  if (!catCards && !regionCards) out = out.replace(/<!-- LINKS:START -->[\s\S]*?<!-- LINKS:END -->/, "");
  return out;
}

// Site haritası ve iç bağlantılar için: dizine açık kategori/bölge sayfaları (ilanı olan, eş kümelerden en özel olan — bkz. seoRoutes)
function seoRouteList() {
  return seoRoutes().list.slice(0, 2000).map((e) => [e.slug, e.f, e]);
}

// Dinamik sitemap: statik sayfalar + yayındaki ilanlar (SEO için kritik)
function sitemapXml() {
  const base = (CONF.seo.siteUrl || "").replace(/\/$/, "");
  const pages = ["", "/ilanlar.html", "/ihaleler.html", "/ilan-ver.html", "/ucretsiz-ilan-ver.html", "/emlak-ofisleri.html", "/rehber.html", "/eids.html",
    "/eids-hata-mesajlari.html", "/tasinmaz-numarasi.html", "/emlakci-malik-eids-izni.html",
    "/kullanim-kosullari.html", "/kvkk.html", "/cerez-politikasi.html"];
  const esc = (u) => u.replace(/&/g, "&amp;");
  const lastOf = (list) => { const d = list.map((l) => String(l.updated || l.date).slice(0, 10)).sort().pop(); return d ? `<lastmod>${d}</lastmod>` : ""; };   // sayfadaki en yeni ilanın tarihi
  const shopUrls = () => [...new Set(LISTINGS.filter((l) => l.status === "active" && l.ownerId).map((l) => l.ownerId))]
    .filter((uid) => USERS.some((u) => u.uid === uid && !u.banned))          // mağaza sayfası yalnız geçerli üyede dizine açıktır
    .slice(0, 200).map((uid) =>
      `  <url><loc>${esc(base + "/magaza.html?u=" + encodeURIComponent(uid))}</loc>${lastOf(LISTINGS.filter((l) => l.status === "active" && l.ownerId === uid))}<changefreq>weekly</changefreq></url>`);
  const seoUrls = seoRouteList().map(([slug, , e]) =>
    `  <url><loc>${esc(base + "/" + slug)}</loc>${/^\d{4}-\d\d-\d\d$/.test(e.last) ? `<lastmod>${e.last}</lastmod>` : ""}<changefreq>daily</changefreq><priority>0.8</priority></url>`);
  const FREQ = { "": "daily", "/ilanlar.html": "daily", "/ihaleler.html": "daily", "/ilan-ver.html": "monthly", "/ucretsiz-ilan-ver.html": "monthly", "/emlak-ofisleri.html": "monthly", "/rehber.html": "monthly", "/eids.html": "monthly", "/eids-hata-mesajlari.html": "monthly", "/tasinmaz-numarasi.html": "monthly", "/emlakci-malik-eids-izni.html": "monthly" };   // yasal sayfalar: yearly (sık değişmiyor)
  const urls = pages.map((u) => `  <url><loc>${esc(base + (u || "/"))}</loc><changefreq>${FREQ[u] || "yearly"}</changefreq></url>`)
    .concat(seoUrls, shopUrls())
    .concat(LISTINGS.filter((l) => l.status === "active").map((l) => {
      // Görsel site haritası: ilan fotoğrafları görsel aramasında çıkabilsin
      const imgs = (l.photos || []).filter((p) => !String(p).startsWith("data:")).slice(0, 6)
        .map((p) => `<image:image><image:loc>${htmlEsc(photoUrl(p))}</image:loc>` +
          `<image:title>${htmlEsc(titleOf(l))}</image:title></image:image>`).join("");
      const d = String(l.updated || l.date || "").slice(0, 10);
      return `  <url><loc>${htmlEsc(listingUrl(l))}</loc>` +
        (/^\d{4}-\d\d-\d\d$/.test(d) ? `<lastmod>${d}</lastmod>` : "") +
        `<changefreq>weekly</changefreq>${imgs}</url>`;
    }));
  return '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" ' +
    'xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n' +
    urls.join("\n") + "\n</urlset>\n";
}

// Sıkıştırılması anlamlı (metin tabanlı) içerik tipleri
const BR_CACHE = new Map();   // dosya yolu → {etag, buf}
const COMPRESSIBLE = /^(text\/|application\/(javascript|json|manifest\+json|xml)|image\/svg)/;

// Satır içi script yok (script-src 'self'); satır içi style= üretildiği için
// style-src'de 'unsafe-inline' gerekli. img data: → base64 önizlemeler.
const CSP = "default-src 'self'; img-src 'self' data:; script-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; connect-src 'self'";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

// YAYIN İZİN LİSTESİ: kök dizinde yalnız sayfa ve SEO dosyaları (.html .txt
// .xml .ico .webmanifest) ile assets/ klasörü servis edilir. Eskiden her dosya
// açıktı: data/session.key (oturum imza anahtarı — sahte yönetici jetonu
// üretilebiliyordu), .git/, server.js, package.json, node_modules/ indirilebiliyordu.
// Nokta ile başlayan HER yol parçası (.git, .env) reddedilir.
const ROOT_EXT_OK = new Set([".html", ".txt", ".xml", ".ico", ".webmanifest"]);
function isPublicPath(urlPath) {
  const parts = urlPath.split("/").filter(Boolean);
  if (parts.some((x) => x.startsWith(".") || x === "node_modules")) return false;
  if (parts[0] === "assets") return parts.length > 1;
  if (parts.length !== 1) return parts.length === 0;      // "/" → index.html
  const ext = path.extname(parts[0]).toLowerCase();
  return !ext || ROOT_EXT_OK.has(ext);
}

function safeJoin(base, target) {
  // path traversal koruması: çözülen yol, kökün KENDİSİ ya da kök + ayraç ile
  // başlamalı ("/emlak" ile başlayan kardeş dizinler, ör. "/emlak-x", ELENİR)
  const targetPath = path.normalize(path.join(base, target));
  if (targetPath !== base && !targetPath.startsWith(base + path.sep)) return null;
  return targetPath;
}

// Host başlığı doğrulaması: yalnızca bilinen yayın host'larına yönlendirme
// yapılır (istemci kontrollü Host ile açık yönlendirme engellenir).
const HOST_OK = /^(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?$|(^|\.)up\.railway\.app$|(^|\.)github\.io$|^(www\.)?ilanai\.info$/;

// ── EİDS dönüş adresi: GET /eids/callback?yetkiKodu=…&durum=… ──────────────
// Ticaret Bakanlığı EİDS, e-Devlet doğrulamasından sonra kullanıcıyı BURAYA yönlendirir.
// Bakanlığa bildirilen adres olduğu için YOLU DEĞİŞTİRME. Route, SPA/404/SEO yönlendirmesinden ÖNCE yakalanır.
const maskEidsCode = (v) => {
  const s = String(v || "");
  if (s.length <= 4) return "*".repeat(s.length);
  return s.slice(0, 2) + "*".repeat(Math.min(s.length - 4, 12)) + s.slice(-2);
};
// TODO(EİDS): yetkiKodu ile kullanıcı kodunu al (GetKullaniciKodu). Uç adresi ve istek/yanıt biçimi
// Bakanlık dokümanıyla gelecek; adres ve kimlik bilgisi ENV'den okunacak. Başarılı yanıtta kullanıcı kodu,
// oturumdaki üyeye (state ile eşleştirilerek) kaydedilecek. Şimdilik çağrı YAPILMAZ.
function eidsCallbackPage(ok) {
  const title = ok ? "Doğrulama işleminiz alındı" : "Geçersiz istek";
  const text = ok
    ? "e-Devlet doğrulamanız alındı. Hesabınıza dönebilirsiniz; işlem tamamlandığında ilanlarınızda görünür."
    : "Bu adres yalnızca e-Devlet (EİDS) doğrulamasından sonra yönlendirmeyle açılır.";
  return '<!DOCTYPE html>\n<html lang="tr"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">' +
    "<title>" + title + " | " + htmlEsc(CONF.brand.name) + '</title><meta name="robots" content="noindex, nofollow">' +
    '<link rel="stylesheet" href="/assets/style.css"></head><body data-page="eids-callback"><main class="container section" style="max-width:560px;padding-top:60px;text-align:center">' +
    '<h1 style="font-size:1.5rem">' + title + "</h1><p style=\"color:var(--muted);margin:14px 0 24px\">" + text + "</p>" +
    '<a class="btn" href="/hesap.html">Hesabıma dön</a> <a class="btn ghost" href="/">Ana sayfa</a></main></body></html>';
}
function handleEidsCallback(req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { Allow: "GET, HEAD", "Content-Type": "text/plain; charset=utf-8" });
    return res.end("Method Not Allowed");
  }
  const code = req.__query.get("yetkiKodu");
  const durum = String(req.__query.get("durum") || "").replace(/[^\w.-]/g, "").slice(0, 40);   // günlük enjeksiyonuna karşı
  const valid = typeof code === "string" && code.length > 0 && code.length <= 256 && /^[\w.=~+\/-]+$/.test(code);
  console.log("EİDS callback:", JSON.stringify({ gecerli: valid, durum: durum || null, yetkiKodu: code ? maskEidsCode(code) : null, uzunluk: code ? code.length : 0 }));
  if (!valid) {
    const html = eidsCallbackPage(false);
    res.writeHead(400, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": CSP, "X-Frame-Options": "DENY" });
    return res.end(req.method === "HEAD" ? undefined : html);
  }
  // Kimin döndüğü: /api/eids/start'ın koyduğu tek kullanımlık state çerezi (yol Bakanlıkta kayıtlı; URL'ye state eklenemez)
  const done = (kod) => {
    res.writeHead(302, { Location: "/hesabim?eids=" + (kod ? "hata&kod=" + encodeURIComponent(kod) : "ok"), "Cache-Control": "no-store",
      "Set-Cookie": "eids_state=; Path=/eids; Max-Age=0; HttpOnly; SameSite=Lax" });
    res.end();
  };
  const uid = EIDS_STATE.consume(cookieOf(req, "eids_state"));
  const u = uid ? USERS.find((x) => x.uid === uid && !x.banned) : null;
  if (!u) return done("OTURUM");
  if (durum.toLocaleLowerCase("tr-TR") !== "basarili") return done("DURUM");
  const p10 = phone10(u);
  if (!u.phoneVerified || !p10) return done("TELEFON");
  // yetkiKodu 2 dk geçerli → HEMEN sunucudan GetKullaniciKodu; otomatik tekrar yok
  Promise.resolve().then(() => IDENTITY_CLIENT.getKullaniciKodu({ yetkiKodu: code, vergiNo: u.accountKind === "tuzel" ? (u.vergiNo || null) : null, gsmNo: p10 }))
    .then((r) => {
      EIDS.audit({ type: "kimlik", api: "kimlik", ilanNo: null, kullaniciKodu: r.ok ? EIDS.mask(r.kullaniciKodu) : null, httpStatus: r.httpStatus == null ? (r.ok ? 200 : null) : r.httpStatus, err: r.ok ? null : r.code, outcome: r.ok ? "OK" : "HATA", mode: IDENTITY_CLIENT.mode });
      if (!r.ok) {
        if (r.alarm) EIDS.alarm(r.code || "KIMLIK", r.alarm);
        return done(/^[A-Z0-9-]{2,24}$/.test(String(r.code || "")) ? r.code : "GENEL");
      }
      u.eidsKullaniciKodu = r.kullaniciKodu;            // ad/soyad ve T.C. kimlik no SAKLANMAZ
      u.eidsVerifiedAt = new Date().toISOString();
      u.eidsVia = EIDS_LIVE ? "live" : "mock";
      saveUsers(USERS);
      // e-Devlet doğrulamasını bekleyen ilanları için sorgu kendiliğinden açılır
      LISTINGS.filter((l) => l.ownerId === u.uid && l.status !== "active" && !l.adminRemoved && (!l.eidsCheck || l.eidsCheck.state === "KULLANICI_KODU_GEREKLI" || l.eidsCheck.state === "DOGRULAMA_GEREKLI"))
        .slice(0, 20).forEach((l) => { try { requestPublish(l, { silent: true }); } catch (e) { /* tek ilan hatası akışı durdurmaz */ } });
      return done(null);
    })
    .catch(() => done("GENEL"));
}

const ALIAS_HOSTS = new Set(((CONF.seo && CONF.seo.aliasHosts) || []).map((h) => String(h).toLowerCase()));
const ALIAS_TARGET = String((CONF.seo && CONF.seo.siteUrl) || "").replace(/\/+$/, "");
const server = http.createServer((req, res) => {
  try {
    probeIp(req);
    // HTTP → HTTPS (yalnızca proxy açıkça http dediğinde ve host bilinen bir
    // yayın host'uysa; aksi halde yönlendirme yapılmaz, istek normal servis edilir).
    const host = (req.headers.host || "").toLowerCase();
    const xfp = req.headers["x-forwarded-proto"];
    // Tek adres: çıplak alan adı www'ya (EİDS dönüş adresi Bakanlığa www.ilanai.info olarak bildirildi)
    if (host === "ilanai.info" && (req.method === "GET" || req.method === "HEAD")) {
      res.writeHead(301, { Location: "https://www.ilanai.info" + req.url });
      return res.end();
    }
    // Yönlendirme alan adları (config.seo.aliasHosts) ve Railway'in kendi adresi (*.up.railway.app): aynı yol ve sorguyla ana adrese.
    // Railway adresi botlarca taranıyordu (aynı içerik iki adreste = yinelenen içerik); POST'lara dokunulmaz.
    if ((ALIAS_HOSTS.has(host.split(":")[0]) || /\.up\.railway\.app$/.test(host.split(":")[0])) && (req.method === "GET" || req.method === "HEAD")) {
      res.writeHead(301, { Location: ALIAS_TARGET + req.url });
      return res.end();
    }
    // Tarayıcılar ve arama motorları /favicon.ico'yu sorar (sitede yalnız SVG var; eskiden 404 dönüyordu)
    if (req.url.split("?")[0] === "/favicon.ico" && (req.method === "GET" || req.method === "HEAD")) {
      res.writeHead(301, { Location: "/assets/img/favicon.svg", "Cache-Control": "public, max-age=86400" });
      return res.end();
    }
    // Tek ana sayfa adresi: menüdeki "Ana Sayfa" bağlantısı index.html'e gider, kanonik adres "/"dir.
    if (req.url.split("?")[0] === "/index.html" && (req.method === "GET" || req.method === "HEAD")) {
      const q = req.url.indexOf("?"); res.writeHead(301, { Location: "/" + (q >= 0 ? req.url.slice(q) : ""), "Cache-Control": "public, max-age=3600" });
      return res.end();
    }
    if (xfp === "http" && HOST_OK.test(host) && !/^(localhost|127\.|0\.0\.0\.0)/.test(host)) {
      res.writeHead(301, { Location: "https://" + host + req.url });
      return res.end();
    }

    let urlPath = decodeURIComponent(req.url.split("?")[0]);
    if (urlPath.startsWith("/api/")) res.setHeader("X-Robots-Tag", "noindex"); // robots.txt'te açık veri uçları dizine girmesin
    req.__query = new URLSearchParams(req.url.split("?")[1] || "");
    req.__path = urlPath;

    // Kaldırılan sayfalar (kaynaksız piyasa verisine dayanıyorlardı): indekslenmiş adresler 404 olmasın
    const GONE = { "/degerleme.html": "/", "/degerleme": "/", "/asistan.html": "/", "/asistan": "/",
      "/bolge-fiyatlari.html": "/ilanlar.html", "/bolge-fiyatlari": "/ilanlar.html" };
    if (!MD && GONE[urlPath]) { res.writeHead(301, { Location: GONE[urlPath] }); return res.end(); }

    // EİDS dönüş adresi (Bakanlığa bildirildi): SEO/statik/404 yönlendirmesinden ÖNCE
    if (urlPath === "/eids/callback" || urlPath === "/eids/callback/") return handleEidsCallback(req, res);
    if (urlPath === "/eposta-iptal") return handleUnsubscribe(req, res);   // kayıtlı arama e-postasını kapat (imzalı bağlantı)
    if (urlPath === "/hesabim" || urlPath === "/hesabim/") {   // e-Devlet dönüşü buraya yönlenir; sorgu korunur
      const qs = req.url.indexOf("?") >= 0 ? req.url.slice(req.url.indexOf("?")) : "";
      res.writeHead(302, { Location: "/hesap.html" + qs, "Cache-Control": "no-store" }); return res.end();
    }

    // Dinamik sitemap: yayındaki ilanları da içerir (statik dosyayı ezer)
    // AEO: yapay zekâ motorları için ayrıntılı, düz metin site özeti.
    // llms.txt kısa özet; llms-full.txt ise yayındaki TÜM ilanların künyesi,
    // ilçe fiyat tablosu ve sık sorulan soruların CEVAPLARINI içerir.
    if (urlPath === "/llms-full.txt") {
      const txt = llmsFullTxt();
      return sendBody(req, res, {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "public, max-age=900",
        "X-Content-Type-Options": "nosniff",
      }, txt);
    }

    // Makine okunur ilan akışı (AI ajanları ve olası ortaklar için).
    // Yalnız YAYINDAKİ ilanların herkese açık alanları döner.
    if (urlPath === "/veri/ilanlar.json") {
      const active = LISTINGS.filter((l) => l.status === "active");
      const body = JSON.stringify({
        site: CONF.brand.name, url: SITE,
        aciklama: "Yayındaki ilanların herkese açık listesi. Fiyatlar TL, tarihler ISO-8601.",
        guncelleme: new Date().toISOString(),
        lisans: "Kaynak gösterilerek alıntılanabilir.",
        ilanSayisi: active.length,
        ilanlar: active.slice(0, 500).map((l) => ({
          id: l.id, baslik: titleOf(l), url: listingUrl(l),
          segment: l.segment || "emlak", kategori: l.category, tur: l.kindLabel || l.kind,
          fiyat: l.price, paraBirimi: "TRY", periyot: priceUnit(l) ? "AY" : null,   // yalnız kiralık taşınmazda aylık; kiralık araçta dönem sorulmuyor
          sehir: l.city, ilce: l.district, mahalle: l.locality || null,
          m2: l.m2 || null, oda: l.rooms || null, binaYasi: l.age == null ? null : l.age,
          marka: l.brand || null, model: l.model || null, yil: l.year || null, km: l.km || null,
          ozellikler: l.features || [], eklenme: l.date, guncelleme: l.updated || l.date,
          vitrin: !!l.featured,   // site içi "Vitrin" yerleşimi (kalite/doğruluk değerlendirmesi değildir)
          fotograf: (l.photos || []).filter((x) => !String(x).startsWith("data:")).slice(0, 1).map(photoUrl),
        })),
      }, null, 1);
      return sendBody(req, res, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "public, max-age=600",
        "Access-Control-Allow-Origin": "*",
        "X-Content-Type-Options": "nosniff",
      }, body);
    }

    if (urlPath === "/sitemap.xml") {
      const xml = sitemapXml();
      return sendBody(req, res, {
        "Content-Type": "application/xml; charset=utf-8",
        "Cache-Control": "public, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      }, xml);
    }

    // Yüklenen ilan fotoğrafları: /u/<dosya> → DATA_DIR/uploads/<dosya>
    if (urlPath.startsWith("/a/")) {
      const name = path.basename(urlPath);
      const f = path.join(AVATAR_DIR, name);
      if (!/^[\w.-]+$/.test(name) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end("404"); }
      res.writeHead(200, { "Content-Type": MIME[path.extname(name).toLowerCase()] || "application/octet-stream", "Cache-Control": "public, max-age=86400", "X-Content-Type-Options": "nosniff" });
      return fs.createReadStream(f).pipe(res);
    }
    if (urlPath.startsWith("/u/")) {
      const name = urlPath.slice(3);
      if (!/^[\w.-]+$/.test(name) || name.indexOf("..") >= 0) {
        res.writeHead(400); return res.end("Bad request");
      }
      let f = path.join(UPLOAD_DIR, name), fname = name;
      // Küçük görsel (<ad>.t.<uzantı>) yoksa (eski fotoğraflar) özgün fotoğraf verilir: kart bozulmaz.
      if ((!fs.existsSync(f) || !fs.statSync(f).isFile()) && /\.t\.(webp|jpg|png)$/.test(name)) {
        fname = name.replace(/\.t\.(webp|jpg|png)$/, ".$1");
        f = path.join(UPLOAD_DIR, fname);
      }
      if (!fs.existsSync(f) || !fs.statSync(f).isFile()) {
        res.writeHead(404); return res.end("404");
      }
      res.writeHead(200, {
        "Content-Type": MIME[path.extname(fname).toLowerCase()] || "application/octet-stream",
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      });
      return fs.createReadStream(f).pipe(res);
    }

    // iPhone / iPad ana ekran simgesi: cihazlar kökte /apple-touch-icon.png, -precomposed ve -120x120 gibi adları sorar (eskiden 404)
    if (/^\/apple-touch-icon[\w-]*\.png$/.test(urlPath) && (req.method === "GET" || req.method === "HEAD")) {
      const icon = path.join(ROOT, TOUCH_ICON);
      if (fs.existsSync(icon)) {
        res.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "public, max-age=86400", "X-Content-Type-Options": "nosniff" });
        return res.end(req.method === "HEAD" ? undefined : fs.readFileSync(icon));
      }
    }

    // ── SEO rotası mı? (/manavgat-satilik-villa) ─────────────────────────
    const segs = urlPath.replace(/^\/|\/$/g, "");
    if (segs && !segs.includes("/") && !path.extname(segs) && !segs.startsWith("api")) {
      const f = parseSeoSlug(segs);
      if (f) {
        const canon = seoSlugOf(f);
        if (canon && canon !== segs) { // tek kanonik adres: eş anlamlı slug'ı yönlendir
          res.writeHead(301, { Location: "/" + canon });
          return res.end();
        }
        const list = seoMatches(f);
        const page = fs.readFileSync(path.join(ROOT, "ilanlar.html"), "utf8");
        // Aynı ilan kümesini veren daha özel bir sayfa dizine açıksa bu sayfa onun eşidir: noindex + canonical (bkz. seoRoutes)
        const rep = list.length ? seoRoutes().repByKey.get(setKeyOf(list)) : null;
        const twin = rep && rep.slug !== segs ? rep.slug : "";
        const seoHtml = renderSeoPage(page, f, list, { canonical: twin });
        return sendHtml(req, res, list.length && !twin ? seoHtml : noindexHtml(seoHtml));
      }
    }

    // API istekleri
    if (urlPath.startsWith("/api/")) {
      handleApi(req, res, urlPath).catch((e) => {
        sendJson(res, e.message === "too-large" ? 413 : 400,
          { error: e.message === "too-large" ? "İstek çok büyük (fotoğrafları azaltın)." : "Geçersiz istek." });
      });
      return;
    }

    if (urlPath.endsWith("/")) urlPath += "index.html";

    let filePath = isPublicPath(urlPath) ? safeJoin(ROOT, urlPath) : null;
    if (!filePath && !isPublicPath(urlPath)) {
      const nf = path.join(ROOT, "404.html");
      res.writeHead(404, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      if (fs.existsSync(nf)) return res.end(stampAssets(fs.readFileSync(nf, "utf8")));
      return res.end("404 — Sayfa bulunamadı");
    }
    if (!filePath) {
      res.writeHead(400);
      return res.end("Bad request");
    }

    // Uzantısız istekler için .html dene (ör. /ilanlar → ilanlar.html)
    if (!path.extname(filePath) && fs.existsSync(filePath + ".html")) {
      filePath += ".html";
    }

    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      const nf = path.join(ROOT, "404.html");
      res.writeHead(404, { "Content-Type": "text/html; charset=utf-8" });
      if (fs.existsSync(nf)) return res.end(stampAssets(fs.readFileSync(nf, "utf8")));
      return res.end("404 — Sayfa bulunamadı");
    }

    // ── SEO: ilan ve liste sayfaları sunucuda doldurulur (botlar JS çalıştırmaz)
    // sendHtml gövdeyi 200 ile yazar; bulunamayan ilanda aynı gövde 404 / 410 koduyla gider (koşullu istek 304'e düşmesin diye ETag sorgusu atılır)
    const sendStatus = (rq, rs, code) => {
      delete rq.headers["if-none-match"];
      const wh = rs.writeHead;
      rs.writeHead = function (c, h) { return wh.call(this, c === 200 ? code : c, h); };
    };
    const baseName = path.basename(filePath);
    if (baseName === "index.html") {
      return sendHtml(req, res, renderHomeHtml(fs.readFileSync(filePath, "utf8")));
    }
    if (baseName === "ilan.html" || baseName === "ilanlar.html") {
      const active = LISTINGS.filter((x) => x.status === "active");
      let out = fs.readFileSync(filePath, "utf8");
      if (baseName === "ilan.html") {
        const id = String(req.__query.get("id") || "");
        const l = active.find((x) => x.id === id);
        if (l) out = renderListingHtml(out, l);
        else {
          // Yayında olmayan ilan: sayfa gövdesi AYNI kalır (sahip/yönetici önizlemesini istemci jetonla çizer), yalnız durum kodu değişir.
          // Hiç yayınlanmamış ya da bilinmeyen ilan 404; bir kez yayınlanıp (EİDS onayı almış) kalkan ilan 410 (arama motoru dizinden hızlı düşürür).
          const old = id ? LISTINGS.find((x) => x.id === id) : null;
          // Geçici olarak yayından çıkan (yeniden sorgulanan, şikayet incelemesindeki, sahibi askıdaki) ilan `pending` + eski onayıyla durur:
          // kısa süre sonra geri gelebileceği için durum kodu DEĞİŞMEZ (200 + noindex); 410 yalnız kalıcı kaldırılan (`rejected`) ilanda.
          const temp = old && old.status === "pending" && old.eidsVerifiedAt;
          if (id && !temp) sendStatus(req, res, old && old.eidsVerifiedAt ? 410 : 404);
          out = noindexHtml(out);
        }
      } else {
        out = renderListHtml(out, active);
      }
      return sendHtml(req, res, out);
    }

    // Mağaza (satıcı profili) sayfası da botlar için doldurulur
    if (baseName === "magaza.html") {
      const uid = String(req.__query.get("u") || "");
      const u = USERS.find((x) => x.uid === uid && !x.banned);
      let out = fs.readFileSync(filePath, "utf8");
      if (u) {
        const mine = LISTINGS.filter((l) => l.status === "active" && l.ownerId === uid);
        const { name: rawName, type } = shopIdentity(u, mine), name = oneLine(rawName);
        // Satıcı türü yalnız veriden: "Emlak Ofisi" beyanlı taşınmaz ilanı varsa emlak ofisi; galeri hesabı ya da ofis beyanlı yalnız araç ilanı varsa galeri
        const ofisEmlak = mine.some((l) => (l.seller || {}).type === "ofis" && (l.segment || "emlak") === "emlak");
        const galeri = !ofisEmlak && (u.userType === "galeri" || (type === "ofis" && mine.length > 0 && mine.every((l) => l.segment === "vasita")));
        const kindName = ofisEmlak ? "Emlak Ofisi" : galeri ? "Galeri" : "Sahibinden";
        const title = `${name} — ${kindName} · ${mine.length} ilan`;
        const where = [...new Set(mine.map((l) => placeName(l)).filter(Boolean))].slice(0, 3).join(", ");
        const desc = `${name}${where ? " (" + where + ")" : ""}: yayında ${mine.length} ilan. ` + mine.slice(0, 3).map(titleOf).join(", ") + ".";
        const shopUrl = SITE + "/magaza.html?u=" + encodeURIComponent(uid);
        out = setHead(out, { title: title.length <= 60 - CONF.brand.name.length - 3 ? title + " | " + CONF.brand.name : title, desc: clipWords(desc, 160), url: shopUrl, image: OG_DEFAULT });
        const cards = mine.map(ssrCard).join("");
        const cities = [...new Set(mine.map((l) => l.city).filter(Boolean))];
        const ld = jsonLdTag({
          "@context": "https://schema.org",
          "@type": ofisEmlak ? "RealEstateAgent" : galeri ? "AutoDealer" : "Person",
          name, url: shopUrl,
          ...((ofisEmlak || galeri) && cities.length ? { areaServed: cities.map((c) => ({ "@type": "City", name: c })) } : {}),
          ...(mine.length ? { makesOffer: mine.slice(0, 20).map((l) => ({
            "@type": "Offer", price: l.price, priceCurrency: "TRY",
            url: listingUrl(l), itemOffered: { "@type": "Product", name: titleOf(l) },
          })) } : {}),
        });
        out = putIn(out, "</head>", ld + "\n</head>");
        out = putIn(out, '<h1 id="shopName">Mağaza</h1>', `<h1 id="shopName">${htmlEsc(name)}</h1>`);
        // sayfa-magaza.js ile aynı satırlar: sayfa çizilince yükseklik değişmesin
        out = putIn(out, '<div class="admin-stats" id="shopStats"></div>', `<div class="admin-stats" id="shopStats">${[["Yayında İlan", trNum(mine.length)], ["Toplam Görüntülenme", trNum(mine.reduce((a, l) => a + (l.views || 0), 0))],
            ["Şehir", cities.join(", ") || "—"], ["Üyelik", new Date(u.created).getFullYear()]].map(([k, v]) => `<div class="stat-box"><b>${htmlEsc(v)}</b><span>${htmlEsc(k)}</span></div>`).join("")}</div>`);
        out = putIn(out, '<span class="count" id="shopCount"></span>', `<span class="count" id="shopCount">${mine.length} ilan</span>`);
        out = putIn(out, '<div class="grid" id="shopGrid"></div>', `<div class="grid" id="shopGrid">${cards}</div>`);
        if (!mine.length) out = noindexHtml(out);   // ilanı olmayan mağaza ince sayfadır
      } else {
        out = noindexHtml(out);
      }
      return sendHtml(req, res, out);
    }

    // Canlı llms.txt: yayındaki ilanlar da eklenir (AI tarayıcıları için)
    if (baseName === "llms.txt") {
      const active = LISTINGS.filter((x) => x.status === "active");
      let out = fs.readFileSync(filePath, "utf8");
      if (active.length) {
        out += "\n## Yayındaki ilanlar (canlı, " + new Date().toISOString().slice(0, 10) + ")\n\n" + llmsListingLines(active) + "\n";
      }
      return sendBody(req, res, {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "public, max-age=600",
        "X-Content-Type-Options": "nosniff",
      }, out);
    }

    const ext = path.extname(filePath).toLowerCase();
    // Diğer TÜM HTML sayfaları da sendHtml'den geçer: böylece kurum + WebSite
    // şeması (AEO) botlara statik ulaşır ve güvenlik başlıkları tek yerdedir.
    if (ext === ".html") return sendHtml(req, res, fs.readFileSync(filePath, "utf8"));
    const mime = MIME[ext] || "application/octet-stream";
    // ÖNBELLEK TUZAĞI (yayında bir kez düştük): HTML her zaman taze gelirken
    // app.js/style.css 24 saat önbellekte kalıyordu; yeni dağıtımdan sonra
    // ziyaretçi YENİ HTML + ESKİ JS/CSS alıyor ve sayfa bozuk görünüyordu.
    // Kod dosyaları artık HER İSTEKTE doğrulanır (ETag → 304, bedava);
    // görsel/font/medya uzun önbellekte kalmaya devam eder.
    const kodDosyasi = ext === ".js" || ext === ".css" || ext === ".json" || ext === ".txt";
    // stampAssets() (yukarıda, sunum anında) HTML'deki assets/*.js|css'e ?v=<özet> ekler; içerik
    // değişince adres de değişir → damgalı istek bir yıl önbellekte kalabilir (sayfa hızı).
    const damgali = (ext === ".js" || ext === ".css") && urlPath.startsWith("/assets/") && /^[A-Za-z0-9]{4,}$/.test(String(req.__query.get("v") || ""));
    let etag = "";
    try {
      const st = fs.statSync(filePath);
      etag = 'W/"' + st.size.toString(36) + "-" + Math.floor(st.mtimeMs).toString(36) + '"';
    } catch (e) { /* dosya yarışta silinmiş olabilir */ }
    if (etag && req.headers["if-none-match"] === etag) {
      res.writeHead(304, { ETag: etag, "Cache-Control": "no-cache" });
      return res.end();
    }
    const headers = {
      "Content-Type": mime,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": damgali ? "public, max-age=31536000, immutable" : (kodDosyasi ? "no-cache" : "public, max-age=86400"),
      // Satır içi script yok (script-src 'self'); satır içi style= üretildiği
      // için style-src'de 'unsafe-inline' gerekli. img data: → base64 ilan
      // fotoğrafları ve SVG favicon için.
      "Content-Security-Policy": CSP,
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "X-Frame-Options": "DENY",
    };
    if (etag) headers.ETag = etag;
    // Yazı tipi dosyası içeriği değişmez (değişirse ADI değişir): bir yıl önbellek, her sayfada yeniden doğrulama yok
    if (ext === ".woff2") headers["Cache-Control"] = "public, max-age=31536000, immutable";
    // HTTPS üzerinden servis ediliyorsa tarayıcıya kalıcı HTTPS talimatı
    if (xfp === "https") headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains";

    const accept = req.headers["accept-encoding"] || "";
    if (COMPRESSIBLE.test(mime) && etag && /\bbr\b/.test(accept)) {
      // brotli: dosya başına bir kez sıkıştırılır, ETag (boyut+mtime) değişince yenilenir (bellek önbelleği)
      const key = filePath;
      let hit = BR_CACHE.get(key);
      if (!hit || hit.etag !== etag) {
        try { hit = { etag, buf: zlib.brotliCompressSync(fs.readFileSync(filePath), { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }) }; } catch (e) { hit = null; }
        if (hit) { if (BR_CACHE.size > 300) BR_CACHE.clear(); BR_CACHE.set(key, hit); }
      }
      if (hit) {
        headers["Content-Encoding"] = "br";
        headers["Vary"] = "Accept-Encoding";
        res.writeHead(200, headers);
        return res.end(hit.buf);
      }
    }
    if (COMPRESSIBLE.test(mime) && /\bgzip\b/.test(accept)) {
      headers["Content-Encoding"] = "gzip";
      headers["Vary"] = "Accept-Encoding";
      res.writeHead(200, headers);
      return fs.createReadStream(filePath).pipe(zlib.createGzip()).pipe(res);
    }

    res.writeHead(200, headers);
    fs.createReadStream(filePath).pipe(res);
  } catch (e) {
    res.writeHead(500);
    res.end("Sunucu hatası");
  }
});

sweepOrphanPhotos(); // boyut defterini kur + yetim fotoğrafları temizle (ilan dosyası yedekten kurtarıldıysa SİLMEZ)

// TEK SEFERLİK TAŞIMA (18 Ara 2026, işletme isteği): villa ilanı işletme sahibinin diğer ilanlarının bulunduğu hesaba geçer.
// Hedef hesap e-postayla değil, aynı kişinin mevcut ilanı üzerinden bulunur (repoya kişisel veri yazılmaz). Eşitse hiçbir şey yapmaz.
(function moveListingOnce() {
  const l = LISTINGS.find((x) => x.id === "EAMTR2WE9E7AB3");
  const ref = LISTINGS.find((x) => x.id === "EAMW37WSDD82EB");
  const nu = ref && ref.ownerId ? USERS.find((x) => x.uid === ref.ownerId) : null;
  if (!l || !nu || l.ownerId === nu.uid) return;
  EIDS.cancel(l.id);
  delete l.eidsCheck; delete l.eidsLock; delete l.publishUntil; delete l.eidsVerifiedAt; delete l.adminRemoved;
  l.ownerId = nu.uid;
  l.seller = Object.assign({}, l.seller, { name: nu.name || (l.seller && l.seller.name) || "" });
  if (nu.phone) l.phone = nu.phone;
  if (l.status !== "active") l.status = "pending";
  l.updated = new Date().toISOString();
  saveListings(LISTINGS);
  console.log("Tek seferlik taşıma: " + l.id + " ilanı yeni hesaba geçti.");
})();

// Platform süresi uzarsa (config.eids.defaultListingDays) yayındaki ilanların bitişi de uzar: yalnız süresi PLATFORMDAN gelenler
// (publishUntilSource "default"); Bakanlığın verdiği süre ("eids") aşılmaz. Bitiş = doğrulama günü + platform süresi; kısalmaz.
// TEK SEFERLİK DÜZELTME (18 Ara 2026, işletme isteği): Susuz daire ilanında yanlış girilmiş eski fiyat (155.000.000) geçmişten silinir;
// sahte "fiyat düştü %97" rozeti kalkar. Kayıt yoksa ya da temizse hiçbir şey yapmaz.
(function fixPriceTypoOnce() {
  const l = LISTINGS.find((x) => x.id === "EAMW2DHOK7E283");
  if (!l || !Array.isArray(l.priceHistory)) return;
  const kept = l.priceHistory.filter((h) => !(h && Number(h.price) >= 100000000));
  if (kept.length === l.priceHistory.length) return;
  l.priceHistory = kept;
  saveListings(LISTINGS);
  console.log("Tek seferlik düzeltme: " + l.id + " fiyat geçmişindeki hatalı kayıt silindi.");
})();

(function extendPlatformDays() {
  const days = (CONF.eids && CONF.eids.defaultListingDays) || 30;
  let n = 0;
  for (const l of LISTINGS) {
    const c = l.eidsCheck;
    if (!c || c.state !== "ONAYLI" || c.publishUntilSource === "eids" || !l.publishUntil) continue;
    const base = Date.parse(c.checkedAt || l.eidsVerifiedAt || "");
    if (!base) continue;
    const want = new Date(base + days * 86400000).toISOString();
    if (Date.parse(want) > Date.parse(l.publishUntil)) { l.publishUntil = want; c.publishUntil = want; n++; }
  }
  if (n) { saveListings(LISTINGS); console.log("İlan süresi " + days + " güne uzatıldı: " + n + " ilan."); }
})();

// Saatlik işler: hata (ör. disk dolu) süreci DÜŞÜRMEZ; günlüğe yazılır, bir sonraki turda yeniden denenir.
const hourly = (name, fn) => { const run = () => { try { fn(); } catch (e) { console.error(name + " işi hata verdi:", e.code || e.message); } }; run(); setInterval(run, 60 * 60 * 1000).unref(); };
hourly("Vitrin", syncAllVitrin);
hourly("EİDS izin süresi", expireEids);
hourly("İlan süresi", expirePublished);
hourly("Askıdaki üye ilanları", holdOwnerless);
EIDS.resume();   // yeniden başlatmadan önce EIDS_BEKLIYOR'da kalan sorgular sürdürülür
// İş kaydı kaybolmuş bekleyen ilan (EIDS_BEKLIYOR, askıda değil, kuyrukta yok) çıkmazda kalmasın: sorgu yeniden açılır.
try {
  LISTINGS.filter((l) => l.eidsCheck && l.eidsCheck.state === "EIDS_BEKLIYOR" && !l.eidsCheck.hold && !EIDS.hasJob(l.id)).slice(0, 50)
    .forEach((l) => { try { requestPublish(l, { silent: true }); } catch (e) { /* tek ilan akışı durdurmaz */ } });
} catch (e) { console.error("Bekleyen EİDS sorguları yeniden açılamadı."); }
// Kayıtlı arama bildirimi: saatlik + açılıştan kısa süre sonra (yeniden başlatmada kaçan çalışma telafi edilir)
setInterval(() => { try { runSearchAlerts(); } catch (e) { console.error("Arama bildirimi işi hata verdi."); } }, 60 * 60 * 1000).unref();
setTimeout(() => { try { runSearchAlerts(); } catch (e) { console.error("Arama bildirimi işi hata verdi."); } }, 60 * 1000).unref();
// İlan denetimi: açılışta `mod`u olmayan ilanlar (kurallar) ve AI bekleyenler; sonra saatlik (saatlik AI tavanında bekleyenleri alır)
MODCHK.sweep();
setInterval(() => { try { MODCHK.sweep(); } catch (e) { console.error("İlan denetimi işi hata verdi."); } }, 60 * 60 * 1000).unref();
GROWTH.indexnow.start();     // IndexNow: yayın durumu izleme (etkin değilse hiçbir şey yapmaz)
GROWTH.startSummary();       // günlük özet: açılıştan ~1 dk sonra ve saatlik tek satır (GUNLUK-OZET)
server.listen(PORT, () => {
  console.log("İlan AI sunucusu çalışıyor: http://localhost:" + PORT);
});
