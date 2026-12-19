/**
 * İlan AI — QR üretici testi:  node tests/qr.test.js  (npm test içinde)
 * Node'da yapısal denetim: boyut/sürüm, bulucu kalıplar, zamanlama, biçim bilgisi (BCH), karanlık modül, belirlilik, sınırlar.
 * İsteğe bağlı BAĞIMSIZ ÇÖZÜCÜ denetimi: QR_DECODER_PY=<zxing-cpp kurulu python> verilirse kodlar PGM'ye çizilip çözülür
 * (kurulum: tools/qr-dogrula.py başlığı). Verilmezse bu adım "atlandı" yazar — QR ancak çözücüyle doğrulanmış sayılır.
 */
"use strict";
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const qr = require("../assets/qr.js");

let passed = 0;
const failures = [];
function t(name, fn) {
  try { fn(); passed++; console.log("  ✓ " + name); }
  catch (e) { failures.push(name); console.log("  ✗ " + name + "\n      " + (e && e.message)); }
}
console.log("İlan AI QR testi");

// Sürüm başına bayt kapasitesi (hata düzeltme M, bayt kipi): 1:14 2:26 3:42 4:62 5:84 6:106 7:122 8:152 9:180 10:213
const CAP = [0, 14, 26, 42, 62, 84, 106, 122, 152, 180, 213];
const URLS = [
  "https://www.ilanai.info/",
  "https://www.ilanai.info/ilan.html?id=EAMW37WSDD82EB&k=qr",
  "https://www.ilanai.info/magaza.html?u=UMJ8K2LX3A4F&k=kopya",
  "https://www.ilanai.info/manavgat-satilik-villa",
  "https://www.ilanai.info/ilanlar.html?city=Antalya&district=Manavgat&category=satilik&kind=villa&minPrice=3000000&maxPrice=9000000&rooms=4%2B1&k=wa",
  "https://www.ilanai.info/ilan.html?id=EAMTR2WE9E7AB3&k=paylas#galeri-ve-aciklama-bolumu-icin-cok-uzun-bir-baglanti-metni-deneme-0123456789",
  "Türkçe karakterli: çğıöşü ÇĞİÖŞÜ https://www.ilanai.info/ilan.html?id=EA1",
];
const bitsOf = (q, pts) => pts.reduce((v, [x, y], i) => v | ((q.modules[y][x] ? 1 : 0) << i), 0);

