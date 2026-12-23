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
      res.end(JSON.stringify({ id: "m", type: "message", role: "assistant", model: "claude-opus-5-6", stop_reason: api.stop, stop_sequence: null,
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

    await t("uyarı onaylanmadan (ok:true yok) 403 ve sağlayıcıya HİÇ istek yok", async () => {
      const r = await post("api/ai/studio", { text, images: [PX], hints }, h);
      assert.strictEqual(r.s, 403); assert.strictEqual(r.j.consent, true); assert.strictEqual(api.bodies.length, 0);
    });
    await t("kişisel veri sağlayıcıya gitmez; ilan bilgisi (fiyat, m², konum) gider", async () => {
      const r = await post("api/ai/studio", { text, images: [PX], hints, ok: true }, h);
      assert.strictEqual(r.s, 200, JSON.stringify(r.j)); assert.strictEqual(api.bodies.length, 1);
      const b = JSON.parse(api.bodies[0]), sent = JSON.stringify(b.messages);
      ["7654321", "0532 111", "05321112233", "ornek.com", "10000000146", "0006 1005", "ABC 123", "34 XY 99", "Ali Veli"].forEach((x) => assert.ok(!sent.includes(x), "SIZINTI: " + x));
      ["4.750.000", "140 m2", "Sarılar", "1.250", "katNo", "4750000", "[telefon]", "[numara]"].forEach((x) => assert.ok(sent.includes(x), "eksik: " + x));
      assert.strictEqual(b.model, "claude-opus-5-6"); assert.strictEqual(b.fallbacks, "default");
      assert.ok(!("thinking" in b) && !("temperature" in b));
    });
    await t("maske işareti ilan metnine sızmaz", async () => {
      const r = await post("api/ai/studio", { text, images: [], hints, ok: true }, h);
      assert.ok(!/\[telefon\]/.test(r.j.result.description), r.j.result.description);
    });
    await t("şemaya uymayan (yarım) yanıt kullanılmaz", async () => {
      api.stop = "schema_enforcement_failed";
      const r = await post("api/ai/studio", { text, images: [], hints, ok: true }, h);
      assert.strictEqual(r.s, 502); assert.ok(!r.j.result);
    });
    await t("saklama süresi uyarıda ve KVKK metninde aynı", async () => {
      const cfg = fs.readFileSync(path.join(ROOT, "assets/config.js"), "utf8"), kvkk = fs.readFileSync(path.join(ROOT, "kvkk.html"), "utf8");
      assert.ok(/aiConfirm:.*en az 30 gün saklanır/.test(cfg)); assert.ok(/en az 30 gün saklar/.test(kvkk)); assert.ok(!/sağlayıcıda saklanmaz/.test(kvkk));
    });
    console.log(`\n${n} test geçti.`);
  } catch (e) { console.error("  ✗", e); code = 1; }
  srv.kill(); stub.close(); process.exit(code);
})();
