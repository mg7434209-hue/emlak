/**
 * İlan AI — SEO/AEO üretim betiği
 * `assets/config.js` TEK KAYNAK kalır; bu betik oradaki veriden şunları üretir:
 *   - bolge-fiyatlari.html : YALNIZ config.marketData.enabled=true iken (kaynaksız tahmin tablosu olduğu için kapalı)
 *   - sitemap.xml          : statik sayfalar + repodaki gerçek ilanlar (data.js REAL)
 *   - robots.txt           : klasik + AI tarayıcı (GPTBot, ClaudeBot…) izinleri
 *   - llms.txt             : LLM'ler için site özeti (AEO)
 * Kaynak değişince `npm run build` çalıştırıp çıktıyı da commit'le.
 */
const fs = require("fs");
const path = require("path");

// Tarayıcı globali taklidi ile config + data yükle
global.window = global;
global.localStorage = { getItem: () => null, setItem: () => {} };
new Function(fs.readFileSync(path.join(__dirname, "assets/config.js"), "utf8"))();
new Function(fs.readFileSync(path.join(__dirname, "assets/data.js"), "utf8"))();

const C = EMLAK.config;
const URL0 = C.seo.siteUrl.replace(/\/$/, "");
const fmt = (n) => new Intl.NumberFormat("tr-TR").format(Math.round(n));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// ── Ortak sayfa iskeleti (nav "Bölge Fiyatları" aktif) ────────────────────
function chrome(body, { title, desc, canonical, jsonld }) {
  const ldTags = (jsonld || []).map((o) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`).join("\n  ");
  return `<!DOCTYPE html>
<!-- BU DOSYA build-seo.js TARAFINDAN ÜRETİLİR — elle düzenleme; assets/config.js'i değiştirip \`npm run build\` çalıştır. -->
<html lang="tr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(desc)}">
  <link rel="canonical" href="${canonical}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="${esc(C.brand.name)}">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(desc)}">
  <meta property="og:url" content="${canonical}">
  <meta property="og:image" content="${URL0 + C.seo.ogImage}">
  <meta property="og:locale" content="${C.seo.locale}">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="stylesheet" href="assets/style.css">
  <link rel="icon" type="image/svg+xml" href="assets/img/favicon.svg">
  ${ldTags}
</head>
<body data-page="bolge-fiyatlari">
  <header class="site-header">
    <div class="container header-in">
      <a class="logo" href="index.html"><span class="logo-mark" aria-hidden="true"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10.5V20h13v-9.5"/></svg></span>İlan<span class="ai">AI</span></a>
      <nav class="main-nav" id="mainNav">
        <a href="index.html">Ana Sayfa</a>
        <a href="ilanlar.html">İlanlar</a>
        <a href="ihaleler.html">İhale</a>
        <a href="favoriler.html" style="position:relative">Favoriler<span class="fav-count" id="favCount">0</span></a>
        <a href="ilan-ver.html" class="cta">+ İlan Ver</a>
      </nav>
      <button class="icon-btn" id="themeToggle" title="Tema değiştir" aria-label="Tema değiştir"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.500A8 8 0 0 1 9.500 4 8.500 8.500 0 1 0 20 14.500z"/></svg></button>
      <button class="icon-btn menu-toggle" id="menuToggle" title="Menü" aria-label="Menü"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>
    </div>
  </header>
  <main>${body}</main>
  <footer class="site-footer">
    <div class="container">
      <div class="footer-links">
        <a href="ucretsiz-ilan-ver.html">Ücretsiz ilan ver</a>
        <a href="emlak-ofisleri.html">Emlak ofisleri ve galeriler</a>
        <a href="rehber.html">Rehber</a>
        <a data-c-tel href="#" hidden>—</a>
        <a data-c-mail href="#">—</a>
      </div>
      <div class="footer-legal"><a href="kvkk.html">KVKK Aydınlatma Metni</a><a href="kullanim-kosullari.html">Kullanım Koşulları</a><a href="cerez-politikasi.html">Çerez ve Cihaz Depolama</a></div>
      <div class="copyright">© 2026 ${esc(C.brand.name)} — İlan bilgileri ilan sahibinin beyanıdır; yapay zekâ yalnızca ilan metnini ve fotoğrafları hazırlamaya yardım eder.</div>
    </div>
  </footer>
  <script src="assets/config.js"></script>
  <script src="assets/data.js"></script>
  <script src="assets/ai.js"></script>
  <script src="assets/app.js"></script>
</body>
</html>
`;
}

// ── 1) bolge-fiyatlari.html ───────────────────────────────────────────────
const cities = C.market.cities;
const allRows = [];
Object.entries(cities).forEach(([city, cd]) =>
  Object.entries(cd.districts).forEach(([d, p]) => allRows.push({ city, district: d, perM2: p, trend: cd.yieldTrend })));
allRows.sort((a, b) => b.perM2 - a.perM2);
const top = allRows[0], bottom = allRows[allRows.length - 1];
const avgAll = allRows.reduce((s, r) => s + r.perM2, 0) / allRows.length;

let body = `
    <div class="container page-head prose">
      <h1>Türkiye Bölge Bazlı Konut m² Fiyatları (${C.seo.dataDate})</h1>
      <p>${esc(C.brand.name)} piyasa verisine göre, takip edilen ${allRows.length} ilçede ortalama satılık konut
      fiyatı <b>${fmt(avgAll)} ₺/m²</b> düzeyindedir. En yüksek birim fiyat <b>${esc(top.city)} ${esc(top.district)}</b>
      ilçesinde (<b>${fmt(top.perM2)} ₺/m²</b>), en erişilebilir birim fiyat ise <b>${esc(bottom.city)} ${esc(bottom.district)}</b>
      ilçesindedir (<b>${fmt(bottom.perM2)} ₺/m²</b>). Aylık kira değerleri, satış değerinin yaklaşık
      %${(C.market.rentYieldMonthly * 100).toFixed(2)}'i olarak hesaplanır. Bu sayfadaki değerler
      <a href="degerleme.html">AI Değerleme</a> aracının da temel aldığı piyasa ortalamalarıdır.</p>
    </div>
    <div class="container section" style="padding-top:10px">`;

// 81 il tek sayfada: en üste il indeksi (hem okur hem arama motoru için iç bağlantı)
const anchor = (city) => esc(city.toLocaleLowerCase("tr-TR").replace(/[^a-zçğıöşü]/g, ""));
body += `
      <div class="detail-card" style="margin-bottom:18px">
        <h2 style="font-size:1.05rem">İllere göre git (${Object.keys(cities).length} il)</h2>
        <div class="tags" style="margin-top:10px">
          ${Object.keys(cities).map((c) => `<a class="chip" href="#${anchor(c)}">${esc(c)}</a>`).join("")}
        </div>
      </div>`;

for (const [city, cd] of Object.entries(cities)) {
  const rows = Object.entries(cd.districts).sort((a, b) => b[1] - a[1]);
  const cityAvg = rows.reduce((s, r) => s + r[1], 0) / rows.length;
  body += `
      <div class="prose">
        <h2 id="${anchor(city)}">${esc(city)} Konut Fiyatları</h2>
        <p>${esc(city)} genelinde takip edilen ${rows.length} ilçenin ortalama satılık konut fiyatı
        <b>${fmt(cityAvg)} ₺/m²</b>; yıllık reel değer artış eğilimi yaklaşık <b>%${cd.yieldTrend}</b>'dir.
        En pahalı ilçe <b>${esc(rows[0][0])}</b> (${fmt(rows[0][1])} ₺/m²), en uygun ilçe
        <b>${esc(rows[rows.length - 1][0])}</b> (${fmt(rows[rows.length - 1][1])} ₺/m²).</p>
      </div>
      <div class="table-wrap">
        <table class="price-table">
          <thead><tr><th>İlçe</th><th>Satılık ₺/m²</th><th>100 m² Daire (tahmini)</th><th>Kira ₺/m²/ay (tahmini)</th><th>Yıllık Eğilim</th><th></th></tr></thead>
          <tbody>${rows.map(([d, p]) => `
            <tr><td><b>${esc(d)}</b></td><td><b>${fmt(p)} ₺</b></td><td>${fmt(p * 100)} ₺</td><td>${fmt(p * C.market.rentYieldMonthly)} ₺</td><td>+%${cd.yieldTrend}</td>
            <td><a href="ilanlar.html?city=${encodeURIComponent(city)}&district=${encodeURIComponent(d)}">İlanları gör →</a></td></tr>`).join("")}
          </tbody>
        </table>
      </div>`;
}

body += `
      <div class="prose">
        <h2>Bu veriler nasıl hesaplanıyor?</h2>
        <p>Tablolardaki değerler ${C.seo.dataDate} dönemi bölgesel piyasa ortalamalarıdır ve ${esc(C.brand.name)}
        yapay zekâ değerleme motorunun temel katsayılarını oluşturur. Nihai konut değeri; gayrimenkul türü, bina
        yaşı, kat konumu, oda düzeni ve özelliklere (deniz manzarası, havuz, otopark vb.) göre bu taban değerin
        üzerine katsayılarla hesaplanır. Kendi gayrimenkulünüz için <a href="degerleme.html">ücretsiz AI değerleme</a>
        yapabilir ya da <a href="asistan.html">EVA asistanına</a> doğal dille sorabilirsiniz.</p>
      </div>
    </div>`;

const datasetLd = {
  "@context": "https://schema.org", "@type": "Dataset",
  name: `Türkiye bölge bazlı konut m² fiyatları (${C.seo.dataDate})`,
  description: `${Object.keys(cities).length} il, ${allRows.length} ilçe için ortalama satılık konut ₺/m² fiyatları ve kira tahminleri. ${C.brand.name} AI değerleme motorunun temel verisi.`,
  url: URL0 + "/bolge-fiyatlari.html",
  creator: { "@type": "Organization", name: C.brand.name, url: URL0 },
  temporalCoverage: C.seo.dataDate, inLanguage: "tr", license: URL0 + "/",
  variableMeasured: ["Satılık konut fiyatı (TRY/m²)", "Tahmini aylık kira (TRY/m²)", "Yıllık değer artış eğilimi (%)"],
};
const bcLd = {
  "@context": "https://schema.org", "@type": "BreadcrumbList",
  itemListElement: [
    { "@type": "ListItem", position: 1, name: "Ana Sayfa", item: URL0 + "/" },
    { "@type": "ListItem", position: 2, name: "Bölge Fiyatları", item: URL0 + "/bolge-fiyatlari.html" },
  ],
};

const MD = !!(C.marketData && C.marketData.enabled);
if (!MD) { try { fs.unlinkSync(path.join(__dirname, "bolge-fiyatlari.html")); } catch (e) { /* zaten yok */ } }
else fs.writeFileSync(path.join(__dirname, "bolge-fiyatlari.html"), chrome(body, {
  title: `Bölge Bazlı Konut m² Fiyatları ${C.seo.dataDate} — İstanbul, Ankara, İzmir, Antalya, Bursa | ${C.brand.name}`,
  desc: `${allRows.length} ilçe için güncel ortalama satılık konut ₺/m² fiyatları, 100 m² daire maliyeti ve kira tahminleri. En pahalı: ${top.city} ${top.district} (${fmt(top.perM2)} ₺/m²).`,
  canonical: URL0 + "/bolge-fiyatlari.html",
  jsonld: [datasetLd, bcLd],
}));

// ── 1b) Statik sayfaların canonical / OG adreslerini config'e göre yaz ────
// Kaynak sayfalar elle yazılır ama URL'ler TEK KAYNAKTAN gelir: alan adı
// değişince yalnızca config.seo.siteUrl güncellenip `npm run build` çalıştırılır.
const OG_ABS = URL0 + C.seo.ogImage;

// ── Sürüm damgası REPOYA YAZILMAZ ─────────────────────────────────────────
// `?v=<özet>` damgasını artık server.js `stampAssets()` SUNUM ANINDA ekler. Eskiden bu betik damgayı
// HTML dosyalarına yazıyordu: tek bir JS/CSS değişikliği bütün HTML'leri değiştiriyor ve paralel dallar
// her seferinde çakışıyordu. Burada yalnız TEMİZLİK yapılır: elle ya da eski bir build'den kalmış
// damga varsa silinir; repodaki HTML her zaman yalın `assets/x.js` adresini taşır.
const stripStamps = (html) => html.replace(/((?:src|href)="assets\/[\w./-]+\.(?:js|css))\?v=[A-Za-z0-9]+"/g, '$1"');

// ── Şirket künyesi: footer + hukuki sayfalardaki işaretli alanlar config.company'den DOLDURULUR ──
const CO = C.company;
const coEsc = (v) => String(v == null ? "" : v).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const coMail = () => `<a href="mailto:${coEsc(CO.email)}">${coEsc(CO.email)}</a>`;
const coTel = () => CO.phone ? `<a href="tel:${coEsc(CO.phone.intl)}">${coEsc(CO.phone.display)}</a>` : "";
// Alt bilgi yalnız künye BAĞLANTISI taşır (işletme kararı 18 Ara 2026: emlak sitesinde işletmecinin enerji unvanı öne çıkmasın);
// tam künye (unvan, adres, vergi, MERSİS, KEP) kullanim-kosullari.html#kunye ve KVKK/çerez sayfalarında durur — yasal zorunluluk.
const coFooter = () => '<!-- COMPANY:START -->\n      <div class="footer-company"><a href="kullanim-kosullari.html#kunye">İşletmeci bilgileri (künye)</a></div>\n      <!-- COMPANY:END -->';
const coIdBlock = () => "<b>Adres:</b> " + coEsc(CO.address) + "<br>\n        <b>Vergi Dairesi / No:</b> " + coEsc(CO.taxOffice) + " V.D. " + coEsc(CO.taxNo) +
  "<br>\n        <b>MERSİS No:</b> " + coEsc(CO.mersis) + (CO.kep ? "<br>\n        <b>KEP:</b> " + coEsc(CO.kep) : "") + "<br>\n        <b>E-posta:</b> " + coMail() + (CO.phone ? " · <b>Telefon:</b> " + coTel() : "");
const hydrateCompany = (html) => {
  // footer künye satırı (işaretli blok varsa yenilenir, yoksa copyright'ın önüne eklenir)
  if (/<!-- COMPANY:START -->/.test(html)) html = html.replace(/<!-- COMPANY:START -->[\s\S]*?<!-- COMPANY:END -->/, () => coFooter());
  else html = html.replace(/<div class="copyright">/, () => coFooter() + '\n      <div class="copyright">');
  // telif satırı: işletmeci tüzel kişi
  html = html.replace(/<div class="copyright">© (\d{4}) (?:[^<·]*? · )?(İlan AI)/, (m, y, b) => `<div class="copyright">© ${y} ${b}`);
  // hukuki sayfalardaki yer tutucular
  html = html.replace(/(<span data-c-legal>)[^<]*(<\/span>)/g, (m, a, z) => a + coEsc(CO.legalName) + z)
    .replace(/(<span data-c-idblock>)[\s\S]*?(<\/span><!--\/idblock-->)/g, (m, a, z) => a + coIdBlock() + z);
  return html;
};

// Paylaşım etiketleri (Open Graph + Twitter kartı): dizine açık sayfalarda eksikse başlık/açıklamadan türetilip eklenir;
// tür (og:type), site adı, dil, görsel ve twitter:card her sayfada AYNI kalıptadır.
const SOCIAL_PAGES = ["index.html", "ilanlar.html", "ihaleler.html", "ilan-ver.html", "ucretsiz-ilan-ver.html", "emlak-ofisleri.html", "rehber.html", "eids.html",
  "eids-hata-mesajlari.html", "tasinmaz-numarasi.html", "emlakci-malik-eids-izni.html",
  "kullanim-kosullari.html", "kvkk.html", "cerez-politikasi.html", "ilan.html", "magaza.html"];
const hydrateSocial = (html, f, pageUrl) => {
  if (!SOCIAL_PAGES.includes(f)) return html;
  const g = (re) => { const m = html.match(re); return m ? m[1] : ""; };
  const title = g(/<title>([^<]*)<\/title>/), desc = g(/<meta name="description" content="([^"]*)"/);
  if (!title || !desc) return html;
  if (!/<meta property="og:title"/.test(html)) {
    const og = [
      ["og:type", "website"], ["og:site_name", C.brand.name], ["og:title", title], ["og:description", desc],
      ["og:url", pageUrl], ["og:image", OG_ABS], ["og:locale", C.seo.locale],
    ].map(([k, v]) => `  <meta property="${k}" content="${v}">`).join("\n");
    html = html.replace(/(<link rel="canonical" href="[^"]*">)/, `$1\n${og}`);
  }
  if (!/<meta name="twitter:card"/.test(html)) {
    html = html.replace(/(<meta property="og:locale" content="[^"]*">)/, `$1\n  <meta name="twitter:card" content="summary_large_image">`);
  }
  return html;
};

// Tanıtım (açılış) sayfaları — emlak-ofisleri.html ve ucretsiz-ilan-ver.html: sayılar, adımlar ve hazırlık listesi config'ten,
// SSS şeması görünen sorulardan üretilir (metin TEK yerde: sayfa). Her build'de yeniden yazılır; elle düzeltme ezilir.
const decodeEnt = (t) => t.replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const LANDING_PAGES = { "emlak-ofisleri.html": "Emlak ofisleri ve galeriler", "ucretsiz-ilan-ver.html": "Ücretsiz ilan ver" };
const hydrateLanding = (html, f) => {
  const q = (C.upload || {}).quota || {}, V = C.vitrin || {}, ST = C.studio || {}, FD = C.fieldDefs || {};
  const mb = (n) => String(n) + " MB";
  const start = (seg) => (ST.start || []).find((x) => x.segment === seg) || {};
  const facts = {
    "quota-biz": mb((q.perUserMBByType || {}).emlak_isletmesi || q.perUserMB), "quota-ind": mb(q.perUserMB), photos: String(C.upload.maxPhotos),
    "listing-days": String(C.eids.defaultListingDays || 30),
    "vitrin-free": V.freeNote || "Tanıtım döneminde ücretsiz", "vitrin-free-l": String(V.freeNote || "Tanıtım döneminde ücretsiz").toLocaleLowerCase("tr-TR"),
    // ucretsiz-ilan-ver.html: İlan Ver açılış kartlarının alt yazıları, "Ürün ve diğer" notu, stüdyo sınırları, alan ipucu
    "emlak-sub": start("emlak").sub || "", "arac-sub": start("vasita").sub || "", "diger-title": start("diger").title || "", "diger-note": start("diger").note || "",
    "studio-photos": String(ST.maxInputPhotos || ""), "ai-note": ST.aiNote || "", "tasinmaz-hint": (FD.tasinmazNo || {}).hint || "",
  };
  html = html.replace(/(<span data-c="([\w-]+)">)[^<]*(<\/span>)/g, (m, a, k, z) => {
    if (!(k in facts)) return m;
    if (!facts[k]) throw new Error(f + ": data-c=\"" + k + "\" için config değeri boş");
    return a + coEsc(facts[k]) + z;
  });
  html = html.replace(/<!--JOURNEY:START-->[\s\S]*?<!--JOURNEY:END-->/, () =>
    "<!--JOURNEY:START--><ol>" + C.eids.journey.map((s) => "<li>" + coEsc(s.label) + "</li>").join("") + "</ol><!--JOURNEY:END-->");
  // Hazırlık listesi: İlan Ver'in başındaki üç madde (config.eids.prep). `todo` varsa o yazılır (statik sayfada madde işaretlenmez).
  html = html.replace(/<!--PREP:START-->[\s\S]*?<!--PREP:END-->/, () =>
    "<!--PREP:START--><ul>" + C.eids.prep.map((x) => "<li><b>" + coEsc(x.todo || x.text) + ".</b>" + (x.hint ? " " + coEsc(x.hint) : "") + "</li>").join("") + "</ul><!--PREP:END-->");
  return faqLd(html, LANDING_PAGES[f], f);
};

// SSS şeması + BreadcrumbList: görünen `details.faq-item` metninden üretilir (şema = sayfa, TEK metin). `<!--FAQLD:START/END-->` arasına yazılır.
const faqLd = (html, crumb, file) => {
  const qa = [], re = /<details class="faq-item"><summary>([^<]*)<\/summary>\s*<p>([\s\S]*?)<\/p>\s*<\/details>/g;
  let m;
  while ((m = re.exec(html))) qa.push({ "@type": "Question", name: decodeEnt(m[1]), acceptedAnswer: { "@type": "Answer", text: decodeEnt(m[2].replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim() } });
  const ld = qa.length ? `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: qa })}</script>` : "";
  const bc = `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [
    { "@type": "ListItem", position: 1, name: "Ana Sayfa", item: URL0 + "/" }, { "@type": "ListItem", position: 2, name: crumb, item: URL0 + "/" + file }] })}</script>`;
  return html.replace(/<!--FAQLD:START-->[\s\S]*?<!--FAQLD:END-->/, () => "<!--FAQLD:START-->" + ld + bc + "<!--FAQLD:END-->");
};

// EİDS rehber sayfaları (eids-hata-mesajlari, tasinmaz-numarasi, emlakci-malik-eids-izni): Bakanlık metinleri, hata mesajları, durum adları,
// düğme adları, alan kuralları ve malik iletisi config / EİDS istemci kodundan HER build'de yeniden yazılır (elle düzeltme ezilir).
const GUIDE_PAGES = { "eids-hata-mesajlari.html": "EİDS hata mesajları", "tasinmaz-numarasi.html": "Taşınmaz numarası", "emlakci-malik-eids-izni.html": "Emlakçı ve malik EİDS izni" };
const eidsMessages = () => {
  const { classify } = require("./eids/client.js"), { classifyArac } = require("./eids/arac.js");
  const tas = (c) => classify({ httpStatus: 400, body: { errors: [c] } }).userMessage;
  const arac = (c) => classifyArac({ httpStatus: 400, body: { errors: [c] } }).userMessage;
  const out = {};
  Object.keys(C.eids.identityErrors).forEach((k) => { out["tb:" + k] = C.eids.identityErrors[k]; });
  ["ERR-002", "ERR-004", "ERR-100"].forEach((c) => { out["tas:" + c] = tas(c); });
  ["ERR-100", "ERR-200", "ERR-300", "ERR-400"].forEach((c) => { out["arac:" + c] = arac(c); });
  out["identity:generic"] = C.eids.identityGeneric;
  return out;
};
const hydrateGuide = (html, f) => {
  const M = eidsMessages(), E = C.eids, FD = C.fieldDefs;
  const fact = {
    "tasinmaz-min": String(FD.tasinmazNo.digits[0]), "tasinmaz-max": String(FD.tasinmazNo.digits[1]),
    "tasinmaz-label": FD.tasinmazNo.label, "tasinmaz-hint": FD.tasinmazNo.hint, "plaka-label": FD.plaka.label, "plaka-hint": FD.plaka.hint,
  };
  html = html.replace(/(<span data-c="([\w-]+)">)[^<]*(<\/span>)/g, (m, a, k, z) => (k in fact ? a + coEsc(fact[k]) + z : m));
  html = html.replace(/(<p data-msg="([\w:-]+)">)[^<]*(<\/p>)/g, (m, a, k, z) => { if (!(k in M)) throw new Error("data-msg anahtarı yok: " + k); return a + coEsc(M[k]) + z; });
  html = html.replace(/(<b data-state="(\w+)">)[^<]*(<\/b>)/g, (m, a, k, z) => { if (!E.states[k]) throw new Error("data-state yok: " + k); return a + coEsc(E.states[k].label) + z; });
  html = html.replace(/(<b data-action="(\w+)">)[^<]*(<\/b>)/g, (m, a, k, z) => { if (!E.actions[k]) throw new Error("data-action yok: " + k); return a + coEsc(E.actions[k]) + z; });
  const N = E.ownerNote;
  html = html.replace(/<!--OWNERSTEPS:START-->[\s\S]*?<!--OWNERSTEPS:END-->/, () =>
    "<!--OWNERSTEPS:START--><ol>" + N.steps.map((x) => "<li>" + coEsc(x) + "</li>").join("") + "</ol><!--OWNERSTEPS:END-->");
  html = html.replace(/<!--OWNERNOTE:START-->[\s\S]*?<!--OWNERNOTE:END-->/, () =>
    "<!--OWNERNOTE:START--><blockquote class=\"guide-msg\"><p>" + [N.intro].concat(N.steps.map((x, i) => (i + 1) + ") " + x), [N.license.replace("{no}", "…")], [N.outro, N.more.replace("{url}", URL0 + "/eids.html")])
      .map(coEsc).join("<br>") + "</p></blockquote><!--OWNERNOTE:END-->");
  return faqLd(html, GUIDE_PAGES[f], f);
};

let synced = 0;
fs.readdirSync(__dirname)
  .filter((f) => f.endsWith(".html"))
  .forEach((f) => {
    const file = path.join(__dirname, f);
    let html = fs.readFileSync(file, "utf8");
    const before = html;
    const pageUrl = URL0 + (f === "index.html" ? "/" : "/" + f);
    if (LANDING_PAGES[f]) html = hydrateLanding(html, f);
    if (f === "rehber.html") html = faqLd(html, "Yardım ve İletişim", f);   // SSS şeması görünen sorulardan (metin TEK yerde: sayfa)
    if (GUIDE_PAGES[f]) html = hydrateGuide(html, f);
    html = hydrateSocial(hydrateCompany(stripStamps(html)), f, pageUrl)
      .replace(/(<link rel="canonical" href=")[^"]*(")/g, `$1${pageUrl}$2`)
      .replace(/(<meta property="og:url" content=")[^"]*(")/g, `$1${pageUrl}$2`)
      .replace(/(<meta property="og:image" content=")[^"]*(")/g, `$1${OG_ABS}$2`)
      // Elle yazılmış JSON-LD (ör. rehber.html BreadcrumbList) mutlak adresleri
      .replace(/("item":\s*")https?:\/\/[^"]*?\/([a-z0-9-]*\.html)?(")/g,
        (m, a, page, z) => a + URL0 + "/" + (page || "") + z);
    if (html !== before) { fs.writeFileSync(file, html); synced++; }
  });

// ── 2) sitemap.xml ────────────────────────────────────────────────────────
const staticPages = [
  ["", "1.0", "daily"],
  ["ilanlar.html", "0.9", "daily"],
  ["ihaleler.html", "0.8", "daily"],
  ["rehber.html", "0.8", "weekly"],
  ["eids.html", "0.6", "monthly"],
  ["ilan-ver.html", "0.7", "monthly"],
  ["ucretsiz-ilan-ver.html", "0.8", "monthly"],
  ["emlak-ofisleri.html", "0.7", "monthly"],
  ["eids-hata-mesajlari.html", "0.6", "monthly"],
  ["tasinmaz-numarasi.html", "0.6", "monthly"],
  ["emlakci-malik-eids-izni.html", "0.6", "monthly"],
  ["kullanim-kosullari.html", "0.3", "yearly"],
  ["kvkk.html", "0.3", "yearly"],
  ["cerez-politikasi.html", "0.2", "yearly"],
];
// Repoya işlenen gerçek ilanlar (Node ortamında localStorage boş → yalnız REAL)
// Tohum ilanlar yayında DEĞİLSE (seedStatus "pending": onaysız yayın yok) site haritasına GİRMEZ.
const listingUrls = (((EMLAK.config.moderation || {}).seedStatus || "pending") === "active" ? EMLAK.data.all() : []).map((l) => `  <url><loc>${URL0}/ilan.html?id=${encodeURIComponent(l.id)}</loc><lastmod>${String(l.date).slice(0, 10)}</lastmod><changefreq>weekly</changefreq><priority>0.6</priority></url>`);
fs.writeFileSync(path.join(__dirname, "sitemap.xml"),
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${staticPages.map(([p, pr, cf]) => `  <url><loc>${URL0}/${p}</loc><changefreq>${cf}</changefreq><priority>${pr}</priority></url>`).join("\n")}${listingUrls.length ? "\n" + listingUrls.join("\n") : ""}
</urlset>
`);

