/**
 * İlan AI — QR kod üretici (bağımlılıksız; yalnız Hesabım sayfası yükler).
 * Bayt kipi (UTF-8), hata düzeltme düzeyi M, sürüm 1–10 (en çok 213 bayt; ~120 karakterlik adres için fazlasıyla yeter).
 * Okuyucu uyumluluğu bağımsız bir çözücüyle denendi (docs/uyelik-yonetim.md "BÜYÜME › QR"); yapısal testi tests/qr.test.js.
 *
 *   EMLAK.qr.encode(metin) → { version, size, mask, modules: boolean[][] }   (modules[y][x], true = koyu)
 *   EMLAK.qr.svg(metin, { border }) → SVG metni (siyah üzerine beyaz; tarayıcının tema renginden BAĞIMSIZ: baskıda okunabilmesi şart)
 */
(function () {
  "use strict";

  // Hata düzeltme M (sürüm 1..10): blok başına EC kod sözcüğü ve blok sayısı
  var ECC_PER_BLOCK = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
  var NUM_BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
  var MAX_VERSION = 10;
  var ECC_FORMAT_BITS = 0;   // M

  function rawDataModules(ver) {
    var r = (16 * ver + 128) * ver + 64;
    if (ver >= 2) {
      var na = Math.floor(ver / 7) + 2;
      r -= (25 * na - 10) * na - 55;
      if (ver >= 7) r -= 36;
    }
    return r;
  }
  function dataCodewords(ver) {
    return Math.floor(rawDataModules(ver) / 8) - ECC_PER_BLOCK[ver] * NUM_BLOCKS[ver];
  }

  // ── GF(256) / Reed–Solomon ──
  function gfMul(x, y) {
    var z = 0;
    for (var i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; }
    return z & 0xff;
  }
  function rsDivisor(deg) {
    var res = [], i, j;
    for (i = 0; i < deg - 1; i++) res.push(0);
    res.push(1);
    var root = 1;
    for (i = 0; i < deg; i++) {
      for (j = 0; j < res.length; j++) { res[j] = gfMul(res[j], root); if (j + 1 < res.length) res[j] ^= res[j + 1]; }
      root = gfMul(root, 0x02);
    }
    return res;
  }
  function rsRemainder(data, divisor) {
    var res = divisor.map(function () { return 0; });
    data.forEach(function (b) {
      var f = b ^ res.shift();
      res.push(0);
      divisor.forEach(function (c, i) { res[i] ^= gfMul(c, f); });
    });
    return res;
  }

  function utf8(str) {
    var out = [], enc = unescape(encodeURIComponent(String(str)));
    for (var i = 0; i < enc.length; i++) out.push(enc.charCodeAt(i));
    return out;
  }
  var bit = function (x, i) { return ((x >>> i) & 1) !== 0; };

  function encode(text) {
    var bytes = utf8(text), ver, i;
    for (ver = 1; ver <= MAX_VERSION; ver++) {
      var countBits = ver < 10 ? 8 : 16;
      if (4 + countBits + bytes.length * 8 <= dataCodewords(ver) * 8) break;
    }
    if (ver > MAX_VERSION) throw new Error("QR: metin çok uzun (en çok 213 bayt)");
    var size = ver * 4 + 17;

    // 1) veri bitleri: kip 0100, sayaç, baytlar, bitiriş, dolgu 0xEC/0x11
    var bits = [];
    var put = function (val, len) { for (var k = len - 1; k >= 0; k--) bits.push((val >>> k) & 1); };
    put(4, 4); put(bytes.length, ver < 10 ? 8 : 16);
    bytes.forEach(function (b) { put(b, 8); });
    var cap = dataCodewords(ver) * 8;
    put(0, Math.min(4, cap - bits.length));
    put(0, (8 - (bits.length % 8)) % 8);
    for (var pad = 0xec; bits.length < cap; pad ^= 0xec ^ 0x11) put(pad, 8);
    var data = [];
    for (i = 0; i < bits.length; i += 8) { var v = 0; for (var k2 = 0; k2 < 8; k2++) v = (v << 1) | bits[i + k2]; data.push(v); }

    // 2) bloklara böl, Reed–Solomon, araya sok
    var nb = NUM_BLOCKS[ver], eccLen = ECC_PER_BLOCK[ver];
    var rawCw = Math.floor(rawDataModules(ver) / 8);
    var numShort = nb - (rawCw % nb), shortLen = Math.floor(rawCw / nb);
    var blocks = [], div = rsDivisor(eccLen), pos = 0;
    for (i = 0; i < nb; i++) {
      var dat = data.slice(pos, pos + shortLen - eccLen + (i < numShort ? 0 : 1));
      pos += dat.length;
      var ecc = rsRemainder(dat, div);
      if (i < numShort) dat.push(0);
      blocks.push(dat.concat(ecc));
    }
    var all = [];
    for (i = 0; i < blocks[0].length; i++) {
      blocks.forEach(function (blk, j) { if (i !== shortLen - eccLen || j >= numShort) all.push(blk[i]); });
    }

    // 3) matris: işlev kalıpları, veri yerleşimi
    var modules = [], isFn = [], y, x;
    for (y = 0; y < size; y++) { modules.push(new Array(size).fill(false)); isFn.push(new Array(size).fill(false)); }
    var setFn = function (px, py, dark) { modules[py][px] = dark; isFn[py][px] = true; };
    for (i = 0; i < size; i++) { setFn(6, i, i % 2 === 0); setFn(i, 6, i % 2 === 0); }
    var finder = function (cx, cy) {
      for (var dy = -4; dy <= 4; dy++) for (var dx = -4; dx <= 4; dx++) {
        var d = Math.max(Math.abs(dx), Math.abs(dy)), px = cx + dx, py = cy + dy;
        if (px >= 0 && px < size && py >= 0 && py < size) setFn(px, py, d !== 2 && d !== 4);
      }
    };
    finder(3, 3); finder(size - 4, 3); finder(3, size - 4);
    var alignPos = [];
    if (ver > 1) {
      var na = Math.floor(ver / 7) + 2, step = Math.ceil((ver * 4 + 4) / (na * 2 - 2)) * 2;
      alignPos = [6];
      for (var p = size - 7; alignPos.length < na; p -= step) alignPos.splice(1, 0, p);
    }
    alignPos.forEach(function (ax, ia) {
      alignPos.forEach(function (ay, ib) {
        if ((ia === 0 && ib === 0) || (ia === 0 && ib === alignPos.length - 1) || (ia === alignPos.length - 1 && ib === 0)) return;
        for (var dy = -2; dy <= 2; dy++) for (var dx = -2; dx <= 2; dx++) setFn(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      });
    });
    var drawFormat = function (mask) {
      var d = (ECC_FORMAT_BITS << 3) | mask, rem = d;
      for (var q = 0; q < 10; q++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
      var fb = ((d << 10) | rem) ^ 0x5412, n;
      for (n = 0; n <= 5; n++) setFn(8, n, bit(fb, n));
      setFn(8, 7, bit(fb, 6)); setFn(8, 8, bit(fb, 7)); setFn(7, 8, bit(fb, 8));
      for (n = 9; n < 15; n++) setFn(14 - n, 8, bit(fb, n));
      for (n = 0; n < 8; n++) setFn(size - 1 - n, 8, bit(fb, n));
      for (n = 8; n < 15; n++) setFn(8, size - 15 + n, bit(fb, n));
      setFn(8, size - 8, true);
    };
    drawFormat(0);   // alanı ayır (maske seçilince yeniden yazılır)
    if (ver >= 7) {
      var rv = ver;
      for (i = 0; i < 12; i++) rv = (rv << 1) ^ ((rv >>> 11) * 0x1f25);
      var vb = (ver << 12) | rv;
      for (i = 0; i < 18; i++) { var col = bit(vb, i), a = size - 11 + (i % 3), b = Math.floor(i / 3); setFn(a, b, col); setFn(b, a, col); }
    }
    var bi = 0;
    for (var right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (var vert = 0; vert < size; vert++) {
        for (var j = 0; j < 2; j++) {
          x = right - j;
          var upward = ((right + 1) & 2) === 0;
          y = upward ? size - 1 - vert : vert;
          if (!isFn[y][x] && bi < all.length * 8) { modules[y][x] = bit(all[bi >>> 3], 7 - (bi & 7)); bi++; }
        }
      }
    }

    // 4) en düşük cezalı maske
    var MASKS = [
      function (px, py) { return (px + py) % 2 === 0; },
      function (px, py) { return py % 2 === 0; },
      function (px) { return px % 3 === 0; },
      function (px, py) { return (px + py) % 3 === 0; },
      function (px, py) { return (Math.floor(px / 3) + Math.floor(py / 2)) % 2 === 0; },
      function (px, py) { return ((px * py) % 2) + ((px * py) % 3) === 0; },
      function (px, py) { return (((px * py) % 2) + ((px * py) % 3)) % 2 === 0; },
      function (px, py) { return ((((px + py) % 2) + ((px * py) % 3)) % 2) === 0; },
    ];
    var applyMask = function (m) { for (var yy = 0; yy < size; yy++) for (var xx = 0; xx < size; xx++) if (!isFn[yy][xx] && MASKS[m](xx, yy)) modules[yy][xx] = !modules[yy][xx]; };
    var penalty = function () {
      var score = 0, yy, xx, run, line, dark = 0;
      var scanLine = function (get) {
        var s = "", prev = null;
        run = 0;
        for (var t = 0; t < size; t++) {
          var c = get(t);
          s += c ? "1" : "0";
          if (c === prev) { run++; if (run === 5) score += 3; else if (run > 5) score++; } else { prev = c; run = 1; }
        }
        var f = s.match(/10111010000|00001011101/g);
        if (f) score += f.length * 40;
      };
      for (yy = 0; yy < size; yy++) { line = modules[yy]; scanLine(function (t) { return line[t]; }); }
      for (xx = 0; xx < size; xx++) scanLine(function (t) { return modules[t][xx]; });
      for (yy = 0; yy < size - 1; yy++) for (xx = 0; xx < size - 1; xx++) {
        var c0 = modules[yy][xx];
        if (c0 === modules[yy][xx + 1] && c0 === modules[yy + 1][xx] && c0 === modules[yy + 1][xx + 1]) score += 3;
      }
      for (yy = 0; yy < size; yy++) for (xx = 0; xx < size; xx++) if (modules[yy][xx]) dark++;
      var total = size * size, k3 = Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1;
      return score + Math.max(0, k3) * 10;
    };
    var best = 0, bestPen = Infinity, m;
    for (m = 0; m < 8; m++) {
      applyMask(m); drawFormat(m);
      var pen = penalty();
      if (pen < bestPen) { best = m; bestPen = pen; }
      applyMask(m);   // geri al
    }
    applyMask(best); drawFormat(best);
    return { version: ver, size: size, mask: best, modules: modules };
  }

  function svg(text, opt) {
    var q = encode(text), border = opt && opt.border != null ? opt.border : 4, n = q.size + border * 2, d = [], x, y;
    for (y = 0; y < q.size; y++) for (x = 0; x < q.size; x++) if (q.modules[y][x]) d.push("M" + (x + border) + " " + (y + border) + "h1v1h-1z");
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + n + " " + n + '" width="' + n * 8 + '" height="' + n * 8 + '" shape-rendering="crispEdges" role="img" aria-label="QR kod">' +
      '<rect width="' + n + '" height="' + n + '" fill="#ffffff"/><path d="' + d.join("") + '" fill="#000000"/></svg>';
  }

  var api = { encode: encode, svg: svg, maxBytes: dataCodewords(MAX_VERSION) - 3 };
  if (typeof window !== "undefined") { window.EMLAK = window.EMLAK || {}; window.EMLAK.qr = api; }
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})();
