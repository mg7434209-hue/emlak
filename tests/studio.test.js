/* AI İlan Stüdyosu — sağlayıcıya giden veri testleri (npm test).
 * Sahte Messages API'ye (127.0.0.1) gider, gerçek dış sunucuya istek ATILMAZ. */
"use strict";
const assert = require("assert"), http = require("http"), fs = require("fs"), os = require("os"), path = require("path");
const { spawn } = require("child_process");
const ROOT = path.join(__dirname, "..");
const PASS = "studyo-deneme-1234", PORT = 5000 + Math.floor(Math.random() * 90);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0;
const t = async (name, fn) => { await fn(); n++; console.log("  ✓ " + name); };
const PX = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const answer = (o) => Object.assign({ kind: "daire", category: "satilik", city: "Antalya", district: "Manavgat", locality: "", price: 4750000, m2: 140, m2Net: 0, rooms: "3+1", age: -1,
  brand: "", model: "", year: 0, km: 0, fuel: "", gear: "", details: [], features: [], title: "Manavgat 3+1 daire", description: "Ferah daire. İletişim [telefon]", photos: [], coverIndex: 0, warnings: [] }, o || {});

(async () => {
  console.log("AI İlan Stüdyosu testleri");
  const api = { bodies: [], stop: "end_turn" };
  const stub = http.createServer((req, res) => {
    let b = ""; req.on("data", (d) => { b += d; }); req.on("end", () => {
      if (b.includes("ilan editörüsün")) api.bodies.push(b);      // açılıştaki ilan denetimi isteği sayılmaz
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ id: "m", type: "message", role: "assistant", model: "claude-opus-5-5", stop_reason: api.stop, stop_sequence: null,
        content: [{ type: "text", text: JSON.stringify(answer()) }], usage: { input_tokens: 1, output_tokens: 1 } }));
    });
  });
  await new Promise((r) => stub.listen(0, "127.0.0.1", r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "emlak-studyo-"));
  const srv = spawn("node", ["server.js"], { cwd: ROOT, stdio: "ignore", env: Object.assign({}, process.env, { PORT: String(PORT), DATA_DIR: dir, ADMIN_PASS: PASS, EIDS_MODE: "mock",
    ANTHROPIC_API_KEY: "sk-ant-studyo-sahte", ANTHROPIC_BASE_URL: "http://127.0.0.1:" + stub.address().port, STUDIO_MODEL: "", DENETIM_MODEL: "" }) });
  const B = `http://127.0.0.1:${PORT}/`;
  const post = async (p, body, h) => { const r = await fetch(B + p, { method: "POST", headers: Object.assign({ "Content-Type": "application/json" }, h || {}), body: JSON.stringify(body) }); return { s: r.status, j: await r.json() }; };
  let code = 0;
  try {
    for (let i = 0; i < 100; i++) { try { if ((await fetch(B + "api/ai/status")).ok) break; } catch (e) { /* bekle */ } await sleep(200); }
    const h = { "X-Admin-Token": (await post("api/login", { pass: PASS })).j.token };
    const text = "Manavgat Sarılar Mah. 3+1 daire brüt 140 m2, fiyat 4.750.000 tl, aidat 1.250. TAŞINMAZ NUMARASI: 7654321, bir daha 7654321. " +
      "Tel 0532 111 22 33, ali.veli@ornek.com, TC 10000000146, IBAN TR33 0006 1005 1978 6457 8413 26, www.ornek.com, araç 07 ABC 123";
    const hints = { kind: "daire", price: 4750000, phone: "05321112233", notes: ["Sahibi Ali Veli"], details: { tasinmazNo: "7654321", plaka: "34 XY 99", katNo: 3 } };

    await t("kişisel veri sağlayıcıya gitmez; ilan bilgisi (fiyat, m², konum) gider", async () => {
      const r = await post("api/ai/studio", { text, images: [PX], hints }, h);
      assert.strictEqual(r.s, 200, JSON.stringify(r.j)); assert.strictEqual(api.bodies.length, 1);
      const b = JSON.parse(api.bodies[0]), sent = JSON.stringify(b.messages);
      ["7654321", "0532 111", "05321112233", "ornek.com", "10000000146", "0006 1005", "ABC 123", "34 XY 99", "Ali Veli"].forEach((x) => assert.ok(!sent.includes(x), "SIZINTI: " + x));
      ["4.750.000", "140 m2", "Sarılar", "1.250", "katNo", "4750000", "[telefon]", "[numara]"].forEach((x) => assert.ok(sent.includes(x), "eksik: " + x));
      assert.strictEqual(b.model, "claude-opus-5-5"); assert.strictEqual(b.fallbacks, "default");
      assert.ok(!("thinking" in b) && !("temperature" in b));
    });
    await t("maske işareti ilan metnine sızmaz", async () => {
      const r = await post("api/ai/studio", { text, images: [], hints }, h);
      assert.ok(!/\[telefon\]/.test(r.j.result.description), r.j.result.description);
    });
    await t("şemaya uymayan (yarım) yanıt kullanılmaz", async () => {
      api.stop = "schema_enforcement_failed";
      const r = await post("api/ai/studio", { text, images: [], hints }, h);
      assert.strictEqual(r.s, 502); assert.ok(!r.j.result);
    });
    await t("ada / parsel: tapu yazımı (sayı önce) dahil her sıra doğru okunur", async () => {
      const g = { console, Intl }; g.window = g; g.location = { protocol: "http:", search: "", hostname: "x" };
      g.localStorage = { getItem: () => null, setItem() {} }; g.document = { addEventListener() {} };
      require("vm").createContext(g);
      ["config", "data", "ai", "studio"].forEach((x) => require("vm").runInContext(fs.readFileSync(path.join(ROOT, "assets/" + x + ".js"), "utf8"), g));
      const of = (x) => { const d = g.EMLAK.studio.analyzeText("Karaman Ermenek satılık arsa " + x + " fiyat 500.000 tl").details; return (d.adaNo || "") + "/" + (d.parselNo || ""); };
      ["739 Ada, 3 Parsel", "739 ada 3 parsel", "Ada 739 Parsel 3", "ada no: 739, parsel no: 3", "739 nolu ada 3 nolu parsel", "739/3 ada parsel", "ada/parsel 739/3", "739. ada 3. parsel",
        "Pafta 12 Ada 739 Parsel 3", "ada 739, 3 parsel", "739 ada 3 parsel 634 m2", "634 m2, Ada 739 Parsel 3."].forEach((x) => assert.strictEqual(of(x), "739/3", x));
      assert.strictEqual(of("adada 3 ev"), "/"); assert.strictEqual(of("739 ada"), "739/");
      // "m²" (üst simgeli yazım) "m2" ile aynı okunur; net / brüt ayrımı da
      const m2 = (x) => g.EMLAK.studio.analyzeText("Manavgat satılık 3+1 daire " + x + " fiyat 4.750.000 tl");
      ["140 m²", "140 m2", "140m²", "140 metrekare"].forEach((x) => assert.strictEqual(m2(x).m2, 140, x));
      assert.strictEqual(m2("brüt 140 m² net 120 m²").m2Net, 120);
    });
    await t("araç markaları: alfabetik, tekrarsız, türe göre; arama sözcük sınırıyla (208 m2 Peugeot değil); EİDS yazımı listeye uyar", async () => {
      const g = { console, Intl }; g.window = g; g.location = { protocol: "http:", search: "", hostname: "x" };
      g.localStorage = { getItem: () => null, setItem() {} }; g.document = { addEventListener() {} };
      require("vm").createContext(g);
      ["config", "data", "ai", "studio"].forEach((x) => require("vm").runInContext(fs.readFileSync(path.join(ROOT, "assets/" + x + ".js"), "utf8"), g));
      const D = g.EMLAK.data, P = (q) => { const r = g.EMLAK.ai.parseQuery(q); return [r.segment || "", r.brand || "", r.model || ""].join("|"); };
      const b = Array.from(D.brands); assert.ok(b.length > 150); assert.strictEqual(new Set(b).size, b.length);
      assert.deepStrictEqual(b, b.slice().sort((x, y) => x.localeCompare(y, "tr", { numeric: true })), "markalar alfabetik değil");
      ["Opel", "Nissan", "Dacia", "Seat", "Skoda", "Kia", "Citroen", "Audi", "Volvo"].forEach((x) => assert.ok(D.brandsOf("otomobil").includes(x), x));
      assert.ok(D.brandsOf("motosiklet").includes("Yamaha") && !D.brandsOf("motosiklet").includes("Opel")); assert.strictEqual(D.brandsOf("deniz").length, 0);
      assert.deepStrictEqual(["MERCEDES-BENZ", "Bmw", "tofaş", "Bilinmeyen"].map(D.canonBrand), ["Mercedes", "BMW", "Tofaş", ""]);
      assert.ok(D.modelMatch("Corolla 1.6 Vision", "Corolla") && !D.modelMatch("Auris", "Corolla"));
      ["208 m2 villa", "satılık 208 m2", "orman manzaralı ev", "mini daire", "golf manzaralı villa", "kartal satılık daire"].forEach((q) => assert.ok(!P(q).split("|")[1], q + " → " + P(q)));
      assert.strictEqual(P("peugeot 208"), "vasita|Peugeot|208"); assert.strictEqual(P("2018 model corolla"), "vasita|Toyota|Corolla");
      assert.strictEqual(P("bmw x5"), "vasita|BMW|X5"); assert.strictEqual(P("range rover"), "vasita|Land Rover|Range Rover"); assert.strictEqual(P("2. el mazda"), "vasita|Mazda|");
    });
    await t("plaka: yazıdan alana geçer ama herkese açık metne girmez; fotoğraftan okunan plaka doğrulanır, uyarı çıkar, satıcının yazdığını ezmez", async () => {
      const g = { console, Intl }; g.window = g; g.location = { protocol: "http:", search: "", hostname: "x" };
      g.localStorage = { getItem: () => null, setItem() {} }; g.document = { addEventListener() {} };
      require("vm").createContext(g);
      ["config", "data", "ai", "studio"].forEach((x) => require("vm").runInContext(fs.readFileSync(path.join(ROOT, "assets/" + x + ".js"), "utf8"), g));
      const ST = g.EMLAK.studio, r = ST.analyzeText("volkswagen golf 2015 model 07 abc 123 plakalı, 150 bin km. Bakımlı, tek elden, garaj arabası. Plaka 07 ABC 123.");
      assert.strictEqual(r.brand + r.model + r.year + r.details.plaka, "VolkswagenGolf201507 ABC 123");
      assert.ok(!/abc/i.test(ST.title(r) + ST.description(Object.assign({ kindLabel: "Otomobil" }, r), r.notes)), "plaka metne sızdı");
      assert.strictEqual(ST.analyzeText("opel astra 2016 model 90 hp 120 bin km").details.plaka, undefined);
      assert.strictEqual(ST.mergeAi(r, { details: { plaka: "34 XX 999" } }).details.plaka, "07 ABC 123");
      global.window = global; global.EMLAK = g.EMLAK; const V = require("../ai-studio.js").validate;
      const base = { kind: "otomobil", brand: "Volkswagen", model: "Golf", title: "Golf 07ABC123", description: "Temiz araç, 07 ABC 123 plakalı.", photos: [], warnings: [], features: [] };
      const a = V(Object.assign({}, base, { details: [{ key: "plaka", value: "07abc123" }] }), 1);
      assert.strictEqual(a.details.plaka, "07 ABC 123"); assert.ok(/ruhsat/.test(a.warnings[0])); assert.ok(!/abc/i.test(a.title + a.description), a.title + a.description);
      assert.strictEqual(V(Object.assign({}, base, { details: [{ key: "plaka", value: "07 A?C 1" }] }), 1).details.plaka, undefined);
      assert.strictEqual(V(Object.assign({}, base, { kind: "daire", details: [{ key: "plaka", value: "07ABC123" }] }), 1).details.plaka, undefined);
    });
    await t("ürün ve diğer: kiralık fiyattan tahmin edilmez, başlık satıcının cümlesi, açıklamada taşınmaz/araç kalıbı yok; brüt/net sırası; özet (describe) iddiasız; araç araması bölüm ipucuyla", async () => {
      const g = { console, Intl }; g.window = g; g.location = { protocol: "http:", search: "", hostname: "x" };
      g.localStorage = { getItem: () => null, setItem() {} }; g.document = { addEventListener() {} };
      require("vm").createContext(g);
      ["config", "data", "ai", "studio"].forEach((x) => require("vm").runInContext(fs.readFileSync(path.join(ROOT, "assets/" + x + ".js"), "utf8"), g));
      const ST = g.EMLAK.studio, AI = g.EMLAK.ai;
      const urun = (text) => { const r = ST.analyzeText(text, { segment: "diger" }); r.segment = "diger"; r.kindLabel = ST.kindLabel(r.kind) || "İlan"; return { r, title: ST.title(r), desc: ST.description(r, r.notes) }; };
      const a = urun("Bosch çamaşır makinesi 12.500 TL");
      assert.strictEqual(a.r.category, "satilik"); assert.strictEqual(a.title, "Bosch çamaşır makinesi"); assert.strictEqual(a.desc, "Bosch çamaşır makinesi.");
      assert.ok(!/kiral|randevu|konumunda|ilan ilanı|Manavgat/i.test(a.title + a.desc), a.title + " | " + a.desc);
      const b = urun("Az kullanılmış buzdolabı, garantisi sürüyor, Antalya Manavgat'tan elden teslim. Fiyat 15.000 TL. Tel 0532 111 22 33");
      assert.ok(b.title.length <= 70 && /^Az kullanılmış buzdolabı/.test(b.title) && !/15\.000|0532/.test(b.title + b.desc) && !/randevu/.test(b.desc), b.title + " | " + b.desc);
      assert.strictEqual(urun("Bosch çamaşır makinesi 12.500 TL. Az kullanıldı, elden teslim.").desc, "Bosch çamaşır makinesi. Az kullanıldı, elden teslim.");
      const c = urun("Kiralık jeneratör, günlük 2.000 TL");
      assert.strictEqual(c.r.category, "kiralik"); assert.ok(/^Kiralık jeneratör/.test(c.title), c.title);
      // kategori sonradan değişirse (kiralık → satılık) aynı işlevler yeni metni verir
      assert.ok(!/kiral/i.test(ST.title(Object.assign({}, a.r, { category: "satilik" }))));
      // taşınmazda fiyattan tahmin sürer (davranış değişmedi)
      assert.strictEqual(ST.analyzeText("Manavgat 2+1 daire 18.000 TL").category, "kiralik");
      // brüt / net: sayı anahtar sözcükten önce de sonra da yazılabilir
      const m2 = (x) => { const r = ST.analyzeText(x); return [r.m2, r.m2Net || 0].join("/"); };
      assert.deepStrictEqual(["3+1 daire 145 m2 brüt 130 net", "daire brüt 140 m2 net 120 m2", "daire 140 m2 brüt / 120 m2 net", "Manavgat 3+1 daire, brüt 140 net 120 m2, 3. kat"].map(m2), ["145/130", "140/120", "140/120", "140/120"]);
      assert.deepStrictEqual([ST.normalizePlaka("07abc123"), ST.normalizePlaka("abc"), ST.normalizePlaka("34 XY 99")], ["07 ABC 123", "", "34 XY 99"]);
      // describe(): yalnız girilen alanlar; sıfat, iddia, çağrı yok
      const d1 = AI.describe({ id: "EA1", segment: "emlak", kind: "daire", kindLabel: "Daire", category: "satilik", city: "Antalya", district: "Manavgat", m2: 140, rooms: "3+1", age: 4, heating: "Kombi (Doğalgaz)", features: ["Asansör"], price: 4750000 });
      const d2 = AI.describe({ id: "EA2", segment: "vasita", kindLabel: "Otomobil", category: "satilik", city: "Antalya", district: "Manavgat", brand: "Volkswagen", model: "Golf", year: 2016, km: 120000, fuel: "Dizel", gear: "Otomatik", price: 900000 });
      const d3 = AI.describe({ id: "EA3", segment: "emlak", kind: "arsa", kindLabel: "Arsa", category: "satilik", city: "Antalya", district: "Manavgat", m2: 500, price: 1 });
      for (const d of [d1, d2, d3]) assert.ok(!/merkezi|yatırım|bakımlı|konfor|hemen|iletişime|ulaşım|okul|fırsat|piyasa|yapay zekâ|randevu|uygundur/i.test(d), d);
      assert.ok(/140 m²/.test(d1) && /3\+1/.test(d1) && /bina yaşı 4/.test(d1) && /Asansör/.test(d1) && /2016 Volkswagen Golf/.test(d2) && /120\.000 km/.test(d2) && /dizel/.test(d2) && /500 m² yüz ölçümü/.test(d3), [d1, d2, d3].join(" | "));
      assert.ok(!/ km/.test(AI.describe({ segment: "vasita", category: "satilik", city: "Antalya", district: "Manavgat", brand: "Fiat", model: "Egea", year: 2020, km: 0 })), "0 km (boş bırakılmış) iddia olarak yazıldı");
      const q = AI.parseQuery("2015 model üstü dizel otomatik", "vasita");
      assert.deepStrictEqual([q.segment, q.minYear, q.fuel, q.gear, AI.parseQuery("2015 model üstü dizel otomatik").segment, AI.parseQuery("3+1 daire", "vasita").segment], ["vasita", 2015, "Dizel", "Otomatik", undefined, "emlak"]);
    });
    await t("KVKK metni kullanılan modelle uyumlu (saklama gerektiren modele geçilirse metin de değişmeli)", async () => {
      const src = fs.readFileSync(path.join(ROOT, "ai-studio.js"), "utf8") + fs.readFileSync(path.join(ROOT, "ai-denetim.js"), "utf8");
      if (/varsayılan olarak saklanmaz/.test(fs.readFileSync(path.join(ROOT, "kvkk.html"), "utf8"))) assert.ok(!/claude-(?:opus-5-6|fable|mythos)/.test(src));
    });
    console.log(`\n${n} test geçti.`);
  } catch (e) { console.error("  ✗", e); code = 1; }
  srv.kill(); stub.close(); process.exit(code);
})();