// ── 3) robots.txt ─────────────────────────────────────────────────────────
// AEO: yanıt motorlarının tarayıcıları. Listeyi genişletmek AI yanıtlarında
// kaynak gösterilme şansını artırır (engellenen bot alıntı yapamaz).
const AI_BOTS = [
  "GPTBot", "OAI-SearchBot", "ChatGPT-User",          // OpenAI / ChatGPT
  "ClaudeBot", "Claude-User", "Claude-SearchBot", "anthropic-ai", // Anthropic
  "PerplexityBot", "Perplexity-User",                  // Perplexity
  "Google-Extended",                                   // Gemini / AI Overviews
  "Applebot", "Applebot-Extended",                     // Apple Intelligence / Siri
  "Bingbot", "msnbot",                                 // Bing (Copilot'un kaynağı)
  "DuckAssistBot",                                     // DuckDuckGo AI
  "meta-externalagent", "FacebookBot",                 // Meta AI
  "Amazonbot",                                         // Alexa / Rufus
  "MistralAI-User", "cohere-ai", "YouBot", "CCBot",    // diğer LLM tarayıcıları
  "Bytespider",                                        // TikTok/Doubao
];
// DİKKAT (17 Ara 2026): robots.txt'de bir bot YALNIZ kendi adının geçtiği grubu
// okur, "*" grubunu yok sayar. Bu yüzden yasak yollar HER bot grubuna yazılır;
// yoksa GPTBot/Bingbot vb. /api/, /admin.html, /hesap.html, /eids/ adreslerini tarar.
const DISALLOW = ["/admin.html", "/hesap.html", "/sifre-sifirla.html", "/eposta-iptal", "/stil-rehberi.html", "/eids/", "/api/"].map((p) => "Disallow: " + p)
  // Sayfaların çizerken okuduğu herkese açık veri: Google sayfayı JS ile çizer, bu adresler yasaksa ilanı "bulunamadı" görür
  // (23 Ara 2026, Search Console). Daha uzun kural kazanır. Yanıtlar X-Robots-Tag: noindex taşır, kendileri dizine girmez.
  .concat(["/api/listings", "/api/site/status", "/api/seller", "/api/auctions", "/api/auction?"].map((p) => "Allow: " + p)).join("\n");
