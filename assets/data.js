/**
 * İlan AI — ilan veri katmanı
 * Örnek/demo ilan YOKTUR. İki gerçek kaynak vardır:
 *   1) REAL[]  : repoya işlenen gerçek ilanlar (tüm ziyaretçiler görür;
 *                yeni ilan eklemek = bu listeye ekleyip commit'lemek).
 *   2) localStorage (`emlakai.userListings`): ziyaretçinin kendi girdiği
 *                ilanlar (yalnızca o cihazda görünür).
 * Fotoğraflar `assets/img/ilanlar/` altına konur ve `photos` dizisinde
 * göreli yolla listelenir (dış siteden hotlink YAPILMAZ).
 */
(function () {
  "use strict";
  const C = EMLAK.config;

  // ── GERÇEK İLANLAR (repoda yayınlanır) ─────────────────────────────────
  const REAL = [
    {
      id: "EA1001",
      segment: "emlak", category: "satilik", kind: "villa", kindLabel: "Villa",
      title: "Deniz Kenarında Tripleks Villa — Tek Tapu 2 Bağımsız Bölüm",
      city: "Antalya", district: "Manavgat",
      locality: "Karacalar Mah. · Akdeniz 87 Sitesi",
      price: 8800000,
      m2: 240, m2Net: 200, rooms: "3+2", bath: 3, age: 23,
      floor: null, totalFloors: 3, floorPos: null, floorLabel: null,
      heating: "Klima",
      features: ["Havuz", "Otopark", "Güvenlik", "Site İçi"],
      dues: 2000, deed: "Kat Mülkiyetli", swap: true, creditOk: true,
      kitchen: "Açık (Amerikan)",
      seller: { name: "Sahibinden", type: "sahibinden" },
      date: "2026-07-03T10:00:00.000Z",
      views: 5780,   // kaynak ilandaki görüntülenme (taban; site içi görüntülenmeler üzerine eklenir)
      favCount: 50,  // kaynak ilandaki favori sayısı (taban)
      featured: true,
      photos: [], // ör: ["assets/img/ilanlar/ea1001-1.jpg", "assets/img/ilanlar/ea1001-2.jpg"]
      desc: "Manavgat Karacalar Mahallesi'nde, Akdeniz 87 Sitesi içinde, denize yürüme mesafesinde tripleks villa. Tek tapuda 2 bağımsız bölüm: dubleks villa + eklenti giriş kat bağımsız bölüm — ister iki bölümü ayrı ayrı kiraya verin, ister birinde oturup diğerini değerlendirin. İçi komple yenilendi. Site içinde havuz, 24 saat güvenlik ve otomatik kumandalı kapı; kendine ait otopark ve siteye ait plaj mevcut. Brüt 240 m² / net 200 m², 3+2 oda düzeni, 3 banyo, açık (Amerikan) mutfak. Arsa payına düşen alan 262,5 m² (site yüzölçümü 26.777 m²). Tapu durumu kat mülkiyetli; krediye uygundur. Takas: mantıklı gelen arsa ile takas değerlendirilebilir. Aidat 2.000 ₺.",
    },
  ];

  // Türler TEK KAYNAKTAN: config.segments ağacı düzleştirilir.
  // Her tür kendi segmentini ve grubunu taşır (form/filtre optgroup'ları buradan).
  const SEGMENTS = C.segments || [];
  const KINDS = [];
  SEGMENTS.forEach((sg) => (sg.groups || []).forEach((g) => (g.kinds || []).forEach((k) => {
    KINDS.push({ kind: k.kind, label: k.label, segment: sg.segment, group: g.label,
      valuation: k.valuation !== false });
  })));
  const SEG_OF = {};
  KINDS.forEach((k) => { SEG_OF[k.kind] = k.segment; });
  const SEG_IDS = SEGMENTS.map((s) => s.segment);

  // Türe özel ek alanlar: grup "fields" listesi + config.fieldDefs tanımları.
  // İlanda `details` nesnesinde saklanır; başka anahtar KABUL EDİLMEZ.
  const FIELD_DEFS = C.fieldDefs || {};
  const FIELDS_OF = {};
  SEGMENTS.forEach((sg) => (sg.groups || []).forEach((g) => (g.kinds || []).forEach((k) => {
    FIELDS_OF[k.kind] = (k.fields || g.fields || []).filter((key) => FIELD_DEFS[key]);
  })));
  // details doğrulaması — GÜVEN SINIRI: tanımsız anahtar, seçenek dışı değer
  // ve aşırı uzun metin atılır.
  function normalizeDetails(kind, raw) {
    if (!raw || typeof raw !== "object") return undefined;
    const izin = FIELDS_OF[kind] || [];
    const out = {};
    izin.forEach((key) => {
      const def = FIELD_DEFS[key];
      const v = raw[key];
      if (v == null || v === "") return;
      if (def.type === "bool") { if (v === true || v === "true") out[key] = true; return; }
      if (def.type === "number") {
        const n = Number(v);
        if (Number.isFinite(n) && n >= 0 && n <= (def.max || 1e9)) out[key] = n;
        return;
      }
      const sv = String(v).slice(0, def.max || 60);
      if (def.type === "select") { if ((def.options || []).indexOf(sv) >= 0) out[key] = sv; return; }
      if (def.pattern && !new RegExp(def.pattern).test(sv)) return;   // ör. taşınmaz no: yalnız rakam / maske
      out[key] = sv;
    });
    return Object.keys(out).length ? out : undefined;
  }

  // Araçta boya / değişen parça (config.vehicleParts): yalnız tanımlı parça + tanımlı durum kalır; tür uygun değilse hiçbiri.
  const VP = C.vehicleParts || { kinds: [], states: [], parts: [] };
  function normalizeParts(kind, raw) {
    if (!raw || typeof raw !== "object" || VP.kinds.indexOf(kind) < 0) return undefined;
    const out = {};
    VP.parts.forEach((p) => { const v = raw[p.id]; if (typeof v === "string" && VP.states.some((s) => s.id === v)) out[p.id] = v; });
    return Object.keys(out).length ? out : undefined;
  }
  // İlanın beyan edilen parçaları, durumlara göre gruplu (ağırdan hafife): [{id, label, parts: ["Bagaj kapağı", …]}]. Beyan yoksa [].
  function partsOf(l) {
    const p = l && normalizeParts(l.kind, l.parts);
    if (!p) return [];
    return VP.states.slice().reverse().map((s) => ({ id: s.id, label: s.label, parts: VP.parts.filter((x) => p[x.id] === s.id).map((x) => x.label) }))
      .filter((g) => g.parts.length);
  }
  // Tek satırlık özet: "1 değişen · 2 boyalı · 1 lokal boyalı · 9 orijinal"
  function partsSummary(l) {
    return partsOf(l).map((g) => g.parts.length + " " + g.label.toLocaleLowerCase("tr")).join(" · ");
  }

  const cityNames = Object.keys(C.market.cities);
  // ── Araç marka/model listesi (config.vehicles.catalog): alfabetik; türe göre süzülür ──
  const VCAT = C.vehicles.catalog || {}, trSort = (a) => a.sort((x, y) => x.localeCompare(y, "tr", { numeric: true }));
  const vKey = (v) => String(v == null ? "" : v).toLocaleLowerCase("tr-TR").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i").replace(/[^a-z0-9]/g, "");
  const listsOf = (kind) => (kind ? (C.vehicles.catalogOf || {})[kind] || ["auto"] : Object.keys(VCAT)).map((n) => VCAT[n] || {});
  const brandsOf = (kind) => trSort(Array.from(new Set([].concat(...listsOf(kind).map(Object.keys)))));
  const brandNames = brandsOf();
  const BRAND_BY_KEY = new Map(brandNames.map((b) => [vKey(b), b]).concat([["mercedesbenz", "Mercedes"], ["vw", "Volkswagen"], ["tofasfiat", "Tofaş"], ["alfaromeo", "Alfa Romeo"]]));
  // "MERCEDES-BENZ", "Bmw" → listedeki yazım; listede yoksa ""
  const canonBrand = (v) => BRAND_BY_KEY.get(vKey(v)) || "";
  const modelsOf = (brand, kind) => trSort(Array.from(new Set([].concat(...listsOf(kind).map((x) => (x[brand] || "").split(",").map((m) => m.trim()).filter(Boolean))))));
  const sameBrand = (a, b) => vKey(canonBrand(a) || a) === vKey(canonBrand(b) || b);
  // EİDS model adı uzun gelebilir ("Corolla 1.6 Vision"); filtre "Corolla" onu da bulur, "Corolla Cross"u da kapsar
  const modelMatch = (listing, wanted) => { const w = vKey(wanted); return !w || vKey(listing).indexOf(w) === 0; };

  // ── Kullanıcı ilanları (localStorage) ──────────────────────────────────
  // localStorage bir GÜVEN SINIRIDIR: başka bir betik/eklenti tarafından
  // tahrif edilmiş olabilir. Okurken her kayıt normalize edilir; geçersiz
  // tipler güvenli varsayılanlara çekilir (XSS ve TypeError'lara karşı).
  const LS_KEY = "emlakai.userListings";
  // Fotoğraf beyaz listesi: base64 (form önizlemesi), repo içi görsel ya da
  // sunucunun yazdığı yükleme dosyası (`u/<dosya>` → /u/... ile servis edilir).
  const MAXP = (C.upload && C.upload.maxPhotos) || 12;   // fotoğraf adedi tek kaynaktan (eskiden burada 8'e kırpılıyordu)
  const SAFE_PHOTO = /^(data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+|assets\/img\/[\w./-]+|u\/[\w.-]+)$/;
  const str = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");
  // DİKKAT: boş değer 0 SAYILMAZ. `+null === 0` olduğu için eski sürüm
  // belirtilmemiş bina yaşını "Sıfır bina" yapıyor ve değerlemeye sıfır
  // bina katsayısı uyguluyordu.
  const num = (v) => (v === null || v === undefined || v === "" || typeof v === "boolean"
    ? null : (Number.isFinite(+v) ? +v : null));
  function normalizeListing(l) {
    if (!l || typeof l !== "object") return null;
    // Segment üç değerden biridir; bilinmeyen değer türünden çıkarılır,
    // o da yoksa emlak varsayılır.
    const seg = SEG_IDS.indexOf(l.segment) >= 0 ? l.segment : (SEG_OF[l.kind] || "emlak");
    const seller = l.seller && typeof l.seller === "object" ? l.seller : {};
    const phone = l.phone && typeof l.phone === "object" &&
      /^\+90\d{10}$/.test(l.phone.intl) && /^90\d{10}$/.test(l.phone.wa)
      ? { display: str(l.phone.display, 20), intl: l.phone.intl, wa: l.phone.wa } : null;
    return {
      id: String(l.id || "").replace(/[^A-Z0-9]/gi, "").slice(0, 32),
      segment: seg,
      category: l.category === "kiralik" ? "kiralik" : "satilik",
      kind: KINDS.some((k) => k.kind === l.kind) || l.kind === "otomobil" ? l.kind : "daire",
      kindLabel: str(l.kindLabel, 40) || "Daire",
      title: str(l.title, 200), desc: str(l.desc, 4000) || null,
      city: cityNames.includes(l.city) ? l.city : "",
      district: str(l.district, 60),
      price: num(l.price) || 0,
      m2: num(l.m2), rooms: str(l.rooms, 10) || null, bath: num(l.bath),
      age: num(l.age), floor: num(l.floor), totalFloors: num(l.totalFloors),
      floorPos: str(l.floorPos, 10) || null, floorLabel: str(l.floorLabel, 30) || null,
      heating: str(l.heating, 40) || null,
      brand: seg === "vasita" ? canonBrand(l.brand) || str(l.brand, 30) : undefined,
      model: str(l.model, 40) || undefined,
      year: num(l.year), km: num(l.km),
      fuel: str(l.fuel, 20) || undefined, gear: str(l.gear, 20) || undefined,
      features: (Array.isArray(l.features) ? l.features : []).map((f) => str(f, 40)).filter(Boolean).slice(0, 20),
      photos: (Array.isArray(l.photos) ? l.photos : []).filter((p) => typeof p === "string" && SAFE_PHOTO.test(p)).slice(0, MAXP),
      seller: {
        name: str(seller.name, 80) || "Sahibinden", type: seller.type === "ofis" ? "ofis" : "sahibinden",
        // Emlakçı Yetki Belgesi No (Taşınmaz Ticareti Hakkında Yönetmelik): yalnız rakam, beyan
        license: seller.type === "ofis" ? (String(seller.license || "").replace(/\D/g, "").slice(0, 12) || undefined) : undefined,
        avatar: /^a\/[\w.-]+$/.test(seller.avatar || "") ? seller.avatar : undefined,
      },
      phone,
      // EİDS (emlak ofisi): yalnız "doğrulandı + bitiş" taşınır; belge yolu/beyan hiçbir zaman istemciye çıkmaz
      eids: l.eids && l.eids.verified === true && /^\d{4}-\d{2}-\d{2}$/.test(l.eids.expires || "") ? { verified: true, expires: l.eids.expires } : undefined,
      // Satıcı iletişim tercihi (sunucu pub() ekler): telefon açık mı, e-posta paylaşılıyor mu
      contact: l.contact && typeof l.contact === "object"
        ? { phone: l.contact.phone !== false, email: /^[^\s@]{1,64}@[^\s@]+$/.test(l.contact.email || "") ? String(l.contact.email).slice(0, 120) : "" } : undefined,
      // İsteğe bağlı detay alanları (detay sayfası varsa gösterir)
      locality: str(l.locality, 120) || undefined,
      m2Net: num(l.m2Net) || undefined,
      dues: num(l.dues) || undefined,
      deed: str(l.deed, 60) || undefined,
      swap: typeof l.swap === "boolean" ? l.swap : undefined,
      creditOk: typeof l.creditOk === "boolean" ? l.creditOk : undefined,
      kitchen: str(l.kitchen, 60) || undefined,
      // Türe özel alanlar (ada/parsel/imar, kat/ısıtma/aidat, renk/kasa…)
      details: normalizeDetails(KINDS.some((k) => k.kind === l.kind) ? l.kind : "daire", l.details),
      parts: normalizeParts(l.kind, l.parts),          // araçta boya / değişen parça (satıcı beyanı)
      status: ["active", "pending", "rejected"].includes(l.status) ? l.status : undefined,
      // İlan sahibi hesabın kimliği (sunucu atar; istemci gönderemez)
      ownerId: str(l.ownerId, 40) || undefined,
      date: str(l.date, 40) || new Date(0).toISOString(),
      updated: str(l.updated, 40) || undefined,
      // Fiyat geçmişi (sunucu tutar): [{price, date}] — detayda "fiyat düştü"
      priceHistory: (Array.isArray(l.priceHistory) ? l.priceHistory : [])
        .filter((h) => h && Number.isFinite(+h.price))
        .map((h) => ({ price: +h.price, date: str(h.date, 40) })).slice(-10),
      views: num(l.views) || 0, favCount: num(l.favCount) || 0,
      featured: !!l.featured,
      vitrinHome: l.vitrinHome === true, vitrinTop: l.vitrinTop === true,   // Vitrin (sunucu türetir; istemci üretemez)
      // EİDS (sunucudan gelir; istemci üretemez — sunucu ilan oluştururken bu alanları siler)
      eidsVerified: l.eidsVerified === true,
      publishUntil: typeof l.publishUntil === "string" ? l.publishUntil.slice(0, 30) : undefined,
      eidsCheck: l.eidsCheck && typeof l.eidsCheck === "object" ? l.eidsCheck : undefined,
      eidsLock: Array.isArray(l.eidsLock) ? l.eidsLock.filter((x) => typeof x === "string").slice(0, 8) : undefined,
    };
  }
  function userListings() {
    try {
      const raw = JSON.parse(localStorage.getItem(LS_KEY) || "[]");
      return (Array.isArray(raw) ? raw : []).map(normalizeListing).filter((l) => l && l.id)
        .map((l) => { l.user = true; return l; });
    } catch (e) { return []; }
  }
  function saveUserListing(l) {
    const all = userListings();
    l.id = "EU" + Date.now().toString(36).toUpperCase();
    l.date = new Date().toISOString();
    l.views = 0;
    l.user = true;
    all.unshift(l);
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(all));
    } catch (e) {
      return null; // depolama kotası aşıldı (çok/büyük fotoğraf) — çağıran bildirir
    }
    return l;
  }
  function removeUserListing(id) {
    const all = userListings().filter((l) => l.id !== id);
    localStorage.setItem(LS_KEY, JSON.stringify(all));
  }

  // ── Sunucu API'si (Railway'de server.js) ───────────────────────────────
  // Sunucu varsa ilanlar oradan gelir (HERKESE görünür, admin onaylı akış).
  // Statik yayında (GitHub Pages) fetch başarısız olur → REAL + localStorage.
  let remote = null; // sunucudan gelen aktif ilan listesi (null = sunucu yok)
  async function init(waitMs) {
    if (typeof fetch !== "function") return;
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), waitMs || 2500);
      const r = await fetch("api/listings", { signal: ctrl.signal });
      clearTimeout(t);
      if (r.ok) {
        const j = await r.json();
        if (j && Array.isArray(j.listings)) remote = j.listings;
      }
    } catch (e) { /* statik yayın — yerel veriye düş */ }
  }
  // İlan takibi: gönderilen ilanın yayın durumunu sorgular (sunucu varsa).
  async function statusOf(id) {
    try {
      const headers = {};
      const t = auth.token();
      if (t) headers["X-User-Token"] = t;
      const r = await fetch("api/listing?id=" + encodeURIComponent(id), { headers });
      return r.ok ? await r.json() : null;
    } catch (e) { return null; }
  }
  // Yayınlanmamış ilanın önizlemesi: yalnızca ilan sahibi ya da yönetici
  // görebilir (sunucu yetkiyi doğrular; yetkisizse null döner).
  async function previewListing(id, adminToken) {
    try {
      const headers = {};
      const t = auth.token();
      if (t) headers["X-User-Token"] = t;
      if (adminToken) headers["X-Admin-Token"] = adminToken;
      const r = await fetch("api/listing?full=1&id=" + encodeURIComponent(id), { headers });
      if (!r.ok) return null;
      const j = await r.json();
      return j && j.listing ? normalizeListing(j.listing) : null;
    } catch (e) { return null; }
  }

  // Gerçek görüntülenme sayacı (sunucu tarafında IP başına 12 saatte bir sayar)
  async function countView(id) {
    try {
      const r = await fetch("api/view", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      const j = await r.json();
      return j && j.ok ? j.views : null;
    } catch (e) { return null; }
  }
  // İlana mesaj/talep bırakma (yönetim panelinde görünür)
  // Üye oturumu varsa jeton gönderilir: mesaj konuşma olarak hesaba bağlanır
  async function sendMessage(payload) {
    const headers = { "Content-Type": "application/json" };
    if (auth.token()) headers["X-User-Token"] = auth.token();
    const r = await fetch("api/messages", { method: "POST", headers, body: JSON.stringify(payload) });
    return r.json();
  }
  // İlan şikayeti
  async function report(payload) {
    const headers = { "Content-Type": "application/json" };
    if (auth.token()) headers["X-User-Token"] = auth.token();
    const r = await fetch("api/report", { method: "POST", headers, body: JSON.stringify(payload) });
    return r.json();
  }
  // Yükleme anında üretilen küçük görseller: fotoğraf (data:) → küçük görsel (data:). Sayfa belleğinde tutulur, sunucuya
  // `thumbs` dizisi olarak (photos ile aynı sırada; küçük görseli olmayan/kaydedilmiş fotoğraf için null) gider.
  const THUMBS = new Map();
  const thumbsOf = (photos) => (Array.isArray(photos) ? photos : []).map((p) => (typeof p === "string" && THUMBS.get(p)) || null);
  async function submit(l, adminToken) {
    const headers = { "Content-Type": "application/json" };
    if (adminToken) headers["X-Admin-Token"] = adminToken;
    const t = auth.token();
    if (t) headers["X-User-Token"] = t;
    const r = await fetch("api/listings", { method: "POST", headers, body: JSON.stringify(Object.assign({}, l, { thumbs: thumbsOf(l.photos) })) });
    return r.json();
  }

  // ── Üyelik (kayıt / giriş / kendi ilanları) ────────────────────────────
  // Oturum jetonu ve profil localStorage'da tutulur; jeton sunucuda HMAC ile
  // imzalıdır — tahrif edilirse sunucu reddeder (istemci verisi güven sınırı).
  const SESS_KEY = "emlakai.session";
  function readSession() {
    try {
      const j = JSON.parse(localStorage.getItem(SESS_KEY) || "null");
      return j && typeof j.token === "string" && j.user ? j : null;
    } catch (e) { return null; }
  }
  function writeSession(j) {
    if (j) localStorage.setItem(SESS_KEY, JSON.stringify(j));
    else localStorage.removeItem(SESS_KEY);
  }
  async function authApi(pathname, opts) {
    const o = Object.assign({ headers: {} }, opts);
    o.headers = Object.assign({ "Content-Type": "application/json" }, o.headers);
    const t = auth.token();
    if (t) o.headers["X-User-Token"] = t;
    const r = await fetch(pathname, o);
    const j = await r.json().catch(() => ({ error: "Sunucu yanıtı okunamadı." }));
    if (r.status === 401 && auth.token()) { writeSession(null); }
    return j;
  }
  const auth = {
    token: () => (readSession() || {}).token || "",
    user: () => (readSession() || {}).user || null,
    logout: () => writeSession(null),
    async register(payload) {
      const j = await authApi("api/auth/register", { method: "POST", body: JSON.stringify(payload) });
      if (j && j.token) writeSession({ token: j.token, user: j.user });
      return j;
    },
    async login(email, password) {
      const j = await authApi("api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
      if (j && j.token) writeSession({ token: j.token, user: j.user });
      return j;
    },
    // Oturumun sunucuda hâlâ geçerli olduğunu doğrular (askıya alınma/süre dolumu)
    async refresh() {
      if (!auth.token()) return null;
      const j = await authApi("api/auth/me", { method: "GET" });
      if (j && j.user) { writeSession({ token: auth.token(), user: j.user }); auth.unread = j.unread || 0; return j.user; }
      return null;
    },
    async update(payload) {
      const j = await authApi("api/auth/update", { method: "POST", body: JSON.stringify(payload) });
      // Şifre değişince sunucu eski jetonları geçersiz kılar ve bu istemciye YENİ jeton döner
      if (j && j.user) writeSession({ token: j.token || auth.token(), user: j.user });
      return j;
    },
    async avatar(dataUrl) {
      const j = await authApi("api/auth/avatar", { method: "POST", body: JSON.stringify(dataUrl ? { data: dataUrl } : { remove: true }) });
      if (j && j.user) writeSession({ token: auth.token(), user: j.user });
      return j;
    },
    myListings: () => authApi("api/my/listings", { method: "GET" }),
    myMessages: () => authApi("api/my/messages", { method: "GET" }),
    myReply: (mid, text) => authApi("api/my/reply", { method: "POST", body: JSON.stringify({ mid, text }) }),
    myMsgRead: (mid) => authApi("api/my/msgread", { method: "POST", body: JSON.stringify({ mid }) }),
    unread: 0,
    myAction: (id, action, value) => authApi("api/my/action", { method: "POST", body: JSON.stringify({ id, action, value }) }),
    // Kayıtlı aramalar (yeni ilan sayacıyla)
    mySearches: () => authApi("api/my/searches", { method: "GET" }),
    saveSearch: (name, qs) => authApi("api/my/searches", { method: "POST", body: JSON.stringify({ name, qs }) }),
    searchAction: (sid, action) => authApi("api/my/searches", { method: "POST", body: JSON.stringify({ sid, action }) }),
    searchAlert: (sid, on) => authApi("api/my/searches", { method: "POST", body: JSON.stringify({ sid, action: "alert", on: !!on }) }),
    // Şifre sıfırlama (e-posta bağlantısı): yanıt hesabın var olup olmadığını söylemez
    forgot: (email) => authApi("api/auth/forgot", { method: "POST", body: JSON.stringify({ email }) }),
    resetPassword: (token, password) => authApi("api/auth/reset", { method: "POST", body: JSON.stringify({ token, password }) }),
  };
  EMLAK.auth = auth;

  EMLAK.data = {
    init,
    submit,
    statusOf,
    previewListing,
    countView,
    sendMessage,
    report,
    hasServer: () => remote !== null,
    thumbs: { set: (photo, thumb) => THUMBS.set(photo, thumb), of: thumbsOf },
    all: () => {
      const base = remote || REAL;
      const seen = new Set(base.map((l) => l.id));
      return userListings().filter((l) => !seen.has(l.id)).concat(base);
    },
    byId: (id) => EMLAK.data.all().find((l) => l.id === id) || null,
    saveUserListing,
    removeUserListing,
    normalize: normalizeListing,
    cities: cityNames,
    districtsOf: (city) => (C.market.cities[city] ? Object.keys(C.market.cities[city].districts) : []),
    kinds: KINDS.map((k) => ({ kind: k.kind, label: k.label, segment: k.segment, group: k.group, valuation: k.valuation })),
    segments: SEGMENTS.map((s) => ({ segment: s.segment, label: s.label, short: s.short, fields: s.fields })),
    // Bir segmentin türleri (grup grup) — form ve filtre optgroup'ları için
    groupsOf: (segment) => (SEGMENTS.find((s) => s.segment === segment) || { groups: [] }).groups
      .map((g) => ({ label: g.label, kinds: (g.kinds || []).map((k) => ({ kind: k.kind, label: k.label })) })),
    kindsOf: (segment) => KINDS.filter((k) => k.segment === segment),
    segmentOf: (kind) => SEG_OF[kind] || "emlak",
    fieldsOf: (segment) => (SEGMENTS.find((s) => s.segment === segment) || {}).fields || "sade",
    canValue: (kind) => (KINDS.find((k) => k.kind === kind) || { valuation: true }).valuation !== false,
    hasParts: (kind) => VP.kinds.indexOf(kind) >= 0,
    partsOf, partsSummary,
    // Türe özel alan tanımları: [{key, label, type, options, max}]
    fieldsOfKind: (kind) => (FIELDS_OF[kind] || []).map((key) => Object.assign({ key }, FIELD_DEFS[key])),
    // Bu türde ZORUNLU alanlar (ör. emlakta taşınmaz numarası) — istemci ve sunucu aynı kuralı okur
    requiredFields: (kind) => (FIELDS_OF[kind] || []).filter((key) => FIELD_DEFS[key].required)
      .map((key) => Object.assign({ key }, FIELD_DEFS[key])),
    // Taşınmaz numarası: yalnız rakam; geçerli uzunlukta değilse "" döner
    cleanTapuNo: (v) => { const d = String(v == null ? "" : v).replace(/\D/g, ""); const r = FIELD_DEFS.tasinmazNo; return r && d.length >= r.digits[0] && d.length <= r.digits[1] ? d : ""; },
    // Herkese açık gösterim: son 3 hane
    maskTapuNo: (v) => { const d = String(v == null ? "" : v).replace(/\D/g, ""); return d.length >= 5 ? "•".repeat(Math.min(12, d.length - 3)) + d.slice(-3) : ""; },
    fieldLabel: (key) => (FIELD_DEFS[key] || {}).label || key,
    brands: brandNames,
    brandsOf, modelsOf, canonBrand, sameBrand, modelMatch,
  };
})();
