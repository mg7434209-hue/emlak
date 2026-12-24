/**
 * İlan AI — Hesabım (hesap.html)
 * app.js (çekirdek) dosyasından SONRA yüklenir; ortak yardımcılara yalnız EMLAK.app üzerinden erişir
 * ve kendini EMLAK.app.pages["hesap"] olarak kaydeder (yönlendirici <body data-page> ile çağırır).
 */
(function () {
  "use strict";
  const { C, D, A, $, $$, fmt, priceSuffix, esc, UI, thumbHTML, eidsStart, openListingEditor, siteStatus, listingState,
    stateChipHTML, journeySteps, journeyHTML, journeySummary, createOtp, openOwnerNote, openVitrin, ilanDraft } = EMLAK.app;

  // ── Hesabım: ilanlarım, mesajlarım, hesap bilgileri ─────────────────────
  function pageHesap() {
    // e-Devlet (EİDS) dönüşü: /hesabim?eids=ok | ?eids=hata&kod=TB-0002 (kod yalnız harf/rakam/tire olarak okunur)
    const qs = new URLSearchParams(location.search);
    const eidsRet = qs.get("eids");
    // e-Devlet'e İlan Ver'den gidildiyse (yarım kalan form cihazda taslak olarak duruyor) üye forma geri getirilir.
    // Sunucunun dönüş adresi SABİTTİR (/eids/callback → /hesabim); geri dönüş yalnız istemcide yapılır.
    const draftBack = D.hasServer() && !!A.user() && ilanDraft.returning();
    if (eidsRet === "ok" && draftBack) { location.replace("ilan-ver.html?eids=ok"); return; }
    (() => {
      const box = $("#eidsReturn");
      if (!box || (eidsRet !== "ok" && eidsRet !== "hata")) return;
      box.hidden = false;
      if (eidsRet === "ok") {
        box.innerHTML = `<div class="notice eids-return ok" role="status">${EMLAK.icon("shield")} <b>e-Devlet (EİDS) kimlik doğrulamanız tamamlandı.</b> Artık taşınmaz ve araç ilanlarınız için yetki sorgusu yapılabilir.</div>`;
        return;
      }
      const kod = String(qs.get("kod") || "").replace(/[^A-Za-z0-9-]/g, "").slice(0, 20);
      const E = (C.eids || {});
      const oturum = kod === "OTURUM";
      const text = oturum ? "Oturum bulunamadı ya da süresi doldu; giriş yapıp yeniden deneyin."
        : ((E.identityErrors || {})[kod] || E.identityGeneric || "e-Devlet doğrulaması tamamlanamadı. Lütfen tekrar deneyin.");
      const canRetry = D.hasServer() && !!A.user();
      box.innerHTML = `<div class="notice eids-return bad" role="alert">${EMLAK.icon("warn")} <b>${esc(text)}</b>${kod && !oturum ? " (" + esc(kod) + ")" : ""}
        <div class="eids-return-act">${canRetry
          ? '<button class="btn sm" id="eidsRetryBtn" type="button">Tekrar dene</button>'
          : '<a class="btn sm" href="giris.html?next=hesap.html%23profil">Giriş yap</a>'}</div>
        <p id="eidsRetryOut" role="status" hidden></p>
        ${draftBack ? '<p>İlan bilgileriniz bu cihazda taslak olarak duruyor. <a href="ilan-ver.html">İlanınıza dönün</a></p>' : ""}</div>`;
      const rb = $("#eidsRetryBtn");
      if (rb) rb.addEventListener("click", () => eidsStart($("#eidsRetryOut"), rb));
    })();
    if (!D.hasServer() || !A.user()) {
      $("#hesapGate").style.display = "";
      const gl = $("#hesapGate a"); if (gl && /^#[\w-]{1,60}$/.test(location.hash)) gl.href = "giris.html?next=hesap.html" + encodeURIComponent(location.hash);   // girişten sonra aynı konuşmaya dön
      return;
    }
    $("#hesapWrap").style.display = "";
    // Site içi bildirimler (EİDS sonucu vb.): açılınca okundu sayılır
    (async () => {
      const box = $("#notifBox"); if (!box) return;
      try {
        const r = await (await fetch("api/my/notifications", { headers: { "X-User-Token": A.token() } })).json();
        const list = (r && r.notifications) || [];
        if (!list.length) return;
        // Aynı bildirim (başlık + metin) tek satırda toplanır: "×3" + en yenisinin zamanı
        const groups = [];
        list.forEach((n) => {
          const g = groups.find((x) => x.title === n.title && x.text === n.text);
          if (g) { g.n++; if (!n.read) g.read = false; }
          else groups.push({ title: n.title, text: n.text, at: n.at, read: !!n.read, n: 1 });
        });
        box.innerHTML = `<div class="notice notif-list"><b>${EMLAK.icon("bell")} Bildirimler</b>${groups.slice(0, 5).map((g) =>
          `<p class="notif-item${g.read ? " is-read" : ""}"><b>${esc(g.title)}</b>${g.n > 1 ? ` <span class="notif-x" title="${g.n} kez">×${g.n}</span>` : ""} — ${esc(g.text)} <small>${g.n > 1 ? "son: " : ""}${esc(new Date(g.at).toLocaleString("tr-TR"))}</small></p>`).join("")}</div>`;
        if (r.unread) fetch("api/my/notifications", { method: "POST", headers: { "X-User-Token": A.token() } }).catch(() => {});
      } catch (e) { /* bildirimler alınamadı: sayfa çalışır */ }
    })();
    let listings = [], messages = [], searches = [];
    let site = {};             // /api/site/status: publishEnabled === false → yayın kilidi kapalı
    let mailReady = false;     // sunucuda e-posta gönderimi açık mı (kapalıysa bildirim anahtarları dürüstçe kapalı görünür)
    // İlanlarım altındaki durum satırı (alert yerine)
    function myNote(msg, bad) {
      const el = $("#myOut"); if (!el) return;
      el.hidden = !msg;
      el.innerHTML = msg ? `<span class="${bad ? "eids-err" : ""}">${bad ? EMLAK.icon("warn") + " " : ""}${esc(msg)}</span>` : "";
      if (msg) el.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }

    // ── Doğrulamalar: telefon (SMS kodu) → hesap türü / VKN → e-Devlet (EİDS)
    // SMS kodu bileşeni çekirdektedir (createOtp): İlan Ver aynı kodu kullanır.
    const otp = createOtp({ onVerified: () => { renderVerify(); renderListings(); } });
    function renderVerify() {
      const u = A.user() || {};
      if (!$("#verifyBox")) return;
      const phone = (u.phone && u.phone.display) || "";
      const pv = u.phoneVerified === true;
      const tuzel = u.accountKind === "tuzel";
      const hasVkn = !!u.vknMasked;
      const ev = !!(u.eids && u.eids.verified === true);
      const state = (ok, text) => `<span class="verify-state ${ok ? "ok" : "no"}">${EMLAK.icon(ok ? "check" : "info")} ${esc(text)}</span>`;
      // Yayın yolculuğu çizgisi: beş adım (ilanların her biri için ayrı çizgi İlanlarım'dadır)
      const line = $("#vfLine");
      if (line) line.innerHTML = journeyHTML(journeySteps({ user: u, publishEnabled: site.publishEnabled })) +
        '<p class="kf-hint">İlk iki adım hesabınız içindir ve bir kez yapılır. Her ilanınızın hangi adımda olduğunu İlanlarım sekmesinde görürsünüz.</p>';
      // 1) Telefon
      $("#vfPhone").innerHTML = `<div class="verify-top"><b>1. Telefon</b>${phone ? state(pv, pv ? "Doğrulandı" : "Doğrulanmadı") : ""}</div>
        ${phone ? `<p class="verify-val">${EMLAK.icon("phone")} ${esc(phone)}</p>` : '<p class="muted">Hesabınızda telefon yok. Aşağıdaki Telefon alanına numaranızı yazıp “Bilgileri Kaydet” deyin.</p>'}
        ${phone && !pv ? '<div id="otpHost"></div>' : ""}`;
      if ($("#otpHost")) otp.mount($("#otpHost"));
      // 2) Hesap türü + VKN
      $("#uKind").value = tuzel ? "tuzel" : "gercek";
      syncVkn();
      // 3) e-Devlet
      const why = !phone ? "Önce hesabınıza telefon ekleyin ve doğrulayın."
        : !pv ? "Önce telefonunuzu doğrulayın (1. adım)."
        : (tuzel && !hasVkn) ? "Tüzel kişi hesabında önce vergi kimlik numaranızı girip kaydedin (2. adım)." : "";
      const at = ev && u.eids.at ? new Date(u.eids.at) : null;
      $("#vfEids").innerHTML = `<div class="verify-top"><b>3. e-Devlet (EİDS)</b>${ev ? "" : state(false, "Doğrulanmadı")}</div>
        ${ev ? `<p class="eids-badge">${EMLAK.icon("shield")} EİDS kimlik doğrulaması yapıldı${at && !isNaN(at) ? " · " + esc(at.toLocaleDateString("tr-TR")) : ""}</p>` : '<p class="muted">Ticaret Bakanlığı EİDS üzerinden e-Devlet ile kimliğinizi doğrularsınız. T.C. kimlik numaranız ve e-Devlet şifreniz İlan AI ile paylaşılmaz.</p>'}
        <div class="verify-act"><button class="btn sm${ev ? " ghost" : ""}" id="eidsGo" type="button"${why ? " disabled" : ""}>${EMLAK.icon("shield")} ${ev ? "Yeniden doğrula" : "e-Devlet ile doğrula"}</button>
          <a href="eids.html" target="_blank" rel="noopener">Nasıl çalışır?</a></div>
        ${why ? `<p class="kf-hint verify-why">${EMLAK.icon("info")} ${esc(why)}</p>` : ""}
        <p class="notice" id="eidsGoOut" role="status" hidden></p>`;
      $("#eidsGo").addEventListener("click", () => eidsStart($("#eidsGoOut"), $("#eidsGo")));
    }
    function syncVkn() {
      const u = A.user() || {};
      const tuzel = $("#uKind").value === "tuzel";
      $("#uVknWrap").hidden = !tuzel;
      $("#uVknHint").textContent = u.vknMasked ? "Kayıtlı: " + u.vknMasked + " — değiştirmek için yeni numarayı yazın." : "Yalnız rakam, 10 hane.";
    }
    $("#uKind").addEventListener("change", syncVkn);
    $("#uKindSave").addEventListener("click", async () => {
      const out = $("#uKindOut");
      const kind = $("#uKind").value === "tuzel" ? "tuzel" : "gercek";
      const vkn = ($("#uVkn").value || "").replace(/\D/g, "");
      const u = A.user() || {};
      const say = (msg, bad) => { out.hidden = false; out.innerHTML = `<span class="${bad ? "eids-err" : "eids-okmsg"}">${esc(msg)}</span>`; };
      const payload = { accountKind: kind };
      if (kind === "tuzel") {
        if (vkn) { if (vkn.length !== 10) return say("Vergi kimlik numarası 10 haneli olmalıdır.", true); payload.vergiNo = vkn; }
        else if (!u.vknMasked) return say("Tüzel kişi hesabında vergi kimlik numarası zorunludur.", true);
      }
      const r = await A.update(payload);
      if (r && r.ok) { $("#uVkn").value = ""; say("Hesap türü kaydedildi."); renderVerify(); }
      else say((r && r.error) || "Kaydedilemedi.", true);
    });

    function renderStats(storage, quota) {
      const rows = [
        ["Yayında", listings.filter((l) => l.status === "active").length],
        ["Yayında değil", listings.filter((l) => l.status !== "active").length],
        ["Toplam Görüntülenme", listings.reduce((t, l) => t + (l.views || 0), 0)],
        ["Mesaj", messages.length + sent.length],
        ["Kayıtlı Arama", searches.length],
      ];
      // Yeni üyede altı tane "0" kutusu gösterilmez: sayılacak bir şey olunca kutu kendiliğinden gelir
      $("#myStats").hidden = rows.every((x) => !x[1]) && !(storage && storage.usedBytes > 0);
      $("#myStats").innerHTML = rows.map(([k, v]) => `<div class="stat-box"><b>${fmt(v)}</b><span>${esc(k)}</span></div>`).join("")
        // Fotoğraf alanı: üye kotasını dolmadan görsün.
        + (storage ? (() => {
          const mb = (x) => (x / 1048576).toFixed(1);
          const pct = storage.quotaBytes ? Math.min(100, Math.round(storage.usedBytes / storage.quotaBytes * 100)) : 0;
          return `<div class="stat-box"><b>${mb(storage.usedBytes)} / ${mb(storage.quotaBytes)} MB</b>` +
            `<span>Fotoğraf Alanı (%${pct})</span></div>`;
        })() : "")
        // İlan adedi sınırı konduysa "N / sınır" (sınır yoksa kutu çıkmaz; rakam ve ücret yazılmaz)
        + (quota && quota.limit != null ? `<div class="stat-box"><b>${fmt(quota.count)} / ${fmt(quota.limit)}</b><span>İlan Hakkı</span></div>` : "");
    }
    // Üyenin açık (bitmemiş, iptal edilmemiş) ihaleleri: ilan satırı "İhaleye çıkar" yerine o ihaleye götürür (belge yükleme oradadır)
    let myAuctions = {};
    async function loadAuctions() {
      myAuctions = {};
      if (!listings.some((l) => l.status === "active")) return;
      try {
        const j = await (await fetch("api/my/auctions", { headers: { "X-User-Token": A.token() } })).json();
        (j.owned || []).forEach((x) => { if (x.listingId && x.aid && x.state !== "ended" && x.state !== "cancelled") myAuctions[x.listingId] = x; });
      } catch (e) { /* ihale ucu yoksa satır eskisi gibi kalır */ }
    }
    // Yalnız ilan listesi + sayaçlar (EİDS sorgusu sonucu beklenirken; hesap formuna DOKUNMAZ)
    async function refreshListings() {
      const a = await A.myListings();
      if (!a || a.error) return false;
      const sig = () => { const u = A.user() || {}; return [u.phoneVerified === true, !!(u.eids && u.eids.verified)].join(); };
      const before = sig();
      await A.refresh();                       // sorgu sonucu kimliği düşürmüş olabilir (ERR-002): çizgi gerçek durumu göstersin
      listings = a.listings || [];
      renderStats(a.storage, a.quota);
      renderListings();
      if (sig() !== before) renderVerify();    // hesap formuna yalnız doğrulama durumu değiştiyse dokunulur
      return true;
    }
    // Sorgu arka planda yürür: sonucu birkaç kez yokla (config.eids.donePollSec), sonra üye sayfayı yenileyince görür
    let pollRun = 0;
    async function pollQuery() {
      const run = ++pollRun;
      for (const sec of ((C.eids || {}).donePollSec || [])) {
        await new Promise((r) => setTimeout(r, sec * 1000));
        if (run !== pollRun || !(await refreshListings())) return;
        if (!listings.some((l) => l.eidsCheck && l.eidsCheck.state === "EIDS_BEKLIYOR" && !l.eidsCheck.hold)) return;
      }
    }
    async function refresh() {
      const [a, b, sr, st] = await Promise.all([A.myListings(), A.myMessages(), A.mySearches(), siteStatus()]);
      site = st || {};
      searches = (sr && sr.searches) || [];
      mailReady = !!(sr && sr.mailReady);
      if (!a || a.error) { // oturum düştü
        $("#hesapWrap").style.display = "none";
        $("#hesapGate").style.display = "";
        return;
      }
      listings = a.listings || [];
      messages = (b && b.messages) || [];
      sent = (b && b.sent) || [];
      await loadAuctions();
      const u = A.user() || {};
      $("#hesapWelcome").textContent = (u.name || "") + " · " + (u.email || "");
      renderStats(a.storage, a.quota);
      updateMsgBadge();
      const yeni = searches.reduce((t, x) => t + (x.newCount || 0), 0);
      $("#mySearchBadge").textContent = yeni ? "(" + yeni + " yeni)" : (searches.length ? "(" + searches.length + ")" : "");
      renderListings();
      renderMessages();
      if (!msgReady) { msgReady = true; goHash(); }
      renderSearches();
      $("#uName").value = u.name || "";
      $("#uPhone").value = (u.phone && u.phone.display) || "";
      const pv = u.privacy || {};
      $("#uAlias").value = u.alias || ""; $("#uHideName").checked = !!pv.hideName; $("#uHidePhone").checked = !!pv.hidePhone;
      $("#uShowEmail").checked = !!pv.showEmail; $("#uShowAvatar").checked = !!pv.showAvatar;
      $("#uNotifyMsg").checked = !u.notify || u.notify.messages !== false;
      if (!mailReady) $("#uNotifyHint").textContent = "E-posta gönderimi şu an kapalı; tercihiniz kaydedilir, gönderim açıldığında uygulanır.";
      $("#uAvatarImg").innerHTML = u.avatar ? `<img src="${esc(u.avatar)}" alt="" width="64" height="64">` : EMLAK.icon("user");
      $("#uEmail").value = u.email || "";
      renderVerify();
    }

    // ── İlanlarım: satır = küçük görsel · başlık + başarım · durum ailesi çipi + neden + çizgi · TEK sonraki adım (birincil düğme)
    // Durum, etiket ve sonraki adım TEK yerden gelir: çekirdekteki listingState() ← config.eids.states.
    const NEED = { phone: "Önce telefonunuzu doğrulayın (Hesap Bilgileri › Doğrulamalar).", vkn: "Önce vergi kimlik numaranızı kaydedin (Hesap Bilgileri › Doğrulamalar).", eids: "Önce e-Devlet (EİDS) kimlik doğrulamasını tamamlayın (Hesap Bilgileri › Doğrulamalar).", config: "EİDS sorgusu şu an kullanılamıyor. Lütfen daha sonra tekrar deneyin." };
    const stateOf = (l) => listingState(l, { user: A.user() || {}, publishEnabled: site.publishEnabled });
    function goVerify() {                      // "Telefonu doğrula": Hesap Bilgileri › Doğrulamalar'a götürür
      const t = $('#myTabs [data-tab="profile"]'); if (t) t.click();
      const box = $("#verifyBox"); if (box) box.scrollIntoView({ behavior: "smooth", block: "start" });
      const b = $("#otpSend"); if (b) { try { b.focus({ preventScroll: true }); } catch (e) { /* odak yok */ } }
    }
    async function runQuery(l, btn) {          // yeni EİDS yetki sorgusu ("yeniden sorgula" ve "ilanı yenile" aynı uçtur)
      if (btn) btn.disabled = true;
      const r = await A.myAction(l.id, "eids-submit");
      if (r && r.ok) {
        await refreshListings();
        myNote("EİDS yetki sorgusu başlatıldı. Sonuç bu listede ve bildirimlerinizde görünecek.");
        pollQuery();
        return true;
      }
      if (btn) btn.disabled = false;
      myNote((r && (NEED[r.need] || r.error)) || "İşlem tamamlanamadı.", true);
      return false;
    }
    function editListing(l, thenQuery) {
      openListingEditor(l, (patch) => A.myAction(l.id, "edit", patch).then(async (r) => {
        if (!r || !r.error) {
          await refreshListings();
          // "Bilgiyi düzelt": taşınmaz no / plaka değiştiyse sunucu sorguyu kendisi açar; değişmediyse sorgu burada yinelenir
          const cur = listings.find((x) => x.id === l.id);
          if (r && r.eids) { myNote("İlan güncellendi; EİDS yetki sorgusu yeniden başlatıldı."); pollQuery(); }
          else if (thenQuery && cur && stateOf(cur).key === "HATALI_ALAN") await runQuery(cur, null);
          else if (r && r.status === "pending") myNote("İlan güncellendi.");
        }
        return r;
      }));
    }
    function renderListings() {
      const host = $("#myList");
      $("#myCount").textContent = listings.length + " ilan";
      // Mağaza bağlantısı: yalnız yayında ilanı olan üyeye (mağaza sayfası yalnız yayındaki ilanları listeler)
      { const me = A.user() || {}, hasLive = listings.some((x) => x.status === "active") && !!me.uid && !!EMLAK.share;
        const sc = $("#shopCopy"), sq = $("#shopQr"); const shop = () => EMLAK.share.shopUrl(me.uid);
        if (sc) { sc.hidden = !hasLive; sc.onclick = () => EMLAK.share.copy(shop(), EMLAK.config.sources.codes.copy); }
        if (sq) { sq.hidden = !hasLive || !EMLAK.qr; sq.onclick = () => EMLAK.share.openQr({ url: shop(), title: me.name || "Mağaza", no: "", kind: "magaza" }); } }
      if (!listings.length) { host.innerHTML = '<p class="my-empty">Henüz ilanınız yok. <a href="ilan-ver.html">İlk ilanınızı verin →</a></p>'; return; }
      const u = A.user() || {};
      host.innerHTML = listings.map((l) => {
        const ls = stateOf(l);
        const live = l.status === "active";
        const href = "ilan.html?id=" + encodeURIComponent(l.id);
        const msgN = messages.filter((m) => m.listingId === l.id).length;
        const perf = [`${EMLAK.icon("eye")} ${fmt(l.views || 0)} görüntülenme`, `${EMLAK.icon("chat")} ${fmt(msgN)} mesaj`]
          .concat(l.favCount > 0 ? [`${EMLAK.icon("heart")} ${fmt(l.favCount)} favori`] : [])       // favori sayısı yalnız sunucuda varsa
          .concat([(l.photos || []).length ? `${EMLAK.icon("camera")} ${l.photos.length} fotoğraf` : "fotoğrafsız"])
          .concat(l.featured ? [EMLAK.icon("star") + " vitrinde"] : [])
          .concat(l.vitrinReq && !l.featured && !(Number(l.vitrinReq.amount) > 0) ? [EMLAK.icon("star") + " vitrin talebi iletildi"] : []);
        const steps = (l.segment || "emlak") === "diger" ? null : journeySteps({ user: u, listing: l, state: ls, publishEnabled: site.publishEnabled });
        const auc = myAuctions[l.id];
        const payUrl = l.vitrinReq && !l.featured ? EMLAK.app.vitrinPayUrl(l) : "";   // ücretli vitrin talebi: ödeme bu sitede alınmaz
        const act = ls.action === "yardim"
          ? `<a class="btn sm" href="rehber.html">${esc(ls.actionLabel)}</a>`
          : ls.action ? `<button class="btn sm" data-act="${esc(ls.action)}" data-id="${esc(l.id)}" type="button">${esc(ls.actionLabel)}</button>` : "";
        return `<article class="my-row" data-id="${esc(l.id)}" data-state="${esc(ls.key)}">
          <a class="my-thumb" href="${href}" aria-label="${esc(l.title)}${live ? "" : " (önizle)"}">${thumbHTML(l)}</a>
          <div class="my-main">
            <h3><a href="${href}">${esc(l.title)}</a></h3>
            <p class="my-meta"><b>${fmt(l.price)} ₺${priceSuffix(l)}</b> · ${esc(l.city)}/${esc(l.district)} · ${esc(l.id)} · ${new Date(l.date).toLocaleDateString("tr-TR")}</p>
            <p class="my-perf">${perf.map((x) => `<span>${x}</span>`).join("")}</p>
          </div>
          <div class="my-status">
            <p>${stateChipHTML(ls)}${ls.until ? ` <small>bitiş: ${esc(ls.until)}</small>` : ""}</p>
            ${ls.text ? `<p class="my-why">${esc(ls.text)}</p>` : ""}
            ${payUrl ? `<p class="my-pay">${EMLAK.icon("star")} Vitrin ödemesi bekleniyor · <b>${fmt(Number(l.vitrinReq.amount))} ₺</b> <a class="btn ghost sm" href="${esc(payUrl)}" target="_blank" rel="noopener">Öde</a></p>` : ""}
            ${steps ? `<p class="my-line">${journeyHTML(steps, { compact: true })} <small>${esc(journeySummary(steps))}</small></p>` : ""}
          </div>
          <div class="my-acts">
            ${act}
            <div class="my-acts2">
              <a class="btn ghost sm" href="${href}">${live ? "Gör" : "Önizle"}</a>
              <button class="btn ghost sm" data-my="edit" data-id="${esc(l.id)}" type="button">Düzenle</button>
            </div>
            <details class="my-more">
              <summary class="btn ghost sm">Diğer</summary>
              <div class="my-more-list">
                ${ls.owner ? `<button class="btn ghost sm" data-owner="${esc(l.id)}" type="button">${EMLAK.icon("send")} Malike ileti gönder</button>` : ""}
                ${live && EMLAK.share ? `<button class="btn ghost sm" data-share-my="${esc(l.id)}" type="button">${EMLAK.icon("share")} Paylaş</button>
                <button class="btn ghost sm" data-qr-my="${esc(l.id)}" type="button">${EMLAK.icon("qr")} QR kod</button>` : ""}
                ${live && C.vitrin ? `<button class="btn ghost sm" data-vitrin="${esc(l.id)}" type="button">${EMLAK.icon("star")} ${l.featured ? "Vitrini uzat" : "Vitrine çıkar"}</button>` : ""}
                ${auc ? `<a class="btn ghost sm" href="ihale.html?id=${encodeURIComponent(auc.aid)}">${EMLAK.icon("gavel")} ${auc.state === "pending" ? "İhaleyi yönet / belgeleri yükle" : "İhaleyi gör"}</a>`
                  : live && (l.segment || "emlak") !== "diger" && l.category !== "kiralik" && site.publishEnabled !== false
                  ? `<a class="btn ghost sm" href="ihale-olustur.html?ilan=${encodeURIComponent(l.id)}">${EMLAK.icon("gavel")} İhaleye çıkar</a>` : ""}
                <button class="btn ghost sm btn-del" data-my="remove" data-id="${esc(l.id)}" type="button">Sil</button>
              </div>
            </details>
          </div></article>`;
      }).join("");
      const byId = (id) => listings.find((x) => x.id === id);
      $$("#myList [data-act]").forEach((b) => b.addEventListener("click", async () => {
        const l = byId(b.dataset.id); if (!l) return;
        const a = b.dataset.act;
        myNote("");
        if (a === "telefon") return goVerify();
        if (a === "kimlik") { const e = await eidsStart($("#myOut"), b); if (e) $("#myOut").scrollIntoView({ behavior: "smooth", block: "nearest" }); return; }
        if (a === "hesap") {                   // vergi no gibi hesap bilgisi: Hesap Bilgileri › Doğrulamalar
          const t = $('#myTabs [data-tab="profile"]'); if (t) t.click();
          const f = $("#uVkn") || $("#uKind"); if (f) { f.scrollIntoView({ block: "center" }); try { f.focus({ preventScroll: true }); } catch (e) { /* odak yok */ } }
          return;
        }
        if (a === "duzelt") return editListing(l, true);
        return runQuery(l, b);                 // sorgu | tekrar | yenile
      }));
      $$("#myList [data-vitrin]").forEach((b) => b.addEventListener("click", () => {
        const l = byId(b.dataset.vitrin); if (!l) return;
        openVitrin(l, { submit: async (value) => {
          const r = await A.myAction(l.id, "vitrin-request", value);
          if (!r || !r.error) { if (!(r && r.pay)) UI.notice("Vitrin talebiniz iletildi. Başlatıldığında bildirim alacaksınız."); refresh(); }
          return r;
        } });
      }));
      // Paylaş / QR kod: yalnız yayındaki ilan; bağlantılar ?k= kaynak kodu taşır (docs/uyelik-yonetim.md "BÜYÜME")
      const sharable = (id) => { const l = byId(id); return l ? { url: EMLAK.share.listingUrl(l.id), title: l.title, no: l.id, kind: "ilan", photo: (l.photos || [])[0],
        summary: l.title + "\n" + fmt(l.price) + " ₺" + priceSuffix(l) + " · " + l.city + " / " + l.district } : null; };
      $$("#myList [data-share-my]").forEach((b) => b.addEventListener("click", () => { const o = sharable(b.dataset.shareMy); if (o) EMLAK.share.openShare(o); }));
      $$("#myList [data-qr-my]").forEach((b) => b.addEventListener("click", () => { const o = sharable(b.dataset.qrMy); if (o) EMLAK.share.openQr(o); }));
      $$("#myList [data-owner]").forEach((b) => b.addEventListener("click", () => { const l = byId(b.dataset.owner); if (l) openOwnerNote(l.seller && l.seller.license); }));
      $$("#myList [data-my]").forEach((btn) => btn.addEventListener("click", async () => {
        const l = byId(btn.dataset.id);
        if (!l) return;
        if (btn.dataset.my === "remove") {
          const rm = C.removal;
          let why;
          if (l.status === "active" && rm && rm.reasons && rm.reasons.length) {       // yayındaki ilan: neden sorulur (yalnız toplam sayılır)
            why = await UI.choose(rm.title, { text: rm.text, choices: rm.reasons, okText: "Sil", danger: true });
            if (!why) return;
          } else if (!(await UI.confirm("İlan kalıcı olarak silinecek. Emin misiniz?", { okText: "Sil", danger: true }))) return;
          const r = await A.myAction(l.id, "remove", why);
          if (r && r.error) UI.notice(r.error, "error");
          refresh();
          return;
        }
        editListing(l, false);
      }));
    }

    // ── Mesajlarım: gelen (satıcı) + gönderdiklerim (alıcı) tek konuşma listesinde
    let sent = [], openMid = null, msgReady = false;
    const convos = () => messages.map((m) => ({ m, role: "seller", unread: m.sellerRead !== true }))
      .concat(sent.map((m) => ({ m, role: "buyer", unread: m.buyerRead === false })))
      .sort((x, y) => new Date(lastAt(y.m)) - new Date(lastAt(x.m)));
    const lastAt = (m) => ((m.thread || []).slice(-1)[0] || m).date;
    const lastText = (m) => ((m.thread || []).slice(-1)[0] || { text: m.message }).text;
    function renderMessages() {
      const list = convos();
      $("#convoList").innerHTML = list.length ? list.map(({ m, role, unread }) => `
        <button type="button" class="convo-item${unread ? " unread" : ""}${m.mid === openMid ? " on" : ""}" data-mid="${esc(m.mid)}">
          <span class="convo-who">${role === "seller" ? EMLAK.icon("inbox") + " " + esc(m.name || "Ziyaretçi") : EMLAK.icon("send") + " Satıcıya"}${unread ? ' <i class="dot"></i>' : ""}</span>
          <span class="convo-title">${esc(m.listingTitle || m.listingId)}</span>
          <span class="convo-last">${esc(String(lastText(m)).slice(0, 80))}</span>
          <small>${new Date(lastAt(m)).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" })}</small>
          <span class="convo-cta">${role === "seller" && !(m.thread || []).some((x) => x.from === "seller") ? "Cevap ver →" : "Konuşmayı aç →"}</span>
        </button>`).join("") : '<p class="convo-empty">Henüz mesajınız yok. İlan sayfalarındaki “Satıcıya Mesaj Gönder” ile yazışma başlatabilirsiniz.</p>';
      $$("#convoList .convo-item").forEach((bt) => bt.addEventListener("click", () => openConvo(bt.dataset.mid)));
      $("#convo").classList.toggle("open", !!openMid);       // telefonda konuşma açıkken liste gizlenir, cevap kutusu hemen görünür
      drawThread();
    }
    function drawThread() {
      const c = convos().find((x) => x.m.mid === openMid);
      const box = $("#convoThread");
      if (!c) { box.innerHTML = '<p class="convo-empty">Bir konuşma seçin.</p>'; return; }
      const { m, role } = c;
      // İlk mesaj alıcıdandır; thread girdileri sırayla
      const items = [{ from: "buyer", text: m.message, date: m.date }].concat(m.thread || []);
      // Üye olmadan yazana site içinden cevap gidemez: aynı kutuya yazılan metin WhatsApp'ta hazır açılır (ya da aranır)
      const guest = role === "seller" && !m.buyerId;
      const wa = guest ? waNo(m.phone) : "", tel = String(m.phone || "").replace(/[^\d+]/g, "");
      const box0 = $("#convoText"), typed = box0 && box0.dataset.mid === m.mid ? box0.value : "";      // yenilenince yazılan silinmesin
      box.innerHTML = `
        <div class="convo-head"><button class="btn ghost sm convo-back" id="convoBack" type="button">← Tüm mesajlar</button>
          <a href="ilan.html?id=${encodeURIComponent(m.listingId)}"><b>${esc(m.listingTitle || m.listingId)}</b></a>
          ${role === "seller" ? `<small>${esc(m.name || "")}${m.phone ? ` · <a href="tel:${esc(tel)}">${esc(m.phone)}</a>` : ""}</small>` : ""}</div>
        <div class="convo-msgs" id="convoMsgs">${items.map((it) => `
          <div class="cmsg ${it.from === role ? "me" : "them"}">${esc(it.text)}<small>${new Date(it.date).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" })}</small></div>`).join("")}</div>
        ${guest && !wa && !tel ? '<p class="notice">Bu kişi üye olmadan ve telefon bırakmadan yazdı; cevap verilemiyor.</p>' : `<div class="convo-reply">
          <label for="convoText">Cevabınız</label>
          ${guest && !wa ? "" : `<textarea id="convoText" data-mid="${esc(m.mid)}" rows="3" maxlength="1200" placeholder="Cevabınızı yazın…">${esc(typed)}</textarea>`}
          <div class="convo-acts">${guest
            ? `${wa ? `<a class="btn" id="convoWa" target="_blank" rel="noopener" href="#">${EMLAK.icon("send")} WhatsApp'tan cevapla</a>` : ""}<a class="btn ghost" href="tel:${esc(tel)}">${EMLAK.icon("phone")} Ara</a>`
            : `<button class="btn" id="convoSend" type="button">${EMLAK.icon("send")} Cevabı gönder</button>`}</div>
          ${guest ? "<small>Bu kişi üye olmadan yazdığı için cevabınız WhatsApp ya da telefonla gider.</small>" : ""}</div>`}`;
      const msgsEl = $("#convoMsgs");
      msgsEl.scrollTop = msgsEl.scrollHeight;
      $("#convoBack").addEventListener("click", () => { openMid = null; renderMessages(); $("#convo").scrollIntoView({ block: "start" }); });
      const waBtn = $("#convoWa"), txt = $("#convoText");
      if (waBtn) {
        const sync = () => { waBtn.href = "https://wa.me/" + wa + "?text=" + encodeURIComponent(txt.value.trim() || "Merhaba, “" + (m.listingTitle || m.listingId) + "” ilanı için yazmıştınız."); };
        txt.addEventListener("input", sync); sync();
      }
      const send = $("#convoSend");
      if (send) send.addEventListener("click", async () => {
        const t = txt.value.trim();
        if (!t) { txt.focus(); return; }
        send.disabled = true;
        const r = await A.myReply(m.mid, t);
        send.disabled = false;
        if (r && r.ok) { m.thread = r.thread; txt.value = ""; renderMessages(); UI.notice("Cevabınız gönderildi."); }
        else UI.notice((r && r.error) || "Gönderilemedi.", "error");
      });
    }
    // Yalnız cep telefonu WhatsApp'a açılır (05xx… / +90 5xx…); sabit hatta yalnız "Ara"
    function waNo(p) { const d = String(p || "").replace(/\D/g, "").replace(/^00/, "").replace(/^0/, "").replace(/^90(?=5\d{9}$)/, ""); return /^5\d{9}$/.test(d) ? "90" + d : ""; }
    async function openConvo(mid) {
      openMid = mid;
      const c = convos().find((x) => x.m.mid === mid);
      if (c && c.unread) {
        if (c.role === "seller") c.m.sellerRead = true; else c.m.buyerRead = true;
        updateMsgBadge();
        A.myMsgRead(mid).then(syncNavBadge, syncNavBadge);
      }
      renderMessages();
      $("#convo").scrollIntoView({ block: "start" });
      const tx = $("#convoText"); if (tx) { try { tx.focus({ preventScroll: true }); } catch (e) { /* odak yok */ } }
    }
    // Menüdeki, hesap menüsündeki ve alt sekme çubuğundaki okunmamış rozetleri: sayfa yenilenmeden güncel kalsın
    function syncNavBadge() {
      const n = convos().filter((x) => x.unread).length;
      try { A.unread = n; } catch (e) { /* salt okunur */ }
      $$("#mainNav .nav-badge, .user-menu .nav-badge, .tabbar .nav-badge").forEach((el) => {
        if (!n) { el.hidden = true; return; }
        el.textContent = n; if (el.hasAttribute("aria-label")) el.setAttribute("aria-label", n + " okunmamış mesaj");
      });
    }
    function updateMsgBadge() {
      const n = convos().filter((x) => x.unread).length;
      $("#myMsgBadge").textContent = n ? "(" + n + " yeni)" : (convos().length ? "(" + convos().length + ")" : "");
    }

    $$("#myTabs .tab-btn").forEach((b) => b.addEventListener("click", () => {
      $$("#myTabs .tab-btn").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      $("#myListingsTab").style.display = b.dataset.tab === "listings" ? "" : "none";
      $("#myMessagesTab").style.display = b.dataset.tab === "messages" ? "" : "none";
      $("#mySearchesTab").style.display = b.dataset.tab === "searches" ? "" : "none";
      $("#myProfileTab").style.display = b.dataset.tab === "profile" ? "" : "none";
    }));
    // #mesajlar → Mesajlarım; #mesajlar-<mid> (e-postadaki "Cevap ver" bağlantısı) → o konuşma açık, cevap kutusu hazır
    const goHash = () => {
      const h = /^#mesajlar(?:-([\w-]{1,40}))?$/.exec(location.hash);
      const tabOf = h ? "messages" : { "#profil": "profile", "#aramalar": "searches" }[location.hash] || (eidsRet ? "profile" : "");
      if (tabOf) { const t = $('#myTabs [data-tab="' + tabOf + '"]'); if (t) t.click(); }
      if (!h || !msgReady) return;
      const all = convos(), hit = h[1] ? all.find((x) => x.m.mid === h[1]) : all.filter((x) => x.unread).length === 1 ? all.find((x) => x.unread) : null;
      if (hit) openConvo(hit.m.mid);
    };
    goHash();
    window.addEventListener("hashchange", goHash);


    // Kayıtlı aramalar tablosu
    function renderSearches() {
      $("#mySearchTable").innerHTML = '<tr class="ss-head"><th>Arama</th><th>Sonuç</th><th class="ss-acts">İşlem</th></tr>' +
        (searches.length ? searches.map((x) => `<tr class="ss-row">
          <td class="ss-name"><b>${esc(x.name)}</b><small>${new Date(x.created).toLocaleDateString("tr-TR")} tarihinde kaydedildi</small>
            <label class="auc-check ss-alert"><input type="checkbox" data-alert="${esc(x.sid)}"${x.alert && x.alert.on ? " checked" : ""}${mailReady || (x.alert && x.alert.on) ? "" : " disabled"}> Bu aramaya uyan yeni ilanları e-postayla bildir</label></td>
          <td class="ss-count">${fmt(x.total || 0)} ilan${x.newCount ? ` <span class="badge badge-deal ss-new">${x.newCount} yeni</span>` : ""}</td>
          <td class="ss-acts">
            <a class="btn sm" href="ilanlar.html?${esc(x.qs)}" data-seen="${esc(x.sid)}">İlanları gör</a>
            <button class="btn ghost sm btn-del" data-search="${esc(x.sid)}" type="button">Sil</button>
          </td></tr>`).join("")
          : '<tr class="ss-row ss-empty"><td colspan="3">Kayıtlı aramanız yok. <a href="ilanlar.html">İlanlar</a> sayfasında filtreleyip “Aramayı Kaydet” deyin.</td></tr>');
      const AM = C.mail || {};
      $("#mySearchAlertHint").textContent = mailReady
        ? "İsterseniz her arama için e-posta bildirimini ayrı ayrı açabilirsiniz (varsayılan kapalıdır)" + (AM.alertEveryHours && AM.alertItems ? "; en çok " + AM.alertEveryHours + " saatte bir, en çok " + AM.alertItems + " ilanlık tek bir özet e-postası gönderilir." : ".")
        : "E-posta gönderimi şu an kapalı olduğu için e-posta bildirimi açılamıyor.";
      // E-posta bildirimi: arama başına AÇIK talep. Sunucu açamazsa (e-posta kapalı) kutu eski hâline döner ve neden yazılır.
      $$("#mySearchTable [data-alert]").forEach((cb) => cb.addEventListener("change", async () => {
        const out = $("#mySearchOut");
        cb.disabled = true;
        const r = await A.searchAlert(cb.dataset.alert, cb.checked);
        cb.disabled = false;
        out.hidden = false;
        if (r && r.ok) {
          const x = searches.find((y) => y.sid === cb.dataset.alert); if (x) x.alert = r.alert;
          cb.checked = !!(r.alert && r.alert.on);
          out.textContent = cb.checked ? "Bu arama için e-posta bildirimi açıldı. Her e-postadaki bağlantıyla ya da buradan kapatabilirsiniz." : "Bu arama için e-posta bildirimi kapatıldı.";
        } else {
          cb.checked = !cb.checked;
          out.innerHTML = `<span style="color:var(--over)">${esc((r && r.error) || "Bildirim ayarı kaydedilemedi.")}</span>`;
        }
      }));
      $$("#mySearchTable [data-seen]").forEach((a2) => a2.addEventListener("click", () => {
        A.searchAction(a2.dataset.seen, "seen"); // sonuçlar açıldı → "yeni" sayacı sıfırlanır
      }));
      $$("#mySearchTable [data-search]").forEach((b2) => b2.addEventListener("click", async () => {
        if (!(await UI.confirm("Kayıtlı arama silinsin mi?", { okText: "Sil", danger: true }))) return;
        await A.searchAction(b2.dataset.search, "remove");
        refresh();
      }));
    }

    $("#uSave").addEventListener("click", async () => {
      const out = $("#uOut");
      const r = await A.update({ name: $("#uName").value.trim(), phone: $("#uPhone").value.trim(),
        alias: $("#uAlias").value.trim(), notifyMessages: $("#uNotifyMsg").checked,
        privacy: { hideName: $("#uHideName").checked, hidePhone: $("#uHidePhone").checked, showEmail: $("#uShowEmail").checked, showAvatar: $("#uShowAvatar").checked } });
      out.innerHTML = r && r.ok
        ? '<b style="color:var(--deal)">Bilgileriniz güncellendi ✓</b>'
        : `<span style="color:var(--over)">${esc((r && r.error) || "Güncellenemedi.")}</span>`;
      if (r && r.ok) { const a = $("#authLink"); if (a) a.innerHTML = EMLAK.icon("user") + " " + esc((r.user.name || "").split(" ")[0]); }
      if (r && r.ok) { otp.reset(); renderVerify(); renderListings(); }   // telefon değiştiyse doğrulama sıfırlanır
    });
    // Profil fotoğrafı: tarayıcıda 256 px'e küçültülüp yüklenir
    $("#uAvatarFile").addEventListener("change", async (e) => {
      const f = e.target.files && e.target.files[0]; e.target.value = "";
      if (!f) return;
      const out = $("#uOut");
      try {
        const bmp = await createImageBitmap(f);
        const s = Math.min(1, 256 / Math.max(bmp.width, bmp.height));
        const c = document.createElement("canvas"); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
        c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
        const r = await A.avatar(c.toDataURL("image/jpeg", 0.85));
        if (r && r.ok) { $("#uAvatarImg").innerHTML = `<img src="${esc(r.user.avatar)}" alt="" width="64" height="64">`; out.innerHTML = '<b style="color:var(--deal)">Fotoğraf yüklendi ✓ (ilanlarda görünmesi için “Fotoğrafımı göster” kutusunu işaretleyin)</b>'; }
        else out.innerHTML = `<span style="color:var(--over)">${esc((r && r.error) || "Yüklenemedi.")}</span>`;
      } catch (err) { out.innerHTML = '<span style="color:var(--over)">Fotoğraf açılamadı.</span>'; }
    });
    $("#uAvatarDel").addEventListener("click", async () => {
      const r = await A.avatar(null);
      if (r && r.ok) $("#uAvatarImg").innerHTML = EMLAK.icon("user");
    });
    $("#uPassSave").addEventListener("click", async () => {
      const out = $("#uPassOut");
      const r = await A.update({ currentPassword: $("#uPass0").value, newPassword: $("#uPass1").value });
      out.innerHTML = r && r.ok
        ? '<b style="color:var(--deal)">Şifreniz güncellendi ✓</b>'
        : `<span style="color:var(--over)">${esc((r && r.error) || "Güncellenemedi.")}</span>`;
      if (r && r.ok) { $("#uPass0").value = ""; $("#uPass1").value = ""; }
    });
    $("#uLogout").addEventListener("click", () => { A.logout(); location.href = "index.html"; });

    refresh();
  }

  EMLAK.app.pages["hesap"] = pageHesap;
})();