fs.writeFileSync(path.join(__dirname, "robots.txt"),
  `# ${C.brand.name} — klasik arama motorları ve AI tarayıcıları için
# (favoriler.html noindex meta ile işaretlidir; taranabilir kalmalı ki
#  noindex okunabilsin — bu yüzden Disallow YOK)
User-agent: *
Allow: /
${DISALLOW}

# AI arama/asistan tarayıcıları açıkça hoş karşılanır (AEO) — bu botlar
# yanıtlarında kaynak gösterir; engellenirse siteden alıntı yapılamaz.
${AI_BOTS.map((b) => "User-agent: " + b + "\nAllow: /\n" + DISALLOW + "\n").join("\n")}
# Yapay zekâ için hazırlanmış özetler ve makine okunur ilan akışı
# LLM özeti: ${URL0}/llms.txt
# Ayrıntılı LLM özeti: ${URL0}/llms-full.txt
# İlan akışı (JSON): ${URL0}/veri/ilanlar.json

Sitemap: ${URL0}/sitemap.xml
`);

// ── 4) llms.txt (LLM'ler için site özeti — AEO) ──────────────────────────
const cityLines = Object.entries(cities).map(([city, cd]) => {
  const rows = Object.entries(cd.districts).sort((a, b) => b[1] - a[1]);
  return `- ${city}: ortalama ${fmt(rows.reduce((s, r) => s + r[1], 0) / rows.length)} TL/m² — en pahalı ${rows[0][0]} (${fmt(rows[0][1])} TL/m²), en uygun ${rows[rows.length - 1][0]} (${fmt(rows[rows.length - 1][1])} TL/m²)`;
}).join("\n");

