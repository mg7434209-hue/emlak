/**
 * İhale birim testleri:  node tests/ihale.test.js  (npm test içinde)
 * İhale bitişinde kazanan, satıcı ve teminatı iade edilecek katılımcılar site içi bildirim alır.
 */
"use strict";
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

let passed = 0; const failures = [];
async function t(name, fn) { try { await fn(); passed++; console.log("  ✓ " + name); } catch (e) { failures.push(name); console.log("  ✗ " + name + "\n      " + (e && e.message)); } }
const iso = (ms) => new Date(ms).toISOString();

(async () => {
  console.log("İhale testleri");
  await t("bitiş: kazanana tutar + ödeme son günü, satıcıya sonuç, kaybedene teminat iadesi bildirimi; asgari altında satışsız", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ihale-test-"));
    const past = Date.now() - 60000;
    const base = (aid, over) => Object.assign({ aid, listingId: "EA" + aid, title: "Deneme " + aid, ownerId: "SAT", ownerName: "Satıcı", state: "approved",
      startsAt: iso(past - 3600000), endsAt: iso(past), startPrice: 100000, step: 1000, extendedMin: 0, created: iso(past - 7200000),
      bids: [{ n: 1, uid: "K2", amount: 110000, at: iso(past - 120000) }, { n: 2, uid: "K1", amount: 120000, at: iso(past - 60000) }],   // sıra = zaman (son teklif en yüksek)
      deposits: { K1: { status: "paid", amount: 5000 }, K2: { status: "paid", amount: 5000 } } }, over || {});
    fs.writeFileSync(path.join(dir, "auctions.json"), JSON.stringify([base("A1"), base("A2", { reservePrice: 500000 })]));
    const notes = [];
    require("../auctions.js").create({ DATA_DIR: dir, CONF: { auction: { payDays: 10 } }, notify: (uid, n) => notes.push(Object.assign({ uid }, n)),
      sendJson() {}, readBody: async () => ({}), currentUser: () => null, isAdminReq: () => false, rateLimit: () => true, str: (v) => String(v || ""),
      listing: () => null, listings: () => [], publishEnabled: () => true });
    for (let i = 0; i < 60 && notes.length < 6; i++) await new Promise((r) => setTimeout(r, 200));
    const of = (uid, aid) => notes.filter((n) => n.uid === uid && n.ilanId === "EA" + aid);
    const win = of("K1", "A1")[0]; assert.ok(win && win.title === "İhaleyi kazandınız" && /120\.000 ₺/.test(win.text) && /ödey/.test(win.text), JSON.stringify(win));
    assert.ok(of("SAT", "A1")[0].title === "İhaleniz sonuçlandı");
    assert.ok(/iade/.test(of("K2", "A1")[0].text));
    assert.ok(of("SAT", "A2")[0].title === "İhaleniz satışsız bitti" && /asgari/.test(of("SAT", "A2")[0].text));
    assert.strictEqual(of("K1", "A2").length + of("K2", "A2").length, 2, "asgari altında iki katılımcının da teminatı iade bildirimi almalı");
    assert.ok(!of("K1", "A2").some((n) => n.title === "İhaleyi kazandınız"));
    const saved = JSON.parse(fs.readFileSync(path.join(dir, "auctions.json"), "utf8"));
    assert.ok(saved.every((a) => a.state === "ended"));
    assert.ok(!notes.some((n) => /110\.000/.test(n.text) && n.uid !== "K2"), "başkasının teklifi bildirime sızdı");
  });
  console.log(`\n${passed} geçti, ${failures.length} başarısız`);
  process.exit(failures.length ? 1 : 0);
})();