t("sürüm seçimi: her sürümün kapasite sınırında doğru sürüm, bir bayt fazlası bir üst sürüm", () => {
  for (let v = 1; v <= 10; v++) {
    assert.strictEqual(qr.encode("a".repeat(CAP[v])).version, v, "v" + v + " sınırı");
    if (v < 10) assert.strictEqual(qr.encode("a".repeat(CAP[v] + 1)).version, v + 1, "v" + v + " + 1 bayt");
  }
  assert.throws(() => qr.encode("a".repeat(214)), /çok uzun/);
  assert.strictEqual(qr.maxBytes, 213);
});
t("boyut = 17 + 4×sürüm, bulucu kalıplar üç köşede, zamanlama çizgisi, koyu modül", () => {
  for (const u of URLS) {
    const q = qr.encode(u), n = q.size;
    assert.strictEqual(n, 17 + 4 * q.version);
    assert.strictEqual(q.modules.length, n);
    q.modules.forEach((row) => assert.strictEqual(row.length, n));
    for (const [ox, oy] of [[0, 0], [n - 7, 0], [0, n - 7]]) {
      for (let dy = 0; dy < 7; dy++) for (let dx = 0; dx < 7; dx++) {
        const edge = dx === 0 || dx === 6 || dy === 0 || dy === 6, core = dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4;
        assert.strictEqual(q.modules[oy + dy][ox + dx], edge || core, "bulucu " + ox + "," + oy + " (" + dx + "," + dy + ")");
      }
    }
    for (let i = 8; i < n - 8; i++) { assert.strictEqual(q.modules[6][i], i % 2 === 0); assert.strictEqual(q.modules[i][6], i % 2 === 0); }
    assert.strictEqual(q.modules[n - 8][8], true, "koyu modül");
  }
});
t("biçim bilgisi: iki kopya aynı, BCH geçerli, maske ve hata düzeltme düzeyi M ile uyumlu", () => {
  for (const u of URLS) {
    const q = qr.encode(u), n = q.size;
    const a = bitsOf(q, [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]]);
    const b = bitsOf(q, [[n - 1, 8], [n - 2, 8], [n - 3, 8], [n - 4, 8], [n - 5, 8], [n - 6, 8], [n - 7, 8], [n - 8, 8], [8, n - 7], [8, n - 6], [8, n - 5], [8, n - 4], [8, n - 3], [8, n - 2], [8, n - 1]]);
    assert.strictEqual(a, b, "iki biçim kopyası farklı");
    const data = (a ^ 0x5412) >>> 10;
    assert.strictEqual(data >>> 3, 0, "hata düzeltme düzeyi M (00) değil");
    assert.strictEqual(data & 7, q.mask);
    let rem = data; for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    assert.strictEqual(((data << 10) | rem) ^ 0x5412, a, "BCH tutmuyor");
  }
});
t("sürüm ≥ 7: sürüm bilgisi iki kopyada tutarlı ve BCH geçerli", () => {
  const q = qr.encode("a".repeat(CAP[8])), n = q.size;
  let a = 0, b = 0;
  for (let i = 0; i < 18; i++) { a |= (q.modules[Math.floor(i / 3)][n - 11 + (i % 3)] ? 1 : 0) << i; b |= (q.modules[n - 11 + (i % 3)][Math.floor(i / 3)] ? 1 : 0) << i; }
  assert.strictEqual(a, b); assert.strictEqual(a >>> 12, 8);
  let rem = 8; for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  assert.strictEqual((8 << 12) | rem, a);
});
t("belirli: aynı metin aynı matris; farklı metin farklı matris; SVG biçimi", () => {
  const u = URLS[1];
  assert.deepStrictEqual(qr.encode(u).modules, qr.encode(u).modules);
  assert.notDeepStrictEqual(qr.encode(u).modules, qr.encode(u + "x").modules);
  const s = qr.svg(u);
  assert.ok(/^<svg [^>]*viewBox="0 0 \d+ \d+"/.test(s) && s.includes("<path") && s.includes('fill="#000000"') && s.includes('fill="#ffffff"'));
  assert.ok(!/<script|onload|href=/i.test(s), "SVG betik/bağlantı taşımamalı");
});
t("Türkçe karakter UTF-8 bayt olarak kodlanır (kapasite bayt cinsinden)", () => {
  assert.strictEqual(qr.encode("ç".repeat(7)).version, 1);      // 14 bayt
  assert.strictEqual(qr.encode("ç".repeat(8)).version, 2);      // 16 bayt
});

// ── Bağımsız çözücü (isteğe bağlı) ──
const py = process.env.QR_DECODER_PY;
if (!py) console.log("  - bağımsız çözücü denetimi ATLANDI (QR_DECODER_PY yok): QR kodların okunabilirliği bu çalışmada doğrulanmadı");
else t("bağımsız çözücü (zxing-cpp) her kodu aynı metne çözer", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qr-")), list = path.join(dir, "u.json");
  const all = URLS.concat(["A", "https://www.ilanai.info/ilanlar.html?q=Manavgat%27ta+5+milyon+alt%C4%B1+deniz+manzarali+3%2B1+daire&sort=price-asc&page=3&k=paylas&utm=x1234567890abcdefghij"]);
  fs.writeFileSync(list, JSON.stringify(all));
  all.forEach((u, i) => {
    const q = qr.encode(u), b = 4, S = q.size + 2 * b, sc = 8, W = S * sc, buf = Buffer.alloc(W * W, 255);
    for (let y = 0; y < q.size; y++) for (let x = 0; x < q.size; x++) if (q.modules[y][x]) for (let dy = 0; dy < sc; dy++) for (let dx = 0; dx < sc; dx++) buf[((y + b) * sc + dy) * W + (x + b) * sc + dx] = 0;
    fs.writeFileSync(path.join(dir, i + ".pgm"), Buffer.concat([Buffer.from(`P5\n${W} ${W}\n255\n`), buf]));
  });
  const r = spawnSync(py, ["-I", path.join(__dirname, "..", "tools", "qr-dogrula.py"), dir, list], { encoding: "utf8" });
  fs.rmSync(dir, { recursive: true, force: true });
  assert.strictEqual(r.status, 0, "çözücü başarısız:\n" + r.stdout + r.stderr);
});

console.log(`\n${passed} geçti, ${failures.length} başarısız`);
process.exit(failures.length ? 1 : 0);
