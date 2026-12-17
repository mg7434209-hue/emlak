/**
 * İlan AI — renk rolü kontrast testi:  node tests/kontrast.test.js  (npm test içinde; tarayıcı gerekmez)
 * `assets/style.css` içindeki iki palet bloğunu (`:root` ve `html[data-theme="dark"]`) okur, `var()` takma
 * adlarını çözer ve rol çiftlerinin WCAG kontrastını denetler: metin çiftleri ≥ 4,5:1, form alanı sınırı ≥ 3:1.
 * Palete yeni rol eklersen çiftini aşağıdaki listeye de ekle.  `--liste` bağımsız değişkeni oranları yazar.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const assert = require("assert");

const CSS = fs.readFileSync(path.join(__dirname, "..", "assets", "style.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

// Bir seçicinin İLK bloğundaki `--ad: değer;` bildirimlerini döndürür
function block(selector) {
  const i = CSS.indexOf(selector + " {");
  assert.ok(i >= 0, "palet bloğu bulunamadı: " + selector);
  const body = CSS.slice(CSS.indexOf("{", i) + 1, CSS.indexOf("}", i));
  const out = {};
  body.replace(/(--[\w-]+)\s*:\s*([^;]+);/g, (m, k, v) => { out[k] = v.trim(); return m; });
  return out;
}
const LIGHT = block(":root");
const DARK = Object.assign({}, LIGHT, block('html[data-theme="dark"]'));   // koyu tema açık temadan devralır

function resolve(vars, name, depth) {
  const v = vars[name];
  assert.ok(v, name + " tanımlı değil");
  const m = v.match(/^var\((--[\w-]+)\)$/);
  if (m) { assert.ok((depth || 0) < 8, name + " döngüsel takma ad"); return resolve(vars, m[1], (depth || 0) + 1); }
  return v;
}
function rgb(hex) {
  let h = String(hex).trim().toLowerCase();
  assert.ok(/^#([0-9a-f]{3}|[0-9a-f]{6})$/.test(h), "hex renk bekleniyordu: " + hex);
  h = h.slice(1); if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}
function luminance(hex) {
  const [r, g, b] = rgb(hex).map((c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

// [ön renk, zemin, en az oran, ne için]
const PAIRS = [
  ["--text", "--bg", 4.5, "gövde metni"],
  ["--text", "--surface", 4.5, "kart metni"],
  ["--text", "--surface-2", 4.5, "nötr çip (satıcı beyanı, sırada)"],
  ["--muted", "--bg", 4.5, "ikincil metin"],
  ["--muted", "--surface", 4.5, "kartta ikincil metin"],
  ["--on-color", "--primary", 4.5, "ana düğme yazısı"],
  ["--on-color", "--cta", 4.5, "İlan Ver düğmesi yazısı"],
  ["--on-color", "--over", 4.5, "geri dönüşsüz işlem düğmesi yazısı"],
  ["--verified", "--verified-bg", 4.5, "resmî kayıt / tamam çipi"],
  ["--verified", "--surface", 4.5, "EİDS rozeti"],
  ["--ai", "--ai-bg", 4.5, "AI çıkarımı çipi"],
  ["--ai", "--surface", 4.5, "kartta AI metni"],
  ["--over", "--danger-bg", 4.5, "durdu çipi / hata"],
  ["--over", "--surface", 4.5, "kartta hata metni"],
  ["--primary", "--info-bg", 4.5, "sizde çipi"],
  ["--primary", "--surface", 4.5, "bağlantı, hayalet düğme"],
  ["--border-strong", "--surface", 3, "form alanı sınırı (WCAG 1.4.11)"],
];

let passed = 0; const failures = [];
const liste = process.argv.includes("--liste");
console.log("İlan AI kontrast testi (assets/style.css palet blokları)");
for (const [tema, vars] of [["açık", LIGHT], ["koyu", DARK]]) {
  for (const [fg, bg, min, what] of PAIRS) {
    const name = `${tema}: ${fg} / ${bg} ≥ ${min} (${what})`;
    try {
      const r = contrast(resolve(vars, fg), resolve(vars, bg));
      if (liste) console.log(`    ${tema.padEnd(5)} ${fg.padEnd(16)} ${bg.padEnd(14)} ${r.toFixed(2)}:1`);
      assert.ok(r >= min, `${r.toFixed(2)}:1 (${resolve(vars, fg)} / ${resolve(vars, bg)})`);
      passed++;
    } catch (e) { failures.push(name); console.log("  ✗ " + name + "\n      " + (e && e.message)); }
  }
}
console.log(`\n${passed} geçti, ${failures.length} başarısız`);
process.exit(failures.length ? 1 : 0);