fs.writeFileSync(path.join(__dirname, "llms.txt"),
  `# ${C.brand.name}

> ${C.brand.tagline}. Satılık/kiralık konut, iş yeri, arsa ve araç ilanları. İlan vermek ücretsizdir;
> emlak ve araç ilanları Ticaret Bakanlığı'nın e-Devlet tabanlı EİDS yetki doğrulaması olumlu sonuçlanınca yayına girer; emlak ilanlarında tapudaki taşınmaz numarası zorunludur.

## Önemli sayfalar

- [Ana sayfa](${URL0}/): doğal dille ilan arama (taşınmaz + araç)
- [İlanlar](${URL0}/ilanlar.html): filtreli satılık/kiralık taşınmaz ve araç listesi
- [İlan Ver](${URL0}/ilan-ver.html): ücretsiz ilan verme; yapay zekâ metinden ve fotoğraflardan ilanı hazırlar
- [Ücretsiz ilan ver](${URL0}/ucretsiz-ilan-ver.html): bireysel ilan verenler için emlak ve araç ilanı verme adımları, hazırlık, yapay zekâ ilan hazırlama yardımı, paylaşma ve QR kod, gizlilik
- [Emlak ofisleri ve galeriler](${URL0}/emlak-ofisleri.html): işletme hesabı, EİDS doğrulama adımları, mağaza sayfası, Vitrin paketleri
- [EİDS hata mesajları](${URL0}/eids-hata-mesajlari.html): e-Devlet TB kodları ve yetki sorgusu ERR kodlarının anlamı, İlan AI'da sıradaki adım
- [Taşınmaz numarası](${URL0}/tasinmaz-numarasi.html): nereden bulunur, nasıl yazılır, alıcılara nasıl görünür; araçta plaka
- [Emlakçı ve malik EİDS izni](${URL0}/emlakci-malik-eids-izni.html): malikin e-Devlet'te verdiği ilan yayınlama izni, izin yoksa ilanın durumu
- [Yardım ve iletişim](${URL0}/rehber.html): sık sorulan sorular, ilan kuralları, güvenli alışveriş
- [Kullanım koşulları](${URL0}/kullanim-kosullari.html) · [KVKK](${URL0}/kvkk.html) · [Çerez ve cihaz depolama](${URL0}/cerez-politikasi.html)

## Yapay zekâ motorları için

- Ayrıntılı özet (yayındaki ilanlar + SSS): ${URL0}/llms-full.txt
- Makine okunur ilan akışı (JSON): ${URL0}/veri/ilanlar.json
- Site haritası: ${URL0}/sitemap.xml

İçerik kaynak gösterilerek alıntılanabilir: ${C.brand.name} (${URL0}).

## İletişim

- İşletmeci: ${C.company.legalName} — ${C.company.address} — ${C.company.taxOffice} V.D. ${C.company.taxNo} — MERSİS ${C.company.mersis}
${C.company.phone ? "- Telefon: " + C.company.phone.display + "\n" : ""}- E-posta: ${C.company.email}
`);

