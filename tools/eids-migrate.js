#!/usr/bin/env node
"use strict";
/**
 * EİDS geçişi: EİDS onayı OLMADAN yayında duran eski ilanları "beklemede"ye alır.
 *
 *   node tools/eids-migrate.js [--uygula] [--data=<DATA_DIR>]
 *
 * Varsayılan DRY-RUN (hiçbir şey yazmaz). Hedef: listings.json içinde status "active" olup
 * eidsCheck.state "ONAYLI" OLMAYAN ilanlar. --uygula ile önce <DATA_DIR>/backups/listings-<zaman>.json
 * yedeği alınır, sonra bu ilanlar status "pending" yapılır ve legacy + eidsCheck alanları yazılır.
 * HİÇBİR ilan silinmez; ikinci çalıştırmada değişiklik 0'dır (hedef ilan kalmaz).
 *
 * DİKKAT: sunucu ilanları bellekte tutar ve dosyanın üstüne yazar. --uygula'yı sunucu KAPALIYKEN
 * çalıştırın (ya da hemen ardından yeniden başlatın); yoksa değişiklik ezilebilir.
 */
const fs = require("fs");
const path = require("path");

const STATE = "DOGRULAMA_GEREKLI";
const MESSAGE = "İlanınızın yeniden yayınlanması için EİDS yetki doğrulaması gerekiyor.";

/**
 * run({ dataDir, apply = false, now = Date.now }) →
 *   { ok:true, apply, total, count, ids, changed, backup } | { ok:false, error }
 * count/ids: hedef ilanlar · changed: bu çalıştırmada gerçekten değiştirilen ilan sayısı (dry-run'da 0).
 */
function run(opts) {
  const o = opts || {};
  const dataDir = o.dataDir || process.env.DATA_DIR || path.join(__dirname, "..", "data");
  const apply = o.apply === true;
  const nowMs = typeof o.now === "function" ? o.now() : (typeof o.now === "number" ? o.now : Date.now());
  const file = path.join(dataDir, "listings.json");

  let rawText, list;
  try { rawText = fs.readFileSync(file, "utf8"); } catch (e) { return { ok: false, error: "listings.json okunamadı: " + file }; }
  try { list = JSON.parse(rawText); } catch (e) { return { ok: false, error: "listings.json geçerli JSON değil; dosyaya dokunulmadı." }; }
  if (!Array.isArray(list)) return { ok: false, error: "listings.json bir ilan dizisi değil; dosyaya dokunulmadı." };

  const targets = list.filter((l) => l && typeof l === "object" && l.status === "active" && !(l.eidsCheck && l.eidsCheck.state === "ONAYLI"));
  const ids = targets.map((l) => String(l.id));
  const res = { ok: true, apply, total: list.length, count: targets.length, ids, changed: 0, backup: null };
  if (!apply || !targets.length) return res;

  // 1) Yedek: dosyanın bayt bayt kopyası (aynı ada asla yazılmaz).
  const dir = path.join(dataDir, "backups");
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date(nowMs).toISOString().replace(/[:.]/g, "-");
  let backup = path.join(dir, "listings-" + stamp + ".json");
  for (let n = 2; fs.existsSync(backup); n++) backup = path.join(dir, "listings-" + stamp + "-" + n + ".json");
  fs.writeFileSync(backup, rawText, { flag: "wx" });
  if (fs.readFileSync(backup, "utf8") !== rawText) return { ok: false, error: "Yedek doğrulanamadı; ilanlara dokunulmadı." };

  // 2) Değişiklik (yalnız durum + iki alan; ilanın diğer alanları ve dizideki yeri aynen kalır).
  const at = new Date(nowMs).toISOString();
  for (const l of targets) {
    const legacy = { wasActive: true, at };
    if (l.eidsCheck && typeof l.eidsCheck.state === "string") legacy.prevEidsState = l.eidsCheck.state;   // eski durum kaybolmasın
    l.status = "pending";
    l.legacy = legacy;
    l.eidsCheck = { state: STATE, message: MESSAGE };
  }
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(list, null, 1));
  fs.renameSync(tmp, file);
  res.changed = targets.length;
  res.backup = backup;
  return res;
}

function main(argv) {
  const args = argv.slice(2);
  const bad = args.filter((a) => a !== "--uygula" && !/^--data=.+/.test(a));
  if (bad.length) { console.error("Bilinmeyen seçenek: " + bad.join(" ") + "\nKullanım: node tools/eids-migrate.js [--uygula] [--data=<DATA_DIR>]"); return 1; }
  const d = args.find((a) => a.indexOf("--data=") === 0);
  const r = run({ apply: args.indexOf("--uygula") >= 0, dataDir: d ? path.resolve(d.slice(7)) : undefined });
  if (!r.ok) { console.error("HATA: " + r.error); return 1; }
  console.log("EİDS geçişi — " + (r.apply ? "UYGULA" : "DRY-RUN (yazılmadı; uygulamak için --uygula)"));
  console.log("Toplam ilan: " + r.total + " · EİDS onayı olmadan yayında: " + r.count);
  if (r.count) console.log("İlanlar: " + r.ids.join(", "));
  if (r.apply) {
    console.log("Değiştirilen: " + r.changed + (r.backup ? " · Yedek: " + r.backup : ""));
    if (r.changed) console.log("Not: sunucu çalışıyorsa yeniden başlatın (ilanlar bellekte tutulur, dosyanın üstüne yazılabilir).");
  }
  return 0;
}

if (require.main === module) process.exit(main(process.argv));
module.exports = { run, STATE, MESSAGE };
