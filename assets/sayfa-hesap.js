/**
 * İlan AI — Hesabım (hesap.html)
 * app.js (çekirdek) dosyasından SONRA yüklenir; ortak yardımcılara yalnız EMLAK.app üzerinden erişir
 * ve kendini EMLAK.app.pages["hesap"] olarak kaydeder (yönlendirici <body data-page> ile çağırır).
 */
(function () {
  "use strict";
  const { C, D, A, $, $$, fmt, priceSuffix, esc, UI, userPost, eidsStateHTML, eidsStart, openListingEditor } = EMLAK.app;

  // ── Hesabım: ilanlarım, mesajlarım, hesap bilgileri ─────────────────────
  function pageHesap() {
    // e-Devlet (EİDS) dönüşü: /hesabim?eids=ok | ?eids=hata&kod=TB-0002 (kod yalnız harf/rakam/tire olarak okunur)
    const qs = new URLSearchParams(location.search);
    const eidsRet = qs.get("eids");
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
        <p id="eidsRetryOut" role="status" hidden></p></div>`;
      const rb = $("#eidsRetryBtn");
      if (rb) rb.addEventListener("click", () => eidsStart($("#eidsRetryOut"), rb));
    })();
    if (!D.hasServer() || !A.user()) {
      $("#hesapGate").style.display = "";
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
        box.innerHTML = `<div class="notice"><b>${EMLAK.icon("bell")} Bildirimler</b>${list.slice(0, 5).map((n) => `<p style="margin:8px 0 0${n.read ? ";opacity:.8" : ""}"><b>${esc(n.title)}</b> — ${esc(n.text)} <small style="color:var(--muted)">${esc(new Date(n.at).toLocaleString("tr-TR"))}</small></p>`).join("")}</div>`;
        if (r.unread) fetch("api/my/notifications", { method: "POST", headers: { "X-User-Token": A.token() } }).catch(() => {});
      } catch (e) { /* bildirimler alınamadı: sayfa çalışır */ }
    })();
    const STATUS = {
      active: ["Yayında", "var(--deal)"], pending: ["Beklemede", "var(--accent)"],
      rejected: ["Yayınlanmadı", "var(--over)"],
    };
    let listings = [], messages = [], searches = [];
    let mailReady = false;     // sunucuda e-posta gönderimi açık mı (kapalıysa bildirim anahtarları dürüstçe kapalı görünür)
    // İlanlarım altındaki durum satırı (alert yerine)
    function myNote(msg, bad) {
      const el = $("#myOut"); if (!el) return;
      el.hidden = !msg;
      el.innerHTML = msg ? `<span class="${bad ? "eids-err" : ""}">${bad ? EMLAK.icon("warn") + " " : ""}${esc(msg)}</span>` : "";
      if (msg) el.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }

    // ── Doğrulamalar: telefon (SMS kodu) → hesap türü / VKN → e-Devlet (EİDS)
    let otpTimer = null, otpOpen = false, otpDev = "", otpMsg = null;
    function renderVerify() {
      const u = A.user() || {};
      if (!$("#verifyBox")) return;
      const phone = (u.phone && u.phone.display) || "";
      const pv = u.phoneVerified === true;
      const tuzel = u.accountKind === "tuzel";
      const hasVkn = !!u.vknMasked;
      const ev = !!(u.eids && u.eids.verified === true);
      const state = (ok, text) => `<span class="verify-state ${ok ? "ok" : "no"}">${EMLAK.icon(ok ? "check" : "info")} ${esc(text)}</span>`;
      // 1) Telefon
      $("#vfPhone").innerHTML = `<div class="verify-top"><b>1. Telefon</b>${phone ? state(pv, pv ? "Doğrulandı" : "Doğrulanmadı") : ""}</div>
        ${phone ? `<p class="verify-val">${EMLAK.icon("phone")} ${esc(phone)}</p>` : '<p class="muted">Hesabınızda telefon yok. Aşağıdaki Telefon alanına numaranızı yazıp “Bilgileri Kaydet” deyin.</p>'}
        ${phone && !pv ? `<div class="verify-act">
            <button class="btn sm" id="otpSend" type="button">${otpOpen ? "Kodu yeniden gönder" : "Kod gönder"}</button>
            <span class="otp-row" id="otpRow"${otpOpen ? "" : " hidden"}>
              <label class="sr-only" for="otpCode">6 haneli doğrulama kodu</label>
              <input id="otpCode" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="6 haneli kod">
              <button class="btn sm ghost" id="otpVerify" type="button">Doğrula</button>
            </span></div>
          <p class="kf-hint">Numaranıza SMS ile tek kullanımlık bir kod gönderilir.</p>
          ${otpDev ? `<p class="kf-hint" id="otpDev">Test modu kodu: <b>${esc(otpDev)}</b></p>` : ""}
          <p class="notice" id="otpOut" role="status"${otpMsg ? "" : " hidden"}>${otpMsg ? `<span class="${otpMsg.bad ? "eids-err" : ""}">${esc(otpMsg.text)}</span>` : ""}</p>` : ""}`;
      const sendBtn = $("#otpSend");
      if (sendBtn) {
        sendBtn.addEventListener("click", sendOtp);
        if (otpLeft() > 0) tickOtp();
        $("#otpVerify").addEventListener("click", verifyOtp);
        $("#otpCode").addEventListener("keydown", (e) => { if (e.key === "Enter") verifyOtp(); });
      }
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
    let otpUntil = 0;
    const otpLeft = () => Math.max(0, Math.ceil((otpUntil - Date.now()) / 1000));
    function tickOtp() {
      clearInterval(otpTimer);
      const paint = () => {
        const b = $("#otpSend"); if (!b) { clearInterval(otpTimer); return; }
        const n = otpLeft();
        b.disabled = n > 0;
        b.textContent = n > 0 ? "Yeniden gönder (" + n + " sn)" : (otpOpen ? "Kodu yeniden gönder" : "Kod gönder");
        if (n <= 0) clearInterval(otpTimer);
      };
      paint();
      otpTimer = setInterval(paint, 1000);
    }
    async function sendOtp() {
      const b = $("#otpSend"); if (b) b.disabled = true;
      const { j } = await userPost("api/my/phone/otp", {});
      if (j && j.ok) {
        otpOpen = true;
        otpDev = j.devCode ? String(j.devCode).slice(0, 12) : "";
        otpUntil = Date.now() + (Number(j.cooldownSec) > 0 ? Number(j.cooldownSec) : 60) * 1000;
        otpMsg = { text: "Kod gönderildi. Telefonunuza gelen 6 haneli kodu girin." };
      } else {
        // Bekleme süresi dönüyorsa az önce bir kod gönderilmiştir (ör. sayfa yenilendi): kod girişi açık kalsın
        if (j && Number(j.retryAfterSec) > 0) { otpUntil = Date.now() + Number(j.retryAfterSec) * 1000; otpOpen = true; }
        otpMsg = { text: (j && j.error) || "Kod gönderilemedi.", bad: true };
      }
      renderVerify();
      const c = $("#otpCode"); if (c && otpOpen) c.focus();
    }
    async function verifyOtp() {
      const code = ($("#otpCode").value || "").replace(/\D/g, "");
      if (code.length !== 6) { otpMsg = { text: "6 haneli kodu girin.", bad: true }; const o = $("#otpOut"); o.hidden = false; o.innerHTML = '<span class="eids-err">6 haneli kodu girin.</span>'; return; }
      const vb = $("#otpVerify"); vb.disabled = true;
      const { j } = await userPost("api/my/phone/verify", { code });
      if (j && j.ok) {
        otpOpen = false; otpDev = ""; otpMsg = null; otpUntil = 0; clearInterval(otpTimer);
        await A.refresh();   // oturumdaki kullanıcı nesnesini tazeler (phoneVerified)
        renderVerify();
        return;
      }
      otpMsg = { text: ((j && j.error) || "Kod doğrulanamadı.") + (j && j.left != null && !/kalan/i.test(j.error || "") ? " Kalan deneme: " + Number(j.left) + "." : ""), bad: true };
      renderVerify();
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

    async function refresh() {
      const [a, b, sr] = await Promise.all([A.myListings(), A.myMessages(), A.mySearches()]);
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
      const u = A.user() || {};
      $("#hesapWelcome").textContent = (u.name || "") + " · " + (u.email || "");
      $("#myStats").innerHTML = [
        ["Yayında", listings.filter((l) => l.status === "active").length],
        ["Bekleyen", listings.filter((l) => l.status === "pending").length],
        ["Toplam Görüntülenme", listings.reduce((t, l) => t + (l.views || 0), 0)],
        ["Mesaj", messages.length + sent.length],
        ["Kayıtlı Arama", searches.length],
      ].map(([k, v]) => `<div class="stat-box"><b>${fmt(v)}</b><span>${esc(k)}</span></div>`).join("")
        // Fotoğraf alanı: üye kotasını dolmadan görsün.
        + (a.storage ? (() => {
          const mb = (x) => (x / 1048576).toFixed(1);
          const pct = a.storage.quotaBytes ? Math.min(100, Math.round(a.storage.usedBytes / a.storage.quotaBytes * 100)) : 0;
          return `<div class="stat-box"><b>${mb(a.storage.usedBytes)} / ${mb(a.storage.quotaBytes)} MB</b>` +
            `<span>Fotoğraf Alanı (%${pct})</span></div>`;
        })() : "");
      updateMsgBadge();
      const yeni = searches.reduce((t, x) => t + (x.newCount || 0), 0);
      $("#mySearchBadge").textContent = yeni ? "(" + yeni + " yeni)" : (searches.length ? "(" + searches.length + ")" : "");
      renderListings();
      renderMessages();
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

    function renderListings() {
      $("#myCount").textContent = listings.length + " ilan";
      $("#myTable").innerHTML = '<tr><th>İlan</th><th>Fiyat</th><th>Durum</th><th style="text-align:right">İşlem</th></tr>' +
        (listings.length ? listings.map((l) => {
          const [sl, sc] = STATUS[l.status] || ["—", "var(--muted)"];
          const es = l.eidsCheck || null;
          // EİDS durumuna göre tek eylem: e-Devlet doğrulaması / yeniden dene / ilanı yenile (hepsi "eids-submit")
          const renewDays = Number((C.eids || {}).renewBeforeDays) || 0;
          const until = es && es.publishUntil ? new Date(es.publishUntil).getTime() : NaN;
          const nearEnd = es && es.state === "ONAYLI" && !isNaN(until) && renewDays > 0 && until - Date.now() <= renewDays * 86400000;
          const eidsAct = !es ? null
            : es.state === "KULLANICI_KODU_GEREKLI" ? ["verify", "e-Devlet ile doğrula"]
            : ["HATALI_ALAN", "DOGRULAMA_GEREKLI", "REDDEDILDI"].indexOf(es.state) >= 0 ? ["submit", "Yeniden dene"]
            : (es.state === "SURESI_DOLDU" || nearEnd) ? ["submit", "İlanı yenile"] : null;
          return `<tr>
            <td>${l.status === "active"
              ? `<a href="ilan.html?id=${encodeURIComponent(l.id)}"><b>${esc(l.title)}</b></a>`
              : `<b>${esc(l.title)}</b> <a href="ilan.html?id=${encodeURIComponent(l.id)}" style="font-size:0.85rem">(önizle)</a>`}<br>
              <small style="color:var(--muted)">${esc(l.id)} · ${esc(l.city)}/${esc(l.district)} · ${new Date(l.date).toLocaleDateString("tr-TR")} · ${EMLAK.icon("eye")} ${fmt(l.views || 0)}${(l.photos || []).length ? " · " + EMLAK.icon("camera") + " " + l.photos.length : " · fotoğrafsız"}${l.featured ? " · " + EMLAK.icon("star") : ""}</small></td>
            <td><b>${fmt(l.price)} ₺${priceSuffix(l)}</b></td>
            <td class="my-state">${es && es.state === "ONAYLI" && l.status === "active" ? "" : `<span style="color:${sc};font-weight:700">${sl}</span>`}${eidsStateHTML(l)}</td>
            <td style="text-align:right" class="my-acts">
              ${eidsAct ? `<button class="btn sm" data-eids-act="${eidsAct[0]}" data-id="${esc(l.id)}" type="button">${esc(eidsAct[1])}</button>` : ""}
              ${l.status === "active" && (l.segment || "emlak") !== "diger" && !(window.EMLAK_STATUS && window.EMLAK_STATUS.publishEnabled === false)
                ? `<a class="btn ghost sm" href="ihale-olustur.html?ilan=${encodeURIComponent(l.id)}">${EMLAK.icon("gavel")} İhaleye çıkar</a>` : ""}
              <button class="btn ghost sm" data-my="edit" data-id="${esc(l.id)}">Düzenle</button>
              <button class="btn ghost sm" data-my="remove" data-id="${esc(l.id)}" style="color:var(--over);border-color:var(--over)">Sil</button>
            </td></tr>`;
        }).join("") : '<tr><td colspan="4" style="text-align:center;color:var(--muted);padding:24px">Henüz ilanınız yok. <a href="ilan-ver.html">İlk ilanınızı verin →</a></td></tr>');
      $$("#myTable [data-eids-act]").forEach((b) => b.addEventListener("click", async () => {
        if (b.dataset.eidsAct === "verify") { myNote(""); const e = await eidsStart($("#myOut"), b); if (e) $("#myOut").scrollIntoView({ behavior: "smooth", block: "nearest" }); return; }
        b.disabled = true;
        const r = await A.myAction(b.dataset.id, "eids-submit");
        if (r && r.ok) { await refresh(); myNote("EİDS yetki sorgusu başlatıldı. Sonuç bu tabloda ve bildirimlerinizde görünecek."); return; }
        b.disabled = false;
        const NEED = { phone: "Önce telefonunuzu doğrulayın (Hesap Bilgileri › Doğrulamalar).", vkn: "Önce vergi kimlik numaranızı kaydedin (Hesap Bilgileri › Doğrulamalar).", eids: "Önce e-Devlet (EİDS) kimlik doğrulamasını tamamlayın (Hesap Bilgileri › Doğrulamalar).", config: "EİDS sorgusu şu an kullanılamıyor. Lütfen daha sonra tekrar deneyin." };
        myNote((r && (NEED[r.need] || r.error)) || "İşlem tamamlanamadı.", true);
      }));
      $$("#myTable [data-my]").forEach((btn) => btn.addEventListener("click", async () => {
        const l = listings.find((x) => x.id === btn.dataset.id);
        if (!l) return;
        if (btn.dataset.my === "remove") {
          if (!(await UI.confirm("İlan kalıcı olarak silinecek. Emin misiniz?", { okText: "Sil", danger: true }))) return;
          const r = await A.myAction(l.id, "remove");
          if (r && r.error) UI.notice(r.error, "error");
          refresh();
          return;
        }
        openListingEditor(l, (patch) => A.myAction(l.id, "edit", patch).then((r) => {
          if (!r || !r.error) {
            refresh();
            if (r && r.status === "pending") myNote("İlan güncellendi. Değişiklik, yeniden doğrulama tamamlandığında yayına girer.");
          }
          return r;
        }));
      }));
    }

    // ── Mesajlarım: gelen (satıcı) + gönderdiklerim (alıcı) tek konuşma listesinde
    let sent = [], openMid = null;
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
        </button>`).join("") : '<p class="convo-empty">Henüz mesajınız yok. İlan sayfalarındaki “Satıcıya Mesaj Gönder” ile yazışma başlatabilirsiniz.</p>';
      $$("#convoList .convo-item").forEach((bt) => bt.addEventListener("click", () => openConvo(bt.dataset.mid)));
      if (openMid) drawThread();
    }
    function drawThread() {
      const c = convos().find((x) => x.m.mid === openMid);
      const box = $("#convoThread");
      if (!c) { box.innerHTML = '<p class="convo-empty">Bir konuşma seçin.</p>'; return; }
      const { m, role } = c;
      // İlk mesaj alıcıdandır; thread girdileri sırayla
      const items = [{ from: "buyer", text: m.message, date: m.date }].concat(m.thread || []);
      const canReply = role === "buyer" || !!m.buyerId;
      box.innerHTML = `
        <div class="convo-head"><a href="ilan.html?id=${encodeURIComponent(m.listingId)}"><b>${esc(m.listingTitle || m.listingId)}</b></a>
          ${role === "seller" ? `<small>${esc(m.name || "")}${m.phone ? ` · <a href="tel:${esc(String(m.phone).replace(/[^\d+]/g, ""))}">${esc(m.phone)}</a>` : ""}</small>` : ""}</div>
        <div class="convo-msgs" id="convoMsgs">${items.map((it) => `
          <div class="cmsg ${it.from === role ? "me" : "them"}">${esc(it.text)}<small>${new Date(it.date).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" })}</small></div>`).join("")}</div>
        ${canReply ? `<div class="convo-reply"><textarea id="convoText" rows="2" maxlength="1200" placeholder="Yanıtınızı yazın…"></textarea>
          <button class="btn sm" id="convoSend" type="button">Gönder</button></div>`
          : `<p class="notice">Bu kişi üye olmadan yazdı; telefon ya da WhatsApp ile dönebilirsiniz.
             ${m.phone ? `<a class="btn sm ghost" style="margin-top:8px" target="_blank" rel="noopener" href="https://wa.me/${esc(String(m.phone).replace(/\D/g, "").replace(/^0/, "90"))}">WhatsApp</a>` : ""}</p>`}`;
      const msgsEl = $("#convoMsgs");
      msgsEl.scrollTop = msgsEl.scrollHeight;
      const send = $("#convoSend");
      if (send) send.addEventListener("click", async () => {
        const t = $("#convoText").value.trim();
        if (!t) return;
        send.disabled = true;
        const r = await A.myReply(m.mid, t);
        send.disabled = false;
        if (r && r.ok) { m.thread = r.thread; renderMessages(); }
        else UI.notice((r && r.error) || "Gönderilemedi.", "error");
      });
    }
    async function openConvo(mid) {
      openMid = mid;
      const c = convos().find((x) => x.m.mid === mid);
      if (c && c.unread) {
        if (c.role === "seller") c.m.sellerRead = true; else c.m.buyerRead = true;
        A.myMsgRead(mid);
        updateMsgBadge();
      }
      renderMessages();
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
    { const tabOf = { "#mesajlar": "messages", "#profil": "profile", "#aramalar": "searches" }[location.hash] || (eidsRet ? "profile" : "");
      if (tabOf) { const t = $('#myTabs [data-tab="' + tabOf + '"]'); if (t) t.click(); } }


    // Kayıtlı aramalar tablosu
    function renderSearches() {
      $("#mySearchTable").innerHTML = '<tr><th>Arama</th><th>Sonuç</th><th style="text-align:right">İşlem</th></tr>' +
        (searches.length ? searches.map((x) => `<tr>
          <td><b>${esc(x.name)}</b><br><small style="color:var(--muted)">${new Date(x.created).toLocaleDateString("tr-TR")} tarihinde kaydedildi</small>
            <label class="auc-check" style="margin-top:8px;font-size:.88rem;max-width:250px"><input type="checkbox" data-alert="${esc(x.sid)}"${x.alert && x.alert.on ? " checked" : ""}${mailReady || (x.alert && x.alert.on) ? "" : " disabled"}> Bu aramaya uyan yeni ilanları e-postayla bildir</label></td>
          <td>${fmt(x.total || 0)} ilan${x.newCount ? ` <span class="badge badge-deal" style="position:static;display:inline-block">${x.newCount} yeni</span>` : ""}</td>
          <td style="text-align:right;white-space:nowrap">
            <a class="btn sm" href="ilanlar.html?${esc(x.qs)}" data-seen="${esc(x.sid)}">Sonuçları Aç</a>
            <button class="btn ghost sm" data-search="${esc(x.sid)}" style="color:var(--over);border-color:var(--over)">Sil</button>
          </td></tr>`).join("")
          : '<tr><td colspan="3" style="text-align:center;color:var(--muted);padding:24px">Kayıtlı aramanız yok. <a href="ilanlar.html">İlanlar</a> sayfasında filtreleyip “Aramayı Kaydet” deyin.</td></tr>');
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
      if (r && r.ok) { otpOpen = false; otpDev = ""; otpMsg = null; renderVerify(); }   // telefon değiştiyse doğrulama sıfırlanır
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
