/**
 * İlan AI — yönetim paneli (admin.html)
 * app.js (çekirdek) dosyasından SONRA yüklenir; ortak yardımcılara yalnız EMLAK.app üzerinden erişir
 * ve kendini EMLAK.app.pages["admin"] olarak kaydeder (yönlendirici <body data-page> ile çağırır).
 */
(function () {
  "use strict";
  const {
    D, A, $, $$, fmt, priceSuffix, adminTokKey, adminLogoutKey, adminToken, esc, UI, safeJson, fmtDay, eidsStateHTML,
    openConfirmModal, openListingEditor
  } = EMLAK.app;

  // ── Yönetim paneli (admin.html) ─────────────────────────────────────────
  function pageAdmin() {
    let reports = [];          // şikayetler (refresh doldurur)
    if (!D.hasServer()) {
      $("#staticWrap").style.display = "block";
      $("#loginWrap").style.display = "none";
      return;
    }
    const show = (logged) => {
      $("#loginWrap").style.display = logged ? "none" : "";
      $("#panelWrap").style.display = logged ? "" : "none";
    };
    // İlanlar yalnız EİDS olumlu yanıtıyla yayına girer; panelde elle "Yayınla" yoktur.
    const NOTE_EIDS = `İlanlar yalnız EİDS olumlu yanıtıyla yayına girer; yönetici dahil kimse elle yayına alamaz.
      Yayından kaldırma, şikayet ve 'yetki düştü' işlemleri sizdedir.`;
    // Hata fırlatmayan sürüm (uç henüz yoksa / JSON değilse {error} döner); 401 → giriş ekranı
    async function apiS(pathname, opts) {
      const r = await safeJson(pathname, Object.assign({
        headers: { "Content-Type": "application/json", "X-Admin-Token": adminToken(), "X-User-Token": A.token() },
      }, opts));
      if (r.status === 401) { sessionStorage.removeItem(adminTokKey); show(false); }
      return r.j;
    }
    async function api(pathname, opts) {
      // Yetki iki kaynaktan gelebilir: admin şifre jetonu ya da yönetici üye oturumu
      const r = await fetch(pathname, Object.assign({
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Token": adminToken(),
          "X-User-Token": A.token(),
        },
      }, opts));
      if (r.status === 401) { sessionStorage.removeItem(adminTokKey); show(false); throw new Error("unauthorized"); }

      return r.json();
    }
    let rows = [], msgs = [], users = [];
    const STATUS = {
      active: ["Yayında", "var(--deal)"],
      pending: ["Beklemede", "var(--accent)"],
      rejected: ["Yayında Değil", "var(--over)"],
    };

    // Fotoğraf deposu doluluk kutusu (kota config.upload.quota'dan gelir).
    function renderStorage(st) {
      const box = $("#storageBox");
      if (!box) return;
      if (!st) { box.style.display = "none"; return; }
      box.style.display = "";
      const mb = (b) => (b / 1048576).toFixed(b < 10485760 ? 1 : 0) + " MB";
      const pct = Math.min(100, st.usedPct || 0);
      const fill = $("#storageFill");
      fill.style.width = pct + "%";
      fill.style.background = pct >= 95 ? "var(--over)" : pct >= (st.warnPct || 80) ? "var(--accent)" : "var(--deal)";
      $("#storageTxt").textContent =
        `${mb(st.usedBytes)} / ${mb(st.siteQuotaBytes)} kullanıldı (%${pct}) · ${st.files} dosya · ` +
        `üye başına ${Object.keys(st.userQuotaByType || {}).length ? Object.keys(st.userQuotaByType).map((k) => ({ bireysel: "bireysel", emlak_isletmesi: "emlak işletmesi", galeri: "galeri" }[k] || k) + " " + mb(st.userQuotaByType[k])).join(" · ") : mb(st.userQuotaBytes)}, ilan başına ${mb(st.listingQuotaBytes)} sınır`;
      $("#storageTop").innerHTML = (st.topUsers || []).length
        ? "<b>En çok yer kaplayanlar:</b> " + st.topUsers.slice(0, 5).map((u) =>
            `${esc(u.name || u.uid)} — ${mb(u.bytes)}${u.quotaBytes ? " / " + mb(u.quotaBytes) : ""} (${u.listings} ilan)`).join(" · ")
        : "";
      const warn = $("#storageWarn");
      if (warn) {
        warn.style.display = pct >= (st.warnPct || 80) ? "" : "none";
        const t = $("#storageWarnTxt");
        if (t) t.textContent = `${mb(st.usedBytes)} / ${mb(st.siteQuotaBytes)} (%${pct}). ` +
          "Eski ilanların fotoğraflarını temizleyin ya da Volume boyutunu büyütün.";
      }
    }

    async function refresh() {
      const j = await api("api/admin/listings", { method: "GET" });
      rows = j.listings || [];
      { const note = $("#adminNote"); if (note) note.textContent = NOTE_EIDS; }
      // Kalıcılık uyarısı: Railway'de Volume + DATA_DIR yoksa her dağıtımda
      // ilanlar/mesajlar sıfırlanır — yedek almak şart.
      const warn = $("#persistWarn");
      if (warn) warn.style.display = j.persistent === false ? "" : "none";
      // Fotoğraf dizini yazılamıyorsa en tepede kırmızı uyarı
      const uw = $("#uploadWarn");
      if (uw) {
        uw.style.display = j.uploadsOk === false ? "" : "none";
        const ue = $("#uploadErr");
        if (ue) ue.textContent = (j.uploadsError || "bilinmiyor") + " · " + (j.uploadDir || "");
      }
      renderStorage(j.storage);
      try {
        const m = await api("api/admin/messages", { method: "GET" });
        msgs = m.messages || [];
      } catch (e) { msgs = []; }
      try {
        const uu = await api("api/admin/users", { method: "GET" });
        users = uu.users || [];
      } catch (e) { users = []; }
      try {
        const rr = await api("api/admin/reports", { method: "GET" });
        reports = rr.reports || [];
      } catch (e) { reports = []; }
      renderReports();
      const unread = msgs.filter((m) => !m.read).length;
      const stats = [
        ["Yayında", rows.filter((l) => l.status === "active").length],
        ["Bekleyen", rows.filter((l) => l.status === "pending").length],
        ["Vitrinde", rows.filter((l) => l.featured && l.status === "active").length],
        ["Toplam Görüntülenme", rows.reduce((a, l) => a + (l.views || 0), 0)],
        ["Okunmamış Mesaj", unread],
        ["Üye", users.length],
      ];
      $("#adminStats").innerHTML = stats.map(([k, v]) => `<div class="stat-box"><b>${fmt(v)}</b><span>${esc(k)}</span></div>`).join("");
      $("#msgBadge").textContent = unread ? "(" + unread + ")" : "";
      $("#userBadge").textContent = users.length ? "(" + users.length + ")" : "";
      render();
      renderMsgs();
      renderUsers();
    }

    // İlan sahibi etiketi: üye hesabı varsa adı/e-postası, yoksa yönetici girişi
    function ownerLabel(l) {
      const u = users.find((x) => x.uid === l.ownerId);
      return u ? u.name + " (" + u.email + ")" : (l.ownerId ? "üye silinmiş" : "yönetici");
    }

    // ── Denetim notu (ai-denetim.js): ilanı ETKİLEMEZ, yalnız yöneticiye bilgi verir ─────────────
    const modFlags = (l) => (l && l.mod && Array.isArray(l.mod.flags) ? l.mod.flags : []);
    const MOD_AI = { ok: "tamamlandı", kapali: "kapalı (API anahtarı yok)", bekliyor: "sırada", hata: "başarısız" };
    let modCodes = null;   // kod → etiket (config.moderation.check.codes)
    function modLabel(code) {
      if (!modCodes) modCodes = ((((EMLAK.config || {}).moderation || {}).check) || {}).codes || {};
      return modCodes[code] || code;
    }
    function openModDialog(l) {
      const host = $("#editModal");
      if (!host) return;
      const flags = modFlags(l);
      const close = () => { document.removeEventListener("keydown", onKey); host.innerHTML = ""; };
      const onKey = (e) => { if (e.key === "Escape") close(); };
      host.innerHTML = `<div class="modal-back" id="modBack">
        <div class="modal-card modal-note" role="dialog" aria-modal="true" aria-label="Denetim notu">
          <div class="modal-head"><b>Denetim notu — ${esc(l.id)}</b>
            <button class="icon-btn" id="modClose" type="button" aria-label="Kapat">${EMLAK.icon("close")}</button></div>
          <p class="muted"><b>${esc(l.title)}</b><br>AI denetimi: ${esc(MOD_AI[(l.mod || {}).ai] || "—")}</p>
          <ul class="mod-flags">${flags.map((f) => `<li class="mod-flag">
            <div class="mod-flag-head"><b>${esc(modLabel(f.code))}</b> ${f.src === "ai" ? EMLAK.chip("ai") : '<span class="mod-src">Kural</span>'}</div>
            ${f.note ? `<p class="mod-note">${esc(f.note)}</p>` : ""}</li>`).join("")}</ul>
          <p class="muted">Bu not ilanı gizlemez, geciktirmez ve ilan sahibine gösterilmez. Karar sizindir; gerekirse “Yayından Kaldır”ı kullanın.</p>
          <div class="cf-actions">
            <button class="btn" id="modSeen" type="button">Gördüm</button>
            <button class="btn ghost" id="modRecheck" type="button">Yeniden denetle</button>
          </div>
        </div></div>`;
      document.addEventListener("keydown", onKey);
      $("#modClose").addEventListener("click", close);
      $("#modBack").addEventListener("click", (e) => { if (e.target.id === "modBack") close(); });
      const act = (action, okMsg) => async (ev) => {
        const b = ev.currentTarget; b.disabled = true;
        try {
          const r = await api("api/admin/action", { method: "POST", body: JSON.stringify({ id: l.id, action }) });
          if (r && r.error) { UI.notice(r.error, "error"); b.disabled = false; return; }
          if (okMsg) UI.notice(okMsg);
        } catch (e) { b.disabled = false; return; }   // 401 → giriş ekranı
        close(); refresh().catch(() => {});
      };
      $("#modSeen").addEventListener("click", act("mod-seen"));
      $("#modRecheck").addEventListener("click", act("mod-recheck", "İlan yeniden denetlendi; AI sonucu birkaç saniye içinde gelir."));
      $("#modSeen").focus();
    }

    // ── İlan listesi ─────────────────────────────────────────────────────
    function render() {
      const f = $("#adminFilter").value;
      const q = $("#adminSearch").value.trim().toLocaleLowerCase("tr");
      const list = rows.filter((l) => (!f || (f === "flagged" ? modFlags(l).length > 0 : l.status === f)) &&
        (!q || (l.title || "").toLocaleLowerCase("tr").includes(q) || l.id.toLowerCase().includes(q)));
      $("#adminCount").textContent = list.length + " ilan";
      $("#adminTable").innerHTML = '<tr><th>İlan</th><th>Fiyat</th><th>Durum</th><th style="text-align:right">İşlem</th></tr>' +
        (list.length ? list.map((l) => {
          const [sl, sc] = STATUS[l.status] || ["—", "var(--muted)"];
          return `<tr>
            <td><a href="ilan.html?id=${encodeURIComponent(l.id)}" target="_blank" rel="noopener"><b>${esc(l.title)}</b></a><br>
              <small style="color:var(--muted)">${esc(l.id)} · ${l.segment === "vasita" ? "Araç" : "Taşınmaz"} · ${esc(l.city)}/${esc(l.district)} · ${esc(ownerLabel(l))} · ${new Date(l.date).toLocaleDateString("tr-TR")} · ${EMLAK.icon("eye")} ${fmt(l.views || 0)}${(l.photos || []).length ? " · " + EMLAK.icon("camera") + " " + l.photos.length : " · fotoğrafsız"}${l.featured ? " · " + EMLAK.icon("star") + " Öne Çıkan" : ""}</small>
              ${(l.details || {}).tasinmazNo ? `<br><small>${EMLAK.icon("idcard")} Taşınmaz No: <b>${esc(l.details.tasinmazNo)}</b>${(l.seller || {}).license ? " · Yetki No: <b>" + esc(l.seller.license) + "</b>" : ""}</small>` : (l.segment || "emlak") === "emlak" ? '<br><small style="color:var(--over)">' + EMLAK.icon("warn") + ' Taşınmaz numarası yok</small>' : ""}
              ${(l.dupOf || []).length ? `<br><small style="color:var(--over);font-weight:700">${EMLAK.icon("warn")} Aynı taşınmaz numarası başka ilanda: ${esc(l.dupOf.join(", "))} — onaylamadan önce kontrol edin</small>` : ""}
              ${l.reported ? '<br><small style="color:var(--over);font-weight:700">' + EMLAK.icon("flag") + ' Şikayetler nedeniyle incelemede</small>' : ""}
              ${l.eids && l.eids.expires ? `<br><small class="muted">Eski (elle yüklenen) izin belgesi · bitiş ${esc(fmtDay(l.eids.expires + "T12:00:00"))} · <a href="#" data-eids-open="${esc(l.id)}">Belgeyi aç</a></small>` : ""}</td>
            <td><b>${fmt(l.price)} ₺${priceSuffix(l)}</b></td>
            <td class="my-state"><span style="color:${sc};font-weight:700">${sl}</span>${eidsStateHTML(l) || ((l.segment || "emlak") !== "diger" && l.status !== "active" ? '<small class="eids-msg">EİDS sorgusu yok</small>' : "")}</td>
            <td style="text-align:right;white-space:nowrap">
              ${modFlags(l).length ? `<button class="btn${l.mod.seenAt ? " ghost " : " "}sm mod-btn" data-act="mod" data-id="${esc(l.id)}">${EMLAK.icon("flag")} Denetim notu (${modFlags(l).length})</button>` : ""}
              ${l.status === "pending" ? `<button class="btn ghost sm" data-act="reject" data-id="${esc(l.id)}">Reddet</button>` : ""}
              ${l.status === "active" ? `<button class="btn ghost sm" data-act="reject" data-id="${esc(l.id)}">Yayından Kaldır</button>` : ""}
              ${l.status === "active" ? `<button class="btn ${l.vitrinReq ? "" : "ghost "}sm" data-act="vitrin" data-id="${esc(l.id)}">${EMLAK.icon("star")} ${l.vitrinReq ? "Vitrin talebi" : l.featured ? "Vitrinde" : "Vitrin"}</button>` : ""}
              <button class="btn ghost sm" data-act="edit" data-id="${esc(l.id)}">Düzenle</button>
              <button class="btn ghost sm" data-act="remove" data-id="${esc(l.id)}" style="color:var(--over);border-color:var(--over)">Sil</button>
            </td></tr>`;
        }).join("") : '<tr><td colspan="4" style="text-align:center;color:var(--muted);padding:24px">Bu durumda ilan yok.</td></tr>');
      $$("#adminTable [data-eids-open]").forEach((a) => a.addEventListener("click", async (e) => {
        e.preventDefault();
        const r = await fetch("api/listing/eids-doc?id=" + encodeURIComponent(a.dataset.eidsOpen), { headers: { "X-Admin-Token": adminToken(), "X-User-Token": A.token() } });
        if (!r.ok) { UI.notice("Belge açılamadı.", "error"); return; }
        const url = URL.createObjectURL(await r.blob()); window.open(url, "_blank"); setTimeout(() => URL.revokeObjectURL(url), 60000);
      }));
      $$("#adminTable [data-act]").forEach((b) => b.addEventListener("click", async () => {
        const act = b.dataset.act, id = b.dataset.id;
        if (act === "vitrin") {
          const lv = rows.find((x) => x.id === id);
          if (lv) EMLAK.app.openVitrin(lv, { admin: true, submit: async (value) => {
            const r = await api("api/admin/action", { method: "POST", body: JSON.stringify({ id, action: "vitrin", value }) });
            if (!r || !r.error) refresh().catch(() => {});
            return r;
          } });
          return;
        }
        if (act === "mod") { const lm = rows.find((x) => x.id === id); if (lm) openModDialog(lm); return; }
        if (act === "edit") {
          const l = rows.find((x) => x.id === id);
          openListingEditor(l, (patch) =>
            api("api/admin/action", { method: "POST", body: JSON.stringify({ id: l.id, action: "edit", value: patch }) })
              .then((r) => { if (!r || !r.error) refresh().catch(() => {}); return r; }));
          return;
        }
        const l0 = rows.find((x) => x.id === id);
        if (act === "reject" && l0 && l0.status === "active" &&
            !(await UI.confirm("İlan yayından kaldırılacak ve ziyaretçilere görünmeyecek. Emin misiniz?", { okText: "Yayından kaldır", danger: true }))) return;
        if (act === "remove" && !(await UI.confirm("İlan kalıcı olarak silinecek. Emin misiniz?", { okText: "Sil", danger: true }))) return;
        try {
          const r = await api("api/admin/action", { method: "POST", body: JSON.stringify({ id, action: act }) });
          if (r && r.error) UI.notice(r.error, "error");
        } catch (e) { /* 401 → giriş ekranına döner */ }
        refresh().catch(() => {});
      }));
    }

    // ── Mesajlar ─────────────────────────────────────────────────────────
    function renderMsgs() {
      const only = $("#msgFilter").value;
      const list = msgs.filter((m) => (only !== "new" || !m.read));
      $("#msgCount").textContent = list.length + " mesaj";
      $("#msgTable").innerHTML = '<tr><th>Gönderen</th><th>Mesaj</th><th style="text-align:right">İşlem</th></tr>' +
        (list.length ? list.map((m) => `<tr${m.read ? "" : ' style="background:color-mix(in srgb, var(--primary) 6%, transparent)"'}>
          <td><b>${esc(m.name)}</b><br>
            <a href="tel:${esc(String(m.phone).replace(/[^\d+]/g, ""))}">${esc(m.phone)}</a>
            ${m.email ? `<br><a href="mailto:${esc(m.email)}">${esc(m.email)}</a>` : ""}
            <br><small style="color:var(--muted)">${new Date(m.date).toLocaleString("tr-TR")}</small></td>
          <td>${esc(m.message)}<br><small style="color:var(--muted)">İlan: <a href="ilan.html?id=${encodeURIComponent(m.listingId)}" target="_blank" rel="noopener">${esc(m.listingTitle || m.listingId)}</a></small></td>
          <td style="text-align:right;white-space:nowrap">
            <a class="btn sm ghost" href="https://wa.me/${esc(String(m.phone).replace(/\D/g, "").replace(/^0/, "90"))}" target="_blank" rel="noopener">WhatsApp</a>
            <button class="btn ghost sm" data-msg="${esc(m.mid)}" data-mact="${m.read ? "unread" : "read"}">${m.read ? "Okunmadı" : "Okundu"}</button>
            <button class="btn ghost sm" data-msg="${esc(m.mid)}" data-mact="remove" style="color:var(--over);border-color:var(--over)">Sil</button>
          </td></tr>`).join("")
          : '<tr><td colspan="3" style="text-align:center;color:var(--muted);padding:24px">Henüz mesaj yok.</td></tr>');
      $$("#msgTable [data-msg]").forEach((b) => b.addEventListener("click", async () => {
        if (b.dataset.mact === "remove" && !(await UI.confirm("Mesaj silinecek. Emin misiniz?", { okText: "Sil", danger: true }))) return;
        try {
          await api("api/admin/message", { method: "POST", body: JSON.stringify({ id: b.dataset.msg, action: b.dataset.mact }) });
        } catch (e) { /* 401 */ }
        refresh().catch(() => {});
      }));
    }

    // ── Üyeler ───────────────────────────────────────────────────────────
    const UTYPE = { bireysel: "Bireysel", emlak_isletmesi: "Emlak işletmesi", galeri: "Galeri" };
    function filteredUsers() {
      const q = $("#userSearch").value.trim().toLocaleLowerCase("tr");
      const f = $("#userFilter") ? $("#userFilter").value : "";
      return users.filter((u) => (!q || (u.name || "").toLocaleLowerCase("tr").includes(q) || (u.email || "").includes(q)) &&
        (!f || (f === "notify" ? !!u.launchNotifyAt : f === "eids" ? !!(u.eids && u.eids.verified) : (u.userType || "bireysel") === f)));
    }
    function userBadges(u) {
      const b = [`<span class="chip" style="padding:2px 8px">${esc(UTYPE[u.userType] || "Bireysel")}${u.accountKind === "tuzel" ? " · tüzel" : ""}</span>`];
      if (u.phoneVerified) b.push(`<span class="chip" style="padding:2px 8px">${EMLAK.icon("phone")} doğrulandı</span>`);
      if (u.eids && u.eids.verified) b.push(`<span class="chip eids-chip" style="padding:2px 8px">${EMLAK.icon("shield")} EİDS</span>`);
      if (u.launchNotifyAt) b.push(`<span class="chip" style="padding:2px 8px" title="Açık rıza: ${esc(new Date(u.launchNotifyAt).toLocaleString("tr-TR"))}">${EMLAK.icon("bell")} duyuru izni</span>`);
      return b.join(" ");
    }
    // CSV: Excel'in formül olarak çalıştırmasın diye = + - @ ile başlayan hücreler ' ile kaçırılır
    function usersCsv(list) {
      const cell = (v) => { let s = String(v == null ? "" : v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
      const d = (v) => (v ? new Date(v).toLocaleString("tr-TR") : "");
      const rows = [["Ad Soyad", "E-posta", "Telefon", "Üye türü", "Hesap türü", "Telefon doğrulandı", "EİDS kimliği", "Duyuru izni (açık rıza tarihi)", "Kayıt", "Son giriş", "İlan", "Durum"]]
        .concat(list.map((u) => [u.name, u.email, u.phone && u.phone.display, UTYPE[u.userType] || "Bireysel", u.accountKind === "tuzel" ? "Tüzel" : "Gerçek",
          u.phoneVerified ? "Evet" : "Hayır", u.eids && u.eids.verified ? "Evet" : "Hayır", d(u.launchNotifyAt), d(u.created), d(u.lastLogin), u.listings, u.banned ? "Askıda" : "Aktif"]));
      return "\ufeff" + rows.map((r) => r.map(cell).join(";")).join("\r\n");
    }
    function renderUsers() {
      const list = filteredUsers();
      $("#userCount").textContent = list.length + " üye";
      $("#userTable").innerHTML = '<tr><th>Üye</th><th>İlan</th><th>Durum</th><th style="text-align:right">İşlem</th></tr>' +
        (list.length ? list.map((u) => `<tr>
          <td><b>${esc(u.name)}</b>${u.role === "admin" ? ' <span class="chip" style="padding:2px 8px">yönetici</span>' : ""}<br>
            <span class="user-badges">${userBadges(u)}</span><br>
            <small style="color:var(--muted)"><a href="mailto:${esc(u.email)}">${esc(u.email)}</a>${u.phone && u.phone.display ? " · " + esc(u.phone.display) : ""}<br>
            Kayıt: ${new Date(u.created).toLocaleDateString("tr-TR")}${u.lastLogin ? " · Son giriş: " + new Date(u.lastLogin).toLocaleDateString("tr-TR") : ""}</small></td>
          <td>${fmt(u.listings)}</td>
          <td><span style="color:${u.banned ? "var(--over)" : "var(--deal)"};font-weight:700">${u.banned ? "Askıda" : "Aktif"}</span></td>
          <td style="text-align:right;white-space:nowrap">
            <button class="btn ghost sm" data-user="${esc(u.uid)}" data-uact="${u.role === "admin" ? "unadmin" : "admin"}">${u.role === "admin" ? "Yetkiyi al" : "Yönetici yap"}</button>
            <button class="btn ghost sm" data-user="${esc(u.uid)}" data-uact="${u.banned ? "unban" : "ban"}">${u.banned ? "Askıyı kaldır" : "Askıya al"}</button>
            <button class="btn ghost sm" data-user="${esc(u.uid)}" data-uact="password">Şifre ata</button>
            <button class="btn ghost sm" data-user="${esc(u.uid)}" data-uact="remove" style="color:var(--over);border-color:var(--over)">Sil</button>
          </td></tr>`).join("")
          : '<tr><td colspan="4" style="text-align:center;color:var(--muted);padding:24px">Henüz üye yok.</td></tr>');
      $$("#userTable [data-user]").forEach((b) => b.addEventListener("click", async () => {
        const act = b.dataset.uact;
        let value;
        if (act === "password") {
          value = await UI.prompt("Yeni şifre ata", { label: "Bu üye için yeni şifre (en az 8 karakter)", type: "password", minLength: 8 });
          if (!value) return;
        }
        if (act === "admin" && !(await UI.confirm("Bu üyeye YÖNETİCİ yetkisi verilecek: ilanları yayından kaldırabilir, silebilir ve üyeleri yönetebilir. Emin misiniz?", { okText: "Yönetici yap", danger: true }))) return;
        if (act === "remove" && !(await UI.confirm("Üye ve TÜM ilanları kalıcı olarak silinecek. Emin misiniz?", { okText: "Sil", danger: true }))) return;
        try {
          const r = await api("api/admin/user", { method: "POST", body: JSON.stringify({ id: b.dataset.user, action: act, value }) });
          if (r && r.error) UI.notice(r.error, "error");
          else if (act === "password") UI.notice("Yeni şifre atandı. Üyeye güvenli bir kanaldan iletin.");
        } catch (e) { /* 401 */ }
        refresh().catch(() => {});
      }));
    }

    // Sekmeler
    $$("#adminTabs .tab-btn").forEach((b) => b.addEventListener("click", () => {
      $$("#adminTabs .tab-btn").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      $("#tabListings").style.display = b.dataset.tab === "listings" ? "" : "none";
      $("#tabMessages").style.display = b.dataset.tab === "messages" ? "" : "none";
      $("#tabUsers").style.display = b.dataset.tab === "users" ? "" : "none";
      $("#tabReports").style.display = b.dataset.tab === "reports" ? "" : "none";
      if ($("#tabAuctions")) $("#tabAuctions").style.display = b.dataset.tab === "auctions" ? "" : "none";
      if ($("#tabEids")) { $("#tabEids").style.display = b.dataset.tab === "eids" ? "" : "none"; if (b.dataset.tab === "eids") loadEids().catch(() => {}); }
      if ($("#tabSources")) { $("#tabSources").style.display = b.dataset.tab === "sources" ? "" : "none"; if (b.dataset.tab === "sources") loadSources().catch(() => {}); }
    }));
    // ── Ziyaret kaynakları (çerezsiz, yalnız günlük toplam; docs/uyelik-yonetim.md "BÜYÜME") + IndexNow son sonucu ──
    const SRC_LABEL = { google: "Google", bing: "Bing", yandex: "Yandex", instagram: "Instagram", facebook: "Facebook", whatsapp: "WhatsApp (site)", x: "X / Twitter", youtube: "YouTube",
      "yapay-zeka": "Yapay zekâ asistanları", diger: "Diğer siteler", direkt: "Doğrudan / bilinmiyor", bilinmiyor: "Kaynak bilinmiyor", "diger-kod": "Diğer paylaşım kodları" };
    const SRC_CODE = { wa: "WhatsApp ile paylaşılan bağlantı", fb: "Facebook paylaşımı", ig: "Instagram paylaşımı", x: "X paylaşımı", tg: "Telegram paylaşımı", kopya: "Kopyalanan bağlantı", paylas: "Sistem paylaşımı", qr: "QR kod" };
    const srcName = (k) => (k.indexOf("k:") === 0 ? (SRC_CODE[k.slice(2)] || "Paylaşım kodu: " + k.slice(2)) : (SRC_LABEL[k] || k));
    const rmName = (id) => { const r = (((EMLAK.config || {}).removal || {}).reasons || []).find((x) => x.id === id); return r ? r.label : id; };
    async function loadSources() {
      const box = $("#sourcesAdmin");
      const r = await apiS("api/admin/kaynak", { method: "GET" });
      if (!r || r.error) { box.innerHTML = `<p class="notice"><span class="eids-err">${EMLAK.icon("warn")} Kaynak sayıları alınamadı.</span></p>`; return; }
      const tbl = (rows, empty) => rows.length
        ? `<table class="src-table"><thead><tr><th>Kaynak</th><th>Sayı</th></tr></thead><tbody>${rows.map((x) => `<tr><td>${esc(srcName(x.kaynak))}</td><td>${esc(String(x.n))}</td></tr>`).join("")}</tbody></table>`
        : `<p class="muted">${empty}</p>`;
      const card = (title, d) => `<div class="detail-card"><h3>${esc(title)}</h3>
        <p class="muted" style="margin:6px 0">Dış kaynaktan gelen sayfa açılışları</p>${tbl(d.ziyaret, "Henüz kayıt yok.")}
        <p class="muted" style="margin:12px 0 6px">Üyelikler (kayıt olunan kaynağa göre)</p>${tbl(d.kayit, "Henüz üyelik yok.")}
        <p class="muted" style="margin:12px 0 6px">Sahibinin sildiği yayındaki ilanlar (belirttiği nedene göre)</p>${tbl((d.kaldirma || []).map((x) => ({ kaynak: rmName(x.kaynak), n: x.n })), "Henüz silinen ilan yok.")}</div>`;
      const ix = r.indexnow || {}, last = ix.last;
      const when = (v) => { const d = new Date(v); return v && !isNaN(d) ? d.toLocaleString("tr-TR") : "—"; };
      box.innerHTML = `<div class="src-cols">${card("Son 7 gün", r.son7)}${card("Son 30 gün", r.son30)}</div>
        <p class="notice" style="margin-top:14px">Sayım çerezsizdir ve yalnız günlük toplamlardır: IP, tarayıcı bilgisi ya da kimlik saklanmaz; robotlar ve site içi gezinme sayılmaz.
        Paylaşım bağlantılarındaki <b>?k=</b> kodu kaynağı belirler (wa, fb, ig, x, tg, kopya, paylas, qr); kod yoksa yönlendiren sitenin alan adı sınıflanır.</p>
        <div class="detail-card"><h3>${EMLAK.icon("send")} IndexNow</h3><div class="es-grid">
          <div class="es-cell"><span>Durum</span><b${ix.enabled ? "" : ' class="es-bad"'}>${ix.enabled ? "Açık" : "Kapalı"}</b></div>
          <div class="es-cell"><span>Kuyrukta</span><b>${esc(String(ix.queued == null ? "—" : ix.queued))}</b></div>
          <div class="es-cell"><span>Son bildirim</span><b>${last ? esc(when(last.at)) : "—"}</b></div>
          <div class="es-cell"><span>Son adres sayısı</span><b>${last ? esc(String(last.count)) : "—"}</b></div>
          <div class="es-cell"><span>Son HTTP yanıtı</span><b${last && !last.ok ? ' class="es-bad"' : ""}>${last ? esc(String(last.status || "bağlantı hatası")) : "—"}</b></div></div>
          ${ix.enabled ? "" : '<p class="muted" style="margin-top:8px">IndexNow yalnız yayın açıkken ve INDEXNOW=1 (ya da Railway ortamı) iken çalışır; INDEXNOW=0 kapatır.</p>'}</div>`;
    }
    // ── EİDS: durum kartı (mod, yapılandırma, health, bağlantı testi, çıkış IP'si), "yetki düştü",
    //    askıdaki sorgular, alarmlar, denetim kaydı, destek kaydı kopyala
    const E_MODE = { mock: "MOCK — canlı EİDS'e istek atılmıyor", live: "CANLI", "live-yapilandirma-eksik": "CANLI mod yapılandırması eksik (EIDS_* ENV)", unconfigured: "Yapılandırılmadı" };
    const modeLabel = (m) => (m == null || m === "" ? "—" : (E_MODE[m] || String(m)));
    // ── E-posta durumu kartı (EİDS sekmesinde): yapılandırma var/yok, kuyruk, son hata METNİ. Değerler (sunucu,
    //    kullanıcı, parola, gönderen adresi) panele HİÇ gelmez. Deneme e-postası yalnız yöneticinin kendi adresine gider.
    const M_SEC = { tls: "Örtük TLS", starttls: "STARTTLS", "test-duz-metin": "TEST — düz metin (yalnız yerel sunucu)" };
    async function loadMod() {
      const card = $("#modStatusCard");
      if (!card) return;
      const r = await apiS("api/admin/mod/status", { method: "GET" });
      if (!r || r.error) { card.innerHTML = `<h3>${EMLAK.icon("flag")} İlan denetimi</h3><p class="notice"><span class="eids-err">${EMLAK.icon("warn")} Durum alınamadı.</span></p>`; return; }
      const cell = (k, v, cls) => `<div class="es-cell"><span>${esc(k)}</span><b${cls ? ` class="${cls}"` : ""}>${esc(v)}</b></div>`;
      card.innerHTML = `<h3>${EMLAK.icon("flag")} İlan denetimi</h3>
        <p id="modAiLine"><b>AI denetimi ${r.ai ? "açık" : "kapalı"}.</b> <span class="muted">${r.ai ? "İlan metni (ad, telefon, taşınmaz no ve plaka olmadan) denetim için yapay zekâ sağlayıcısına gönderilir." : "Yalnız kural tabanlı denetim çalışıyor (ANTHROPIC_API_KEY tanımlı değil)."} Notlar yalnız yöneticiye görünür; ilanı etkilemez.</span></p>
        <div class="es-grid">
          ${cell("Denetim notu olan ilan", String(r.flagged))}
          ${cell("Henüz görülmemiş", String(r.unseen), r.unseen ? "es-bad" : "")}
          ${cell("AI sırasında", String(r.pending))}
        </div>
        ${r.lastError ? `<p class="notice"><span class="eids-err">${EMLAK.icon("warn")} Son AI hatası (${esc(r.lastErrorAt ? new Date(r.lastErrorAt).toLocaleString("tr-TR") : "")}): ${esc(r.lastError)}</span></p>` : ""}`;
    }
    async function loadMail(note) {
      const card = $("#mailStatusCard");
      if (!card) return;
      const r = await apiS("api/admin/mail/status", { method: "GET" });
      if (!r || r.error) { card.innerHTML = `<h3>${EMLAK.icon("mail")} E-posta</h3><p class="notice"><span class="eids-err">${EMLAK.icon("warn")} E-posta durumu alınamadı.${r && r.error ? " " + esc(r.error) : ""}</span></p>`; return; }
      const when = (v) => { const d = new Date(v); return v && !isNaN(d) ? d.toLocaleString("tr-TR") : "—"; };
      const cell = (k, v, cls) => `<div class="es-cell"><span>${esc(k)}</span><b${cls ? ` class="${cls}"` : ""}>${esc(v)}</b></div>`;
      const le = r.lastError;
      card.innerHTML = `<h3>${EMLAK.icon("mail")} E-posta</h3>
        <div class="es-grid">
          ${cell("Yapılandırma", r.configured ? "Tanımlı" : "Eksik" + (r.missing && r.missing.length ? " (" + r.missing.join(", ") + ")" : ""), r.configured ? "" : "es-bad")}
          ${cell("Bağlantı güvenliği", r.configured ? (M_SEC[r.secure] || String(r.secure || "—")) : "—", r.secure === "test-duz-metin" ? "es-bad" : "")}
          ${cell("Kuyrukta bekleyen", String(r.queue == null ? "—" : r.queue))}
          ${cell("Gönderilen (bu açılıştan beri)", String(r.sent == null ? "—" : r.sent))}
          ${cell("Gönderilemeyen", String(r.failed == null ? "—" : r.failed), r.failed ? "es-bad" : "")}
          ${cell("Son gönderim", when(r.lastSentAt))}
          ${cell("Bildirimi açık kayıtlı arama", String(r.alertSearches == null ? "—" : r.alertSearches))}
        </div>
        ${le ? `<p class="notice"><span class="eids-err">${EMLAK.icon("warn")} Son hata (${esc(when(le.at))}${le.final ? "" : ", yeniden denenecek"}): ${esc(le.reason || "")}</span> <span class="muted">tür: ${esc(le.kind || "")} · alıcı: ${esc(le.to || "")}</span></p>` : ""}
        ${r.configured ? "" : '<p class="muted">E-posta ayarı yokken şifre sıfırlama, yeni mesaj ve kayıtlı arama e-postaları gönderilmez; site bunu kullanıcıya açıkça söyler.</p>'}
        <div class="es-tools">
          <button class="btn ghost sm" id="mailTestBtn" type="button"${r.configured && r.testTo ? "" : " disabled"}>Deneme e-postası gönder</button>
          <button class="btn ghost sm" id="mailAlertsBtn" type="button"${r.configured ? "" : " disabled"}>Arama bildirimlerini şimdi çalıştır</button>
          <button class="btn ghost sm" id="mailRefreshBtn" type="button">Yenile</button>
        </div>
        <p class="muted">${r.testTo ? "Deneme e-postası yalnız şu adrese gider: " + esc(r.testTo) : "Deneme e-postası için yönetici hesabınızla giriş yapın ya da ADMIN_EMAIL tanımlayın (serbest alıcı yoktur)."}</p>
        <p class="notice" id="mailToolOut" role="status"${note ? "" : " hidden"}>${note || ""}</p>`;
      $("#mailRefreshBtn").addEventListener("click", () => loadMail().catch(() => {}));
      $("#mailTestBtn").addEventListener("click", async (ev) => {
        ev.currentTarget.disabled = true;
        const x = await apiS("api/admin/mail/test", { method: "POST", body: "{}" });
        if (!x || !x.ok) return loadMail(`<span class="eids-err">${EMLAK.icon("warn")} ${esc((x && x.error) || "Deneme e-postası gönderilemedi.")}</span>`);
        // Kuyruğa alındı ≠ gönderildi: sonuç birkaç saniye sonra durumdan okunur
        await loadMail(`Deneme e-postası kuyruğa alındı (${esc(x.to || "")}). Sonuç birkaç saniye içinde bu kartta görünür.`);
        setTimeout(() => { if ($("#mailStatusCard")) loadMail("Durum yenilendi: gönderim sonucu için “Gönderilen” sayısına ve varsa “Son hata” satırına bakın.").catch(() => {}); }, 5000);
      });
      $("#mailAlertsBtn").addEventListener("click", async (ev) => {
        ev.currentTarget.disabled = true;
        const x = await apiS("api/admin/mail/alerts-run", { method: "POST", body: "{}" });
        loadMail(x && x.ok ? `Arama bildirimi işi çalıştı: ${esc(x.queued)} özet e-postası kuyruğa alındı.` : `<span class="eids-err">${EMLAK.icon("warn")} ${esc((x && x.error) || "İş çalıştırılamadı.")}</span>`).catch(() => {});
      });
    }
    async function loadEids() {
      const box = $("#eidsAdmin");
      const r = await apiS("api/admin/eids/status");
      if (!r || r.error) { box.innerHTML = `<div class="home-empty">EİDS durumu alınamadı.${r && r.error ? " " + esc(r.error) : ""}</div>`; return; }
      const when = (s) => { const d = new Date(s); return isNaN(d) ? "" : d.toLocaleString("tr-TR"); };
      const held = Array.isArray(r.held) ? r.held : [], alarms = Array.isArray(r.alarms) ? r.alarms : [], recent = Array.isArray(r.recent) ? r.recent : [];
      const cf = r.configured || {}, md = r.modes || {};
      const apiAuth = cf.apiAuth != null ? cf.apiAuth : cf.basicAuth;
      const yn = (v, a, b) => (v == null ? "—" : v ? a : b);
      const cell = (k, v, cls) => `<div class="es-cell"><span>${esc(k)}</span><b${cls ? ` class="${cls}"` : ""}>${esc(v)}</b></div>`;
      $("#eidsBadge").textContent = held.length ? "(" + held.length + ")" : "";
      box.innerHTML = `
        <div class="detail-card eids-status" id="eidsStatusCard">
          <h3>${EMLAK.icon("shield")} EİDS durumu</h3>
          <div class="es-grid">
            ${cell("Genel mod", modeLabel(r.mode))}
            ${cell("İlan yayını", yn(r.publishEnabled, "Açık", "Kapalı (LISTINGS_PUBLISH_ENABLED)"), r.publishEnabled === false ? "es-bad" : "")}
            ${cell("Taşınmaz API", modeLabel(md.tasinmaz))}
            ${cell("Araç API", modeLabel(md.arac))}
            ${cell("Kimlik (e-Devlet)", modeLabel(md.kimlik))}
            ${cell("SMS", modeLabel(md.sms))}
            ${cell("Firma kodu", yn(cf.firmaKod, "Tanımlı", "Yok"), cf.firmaKod === false ? "es-bad" : "")}
            ${cell("API kimlik bilgisi", yn(apiAuth, "Tanımlı", "Yok"), apiAuth === false ? "es-bad" : "")}
            ${cell("SMS yapılandırması", yn(cf.sms, "Tanımlı", "Yok"))}
            ${cell("GSM biçimi", r.gsmFormat == null ? "—" : String(r.gsmFormat) + " hane")}
            ${cell("Bekleyen sorgu", r.pending == null ? "—" : String(r.pending))}
            ${cell("Zamanlanmış", r.queued == null ? "—" : String(r.queued))}
          </div>
          <div class="es-tools">
            <button class="btn ghost sm" id="eidsHealthBtn" type="button">Health</button>
            <button class="btn ghost sm" id="eidsConnBtn" type="button">Bağlantı testi</button>
            <button class="btn ghost sm" id="eidsIpBtn" type="button">Çıkış IP'si</button>
          </div>
          <p class="notice" id="eidsToolOut" role="status" hidden></p>
        </div>
        <div class="detail-card eids-status" id="mailStatusCard"><h3>${EMLAK.icon("mail")} E-posta</h3><p class="muted">Yükleniyor…</p></div>
        <div class="detail-card eids-status" id="modStatusCard"><h3>${EMLAK.icon("flag")} İlan denetimi</h3><p class="muted">Yükleniyor…</p></div>
        <div class="detail-card eids-status" id="eidsRevokeCard">
          <h3>${EMLAK.icon("ban")} Yetki düştü</h3>
          <p class="muted">Taşınmaz sahibi ya da araç sahibi yetkiyi geri aldıysa ilanı bulun ve yayından düşürün. İlan silinmez.</p>
          <div class="es-find"><label class="sr-only" for="eidsFindQ">İlan no, taşınmaz no ya da plaka</label>
            <input id="eidsFindQ" type="search" maxlength="40" placeholder="İlan no / taşınmaz no / plaka" autocomplete="off">
            <button class="btn sm" id="eidsFindBtn" type="button">${EMLAK.icon("search")} Ara</button></div>
          <div id="eidsFindOut"></div>
        </div>
        ${held.length ? `<h3 class="es-h">${EMLAK.icon("warn")} Yönetici müdahalesi bekleyen ilanlar</h3><div class="es-scroll"><table class="admin-table"><tr><th>İlan</th><th>Neden</th><th></th></tr>${held.map((h) =>
          `<tr><td>${esc(h.id)}</td><td>${esc(h.reason || "")}</td><td style="text-align:right"><button class="btn ghost sm" data-eids-retry="${esc(h.id)}" type="button">Yeniden dene</button></td></tr>`).join("")}</table></div>` : ""}
        ${alarms.length ? `<h3 class="es-h">${EMLAK.icon("bell")} Son alarmlar</h3><ul>${alarms.slice(0, 8).map((a) => `<li><small>${esc(when(a.at))}</small> · <b>${esc(a.err || "")}</b> · ${esc(a.ilanNo || "")} — ${esc(a.alarm || "")}</li>`).join("")}</ul>` : ""}
        <h3 class="es-h">Denetim kaydı (son ${recent.length})</h3>
        <div class="es-scroll"><table class="admin-table"><tr><th>Zaman</th><th>İlan</th><th>Taşınmaz / plaka</th><th>HTTP</th><th>ERR</th><th>Sonuç</th><th></th></tr>${recent.length ? recent.map((e, i) =>
          `<tr><td><small>${esc(when(e.at))}</small></td><td>${esc(e.ilanNo || "")}</td><td>${esc(e.tasinmazId == null ? (e.plaka || "") : e.tasinmazId)}</td><td>${esc(e.httpStatus == null ? "" : e.httpStatus)}</td><td>${esc(e.err || "")}</td><td>${esc(e.outcome || e.type || "")}</td><td style="text-align:right">${e.support ? `<button class="btn ghost sm" data-eids-copy="${i}" type="button">Destek kaydını kopyala</button>` : ""}</td></tr>`).join("") : '<tr><td colspan="7" style="color:var(--muted)">Henüz sorgu yok.</td></tr>'}</table></div>`;

      loadMail().catch(() => {});
      loadMod().catch(() => {});
      const toolOut = (html) => { const o = $("#eidsToolOut"); o.hidden = false; o.innerHTML = html; };
      const mockNote = (m) => (m === "mock" ? ' <span class="muted">MOCK — canlıya istek atılmadı</span>' : "");
      const busy = async (btn, fn) => { btn.disabled = true; try { await fn(); } finally { btn.disabled = false; } };
      $("#eidsHealthBtn").addEventListener("click", (ev) => busy(ev.currentTarget, async () => {
        const x = await apiS("api/admin/eids/health", { method: "POST", body: "{}" });
        if (!x || x.error) return toolOut(`<span class="eids-err">${EMLAK.icon("warn")} Health: ${esc((x && x.error) || "yanıt alınamadı")}</span>`);
        toolOut(`<b class="${x.ok ? "eids-okmsg" : "eids-err"}">${EMLAK.icon(x.ok ? "check" : "warn")} Health: ${x.ok ? "çalışıyor" : "yanıt vermedi"}</b>` +
          ` · mod ${esc(modeLabel(x.mode))}${x.httpStatus != null ? " · HTTP " + esc(x.httpStatus) : ""}${x.ms != null ? " · " + esc(x.ms) + " ms" : ""}${x.note ? " · " + esc(x.note) : ""}${mockNote(x.mode)}`);
      }));
      $("#eidsConnBtn").addEventListener("click", (ev) => busy(ev.currentTarget, async () => {
        const x = await apiS("api/admin/eids/conntest", { method: "POST", body: "{}" });
        if (!x || x.error) return toolOut(`<span class="eids-err">${EMLAK.icon("warn")} Bağlantı testi: ${esc((x && x.error) || "yanıt alınamadı")}</span>`);
        const ok = x.result === "ok";
        const FALLBACK = { ok: "Bağlantı tamam", auth: "Şifre hatalı", ip: "IP yetkisi yok", other: "Beklenmeyen yanıt" };
        toolOut(`<b class="${ok ? "eids-okmsg" : "eids-err"}">${EMLAK.icon(ok ? "check" : "warn")} ${esc(x.label || FALLBACK[x.result] || "Sonuç bilinmiyor")}</b>` +
          `${x.httpStatus != null ? " · HTTP " + esc(x.httpStatus) : ""}${x.code ? " · " + esc(x.code) : ""}${mockNote(x.mode)}`);
      }));
      $("#eidsIpBtn").addEventListener("click", (ev) => busy(ev.currentTarget, async () => {
        const x = await apiS("api/admin/eids/egress-ip", { method: "GET" });
        if (!x || x.error || !x.ip) return toolOut(`<span class="eids-err">${EMLAK.icon("warn")} Çıkış IP'si alınamadı${x && x.error ? ": " + esc(x.error) : "."}</span>`);
        toolOut(`Sunucunun çıkış IP'si: <b>${esc(x.ip)}</b> <span class="muted">(EİDS tarafında yetkilendirilen IP ile aynı olmalı)</span>`);
      }));

      // Yetki düştü: ara → satırda düğme → onay penceresi → revoke
      async function findRun() {
        const q = $("#eidsFindQ").value.trim();
        const out = $("#eidsFindOut");
        if (q.length < 2) { out.innerHTML = '<p class="kf-hint">En az 2 karakter yazın.</p>'; return; }
        out.innerHTML = '<p class="kf-hint">Aranıyor…</p>';
        const x = await apiS("api/admin/eids/find?q=" + encodeURIComponent(q), { method: "GET" });
        if (!x || x.error) { out.innerHTML = `<p class="notice"><span class="eids-err">${EMLAK.icon("warn")} ${esc((x && x.error) || "Arama yapılamadı.")}</span></p>`; return; }
        const list = Array.isArray(x.listings) ? x.listings : [];
        const ST = { active: "Yayında", pending: "Beklemede", rejected: "Yayında değil" };
        out.innerHTML = list.length ? `<div class="es-scroll"><table class="admin-table"><tr><th>İlan</th><th>Taşınmaz no / plaka</th><th>Durum</th><th></th></tr>${list.map((l) => `<tr>
            <td><b>${esc(l.title || "")}</b><br><small class="muted">${esc(l.id)} · ${l.segment === "vasita" ? "Araç" : "Taşınmaz"}${l.owner ? " · " + esc(typeof l.owner === "object" ? (l.owner.name || l.owner.email || "") : l.owner) : ""}</small></td>
            <td>${esc(l.tasinmazNo || l.plaka || "")}</td>
            <td class="my-state">${esc(ST[l.status] || l.status || "")}${eidsStateHTML({ status: l.status, eidsCheck: l.eidsState ? { state: l.eidsState } : null })}</td>
            <td style="text-align:right">${l.eidsState === "YETKI_DUSTU" ? "" : `<button class="btn ghost sm es-danger" data-eids-revoke="${esc(l.id)}" type="button">Yetki düştü</button>`}</td></tr>`).join("")}</table></div>`
          : '<p class="kf-hint">Eşleşen ilan bulunamadı.</p>';
        $$("#eidsFindOut [data-eids-revoke]").forEach((bt) => bt.addEventListener("click", () => {
          const l = list.find((y) => y.id === bt.dataset.eidsRevoke) || { id: bt.dataset.eidsRevoke };
          openConfirmModal({
            title: "Yetki düştü — " + l.id,
            text: `“${l.title || l.id}” ilanı 'yetki düştü' olarak işaretlenecek ve yayından düşecek. İlan silinmez; sahibi yeniden doğrulama yapabilir.`,
            noteLabel: "Not (isteğe bağlı)", okText: "Yetki düştü olarak işaretle",
            onOk: async (note) => {
              const y = await apiS("api/admin/eids/revoke", { method: "POST", body: JSON.stringify({ id: l.id, note }) });
              if (!y || !y.ok) return (y && y.error) || "İşlem tamamlanamadı.";
              findRun(); refresh().catch(() => {});
              return null;
            },
          });
        }));
      }
      $("#eidsFindBtn").addEventListener("click", findRun);
      $("#eidsFindQ").addEventListener("keydown", (e) => { if (e.key === "Enter") findRun(); });

      $$("#eidsAdmin [data-eids-retry]").forEach((bt) => bt.addEventListener("click", async () => {
        bt.disabled = true;
        const x = await apiS("api/admin/eids/retry", { method: "POST", body: JSON.stringify({ id: bt.dataset.eidsRetry }) });
        if (x && x.error) { bt.disabled = false; bt.insertAdjacentHTML("afterend", ` <small class="eids-err">${esc(x.error)}</small>`); return; }
        loadEids().catch(() => {});
      }));
      $$("#eidsAdmin [data-eids-copy]").forEach((bt) => bt.addEventListener("click", async () => {
        const text = String(recent[Number(bt.dataset.eidsCopy)].support || "");
        try { await navigator.clipboard.writeText(text); } catch (e) { const ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select(); try { document.execCommand("copy"); } catch (e2) { /* kopyalanamadı */ } document.body.removeChild(ta); }
        const old = bt.textContent; bt.textContent = "Kopyalandı"; setTimeout(() => { bt.textContent = old; }, 1500);
      }));
    }
    // ── Şikayetler
    function renderReports() {
      const open = reports.filter((r) => r.status === "open");
      $("#repBadge").textContent = open.length ? "(" + open.length + ")" : "";
      const ST = { active: "Yayında", pending: "İncelemede", rejected: "Kaldırıldı" };
      $("#repTable").innerHTML = '<tr><th>İlan</th><th>Neden</th><th>Durum</th><th style="text-align:right">İşlem</th></tr>' +
        (reports.length ? reports.map((r) => `<tr${r.status === "open" ? "" : ' style="opacity:.55"'}>
          <td><a href="ilan.html?id=${encodeURIComponent(r.listingId)}" target="_blank" rel="noopener"><b>${esc(r.listingTitle || r.listingId)}</b></a>
            <br><small style="color:var(--muted)">${esc(r.listingId)} · ${new Date(r.date).toLocaleString("tr-TR")}${r.uid ? " · üye" : ""}</small></td>
          <td>${esc(r.reason)}${r.note ? `<br><small>${esc(r.note)}</small>` : ""}</td>
          <td>${r.status === "open" ? '<b style="color:var(--over)">Açık</b>' : "Kapandı"}<br><small>İlan: ${esc(ST[r.listingStatus] || r.listingStatus)}</small></td>
          <td style="text-align:right;white-space:nowrap">${r.status === "open" ? `
            <button class="btn ghost sm" data-rep="dismiss" data-id="${esc(r.rid)}">Asılsız</button>
            <button class="btn ghost sm" data-rep="reject" data-id="${esc(r.rid)}" style="color:var(--over);border-color:var(--over)">Yayından Kaldır</button>` : ""}</td></tr>`).join("")
          : '<tr><td colspan="4" style="text-align:center;color:var(--muted);padding:24px">Şikayet yok.</td></tr>');
      $$("#repTable [data-rep]").forEach((bt) => bt.addEventListener("click", async () => {
        if (bt.dataset.rep === "reject" && !(await UI.confirm("İlan yayından kaldırılacak. Emin misiniz?", { okText: "Yayından kaldır", danger: true }))) return;
        const r = await api("api/admin/report", { method: "POST", body: JSON.stringify({ rid: bt.dataset.id, action: bt.dataset.rep }) });
        if (r && r.error) UI.notice(r.error, "error");
        refresh();
      }));
    }
    $("#userSearch").addEventListener("input", renderUsers);
    if ($("#userFilter")) $("#userFilter").addEventListener("change", renderUsers);
    if ($("#userCsv")) $("#userCsv").addEventListener("click", () => {
      const list = filteredUsers();
      if (!list.length) { UI.notice("İndirilecek üye yok.", "error"); return; }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([usersCsv(list)], { type: "text/csv;charset=utf-8" }));
      a.download = "ilanai-uyeler-" + new Date().toISOString().slice(0, 10) + ".csv";
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    });

    $("#adminFilter").addEventListener("change", render);
    $("#adminSearch").addEventListener("input", render);
    $("#msgFilter").addEventListener("change", renderMsgs);
    $("#loginBtn").addEventListener("click", async () => {
      try {
        const r = await fetch("api/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pass: $("#adminPass").value }) });
        const j = await r.json();
        if (!j.token) { $("#loginOut").innerHTML = `<span style="color:var(--over)">${esc(j.error || "Giriş başarısız.")}</span>`; return; }
        sessionStorage.setItem(adminTokKey, j.token);
        $("#adminPass").value = "";
        show(true);
        refresh().catch(() => {});
      } catch (e) {
        $("#loginOut").innerHTML = '<span style="color:var(--over)">Sunucuya ulaşılamadı.</span>';
      }
    });
    $("#adminPass").addEventListener("keydown", (e) => { if (e.key === "Enter") $("#loginBtn").click(); });

    // Giriş yolu seçimi: yönetici şifresi ↔ yönetici yetkili üye hesabı
    $$("#adminLoginTabs .tab-btn").forEach((b) => b.addEventListener("click", () => {
      $$("#adminLoginTabs .tab-btn").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      $("#passLogin").style.display = b.dataset.mode === "pass" ? "" : "none";
      $("#userLogin").style.display = b.dataset.mode === "user" ? "" : "none";
    }));

    // Üye hesabıyla giriş: rolü "admin" olan hesaplar panele girer
    async function userLogin() {
      const out = $("#userLoginOut"), btn = $("#userLoginBtn");
      const email = $("#admEmail").value.trim(), pass = $("#admPass2").value;
      if (!email || !pass) { out.innerHTML = '<span style="color:var(--over)">E-posta ve şifrenizi girin.</span>'; return; }
      btn.disabled = true; btn.textContent = "Giriş yapılıyor…";
      try {
        const r = await A.login(email, pass);
        if (!r || !r.token) {
          out.innerHTML = `<span style="color:var(--over)">${esc((r && r.error) || "Giriş başarısız.")}</span>`;
        } else if ((r.user || {}).role !== "admin") {
          out.innerHTML = '<span style="color:var(--over)">Bu hesabın yönetici yetkisi yok. Yetkiyi mevcut bir yönetici “Üyeler” sekmesinden verebilir.</span>';
        } else {
          sessionStorage.removeItem(adminLogoutKey);
          $("#admPass2").value = "";
          show(true);
          refresh().catch(() => {});
        }
      } catch (e) {
        out.innerHTML = '<span style="color:var(--over)">Sunucuya ulaşılamadı.</span>';
      }
      btn.disabled = false; btn.textContent = "Hesabımla Giriş Yap";
    }
    $("#userLoginBtn").addEventListener("click", userLogin);
    $("#admPass2").addEventListener("keydown", (e) => { if (e.key === "Enter") userLogin(); });

    $("#logoutBtn").addEventListener("click", () => {
      sessionStorage.removeItem(adminTokKey);
      // Yönetici üye oturumu site genelinde açık kalır; panel kapanır
      sessionStorage.setItem(adminLogoutKey, "1");
      show(false);
    });
    $("#exportBtn").addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(rows, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "emlakai-ilanlar-yedek.json";
      a.click();
      URL.revokeObjectURL(a.href);
    });
    // Yedekten geri yükleme (Volume yoksa dağıtım sonrası ilanları geri getirir)
    $("#importBtn").addEventListener("click", () => $("#importFile").click());
    $("#importFile").addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = "";
      if (!file) return;
      if (!(await UI.confirm("Yedekteki ilanlar mevcut ilan listesinin YERİNE yüklenecek (mevcut liste önce sunucuda yedeklenir). Devam edilsin mi?", { okText: "Yükle", danger: true }))) return;
      try {
        const parsed = JSON.parse(await file.text());
        const listings = Array.isArray(parsed) ? parsed : parsed.listings;
        const r = await api("api/admin/import", { method: "POST", body: JSON.stringify({ listings }) });
        if (r && r.error) UI.notice(r.error, "error");
        else UI.notice(r.count + " ilan geri yüklendi. Önceki " + r.before + " ilanın yedeği sunucuda saklandı (backups/" + r.backup + ").");
      } catch (err) { UI.notice("Yedek dosyası okunamadı.", "error"); }
      refresh().catch(() => {});
    });
    const isAdminUser = () => ((A.user() || {}).role === "admin");
    const panelClosed = () => sessionStorage.getItem(adminLogoutKey) === "1";
    if ((adminToken() || isAdminUser()) && !panelClosed()) {
      show(true);
      refresh().catch(() => show(false));
    } else {
      show(false);
      if (isAdminUser()) { // hesabı zaten yönetici: "Hesabımla Giriş" sekmesini öne al
        const tab = document.querySelector('#adminLoginTabs [data-mode="user"]');
        if (tab) tab.click();
        $("#admEmail").value = (A.user() || {}).email || "";
      }
    }
  }

  EMLAK.app.pages["admin"] = pageAdmin;
})();
