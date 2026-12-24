/**
 * İlan AI — JSON veri dosyaları için güvenli okuma / yazma (yalnız sunucu; `/depo.js` servis edilmez).
 *
 * NEDEN (23 Ara 2026 denetimi): eskiden okunamayan her dosya "ilk kurulum" sayılıyordu. listings.json yarım kalsa sunucu
 * tohum veriyle açılıp dosyanın ÜSTÜNE yazıyor, users.json boşalsa üyeler siliniyor, ardından fotoğraf süpürücüsü
 * "sahipsiz" diye fotoğrafları da siliyordu. Kural artık şu:
 *   - Dosya YOKSA (ENOENT) ve yedeği de yoksa → ilk kurulum (firstRun()).
 *   - Dosya var ama okunamıyorsa → bozuk dosyanın kopyası backups/ altına alınır, bir önceki sürüm (.bak) yüklenir.
 *   - .bak da okunamıyorsa → HİÇBİR ŞEYİN ÜSTÜNE YAZILMAZ, sunucu açılmaz (hata fırlatılır).
 * Yazma: geçici dosya + fsync + (eski sürüm → .bak) + yeniden adlandırma. Yarıda kesilen yazma asıl dosyayı bozmaz.
 */
"use strict";
const fs = require("fs");
const path = require("path");

const recovered = [];
const noRotate = new Set(); // bu açılışta okunamayan dosyalar: ilk yazımda .bak'a kopyalanmaz (sağlam yedeğin üstüne bozuk dosya yazılmasın)   // bu açılışta yedekten kurtarılan dosyalar (ad listesi): sunucu fotoğraf süpürmesini atlar, yöneticiye uyarı gösterir

function keepBad(file) {
  try {
    const dir = path.join(path.dirname(file), "backups");
    fs.mkdirSync(dir, { recursive: true });
    const to = path.join(dir, path.basename(file) + ".bozuk-" + new Date().toISOString().replace(/[:.]/g, "-"));
    fs.copyFileSync(file, to);
    return to;
  } catch (e) { return ""; }
}

function parseFile(file, check) {
  const text = fs.readFileSync(file, "utf8");
  // Bomboş dosyada kaybedilecek veri yoktur: "dosya yok" gibi ele alınır (yedeği varsa yedek yüklenir, yoksa ilk kurulum).
  if (!text.trim()) { const e = new Error("dosya boş"); e.code = "ENOENT"; throw e; }
  const v = JSON.parse(text);
  if (check && !check(v)) throw new Error("beklenen biçimde değil");
  return v;
}

/**
 * read(file, firstRun, check?) → veri.
 * firstRun: dosya hiç yokken çağrılır (ilk kurulum). check: biçim denetimi (ör. Array.isArray).
 */
function read(file, firstRun, check) {
  const bak = file + ".bak";
  let err = null;
  try { return parseFile(file, check); } catch (e) { err = e; }
  const missing = err && err.code === "ENOENT";
  if (missing && !fs.existsSync(bak)) return firstRun();
  const name = path.basename(file);
  const kept = missing ? "" : keepBad(file);
  try {
    const v = parseFile(bak, check);
    recovered.push(name);
    noRotate.add(file);
    // Ayrıştırma hatasının metni dosyadan birkaç karakter alıntılar (üye verisi olabilir): günlüğe YAZILMAZ.
    console.error("VERİ UYARISI: " + name + (missing ? " bulunamadı" : " okunamadı") +
      "; bir önceki sürüm (" + name + ".bak) yüklendi." + (kept ? " Bozuk dosyanın kopyası: backups/" + path.basename(kept) : ""));
    return v;
  } catch (e2) {
    const fatal = new Error("VERİ DOSYASI OKUNAMADI: " + name + " ve yedeği (" + name + ".bak) okunamıyor. Dosyanın üstüne YAZILMADI; sunucu açılmıyor." +
      (kept ? " Bozuk dosyanın kopyası: backups/" + path.basename(kept) + "." : "") + " DATA_DIR içindeki dosyayı onarın ya da yönetici yedeğinden geri yükleyin.");
    fatal.code = "DEPO_OKUNAMADI";
    throw fatal;
  }
}

/** write(file, text, {mode}) — atomik; bir önceki sürüm <file>.bak olarak kalır. */
function write(file, text, opts) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + ".tmp";
  const fd = fs.openSync(tmp, "w", (opts && opts.mode) || 0o644);
  try { fs.writeFileSync(fd, text); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  // Önce KOPYA, sonra tek yeniden adlandırma: araya çökme girse de asıl dosya hep yerindedir (iki yeniden adlandırma arasında dosyasız kalınıyordu).
  if (noRotate.has(file)) noRotate.delete(file);
  else { try { fs.copyFileSync(file, file + ".bak"); } catch (e) { if (e.code !== "ENOENT") throw e; } }
  fs.renameSync(tmp, file);
}

module.exports = { read, write, recovered };