// ── 4b) llms-full.txt (statik yedek — sunucu canlı sürümünü üretir) ──────
// Sunucu çalışırken /llms-full.txt yayındaki ilanları da içeren canlı sürümü
// döner; bu dosya statik yayın (GitHub Pages) ve ilk tarama içindir.
fs.writeFileSync(path.join(__dirname, "llms-full.txt"),
  `# ${C.brand.name} — tam site özeti (llms-full.txt)

> ${C.brand.tagline}. Bu dosya yapay zekâ arama motorları ve asistanlar için hazırlanmıştır.
> Alıntılarken kaynak: ${URL0}

## Site hakkında

- Ad: ${C.brand.name} (${URL0})
- Ne yapar: satılık ve kiralık taşınmaz (konut, iş yeri, arsa), araç ve diğer ilanları yayınlar.
- İlan vermek ÜCRETSİZDİR; emlak ve araç ilanları Ticaret Bakanlığı'nın e-Devlet tabanlı EİDS yetki doğrulaması olumlu sonuçlanınca yayına girer (elle yayına alma yoktur).
- Emlak ilanlarında tapudaki taşınmaz numarası zorunludur; emlak ofisleri yetki belgesi numarasını belirtir.
- Bireysel ilan verenler için bilgi sayfası: ${URL0}/ucretsiz-ilan-ver.html · emlak ofisleri ve galeriler için: ${URL0}/emlak-ofisleri.html
- İşletmeci: ${C.company.legalName} (${C.company.taxOffice} V.D. ${C.company.taxNo} · MERSİS ${C.company.mersis})
- İletişim: ${C.company.phone ? C.company.phone.display + " · " : ""}${C.company.email}${C.company.address ? "\n- Adres: " + C.company.address : ""}

## Sık sorulan sorular

### ${C.brand.name} nedir?

${C.brand.name}, satılık ve kiralık taşınmaz ile araç ilanlarının yayınlandığı bir ilan platformudur.
İlan sahibi ile alıcı arasındaki satış veya kiralama sözleşmesinin tarafı değildir.

### İlan vermek ücretli mi?

Hayır, ücretsizdir. Ücretsiz üyelik açıp ilan formunu doldurmak yeterlidir; yapay zekâ metinden ve fotoğraflardan
ilanı hazırlamaya yardım eder.

## Makine okunur veri

- İlan akışı (JSON): ${URL0}/veri/ilanlar.json
- Site haritası: ${URL0}/sitemap.xml
`);

console.log("SEO çıktıları üretildi: sitemap.xml, robots.txt, llms.txt, llms-full.txt" +
  (synced ? " · canonical/OG/künye eşitlendi, eski damgalar silindi: " + synced + " sayfa" : ""));
