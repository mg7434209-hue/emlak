/**
 * İlan AI — kategori / bölge adresleri (SEO rotaları): "/manavgat-satilik-villa" ⇄ {city, district, category, kind}
 * Yalnız sunucu yükler (server.js); tarayıcıya servis edilmez (kökteki .js dosyaları yayın izin listesinde yoktur).
 * Saf işlevler: veri yalnız config (iller, ilçeler, türler) ve data.js (markalar) tablolarından gelir.
 *
 * KURAL (tests/seo.test.js her birleşimi dener): seoSlugOf(f) hangi adresi üretirse parseSeoSlug o adresten AYNI süzgeci
 * geri verir. Eskiden parçalar sabit sırayla (il → ilçe → tür → marka) tüketiliyordu: "bag-bahce" türündeki "bahce"
 * Bahçe (Osmaniye) ilçesi, "can-am" markasındaki "can" Çan (Çanakkale) ilçesi sanılıyor, site haritasındaki adres 404 veriyordu.
 * Artık adres sözcüklere bölünür ve bütün bölünme yolları denenir; geçerli olanlardan kanonik olan seçilir.
 */
"use strict";

const slugify = (v) => String(v || "").toLocaleLowerCase("tr-TR")
  .replace(/ı/g, "i").replace(/ş/g, "s").replace(/ğ/g, "g")
  .replace(/ü/g, "u").replace(/ö/g, "o").replace(/ç/g, "c")
  .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function create({ CONF, EDATA }) {
  const KINDS = EDATA.kinds || [];
  const KIND_BY_ID = {};
  const KIND_SLUGS = {};      // slug → {kind, label, segment}
  KINDS.forEach((k) => { KIND_BY_ID[k.kind] = k; KIND_SLUGS[slugify(k.label)] = k; });
  if (KIND_SLUGS["dukkan"]) KIND_SLUGS["is-yeri"] = KIND_SLUGS["dukkan"];   // eş yazım: kanoniğe 301
  const BRAND_SLUGS = {};     // araç markası sayfaları: /satilik-volkswagen, /antalya-satilik-volkswagen
  (EDATA.brands || []).forEach((b) => { BRAND_SLUGS[slugify(b)] = b; });
  // 81 ilde ilçe adları ÇAKIŞIR ("Merkez" 51 ilde, ayrıca Gölbaşı/Edremit/Yenişehir/Ereğli): ilçe slug'ı birden çok ile işaret edebilir.
  const CITY_SLUGS = {}, DISTRICT_SLUGS = {};
  Object.keys(CONF.market.cities).forEach((city) => {
    CITY_SLUGS[slugify(city)] = city;
    Object.keys(CONF.market.cities[city].districts).forEach((d) => {
      const k = slugify(d);
      (DISTRICT_SLUGS[k] = DISTRICT_SLUGS[k] || []).push({ city, district: d });
    });
  });
  const CAT_SLUGS = { satilik: "satilik", kiralik: "kiralik" };
  const SEG_WORDS = { arac: "vasita", vasita: "vasita", diger: "diger" };

  // İlçe adı tek başına yeterli mi? Başka ilde aynı adlı ilçe varsa ya da ad bir il adıyla aynıysa adrese ve metne İL de girer.
  const districtAmbiguous = (district) => {
    const k = slugify(district);
    return (DISTRICT_SLUGS[k] || []).length > 1 || !!CITY_SLUGS[k];
  };
  // Metinlerde yer adı: çakışan ilçe adı il ile birlikte yazılır ("Sivas Merkez"; yalın "Merkez" hiçbir başlıkta çıkmaz)
  const placeName = (f) => (f.district
    ? (districtAmbiguous(f.district) && f.city && f.city !== f.district ? f.city + " " + f.district : f.district)
    : (f.city || ""));

  // Sözlük: ilk sözcük → o sözcükle başlayan parçalar (uzun parça önce denenir: "mustakil-ev" > "ev")
  const PHRASES = new Map();
  const addPhrase = (slug, type, value) => {
    const toks = slug.split("-").filter(Boolean);
    if (!toks.length) return;
    if (!PHRASES.has(toks[0])) PHRASES.set(toks[0], []);
    PHRASES.get(toks[0]).push({ toks, type, value });
  };
  Object.keys(CITY_SLUGS).forEach((k) => addPhrase(k, "city", CITY_SLUGS[k]));
  Object.keys(DISTRICT_SLUGS).forEach((k) => addPhrase(k, "district", DISTRICT_SLUGS[k]));
  Object.keys(KIND_SLUGS).forEach((k) => addPhrase(k, "kind", KIND_SLUGS[k]));
  Object.keys(CAT_SLUGS).forEach((k) => addPhrase(k, "category", CAT_SLUGS[k]));
  Object.keys(SEG_WORDS).forEach((k) => addPhrase(k, "segword", SEG_WORDS[k]));
  Object.keys(BRAND_SLUGS).forEach((k) => addPhrase(k, "brand", BRAND_SLUGS[k]));
  PHRASES.forEach((list) => list.sort((a, b) => b.toks.length - a.toks.length));

  // Filtrelerden kanonik adres üretir (aynı sayfaya tek URL: /[il-]ilce-kategori-marka-tur)
  function seoSlugOf(f) {
    f = f || {};
    const yer = f.district
      ? (districtAmbiguous(f.district) && f.city ? [f.city, f.district] : [f.district])
      : (f.city ? [f.city] : []);
    const kd = f.kind ? KIND_BY_ID[f.kind] : null;
    const kindSlug = f.kind ? slugify(kd ? kd.label : (f.kindLabel || f.kind)) : "";
    const segSlug = kindSlug || (f.brand ? "" : f.segment === "vasita" ? "arac" : f.segment === "diger" ? "diger" : "");
    return yer.concat([f.category, f.brand, segSlug]).filter(Boolean).map(slugify).join("-");
  }

  // Ham parçalardan süzgeç kurar; kurallara uymuyorsa null
  function build(raw) {
    const f = {};
    if (raw.city) f.city = raw.city;
    if (raw.district) {
      // Çakışan ilçe adı il belirtilmeden SEO sayfası DEĞİLDİR; il yazılmışsa ilçe o ilde olmalıdır (yanlış şehrin sayfası açılmaz)
      const sec = raw.city ? raw.district.filter((x) => x.city === raw.city)[0] : (raw.district.length === 1 ? raw.district[0] : null);
      if (!sec) return null;
      if (!raw.city && CITY_SLUGS[slugify(sec.district)]) return null;      // il adıyla aynı ilçe adı tek başına İL demektir
      f.city = sec.city; f.district = sec.district;
    }
    if (raw.kind) { f.kind = raw.kind.kind; f.kindLabel = raw.kind.label; }
    if (raw.category) f.category = raw.category;
    const kindSeg = raw.kind ? EDATA.segmentOf(raw.kind.kind) : "";
    if (raw.segword) {
      if (kindSeg && kindSeg !== raw.segword) return null;                  // "satilik-daire-arac" sayfa değildir
      f.segment = raw.segword;
    }
    if (raw.brand) {
      // Marka yalnız araç bağlamında ve kategoriyle birlikte sayfa olur ("/ford" tek başına sayfa değildir)
      if (!raw.category || (kindSeg && kindSeg !== "vasita") || (raw.segword && raw.segword !== "vasita")) return null;
      f.brand = raw.brand; f.segment = "vasita";
    }
    return Object.keys(f).length ? f : null;
  }

  // "/manavgat-satilik-villa" → {city, district, category, kind} (parçaların sırası önemsiz; tanınmayan sözcük varsa null)
  function parseSeoSlug(slug) {
    slug = String(slug || "");
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length > 120) return null;
    const toks = slug.split("-");
    if (toks.length > 14) return null;
    const found = [];
    let steps = 0;
    (function walk(i, raw) {
      if (found.length >= 24 || ++steps > 4000) return;
      if (i === toks.length) { const f = build(raw); if (f) found.push(f); return; }
      const list = PHRASES.get(toks[i]);
      if (!list) return;
      for (const p of list) {
        if (raw[p.type] !== undefined) continue;                            // her türden en çok bir parça
        let ok = i + p.toks.length <= toks.length;
        for (let j = 1; ok && j < p.toks.length; j++) ok = toks[i + j] === p.toks[j];
        if (!ok) continue;
        raw[p.type] = p.value;
        walk(i + p.toks.length, raw);
        delete raw[p.type];
      }
    })(0, {});
    if (!found.length) return null;
    return found.find((f) => seoSlugOf(f) === slug) || found[0];           // kanonik okuma varsa o; yoksa ilk geçerli okuma (301 ile kanoniğe gider)
  }

  return { slugify, parseSeoSlug, seoSlugOf, districtAmbiguous, placeName, KIND_SLUGS, BRAND_SLUGS, CITY_SLUGS, DISTRICT_SLUGS, KIND_BY_ID };
}

module.exports = { create, slugify };
